import { gaMeasurementId, isDevMode } from './config';

type EventParams = Record<string, string | number | boolean | undefined>;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

const CONSENT_STORAGE_KEY = 'catch-your-ring-analytics-consent-v1';

class AnalyticsTracker {
  private initialized = false;
  private optedOut = false;
  private sessionStartMs = Date.now();
  private levelStartMs = Date.now();
  private levelsPlayed = 0;
  private levelsWon = 0;
  private totalCuts = 0;
  private maxLevelIndex = 0;
  private sessionEndSent = false;

  constructor() {
    this.optedOut = this.loadOptOut();
  }

  private loadOptOut(): boolean {
    try {
      return localStorage.getItem(CONSENT_STORAGE_KEY) === 'denied';
    } catch {
      return false;
    }
  }

  get analyticsEnabled(): boolean {
    return !this.optedOut;
  }

  setAnalyticsConsent(granted: boolean) {
    this.optedOut = !granted;
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, granted ? 'granted' : 'denied');
    } catch {
      // Ignore storage failures.
    }
    try {
      window.gtag?.('consent', 'update', {
        analytics_storage: granted ? 'granted' : 'denied',
        ad_storage: 'denied',
      });
    } catch {
      // Ignore ad-blocker errors.
    }
  }

  /** Dynamically injects GA4 gtag.js without blocking initial render, respecting Consent Mode v2. */
  init(initialContext: { equippedRing: string; equippedCatcher: string }) {
    if (this.initialized) return;
    this.initialized = true;
    this.sessionStartMs = Date.now();

    if (gaMeasurementId && typeof document !== 'undefined') {
      try {
        window.dataLayer = window.dataLayer || [];
        window.gtag = function gtag(...args: unknown[]) {
          window.dataLayer?.push(args);
        };

        // Google Consent Mode v2 default (no ads; analytics respects user preference)
        window.gtag('consent', 'default', {
          analytics_storage: this.optedOut ? 'denied' : 'granted',
          ad_storage: 'denied',
          ad_user_data: 'denied',
          ad_personalization: 'denied',
        });

        window.gtag('js', new Date());
        window.gtag('set', 'user_properties', {
          app_name: 'catch_your_ring',
        });
        window.gtag('config', gaMeasurementId, {
          send_page_view: true,
          anonymize_ip: true,
          cookie_domain: 'auto',
          ...(isDevMode ? { debug_mode: true } : {}),
        });

        const script = document.createElement('script');
        script.async = true;
        script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaMeasurementId)}`;
        script.onerror = () => {
          // Gracefully ignore when offline or blocked by content blockers.
        };
        document.head.appendChild(script);
      } catch {
        // Never break gameplay if analytics init fails.
      }
    }

    const isPwa =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(display-mode: standalone)').matches ||
        (navigator as unknown as { standalone?: boolean }).standalone === true);
    const w = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const viewportBucket = w < 640 ? 'mobile' : w < 1024 ? 'tablet' : 'desktop';

    this.track('app_session_start', {
      is_pwa: isPwa,
      viewport_bucket: viewportBucket,
      equipped_ring: initialContext.equippedRing,
      equipped_catcher: initialContext.equippedCatcher,
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.flushSessionSummary();
      });
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => this.flushSessionSummary());
    }
  }

  /** Tracks a GA4 event (snake_case) with graceful degradation when offline or unconfigured. */
  track(eventName: string, params: EventParams = {}) {
    if (this.optedOut) return;

    const cleanParams: Record<string, string | number | boolean> = {
      app_name: 'catch_your_ring',
    };
    for (const [key, val] of Object.entries(params)) {
      if (val !== undefined) cleanParams[key] = val;
    }
    if (isDevMode) cleanParams.debug_mode = true;

    try {
      if (gaMeasurementId && typeof window !== 'undefined' && typeof window.gtag === 'function') {
        window.gtag('event', eventName, cleanParams);
      } else if (isDevMode) {
        console.debug(`[analytics] ${eventName}`, cleanParams);
      }
    } catch {
      // Never throw on ad-blocked or offline clients.
    }
  }

  trackLevelStart(info: { levelId: string; tourId: number; levelIndex: number; isRetry: boolean; attemptNumber: number }) {
    this.levelStartMs = Date.now();
    this.levelsPlayed += 1;
    this.maxLevelIndex = Math.max(this.maxLevelIndex, info.levelIndex);
    this.track('level_start', {
      level_id: info.levelId,
      tour_id: info.tourId,
      level_index: info.levelIndex + 1,
      is_retry: info.isRetry,
      attempt_number: info.attemptNumber,
    });
  }

  trackCut(info: { levelId: string; cutNumber: number; severedCount: number; parCuts: number }) {
    this.totalCuts += 1;
    this.track('level_cut', {
      level_id: info.levelId,
      cut_number: info.cutNumber,
      severed_count: info.severedCount,
      par_cuts: info.parCuts,
    });
  }

  trackLevelWin(info: {
    levelId: string;
    tourId: number;
    cuts: number;
    parCuts: number;
    stars: number;
    precisionPct: number;
    precisionLabel: string;
    ringsEarned: number;
    gemsEarned: number;
    attemptsBeforeWin: number;
    equippedRing: string;
    equippedCatcher: string;
  }) {
    this.levelsWon += 1;
    const durationSec = Math.max(0.1, Number(((Date.now() - this.levelStartMs) / 1000).toFixed(1)));
    this.track('level_win', {
      level_id: info.levelId,
      tour_id: info.tourId,
      cuts: info.cuts,
      par_cuts: info.parCuts,
      stars: info.stars,
      precision_pct: info.precisionPct,
      precision_label: info.precisionLabel,
      rings_earned: info.ringsEarned,
      gems_earned: info.gemsEarned,
      retry_count: info.attemptsBeforeWin,
      duration_sec: durationSec,
      equipped_ring: info.equippedRing,
      equipped_catcher: info.equippedCatcher,
    });
  }

  trackLevelMiss(info: {
    levelId: string;
    tourId: number;
    cuts: number;
    attemptNumber: number;
    reason: 'out_of_bounds' | 'manual_retry';
  }) {
    const durationSec = Math.max(0.1, Number(((Date.now() - this.levelStartMs) / 1000).toFixed(1)));
    this.track('level_miss', {
      level_id: info.levelId,
      tour_id: info.tourId,
      cuts: info.cuts,
      retry_count: info.attemptNumber,
      reason: info.reason,
      duration_sec: durationSec,
    });
  }

  trackShopOpen(tab: string, rings: number, gems: number) {
    this.track('shop_open', {
      tab,
      rings_balance: rings,
      gems_balance: gems,
    });
  }

  trackShopTab(tab: string) {
    this.track('shop_tab_view', { tab });
  }

  trackItemPurchased(itemType: 'ring' | 'catcher', itemId: string, priceRings: number) {
    this.track('item_purchased', {
      item_type: itemType,
      item_id: itemId,
      price_rings: priceRings,
    });
  }

  trackItemEquipped(itemType: 'ring' | 'catcher', itemId: string) {
    this.track('item_equipped', {
      item_type: itemType,
      item_id: itemId,
    });
  }

  trackGemsExchanged(packId: string, gemsSpent: number, ringsGained: number) {
    this.track('gems_exchanged', {
      pack_id: packId,
      gems_spent: gemsSpent,
      rings_gained: ringsGained,
    });
  }

  trackCheckoutStarted(packId: string, priceUsd: string, rings: number, gems: number) {
    this.track('checkout_started', {
      pack_id: packId,
      price_usd: priceUsd,
      rings,
      gems,
    });
  }

  trackCheckoutCompleted(packId: string, rings: number, gems: number) {
    this.track('checkout_completed', {
      pack_id: packId,
      rings,
      gems,
    });
  }

  trackTipRevealed(levelId: string, attemptNumber: number) {
    this.track('tip_revealed', {
      level_id: levelId,
      retry_count: attemptNumber,
    });
  }

  trackCloudSync(action: 'sign_in' | 'sign_out' | 'pull' | 'push') {
    this.track('cloud_sync', { action });
  }

  private flushSessionSummary() {
    if (this.sessionEndSent) return;
    this.sessionEndSent = true;
    const totalSessionSec = Math.max(1, Math.round((Date.now() - this.sessionStartMs) / 1000));
    this.track('session_end', {
      total_session_sec: totalSessionSec,
      levels_played: this.levelsPlayed,
      levels_won: this.levelsWon,
      total_cuts: this.totalCuts,
      max_level_reached: this.maxLevelIndex + 1,
    });
  }
}

export const analytics = new AnalyticsTracker();
