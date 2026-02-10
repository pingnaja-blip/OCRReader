import { useCallback, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { Upload, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

const ACCEPT = {
  'image/*': ['.jpg', '.jpeg', '.png', '.gif', '.webp'],
  'application/pdf': ['.pdf'],
};
const MAX_FILES = 20;

export function ImageUploader({ onFileSelect, disabled, className }) {
  const [files, setFiles] = useState([]);
  const [previewUrls, setPreviewUrls] = useState([]);
  const [error, setError] = useState(null);

  const onDrop = useCallback(
    (acceptedFiles, rejectedFiles) => {
      setError(null);
      if (rejectedFiles?.length) {
        setError('Some files were rejected. Use images (JPG, PNG, etc.) or PDF.');
      }
      const added = acceptedFiles.filter((f) => f.type?.startsWith('image/'));
      const newUrls = added.map((f) => URL.createObjectURL(f));
      const list = [...files, ...acceptedFiles].slice(0, MAX_FILES);
      setFiles(list);
      setPreviewUrls((prev) => {
        const next = prev.slice(0, list.length);
        while (next.length < list.length) next.push(null);
        let j = 0;
        for (let i = files.length; i < list.length; i++) {
          if (list[i].type?.startsWith('image/')) next[i] = newUrls[j++];
        }
        return next;
      });
      onFileSelect?.(list);
    },
    [files, onFileSelect]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: ACCEPT,
    maxFiles: MAX_FILES - files.length,
    disabled,
    multiple: true,
  });

  const clearAll = useCallback(() => {
    previewUrls.forEach((u) => URL.revokeObjectURL(u));
    setPreviewUrls([]);
    setFiles([]);
    setError(null);
    onFileSelect?.([]);
  }, [onFileSelect, previewUrls]);

  const removeOne = useCallback(
    (index) => {
      if (previewUrls[index]) URL.revokeObjectURL(previewUrls[index]);
      setPreviewUrls((prev) => prev.filter((_, i) => i !== index));
      const next = files.filter((_, i) => i !== index);
      setFiles(next);
      setError(null);
      onFileSelect?.(next);
    },
    [files, previewUrls, onFileSelect]
  );

  const hasFiles = files.length > 0;

  return (
    <Card className={cn('overflow-hidden border-border shadow-lg', className)}>
      <CardContent className="p-0">
        <div
          {...getRootProps()}
          className={cn(
            'flex min-h-[140px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed transition-all duration-200 sm:min-h-[180px]',
            isDragActive && 'border-primary bg-primary/10',
            !isDragActive && 'border-primary/30 hover:border-primary/60 hover:bg-accent/50',
            error && 'border-destructive/50',
            disabled && 'pointer-events-none opacity-60'
          )}
        >
          <input {...getInputProps()} aria-label="Upload images or PDF" />
          {!hasFiles ? (
            <>
              <div className="rounded-full bg-primary/10 p-4 ring-2 ring-primary/20">
                <Upload className="h-8 w-8 text-primary sm:h-10 sm:w-10" aria-hidden />
              </div>
              <span className="text-center text-sm font-medium text-foreground">
                Drag and drop images or PDF here, or click to browse
              </span>
              <span className="text-center text-xs text-muted-foreground">
                JPG, PNG, PDF — up to {MAX_FILES} files
              </span>
            </>
          ) : (
            <div className="w-full p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm text-muted-foreground">
                  {files.length} file(s)
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    clearAll();
                  }}
                  aria-label="Remove all files"
                >
                  <X className="mr-1 h-4 w-4" />
                  Clear all
                </Button>
              </div>
              <div className="grid max-h-48 grid-cols-4 gap-2 overflow-auto sm:grid-cols-5 sm:max-h-56">
                {files.map((file, index) => (
                  <div
                    key={`${file.name}-${index}`}
                    className="relative"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {file.type?.startsWith('image/') && previewUrls[index] ? (
                      <img
                        src={previewUrls[index]}
                        alt={file.name ? `${file.name} preview` : `Preview ${index + 1}`}
                        className="h-20 w-full rounded-lg border border-border object-cover sm:h-24"
                      />
                    ) : file.type?.startsWith('image/') ? (
                      <div className="h-20 w-full rounded-lg border border-border bg-muted/50 sm:h-24" />
                    ) : (
                      <div className="flex h-20 w-full items-center justify-center rounded-lg border border-border bg-muted/50 sm:h-24">
                        <span className="text-xs font-medium text-muted-foreground">PDF</span>
                      </div>
                    )}
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="absolute right-1 top-1 h-6 w-6 p-0 opacity-90"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeOne(index);
                      }}
                      aria-label={`Remove ${file.name || 'file ' + (index + 1)}`}
                    >
                      <X className="h-3 w-3" />
                    </Button>
                  </div>
                ))}
              </div>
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
