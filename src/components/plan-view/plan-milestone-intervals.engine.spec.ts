import {
  normalizeJalonEnvironment,
  isMajorVersionJalon,
  buildEnvironmentTimelineChips,
  getDefaultSelectedChipIds,
  buildIntervalColumns,
  buildCustomRangeColumn,
  computeMilestonesMatrix,
  MilestonesMatrixFilters,
} from './plan-milestone-intervals.engine';
import { Jalon, Projet, Equipe, Role, Personne, Charge } from '../../models/types';
import { RoleAttachmentRecord } from './plan-view.models';

describe('PlanMilestoneIntervalsEngine', () => {
  const emptyFilters: MilestonesMatrixFilters = {
    filterEquipeIds: [],
    filterProjetIds: [],
    filterResourceIds: [],
    filterStatusIds: [],
    globalSearch: '',
  };

  describe('normalizeJalonEnvironment', () => {
    it('normalise les alias legacy et standards', () => {
      expect(normalizeJalonEnvironment('LV')).toBe('livraison');
      expect(normalizeJalonEnvironment('livraison')).toBe('livraison');
      expect(normalizeJalonEnvironment('MEP')).toBe('mep');
      expect(normalizeJalonEnvironment('mep')).toBe('mep');
      expect(normalizeJalonEnvironment('LVM')).toBe('maintenance');
      expect(normalizeJalonEnvironment('maintenance')).toBe('maintenance');
      expect(normalizeJalonEnvironment('SP')).toBe('sprint');
      expect(normalizeJalonEnvironment('sprint')).toBe('sprint');
      expect(normalizeJalonEnvironment('autre')).toBe('autre');
      expect(normalizeJalonEnvironment('')).toBe('autre');
    });
  });

  describe('isMajorVersionJalon', () => {
    it('détecte les versions majeures finissant par .0 ou à 2 segments dans version ou title', () => {
      expect(isMajorVersionJalon({ version: '2026.4.0', title: 'LV 2026.4.0' })).toBeTrue();
      expect(isMajorVersionJalon({ version: '', title: 'LV 2026.1.0' })).toBeTrue();
      expect(isMajorVersionJalon({ version: '', title: 'LV 2026.5' })).toBeTrue();
      expect(isMajorVersionJalon({ version: '2027.1', title: 'MEP 2027.1' })).toBeTrue();

      expect(isMajorVersionJalon({ version: '2026.4.1', title: 'LV 2026.4.1' })).toBeFalse();
      expect(isMajorVersionJalon({ version: '2026.3.6 (mnt)', title: 'LV 2026.3.6 (mnt)' })).toBeFalse();
      expect(isMajorVersionJalon({ version: '', title: 'Sprint 46' })).toBeFalse();
      expect(isMajorVersionJalon({ version: '', title: 'tests' })).toBeFalse();
    });
  });

  describe('buildIntervalColumns (semaines ISO entières sans double comptage)', () => {
    const lvJalons: Jalon[] = [
      { id: 'lv1', title: 'LV 2026.4.0', event_type: 'livraison', event_date: '2026-06-29', description: '', version: '2026.4.0' }, // S27 (2026-06-29)
      { id: 'lv2', title: 'LV 2026.4.1', event_type: 'livraison', event_date: '2026-07-28', description: '', version: '2026.4.1' }, // S31 (2026-07-27)
      { id: 'lv3', title: 'LV 2026.5', event_type: 'livraison', event_date: '2026-09-22', description: '', version: '' }, // S39 (2026-09-21)
      { id: 'lv4', title: 'LV 2027.1', event_type: 'livraison', event_date: '2026-11-24', description: '', version: '' }, // S48 (2026-11-23)
    ];

    it('pré-sélectionne uniquement les majeures en mode Livraison et génère des colonnes disjointes', () => {
      const chips = buildEnvironmentTimelineChips(lvJalons, 'livraison', '2026-01-05', '2026-12-28');
      const selectedIds = getDefaultSelectedChipIds(chips, 'livraison');
      expect(Array.from(selectedIds)).toEqual(['lv1', 'lv3', 'lv4']);

      const cols = buildIntervalColumns({
        chips,
        selectedIds,
        env: 'livraison',
        startFromToday: false,
        todayWeekKey: '2026-06-01',
        horizonStartKey: '2026-01-05',
        horizonEndKey: '2026-12-28',
      });

      expect(cols.length).toBe(2);
      // LV 2026.4.0 (S27) -> LV 2026.5 (S39) : S28..S39 = 12 semaines
      expect(cols[0].firstWeekKey).toBe('2026-07-06');
      expect(cols[0].lastWeekKey).toBe('2026-09-21');
      expect(cols[0].weeksCount).toBe(12);
      expect(cols[0].weekRangeLabel).toBe('S28 → S39 • 12 sem.');
      expect(cols[0].skippedJalons.map((j) => j.id)).toEqual(['lv2']);

      // LV 2026.5 (S39) -> LV 2027.1 (S48) : S40..S48 = 9 semaines (zéro double comptage de S39)
      expect(cols[1].firstWeekKey).toBe('2026-09-28');
      expect(cols[1].lastWeekKey).toBe('2026-11-23');
      expect(cols[1].weeksCount).toBe(9);
      expect(cols[1].weekRangeLabel).toBe('S40 → S48 • 9 sem.');
    });

    it('fusionne les colonnes adjacentes quand un jalon majeur est sauté', () => {
      const chips = buildEnvironmentTimelineChips(lvJalons, 'livraison', '2026-01-05', '2026-12-28');
      const selectedIds = new Set(['lv1', 'lv4']); // LV 2026.5 sauté

      const cols = buildIntervalColumns({
        chips,
        selectedIds,
        env: 'livraison',
        startFromToday: false,
        todayWeekKey: '2026-06-01',
        horizonStartKey: '2026-01-05',
        horizonEndKey: '2026-12-28',
      });

      expect(cols.length).toBe(1);
      expect(cols[0].weeksCount).toBe(21); // 12 + 9
      expect(cols[0].skippedJalons.map((j) => j.id)).toEqual(['lv2', 'lv3']);
    });

    it('gère les jalons tombant dans la même semaine ISO sans créer de colonne vide', () => {
      const sameWeekJalons: Jalon[] = [
        { id: 'a', title: 'LV 2026.4.0', event_type: 'livraison', event_date: '2026-06-29', description: '', version: '2026.4.0' },
        { id: 'b', title: 'LV 2026.5.0', event_type: 'livraison', event_date: '2026-07-28', description: '', version: '2026.5.0' },
        { id: 'c', title: 'LV 2026.5.0 bis', event_type: 'livraison', event_date: '2026-07-30', description: '', version: '2026.5.0' },
      ];
      const chips = buildEnvironmentTimelineChips(sameWeekJalons, 'livraison', null, null);
      const cols = buildIntervalColumns({
        chips,
        selectedIds: new Set(['a', 'b', 'c']),
        env: 'livraison',
        startFromToday: false,
        todayWeekKey: '2026-06-01',
        horizonStartKey: null,
        horizonEndKey: null,
      });

      expect(cols.length).toBe(1);
      expect(cols[0].weeksCount).toBe(4);
      expect(cols[0].endJalons.length).toBe(2);
    });

    it('gère les Sprints avec début inclus et veille du sprint suivant exclue', () => {
      const sprints: Jalon[] = [
        { id: 'sp43', title: 'Sprint 43', event_type: 'sprint', event_date: '2026-04-20', description: '', version: '' }, // S17
        { id: 'sp44', title: 'Sprint 44', event_type: 'sprint', event_date: '2026-05-11', description: '', version: '' }, // S20
        { id: 'sp45', title: 'Sprint 45', event_type: 'sprint', event_date: '2026-06-01', description: '', version: '' }, // S23
      ];
      const chips = buildEnvironmentTimelineChips(sprints, 'sprint', '2026-01-05', '2026-12-28');
      const selectedIds = getDefaultSelectedChipIds(chips, 'sprint');
      expect(selectedIds.size).toBe(3);

      const cols = buildIntervalColumns({
        chips,
        selectedIds,
        env: 'sprint',
        startFromToday: false,
        todayWeekKey: '2026-04-06',
        horizonStartKey: '2026-01-05',
        horizonEndKey: '2026-12-28',
      });

      expect(cols.length).toBe(2);
      expect(cols[0].weekRangeLabel).toBe('S17 → S19 • 3 sem.');
      expect(cols[1].weekRangeLabel).toBe('S20 → S22 • 3 sem.');
    });

    it('ajoute une première colonne depuis Aujourd’hui lorsque startFromToday est activé', () => {
      const chips = buildEnvironmentTimelineChips(lvJalons, 'livraison', '2026-01-05', '2026-12-28');
      const cols = buildIntervalColumns({
        chips,
        selectedIds: new Set(['lv1', 'lv3']),
        env: 'livraison',
        startFromToday: true,
        todayWeekKey: '2026-06-15', // S25
        horizonStartKey: '2026-01-05',
        horizonEndKey: '2026-12-28',
      });

      expect(cols.length).toBe(2);
      expect(cols[0].title).toBe("Aujourd'hui → LV 2026.4.0");
      expect(cols[0].weekRangeLabel).toBe('S25 → S27 • 3 sem.');
      expect(cols[1].weekRangeLabel).toBe('S28 → S39 • 12 sem.');
    });
  });

  describe('buildCustomRangeColumn', () => {
    it('calcule une plage libre entre 2 livraisons et liste les jalons intermédiaires traversés', () => {
      const jalons: Jalon[] = [
        { id: 'lv1', title: 'LV 2026.4.0', event_type: 'livraison', event_date: '2026-06-29', description: '', version: '2026.4.0' },
        { id: 'lv2', title: 'LV 2026.4.1', event_type: 'livraison', event_date: '2026-07-28', description: '', version: '2026.4.1' },
        { id: 'lv3', title: 'LV 2026.5', event_type: 'livraison', event_date: '2026-09-22', description: '', version: '' },
      ];

      const res = buildCustomRangeColumn({
        start: { mode: 'jalon', jalon: jalons[0] },
        end: { mode: 'jalon', jalon: jalons[2] },
        allJalons: jalons,
        horizonStartKey: '2026-01-05',
        horizonEndKey: '2026-08-31', // S39 dépasse l'horizon -> hasOutOfHorizonWeeks = true
      });

      expect(res.isInvalidOrder).toBeFalse();
      expect(res.column).not.toBeNull();
      expect(res.column!.weeksCount).toBe(12);
      expect(res.column!.hasOutOfHorizonWeeks).toBeTrue();
      expect(res.traversedJalons.map((j) => j.id)).toEqual(['lv2']);
    });

    it('inclut la semaine de début lorsque la borne de début est une date calendrier libre', () => {
      const res = buildCustomRangeColumn({
        start: { mode: 'date', dateStr: '2026-07-01' }, // S27 (2026-06-29)
        end: { mode: 'date', dateStr: '2026-07-15' }, // S29 (2026-07-13)
        allJalons: [],
        horizonStartKey: '2026-01-05',
        horizonEndKey: '2026-12-28',
      });

      expect(res.column!.weeksCount).toBe(3); // S27, S28, S29
      expect(res.column!.hasOutOfHorizonWeeks).toBeFalse();
    });
  });

  describe('computeMilestonesMatrix', () => {
    const equipes: Equipe[] = [
      { id: 'eq1', nom: 'Alpha', code: 'ALP', service_id: 's1', departement_id: 'd1', color: '#3b82f6' },
      { id: 'eq2', nom: 'Beta', code: 'BET', service_id: 's1', departement_id: 'd1', color: '#10b981' },
    ];
    const projects: Projet[] = [
      { id: 'p1', id_projet: 1, code_projet: 'PRJ1', nom_projet: 'Projet Un', statut: 'En cours', chiffrage_initial: 0, chiffrage_revise: 0, chiffrage_previsionnel: 0, temps_consomme: 0 },
      { id: 'p2', id_projet: 2, code_projet: 'PRJ2', nom_projet: 'Projet Deux', statut: 'Planifié', chiffrage_initial: 0, chiffrage_revise: 0, chiffrage_previsionnel: 0, temps_consomme: 0 },
    ];
    const roles: Role[] = [{ id: 'r1', nom: 'Dev', jours_par_semaine: 5 }];
    const personnes: Personne[] = [
      { id: 'per1', nom: 'Dupont', prenom: 'Jean', jours_par_semaine: 4, equipe_id: 'eq1' }, // temps partiel 4j/sem
    ];
    const roleAttachments: RoleAttachmentRecord[] = [
      { id: 'att1', role_id: 'r1', equipe_id: 'eq1' },
      { id: 'att2', role_id: 'r1', equipe_id: 'eq2' },
    ];

    const charges: Charge[] = [
      // Semaine 2026-07-06 : eq1 a 1 ETP r1 (5j) sur p1 + 0.5 ETP per1 (2j) sur p2 = 7j
      { id: 'c1', projet_id: 'p1', equipe_id: 'eq1', role_id: 'r1', semaine_debut: '2026-07-06', semaine_fin: '2026-07-06', unite_ressource: 1, jours_par_semaine: 5 },
      { id: 'c2', projet_id: 'p2', equipe_id: 'eq1', personne_id: 'per1', semaine_debut: '2026-07-06', semaine_fin: '2026-07-06', unite_ressource: 0.5, jours_par_semaine: 4 },
      // Semaine 2026-07-13 : eq2 a 2 ETP r1 (10j) sur p1
      { id: 'c3', projet_id: 'p1', equipe_id: 'eq2', role_id: 'r1', semaine_debut: '2026-07-13', semaine_fin: '2026-07-13', unite_ressource: 2, jours_par_semaine: 5 },
    ];

    const capacityIndex = new Map<string, number>([
      ['eq1_role_r1_2026-07-06', 2], // 2 * 5j = 10j
      ['eq1_personne_per1_2026-07-06', 1], // 1 * 4j = 4j -> total cap eq1 S28 = 14j
      ['eq2_role_r1_2026-07-13', 1.5], // 1.5 * 5j = 7.5j -> surcapacité (-2.5j)
    ]);

    const columns = [
      {
        id: 'col1',
        title: 'Col 1',
        weekRangeLabel: 'S28 → S29 • 2 sem.',
        dateRangeLabel: '06/07 → 17/07',
        firstWeekKey: '2026-07-06',
        lastWeekKey: '2026-07-13',
        weekKeys: ['2026-07-06', '2026-07-13'],
        weeksCount: 2,
        hasOutOfHorizonWeeks: false,
        startJalons: [],
        endJalons: [],
        skippedJalons: [],
      },
    ];

    it('calcule exactement les jours avec jours_par_semaine par ressource et détail par projet', () => {
      const result = computeMilestonesMatrix(
        {
          allEquipes: equipes,
          allCharges: charges,
          allProjects: projects,
          availableRoles: roles,
          availablePersonnes: personnes,
          allRoleAttachments: roleAttachments,
          capacityIndex,
        },
        columns,
        emptyFilters,
      );

      expect(result.rows.length).toBe(2);
      const alpha = result.rows[0];
      expect(alpha.nom).toBe('Alpha');
      expect(alpha.cells[0].chargeDays).toBe(7); // 5 + 2
      expect(alpha.cells[0].capacityDays).toBe(14); // 10 + 4
      expect(alpha.cells[0].availabilityDays).toBe(7);
      expect(alpha.cells[0].occupancyPct).toBe(50);
      expect(alpha.cells[0].status).toBe('positive');
      expect(alpha.projects.length).toBe(2);
      expect(alpha.projects[0].projet.id).toBe('p1');
      expect(alpha.projects[0].totalDays).toBe(5);
      expect(alpha.projects[1].projet.id).toBe('p2');
      expect(alpha.projects[1].totalDays).toBe(2);

      const beta = result.rows[1];
      expect(beta.cells[0].chargeDays).toBe(10);
      expect(beta.cells[0].capacityDays).toBe(7.5);
      expect(beta.cells[0].availabilityDays).toBe(-2.5);
      expect(beta.cells[0].status).toBe('negative');

      expect(result.grandTotal.chargeDays).toBe(17);
      expect(result.grandTotal.capacityDays).toBe(21.5);
      expect(result.grandTotal.availabilityDays).toBe(4.5);
    });

    it('applique les filtres projets en préservant la capacité totale de l’équipe', () => {
      const result = computeMilestonesMatrix(
        {
          allEquipes: equipes,
          allCharges: charges,
          allProjects: projects,
          availableRoles: roles,
          availablePersonnes: personnes,
          allRoleAttachments: roleAttachments,
          capacityIndex,
        },
        columns,
        { ...emptyFilters, filterProjetIds: ['p1'] },
      );

      const alpha = result.rows[0];
      expect(alpha.cells[0].chargeDays).toBe(5); // p2 exclu
      expect(alpha.cells[0].capacityDays).toBe(14); // capacité équipe préservée
      expect(alpha.projects.length).toBe(1);
    });

    it('restreint charge et capacité lorsque le filtre ressources est actif', () => {
      const result = computeMilestonesMatrix(
        {
          allEquipes: equipes,
          allCharges: charges,
          allProjects: projects,
          availableRoles: roles,
          availablePersonnes: personnes,
          allRoleAttachments: roleAttachments,
          capacityIndex,
        },
        columns,
        { ...emptyFilters, filterResourceIds: ['personne:per1'] },
      );

      expect(result.rows.length).toBe(1); // Beta n'a pas per1
      expect(result.rows[0].nom).toBe('Alpha');
      expect(result.rows[0].cells[0].chargeDays).toBe(2);
      expect(result.rows[0].cells[0].capacityDays).toBe(4);
    });
  });
});
