/**
 * @file plan-milestones-matrix.component.ts
 * @description Composant standalone de synthèse en jours par équipe entre jalons (mode « Jalons » de PlanView).
 *
 * Responsabilités :
 * - Piloter les deux sous-modes (« Intervalles » avec frise interactive de bornes et « Plage libre »).
 * - Déléguer intégralement les calculs métier en semaines ISO entières à `plan-milestone-intervals.engine.ts`.
 * - Rendre la matrice hiérarchique Équipes → Projets et la ligne Total Équipes en mode lecture seule.
 */
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  signal,
  untracked,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  LucideAngularModule,
  Calendar,
  Flag,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  SquarePlus,
  SquareMinus,
  Info,
  Check,
  Circle,
  ArrowRight,
  SlidersHorizontal,
  Sparkles,
  AlertTriangle,
} from 'lucide-angular';
import { Jalon } from '../../../../models/types';
import { PlanRawDataset } from '../../plan-view.models';
import { formatLocalDate, formatWeekStart } from '../../../../shared/grid/week-calendar.utils';
import {
  JALON_ENVIRONMENT_LABELS,
  JALON_ENVIRONMENT_ORDER,
  MilestoneChip,
  MilestoneMatrixSubMode,
  NormalizedJalonEnvironment,
  buildCustomRangeColumn,
  buildEnvironmentTimelineChips,
  buildIntervalColumns,
  computeMilestonesMatrix,
  formatShortDDMM,
  getDefaultSelectedChipIds,
  normalizeJalonEnvironment,
} from '../../plan-milestone-intervals.engine';

@Component({
  selector: 'app-plan-milestones-matrix',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  templateUrl: './plan-milestones-matrix.component.html',
  styleUrl: './plan-milestones-matrix.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanMilestonesMatrixComponent {
  // Entrées depuis PlanViewComponent
  readonly dataset = input.required<PlanRawDataset>();
  readonly displayedWeeks = input<Date[]>([]);
  readonly todayWeekStart = input<Date>(new Date());
  readonly filterEquipeIds = input<string[]>([]);
  readonly filterProjetIds = input<string[]>([]);
  readonly filterResourceIds = input<string[]>([]);
  readonly filterStatusIds = input<string[]>([]);
  readonly globalSearch = input<string>('');

  // Icônes Lucide
  readonly Calendar = Calendar;
  readonly Flag = Flag;
  readonly ChevronDown = ChevronDown;
  readonly ChevronRight = ChevronRight;
  readonly ChevronUp = ChevronUp;
  readonly SquarePlus = SquarePlus;
  readonly SquareMinus = SquareMinus;
  readonly Info = Info;
  readonly Check = Check;
  readonly Circle = Circle;
  readonly ArrowRight = ArrowRight;
  readonly SlidersHorizontal = SlidersHorizontal;
  readonly Sparkles = Sparkles;
  readonly AlertTriangle = AlertTriangle;

  readonly environments = JALON_ENVIRONMENT_ORDER;
  readonly envLabels = JALON_ENVIRONMENT_LABELS;

  // État UI local
  readonly subMode = signal<MilestoneMatrixSubMode>('intervals');
  readonly selectedEnv = signal<NormalizedJalonEnvironment>('livraison');
  readonly selectedChipIds = signal<Set<string>>(new Set());
  readonly startFromToday = signal<boolean>(false);
  readonly showAllHistory = signal<boolean>(false);
  readonly controlsCollapsed = signal<boolean>(false);
  readonly expandedTeamIds = signal<Set<string>>(new Set());

  // État du mode Plage libre
  readonly customStartMode = signal<'jalon' | 'date'>('jalon');
  readonly customStartJalonId = signal<string>('');
  readonly customStartDate = signal<string>(formatLocalDate(new Date()));
  readonly customEndMode = signal<'jalon' | 'date'>('jalon');
  readonly customEndJalonId = signal<string>('');
  readonly customEndDate = signal<string>('');

  private initializedEnvSelection = false;
  private initializedCustomRange = false;

  readonly todayWeekKey = computed(() => formatWeekStart(this.todayWeekStart()));

  readonly horizonStartKey = computed(() => {
    const weeks = this.displayedWeeks();
    return weeks.length > 0 ? formatWeekStart(weeks[0]) : null;
  });

  readonly horizonEndKey = computed(() => {
    const weeks = this.displayedWeeks();
    return weeks.length > 0 ? formatWeekStart(weeks[weeks.length - 1]) : null;
  });

  /** Nombre de jalons par environnement pour les badges du sélecteur. */
  readonly envCounts = computed<Record<NormalizedJalonEnvironment, number>>(() => {
    const counts: Record<NormalizedJalonEnvironment, number> = {
      livraison: 0,
      mep: 0,
      maintenance: 0,
      sprint: 0,
      autre: 0,
    };
    for (const j of this.dataset().allJalons) {
      counts[normalizeJalonEnvironment(j.event_type)]++;
    }
    return counts;
  });

  /** Tous les jalons de l'environnement actif, triés chronologiquement. */
  readonly allEnvChips = computed<MilestoneChip[]>(() =>
    buildEnvironmentTimelineChips(
      this.dataset().allJalons,
      this.selectedEnv(),
      this.horizonStartKey(),
      this.horizonEndKey(),
    ),
  );

  /** Pastilles affichées sur la frise (filtrées sur l'horizon par défaut sauf si historique complet actif ou < 2 jalons). */
  readonly visibleChips = computed<MilestoneChip[]>(() => {
    const all = this.allEnvChips();
    if (this.showAllHistory() || all.length <= 2) return all;

    const hStart = this.horizonStartKey();
    const hEnd = this.horizonEndKey();
    if (!hStart || !hEnd) return all;

    const inHorizon = all.filter((c) => c.weekKey >= hStart && c.weekKey <= hEnd);
    // Inclure également la borne précédente immédiate afin d'avoir un intervalle complet au début de l'horizon
    const previousBeforeHorizon = [...all].reverse().find((c) => c.weekKey < hStart);
    const result = previousBeforeHorizon ? [previousBeforeHorizon, ...inHorizon] : inHorizon;
    return result.length >= 2 ? result : all;
  });

  readonly hasHiddenHistory = computed(() => this.allEnvChips().length > this.visibleChips().length);

  /** Tous les jalons triés chronologiquement pour les sélecteurs du mode Plage libre. */
  readonly sortedAllJalons = computed<Jalon[]>(() =>
    [...this.dataset().allJalons]
      .filter((j) => !!j.event_date)
      .sort((a, b) => a.event_date.localeCompare(b.event_date)),
  );

  /** Colonnes actives en mode Intervalles. */
  readonly intervalColumns = computed(() =>
    buildIntervalColumns({
      chips: this.visibleChips(),
      selectedIds: this.selectedChipIds(),
      env: this.selectedEnv(),
      startFromToday: this.startFromToday(),
      todayWeekKey: this.todayWeekKey(),
      horizonStartKey: this.horizonStartKey(),
      horizonEndKey: this.horizonEndKey(),
    }),
  );

  /** Résultat du mode Plage libre. */
  readonly customRangeResult = computed(() => {
    const jalons = this.sortedAllJalons();
    const startJalon = jalons.find((j) => j.id === this.customStartJalonId()) ?? null;
    const endJalon = jalons.find((j) => j.id === this.customEndJalonId()) ?? null;

    return buildCustomRangeColumn({
      start: {
        mode: this.customStartMode(),
        jalon: startJalon,
        dateStr: this.customStartDate(),
      },
      end: {
        mode: this.customEndMode(),
        jalon: endJalon,
        dateStr: this.customEndDate(),
      },
      allJalons: jalons,
      horizonStartKey: this.horizonStartKey(),
      horizonEndKey: this.horizonEndKey(),
    });
  });

  readonly activeColumns = computed(() => {
    if (this.subMode() === 'intervals') {
      return this.intervalColumns();
    }
    const customCol = this.customRangeResult().column;
    return customCol ? [customCol] : [];
  });

  /** Matrice finale Équipes × Colonnes + Projets + Total Équipes. */
  readonly matrix = computed(() =>
    computeMilestonesMatrix(this.dataset(), this.activeColumns(), {
      filterEquipeIds: this.filterEquipeIds(),
      filterProjetIds: this.filterProjetIds(),
      filterResourceIds: this.filterResourceIds(),
      filterStatusIds: this.filterStatusIds(),
      globalSearch: this.globalSearch(),
    }),
  );

  constructor() {
    // Initialise la pré-sélection par défaut dès que les jalons arrivent
    effect(() => {
      const chips = this.visibleChips();
      const env = this.selectedEnv();
      if (chips.length > 0 && !this.initializedEnvSelection) {
        this.initializedEnvSelection = true;
        untracked(() => {
          this.selectedChipIds.set(getDefaultSelectedChipIds(chips, env));
        });
      }
    });

    // Initialise les bornes par défaut du mode Plage libre sur les deux prochaines majeures
    effect(() => {
      const jalons = this.sortedAllJalons();
      if (jalons.length > 0 && !this.initializedCustomRange) {
        this.initializedCustomRange = true;
        untracked(() => {
          const lvChips = buildEnvironmentTimelineChips(
            jalons,
            'livraison',
            this.horizonStartKey(),
            this.horizonEndKey(),
          );
          const majors = lvChips.filter((c) => c.isMajor);
          const todayIso = formatLocalDate(new Date());
          const upcomingIdx = majors.findIndex((c) => c.jalon.event_date >= todayIso);

          if (majors.length >= 2) {
            const startIdx = upcomingIdx > 0 ? upcomingIdx - 1 : 0;
            const endIdx = Math.min(startIdx + 1, majors.length - 1);
            this.customStartMode.set('jalon');
            this.customStartJalonId.set(majors[startIdx].jalon.id || '');
            this.customEndMode.set('jalon');
            this.customEndJalonId.set(majors[endIdx].jalon.id || '');
          } else {
            const endDate = new Date();
            endDate.setMonth(endDate.getMonth() + 3);
            this.customStartMode.set('date');
            this.customStartDate.set(todayIso);
            this.customEndMode.set('date');
            this.customEndDate.set(formatLocalDate(endDate));
          }
        });
      }
    });
  }

  selectEnvironment(env: NormalizedJalonEnvironment): void {
    this.selectedEnv.set(env);
    const chips = this.visibleChips();
    this.selectedChipIds.set(getDefaultSelectedChipIds(chips, env));
  }

  toggleChip(chipId: string): void {
    const next = new Set(this.selectedChipIds());
    if (next.has(chipId)) next.delete(chipId);
    else next.add(chipId);
    this.selectedChipIds.set(next);
  }

  applyPreset(preset: 'majors' | 'all' | 'none'): void {
    const chips = this.visibleChips();
    if (preset === 'majors') {
      this.selectedChipIds.set(new Set(chips.filter((c) => c.isMajor).map((c) => c.id)));
    } else if (preset === 'all') {
      this.selectedChipIds.set(new Set(chips.map((c) => c.id)));
    } else {
      this.selectedChipIds.set(new Set());
    }
  }

  toggleShowAllHistory(): void {
    const nextVal = !this.showAllHistory();
    this.showAllHistory.set(nextVal);
    // Réappliquer le défaut sur la nouvelle liste pour éviter des IDs orphelins
    const chips = this.visibleChips();
    this.selectedChipIds.set(getDefaultSelectedChipIds(chips, this.selectedEnv()));
  }

  setCustomStartToday(): void {
    this.customStartMode.set('date');
    this.customStartDate.set(formatLocalDate(new Date()));
  }

  toggleControlsCollapsed(): void {
    this.controlsCollapsed.set(!this.controlsCollapsed());
  }

  toggleTeamExpanded(teamId: string): void {
    const next = new Set(this.expandedTeamIds());
    if (next.has(teamId)) next.delete(teamId);
    else next.add(teamId);
    this.expandedTeamIds.set(next);
  }

  expandAllTeams(): void {
    this.expandedTeamIds.set(new Set(this.matrix().rows.map((r) => r.equipeId)));
  }

  collapseAllTeams(): void {
    this.expandedTeamIds.set(new Set());
  }

  isTeamExpanded(teamId: string): boolean {
    return this.expandedTeamIds().has(teamId);
  }

  formatJalonOption(jalon: Jalon): string {
    const env = normalizeJalonEnvironment(jalon.event_type);
    const shortType = this.envLabels[env].shortLabel;
    const datePart = formatShortDDMM(jalon.event_date);
    const year = jalon.event_date ? jalon.event_date.slice(0, 4) : '';
    return `[${shortType}] ${jalon.title} (${datePart}/${year})`;
  }

  formatSkippedTooltip(jalons: Jalon[]): string {
    if (jalons.length === 0) return '';
    return `Jalons intermédiaires sautés : ${jalons.map((j) => `${j.title} (${formatShortDDMM(j.event_date)})`).join(', ')}`;
  }

  getBarWidth(pct: number | null): number {
    if (pct === null || pct <= 0) return 0;
    return Math.min(pct, 100);
  }

  getShortDate(dateStr: string): string {
    return formatShortDDMM(dateStr);
  }
}
