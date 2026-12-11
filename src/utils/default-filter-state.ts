import { computed, effect, inject, Signal, untracked } from '@angular/core';
import { PreferencesService, deepEqual } from '../services/preferences.service';
import { ToastService } from '../services/toast.service';
import { DefaultFiltersScreenKey, ScreenDefaultFiltersMap } from '../models/preferences.model';

export interface DefaultFilterControllerOptions<K extends DefaultFiltersScreenKey> {
  screen: K;
  storageKeys: readonly string[];
  getCurrentFilters: () => ScreenDefaultFiltersMap[K];
  hasActiveFilters: () => boolean;
  applyFilters: (filters: ScreenDefaultFiltersMap[K]) => void;
  hasExternalOverride?: () => boolean;
}

export interface DefaultFilterController<K extends DefaultFiltersScreenKey> {
  readonly savedDefault: Signal<ScreenDefaultFiltersMap[K] | null>;
  readonly hasActiveFilters: Signal<boolean>;
  readonly hasSavedDefault: Signal<boolean>;
  readonly isMatchingDefault: Signal<boolean>;
  readonly showNudge: Signal<boolean>;
  saveDefault(): Promise<void>;
  restoreDefault(): void;
  clearDefault(): Promise<void>;
  dismissNudge(): Promise<void>;
}

/**
 * Checks synchronously whether any of the given keys already exist in localStorage.
 * Must be called during component initialization before storageSignal effects flush.
 */
export function hasAnyLocalStorageKey(keys: readonly string[]): boolean {
  if (typeof localStorage === 'undefined') {
    return false;
  }
  try {
    return keys.some((key) => localStorage.getItem(key) !== null);
  } catch {
    return false;
  }
}

/**
 * Creates a reactive controller managing the explicit default filter lifecycle
 * for a screen (Planification, Capacité, Projets):
 * - Applies saved default filters from Supabase once loaded if localStorage had no filter keys (e.g. GPO wipe / new device)
 * - Keeps localStorage working filters intact across F5 reloads
 * - Exposes reactive UI state (hasActiveFilters, hasSavedDefault, isMatchingDefault, showNudge)
 * - Provides save / restore / clear / dismissNudge actions
 */
export function createDefaultFilterController<K extends DefaultFiltersScreenKey>(
  options: DefaultFilterControllerOptions<K>
): DefaultFilterController<K> {
  const preferencesService = inject(PreferencesService, { optional: true });
  const toastService = inject(ToastService, { optional: true });

  const hadLocalKeysAtBoot = hasAnyLocalStorageKey(options.storageKeys);
  let hasAppliedRemoteDefault = false;

  const savedDefault = computed<ScreenDefaultFiltersMap[K] | null>(() => {
    if (!preferencesService) return null;
    // Track preferences signal reactively
    preferencesService.preferences();
    return preferencesService.getDefaultFilters(options.screen);
  });

  const hasActiveFilters = computed<boolean>(() => options.hasActiveFilters());
  const hasSavedDefault = computed<boolean>(() => savedDefault() !== null);
  const isMatchingDefault = computed<boolean>(() => {
    const saved = savedDefault();
    if (!saved) return false;
    return deepEqual(options.getCurrentFilters(), saved);
  });

  const showNudge = computed<boolean>(() => {
    if (!preferencesService || !preferencesService.isLoaded()) return false;
    // Track preferences signal reactively for hasSeenFilterDefaultHint
    preferencesService.preferences();
    if (preferencesService.hasSeenFilterDefaultHint()) return false;
    return !hasSavedDefault() && hasActiveFilters();
  });

  if (preferencesService) {
    effect(() => {
      if (hasAppliedRemoteDefault) return;
      if (!preferencesService.isLoaded()) return;

      hasAppliedRemoteDefault = true;
      if (hadLocalKeysAtBoot) return;
      if (options.hasExternalOverride && untracked(() => options.hasExternalOverride!())) return;

      const defaults = untracked(() => preferencesService.getDefaultFilters(options.screen));
      if (defaults) {
        untracked(() => options.applyFilters(defaults));
      }
    });
  }

  return {
    savedDefault,
    hasActiveFilters,
    hasSavedDefault,
    isMatchingDefault,
    showNudge,
    async saveDefault() {
      if (!preferencesService) return;
      const isUpdate = hasSavedDefault();
      await preferencesService.saveDefaultFilters(options.screen, options.getCurrentFilters());
      toastService?.success(isUpdate ? 'Filtre par défaut mis à jour' : 'Filtre par défaut enregistré');
    },
    restoreDefault() {
      const defaults = savedDefault();
      if (!defaults) return;
      options.applyFilters(defaults);
    },
    async clearDefault() {
      if (!preferencesService) return;
      await preferencesService.clearDefaultFilters(options.screen);
      toastService?.info('Filtre par défaut supprimé');
    },
    async dismissNudge() {
      if (!preferencesService) return;
      await preferencesService.markFilterDefaultHintSeen();
    },
  };
}
