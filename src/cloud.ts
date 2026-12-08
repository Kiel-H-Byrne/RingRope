import type { SupabaseClient, User } from '@supabase/supabase-js';
import { analytics } from './analytics';
import { isCloudConfigured, supabasePublishableKey, supabaseUrl } from './config';
import { mergeSaves, persistSave } from './storage';
import type { SaveState } from './storage';

export interface CloudUser {
  id: string;
  email: string;
}

class CloudManager {
  private client: SupabaseClient | null = null;
  private user: CloudUser | null = null;
  private pushTimer: number | null = null;
  private listeners = new Set<(user: CloudUser | null) => void>();
  lastSyncedAt: string | null = null;

  get configured(): boolean {
    return isCloudConfigured;
  }

  get currentUser(): CloudUser | null {
    return this.user;
  }

  subscribe(fn: (user: CloudUser | null) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify() {
    for (const fn of this.listeners) fn(this.user);
  }

  private setUser(u: User | null) {
    this.user = u ? { id: u.id, email: u.email ?? 'Player' } : null;
    this.notify();
  }

  async init(save: SaveState, onSaveMerged: (merged: SaveState) => void): Promise<void> {
    if (!isCloudConfigured) return;
    try {
      const { createClient } = await import('@supabase/supabase-js');
      this.client = createClient(supabaseUrl, supabasePublishableKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      });

      const { data } = await this.client.auth.getUser();
      this.setUser(data.user ?? null);
      if (data.user) {
        await this.pullAndMerge(save, onSaveMerged, false);
      }

      this.client.auth.onAuthStateChange((_event, session) => {
        const nextUser = session?.user ?? null;
        const wasSignedOut = !this.user;
        this.setUser(nextUser);
        if (nextUser && wasSignedOut) {
          analytics.trackCloudSync('sign_in');
          void this.pullAndMerge(save, onSaveMerged, false);
        }
      });
    } catch {
      // Gracefully continue offline / with local save.
    }
  }

  async sendMagicLink(email: string): Promise<{ ok: boolean; message: string }> {
    if (!this.client) {
      return { ok: false, message: 'Cloud Save is not configured in this environment.' };
    }
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      return { ok: false, message: 'Please enter a valid email address.' };
    }
    try {
      const { error } = await this.client.auth.signInWithOtp({
        email: trimmed,
        options: { emailRedirectTo: window.location.origin },
      });
      if (error) return { ok: false, message: error.message };
      return { ok: true, message: `Sign-in link sent to ${trimmed}! Check your inbox.` };
    } catch {
      return { ok: false, message: 'Unable to reach Cloud Save right now.' };
    }
  }

  async signOut(): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.auth.signOut();
      analytics.trackCloudSync('sign_out');
    } finally {
      this.setUser(null);
      this.lastSyncedAt = null;
    }
  }

  /** Pulls remote player_saves row, merges without losing progress, and pushes back. */
  async pullAndMerge(
    localSave: SaveState,
    onSaveMerged: (merged: SaveState) => void,
    preferRemoteBalances = false,
  ): Promise<boolean> {
    if (!this.client || !this.user) return false;
    try {
      const { data, error } = await this.client
        .from('player_saves')
        .select('save_data, rings, gems, updated_at')
        .eq('user_id', this.user.id)
        .maybeSingle();

      if (error) return false;

      if (data) {
        const remotePayload: Partial<SaveState> = {
          ...(typeof data.save_data === 'object' && data.save_data ? (data.save_data as Partial<SaveState>) : {}),
          rings: typeof data.rings === 'number' ? data.rings : undefined,
          gems: typeof data.gems === 'number' ? data.gems : undefined,
        };
        const merged = mergeSaves(localSave, remotePayload, preferRemoteBalances);
        Object.assign(localSave, merged);
        persistSave(localSave);
        onSaveMerged(localSave);
        analytics.trackCloudSync('pull');
      }

      await this.pushNow(localSave);
      return true;
    } catch {
      return false;
    }
  }

  /** Debounced background save push whenever local progress updates while signed in. */
  schedulePush(save: SaveState) {
    if (!this.client || !this.user) return;
    if (this.pushTimer !== null) window.clearTimeout(this.pushTimer);
    this.pushTimer = window.setTimeout(() => {
      this.pushTimer = null;
      void this.pushNow(save);
    }, 1200);
  }

  async pushNow(save: SaveState): Promise<boolean> {
    if (!this.client || !this.user) return false;
    try {
      const { error } = await this.client.from('player_saves').upsert(
        {
          user_id: this.user.id,
          save_data: save,
          rings: save.rings,
          gems: save.gems,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      );
      if (error) return false;
      this.lastSyncedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      analytics.trackCloudSync('push');
      return true;
    } catch {
      return false;
    }
  }

  private async getAccessToken(): Promise<string | null> {
    if (!this.client) return null;
    const { data } = await this.client.auth.getSession();
    return data.session?.access_token ?? null;
  }

  /** Starts a real Stripe Checkout Session on the backend for an authenticated player. */
  async startCheckout(packId: string): Promise<{ ok: boolean; url?: string; error?: string }> {
    const token = await this.getAccessToken();
    if (!token) {
      return { ok: false, error: 'Sign in to Cloud Save first so your purchased Rings & Gems are backed up.' };
    }
    try {
      const res = await fetch('/api/create-checkout-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ packId }),
      });
      const json = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !json.url) {
        return { ok: false, error: json.error ?? 'Could not start Stripe Checkout.' };
      }
      return { ok: true, url: json.url };
    } catch {
      return { ok: false, error: 'Checkout server unreachable. Please try again.' };
    }
  }

  /** Polls read-only webhook fulfillment status after returning from Stripe Checkout. */
  async checkOrderFulfillment(sessionId: string): Promise<{
    fulfilled: boolean;
    packId?: string;
    rings?: number;
    gems?: number;
  }> {
    const token = await this.getAccessToken();
    if (!token) return { fulfilled: false };
    try {
      const res = await fetch(`/api/checkout-status?session_id=${encodeURIComponent(sessionId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return { fulfilled: false };
      return (await res.json()) as { fulfilled: boolean; packId?: string; rings?: number; gems?: number };
    } catch {
      return { fulfilled: false };
    }
  }
}

export const cloud = new CloudManager();
