import { fileToBase64 } from '@/lib/utils';

const VISION_FEATURE_TYPE = 'TEXT_DETECTION';

/**
 * Get Vision API key from env (supports both common names).
 * @returns {string|null}
 */
function getVisionApiKey() {
  return (
    process.env.REACT_APP_GOOGLE_VISION_API_KEY || process.env.REACT_APP_VISION_API_KEY || null
  );
}

/**
 * Extract OCR text from a base64 image via Google Cloud Vision API (fetch from browser).
 * @param {string} imageBase64 - Base64 string or data URL (prefix stripped if present)
 * @returns {Promise<string>} Extracted full text
 * @throws {Error} On missing key, API error, quota, or invalid image
 */
export async function extractOCR(imageBase64) {
  const apiKey = getVisionApiKey();
  if (!apiKey) {
    throw new Error(
      'Google Vision API key is not configured. Add REACT_APP_GOOGLE_VISION_API_KEY to .env'
    );
  }
  const content = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
  const url = `https://vision.googleapis.com/v1/images:annotate?key=${apiKey}`;
  const response = await fetch(url, {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          image: { content },
          features: [{ type: VISION_FEATURE_TYPE }],
        },
      ],
    }),
    headers: { 'Content-Type': 'application/json' },
  });

  const data = await response.json();

  if (!response.ok) {
    let msg = data?.error?.message || `Vision API error (${response.status}).`;
    if (response.status === 401) {
      msg =
        'Vision API returned 401 Unauthorized. Check that your API key is valid and that the Cloud Vision API is enabled for your project at https://console.cloud.google.com/apis/library/vision.googleapis.com';
    } else if (response.status === 403) {
      msg =
        'Vision API access denied. (1) Link a billing account to your project (Billing → Your projects). (2) If the key has HTTP referrer restrictions, add http://localhost:3000/* for local dev.';
    }
    throw new Error(msg);
  }

  const first = data.responses?.[0];
  if (first?.error) {
    const msg = first.error.message || 'Vision API error';
    throw new Error(msg);
  }
  const raw = first?.fullTextAnnotation?.text ?? '';
  return normalizeOcrLocale(raw);
}

/**
 * Post-process OCR text: fix locale-style decimals in percentages (e.g. "65,44%" -> "65.44%").
 * @param {string} text
 * @returns {string}
 */
function normalizeOcrLocale(text) {
  if (!text || typeof text !== 'string') return text;
  return text.replace(/(\d+),(\d+)%/g, '$1.$2%');
}

/**
 * Extract raw OCR text from an image using Google Cloud Vision API.
 * @param {File} imageFile - Image file (e.g. JPEG, PNG)
 * @returns {Promise<{ text: string }>} Extracted full text
 * @throws {Error} On API error or missing key
 */
export async function extractTextFromImage(imageFile) {
  const base64Image = await fileToBase64(imageFile);
  const text = await extractOCR(base64Image);
  return { text };
}

/**
 * Extract raw OCR text from a base64 image (e.g. canvas from PDF page).
 * @param {string} base64OrDataUrl - Base64 string or data URL (e.g. from canvas.toDataURL())
 * @returns {Promise<string>} Extracted full text
 * @throws {Error} On API error or missing key
 */
export async function extractTextFromBase64(base64OrDataUrl) {
  return extractOCR(base64OrDataUrl);
}

/**
 * Flatten word-level annotations from fullTextAnnotation (pages -> blocks -> paragraphs -> words).
 * Each word has description (text) and boundingBox (vertices). BoundingPoly may use "vertices" or "normalizedVertices".
 * @param {object} fullTextAnnotation - Vision API fullTextAnnotation
 * @returns {{ description: string, boundingBox: { vertices?: Array<{x?: number, y?: number}>, normalizedVertices?: Array<{x?: number, y?: number}> } }[]}
 */
function wordsFromFullTextAnnotation(fullTextAnnotation) {
  const words = [];
  const pages = fullTextAnnotation?.pages || [];
  for (const page of pages) {
    const blocks = page.blocks || [];
    for (const block of blocks) {
      const paragraphs = block.paragraphs || [];
      for (const paragraph of paragraphs) {
        const paragraphWords = paragraph.words || [];
        for (const word of paragraphWords) {
          const symbols = word.symbols || [];
          const description = symbols.map((s) => s.text || '').join('');
          const boundingBox = word.boundingBox || word.boundingPoly || null;
          if (description || boundingBox) {
            words.push({ description, boundingBox });
          }
        }
      }
    }
  }
  return words;
}

/**
 * Extract OCR text and word-level annotations (bounding boxes) from a base64 image.
 * Uses the same Vision API call as extractOCR; returns full text plus structured words for template parsing.
 * @param {string} imageBase64 - Base64 string or data URL (prefix stripped if present)
 * @returns {Promise<{ text: string, textAnnotations: Array<{ description: string, boundingBox: object | null }> }>}
 * @throws {Error} On missing key, API error, or invalid image
 */
export async function extractOCRWithStructure(imageBase64) {
  const apiKey = getVisionApiKey();
  if (!apiKey) {
    throw new Error(
      'Google Vision API key is not configured. Add REACT_APP_GOOGLE_VISION_API_KEY to .env'
    );
  }
  const content = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
  const url = `https://vision.googleapis.com/v1/images:annotate?key=${apiKey}`;
  const response = await fetch(url, {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          image: { content },
          features: [{ type: VISION_FEATURE_TYPE }],
        },
      ],
    }),
    headers: { 'Content-Type': 'application/json' },
  });

  const data = await response.json();

  if (!response.ok) {
    let msg = data?.error?.message || `Vision API error (${response.status}).`;
    if (response.status === 401) {
      msg =
        'Vision API returned 401 Unauthorized. Check that your API key is valid and that the Cloud Vision API is enabled for your project at https://console.cloud.google.com/apis/library/vision.googleapis.com';
    } else if (response.status === 403) {
      msg =
        'Vision API access denied. (1) Link a billing account to your project (Billing → Your projects). (2) If the key has HTTP referrer restrictions, add http://localhost:3000/* for local dev.';
    }
    throw new Error(msg);
  }

  const first = data.responses?.[0];
  if (first?.error) {
    throw new Error(first.error.message || 'Vision API error');
  }

  const fullTextAnnotation = first?.fullTextAnnotation;
  const raw = fullTextAnnotation?.text ?? '';
  const text = normalizeOcrLocale(raw);
  const textAnnotations = fullTextAnnotation ? wordsFromFullTextAnnotation(fullTextAnnotation) : [];

  return { text, textAnnotations };
}

/**
 * Extract text and word annotations from an image file (for template parsing with bounding boxes).
 * @param {File} imageFile - Image file (e.g. JPEG, PNG)
 * @returns {Promise<{ text: string, textAnnotations: Array<{ description: string, boundingBox: object | null }> }>}
 */
export async function extractTextFromImageWithStructure(imageFile) {
  const base64Image = await fileToBase64(imageFile);
  return extractOCRWithStructure(base64Image);
}

/**
 * Extract text and word annotations from base64/data URL (e.g. first page of PDF as image).
 * @param {string} base64OrDataUrl - Base64 string or data URL
 * @returns {Promise<{ text: string, textAnnotations: Array<{ description: string, boundingBox: object | null }> }>}
 */
export async function extractTextFromBase64WithStructure(base64OrDataUrl) {
  const content = base64OrDataUrl.includes(',') ? base64OrDataUrl.split(',')[1] : base64OrDataUrl;
  return extractOCRWithStructure(content || base64OrDataUrl);
}
