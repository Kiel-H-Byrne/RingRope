/**
 * Runtime environment configuration backed by Vite `VITE_*` variables.
 *
 * Production builds default to `isAdmin = false` and `isDevMode = false`.
 * Optional integrations (GA4 Analytics, Supabase Cloud Save, Stripe Checkout)
 * activate automatically when their corresponding env vars are set and degrade
 * gracefully when omitted.
 */
const env = (import.meta as unknown as { env?: Record<string, string | boolean | undefined> }).env ?? {};

function envStr(key: string): string {
  const val = env[key];
  return typeof val === 'string' ? val.trim() : '';
}

export const isProd: boolean = env.PROD === true;

export const isDevMode: boolean =
  env.VITE_DEV_MODE === 'true' || (env.DEV === true && env.VITE_DEV_MODE !== 'false');

export const isAdmin: boolean = env.VITE_ADMIN_MODE === 'true' || isDevMode;

/** Canonical production site URL. */
export const siteUrl: string = envStr('VITE_SITE_URL') || 'https://ringrope.kielbyrne.com';

/** Google Analytics 4 Measurement ID (defaults to kielbyrne.com GA4 property `G-TRJ9G76EXD`; set `off` to disable). */
const rawGaId = envStr('VITE_GA_MEASUREMENT_ID');
export const gaMeasurementId: string = rawGaId.toLowerCase() === 'off' ? '' : rawGaId || 'G-TRJ9G76EXD';

/** Supabase project URL and publishable (anon) key for Cloud Save & Auth. */
export const supabaseUrl: string = envStr('VITE_SUPABASE_URL');
export const supabasePublishableKey: string =
  envStr('VITE_SUPABASE_PUBLISHABLE_KEY') || envStr('VITE_SUPABASE_ANON_KEY');
export const isCloudConfigured: boolean = Boolean(supabaseUrl && supabasePublishableKey);

/** Enable real Stripe Checkout flow when backend API routes + Stripe keys are configured. */
export const isStripeCheckoutEnabled: boolean =
  envStr('VITE_STRIPE_CHECKOUT_ENABLED') === 'true' && isCloudConfigured;
