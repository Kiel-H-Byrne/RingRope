import type { VercelRequest, VercelResponse } from '@vercel/node';
import type Stripe from 'stripe';
import { SERVER_STORE_PACKS } from './_catalog';
import { getStripeClient, getSupabaseAdmin } from './_clients';

export const config = {
  api: {
    bodyParser: false,
  },
};

async function readRawBody(req: VercelRequest): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * Stripe Webhook handler for reliable, idempotent digital currency fulfillment.
 *
 * Best practices enforced:
 * - Strictly verifies `stripe-signature` using `STRIPE_WEBHOOK_SECRET` on the raw request body.
 * - Handles BOTH `checkout.session.completed` and `checkout.session.async_payment_succeeded`,
 *   fulfilling ONLY when `session.payment_status === 'paid'`.
 * - Handles `checkout.session.async_payment_failed` cleanly.
 * - Credits currency atomically & idempotently via `private.fulfill_stripe_order` (keyed by session_id).
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return res.status(500).json({ error: 'Webhook signing secret not configured.' });
  }

  const sig = req.headers['stripe-signature'];
  if (!sig || Array.isArray(sig)) {
    return res.status(400).json({ error: 'Missing stripe-signature header.' });
  }

  let event: Stripe.Event;
  try {
    const rawBody = await readRawBody(req);
    const stripe = getStripeClient();
    event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid webhook signature.';
    return res.status(400).json({ error: `Webhook signature verification failed: ${msg}` });
  }

  try {
    if (
      event.type === 'checkout.session.completed' ||
      event.type === 'checkout.session.async_payment_succeeded'
    ) {
      const session = event.data.object as Stripe.Checkout.Session;

      // Never fulfill unpaid delayed-notification sessions until payment succeeds.
      if (session.payment_status !== 'paid') {
        return res.status(200).json({ received: true, fulfilled: false, reason: 'payment_not_paid_yet' });
      }

      const userId = session.metadata?.user_id || session.client_reference_id;
      const packId = session.metadata?.pack_id;
      const pack = packId ? SERVER_STORE_PACKS[packId] : undefined;

      if (!userId || !pack) {
        return res.status(400).json({ error: 'Missing valid user_id or pack_id in session metadata.' });
      }

      const supabase = getSupabaseAdmin();
      const { data: newlyFulfilled, error } = await supabase.schema('private').rpc('fulfill_stripe_order', {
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
        return res.status(500).json({ error: `Order fulfillment failed: ${error.message}` });
      }

      return res.status(200).json({ received: true, fulfilled: Boolean(newlyFulfilled) });
    }

    if (event.type === 'checkout.session.async_payment_failed') {
      const session = event.data.object as Stripe.Checkout.Session;
      console.warn(`[stripe-webhook] Async payment failed for session ${session.id}`);
      return res.status(200).json({ received: true, status: 'async_payment_failed' });
    }

    return res.status(200).json({ received: true, ignored: event.type });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Webhook processing error.';
    return res.status(500).json({ error: msg });
  }
}
