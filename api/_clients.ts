import { createClient } from '@supabase/supabase-js';
import type { VercelRequest } from '@vercel/node';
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
export async function getAuthenticatedUser(req: VercelRequest): Promise<{ id: string; email?: string } | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email };
}

export function getCanonicalSiteUrl(req: VercelRequest): string {
  const configured = (process.env.VITE_SITE_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const proto = (req.headers['x-forwarded-proto'] as string) || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'ringrope.kielbyrne.com';
  return `${proto}://${host}`;
}
