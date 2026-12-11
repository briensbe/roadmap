import '@angular/compiler';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DefaultFilterControlComponent } from './default-filter-control.component';

describe('DefaultFilterControlComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DefaultFilterControlComponent],
    }).compileComponents();
  });

  it('should render nothing when no active filters and no saved default', () => {
    const fixture = TestBed.createComponent(DefaultFilterControlComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.default-filter-control')).toBeNull();
  });

  it('should show "Définir par défaut" and optional nudge when filters active without saved default', () => {
    const fixture = TestBed.createComponent(DefaultFilterControlComponent);
    fixture.componentRef.setInput('hasActiveFilters', true);
    fixture.componentRef.setInput('hasSavedDefault', false);
    fixture.componentRef.setInput('showNudge', true);
    fixture.detectChanges();

    const saveBtn = fixture.nativeElement.querySelector('.dfc-btn-save') as HTMLButtonElement;
    const nudge = fixture.nativeElement.querySelector('.dfc-nudge') as HTMLElement;
    expect(saveBtn).not.toBeNull();
    expect(saveBtn.textContent).toContain('Définir par défaut');
    expect(nudge).not.toBeNull();

    const saveSpy = vi.fn();
    const dismissSpy = vi.fn();
    fixture.componentInstance.saveDefault.subscribe(saveSpy);
    fixture.componentInstance.dismissNudge.subscribe(dismissSpy);

    saveBtn.click();
    (fixture.nativeElement.querySelector('.dfc-nudge-close') as HTMLButtonElement).click();

    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(dismissSpy).toHaveBeenCalledTimes(1);
  });

  it('should show "Par défaut" badge and clear button when matching saved default', () => {
    const fixture = TestBed.createComponent(DefaultFilterControlComponent);
    fixture.componentRef.setInput('hasActiveFilters', true);
    fixture.componentRef.setInput('hasSavedDefault', true);
    fixture.componentRef.setInput('isMatchingDefault', true);
    fixture.detectChanges();

    const badge = fixture.nativeElement.querySelector('.dfc-badge-saved') as HTMLElement;
    expect(badge).not.toBeNull();
    expect(badge.textContent).toContain('Par défaut');

    const clearSpy = vi.fn();
    fixture.componentInstance.clearDefault.subscribe(clearSpy);
    (fixture.nativeElement.querySelector('.dfc-icon-clear') as HTMLButtonElement).click();
    expect(clearSpy).toHaveBeenCalledTimes(1);
  });

  it('should show "Mettre à jour" and restore icon when active filters differ from saved default', () => {
    const fixture = TestBed.createComponent(DefaultFilterControlComponent);
    fixture.componentRef.setInput('hasActiveFilters', true);
    fixture.componentRef.setInput('hasSavedDefault', true);
    fixture.componentRef.setInput('isMatchingDefault', false);
    fixture.detectChanges();

    const updateBtn = fixture.nativeElement.querySelector('.dfc-btn-update') as HTMLButtonElement;
    const restoreBtn = fixture.nativeElement.querySelector('.dfc-btn-restore-icon') as HTMLButtonElement;
    expect(updateBtn).not.toBeNull();
    expect(restoreBtn).not.toBeNull();

    const saveSpy = vi.fn();
    const restoreSpy = vi.fn();
    fixture.componentInstance.saveDefault.subscribe(saveSpy);
    fixture.componentInstance.restoreDefault.subscribe(restoreSpy);

    updateBtn.click();
    restoreBtn.click();

    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(restoreSpy).toHaveBeenCalledTimes(1);
  });

  it('should show "Mon défaut" restore button when filters are cleared temporarily', () => {
    const fixture = TestBed.createComponent(DefaultFilterControlComponent);
    fixture.componentRef.setInput('hasActiveFilters', false);
    fixture.componentRef.setInput('hasSavedDefault', true);
    fixture.componentRef.setInput('isMatchingDefault', false);
    fixture.detectChanges();

    const restoreBtn = fixture.nativeElement.querySelector('.dfc-btn-restore') as HTMLButtonElement;
    expect(restoreBtn).not.toBeNull();
    expect(restoreBtn.textContent).toContain('Mon défaut');
  });
});
