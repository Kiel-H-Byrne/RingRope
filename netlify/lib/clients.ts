import { createClient } from '@supabase/supabase-js';
import Stripe from 'stripe';

/**
 * Instantiates a Stripe client from `STRIPE_API_KEY` (prefer a Restricted API Key `rk_...`
 * with minimal Checkout Sessions permissions). Never embeds keys in source code.
 */
export function getStripeClient(): Stripe {
  const apiKey = process.env.STRIPE_API_KEY;
  if (!apiKey) {
    throw new Error('Missing STRIPE_API_KEY environment variable');
  }
  return new Stripe(apiKey);
}

/**
 * Server-only Supabase admin client using `SUPABASE_SERVICE_ROLE_KEY`.
 * Never expose this client or key to browsers.
 */
export function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Verifies the Bearer JWT from the request against Supabase Auth so the server
 * never trusts a client-supplied userId.
 */
export async function getAuthenticatedUser(req: Request): Promise<{ id: string; email?: string } | null> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email };
}

export function getCanonicalSiteUrl(req: Request): string {
  const configured = (process.env.VITE_SITE_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;

  const forwardedHost = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (forwardedHost) {
    const proto = req.headers.get('x-forwarded-proto') || 'https';
    return `${proto}://${forwardedHost}`;
  }

  try {
    const origin = new URL(req.url).origin;
    if (origin && origin !== 'null') return origin;
  } catch {
    // Fall through to Netlify env / canonical default
  }

  const netlifyUrl = (process.env.URL || '').trim().replace(/\/+$/, '');
  if (netlifyUrl) return netlifyUrl;

  return 'https://ringrope.kielbyrne.com';
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}
