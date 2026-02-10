import { useCallback, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

const ACCEPT = 'image/*';
const MIN_FILES = 1;
const MAX_FILES = 20;

export function FileUploadZone({ onFileSelect, className }) {
  const [files, setFiles] = useState([]);
  const [previews, setPreviews] = useState([]);
  const [error, setError] = useState(null);
  const [isDragging, setIsDragging] = useState(false);

  const revokePreviews = useCallback((urls) => {
    urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const clearAll = useCallback(() => {
    revokePreviews(previews);
    setFiles([]);
    setPreviews([]);
    setError(null);
    onFileSelect?.([]);
  }, [previews, onFileSelect, revokePreviews]);

  const removeOne = useCallback(
    (index) => {
      const newFiles = files.filter((_, i) => i !== index);
      const urlToRevoke = previews[index];
      if (urlToRevoke) URL.revokeObjectURL(urlToRevoke);
      const newPreviews = previews.filter((_, i) => i !== index);
      setFiles(newFiles);
      setPreviews(newPreviews);
      setError(null);
      onFileSelect?.(newFiles);
    },
    [files, previews, onFileSelect]
  );

  const addFiles = useCallback(
    (newFilesList) => {
      const imageFiles = Array.from(newFilesList).filter((f) => f.type.startsWith('image/'));
      const invalidCount = newFilesList.length - imageFiles.length;
      if (invalidCount > 0) {
        setError('Some files were not images and were skipped.');
      } else {
        setError(null);
      }
      const combined = [...files, ...imageFiles];
      if (combined.length > MAX_FILES) {
        setError(`Maximum ${MAX_FILES} images allowed. Only the first ${MAX_FILES} were added.`);
        combined.length = MAX_FILES;
      }
      const added = combined.slice(files.length);
      const newPreviews = added.map((f) => URL.createObjectURL(f));
      setFiles(combined);
      setPreviews([...previews, ...newPreviews].slice(0, MAX_FILES));
      onFileSelect?.(combined.slice(0, MAX_FILES));
    },
    [files, previews, onFileSelect]
  );

  const validateAndSetFiles = useCallback(
    (selectedList) => {
      setError(null);
      if (!selectedList?.length) {
        clearAll();
        return;
      }
      const imageFiles = Array.from(selectedList).filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length !== selectedList.length) {
        setError('Please select only image files (e.g. JPEG, PNG, WebP).');
      }
      if (imageFiles.length > MAX_FILES) {
        setError(`Maximum ${MAX_FILES} images. Only the first ${MAX_FILES} will be used.`);
        imageFiles.length = MAX_FILES;
      }
      revokePreviews(previews);
      const newPreviews = imageFiles.map((f) => URL.createObjectURL(f));
      setFiles(imageFiles);
      setPreviews(newPreviews);
      onFileSelect?.(imageFiles);
    },
    [onFileSelect, previews, clearAll, revokePreviews]
  );

  const handleInputChange = (e) => {
    const selected = e.target.files;
    if (selected?.length) validateAndSetFiles(selected);
    e.target.value = '';
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files;
    if (dropped?.length) addFiles(dropped);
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

  const hasFiles = files.length > 0;

  return (
    <Card className={cn('overflow-hidden border-border shadow-lg', className)}>
      <CardContent className="p-0">
        <label
          className={cn(
            'flex min-h-[140px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed transition-all duration-200 sm:min-h-[180px]',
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
            accept={ACCEPT}
            multiple
            onChange={handleInputChange}
            className="sr-only"
            aria-label="Upload image files (2 to 20)"
          />
          {!hasFiles ? (
            <>
              <div className="rounded-full bg-primary/10 p-4 ring-2 ring-primary/20">
                <Upload className="h-8 w-8 text-primary sm:h-10 sm:w-10" aria-hidden />
              </div>
              <span className="text-center text-sm font-medium text-foreground">
                Drag and drop images here, or click to browse
              </span>
              <span className="text-center text-xs text-muted-foreground">
                1–{MAX_FILES} images. JPEG, PNG, WebP, GIF
              </span>
            </>
          ) : (
            <div className="w-full p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm text-muted-foreground">
                  {files.length} of {MAX_FILES} images
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={(e) => {
                    e.preventDefault();
                    clearAll();
                  }}
                  aria-label="Remove all images"
                >
                  <X className="mr-1 h-4 w-4" />
                  Clear all
                </Button>
              </div>
              <div className="grid max-h-48 grid-cols-4 gap-2 overflow-auto sm:grid-cols-5 sm:max-h-56">
                {files.map((file, index) => (
                  <div key={`${file.name}-${index}`} className="relative">
                    <img
                      src={previews[index]}
                      alt={file.name ? `${file.name} preview` : `Image ${index + 1} preview`}
                      className="h-20 w-full rounded-lg border border-border object-cover sm:h-24"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="absolute right-1 top-1 h-6 w-6 p-0 opacity-90"
                      onClick={(e) => {
                        e.preventDefault();
                        removeOne(index);
                      }}
                      aria-label={`Remove ${file.name || 'image ' + (index + 1)}`}
                    >
                      <X className="h-3 w-3" />
                    </Button>
                  </div>
                ))}
              </div>
              {files.length < MAX_FILES && (
                <p className="mt-2 text-center text-xs text-muted-foreground">
                  Click or drag to add more (max {MAX_FILES})
                </p>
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
