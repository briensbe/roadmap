import '@angular/compiler';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { createDefaultFilterController } from './default-filter-state';
import { PreferencesService } from '../services/preferences.service';
import { ToastService } from '../services/toast.service';
import { RoadmapUserPreferences } from '../models/preferences.model';

describe('createDefaultFilterController', () => {
  let mockPrefsSignal: ReturnType<typeof signal<RoadmapUserPreferences>>;
  let mockIsLoadedSignal: ReturnType<typeof signal<boolean>>;
  let mockPreferencesService: {
    preferences: typeof mockPrefsSignal;
    isLoaded: typeof mockIsLoadedSignal;
    getDefaultFilters: ReturnType<typeof vi.fn>;
    saveDefaultFilters: ReturnType<typeof vi.fn>;
    clearDefaultFilters: ReturnType<typeof vi.fn>;
    hasSeenFilterDefaultHint: ReturnType<typeof vi.fn>;
    markFilterDefaultHintSeen: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    localStorage.clear();
    mockPrefsSignal = signal<RoadmapUserPreferences>({
      hasSeenFilterDefaultHint: false,
      screens: {
        capacity: {
          defaultFilters: { selectedTeamIds: ['team-default'] },
        },
      },
    });
    mockIsLoadedSignal = signal<boolean>(false);

    mockPreferencesService = {
      preferences: mockPrefsSignal,
      isLoaded: mockIsLoadedSignal,
      getDefaultFilters: vi.fn((screen: 'plan' | 'capacity' | 'projects') => {
        return (mockPrefsSignal().screens?.[screen] as any)?.defaultFilters ?? null;
      }),
      saveDefaultFilters: vi.fn().mockResolvedValue(undefined),
      clearDefaultFilters: vi.fn().mockResolvedValue(undefined),
      hasSeenFilterDefaultHint: vi.fn(() => mockPrefsSignal().hasSeenFilterDefaultHint === true),
      markFilterDefaultHintSeen: vi.fn().mockResolvedValue(undefined),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PreferencesService, useValue: mockPreferencesService },
        { provide: ToastService, useValue: { success: vi.fn(), info: vi.fn() } },
      ],
    });
  });

  it('should apply saved default filters when localStorage is empty (GPO wipe / new device)', () => {
    const selectedTeamIds = signal<string[]>([]);

    TestBed.runInInjectionContext(() => {
      const ctrl = createDefaultFilterController({
        screen: 'capacity',
        storageKeys: ['capacity-view-selected-teams'],
        getCurrentFilters: () => ({ selectedTeamIds: [...selectedTeamIds()] }),
        hasActiveFilters: () => selectedTeamIds().length > 0,
        applyFilters: (f) => selectedTeamIds.set(f.selectedTeamIds ?? []),
      });

      TestBed.flushEffects();
      expect(selectedTeamIds()).toEqual([]);

      mockIsLoadedSignal.set(true);
      TestBed.flushEffects();

      expect(selectedTeamIds()).toEqual(['team-default']);
      expect(ctrl.isMatchingDefault()).toBe(true);
    });
  });

  it('should preserve localStorage filters on F5 reload and report mismatch with saved default', () => {
    localStorage.setItem('capacity-view-selected-teams', JSON.stringify(['team-temp']));
    const selectedTeamIds = signal<string[]>(['team-temp']);

    TestBed.runInInjectionContext(() => {
      const ctrl = createDefaultFilterController({
        screen: 'capacity',
        storageKeys: ['capacity-view-selected-teams'],
        getCurrentFilters: () => ({ selectedTeamIds: [...selectedTeamIds()] }),
        hasActiveFilters: () => selectedTeamIds().length > 0,
        applyFilters: (f) => selectedTeamIds.set(f.selectedTeamIds ?? []),
      });

      mockIsLoadedSignal.set(true);
      TestBed.flushEffects();

      expect(selectedTeamIds()).toEqual(['team-temp']);
      expect(ctrl.hasSavedDefault()).toBe(true);
      expect(ctrl.isMatchingDefault()).toBe(false);

      ctrl.restoreDefault();
      expect(selectedTeamIds()).toEqual(['team-default']);
      expect(ctrl.isMatchingDefault()).toBe(true);
    });
  });

  it('should show nudge only when loaded, hint not seen, no saved default, and filters active', () => {
    mockPrefsSignal.set({ hasSeenFilterDefaultHint: false, screens: { capacity: {} } });
    const selectedTeamIds = signal<string[]>([]);

    TestBed.runInInjectionContext(() => {
      const ctrl = createDefaultFilterController({
        screen: 'capacity',
        storageKeys: ['capacity-view-selected-teams'],
        getCurrentFilters: () => ({ selectedTeamIds: [...selectedTeamIds()] }),
        hasActiveFilters: () => selectedTeamIds().length > 0,
        applyFilters: (f) => selectedTeamIds.set(f.selectedTeamIds ?? []),
      });

      mockIsLoadedSignal.set(true);
      expect(ctrl.showNudge()).toBe(false);

      selectedTeamIds.set(['team-1']);
      expect(ctrl.showNudge()).toBe(true);

      mockPrefsSignal.set({ hasSeenFilterDefaultHint: true, screens: { capacity: {} } });
      expect(ctrl.showNudge()).toBe(false);
    });
  });
});
