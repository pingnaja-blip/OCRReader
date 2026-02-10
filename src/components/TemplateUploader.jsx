import { useCallback, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { FileSpreadsheet, FileImage, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { parseTemplateExcel } from '@/lib/parseTemplateExcel';

const ACCEPT = {
  'image/*': ['.jpg', '.jpeg', '.png', '.gif', '.webp'],
  'application/pdf': ['.pdf'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/vnd.ms-excel': ['.xls'],
};
const EXCEL_TYPES = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
];

export function TemplateUploader({
  onTemplateChange,
  onTemplateFileChange,
  template,
  disabled,
  className,
}) {
  const [file, setFile] = useState(null);
  const [fields, setFields] = useState([]);
  const [columnNames, setColumnNames] = useState([]);
  const [error, setError] = useState(null);

  const clear = useCallback(() => {
    setFile(null);
    setFields([]);
    setColumnNames([]);
    setError(null);
    onTemplateFileChange?.(null);
    onTemplateChange?.({ file: null, fields: {}, fieldNames: [], nestedFields: null, columnNames: [] });
  }, [onTemplateChange, onTemplateFileChange]);

  const handleFile = useCallback(
    async (selectedFile) => {
      if (!selectedFile) {
        clear();
        return;
      }
      setError(null);
      setFile(selectedFile);
      onTemplateFileChange?.(selectedFile);
      const isExcel =
        EXCEL_TYPES.some((t) => selectedFile.type?.includes(t)) ||
        /\.(xlsx|xls)$/i.test(selectedFile.name || '');
      if (isExcel) {
        const result = await parseTemplateExcel(selectedFile);
        if (result.error) {
          setError(result.error);
          setFile(null);
          setFields([]);
          onTemplateFileChange?.(null);
          onTemplateChange?.({ file: null, fields: {}, fieldNames: [] });
          return;
        }
        setFields(result.fields);
        setColumnNames(result.columnNames ?? []);
        onTemplateChange?.({
          file: selectedFile,
          fields: result.nestedFields ?? result.fields.reduce((acc, name) => ({ ...acc, [name]: '' }), {}),
          fieldNames: result.fields,
          nestedFields: result.nestedFields ?? null,
          columnNames: result.columnNames ?? [],
          ocrText: result.content ?? '',
        });
      } else {
        setFields([]);
        onTemplateChange?.({
          file: selectedFile,
          fields: {},
          fieldNames: [],
        });
      }
    },
    [onTemplateChange, onTemplateFileChange, clear]
  );

  const displayFieldNames = fields.length > 0 ? fields : template?.fieldNames ?? [];
  const displayColumnNames = columnNames.length > 0 ? columnNames : template?.columnNames ?? [];

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: (acceptedFiles, rejectedFiles) => {
      setError(null);
      if (rejectedFiles?.length) {
        setError('Use an image, PDF, or Excel file (.xlsx, .xls).');
        return;
      }
      const f = acceptedFiles?.[0];
      if (f) handleFile(f);
    },
    accept: ACCEPT,
    maxFiles: 1,
    disabled,
  });

  const hasFile = Boolean(file);
  const isExcel = file && EXCEL_TYPES.some((t) => file.type?.includes(t));

  return (
    <Card className={cn('overflow-hidden border-border shadow-lg', className)}>
      <CardContent className="p-0">
        <div
          {...getRootProps()}
          className={cn(
            'flex min-h-[120px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed transition-all duration-200 sm:min-h-[140px]',
            isDragActive && 'border-primary bg-primary/10',
            !isDragActive && 'border-primary/30 hover:border-primary/60 hover:bg-accent/50',
            error && 'border-destructive/50',
            disabled && 'pointer-events-none opacity-60'
          )}
        >
          <input {...getInputProps()} aria-label="Upload output template (image, PDF, or Excel)" />
          {!hasFile ? (
            <>
              <div className="rounded-full bg-primary/10 p-3 ring-2 ring-primary/20">
                <FileImage className="h-7 w-7 text-primary sm:h-8 sm:w-8" aria-hidden />
              </div>
              <span className="text-center text-sm font-medium text-foreground">
                Output template (image, PDF, or Excel)
              </span>
              <span className="text-center text-xs text-muted-foreground">
                Rows (e.g. first column) × timeline columns (e.g. Jan-22, Feb-22)
              </span>
            </>
          ) : (
            <div className="w-full p-4 text-left" onClick={(e) => e.stopPropagation()}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 truncate text-sm font-medium text-foreground" title={file.name}>
                  {isExcel ? (
                    <FileSpreadsheet className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <FileImage className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  {file.name}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    clear();
                  }}
                  aria-label="Remove template"
                >
                  <X className="mr-1 h-4 w-4" />
                  Clear
                </Button>
              </div>
              {displayFieldNames.length > 0 && (
                <div className="space-y-2 rounded-md border border-border bg-muted/30 px-3 py-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    Rows ({displayFieldNames.length})
                  </p>
                  <ul className="flex flex-wrap gap-1.5 text-sm text-foreground">
                    {displayFieldNames.map((name, i) => (
                      <li
                        key={`${name}-${i}`}
                        className="rounded bg-background px-2 py-0.5 font-medium"
                      >
                        {name}
                      </li>
                    ))}
                  </ul>
                  {displayColumnNames.length > 0 && (
                    <>
                      <p className="text-xs font-medium text-muted-foreground">
                        Timeline columns ({displayColumnNames.length})
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {displayColumnNames.slice(0, 8).join(', ')}
                        {displayColumnNames.length > 8 ? ` … +${displayColumnNames.length - 8} more` : ''}
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        {error && (
          <p className="px-4 pb-4 text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
