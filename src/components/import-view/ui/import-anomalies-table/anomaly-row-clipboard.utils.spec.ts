import {
  AnomalyRowProjectInfo,
  AnomalyRowServiceFigures,
  buildAnomalyRowClipboardPayload,
} from './anomaly-row-clipboard.utils';

describe('buildAnomalyRowClipboardPayload', () => {
  it('formats all 8 columns in order for TSV and HTML table paste', () => {
    const project: AnomalyRowProjectInfo = {
      project_code: 'PRJ-001',
      project_name: 'Refonte Portail',
      project_manager: 'Alice Martin',
      jira_references: ['SUIVI-123', 'SUIVI-456'],
    };
    const service: AnomalyRowServiceFigures = {
      initial_jh: 10,
      revised_jh: 12.5,
      previsionnel_jh: 15.25,
      consomme_jh: 16,
    };

    const result = buildAnomalyRowClipboardPayload(project, service);

    expect(result.cells).toEqual([
      'PRJ-001',
      'Refonte Portail',
      'Alice Martin',
      'SUIVI-123, SUIVI-456',
      '10',
      '12,5',
      '15,25',
      '16',
    ]);
    expect(result.tsv).toBe(
      'PRJ-001\tRefonte Portail\tAlice Martin\tSUIVI-123, SUIVI-456\t10\t12,5\t15,25\t16',
    );
    expect(result.html).toBe(
      '<table><tbody><tr><td>PRJ-001</td><td>Refonte Portail</td><td>Alice Martin</td><td>SUIVI-123, SUIVI-456</td><td>10</td><td>12,5</td><td>15,25</td><td>16</td></tr></tbody></table>',
    );
  });

  it('keeps empty cells when project manager, jira references, or figures are missing', () => {
    const project: AnomalyRowProjectInfo = {
      project_code: 'PRJ-002',
      project_name: 'Migration API',
      project_manager: null,
      jira_references: [],
    };
    const service: AnomalyRowServiceFigures = {
      initial_jh: null,
      revised_jh: 0,
      previsionnel_jh: 5.5,
      consomme_jh: null,
    };

    const result = buildAnomalyRowClipboardPayload(project, service);

    expect(result.cells).toEqual(['PRJ-002', 'Migration API', '', '', '', '0', '5,5', '']);
    expect(result.tsv).toBe('PRJ-002\tMigration API\t\t\t\t0\t5,5\t');
    expect(result.html).toBe(
      '<table><tbody><tr><td>PRJ-002</td><td>Migration API</td><td></td><td></td><td></td><td>0</td><td>5,5</td><td></td></tr></tbody></table>',
    );
  });

  it('escapes HTML special characters and sanitizes tabs/newlines', () => {
    const project: AnomalyRowProjectInfo = {
      project_code: 'PRJ-003',
      project_name: 'Projet <Alpha> & "Beta"\nLigne 2',
      project_manager: "O'Connor\tLead",
      jira_references: ['SUIVI-789'],
    };
    const service: AnomalyRowServiceFigures = {
      initial_jh: 1,
      revised_jh: 2,
      previsionnel_jh: 3,
      consomme_jh: 4,
    };

    const result = buildAnomalyRowClipboardPayload(project, service);

    expect(result.tsv).toBe(
      'PRJ-003\tProjet <Alpha> & "Beta" Ligne 2\tO\'Connor Lead\tSUIVI-789\t1\t2\t3\t4',
    );
    expect(result.html).toBe(
      '<table><tbody><tr><td>PRJ-003</td><td>Projet &lt;Alpha&gt; &amp; &quot;Beta&quot; Ligne 2</td><td>O&#39;Connor Lead</td><td>SUIVI-789</td><td>1</td><td>2</td><td>3</td><td>4</td></tr></tbody></table>',
    );
  });
});
