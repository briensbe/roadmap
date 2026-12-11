import '@angular/compiler';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ToastService } from './toast.service';

let authStateCallback: ((event: string, session: any) => void) | null = null;
const mockMaybeSingle = vi.fn();
const mockEq = vi.fn(() => ({ maybeSingle: mockMaybeSingle }));
const mockSelect = vi.fn(() => ({ eq: mockEq }));
const mockFrom = vi.fn(() => ({ select: mockSelect }));

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    auth: {
      onAuthStateChange: vi.fn((cb: (event: string, session: any) => void) => {
        authStateCallback = cb;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
    from: mockFrom,
  })),
}));

import { SupabaseService } from './supabase.service';

describe('SupabaseService onAuthStateChange tab-focus guard', () => {
  beforeEach(() => {
    authStateCallback = null;
    vi.clearAllMocks();
    sessionStorage.clear();
    mockMaybeSingle.mockResolvedValue({
      data: { id: 'user-1', email: 'test@example.com', role: 'editor' },
      error: null,
    });

    TestBed.configureTestingModule({
      providers: [
        SupabaseService,
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: ToastService, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
      ],
    });
  });

  it('should skip redundant profile reload and authState$ emission on tab focus SIGNED_IN / TOKEN_REFRESHED for same user', async () => {
    const service = TestBed.inject(SupabaseService);
    const authEmissions: string[] = [];
    service.authState$.subscribe((state) => {
      if (state) authEmissions.push(state.event);
    });

    // Initial sign-in
    authStateCallback!('SIGNED_IN', {
      access_token: 'token-1',
      user: { id: 'user-1', email: 'test@example.com' },
    });
    await new Promise((r) => setTimeout(r, 10));

    expect(mockFrom).toHaveBeenCalledTimes(1);
    expect(authEmissions).toEqual(['SIGNED_IN']);
    expect(service.accessToken).toBe('token-1');
    const initialUserRef = service.user();

    // Simulated tab focus re-emission for same user
    authStateCallback!('TOKEN_REFRESHED', {
      access_token: 'token-2',
      user: { id: 'user-1', email: 'test@example.com' },
    });
    authStateCallback!('SIGNED_IN', {
      access_token: 'token-3',
      user: { id: 'user-1', email: 'test@example.com' },
    });
    await new Promise((r) => setTimeout(r, 10));

    expect(mockFrom).toHaveBeenCalledTimes(1); // No extra roadmap_user_profiles fetch!
    expect(authEmissions).toEqual(['SIGNED_IN']); // No redundant authState$ emission!
    expect(service.user()).toBe(initialUserRef); // Same signal reference!
    expect(service.accessToken).toBe('token-3'); // Token still updated!
  });
});
