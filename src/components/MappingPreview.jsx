import { useState, useCallback, useMemo } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, Undo2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

function isNestedMapping(mapping) {
  if (!mapping || typeof mapping !== 'object') return false;
  const firstVal = Object.values(mapping)[0];
  return firstVal != null && typeof firstVal === 'object' && !Array.isArray(firstVal);
}

/** Extract displayable value from cell (handles { value, cell } or plain string). */
function getCellValue(v) {
  if (v == null) return '';
  if (typeof v === 'object' && 'value' in v) return String(v.value ?? '');
  return String(v);
}

export function MappingPreview({
  inputData,
  mappingByPage,
  fieldNames,
  columnNames = [],
  onMappingChange,
  initialMappingByPage,
  className,
}) {
  const [currentPage, setCurrentPage] = useState(0);
  const [showMappingOutput, setShowMappingOutput] = useState(false);
  const pageCount = inputData?.length || 0;
  const safePage = Math.min(Math.max(0, currentPage), pageCount - 1);
  const pageData = inputData?.[safePage];
  const mapping = mappingByPage?.[safePage] ?? {};
  const initialMapping = useMemo(
    () => initialMappingByPage?.[safePage] ?? {},
    [initialMappingByPage, safePage]
  );
  const nested = isNestedMapping(mapping);

  const setField = useCallback(
    (fieldName, value) => {
      const next = (mappingByPage && [...mappingByPage]) || [];
      next[safePage] = { ...(next[safePage] ?? {}), [fieldName]: value };
      onMappingChange?.(next);
    },
    [mappingByPage, safePage, onMappingChange]
  );

  const setNestedField = useCallback(
    (rowName, colName, value) => {
      const next = (mappingByPage && [...mappingByPage]) || [];
      const page = next[safePage] ?? {};
      const row = { ...(page[rowName] ?? {}), [colName]: value };
      next[safePage] = { ...page, [rowName]: row };
      onMappingChange?.(next);
    },
    [mappingByPage, safePage, onMappingChange]
  );

  const resetToInitial = useCallback(() => {
    if (initialMappingByPage) onMappingChange?.(initialMappingByPage);
  }, [initialMappingByPage, onMappingChange]);

  const undoPage = useCallback(() => {
    const next = (mappingByPage && [...mappingByPage]) || [];
    next[safePage] = { ...initialMapping };
    onMappingChange?.(next);
  }, [mappingByPage, initialMapping, safePage, onMappingChange]);

  if (!pageCount || !fieldNames?.length) return null;

  return (
    <Card className={cn('overflow-hidden border-border', className)}>
      <CardContent className="p-0">
        <div className="flex flex-col">
          {/* Upper: image preview */}
          <div className="flex flex-col border-b border-border bg-muted/20 p-4 md:p-6">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-medium text-muted-foreground">
                Page {safePage + 1} of {pageCount}
              </span>
              <div className="flex gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
                  disabled={safePage <= 0}
                  aria-label="Previous page"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setCurrentPage((p) => Math.min(pageCount - 1, p + 1))}
                  disabled={safePage >= pageCount - 1}
                  aria-label="Next page"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
            {pageData?.previewUrl ? (
              <div className="flex min-h-[280px] justify-center">
                <img
                  src={pageData.previewUrl}
                  alt={pageData.fileName ? `Page ${safePage + 1}: ${pageData.fileName}` : `Page ${safePage + 1}`}
                  className="max-h-[560px] w-auto max-w-full rounded-lg border border-border object-contain shadow-sm md:max-h-[640px]"
                />
              </div>
            ) : (
              <div className="flex h-[280px] w-full items-center justify-center rounded-lg border border-border bg-muted/30 text-sm text-muted-foreground">
                No preview
              </div>
            )}
          </div>

          {/* Lower: editable fields */}
          <div className="flex flex-col p-4 md:p-6">
            <div className="mb-2 flex flex-col gap-1">
              <span className="text-sm font-medium text-muted-foreground">Mapped fields</span>
              {fieldNames.length > 0 && (
                <span className="text-xs text-muted-foreground" aria-hidden="true">
                  Rows: {fieldNames.join(', ')}
                  {columnNames?.length > 0 &&
                    ` · Columns: ${columnNames.slice(0, 6).join(', ')}${columnNames.length > 6 ? ' …' : ''}`}
                </span>
              )}
            </div>
            <div className="mb-2 flex items-center justify-end gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={undoPage}
                  aria-label="Revert this page to AI-mapped values"
                >
                  <Undo2 className="mr-1 h-4 w-4" />
                  Undo page
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={resetToInitial}
                  aria-label="Reset all pages to AI-mapped values"
                >
                  <RotateCcw className="mr-1 h-4 w-4" />
                  Reset all
                </Button>
            </div>
            <div className="space-y-3">
              {nested && columnNames.length > 0 ? (
                <div className="max-h-[400px] overflow-auto rounded-lg border border-border">
                  <table className="w-max table-fixed border-collapse text-sm">
                    <colgroup>
                      <col className="w-[120px] min-w-[120px]" />
                      {columnNames.map((col) => (
                        <col key={col} className="w-[140px] min-w-[140px]" />
                      ))}
                    </colgroup>
                    <thead>
                      <tr>
                        <th className="sticky left-0 z-10 border border-border bg-muted/30 px-2 py-1.5 text-left text-xs font-medium text-muted-foreground">
                          Field
                        </th>
                        {columnNames.map((col) => (
                          <th
                            key={col}
                            className="whitespace-nowrap border border-border bg-muted/30 px-2 py-1.5 text-left text-xs font-medium text-muted-foreground"
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {fieldNames.map((rowName) => (
                        <tr key={rowName}>
                          <td className="sticky left-0 z-10 border border-border bg-background px-2 py-1 text-xs font-medium text-muted-foreground">
                            {rowName}
                          </td>
                          {columnNames.map((colName) => {
                            const cellValue = getCellValue(
                              mapping[rowName]?.[colName]
                            );
                            const isEmpty = !String(cellValue).trim();
                            return (
                              <td key={colName} className="border border-border p-0">
                                <Input
                                  id={`field-${safePage}-${rowName}-${colName}`}
                                  value={cellValue}
                                  onChange={(e) =>
                                    setNestedField(rowName, colName, e.target.value)
                                  }
                                  placeholder="—"
                                  className={cn(
                                    'h-8 w-full min-w-[140px] border-0 bg-transparent px-2 py-1 text-sm focus-visible:ring-1',
                                    isEmpty && 'text-destructive placeholder:text-destructive/70'
                                  )}
                                  aria-label={`${rowName} ${colName}`}
                                />
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                fieldNames.map((name) => (
                  <div key={name}>
                    <label
                      htmlFor={`field-${safePage}-${name}`}
                      className="mb-1 block text-xs font-medium text-muted-foreground"
                    >
                      {name}
                    </label>
                    <Input
                      id={`field-${safePage}-${name}`}
                      value={getCellValue(mapping[name])}
                      onChange={(e) => setField(name, e.target.value)}
                      placeholder={`Enter ${name}`}
                      className="w-full"
                    />
                  </div>
                ))
              )}
            </div>
            <div className="mt-6 border-t border-border pt-4">
              <span className="mb-2 block text-xs font-medium text-muted-foreground">
                Mapping output (JSON)
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowMappingOutput((v) => !v)}
                aria-expanded={showMappingOutput}
                aria-label={showMappingOutput ? 'Hide mapping output' : 'Show mapping output'}
              >
                {showMappingOutput ? 'Hide' : 'Show'} mapping output
              </Button>
              {showMappingOutput && (
                <pre className="mt-3 max-h-[300px] overflow-auto rounded-md border border-border bg-muted/30 p-3 text-xs text-foreground">
                  {JSON.stringify(mapping, null, 2)}
                </pre>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
