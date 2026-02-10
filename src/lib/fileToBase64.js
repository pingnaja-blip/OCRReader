import { getPdfPagesAsImages } from './pdfUtils';

/**
 * Convert a single file (e.g. image) to a base64 data URL.
 * Use for AI APIs (e.g. GPT-4o) that expect images as base64 strings.
 * @param {File} file - Image or other file
 * @returns {Promise<string>} Data URL (e.g. "data:image/png;base64,...")
 */
export const convertToBase64 = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
  });

/**
 * Convert a PDF file to an array of base64 data URLs, one per page.
 * Renders each page to a canvas and returns image/png data URLs for AI APIs.
 * @param {File} file - PDF file
 * @returns {Promise<string[]>} Array of data URLs (one per page)
 */
export const processPDFToBase64 = async (file) => {
  const { dataUrls } = await getPdfPagesAsImages(file);
  return dataUrls;
};
