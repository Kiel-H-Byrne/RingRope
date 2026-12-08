import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAuthenticatedUser, getSupabaseAdmin } from './_clients';

/**
 * Read-only order fulfillment status check after returning from Stripe Checkout.
 * Fulfillment happens strictly in `/api/stripe-webhook` — this endpoint only reports
 * whether the webhook has already credited the authenticated player's order.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const sessionId = typeof req.query.session_id === 'string' ? req.query.session_id.trim() : '';
    if (!sessionId) {
      return res.status(400).json({ error: 'Missing session_id query parameter.' });
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('stripe_orders')
      .select('pack_id, rings_granted, gems_granted, payment_status, fulfilled_at')
      .eq('session_id', sessionId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    if (!data) {
      return res.status(200).json({ fulfilled: false });
    }

    return res.status(200).json({
      fulfilled: true,
      packId: data.pack_id,
      rings: data.rings_granted,
      gems: data.gems_granted,
      paymentStatus: data.payment_status,
      fulfilledAt: data.fulfilled_at,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to check order status.';
    return res.status(500).json({ error: msg });
  }
}
