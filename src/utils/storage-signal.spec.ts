import '@angular/compiler';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { storageSignal, parseScreenKeyMapping } from './storage-signal';
import { PreferencesService } from '../services/preferences.service';
import { signal } from '@angular/core';

describe('storageSignal adapter', () => {
  it('should parse known visual preference keys and exclude filter/search keys', () => {
    expect(parseScreenKeyMapping('plan-view-zoom-level')).toEqual({ screen: 'plan', prop: 'zoomLevel' });
    expect(parseScreenKeyMapping('plan-view-mode')).toEqual({ screen: 'plan', prop: 'viewMode' });
    expect(parseScreenKeyMapping('capacity-view-zoom-level')).toEqual({ screen: 'capacity', prop: 'zoomLevel' });
    expect(parseScreenKeyMapping('projects_view_mode')).toEqual({ screen: 'projects', prop: 'viewMode' });

    // Filter & search keys must NOT auto-sync to PreferencesService
    expect(parseScreenKeyMapping('plan-view-filter-equipes')).toBeNull();
    expect(parseScreenKeyMapping('plan-view-filter-period-enabled')).toBeNull();
    expect(parseScreenKeyMapping('plan-view-filter-size-enabled')).toBeNull();
    expect(parseScreenKeyMapping('plan-view-week-filters')).toBeNull();
    expect(parseScreenKeyMapping('plan-view-global-search')).toBeNull();
    expect(parseScreenKeyMapping('plan-view-filter-search')).toBeNull();
    expect(parseScreenKeyMapping('capacity-view-selected-teams')).toBeNull();
    expect(parseScreenKeyMapping('projects_view_status_filter')).toBeNull();
    expect(parseScreenKeyMapping('projects_view_search_query')).toBeNull();
    expect(parseScreenKeyMapping('unknown-key')).toBeNull();
  });

  describe('with mocked PreferencesService in injection context', () => {
    let mockPreferencesService: any;
    let mockPrefsSignal: any;
    let mockIsLoadedSignal: any;

    beforeEach(() => {
      localStorage.clear();
      mockIsLoadedSignal = signal<boolean>(true);
      mockPrefsSignal = signal<any>({
        screens: {
          plan: {
            zoomLevel: 'compact',
          },
        },
      });

      mockPreferencesService = {
        preferences: mockPrefsSignal,
        isLoaded: mockIsLoadedSignal,
        getScreenPreference: vi.fn((screen: string, prop: string, defaultValue: any) => {
          return mockPrefsSignal()?.screens?.[screen]?.[prop] ?? defaultValue;
        }),
        setScreenPreference: vi.fn(),
      };

      TestBed.configureTestingModule({
        providers: [
          { provide: PreferencesService, useValue: mockPreferencesService },
        ],
      });
    });

    it('should read from PreferencesService on creation if available', () => {
      TestBed.runInInjectionContext(() => {
        const s = storageSignal('plan-view-zoom-level', 'normal');
        expect(s()).toBe('compact');
      });
    });

    it('should notify PreferencesService when signal changes', () => {
      TestBed.runInInjectionContext(() => {
        const s = storageSignal('plan-view-zoom-level', 'compact');
        TestBed.flushEffects();

        s.set('normal');
        TestBed.flushEffects();

        expect(mockPreferencesService.setScreenPreference).toHaveBeenCalledWith('plan', 'zoomLevel', 'normal');
        expect(localStorage.getItem('plan-view-zoom-level')).toBe(JSON.stringify('normal'));
      });
    });

    it('should NOT notify PreferencesService for filter or search keys', () => {
      TestBed.runInInjectionContext(() => {
        const eq = storageSignal<string[]>('plan-view-filter-equipes', []);
        const search = storageSignal<string>('plan-view-global-search', '');
        TestBed.flushEffects();

        eq.set(['team-1']);
        search.set('alpha');
        TestBed.flushEffects();

        expect(mockPreferencesService.setScreenPreference).not.toHaveBeenCalled();
        expect(localStorage.getItem('plan-view-filter-equipes')).toBe(JSON.stringify(['team-1']));
        expect(localStorage.getItem('plan-view-global-search')).toBe(JSON.stringify('alpha'));
      });
    });

    it('should NOT overwrite PreferencesService when isLoaded toggles to true for visual preferences', () => {
      mockIsLoadedSignal.set(false);
      mockPrefsSignal.set({
        screens: {
          plan: {
            viewMode: 'projet',
          },
        },
      });

      TestBed.runInInjectionContext(() => {
        const s = storageSignal<string>('plan-view-mode', 'resource');
        TestBed.flushEffects();

        // Remote preferences finish loading
        mockIsLoadedSignal.set(true);
        TestBed.flushEffects();

        // Should not call setScreenPreference with default 'resource'
        expect(mockPreferencesService.setScreenPreference).not.toHaveBeenCalled();
        expect(s()).toBe('projet');
      });
    });
  });
});
