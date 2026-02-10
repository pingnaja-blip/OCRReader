import { PDFDocument } from 'pdf-lib';
import * as XLSX from 'xlsx';
import readXlsxFile from 'read-excel-file';
import { downloadBlob } from '@/lib/utils';

/**
 * Flatten nested mapping (row -> column -> value) to flat (label -> value) for output.
 * @param {Record<string, string> | Record<string, Record<string, string>>} pageMapping
 * @returns {Record<string, string>}
 */
function flattenMapping(pageMapping) {
  if (!pageMapping || typeof pageMapping !== 'object') return {};
  const firstVal = Object.values(pageMapping)[0];
  if (firstVal == null || typeof firstVal !== 'object' || Array.isArray(firstVal)) {
    return pageMapping;
  }
  const flat = {};
  for (const [rowName, cols] of Object.entries(pageMapping)) {
    if (cols && typeof cols === 'object') {
      for (const [colName, value] of Object.entries(cols)) {
        if (value) flat[`${rowName} | ${colName}`] = String(value);
      }
    }
  }
  return flat;
}

/**
 * Generate filled PDF from template and per-page mappings.
 * If template has AcroForm fields, fill by name; otherwise overlay text on first page.
 * Overlay uses base position (100, 700); nested mapping cells are drawn in a grid (enhance with AI coords if needed).
 * Supports nested mapping (row × column); flattened to "Row | Col" -> value for form fields.
 * @param {File} templateFile - Template PDF file
 * @param {Record<string, string>[] | Record<string, Record<string, string>>[]} mappingByPage - One object per page (flat or nested)
 * @param {string} [filename='filled-output.pdf']
 */
export async function generateOutputPdf(templateFile, mappingByPage, filename = 'filled-output.pdf') {
  const arrayBuffer = await templateFile.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer);
  const form = pdfDoc.getForm();
  const pages = pdfDoc.getPages();

  const firstPageMapping = flattenMapping(mappingByPage?.[0] ?? {});

  // Try to fill form fields (match by field name or normalized name)
  const fieldNames = form.getFields().map((f) => f.getName());

  if (fieldNames.length > 0) {
    for (const [label, value] of Object.entries(firstPageMapping)) {
      if (!value) continue;
      const normalized = label.toLowerCase().replace(/\s+/g, '_');
      const field = form.getFieldMaybe(normalized) || form.getFieldMaybe(label);
      if (field) {
        try {
          if ('setText' in field) field.setText(String(value));
        } catch {
          // Skip if field type doesn't support setText
        }
      }
    }
    form.flatten();
  } else {
    // No form: overlay text from filtered mapping only (specific rows/columns with fixed coordinates)
    if (pages.length > 0) {
      const page = pages[0];
      const { height } = page.getSize();
      const fontSize = 12;

      const rawFirst = mappingByPage?.[0] ?? {};
      const isNested =
        rawFirst &&
        typeof rawFirst === 'object' &&
        Object.values(rawFirst).some(
          (v) => v != null && typeof v === 'object' && !Array.isArray(v)
        );

      if (isNested) {
        // Filtered cells only: fixed (x, y) per row/column to avoid overwriting other areas.
        // Adjust these coordinates to match your template PDF layout.
        const cellCoords = {
          'Revenue Stream2': { 'Jan-22': { x: 150, y: 650 }, 'Mar-22': { x: 250, y: 650 }, 'Jun-22': { x: 350, y: 650 } },
          'Gross Margin %': { 'Jan-22': { x: 150, y: 600 }, 'Mar-22': { x: 250, y: 600 }, 'Jun-22': { x: 350, y: 600 } },
        };
        const desiredRows = ['Revenue Stream2', 'Gross Margin %'];
        const desiredMonths = ['Jan-22', 'Mar-22', 'Jun-22'];

        for (const rowName of desiredRows) {
          const row = rawFirst[rowName];
          const coords = cellCoords[rowName];
          if (coords && row && typeof row === 'object') {
            for (const colName of desiredMonths) {
              const pos = coords[colName];
              const value = row[colName];
              const text = value != null ? String(value) : '';
              if (pos) {
                page.drawText(text || '', { x: pos.x, y: pos.y, size: fontSize });
              }
            }
          }
        }
      } else {
        // Flat mapping: draw label: value list from top
        const lineHeight = 18;
        let y = height - 50;
        for (const [label, value] of Object.entries(firstPageMapping)) {
          if (value) {
            page.drawText(`${label}: ${value}`, { x: 50, y, size: fontSize });
            y -= lineHeight;
          }
        }
      }
    }
  }

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  downloadBlob(blob, filename);
}

/**
 * Generate filled image from template image and mapping (draw text on canvas).
 * Supports nested mapping; flattened to "Row | Col" -> value for drawing.
 * @param {File} templateFile - Template image file
 * @param {Record<string, string> | Record<string, Record<string, string>>} mapping - Flat or nested
 * @param {string} [filename='filled-output.png']
 */
export async function generateOutputImage(templateFile, mapping, filename = 'filled-output.png') {
  const flat = flattenMapping(mapping ?? {});
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(templateFile);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      ctx.fillStyle = '#000';
      ctx.font = '16px sans-serif';
      let y = 30;
      for (const [label, value] of Object.entries(flat)) {
        if (value) {
          ctx.fillText(`${label}: ${value}`, 20, y);
          y += 24;
        }
      }
      canvas.toBlob(
        (blob) => {
          URL.revokeObjectURL(url);
          if (blob) downloadBlob(blob, filename);
          resolve();
        },
        'image/png',
        0.95
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load template image'));
    };
    img.src = url;
  });
}

/**
 * Generate filled Excel from template and mapping.
 * Template first column = row names; first row = column headers. Fills cells using nested mapping (row -> col -> value).
 * @param {File} templateFile - Template Excel file (.xlsx)
 * @param {Record<string, string> | Record<string, Record<string, string>>} mapping - Flat or nested mapping
 * @param {Record<string, Record<string, string>>} [outputFields] - Template structure (rows × columns) for locating cells
 * @param {string} [filename='filled-output.xlsx']
 */
export async function generateOutputExcel(
  templateFile,
  mapping,
  outputFields = {},
  filename = 'filled-output.xlsx'
) {
  const rows = await readXlsxFile(templateFile);
  if (!rows?.length) {
    throw new Error('Template Excel file is empty.');
  }

  const rawMapping = mapping ?? {};
  const isNested =
    rawMapping &&
    typeof rawMapping === 'object' &&
    Object.values(rawMapping).some(
      (v) => v != null && typeof v === 'object' && !Array.isArray(v)
    );

  const firstRow = Array.isArray(rows[0]) ? rows[0] : [];
  const headerRow = firstRow.map((c) => (c != null ? String(c).trim() : ''));

  const colNameToIndex = {};
  headerRow.forEach((h, i) => {
    if (i > 0 && h) colNameToIndex[h] = i;
  });

  if (Object.keys(colNameToIndex).length === 0 && outputFields) {
    const firstRowName = Object.keys(outputFields)[0];
    const cols = outputFields[firstRowName];
    if (cols && typeof cols === 'object') {
      const colNames = Object.keys(cols);
      colNames.forEach((c, i) => {
        colNameToIndex[c] = i + 1;
      });
    }
  }

  const rowNameToIndex = {};
  rows.forEach((row, i) => {
    const cell = row?.[0];
    if (cell != null) {
      const label = String(cell).trim();
      if (label) rowNameToIndex[label] = i;
    }
  });

  const data = rows.map((row) => (Array.isArray(row) ? [...row] : []));

  if (isNested) {
    for (const [rowName, cols] of Object.entries(rawMapping)) {
      if (!cols || typeof cols !== 'object' || Array.isArray(cols)) continue;
      const rowIdx = rowNameToIndex[rowName];
      if (rowIdx == null) continue;
      for (const [colName, value] of Object.entries(cols)) {
        const colIdx = colNameToIndex[colName];
        if (colIdx != null && value != null && value !== '') {
          if (!data[rowIdx]) data[rowIdx] = [];
          data[rowIdx][colIdx] = String(value);
        }
      }
    }
  } else {
    const flat = flattenMapping(rawMapping);
    for (const [label, value] of Object.entries(flat)) {
      if (!value) continue;
      const sep = label.indexOf(' | ');
      const rowName = sep >= 0 ? label.slice(0, sep) : label;
      const colName = sep >= 0 ? label.slice(sep + 3) : '';
      const rowIdx = rowNameToIndex[rowName];
      const colIdx = colName ? colNameToIndex[colName] : 1;
      if (rowIdx != null && colIdx != null) {
        if (!data[rowIdx]) data[rowIdx] = [];
        data[rowIdx][colIdx] = String(value);
      }
    }
  }

  const sheet = XLSX.utils.aoa_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, 'Sheet1');
  const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([wbout], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  downloadBlob(blob, filename);
}
