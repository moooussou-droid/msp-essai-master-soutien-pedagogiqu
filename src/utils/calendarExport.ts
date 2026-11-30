import { escapeSpreadsheetCsvCell } from './csvSafety';

export interface CalendarExportEvent {
  date: string;
  title: string;
  type: string;
  note?: string;
}

/** Build the printable calendar using DOM text nodes, never HTML interpolation. */
export function renderCalendarPrintDocument(
  doc: Document,
  events: readonly CalendarExportEvent[],
  typeLabels: Readonly<Record<string, string>>,
): void {
  doc.documentElement.lang = 'fr';

  const meta = doc.createElement('meta');
  meta.setAttribute('charset', 'utf-8');

  const title = doc.createElement('title');
  title.textContent = 'Calendrier académique';

  const style = doc.createElement('style');
  style.textContent = [
    'body{font-family:Arial,sans-serif;padding:24px;color:#111827}',
    'h1{color:#047857}',
    'table{width:100%;border-collapse:collapse}',
    'td,th{border:1px solid #ddd;padding:8px;font-size:12px;text-align:left;vertical-align:top}',
    'th{background:#d1fae5}',
    '@media print{body{padding:0}thead{display:table-header-group}tr{break-inside:avoid}}',
  ].join('\n');
  doc.head.replaceChildren(meta, title, style);

  const heading = doc.createElement('h1');
  heading.textContent = 'Calendrier académique béninois';

  const table = doc.createElement('table');
  table.setAttribute('aria-label', 'Calendrier académique');
  const thead = doc.createElement('thead');
  const headerRow = doc.createElement('tr');
  for (const label of ['Date', 'Type', 'Titre', 'Note']) {
    const th = doc.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    headerRow.append(th);
  }
  thead.append(headerRow);

  const tbody = doc.createElement('tbody');
  for (const event of events) {
    const row = doc.createElement('tr');
    const values = [
      event.date,
      typeLabels[event.type] ?? 'Autre',
      event.title,
      event.note ?? '',
    ];
    for (const value of values) {
      const cell = doc.createElement('td');
      cell.textContent = String(value ?? '');
      row.append(cell);
    }
    tbody.append(row);
  }

  table.append(thead, tbody);
  doc.body.replaceChildren(heading, table);
}

/**
 * CSV fields are always quoted, and spreadsheet formulas are forced to text.
 * The apostrophe is prepended before whitespace/control characters so formula
 * prefixes cannot be re-enabled by a spreadsheet's whitespace trimming.
 */
export function escapeCalendarCsvCell(value: unknown): string {
  return escapeSpreadsheetCsvCell(value);
}

export function buildCalendarCsv(
  events: readonly CalendarExportEvent[],
  typeLabels: Readonly<Record<string, string>>,
): string {
  const rows: unknown[][] = [
    ['Date', 'Type', 'Titre', 'Note'],
    ...events.map((event) => [
      event.date,
      typeLabels[event.type] ?? 'Autre',
      event.title,
      event.note ?? '',
    ]),
  ];
  return rows.map((row) => row.map(escapeCalendarCsvCell).join(';')).join('\n');
}
