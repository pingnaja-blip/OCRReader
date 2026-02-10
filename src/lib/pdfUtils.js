import * as pdfjsLib from 'pdfjs-dist';

// Worker required by pdfjs-dist; use public copy in CRA (copy pdf.worker.mjs to public/)
if (typeof window !== 'undefined' && process.env.PUBLIC_URL) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = `${process.env.PUBLIC_URL}/pdf.worker.mjs`;
}

const SCALE = 2;

/**
 * Render a single PDF page to a canvas and return its data URL (PNG).
 * @param {import('pdfjs-dist').PDFPageProxy} page - PDF.js page object
 * @returns {Promise<string>} Data URL (image/png)
 */
async function pageToDataUrl(page) {
  const viewport = page.getViewport({ scale: SCALE });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext('2d');
  await page.render({
    canvasContext: ctx,
    viewport,
  }).promise;
  return canvas.toDataURL('image/png');
}

/**
 * Load a PDF file and return an array of image data URLs (one per page).
 * @param {File} pdfFile - PDF file
 * @returns {Promise<{ dataUrls: string[], numPages: number }>}
 */
export async function getPdfPagesAsImages(pdfFile) {
  const arrayBuffer = await pdfFile.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  const numPages = pdf.numPages;
  const dataUrls = [];
  for (let i = 1; i <= numPages; i++) {
    const page = await pdf.getPage(i);
    const dataUrl = await pageToDataUrl(page);
    dataUrls.push(dataUrl);
  }
  return { dataUrls, numPages };
}
