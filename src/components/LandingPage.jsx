import { useState, useEffect } from 'react';
import { FileUploadZone } from '@/components/FileUploadZone';
import { TemplateUploadZone } from '@/components/TemplateUploadZone';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { extractTextFromImage } from '@/lib/visionApi';

export function LandingPage() {
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [template, setTemplate] = useState({ file: null, fields: [] });
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractionError, setExtractionError] = useState(null);
  const [ocrResults, setOcrResults] = useState([]);

  useEffect(() => {
    setOcrResults([]);
    setExtractionError(null);
  }, [selectedFiles]);

  const handleExtract = async () => {
    if (!selectedFiles.length) return;
    setIsExtracting(true);
    setExtractionError(null);
    setOcrResults([]);
    try {
      const results = [];
      for (let i = 0; i < selectedFiles.length; i++) {
        const file = selectedFiles[i];
        const { text } = await extractTextFromImage(file);
        results.push({ fileName: file.name, text });
      }
      setOcrResults(results);
    } catch (err) {
      setExtractionError(err.response?.data?.error?.message ?? err.message ?? 'Extraction failed');
    } finally {
      setIsExtracting(false);
    }
  };

  const copyToClipboard = (text) => {
    navigator.clipboard?.writeText(text);
  };

  return (
    <main className="min-h-screen bg-background p-4 md:p-6">
      <div className="mx-auto max-w-2xl space-y-6">
        <header className="text-center">
          <h1 className="text-2xl font-semibold text-foreground sm:text-3xl">
            OCR Reader
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Upload images and an output template to define what to extract
          </p>
        </header>

        <section className="space-y-2">
          <h2 className="text-sm font-medium text-foreground">Images</h2>
          <FileUploadZone onFileSelect={setSelectedFiles} />
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-medium text-foreground">Output template</h2>
          <TemplateUploadZone onTemplateChange={setTemplate} />
          <p className="text-xs text-muted-foreground">
            Excel first column: list each field name you want to extract (e.g. Name, Date, Amount).
          </p>
        </section>

        {selectedFiles.length > 0 && (
          <section className="space-y-2">
            <Button
              type="button"
              onClick={handleExtract}
              disabled={isExtracting}
              className="w-full sm:w-auto"
              aria-busy={isExtracting}
            >
              {isExtracting ? 'Extracting…' : 'Get OCR text'}
            </Button>
          </section>
        )}

        {extractionError && (
          <p className="text-sm text-destructive" role="alert">
            {extractionError}
          </p>
        )}

        {ocrResults.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-sm font-medium text-foreground">OCR text</h2>
            {ocrResults.map(({ fileName, text }, index) => (
              <Card key={`${fileName}-${index}`}>
                <CardHeader className="py-3">
                  <CardTitle className="text-sm font-medium">{fileName}</CardTitle>
                </CardHeader>
                <CardContent className="pt-0">
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted/30 p-3 text-sm text-foreground">
                    {text || '(No text detected)'}
                  </pre>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    onClick={() => copyToClipboard(text)}
                    aria-label={`Copy OCR text for ${fileName}`}
                  >
                    Copy text
                  </Button>
                </CardContent>
              </Card>
            ))}
          </section>
        )}

        {(selectedFiles.length > 0 || template.fields.length > 0) && !ocrResults.length && (
          <p className="text-center text-sm text-muted-foreground">
            {selectedFiles.length > 0 && `${selectedFiles.length} image(s) selected. `}
            {template.fields.length > 0 &&
              `${template.fields.length} field(s) required from template. `}
            Ready for extraction.
          </p>
        )}
      </div>
    </main>
  );
}
