import OpenAI from 'openai';

/**
 * Extract JSON from AI response (handles markdown code blocks).
 * @param {string} content - Raw message content
 * @returns {string} JSON string
 */
function extractJson(content) {
  if (!content || typeof content !== 'string') return '{}';
  const trimmed = content.trim();
  const codeBlock = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (codeBlock) return codeBlock[1].trim();
  return trimmed;
}

/**
 * Call OpenAI GPT-4o with one image and a text prompt; returns raw message content.
 * @param {string} imageDataUrl - Image as data URL (e.g. from canvas.toDataURL or FileReader)
 * @param {string} prompt - Text prompt
 * @returns {Promise<string>} Assistant message content
 */
export async function callMultimodalAI(imageDataUrl, prompt) {
  const apiKey = process.env.REACT_APP_OPENAI_API_KEY;
  if (!apiKey) throw new Error('REACT_APP_OPENAI_API_KEY is missing. Add it to .env');

  const openai = new OpenAI({ apiKey, dangerouslyAllowBrowser: true });
  const response = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          {
            type: 'image_url',
            image_url: { url: imageDataUrl },
          },
        ],
      },
    ],
  });
  const message = response.choices?.[0]?.message;
  if (!message?.content) throw new Error('No response from AI');
  return message.content;
}

/** Default month column keys when template is parsed flat (no columns detected). */
const DEFAULT_MONTH_COLUMNS = [
  'Dec-21', 'Jan-22', 'Feb-22', 'Mar-22', 'Apr-22', 'May-22',
  'Jun-22', 'Jul-22', 'Aug-22', 'Sep-22', 'Oct-22', 'Nov-22', 'Dec-22',
];

/**
 * Ensure template is nested (row -> { monthKey: "" }). If AI returned flat (row -> ""), convert to nested using default month columns.
 * @param {Record<string, Record<string, string> | string>} parsed - Raw parsed template
 * @returns {Record<string, Record<string, string>>} Nested template
 */
function ensureNestedTemplate(parsed) {
  if (!parsed || typeof parsed !== 'object') return {};
  const keys = Object.keys(parsed);
  if (keys.length === 0) return {};
  const firstVal = parsed[keys[0]];
  const isFlat =
    firstVal === null ||
    firstVal === undefined ||
    typeof firstVal === 'string' ||
    Array.isArray(firstVal);
  const isEmptyNested =
    typeof firstVal === 'object' &&
    firstVal !== null &&
    !Array.isArray(firstVal) &&
    Object.keys(firstVal).length === 0;
  if (isFlat || isEmptyNested) {
    return Object.fromEntries(
      keys.map((row) => [
        row,
        Object.fromEntries(DEFAULT_MONTH_COLUMNS.map((m) => [m, ''])),
      ]),
    );
  }
  return parsed;
}

const templatePrompt = `Analyze this template image. Extract only these nested fields from the table: rows "Revenue Stream2" and "Gross Margin %", columns "Jan-22", "Mar-22", and "Jun-22". Ignore all other rows and columns. Output JSON with empty strings for values, like {"Revenue Stream2": {"Jan-22": "", "Mar-22": "", "Jun-22": ""}, "Gross Margin %": {"Jan-22": "", "Mar-22": "", "Jun-22": ""}}.`;

/**
 * Parse template image to nested JSON (row -> column -> "").
 * Tailored for income statement tables (rows like Revenue Stream2, columns like months).
 * If the AI returns a flat structure, it is converted to nested using default month columns.
 * @param {string} imageDataUrl - Template image as data URL
 * @returns {Promise<Record<string, Record<string, string>>>} Nested fields with empty values
 */
export async function parseTemplateWithAI(imageDataUrl) {
  const content = await callMultimodalAI(imageDataUrl, templatePrompt);
  const jsonStr = extractJson(content);
  const parsed = JSON.parse(jsonStr);
  return ensureNestedTemplate(parsed);
}

/**
 * Ensure mapping is nested. If AI returned flat (row -> string), convert to nested using template's row/column keys with empty values.
 * @param {Record<string, Record<string, string> | string>} mapping - Parsed (and cleaned) mapping
 * @param {Record<string, Record<string, string>>} templateFields - Nested template
 * @returns {Record<string, Record<string, string>>} Nested mapping
 */
function ensureNestedMapping(mapping, templateFields) {
  if (!mapping || !templateFields || typeof mapping !== 'object') return {};
  const entries = Object.entries(mapping);
  if (entries.length === 0) return {};
  const firstVal = entries[0][1];
  const isFlat =
    firstVal === null ||
    firstVal === undefined ||
    typeof firstVal === 'string' ||
    Array.isArray(firstVal);
  const allEmptyObjects =
    !isFlat &&
    entries.every(
      ([, v]) =>
        typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length === 0,
    );
  if (!isFlat && !allEmptyObjects) return mapping;
  const result = {};
  for (const row of Object.keys(templateFields)) {
    const templateCols = templateFields[row];
    const cols =
      typeof templateCols === 'object' && templateCols !== null && !Array.isArray(templateCols)
        ? Object.keys(templateCols)
        : DEFAULT_MONTH_COLUMNS;
    const existing = mapping[row];
    const existingCols =
      typeof existing === 'object' && existing !== null && !Array.isArray(existing) ? existing : {};
    result[row] = Object.fromEntries(
      cols.map((c) => [c, existingCols[c] != null ? String(existingCols[c]) : '']),
    );
  }
  return result;
}

/**
 * Clean row/month keys and values from AI mapping for robustness.
 * Normalizes month keys (e.g. "Actual Jan-22" -> "Jan-22") and strips $ and commas from values.
 * Keeps row keys unchanged for fuzzy matching in normalizeMappingToTemplate.
 * @param {Record<string, Record<string, string> | string>} parsedMapping - Raw parsed AI response
 * @returns {Record<string, Record<string, string>>} Cleaned mapping (nested only; flat rows left as-is)
 */
export function cleanParsedMapping(parsedMapping) {
  if (!parsedMapping || typeof parsedMapping !== 'object') return {};
  const cleaned = {};
  Object.keys(parsedMapping).forEach((row) => {
    const val = parsedMapping[row];
    if (val != null && typeof val === 'object' && !Array.isArray(val)) {
      cleaned[row] = {};
      Object.keys(val).forEach((month) => {
        const cleanMonth = month
          .replace(/Actual\s*/gi, '')
          .trim()
          .replace(/\s+/g, '-')
          .slice(0, 7);
        const raw = val[month];
        const cleanVal =
          typeof raw === 'string' ? raw.replace(/\$|,/g, '').trim() : String(raw ?? '').replace(/\$|,/g, '').trim();
        cleaned[row][cleanMonth] = cleanVal;
      });
    } else {
      cleaned[row] = {};
    }
  });
  return cleaned;
}

/**
 * Map input image data to the given template structure.
 * Tailored for income statement: focus on tables, fix errors, use "" for missing.
 * @param {string} imageDataUrl - Input (e.g. income statement) image as data URL
 * @param {Record<string, Record<string, string>>} templateFields - Nested structure from template
 * @returns {Promise<Record<string, Record<string, string>>>} Filled nested mapping
 */
export async function mapInputWithAI(imageDataUrl, templateFields) {
  const nestedTemplate = ensureNestedTemplate(templateFields);
  const mappingPrompt = `Analyze this input image of an income statement. Map data only to these specified fields and months—do not include any other rows or columns.

Required rows (use these exact keys; fuzzy-match from the document if needed): ${JSON.stringify(Object.keys(nestedTemplate))}.
Required columns (month keys only): ${JSON.stringify(Object.keys(nestedTemplate[Object.keys(nestedTemplate)[0]] || {}))}.
Template structure: ${JSON.stringify(nestedTemplate)}.

CRITICAL: Your output MUST be a nested JSON object. Include ONLY the template rows and ONLY the template month columns. Ignore all other rows and columns in the input image.

Rules:
- Map only the specified rows (e.g. "Revenue Stream 2" in document -> "Revenue Stream2"; "Gross Margin %" -> "Gross Margin %") and only the specified months (e.g. Jan-22, Mar-22, Jun-22).
- For each cell, put the value as string. Remove $ and commas from numbers (e.g. "$124,048" -> "124048"). Keep % for percentages (e.g. "65.63%").
- Use "" for any cell not found or missing.
- Do not add extra rows or columns. Output only valid JSON in the nested shape above—no markdown, no explanation.`;

  const content = await callMultimodalAI(imageDataUrl, mappingPrompt);
  const jsonStr = extractJson(content);
  let parsed = JSON.parse(jsonStr);
  parsed = cleanParsedMapping(parsed);
  parsed = ensureNestedMapping(parsed, nestedTemplate);
  return parsed;
}

/**
 * Normalize a string for fuzzy key matching (trim, lowercase, collapse spaces).
 * @param {string} s
 * @returns {string}
 */
function normalizeKey(s) {
  if (typeof s !== 'string') return '';
  return s
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Try to canonicalize a month label for matching (e.g. "January 2022" -> "Jan-22").
 * Leaves already-short forms (e.g. "Jan-22") as-is for comparison.
 * @param {string} month
 * @returns {string}
 */
function normalizeMonthKey(month) {
  if (typeof month !== 'string') return '';
  const t = month.trim();
  const shortMonths = [
    'jan', 'feb', 'mar', 'apr', 'may', 'jun',
    'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
  ];
  const lower = t.toLowerCase().replace(/\s+/g, '').replace(/-/g, '');
  for (let i = 0; i < shortMonths.length; i++) {
    if (lower.startsWith(shortMonths[i]) || lower.includes(shortMonths[i])) {
      const yearMatch = t.match(/\b(20\d{2}|19\d{2}|\d{2})\b/);
      const yy = yearMatch ? String(yearMatch[1]).slice(-2) : '';
      return shortMonths[i].charAt(0).toUpperCase() + shortMonths[i].slice(1) + (yy ? '-' + yy : '');
    }
  }
  return t;
}

/**
 * Row key for matching: remove all spaces, lowercase.
 * @param {string} s
 * @returns {string}
 */
function rowKey(s) {
  if (typeof s !== 'string') return '';
  return s.replace(/\s/g, '').toLowerCase();
}

/**
 * Normalize mapping result to match template structure (row and month keys).
 * Row matching ignores spaces (e.g. "Revenue Stream 2" matches "Revenue Stream2").
 * Only desired template columns are kept. Month keys are normalized for matching.
 * @param {Record<string, Record<string, string>>} mapping - Raw AI mapping
 * @param {Record<string, Record<string, string>>} templateFields - Template structure
 * @returns {Record<string, Record<string, string>>} Normalized mapping
 */
export function normalizeMappingToTemplate(mapping, templateFields) {
  const mapped = mapping || {};
  const template = templateFields || {};
  const result = JSON.parse(JSON.stringify(template));

  Object.keys(result).forEach((row) => {
    const cleanRow = rowKey(row);
    const inputRow =
      Object.keys(mapped).find((k) => rowKey(k) === cleanRow) ||
      Object.keys(mapped).find(
        (k) =>
          normalizeKey(k) === normalizeKey(row) ||
          normalizeKey(k).replace(/\s/g, '') === normalizeKey(row).replace(/\s/g, ''),
      ) ||
      row;

    const sourceRow = mapped[inputRow];
    if (typeof sourceRow !== 'object' || sourceRow === null || Array.isArray(sourceRow)) {
      Object.keys(result[row]).forEach((col) => {
        result[row][col] = '';
      });
      return;
    }

    Object.keys(result[row]).forEach((col) => {
      const normTemplateMonth = normalizeMonthKey(col);
      const mappingColKey = Object.keys(sourceRow).find(
        (mm) => normalizeMonthKey(mm) === normTemplateMonth,
      );
      const value =
        mappingColKey != null && sourceRow[mappingColKey] != null
          ? String(sourceRow[mappingColKey])
          : (sourceRow[col] != null ? String(sourceRow[col]) : '');
      result[row][col] = value || '';
    });
  });

  // Preserve extra rows from mapping (not in template) so they display in Mapped fields
  const templateRowSet = new Set(Object.keys(template));
  Object.keys(mapped).forEach((mappingRow) => {
    const isInTemplate =
      templateRowSet.has(mappingRow) ||
      [...Object.keys(template)].some((tr) => rowKey(tr) === rowKey(mappingRow));
    if (isInTemplate) return;
    const sourceRow = mapped[mappingRow];
    if (sourceRow == null || typeof sourceRow !== 'object' || Array.isArray(sourceRow)) return;
    result[mappingRow] = {};
    Object.entries(sourceRow).forEach(([month, val]) => {
      const cleanMonth = normalizeMonthKey(month) || month;
      result[mappingRow][cleanMonth] = val != null ? String(val) : '';
    });
  });

  return result;
}

export { extractJson };
