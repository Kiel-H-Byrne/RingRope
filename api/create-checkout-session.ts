import type { VercelRequest, VercelResponse } from '@vercel/node';
import { SERVER_STORE_PACKS } from './_catalog';
import { getAuthenticatedUser, getCanonicalSiteUrl, getStripeClient } from './_clients';

/**
 * Creates a Stripe-hosted Checkout Session for an authenticated Catch Your Ring! player.
 *
 * Best practices enforced:
 * - Uses Checkout Sessions API with dynamic payment methods (`payment_method_types` omitted).
 * - Resolves pack pricing & rewards strictly server-side from `SERVER_STORE_PACKS`.
 * - Verifies Supabase Auth JWT before creating a session.
 * - Includes `integration_identifier` with 8-letter random suffix for Dashboard tracking.
 * - Fulfillment is performed strictly by `/api/stripe-webhook`, never by the success URL.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Please sign in to Cloud Save before purchasing a pack.' });
    }

    const body = typeof req.body === 'string' ? (JSON.parse(req.body) as { packId?: string }) : (req.body as { packId?: string } | undefined);
    const packId = typeof body?.packId === 'string' ? body.packId : '';
    const pack = SERVER_STORE_PACKS[packId];
    if (!pack) {
      return res.status(400).json({ error: 'Invalid store pack requested.' });
    }

    const stripe = getStripeClient();
    const baseUrl = getCanonicalSiteUrl(req);

    // Note: Omit `payment_method_types` to enable Stripe Dynamic Payment Methods automatically.
    const sessionParams = {
      mode: 'payment' as const,
      line_items: [
        {
          price_data: {
            currency: pack.currency,
            unit_amount: pack.amountCents,
            product_data: {
              name: `Catch Your Ring! — ${pack.name}`,
              description: pack.description,
            },
          },
          quantity: 1,
        },
      ],
      client_reference_id: user.id,
      ...(user.email ? { customer_email: user.email } : {}),
      metadata: {
        user_id: user.id,
        pack_id: pack.id,
        rings: String(pack.rings),
        gems: String(pack.gems),
      },
      success_url: `${baseUrl}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/?checkout=cancelled`,
      integration_identifier: 'catch_your_ring_shop_k8m2p9vx',
    };

    const session = await stripe.checkout.sessions.create(
      sessionParams as Parameters<typeof stripe.checkout.sessions.create>[0],
    );

    if (!session.url) {
      return res.status(500).json({ error: 'Stripe Checkout Session did not return a redirect URL.' });
    }

    return res.status(200).json({ url: session.url, sessionId: session.id });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to create Checkout Session.';
    return res.status(500).json({ error: message });
  }
}
