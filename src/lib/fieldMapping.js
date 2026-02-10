/**
 * Map input OCR text to template: either flat (field names) or nested (rows × columns).
 * @param {string} inputText - Full OCR text from input image
 * @param {{ fieldNames?: string[], nestedFields?: Record<string, Record<string, string>>, columnNames?: string[] }} template - Template with fieldNames (flat) or nestedFields + columnNames (table)
 * @returns {Promise<Record<string, string> | Record<string, Record<string, string>>>} Flat object or nested row -> column -> value
 */
export async function mapFields(inputText, template) {
  const nestedFields = template?.nestedFields;
  const columnNames = template?.columnNames;
  const fieldNames = template?.fieldNames;

  if (nestedFields && columnNames && Object.keys(nestedFields).length > 0) {
    return mapFieldsNested(inputText, nestedFields, columnNames);
  }
  if (Array.isArray(fieldNames) && fieldNames.length > 0) {
    return mapFieldsFlat(inputText, fieldNames);
  }
  return {};
}

/**
 * Flat mapping: field name -> value (original behavior).
 * @param {string} inputText
 * @param {string[]} outputFieldNames
 * @returns {Promise<Record<string, string>>}
 */
export async function mapFieldsFlat(inputText, outputFieldNames) {
  const openaiKey = process.env.REACT_APP_OPENAI_API_KEY;
  if (openaiKey) {
    try {
      return await mapFieldsWithOpenAI(inputText, outputFieldNames, openaiKey);
    } catch {
      // Fallback to heuristics
    }
  }
  return mapFieldsHeuristic(inputText, outputFieldNames);
}

/**
 * Nested mapping: row -> column -> value for table templates.
 * @param {string} inputText
 * @param {Record<string, Record<string, string>>} nestedFields - Row -> column -> ""
 * @param {string[]} columnNames
 * @returns {Promise<Record<string, Record<string, string>>>}
 */
export async function mapFieldsNested(inputText, nestedFields, columnNames) {
  const openaiKey = process.env.REACT_APP_OPENAI_API_KEY;
  if (openaiKey) {
    try {
      return await mapFieldsNestedWithOpenAI(inputText, nestedFields, columnNames, openaiKey);
    } catch {
      // Fallback to heuristics
    }
  }
  return mapFieldsHeuristicNested(inputText, nestedFields, columnNames);
}

/**
 * Heuristic: extract key-value pairs from lines like "Label: value" or "Label value".
 * @param {string} inputText
 * @param {string[]} outputFieldNames
 * @returns {Record<string, string>}
 */
export function mapFieldsHeuristic(inputText, outputFieldNames) {
  const result = {};
  outputFieldNames.forEach((name) => {
    result[name] = '';
  });
  if (!inputText || !outputFieldNames.length) return result;

  const lines = inputText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const normalizedTargets = outputFieldNames.map((n) => n.toLowerCase().replace(/\s+/g, ''));

  for (const line of lines) {
    // Match "Label: value" or "Label : value"
    const colonMatch = line.match(/^([^:]+):\s*(.*)$/);
    if (colonMatch) {
      const label = colonMatch[1].trim().toLowerCase().replace(/\s+/g, '');
      const value = colonMatch[2].trim();
      const idx = normalizedTargets.findIndex((t) => t === label || label.includes(t) || t.includes(label));
      if (idx >= 0 && value) {
        const key = outputFieldNames[idx];
        if (!result[key]) result[key] = value;
      }
      continue;
    }
    // Fuzzy: if line starts with a known field name, rest might be value
    for (let i = 0; i < outputFieldNames.length; i++) {
      const field = outputFieldNames[i];
      if (line.toLowerCase().startsWith(field.toLowerCase() + ' ') && line.length > field.length) {
        const value = line.slice(field.length).trim();
        if (value && !result[outputFieldNames[i]]) result[outputFieldNames[i]] = value;
        break;
      }
    }
  }

  return result;
}

/**
 * Call OpenAI to map input text to output fields; return JSON object.
 * @param {string} inputText
 * @param {string[]} outputFieldNames
 * @param {string} apiKey
 * @returns {Promise<Record<string, string>>}
 */
async function mapFieldsWithOpenAI(inputText, outputFieldNames, apiKey) {
  const prompt = `Map the following extracted text to these exact field names. Output only a valid JSON object with these keys (use empty string "" if not found): ${JSON.stringify(outputFieldNames)}. Do not add any other keys or text.
Handle OCR errors: e.g. commas as decimals in numbers (65,44% -> 65.44%). Match labels fuzzy (ignore minor typos).

Extracted text:
"""
${inputText.slice(0, 4000)}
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
    throw new Error(err || 'OpenAI request failed');
  }
  const data = await response.json();
  const content = data.choices?.[0]?.message?.content?.trim() || '{}';
  const parsed = parseJsonObject(content);
  const result = {};
  outputFieldNames.forEach((name) => {
    result[name] = typeof parsed[name] === 'string' ? parsed[name] : '';
  });
  return result;
}

/**
 * Call OpenAI to map input text to nested output fields (table: rows × columns).
 * @param {string} inputText
 * @param {Record<string, Record<string, string>>} nestedFields
 * @param {string[]} columnNames
 * @param {string} apiKey
 * @returns {Promise<Record<string, Record<string, string>>>}
 */
async function mapFieldsNestedWithOpenAI(inputText, nestedFields, columnNames, apiKey) {
  const prompt = `Map data from this OCR input text (messy/semi-structured table) to the nested output fields below.
Input may have months like Dec-21, Jan-22, Feb-22, Mar-22, Apr-22, May-22 with values per row (e.g. Revenue Stream 2: $123,000 $124,048 ... aligned to those months).
Output columns are only: ${JSON.stringify(columnNames)}. Use "" for any missing month (e.g. no Jun-22 in input).
Fuzzy match row names (e.g. "Revenue Stream 2" or "Reverwe Stream 2" -> "Revenue Stream2"; "Gross Margin %" with typos).
Fix OCR errors: commas as decimals in % (65,44% -> 65.44%); keep $ for currency.
Example: For "Revenue Stream2" map to {"Jan-22": "$124,048", "Mar-22": "$134,000", "Jun-22": ""}.
Output only exact JSON matching this nested structure. No markdown, no explanation.

Output structure (fill with extracted values or ""):
${JSON.stringify(nestedFields)}

Input text:
"""
${inputText.slice(0, 4000)}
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
    throw new Error(err || 'OpenAI request failed');
  }
  const data = await response.json();
  const content = data.choices?.[0]?.message?.content?.trim() || '{}';
  const parsed = parseJsonObject(content);
  const result = {};
  for (const [rowName, cols] of Object.entries(nestedFields)) {
    result[rowName] = {};
    for (const col of columnNames) {
      const val = parsed[rowName] && typeof parsed[rowName][col] === 'string'
        ? parsed[rowName][col]
        : '';
      result[rowName][col] = val;
    }
  }
  return result;
}

/**
 * Normalize string for fuzzy match (lowercase, collapse spaces/punctuation).
 * @param {string} s
 * @returns {string}
 */
function normalizeForFuzzy(s) {
  return (s || '').toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9]/g, '');
}

/**
 * Heuristic for nested mapping: find month row in input, align value lines by index, fuzzy match row names.
 * Input is semi-structured (e.g. line with "Dec-21 Jan-22 ...", then "$123,000 $124,048 ..." per row).
 * @param {string} inputText
 * @param {Record<string, Record<string, string>>} nestedFields
 * @param {string[]} columnNames
 * @returns {Record<string, Record<string, string>>}
 */
function mapFieldsHeuristicNested(inputText, nestedFields, columnNames) {
  const result = {};
  const rowNames = Object.keys(nestedFields);
  rowNames.forEach((row) => {
    result[row] = {};
    columnNames.forEach((col) => {
      result[row][col] = '';
    });
  });
  if (!inputText) return result;

  const inputLines = inputText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const monthRegex = /[A-Za-z]{3}-\d{2}/g;
  let inputMonths = [];
  let monthLineIdx = -1;
  for (let i = 0; i < inputLines.length; i++) {
    const tokens = inputLines[i].match(monthRegex) || [];
    if (tokens.length >= 2) {
      inputMonths = tokens;
      monthLineIdx = i;
      break;
    }
  }
  if (inputMonths.length === 0) {
    inputMonths = ['Dec-21', 'Jan-22', 'Feb-22', 'Mar-22', 'Apr-22', 'May-22'];
  }

  const valueRegex = /\$?[\d,]+\.?\d*%?|[\d,]+\.?\d*%?/g;
  const normalizedRows = rowNames.map(normalizeForFuzzy);

  for (let ri = 0; ri < rowNames.length; ri++) {
    const rowName = rowNames[ri];
    const normRow = normalizedRows[ri];
    let rowLineIdx = -1;
    for (let i = 0; i < inputLines.length; i++) {
      const lineNorm = normalizeForFuzzy(inputLines[i]);
      if (lineNorm.includes(normRow) || normRow.includes(lineNorm)) {
        rowLineIdx = i;
        break;
      }
    }
    const candLine = rowLineIdx >= 0 ? inputLines[rowLineIdx] : '';
    const nextLine = rowLineIdx >= 0 && rowLineIdx + 1 < inputLines.length ? inputLines[rowLineIdx + 1] : '';
    const candValues = (candLine.match(valueRegex) || []).map((v) =>
      v.replace(/(\d),(\d)/g, '$1.$2')
    );
    const nextValues = (nextLine.match(valueRegex) || []).map((v) =>
      v.replace(/(\d),(\d)/g, '$1.$2')
    );
    const values = candValues.length >= inputMonths.length ? candValues : nextValues.length > 0 ? nextValues : candValues;
    columnNames.forEach((outCol) => {
      const inputIdx = inputMonths.indexOf(outCol);
      if (inputIdx >= 0 && values[inputIdx] !== undefined) {
        result[rowName][outCol] = values[inputIdx];
      }
    });
  }
  return result;
}

function parseJsonObject(str) {
  const stripped = str.replace(/^```\w*\n?|\n?```$/g, '').trim();
  try {
    return JSON.parse(stripped);
  } catch {
    return {};
  }
}
