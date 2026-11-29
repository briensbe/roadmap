/**
 * @file plan-milestone-intervals.engine.ts
 * @description Moteur métier pur de calcul de synthèse en jours par équipe entre jalons (semaines ISO entières).
 *
 * Responsabilités :
 * - Normaliser les types de jalons (`event_type` = environnement) et détecter les versions majeures.
 * - Construire les frises de bornes et les colonnes d'intervalles en semaines ISO entières sans double comptage.
 * - Calculer les plages libres (jalon ou date calendrier) avec inventaire des jalons traversés.
 * - Agréger charge planifiée, capacité totale (Roadmap + Crewdayz via `capacityIndex`), disponibilité et
 *   taux d'occupation par équipe, détail par projets et synthèse globale.
 */
import { Jalon, Projet } from '../../models/types';
import { PlanRawDataset } from './plan-view.models';
import {
  formatLocalDate,
  formatWeekStart,
  getMondayOfWeek,
  getWeekNumber,
} from '../../shared/grid/week-calendar.utils';
import { textContains } from '../../utils/text.utils';

export type NormalizedJalonEnvironment = 'livraison' | 'mep' | 'maintenance' | 'sprint' | 'autre';
export type MilestoneMatrixSubMode = 'intervals' | 'custom';
export type AvailabilityStatus = 'positive' | 'zero' | 'negative' | 'none';

export const JALON_ENVIRONMENT_ORDER: readonly NormalizedJalonEnvironment[] = [
  'livraison',
  'mep',
  'maintenance',
  'sprint',
  'autre',
];

export const JALON_ENVIRONMENT_LABELS: Record<
  NormalizedJalonEnvironment,
  { label: string; shortLabel: string }
> = {
  livraison: { label: 'Livraison', shortLabel: 'LV' },
  mep: { label: 'MEP', shortLabel: 'MEP' },
  maintenance: { label: 'Maintenance', shortLabel: 'LVM' },
  sprint: { label: 'Sprint', shortLabel: 'SP' },
  autre: { label: 'Autre', shortLabel: 'Autre' },
};

export interface MilestoneChip {
  id: string;
  jalon: Jalon;
  env: NormalizedJalonEnvironment;
  weekKey: string;
  weekNumber: number;
  isMajor: boolean;
  dateLabel: string;
  inLoadedHorizon: boolean;
}

export interface MilestoneIntervalColumn {
  id: string;
  title: string;
  weekRangeLabel: string;
  dateRangeLabel: string;
  firstWeekKey: string;
  lastWeekKey: string;
  weekKeys: string[];
  weeksCount: number;
  hasOutOfHorizonWeeks: boolean;
  startJalons: Jalon[];
  endJalons: Jalon[];
  skippedJalons: Jalon[];
}

export interface CustomBoundaryInput {
  mode: 'jalon' | 'date';
  jalon?: Jalon | null;
  dateStr?: string | null;
}

export interface CustomRangeResult {
  column: MilestoneIntervalColumn | null;
  traversedJalons: Jalon[];
  isInvalidOrder: boolean;
}

export interface MilestonesMatrixFilters {
  filterEquipeIds: string[];
  filterProjetIds: string[];
  filterResourceIds: string[];
  filterStatusIds: string[];
  globalSearch: string;
}

export interface TeamIntervalCell {
  chargeDays: number;
  capacityDays: number;
  availabilityDays: number;
  occupancyPct: number | null;
  status: AvailabilityStatus;
}

export interface TeamProjectBreakdownRow {
  projet: Projet;
  daysByColumn: number[];
  totalDays: number;
}

export interface TeamMatrixRow {
  equipeId: string;
  nom: string;
  code?: string;
  color?: string;
  cells: TeamIntervalCell[];
  total: TeamIntervalCell;
  projects: TeamProjectBreakdownRow[];
}

export interface MilestonesMatrixResult {
  columns: MilestoneIntervalColumn[];
  rows: TeamMatrixRow[];
  grandTotalCells: TeamIntervalCell[];
  grandTotal: TeamIntervalCell;
}

/** Normalise `Jalon.event_type` vers un environnement canonique. */
export function normalizeJalonEnvironment(
  eventType: string | null | undefined,
): NormalizedJalonEnvironment {
  const t = (eventType || '').trim().toLowerCase();
  if (t === 'livraison' || t === 'lv') return 'livraison';
  if (t === 'mep') return 'mep';
  if (t === 'maintenance' || t === 'lvm') return 'maintenance';
  if (t === 'sprint' || t === 'sp') return 'sprint';
  return 'autre';
}

/**
 * Détermine si un jalon correspond à une version majeure :
 * motif de version (`\d+(?:\.\d+)+`) extrait de `version` (ou à défaut de `title`)
 * comportant 2 segments (ex. `2026.5`) ou un 3ᵉ segment égal à `0` (ex. `2026.4.0`).
 */
export function isMajorVersionJalon(jalon: Pick<Jalon, 'version' | 'title'>): boolean {
  const versionRegex = /\b(\d+(?:\.\d+)+)\b/;
  const versionMatch = (jalon.version || '').trim().match(versionRegex);
  const token = versionMatch ? versionMatch[1] : (jalon.title || '').trim().match(versionRegex)?.[1];
  if (!token) return false;

  const parts = token.split('.');
  if (parts.length === 2) return true;
  if (parts.length >= 3) return Number(parts[2]) === 0;
  return false;
}

/** Parse une date ISO locale `'YYYY-MM-DD'` sans décalage UTC. */
export function parseLocalISODate(dateStr: string | null | undefined): Date | null {
  if (!dateStr) return null;
  const isoPart = dateStr.split('T')[0];
  const parts = isoPart.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  const [year, month, day] = parts;
  return new Date(year, month - 1, day);
}

/** Retourne la clé de début de semaine ISO (`'YYYY-MM-DD'`) pour une date ISO. */
export function getWeekKeyFromDateStr(dateStr: string | null | undefined): string | null {
  const d = parseLocalISODate(dateStr);
  if (!d) return null;
  return formatWeekStart(getMondayOfWeek(d));
}

/** Décale une clé de lundi ISO de `deltaWeeks` semaines. */
export function addWeeksToWeekKey(weekKey: string, deltaWeeks: number): string {
  const d = parseLocalISODate(weekKey);
  if (!d) return weekKey;
  d.setDate(d.getDate() + deltaWeeks * 7);
  return formatLocalDate(d);
}

/** Énumère toutes les clés de lundis ISO inclusives entre `firstWeekKey` et `lastWeekKey`. */
export function enumerateIsoWeekKeys(firstWeekKey: string, lastWeekKey: string): string[] {
  if (!firstWeekKey || !lastWeekKey || firstWeekKey > lastWeekKey) return [];
  const start = parseLocalISODate(firstWeekKey);
  const end = parseLocalISODate(lastWeekKey);
  if (!start || !end) return [];

  const keys: string[] = [];
  const cursor = new Date(start);
  const maxWeeks = 260;
  while (cursor <= end && keys.length < maxWeeks) {
    keys.push(formatLocalDate(cursor));
    cursor.setDate(cursor.getDate() + 7);
  }
  return keys;
}

/** Formate une date ISO `'YYYY-MM-DD'` en `'JJ/MM'`. */
export function formatShortDDMM(dateStr: string | null | undefined): string {
  const d = parseLocalISODate(dateStr);
  if (!d) return '';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Formate le libellé explicite de plage de semaines (ex. `S28 → S39 • 12 sem.`). */
export function formatWeekRangeLabel(weekKeys: string[]): string {
  if (weekKeys.length === 0) return '0 sem.';
  const firstDate = parseLocalISODate(weekKeys[0]);
  const lastDate = parseLocalISODate(weekKeys[weekKeys.length - 1]);
  if (!firstDate || !lastDate) return `${weekKeys.length} sem.`;

  const firstNum = getWeekNumber(firstDate);
  const lastNum = getWeekNumber(lastDate);
  if (weekKeys.length === 1) {
    return `S${firstNum} • 1 sem.`;
  }
  return `S${firstNum} → S${lastNum} • ${weekKeys.length} sem.`;
}

function formatDateRangeFromWeeks(weekKeys: string[]): string {
  if (weekKeys.length === 0) return '';
  const firstDate = parseLocalISODate(weekKeys[0]);
  const lastMonday = parseLocalISODate(weekKeys[weekKeys.length - 1]);
  if (!firstDate || !lastMonday) return '';
  const lastFriday = new Date(lastMonday);
  lastFriday.setDate(lastFriday.getDate() + 4);
  return `${formatShortDDMM(formatLocalDate(firstDate))} → ${formatShortDDMM(formatLocalDate(lastFriday))}`;
}

function getJalonIdentifier(jalon: Jalon, index: number): string {
  return jalon.id || `${jalon.event_type}_${jalon.event_date}_${jalon.title}_${index}`;
}

/** Construit la liste chronologique des pastilles jalons pour un environnement donné. */
export function buildEnvironmentTimelineChips(
  allJalons: Jalon[],
  env: NormalizedJalonEnvironment,
  horizonStartKey: string | null,
  horizonEndKey: string | null,
): MilestoneChip[] {
  const chips: MilestoneChip[] = [];

  allJalons.forEach((jalon, idx) => {
    const normalized = normalizeJalonEnvironment(jalon.event_type);
    if (normalized !== env) return;
    const weekKey = getWeekKeyFromDateStr(jalon.event_date);
    const parsedDate = parseLocalISODate(jalon.event_date);
    if (!weekKey || !parsedDate) return;

    const inLoadedHorizon =
      !horizonStartKey || !horizonEndKey
        ? true
        : weekKey >= horizonStartKey && weekKey <= horizonEndKey;

    chips.push({
      id: getJalonIdentifier(jalon, idx),
      jalon,
      env: normalized,
      weekKey,
      weekNumber: getWeekNumber(parsedDate),
      isMajor: isMajorVersionJalon(jalon),
      dateLabel: formatShortDDMM(jalon.event_date),
      inLoadedHorizon,
    });
  });

  chips.sort((a, b) => {
    if (a.jalon.event_date !== b.jalon.event_date) {
      return a.jalon.event_date.localeCompare(b.jalon.event_date);
    }
    return (a.jalon.title || '').localeCompare(b.jalon.title || '');
  });

  return chips;
}

/** Retourne les IDs de pastilles pré-sélectionnées par défaut pour un environnement. */
export function getDefaultSelectedChipIds(
  chips: MilestoneChip[],
  env: NormalizedJalonEnvironment,
): Set<string> {
  if (env === 'sprint') {
    return new Set(chips.map((c) => c.id));
  }
  const majors = chips.filter((c) => c.isMajor);
  if (majors.length > 0) {
    return new Set(majors.map((c) => c.id));
  }
  return new Set(chips.map((c) => c.id));
}

interface WeekBoundaryNode {
  weekKey: string;
  jalons: Jalon[];
  label: string;
  dateStr: string;
}

function groupChipsByIsoWeek(chips: MilestoneChip[]): WeekBoundaryNode[] {
  const byWeek = new Map<string, WeekBoundaryNode>();
  for (const chip of chips) {
    const existing = byWeek.get(chip.weekKey);
    if (existing) {
      if (!existing.jalons.some((j) => j.title === chip.jalon.title && j.event_date === chip.jalon.event_date)) {
        existing.jalons.push(chip.jalon);
        existing.label = existing.jalons.map((j) => j.title).join(' / ');
      }
      if (chip.jalon.event_date > existing.dateStr) {
        existing.dateStr = chip.jalon.event_date;
      }
    } else {
      byWeek.set(chip.weekKey, {
        weekKey: chip.weekKey,
        jalons: [chip.jalon],
        label: chip.jalon.title || chip.jalon.version || chip.dateLabel,
        dateStr: chip.jalon.event_date,
      });
    }
  }
  return Array.from(byWeek.values()).sort((a, b) => a.weekKey.localeCompare(b.weekKey));
}

function checkOutOfHorizon(
  weekKeys: string[],
  horizonStartKey: string | null,
  horizonEndKey: string | null,
): boolean {
  if (!horizonStartKey || !horizonEndKey || weekKeys.length === 0) return false;
  return weekKeys.some((w) => w < horizonStartKey || w > horizonEndKey);
}

/**
 * Construit les colonnes d'intervalles en semaines ISO entières sans double comptage.
 * - Livraisons / MEP / Maintenance / Autre : `]week(B_i), week(B_{i+1})]` (fin incluse).
 * - Sprints : `[week(SP_i), week(SP_{i+1})[` (début inclus, veille du sprint suivant).
 */
export function buildIntervalColumns(params: {
  chips: MilestoneChip[];
  selectedIds: Set<string>;
  env: NormalizedJalonEnvironment;
  startFromToday: boolean;
  todayWeekKey: string;
  horizonStartKey: string | null;
  horizonEndKey: string | null;
}): MilestoneIntervalColumn[] {
  const { chips, selectedIds, env, startFromToday, todayWeekKey, horizonStartKey, horizonEndKey } = params;
  const activeChips = chips.filter((c) => selectedIds.has(c.id));
  const boundaries = groupChipsByIsoWeek(activeChips);
  const columns: MilestoneIntervalColumn[] = [];

  if (boundaries.length === 0) return columns;

  if (env === 'sprint') {
    for (let i = 0; i < boundaries.length - 1; i++) {
      const startNode = boundaries[i];
      const nextNode = boundaries[i + 1];
      let firstWeek = startNode.weekKey;
      const lastWeek = addWeeksToWeekKey(nextNode.weekKey, -1);

      if (startFromToday) {
        if (lastWeek < todayWeekKey) continue;
        if (firstWeek < todayWeekKey) firstWeek = todayWeekKey;
      }

      const weekKeys = enumerateIsoWeekKeys(firstWeek, lastWeek);
      if (weekKeys.length === 0) continue;

      const skippedJalons = chips
        .filter(
          (c) =>
            !selectedIds.has(c.id) &&
            c.weekKey > startNode.weekKey &&
            c.weekKey < nextNode.weekKey,
        )
        .map((c) => c.jalon);

      columns.push({
        id: `sp_${firstWeek}_${lastWeek}`,
        title: startNode.label,
        weekRangeLabel: formatWeekRangeLabel(weekKeys),
        dateRangeLabel: formatDateRangeFromWeeks(weekKeys),
        firstWeekKey: firstWeek,
        lastWeekKey: lastWeek,
        weekKeys,
        weeksCount: weekKeys.length,
        hasOutOfHorizonWeeks: checkOutOfHorizon(weekKeys, horizonStartKey, horizonEndKey),
        startJalons: startNode.jalons,
        endJalons: nextNode.jalons,
        skippedJalons,
      });
    }
    return columns;
  }

  // Livraison, MEP, Maintenance, Autre : jalon = date de fin
  const filteredBoundaries = startFromToday
    ? boundaries.filter((b) => b.weekKey >= todayWeekKey)
    : boundaries;

  if (filteredBoundaries.length === 0) return columns;

  if (startFromToday) {
    const firstTarget = filteredBoundaries[0];
    const weekKeys = enumerateIsoWeekKeys(todayWeekKey, firstTarget.weekKey);
    if (weekKeys.length > 0) {
      const skippedJalons = chips
        .filter(
          (c) =>
            !selectedIds.has(c.id) &&
            c.weekKey >= todayWeekKey &&
            c.weekKey < firstTarget.weekKey,
        )
        .map((c) => c.jalon);

      columns.push({
        id: `today_${firstTarget.weekKey}`,
        title: `Aujourd'hui → ${firstTarget.label}`,
        weekRangeLabel: formatWeekRangeLabel(weekKeys),
        dateRangeLabel: formatDateRangeFromWeeks(weekKeys),
        firstWeekKey: todayWeekKey,
        lastWeekKey: firstTarget.weekKey,
        weekKeys,
        weeksCount: weekKeys.length,
        hasOutOfHorizonWeeks: checkOutOfHorizon(weekKeys, horizonStartKey, horizonEndKey),
        startJalons: [],
        endJalons: firstTarget.jalons,
        skippedJalons,
      });
    }
  }

  for (let i = 0; i < filteredBoundaries.length - 1; i++) {
    const prevNode = filteredBoundaries[i];
    const endNode = filteredBoundaries[i + 1];
    const firstWeek = addWeeksToWeekKey(prevNode.weekKey, 1);
    const lastWeek = endNode.weekKey;
    const weekKeys = enumerateIsoWeekKeys(firstWeek, lastWeek);
    if (weekKeys.length === 0) continue;

    const skippedJalons = chips
      .filter(
        (c) =>
          !selectedIds.has(c.id) &&
          c.weekKey > prevNode.weekKey &&
          c.weekKey < endNode.weekKey,
      )
      .map((c) => c.jalon);

    columns.push({
      id: `int_${prevNode.weekKey}_${endNode.weekKey}`,
      title: `${prevNode.label} → ${endNode.label}`,
      weekRangeLabel: formatWeekRangeLabel(weekKeys),
      dateRangeLabel: formatDateRangeFromWeeks(weekKeys),
      firstWeekKey: firstWeek,
      lastWeekKey: lastWeek,
      weekKeys,
      weeksCount: weekKeys.length,
      hasOutOfHorizonWeeks: checkOutOfHorizon(weekKeys, horizonStartKey, horizonEndKey),
      startJalons: prevNode.jalons,
      endJalons: endNode.jalons,
      skippedJalons,
    });
  }

  return columns;
}

/** Construit la colonne unique et la liste des jalons traversés en mode « Plage libre ». */
export function buildCustomRangeColumn(params: {
  start: CustomBoundaryInput;
  end: CustomBoundaryInput;
  allJalons: Jalon[];
  horizonStartKey: string | null;
  horizonEndKey: string | null;
}): CustomRangeResult {
  const { start, end, allJalons, horizonStartKey, horizonEndKey } = params;

  const startDateStr = start.mode === 'jalon' ? start.jalon?.event_date : start.dateStr;
  const endDateStr = end.mode === 'jalon' ? end.jalon?.event_date : end.dateStr;

  const rawStartWeek = getWeekKeyFromDateStr(startDateStr);
  const rawEndWeek = getWeekKeyFromDateStr(endDateStr);
  if (!rawStartWeek || !rawEndWeek) {
    return { column: null, traversedJalons: [], isInvalidOrder: false };
  }

  let firstWeek = rawStartWeek;
  if (start.mode === 'jalon' && start.jalon) {
    const startEnv = normalizeJalonEnvironment(start.jalon.event_type);
    if (startEnv !== 'sprint') {
      firstWeek = addWeeksToWeekKey(rawStartWeek, 1);
    }
  }
  const lastWeek = rawEndWeek;

  if (firstWeek > lastWeek) {
    return { column: null, traversedJalons: [], isInvalidOrder: true };
  }

  const weekKeys = enumerateIsoWeekKeys(firstWeek, lastWeek);
  const startLabel =
    start.mode === 'jalon' && start.jalon
      ? start.jalon.title || formatShortDDMM(start.jalon.event_date)
      : formatShortDDMM(start.dateStr);
  const endLabel =
    end.mode === 'jalon' && end.jalon
      ? end.jalon.title || formatShortDDMM(end.jalon.event_date)
      : formatShortDDMM(end.dateStr);

  const startId = start.mode === 'jalon' ? start.jalon?.id : undefined;
  const endId = end.mode === 'jalon' ? end.jalon?.id : undefined;

  const traversedJalons = allJalons
    .filter((j) => {
      if (startId && j.id === startId) return false;
      if (endId && j.id === endId) return false;
      if (!startDateStr || !endDateStr) return false;
      return j.event_date > startDateStr && j.event_date < endDateStr;
    })
    .sort((a, b) => a.event_date.localeCompare(b.event_date));

  const column: MilestoneIntervalColumn = {
    id: `custom_${firstWeek}_${lastWeek}`,
    title: `${startLabel} → ${endLabel}`,
    weekRangeLabel: formatWeekRangeLabel(weekKeys),
    dateRangeLabel: formatDateRangeFromWeeks(weekKeys),
    firstWeekKey: firstWeek,
    lastWeekKey: lastWeek,
    weekKeys,
    weeksCount: weekKeys.length,
    hasOutOfHorizonWeeks: checkOutOfHorizon(weekKeys, horizonStartKey, horizonEndKey),
    startJalons: start.mode === 'jalon' && start.jalon ? [start.jalon] : [],
    endJalons: end.mode === 'jalon' && end.jalon ? [end.jalon] : [],
    skippedJalons: traversedJalons,
  };

  return { column, traversedJalons, isInvalidOrder: false };
}

function buildCell(chargeRaw: number, capacityRaw: number): TeamIntervalCell {
  const chargeDays = Math.round(chargeRaw * 10) / 10;
  const capacityDays = Math.round(capacityRaw * 10) / 10;
  const availabilityDays = Math.round((capacityDays - chargeDays) * 10) / 10;
  const occupancyPct = capacityDays > 0 ? Math.round((chargeDays / capacityDays) * 100) : null;

  let status: AvailabilityStatus = 'none';
  if (capacityDays > 0 || chargeDays > 0) {
    status = availabilityDays > 0 ? 'positive' : availabilityDays === 0 ? 'zero' : 'negative';
  }

  return { chargeDays, capacityDays, availabilityDays, occupancyPct, status };
}

/**
 * Calcule la matrice Équipes × Intervalles (et le détail par projets) en jours,
 * en appliquant les filtres actifs de la vue Planification.
 */
export function computeMilestonesMatrix(
  dataset: Pick<
    PlanRawDataset,
    | 'allEquipes'
    | 'allCharges'
    | 'allProjects'
    | 'availableRoles'
    | 'availablePersonnes'
    | 'allRoleAttachments'
    | 'capacityIndex'
  >,
  columns: MilestoneIntervalColumn[],
  filters: MilestonesMatrixFilters,
): MilestonesMatrixResult {
  const roleDaysMap = new Map<string, number>();
  for (const r of dataset.availableRoles) {
    if (r.id) roleDaysMap.set(r.id, r.jours_par_semaine || 5);
  }
  const personneDaysMap = new Map<string, number>();
  for (const p of dataset.availablePersonnes) {
    if (p.id) personneDaysMap.set(p.id, p.jours_par_semaine || 5);
  }

  const projectMap = new Map<string, Projet>();
  for (const p of dataset.allProjects) {
    if (p.id) projectMap.set(p.id, p);
  }

  const search = (filters.globalSearch || '').trim();
  const hasTeamFilter = filters.filterEquipeIds.length > 0;
  const hasProjectFilter = filters.filterProjetIds.length > 0;
  const hasStatusFilter = filters.filterStatusIds.length > 0;
  const hasResourceFilter = filters.filterResourceIds.length > 0;

  const projectMatchesBaseFilters = (p: Projet): boolean => {
    if (hasProjectFilter && !filters.filterProjetIds.includes(p.id!)) return false;
    if (hasStatusFilter && !filters.filterStatusIds.includes(p.statut)) return false;
    return true;
  };

  const projectMatchesSearch = (p: Projet): boolean => {
    if (!search) return true;
    return (
      textContains(p.nom_projet, search) ||
      textContains(p.code_projet || '', search) ||
      textContains(p.reference_externe || '', search)
    );
  };

  // Indexation semaine -> index de colonne (disjoints par construction)
  const weekToColIndices = new Map<string, number[]>();
  columns.forEach((col, colIdx) => {
    for (const wk of col.weekKeys) {
      const list = weekToColIndices.get(wk);
      if (list) list.push(colIdx);
      else weekToColIndices.set(wk, [colIdx]);
    }
  });

  // Regrouper les charges par équipe
  const chargesByTeam = new Map<string, typeof dataset.allCharges>();
  for (const c of dataset.allCharges) {
    if (!c.equipe_id || !c.semaine_debut) continue;
    const wk = c.semaine_debut.split('T')[0];
    if (!weekToColIndices.has(wk)) continue;
    const list = chargesByTeam.get(c.equipe_id);
    if (list) list.push(c);
    else chargesByTeam.set(c.equipe_id, [c]);
  }

  const sortedEquipes = [...dataset.allEquipes]
    .filter((eq) => !!eq.id && (!hasTeamFilter || filters.filterEquipeIds.includes(eq.id)))
    .sort((a, b) => a.nom.localeCompare(b.nom));

  const rows: TeamMatrixRow[] = [];
  const grandChargeByCol = columns.map(() => 0);
  const grandCapByCol = columns.map(() => 0);

  for (const equipe of sortedEquipes) {
    const teamId = equipe.id!;
    const teamMatchesSearch =
      !search || textContains(equipe.nom, search) || textContains(equipe.code || '', search);

    const teamRoleAtts = dataset.allRoleAttachments.filter(
      (a) =>
        a.equipe_id === teamId &&
        (!hasResourceFilter || filters.filterResourceIds.includes(`role:${a.role_id}`)),
    );
    const teamPersonnes = dataset.availablePersonnes.filter(
      (p) =>
        p.equipe_id === teamId &&
        (!hasResourceFilter || filters.filterResourceIds.includes(`personne:${p.id}`)),
    );

    // Si filtre ressources actif et aucune ressource de cette équipe ne correspond, ignorer l'équipe
    if (hasResourceFilter && teamRoleAtts.length === 0 && teamPersonnes.length === 0) {
      continue;
    }

    // 1. Calcul des charges par colonne et par projet
    const teamChargeByCol = columns.map(() => 0);
    const projectDaysMap = new Map<string, { projet: Projet; byCol: number[] }>();

    const teamCharges = chargesByTeam.get(teamId) || [];
    for (const c of teamCharges) {
      if (hasResourceFilter) {
        const resKey = c.personne_id ? `personne:${c.personne_id}` : c.role_id ? `role:${c.role_id}` : '';
        if (!resKey || !filters.filterResourceIds.includes(resKey)) continue;
      }

      const projet = projectMap.get(c.projet_id);
      if (!projet || !projectMatchesBaseFilters(projet)) continue;
      if (search && !teamMatchesSearch && !projectMatchesSearch(projet)) continue;

      const wk = c.semaine_debut.split('T')[0];
      const colIndices = weekToColIndices.get(wk);
      if (!colIndices || colIndices.length === 0) continue;

      const jps = c.personne_id
        ? (personneDaysMap.get(c.personne_id) ?? 5)
        : c.role_id
          ? (roleDaysMap.get(c.role_id) ?? 5)
          : 5;
      const days = (c.unite_ressource || 0) * jps;
      if (days <= 0) continue;

      let entry = projectDaysMap.get(projet.id!);
      if (!entry) {
        entry = { projet, byCol: columns.map(() => 0) };
        projectDaysMap.set(projet.id!, entry);
      }

      for (const colIdx of colIndices) {
        entry.byCol[colIdx] += days;
        teamChargeByCol[colIdx] += days;
      }
    }

    // Si recherche globale active et ni l'équipe ni aucun projet de cette équipe ne matche, masquer l'équipe
    if (search && !teamMatchesSearch && projectDaysMap.size === 0) {
      continue;
    }

    // 2. Calcul de la capacité par colonne (en jours via jours_par_semaine de chaque ressource)
    const teamCapByCol = columns.map((col) => {
      let capDays = 0;
      for (const wk of col.weekKeys) {
        for (const att of teamRoleAtts) {
          const capEtp = dataset.capacityIndex.get(`${teamId}_role_${att.role_id}_${wk}`) || 0;
          if (capEtp > 0) {
            capDays += capEtp * (roleDaysMap.get(att.role_id) ?? 5);
          }
        }
        for (const p of teamPersonnes) {
          const capEtp = dataset.capacityIndex.get(`${teamId}_personne_${p.id}_${wk}`) || 0;
          if (capEtp > 0) {
            capDays += capEtp * (personneDaysMap.get(p.id!) ?? 5);
          }
        }
      }
      return capDays;
    });

    const cells: TeamIntervalCell[] = columns.map((_, idx) => {
      grandChargeByCol[idx] += teamChargeByCol[idx];
      grandCapByCol[idx] += teamCapByCol[idx];
      return buildCell(teamChargeByCol[idx], teamCapByCol[idx]);
    });

    const totalCharge = teamChargeByCol.reduce((a, b) => a + b, 0);
    const totalCap = teamCapByCol.reduce((a, b) => a + b, 0);
    const total = buildCell(totalCharge, totalCap);

    const projects: TeamProjectBreakdownRow[] = Array.from(projectDaysMap.values())
      .map((entry) => {
        const roundedCols = entry.byCol.map((v) => Math.round(v * 10) / 10);
        const sum = Math.round(entry.byCol.reduce((a, b) => a + b, 0) * 10) / 10;
        return { projet: entry.projet, daysByColumn: roundedCols, totalDays: sum };
      })
      .filter((p) => p.totalDays > 0)
      .sort((a, b) => b.totalDays - a.totalDays);

    rows.push({
      equipeId: teamId,
      nom: equipe.nom,
      code: equipe.code,
      color: equipe.color,
      cells,
      total,
      projects,
    });
  }

  const grandTotalCells = columns.map((_, idx) =>
    buildCell(grandChargeByCol[idx], grandCapByCol[idx]),
  );
  const grandTotal = buildCell(
    grandChargeByCol.reduce((a, b) => a + b, 0),
    grandCapByCol.reduce((a, b) => a + b, 0),
  );

  return { columns, rows, grandTotalCells, grandTotal };
}
