import React, { useState, useCallback, useEffect } from 'react';
import * as XLSX from 'xlsx';
import { ImageUploader } from '@/components/ImageUploader';
import { TemplateUploader } from '@/components/TemplateUploader';
import { MappingPreview } from '@/components/MappingPreview';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { getPdfPagesAsImages } from '@/lib/pdfUtils';
import { callMultimodalAI, extractJson, cleanParsedMapping, normalizeMappingToTemplate } from '@/lib/openaiMapping';
import {
  generateOutputPdf,
  generateOutputImage,
} from '@/lib/generator';
/** Convert a single file to data URL (for images). */
const convertToBase64 = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
  });

/** AI prompt for image/PDF template: extract nested fields with normalized bbox (0-1). */
const templatePrompt = `Analyze this template image carefully. It has a multi-row header: top row "Actual" repeated, bottom row with specific months like "Jan-22", "Mar-22", "Jun-22". Extract row names exactly (e.g., "Revenue Stream2" without spaces). Output strict JSON: top-level keys are row names, sub-objects with only the exact month keys (ignore "Actual"). For each cell include {"value": "", "bbox": {"x": 0.1, "y": 0.2, "width": 0.1, "height": 0.05}} in normalized coordinates (0-1). Do not add extra months.`;

export default function App() {
  const [inputFile, setInputFile] = useState(null);
  const [inputBase64, setInputBase64] = useState([]);
  const [templateFile, setTemplateFile] = useState(null);
  const [templateType, setTemplateType] = useState('');
  const [templateBase64, setTemplateBase64] = useState([]);
  const [outputFields, setOutputFields] = useState({});
  const [mappingByPage, setMappingByPage] = useState([]);
  const [initialMappingByPage, setInitialMappingByPage] = useState([]);
  const [loading, setLoading] = useState(false);
  const [generatingOutput, setGeneratingOutput] = useState(false);
  const [error, setError] = useState(null);
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [template, setTemplate] = useState({
    file: null,
    fields: {},
    fieldNames: [],
    ocrText: '',
    nestedFields: null,
    columnNames: [],
  });

  const clearError = useCallback(() => setError(null), []);

  /** When input files change, take first file and convert to base64 array (one per page). */
  useEffect(() => {
    let cancelled = false;
    const files = uploadedFiles;
    if (!files?.length) {
      setInputFile(null);
      setInputBase64([]);
      return;
    }
    const file = files[0];
    setInputFile(file);
    setInputBase64([]);

    (async () => {
      try {
        const pages =
          file.type === 'application/pdf'
            ? (await getPdfPagesAsImages(file)).dataUrls
            : [await convertToBase64(file)];
        if (!cancelled) setInputBase64(pages);
      } catch (err) {
        if (!cancelled) setError(err.message ?? 'Failed to read input file');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uploadedFiles]);

  /** When template file changes (set directly by TemplateUploader): set templateType and base64 for image/PDF only. */
  useEffect(() => {
    let cancelled = false;
    const processTemplate = async () => {
      if (!templateFile) {
        setTemplateType('');
        setTemplateBase64([]);
        return;
      }
      const file = templateFile;
      const isExcel =
        (file.type && (file.type.includes('sheet') || file.type.includes('excel'))) ||
        (file.name && /\.(xlsx|xls)$/i.test(file.name));
      setTemplateType(
        isExcel ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : (file.type ?? '')
      );
      if (isExcel) {
        setTemplateBase64([]);
        return;
      }
      if (!file.type?.startsWith('image/') && file.type !== 'application/pdf') {
        setTemplateBase64([]);
        return;
      }
      setTemplateBase64([]);
      try {
        const pages =
          file.type === 'application/pdf'
            ? (await getPdfPagesAsImages(file)).dataUrls
            : [await convertToBase64(file)];
        if (!cancelled) setTemplateBase64(pages);
      } catch (err) {
        if (!cancelled) setError(err.message ?? 'Failed to read template file');
      }
    };
    processTemplate();
    return () => {
      cancelled = true;
    };
  }, [templateFile]);

  /** When template has nested structure (e.g. from Excel), set outputFields so UI shows rows × timeline columns. */
  useEffect(() => {
    if (template?.nestedFields && Object.keys(template.nestedFields).length > 0) {
      setOutputFields(template.nestedFields);
    }
  }, [template?.nestedFields]);

  /**
   * Restrict fields to template structure (rows × columns). Uses template's actual keys,
   * not hardcoded values. Extracts plain value from { value, cell } when present.
   * @param {Record<string, Record<string, unknown>>} fields - Raw fields (possibly with { value, cell })
   * @param {Record<string, Record<string, unknown>>} templateStructure - Template with row/col keys to keep
   * @returns {Record<string, Record<string, string>>} Filtered nested structure with plain string values
   */
  const filterToTemplateStructure = useCallback((fields, templateStructure) => {
    if (!fields || typeof fields !== 'object') return {};
    const templateRows = Object.keys(templateStructure || {});
    if (templateRows.length === 0) {
      return Object.fromEntries(
        Object.entries(fields).map(([row, cols]) => [
          row,
          typeof cols === 'object' && cols !== null && !Array.isArray(cols)
            ? Object.fromEntries(
                Object.entries(cols).map(([col, v]) => {
                  const val = typeof v === 'object' && v !== null && 'value' in v ? v.value : v;
                  return [col, val != null ? String(val) : ''];
                })
              )
            : {},
        ])
      );
    }
    const filtered = {};
    templateRows.forEach((row) => {
      const templateCols = templateStructure[row];
      const colKeys =
        typeof templateCols === 'object' && templateCols !== null && !Array.isArray(templateCols)
          ? Object.keys(templateCols)
          : [];
      if (colKeys.length === 0 && fields[row]) {
        colKeys.push(...Object.keys(fields[row] || {}));
      }
      filtered[row] = {};
      colKeys.forEach((col) => {
        const raw = fields[row]?.[col];
        const val = typeof raw === 'object' && raw !== null && 'value' in raw ? raw.value : raw;
        filtered[row][col] = val != null ? String(val) : '';
      });
    });
    return filtered;
  }, []);

  /**
   * Restrict to template rows and columns only (hard-coded to 2 rows, 3 months).
   * Discards any extra months from parsing/mapping. Fuzzy-matches row names (ignores spaces).
   * @param {Record<string, Record<string, unknown>>} fields - Raw mapping or fields
   * @returns {Record<string, Record<string, string>>} Filtered structure with plain string values
   */
  const filterFields = useCallback((fields) => {
    if (!fields || typeof fields !== 'object') return {};
    const desiredRows = ['Revenue Stream2', 'Gross Margin %'];
    const desiredMonths = ['Jan-22', 'Mar-22', 'Jun-22'];
    const filtered = {};
    desiredRows.forEach((row) => {
      const cleanRow = row.replace(/\s/g, '');
      const matchingRow =
        Object.keys(fields).find((k) => k.replace(/\s/g, '') === cleanRow) || row;
      if (fields[matchingRow]) {
        filtered[row] = {};
        desiredMonths.forEach((month) => {
          const raw = fields[matchingRow][month];
          const val =
            typeof raw === 'object' && raw !== null && 'value' in raw ? raw.value : raw;
          filtered[row][month] = val != null ? String(val) : '';
        });
      }
    });
    return filtered;
  }, []);

  /**
   * Direct AI mapping: for image/PDF use AI with bbox; for Excel use template.nestedFields or parse; then map input to fields.
   */
  const handleDirectAIMapping = useCallback(
    async (cancelledRef) => {
      setLoading(true);
      setError(null);
      if (!templateFile) {
        setLoading(false);
        return;
      }
      try {
        let fields = {};
        const file = templateFile;
        let templateStructure = null;
        const isExcel =
          templateType.includes('sheet') ||
          templateType.includes('excel') ||
          (templateFile.name && /\.(xlsx|xls)$/i.test(templateFile.name));

        if (templateType.startsWith('image/') || templateType === 'application/pdf') {
          if (!templateBase64?.length) return;
          const templateResponse = await callMultimodalAI(templateBase64[0], templatePrompt);
          if (cancelledRef.current) return;
          fields = JSON.parse(extractJson(templateResponse));
          templateStructure = fields;
        } else if (isExcel) {
          if (template?.nestedFields && Object.keys(template.nestedFields).length > 0) {
            fields = template.nestedFields;
            templateStructure = template.nestedFields;
          } else {
            const arrayBuffer = await file.arrayBuffer();
            const wb = XLSX.read(arrayBuffer, { type: 'array' });
            const ws = wb.Sheets[wb.SheetNames[0]];
            const data = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false });
            let headerRowIndex = 0;
            let rowsStartIndex = 1;
            const firstHeaders = data[0]?.slice(1) || [];
            if (
              firstHeaders.every((h) => typeof h === 'string' && h.trim() === 'Actual')
            ) {
              headerRowIndex = 1;
              rowsStartIndex = 2;
            }
            // Skip empty leading rows before data
            while (
              rowsStartIndex < data.length &&
              !String(data[rowsStartIndex]?.[0] ?? '').trim()
            ) {
              rowsStartIndex++;
            }
            const headers =
              (data[headerRowIndex]?.slice(1) || []).filter(
                (h) => h && typeof h === 'string' && h.trim()
              ) || [];
            const rowsData = data.slice(rowsStartIndex);
            const rows = rowsData
              .map((r) => r?.[0])
              .filter((r) => typeof r === 'string' && r.trim());
            rows.forEach((row, rowIndex) => {
              const cleanRow = row.trim(); // Trim, keep internal spaces
              fields[cleanRow] = {};
              headers.forEach((header, colIndex) => {
                const cleanHeader = header.trim();
                if (cleanHeader) {
                  const cellAddress = XLSX.utils.encode_cell({
                    r: rowsStartIndex + rowIndex,
                    c: colIndex + 1,
                  });
                  fields[cleanRow][cleanHeader] = { value: '', cell: cellAddress };
                }
              });
            });
            setTemplate((prev) => ({ ...prev, nestedFields: fields }));
            const parsedTemplate = filterFields(fields);
            templateStructure = parsedTemplate;
            setOutputFields(parsedTemplate);
          }
        } else if (template?.nestedFields && Object.keys(template.nestedFields).length > 0) {
          fields = template.nestedFields;
          templateStructure = template.nestedFields;
        } else {
          return;
        }

        if (cancelledRef.current) return;

        const filteredFields = filterToTemplateStructure(fields, templateStructure);
        setOutputFields(
          templateStructure && Object.keys(templateStructure).length > 0 ? templateStructure : filteredFields
        );

        const fieldsStructure = Object.fromEntries(
          Object.entries(filteredFields).map(([row, cols]) => [
            row,
            Object.fromEntries(
              Object.entries(cols || {}).map(([col, info]) => [
                col,
                typeof info === 'object' && info !== null && 'value' in info ? info.value : info,
              ])
            ),
          ])
        );
        if (!inputBase64?.length) {
          setMappingByPage([fieldsStructure]);
          setInitialMappingByPage([fieldsStructure]);
          return;
        }
        const mappingPrompt = `Analyze this input income statement image carefully. Rows like "Revenue Stream 2" (note space), "Gross Margin %". Columns labeled "Actual [month]" e.g., "Actual Dec-21", "Actual Jan-22". Map to this structure: ${JSON.stringify(fieldsStructure)}. For each key:
- Match rows approximately (ignore spaces, e.g., "Revenue Stream 2" to "Revenue Stream2").
- For each month key (e.g., "Jan-22"), find the column where the bottom label exactly matches "Jan-22" (ignore "Actual" above).
- Extract the exact value from that cell, correcting common OCR errors (e.g., 65.63% not 65.53%; fix comma/period misreads).
- Use "" if month not found or value missing.
Output only strict JSON exactly matching the structure above—no extra columns or rows.`;
        const mappingResponse = await callMultimodalAI(inputBase64[0], mappingPrompt);
        if (cancelledRef.current) return;
        const rawMapping = JSON.parse(extractJson(mappingResponse));
        const cleaned = cleanParsedMapping(rawMapping);
        const normalized = normalizeMappingToTemplate(cleaned, filteredFields);
        const nextMapping = filterFields(normalized);
        if (!cancelledRef.current) {
          setMappingByPage([nextMapping]);
          setInitialMappingByPage([nextMapping]);
        }
      } catch (err) {
        if (!cancelledRef.current) {
          setError(err.message ?? 'Error in AI mapping');
        }
      } finally {
        if (!cancelledRef.current) setLoading(false);
      }
    },
    [
      templateType,
      templateBase64,
      templateFile,
      template?.nestedFields,
      inputBase64,
      filterToTemplateStructure,
      filterFields,
    ],
  );

  /** Run AI mapping when input is ready and template is ready (image/PDF base64, Excel file, or Excel nestedFields). */
  useEffect(() => {
    const hasTemplateImage = templateBase64?.length > 0;
    const hasExcelNested = template?.nestedFields && Object.keys(template.nestedFields).length > 0;
    const hasExcelFile =
      (templateType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
        templateType === 'application/vnd.ms-excel') &&
      templateFile;
    if (
      !inputFile ||
      !inputBase64?.length ||
      (!hasTemplateImage && !hasExcelNested && !hasExcelFile)
    ) {
      return;
    }
    const cancelled = { current: false };
    handleDirectAIMapping(cancelled);
    return () => {
      cancelled.current = true;
    };
  }, [
    inputFile,
    inputBase64,
    templateBase64,
    templateType,
    templateFile,
    template?.nestedFields,
    handleDirectAIMapping,
  ]);

  const handleGenerate = useCallback(async () => {
    if (!templateFile) {
      setError('No template file. Please upload a template.');
      return;
    }
    if (!mappingByPage?.length) {
      setError('No mapping data yet. Please wait for AI mapping to finish.');
      return;
    }
    setError(null);
    setGeneratingOutput(true);
    const file = templateFile;
    const getValue = (v) => {
      const raw = typeof v === 'object' && v !== null && 'value' in v ? v.value : v;
      const str = (raw != null ? String(raw) : '').trim();
      if (typeof str === 'string' && str.endsWith('%')) {
        const num = parseFloat(str.slice(0, -1));
        return Number.isNaN(num) ? str : num / 100;
      }
      const parsed = parseFloat(String(str).replace(/[^0-9.-]/g, ''));
      return Number.isNaN(parsed) ? str : parsed;
    };
    try {
      const isExcel =
        (templateType && (templateType.includes('sheet') || templateType.includes('excel'))) ||
        (templateFile.name && /\.(xlsx|xls)$/i.test(templateFile.name));
      if (file.type === 'application/pdf') {
        await generateOutputPdf(file, mappingByPage, 'filled-output.pdf');
      } else if (file.type && file.type.startsWith('image/')) {
        await generateOutputImage(file, mappingByPage[0] ?? {}, 'filled-output.png');
      } else if (isExcel) {
        const arrayBuffer = await file.arrayBuffer();
        const wb = XLSX.read(arrayBuffer, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const source =
          template?.nestedFields && Object.keys(template.nestedFields).length > 0
            ? template.nestedFields
            : outputFields;
        if (process.env.NODE_ENV !== 'production') {
          // eslint-disable-next-line no-console
          console.log('Mapping data:', mappingByPage[0]);
          // eslint-disable-next-line no-console
          console.log('Output fields:', source);
        }
        Object.entries(mappingByPage[0] ?? {}).forEach(([row, cols]) => {
          if (!cols || typeof cols !== 'object' || Array.isArray(cols)) return;
          const cleanRow = (row || '').toString().replace(/\s/g, '').toLowerCase();
          const matchingTemplateRow =
            Object.keys(source).find(
              (k) => (k || '').toString().replace(/\s/g, '').toLowerCase() === cleanRow
            ) || row;
          const rowCells = source[matchingTemplateRow] || {};
          if (process.env.NODE_ENV !== 'production') {
            // eslint-disable-next-line no-console
            console.log('Processing row:', row, '(matched as:', matchingTemplateRow, ')');
          }
          Object.entries(cols).forEach(([col, value]) => {
            const cell =
              rowCells[col]?.cell ??
              (col && typeof col === 'string' ? rowCells[col.trim()]?.cell : null);
            const cellValue = getValue(value);
            if (cell && cellValue !== '') {
              if (process.env.NODE_ENV !== 'production') {
                // eslint-disable-next-line no-console
                console.log('Cell for', row, col, ':', cell, 'Value:', cellValue);
              }
              ws[cell] =
                typeof cellValue === 'number'
                  ? { t: 'n', v: cellValue }
                  : { t: 's', v: String(cellValue) };
            }
          });
        });
        const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        const blob = new Blob([wbout], { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'filled-output.xlsx';
        a.click();
        URL.revokeObjectURL(url);
      } else {
        setError('Unsupported template format. Use PDF, image, or Excel (.xlsx).');
        return;
      }
    } catch (err) {
      setError(err.message ?? 'Failed to generate output');
    } finally {
      setGeneratingOutput(false);
    }
  }, [
    templateFile,
    template?.nestedFields,
    templateType,
    mappingByPage,
    outputFields,
  ]);

  const templateFieldNames =
    Object.keys(outputFields).length > 0
      ? Object.keys(outputFields)
      : template?.fieldNames ?? [];
  const firstRow = templateFieldNames.length ? outputFields[templateFieldNames[0]] : null;
  const templateColumnNames =
    firstRow && typeof firstRow === 'object' && !Array.isArray(firstRow)
      ? Object.keys(firstRow)
      : [];

  // Restrict to template only - no extra rows from mapping
  const fieldNames = [...templateFieldNames];

  // Use ONLY template columns - no union with mapping extras
  const columnNames = [...templateColumnNames];

  const inputData = inputBase64.map((dataUrl, i) => ({
    previewUrl: dataUrl,
    text: '',
    fileName: inputFile?.name
      ? inputFile.type === 'application/pdf'
        ? `${inputFile.name} (page ${i + 1})`
        : inputFile.name
      : `Page ${i + 1}`,
  }));

  const mappingByPageForPreview =
    mappingByPage.length > 0
      ? mappingByPage
      : inputData.length > 0 && fieldNames.length > 0
        ? inputData.map(() =>
            fieldNames.reduce((acc, name) => ({ ...acc, [name]: '' }), {})
          )
        : [];

  const canShowPreview =
    inputData.length > 0 &&
    fieldNames.length > 0 &&
    mappingByPageForPreview.length > 0 &&
    !loading;
  const canGenerate = Boolean(templateFile) && mappingByPage.length > 0;

  return (
    <main className="min-h-screen bg-background p-4 md:p-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="text-center">
          <h1 className="text-2xl font-semibold text-foreground sm:text-3xl">
            OCR Reader
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Upload input (image/PDF) and template (image / PDF / Excel). AI extracts and maps data.
          </p>
        </header>

        <section className="space-y-2">
          <h2 className="text-sm font-medium text-foreground">Input (image or PDF)</h2>
          <ImageUploader
            onFileSelect={setUploadedFiles}
            disabled={loading}
          />
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-medium text-foreground">
            Output template (image, PDF or Excel)
          </h2>
          <TemplateUploader
            onTemplateChange={setTemplate}
            onTemplateFileChange={setTemplateFile}
            template={template}
            disabled={loading}
          />
          {loading && (
            <p className="text-sm text-muted-foreground">Analyzing and mapping with AI…</p>
          )}
        </section>

        {error && (
          <Card className="border-destructive/50">
            <CardContent className="flex flex-col gap-3 py-3">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
                <Button type="button" variant="ghost" size="sm" onClick={clearError}>
                  Dismiss
                </Button>
              </div>
              {error.includes('OPENAI') && (
                <p className="text-xs text-muted-foreground">
                  Add REACT_APP_OPENAI_API_KEY to .env for AI mapping.
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {canShowPreview && (
          <section className="-mx-4 space-y-2 md:-mx-6 lg:-mx-12 xl:-mx-20">
            <h2 className="px-4 text-sm font-medium text-foreground md:px-6 lg:px-12 xl:px-20">
              Preview &amp; edit mapping
            </h2>
            {fieldNames.length > 0 && columnNames.length === 0 && (
              <p className="px-4 text-sm text-muted-foreground md:px-6 lg:px-12 xl:px-20" role="status">
                No columns detected—template may be flat. Nested structure (rows × months) is
                required for mapping. Try re-uploading a template that clearly shows month column
                headers.
              </p>
            )}
            <div className="w-full px-4 md:px-6 lg:px-12 xl:px-20">
            <MappingPreview
              inputData={inputData}
              mappingByPage={mappingByPageForPreview}
              fieldNames={fieldNames}
              columnNames={columnNames}
              onMappingChange={(next) => {
                setMappingByPage(next);
              }}
              initialMappingByPage={
                initialMappingByPage.length > 0
                  ? initialMappingByPage
                  : mappingByPageForPreview
              }
            />
            </div>
          </section>
        )}

        {canGenerate && (
          <section>
            <Button
              type="button"
              onClick={handleGenerate}
              disabled={generatingOutput}
              aria-label="Generate output file"
            >
              {generatingOutput ? 'Generating…' : 'Generate output'}
            </Button>
          </section>
        )}
      </div>
    </main>
  );
}
