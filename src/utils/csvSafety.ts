/** Spreadsheet-safe CSV quoting for values that may be supplied by users. */
export function escapeSpreadsheetCsvCell(value: unknown): string {
  let text = String(value ?? '');
  // Prefix formula-like fields (including ones hidden behind leading spaces,
  // tabs, line breaks, or a BOM) with an apostrophe before normal CSV quoting.
  if (/^[\s\u0000-\u001f\u007f\ufeff]*[=+\-@]/u.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
