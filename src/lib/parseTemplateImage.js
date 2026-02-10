/**
 * Get approximate vertical position (y) of a word from its bounding box for line grouping.
 * @param {{ vertices?: Array<{x?: number, y?: number}>, normalizedVertices?: Array<{x?: number, y?: number}> } | null} boundingBox
 * @returns {number} Top y or 0
 */
function getWordY(boundingBox) {
  if (!boundingBox) return 0;
  const verts = boundingBox.vertices || boundingBox.normalizedVertices || [];
  if (verts.length === 0) return 0;
  const ys = verts.map((v) => (v.y != null ? v.y : 0)).filter((y) => y > 0 || verts.length === 1);
  return ys.length ? Math.min(...ys) : 0;
}

/**
 * Get approximate horizontal position (x) of a word from its bounding box.
 * @param {{ vertices?: Array<{x?: number, y?: number}>, normalizedVertices?: Array<{x?: number, y?: number}> } | null} boundingBox
 * @returns {number} Left x or 0
 */
function getWordX(boundingBox) {
  if (!boundingBox) return 0;
  const verts = boundingBox.vertices || boundingBox.normalizedVertices || [];
  if (verts.length === 0) return 0;
  const xs = verts.map((v) => (v.x != null ? v.x : 0)).filter((x) => x > 0 || verts.length === 1);
  return xs.length ? Math.min(...xs) : 0;
}

/** Month/period pattern for header detection (e.g. Jan-22, Mar-22). */
const MONTH_CELL_REGEX = /[A-Za-z]{3}-\d{2}/;

/**
 * Parse template table structure from Vision API word annotations (bounding boxes).
 * Clusters words into rows by y, then into cells by x; detects month header row and builds nested fields.
 * @param {Array<{ description: string, boundingBox: object | null }>} annotations - Word-level textAnnotations from Vision API
 * @param {string} fullText - Full OCR text (unused; for fallback or logging)
 * @returns {{ nestedFields: Record<string, Record<string, string>>, columnNames: string[] } | null}
 */
export function parseTableFromAnnotations(annotations, fullText) {
  if (!annotations?.length) return null;

  const withPos = annotations.map((ann) => ({
    text: (ann.description || '').trim(),
    y: getWordY(ann.boundingBox),
    x: getWordX(ann.boundingBox),
  })).filter((a) => a.text);

  if (withPos.length === 0) return null;

  withPos.sort((a, b) => a.y - b.y || a.x - b.x);

  const yTolerance = 20;
  const xGap = 40;
  const rows = [];
  let currentRow = [];
  let prevY = withPos[0].y;

  withPos.forEach((item) => {
    if (currentRow.length && Math.abs(item.y - prevY) > yTolerance) {
      rows.push(currentRow);
      currentRow = [];
    }
    currentRow.push(item);
    prevY = item.y;
  });
  if (currentRow.length) rows.push(currentRow);

  const rowCells = rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const cells = [];
    let cellWords = [];
    let prevX = -1e9;
    row.forEach((item) => {
      if (cellWords.length && item.x - prevX > xGap) {
        cells.push(cellWords.map((w) => w.text).join(' ').trim());
        cellWords = [];
      }
      cellWords.push(item);
      prevX = item.x;
    });
    if (cellWords.length) cells.push(cellWords.map((w) => w.text).join(' ').trim());
    return cells;
  });

  const headerRowIdx = rowCells.findIndex((cells) =>
    cells.some((c) => MONTH_CELL_REGEX.test(c))
  );
  if (headerRowIdx < 0) return null;

  const columnNames = rowCells[headerRowIdx]
    .map((c) => c.trim())
    .filter((c) => MONTH_CELL_REGEX.test(c));
  if (columnNames.length === 0) return null;

  const nestedFields = {};
  for (let i = headerRowIdx + 1; i < rowCells.length; i++) {
    const cells = rowCells[i];
    const fieldName = (cells[0] || '').trim();
    if (!fieldName) continue;
    nestedFields[fieldName] = {};
    columnNames.forEach((col) => {
      nestedFields[fieldName][col] = '';
    });
  }
  if (Object.keys(nestedFields).length === 0) return null;

  return { nestedFields, columnNames };
}

/**
 * Build lines of text from word annotations by grouping words on the same visual line (similar y).
 * @param {Array<{ description: string, boundingBox: object | null }>} textAnnotations
 * @param {number} lineTolerance - Max y-diff to consider same line (absolute or scale)
 * @returns {string[]} One string per line
 */
function linesFromTextAnnotations(textAnnotations, lineTolerance = 15) {
  if (!textAnnotations?.length) return [];
  const withY = textAnnotations.map((w) => ({ text: w.description, y: getWordY(w.boundingBox) }));
  withY.sort((a, b) => a.y - b.y);
  const lines = [];
  let currentLine = [];
  let lastY = -1e9;
  for (const { text, y } of withY) {
    if (currentLine.length && y - lastY > lineTolerance) {
      lines.push(currentLine.map((t) => t.text).join(' ').trim());
      currentLine = [];
    }
    currentLine.push({ text });
    lastY = y;
  }
  if (currentLine.length) {
    lines.push(currentLine.map((t) => t.text).join(' ').trim());
  }
  return lines.filter(Boolean);
}

/**
 * Extract field labels from a list of lines using "Label:" regex.
 * @param {string[]} lines
 * @returns {{ outputFields: Record<string, string>, fieldNames: string[] }}
 */
function parseFieldsFromLines(lines) {
  const outputFields = {};
  const fieldNames = [];
  const labelRegex = /^([A-Za-z0-9_\s]+):\s*$/;
  const seen = new Set();
  for (const line of lines) {
    const m = line.match(labelRegex);
    if (!m) continue;
    const label = m[1].trim();
    if (!label) continue;
    const key = label.toLowerCase().replace(/\s+/g, '_');
    if (seen.has(key)) continue;
    seen.add(key);
    const displayName = label.trim();
    outputFields[displayName] = '';
    fieldNames.push(displayName);
  }
  return { outputFields, fieldNames };
}

/**
 * Parse template OCR text to extract field labels (e.g. "Name:", "Address:").
 * Returns an object with empty values keyed by display name and a list of field names.
 * When textAnnotations (bounding box data from Vision API) are provided, lines are built from
 * word positions for more accurate structured parsing.
 * @param {string} templateText - Full OCR text from template image/PDF
 * @param {Array<{ description: string, boundingBox: object | null }>} [textAnnotations] - Optional word-level annotations from Vision API
 * @returns {{ outputFields: Record<string, string>, fieldNames: string[] }}
 */
export function parseTemplateFieldsFromText(templateText, textAnnotations) {
  const outputFields = {};
  const fieldNames = [];
  const hasAnnotations = Array.isArray(textAnnotations) && textAnnotations.length > 0;

  if (hasAnnotations) {
    const lines = linesFromTextAnnotations(textAnnotations);
    const parsed = parseFieldsFromLines(lines);
    Object.assign(outputFields, parsed.outputFields);
    fieldNames.push(...parsed.fieldNames);
  }

  const text = templateText?.trim() || '';
  if (!text && fieldNames.length > 0) {
    return { outputFields, fieldNames };
  }
  if (!text) {
    return { outputFields, fieldNames };
  }

  // When no annotations or no fields from annotations: use full text with regex/splitting
  if (fieldNames.length === 0) {
    const labelRegex = /^([A-Za-z0-9_\s]+):\s*$/gm;
    const matches = [...text.matchAll(labelRegex)];
    const seen = new Set();
    for (const m of matches) {
      const label = m[1].trim();
      if (!label) continue;
      const key = label.toLowerCase().replace(/\s+/g, '_');
      if (seen.has(key)) continue;
      seen.add(key);
      const displayName = label.trim();
      outputFields[displayName] = '';
      fieldNames.push(displayName);
    }
  }

  if (fieldNames.length === 0) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const unique = [...new Set(lines)].slice(0, 30);
    unique.forEach((line) => {
      const key = line.toLowerCase().replace(/\s+/g, '_').slice(0, 50);
      if (!key) return;
      outputFields[line] = '';
      fieldNames.push(line);
    });
  }

  return { outputFields, fieldNames };
}

/**
 * Month/period header pattern (e.g. "Actual Jan-22", "Jan-22", "Mar-22").
 * @type {RegExp}
 */
const MONTH_HEADER_REGEX = /(?:Actual\s+)?([A-Za-z]{3}-\d{2})/g;

/**
 * Parse template text into a nested structure (rows × columns) for table-like templates.
 * With OpenAI key: uses AI to extract rows and columns. Without: uses local heuristics (month headers + row splitting).
 * @param {string} templateText - Full OCR text from template
 * @returns {Promise<{ nestedFields: Record<string, Record<string, string>>, columnNames: string[] } | null>}
 *   Nested object (row -> column -> "") and column names, or null if not table-like
 */
export async function parseTemplateFieldsStructured(templateText) {
  const text = (templateText || '').trim();
  if (!text) return null;

  const openaiKey = process.env.REACT_APP_OPENAI_API_KEY;
  if (openaiKey) {
    try {
      return await parseTemplateStructuredWithOpenAI(text, openaiKey);
    } catch {
      // Fallback to local parsing
    }
  }
  return parseTemplateStructuredLocal(text);
}

/**
 * Local table parsing: find the first line that has month headers (Jan-22, Mar-22, etc.),
 * then treat following lines as data rows. Handles "Actual Actual Actual" on line 0 and "Jan-22 Mar-22 Jun-22" on line 1.
 * @param {string} text
 * @returns {{ nestedFields: Record<string, Record<string, string>>, columnNames: string[] } | null}
 */
function parseTemplateStructuredLocal(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;

  let headerLineIndex = -1;
  let columnNames = [];
  for (let i = 0; i < Math.min(lines.length, 10); i++) {
    const monthMatches = [...lines[i].matchAll(MONTH_HEADER_REGEX)];
    if (monthMatches.length > 0) {
      columnNames = monthMatches.map((m) => m[1]);
      headerLineIndex = i;
      break;
    }
  }
  if (columnNames.length === 0 || headerLineIndex < 0) return null;

  const nestedFields = {};
  for (let i = headerLineIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    const parts = line.split(/\s{2,}|\t/).filter(Boolean);
    if (parts.length === 0) continue;
    const rowName = parts[0].trim();
    if (!rowName) continue;
    nestedFields[rowName] = {};
    columnNames.forEach((col) => {
      nestedFields[rowName][col] = '';
    });
  }
  if (Object.keys(nestedFields).length === 0) return null;
  return { nestedFields, columnNames };
}

/**
 * Use OpenAI to extract template as nested JSON (rows and columns).
 * @param {string} templateText
 * @param {string} apiKey
 * @returns {Promise<{ nestedFields: Record<string, Record<string, string>>, columnNames: string[] }>}
 */
async function parseTemplateStructuredWithOpenAI(templateText, apiKey) {
  const prompt = `Extract fields from this template text as a nested JSON object.
Identify rows (e.g. "Revenue Stream2", "Gross Margin %") and columns (e.g. months like "Jan-22", "Mar-22", "Jun-22").
For each row name, create a sub-object with each column name as key and empty string "" as value.
Handle missing or extra columns gracefully. Output only valid JSON, no markdown or explanation.

Template text:
"""
${templateText.slice(0, 6000)}
"""

JSON:`;
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'gpt-3.5-turbo',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0,
    }),
  });
  if (!response.ok) {
    const err = await response.text();
    throw new Error(err || 'OpenAI template parse failed');
  }
  const data = await response.json();
  const content = (data.choices?.[0]?.message?.content?.trim() || '{}').replace(
    /^```\w*\n?|\n?```$/g,
    ''
  ).trim();
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const nestedFields = {};
  const columnSet = new Set();
  for (const [rowName, cellObj] of Object.entries(parsed)) {
    if (!rowName) continue;
    if (cellObj && typeof cellObj === 'object' && !Array.isArray(cellObj)) {
      nestedFields[rowName] = {};
      for (const [col, val] of Object.entries(cellObj)) {
        columnSet.add(col);
        nestedFields[rowName][col] = typeof val === 'string' ? val : '';
      }
    } else {
      nestedFields[rowName] = {};
    }
  }
  const columnNames = [...columnSet];
  columnNames.forEach((col) => {
    Object.keys(nestedFields).forEach((row) => {
      if (nestedFields[row][col] === undefined) nestedFields[row][col] = '';
    });
  });
  return { nestedFields, columnNames };
}
