import type { Config, Context } from '@netlify/functions';
import { getAuthenticatedUser, getSupabaseAdmin, jsonResponse } from '../lib/clients';

/**
 * Read-only order fulfillment status check after returning from Stripe Checkout.
 * Fulfillment happens strictly in `/api/stripe-webhook` — this endpoint only reports
 * whether the webhook has already credited the authenticated player's order.
 */
export default async function handler(req: Request, _context: Context): Promise<Response> {
  if (req.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405, { Allow: 'GET' });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return jsonResponse({ error: 'Authentication required.' }, 401);
    }

    const url = new URL(req.url);
    const sessionId = (url.searchParams.get('session_id') ?? '').trim();
    if (!sessionId) {
      return jsonResponse({ error: 'Missing session_id query parameter.' }, 400);
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('stripe_orders')
      .select('pack_id, rings_granted, gems_granted, payment_status, fulfilled_at')
      .eq('session_id', sessionId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) {
      return jsonResponse({ error: error.message }, 500);
    }

    if (!data) {
      return jsonResponse({ fulfilled: false }, 200);
    }

    return jsonResponse(
      {
        fulfilled: true,
        packId: data.pack_id,
        rings: data.rings_granted,
        gems: data.gems_granted,
        paymentStatus: data.payment_status,
        fulfilledAt: data.fulfilled_at,
      },
      200,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to check order status.';
    return jsonResponse({ error: msg }, 500);
  }
}

export const config: Config = {
  path: '/api/checkout-status',
};
