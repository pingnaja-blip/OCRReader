import readXlsxFile from 'read-excel-file';

/** Header-like values in first row we skip when parsing required fields */
const HEADER_LIKES = ['field', 'fields', 'required', 'required fields', 'name', 'label', 'key', 'extract'];

/** Default timeline (month) columns when Excel has no header row or only row labels */
const DEFAULT_MONTH_COLUMNS = [
  'Dec-21', 'Jan-22', 'Feb-22', 'Mar-22', 'Apr-22', 'May-22',
  'Jun-22', 'Jul-22', 'Aug-22', 'Sep-22', 'Oct-22', 'Nov-22', 'Dec-22',
];

/** Match month-year style headers: "Jan-22", "Actual Jan-22", "Dec-21", "January 2022", etc. */
function looksLikeMonthHeader(cell) {
  if (cell == null || typeof cell !== 'string') return false;
  const s = String(cell).trim();
  if (!s) return false;
  const lower = s.toLowerCase().replace(/\s+/g, ' ');
  if (/^(actual\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*[-']?\s*(20\d{2}|19\d{2}|\d{2})$/.test(lower)) return true;
  if (/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)-\d{2}$/i.test(s)) return true;
  return false;
}

/** Normalize a cell that looks like a month header to "Mon-YY" form (e.g. Jan-22). */
function normalizeMonthHeader(cell) {
  const s = String(cell).trim();
  const match = s.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*[-']?\s*(20\d{2}|19\d{2}|\d{2})/i);
  if (match) {
    const mon = match[1].slice(0, 3).toLowerCase().replace(/^./, (c) => c.toUpperCase());
    const yy = match[2].slice(-2);
    return `${mon}-${yy}`;
  }
  if (/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)-\d{2}$/i.test(s)) return s.slice(0, 6);
  return s;
}

/**
 * Format sheet rows as plain text (tab-separated cells, newline-separated rows) for display.
 * @param {Array<Array<unknown>>} rows - Raw rows from readXlsxFile
 * @returns {string}
 */
function formatSheetAsText(rows) {
  if (!rows?.length) return '';
  return rows
    .map((row) => {
      const cells = Array.isArray(row) ? row : [];
      return cells
        .map((cell) => (cell != null ? String(cell).trim() : ''))
        .join('\t');
    })
    .join('\n');
}

/**
 * Parse an Excel template file and return the list of required extraction fields plus nested structure (rows × timeline columns).
 * Expects first column to contain row/field names; first row may be a header (skipped) or timeline column headers (e.g. Jan-22, Actual Mar-22).
 * When timeline columns are detected or assumed, returns nestedFields and columnNames so the output template has a clear vertical dimension (timeline).
 * @param {File} file - Excel file (.xlsx or .xls)
 * @returns {Promise<{ fields: string[], content?: string, nestedFields?: Record<string, Record<string, string>>, columnNames?: string[], error?: string }>}
 */
export async function parseTemplateExcel(file) {
  try {
    const rows = await readXlsxFile(file);
    if (!rows?.length) {
      return { fields: [], error: 'Template file is empty.' };
    }
    const content = formatSheetAsText(rows);
    const firstRowCells = Array.isArray(rows[0]) ? rows[0].map((c) => (c != null ? String(c).trim() : '')) : [];
    const firstColumn = rows.map((row) => {
      const cell = row[0];
      if (cell == null) return '';
      return String(cell).trim();
    }).filter(Boolean);

    if (firstColumn.length === 0) {
      return { fields: [], content, error: 'No field names found in the first column.' };
    }

    const firstCell = firstColumn[0].toLowerCase();
    const skipFirstRowLabel = HEADER_LIKES.some((h) => firstCell === h || firstCell.startsWith(h + ' '));
    const fields = skipFirstRowLabel ? firstColumn.slice(1) : firstColumn;
    const uniqueFields = [...new Set(fields)];

    let columnNames = [];
    const monthLikeIndices = [];
    firstRowCells.forEach((cell, idx) => {
      if (idx === 0) return;
      if (looksLikeMonthHeader(cell)) {
        monthLikeIndices.push(idx);
        columnNames.push(normalizeMonthHeader(cell));
      }
    });
    if (columnNames.length === 0) {
      columnNames = [...DEFAULT_MONTH_COLUMNS];
    }

    const nestedFields = {};
    uniqueFields.forEach((rowName) => {
      nestedFields[rowName] = {};
      columnNames.forEach((col) => {
        nestedFields[rowName][col] = '';
      });
    });

    return {
      fields: uniqueFields,
      content,
      nestedFields,
      columnNames,
    };
  } catch (err) {
    const message = err?.message || 'Failed to read Excel file.';
    return { fields: [], error: message };
  }
}
