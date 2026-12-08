import type { Config, Context } from '@netlify/functions';
import type Stripe from 'stripe';
import { SERVER_STORE_PACKS } from '../lib/catalog';
import { getStripeClient, getSupabaseAdmin, jsonResponse } from '../lib/clients';

/**
 * Stripe Webhook handler for reliable, idempotent digital currency fulfillment.
 *
 * Best practices enforced:
 * - Strictly verifies `stripe-signature` using `STRIPE_WEBHOOK_SECRET` on the exact raw body (`req.text()`).
 * - Handles BOTH `checkout.session.completed` and `checkout.session.async_payment_succeeded`,
 *   fulfilling ONLY when `session.payment_status === 'paid'`.
 * - Handles `checkout.session.async_payment_failed` cleanly.
 * - Credits currency atomically & idempotently via `private.fulfill_stripe_order` (keyed by session_id).
 */
export default async function handler(req: Request, _context: Context): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, { Allow: 'POST' });
  }

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return jsonResponse({ error: 'Webhook signing secret not configured.' }, 500);
  }

  const sig = req.headers.get('stripe-signature');
  if (!sig) {
    return jsonResponse({ error: 'Missing stripe-signature header.' }, 400);
  }

  let event: Stripe.Event;
  try {
    const rawBody = await req.text();
    const stripe = getStripeClient();
    event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid webhook signature.';
    return jsonResponse({ error: `Webhook signature verification failed: ${msg}` }, 400);
  }

  try {
    if (
      event.type === 'checkout.session.completed' ||
      event.type === 'checkout.session.async_payment_succeeded'
    ) {
      const session = event.data.object as Stripe.Checkout.Session;

      // Never fulfill unpaid delayed-notification sessions until payment succeeds.
      if (session.payment_status !== 'paid') {
        return jsonResponse(
          { received: true, fulfilled: false, reason: 'payment_not_paid_yet' },
          200,
        );
      }

      const userId = session.metadata?.user_id || session.client_reference_id;
      const packId = session.metadata?.pack_id;
      const pack = packId ? SERVER_STORE_PACKS[packId] : undefined;

      if (!userId || !pack) {
        return jsonResponse(
          { error: 'Missing valid user_id or pack_id in session metadata.' },
          400,
        );
      }

      const supabase = getSupabaseAdmin();
      const { data: newlyFulfilled, error } = await supabase
        .schema('private')
        .rpc('fulfill_stripe_order', {
          p_session_id: session.id,
          p_user_id: userId,
          p_pack_id: pack.id,
          p_rings: pack.rings,
          p_gems: pack.gems,
          p_amount_total: session.amount_total ?? pack.amountCents,
          p_currency: session.currency ?? pack.currency,
          p_payment_status: session.payment_status,
        });

      if (error) {
        return jsonResponse({ error: `Order fulfillment failed: ${error.message}` }, 500);
      }

      return jsonResponse({ received: true, fulfilled: Boolean(newlyFulfilled) }, 200);
    }

    if (event.type === 'checkout.session.async_payment_failed') {
      const session = event.data.object as Stripe.Checkout.Session;
      console.warn(`[stripe-webhook] Async payment failed for session ${session.id}`);
      return jsonResponse({ received: true, status: 'async_payment_failed' }, 200);
    }

    return jsonResponse({ received: true, ignored: event.type }, 200);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Webhook processing error.';
    return jsonResponse({ error: msg }, 500);
  }
}

export const config: Config = {
  path: '/api/stripe-webhook',
};
