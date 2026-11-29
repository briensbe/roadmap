import {
  ImportAnomaliesGroupedProject,
  ImportAnomaliesServiceRow,
} from '../../import-view.models';

export type AnomalyRowProjectInfo = Pick<
  ImportAnomaliesGroupedProject,
  'project_code' | 'project_name' | 'project_manager' | 'jira_references'
>;

export type AnomalyRowServiceFigures = Pick<
  ImportAnomaliesServiceRow,
  'initial_jh' | 'revised_jh' | 'previsionnel_jh' | 'consomme_jh'
>;

export interface AnomalyRowClipboardPayload {
  cells: string[];
  tsv: string;
  html: string;
}

function formatNumberForTable(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '';
  }
  return String(value).replace('.', ',');
}

function sanitizeTsvCell(value: string): string {
  return value.replace(/[\t\r\n]+/g, ' ').trim();
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Builds both TSV (text/plain) and HTML table (text/html) representations of an anomaly row
 * so it can be pasted seamlessly as table cells in Excel and Confluence Data Center.
 *
 * Fixed column order:
 * 1. Code projet
 * 2. Nom du projet
 * 3. Chef de projet (empty cell if unavailable)
 * 4. Référence(s) Jira (empty cell if unavailable)
 * 5. Initial (JH)
 * 6. Révisé (JH)
 * 7. Prévisionnel (JH)
 * 8. Consommé (JH)
 */
export function buildAnomalyRowClipboardPayload(
  project: AnomalyRowProjectInfo,
  service: AnomalyRowServiceFigures,
): AnomalyRowClipboardPayload {
  const jiraList = (project.jira_references ?? [])
    .map((ref) => ref.trim())
    .filter(Boolean)
    .join(', ');

  const cells: string[] = [
    project.project_code?.trim() ?? '',
    project.project_name?.trim() ?? '',
    project.project_manager?.trim() ?? '',
    jiraList,
    formatNumberForTable(service.initial_jh),
    formatNumberForTable(service.revised_jh),
    formatNumberForTable(service.previsionnel_jh),
    formatNumberForTable(service.consomme_jh),
  ];

  const tsv = cells.map(sanitizeTsvCell).join('\t');
  const htmlCells = cells.map((cell) => `<td>${escapeHtml(sanitizeTsvCell(cell))}</td>`).join('');
  const html = `<table><tbody><tr>${htmlCells}</tr></tbody></table>`;

  return { cells, tsv, html };
}

/**
 * Copies an anomaly service row to the clipboard with both text/html (for Confluence Data Center
 * and Excel rich paste) and text/plain TSV fallback.
 */
export async function copyAnomalyRowToClipboard(
  project: AnomalyRowProjectInfo,
  service: AnomalyRowServiceFigures,
): Promise<void> {
  const { html, tsv } = buildAnomalyRowClipboardPayload(project, service);

  if (
    typeof ClipboardItem !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function'
  ) {
    try {
      const item = new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([tsv], { type: 'text/plain' }),
      });
      await navigator.clipboard.write([item]);
      return;
    } catch {
      // Fallback to plain text TSV when rich clipboard write is rejected or unsupported
    }
  }

  await navigator.clipboard.writeText(tsv);
}
