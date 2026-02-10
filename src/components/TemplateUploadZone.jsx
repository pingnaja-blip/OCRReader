import { useCallback, useState } from 'react';
import { FileSpreadsheet, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { parseTemplateExcel } from '@/lib/parseTemplateExcel';

const EXCEL_ACCEPT =
  '.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel';

export function TemplateUploadZone({ onTemplateChange, className }) {
  const [file, setFile] = useState(null);
  const [fields, setFields] = useState([]);
  const [error, setError] = useState(null);
  const [isDragging, setIsDragging] = useState(false);

  const clear = useCallback(() => {
    setFile(null);
    setFields([]);
    setError(null);
    onTemplateChange?.({ file: null, fields: [] });
  }, [onTemplateChange]);

  const handleFile = useCallback(
    async (selectedFile) => {
      if (!selectedFile) {
        clear();
        return;
      }
      setError(null);
      const result = await parseTemplateExcel(selectedFile);
      if (result.error) {
        setError(result.error);
        setFile(null);
        setFields([]);
        onTemplateChange?.({ file: null, fields: [] });
        return;
      }
      setFile(selectedFile);
      setFields(result.fields);
      onTemplateChange?.({ file: selectedFile, fields: result.fields });
    },
    [onTemplateChange, clear]
  );

  const handleInputChange = (e) => {
    const f = e.target.files?.[0];
    if (f) handleFile(f);
    e.target.value = '';
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f && isExcelType(f)) handleFile(f);
    else if (f) setError('Please upload an Excel file (.xlsx or .xls).');
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const hasFile = Boolean(file);

  return (
    <Card className={cn('overflow-hidden border-border shadow-lg', className)}>
      <CardContent className="p-0">
        <label
          className={cn(
            'flex min-h-[120px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed transition-all duration-200 sm:min-h-[140px]',
            isDragging && 'border-primary bg-primary/10',
            !isDragging && 'border-primary/30 hover:border-primary/60 hover:bg-accent/50',
            error && 'border-destructive/50'
          )}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
        >
          <input
            type="file"
            accept={EXCEL_ACCEPT}
            onChange={handleInputChange}
            className="sr-only"
            aria-label="Upload output template (Excel)"
          />
          {!hasFile ? (
            <>
              <div className="rounded-full bg-primary/10 p-3 ring-2 ring-primary/20">
                <FileSpreadsheet className="h-7 w-7 text-primary sm:h-8 sm:w-8" aria-hidden />
              </div>
              <span className="text-center text-sm font-medium text-foreground">
                Output template (Excel)
              </span>
              <span className="text-center text-xs text-muted-foreground">
                Upload .xlsx or .xls — first column = fields to extract
              </span>
            </>
          ) : (
            <div className="w-full p-4 text-left">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium text-foreground" title={file.name}>
                  {file.name}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={(e) => {
                    e.preventDefault();
                    clear();
                  }}
                  aria-label="Remove template"
                >
                  <X className="mr-1 h-4 w-4" />
                  Clear
                </Button>
              </div>
              {fields.length > 0 && (
                <div className="rounded-md border border-border bg-muted/30 px-3 py-2">
                  <p className="mb-1 text-xs font-medium text-muted-foreground">
                    Required to extract ({fields.length})
                  </p>
                  <ul className="flex flex-wrap gap-1.5 text-sm text-foreground" role="list">
                    {fields.map((name, i) => (
                      <li
                        key={`${name}-${i}`}
                        className="rounded bg-background px-2 py-0.5 font-medium"
                      >
                        {name}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </label>
        {error && (
          <p className="px-4 pb-4 text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function isExcelType(file) {
  const t = file.type?.toLowerCase() || '';
  const name = (file.name || '').toLowerCase();
  return (
    t.includes('spreadsheet') ||
    t.includes('excel') ||
    name.endsWith('.xlsx') ||
    name.endsWith('.xls')
  );
}
