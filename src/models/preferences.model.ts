import { ThemePreference } from '../services/theme.service';

export interface PlanDefaultFilters {
  weekFilters?: number[];
  filterEquipeIds?: string[];
  filterProjetIds?: string[];
  filterResourceIds?: string[];
  filterStatusIds?: string[];
  filterJalonTypes?: string[];
  filterPeriodEnabled?: boolean;
  filterPeriodStart?: string;
  filterPeriodEnd?: string;
  filterSizeEnabled?: boolean;
  filterSizeCriterion?: string;
  filterSizeOperator?: string;
  filterSizeValue?: number | null;
}

export interface CapacityDefaultFilters {
  selectedTeamIds?: string[];
}

export interface ProjectsDefaultFilters {
  statusFilter?: string[];
}

export interface ScreenDefaultFiltersMap {
  plan: PlanDefaultFilters;
  capacity: CapacityDefaultFilters;
  projects: ProjectsDefaultFilters;
}

export type DefaultFiltersScreenKey = keyof ScreenDefaultFiltersMap;

export interface PlanScreenPreferences {
  viewMode?: 'resource' | 'projet' | 'service';
  zoomLevel?: 'compact' | 'normal';
  showAvailability?: boolean;
  planningMode?: 'saisie' | 'lecture' | 'visualisation' | 'jalons';
  chiffreMode?: 'previsionnel' | 'consomme' | 'initial' | 'revise' | 'restant';
  selectedCapacityYear?: string;
  labelColumnWidth?: number;
  hasSeenTutorialActions?: boolean;
  hasSeenTutorialViewMode?: boolean;
  defaultFilters?: PlanDefaultFilters;
}

export interface CapacityScreenPreferences {
  zoomLevel?: 'compact' | 'normal';
  selectedCapacityYear?: string;
  defaultFilters?: CapacityDefaultFilters;
}

export interface ProjectsScreenPreferences {
  viewMode?: 'list' | 'card' | 'table';
  defaultFilters?: ProjectsDefaultFilters;
}

export interface RoadmapUserPreferences {
  theme?: ThemePreference;
  hasSeenFilterDefaultHint?: boolean;
  releaseNotes?: {
    lastSeenVersion?: string;
  };
  screens?: {
    plan?: PlanScreenPreferences;
    capacity?: CapacityScreenPreferences;
    projects?: ProjectsScreenPreferences;
    [key: string]: unknown;
  };
}

export const DEFAULT_USER_PREFERENCES: RoadmapUserPreferences = {
  theme: 'system',
  releaseNotes: {},
  screens: {
    plan: {
      zoomLevel: 'compact',
    },
    capacity: {
      zoomLevel: 'compact',
    },
    projects: {},
  },
};
