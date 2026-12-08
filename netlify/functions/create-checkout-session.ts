import type { Config, Context } from '@netlify/functions';
import { SERVER_STORE_PACKS } from '../lib/catalog';
import {
  getAuthenticatedUser,
  getCanonicalSiteUrl,
  getStripeClient,
  jsonResponse,
} from '../lib/clients';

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
export default async function handler(req: Request, _context: Context): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, { Allow: 'POST' });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return jsonResponse(
        { error: 'Please sign in to Cloud Save before purchasing a pack.' },
        401,
      );
    }

    let body: { packId?: string } | undefined;
    try {
      body = (await req.json()) as { packId?: string };
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    }

    const packId = typeof body?.packId === 'string' ? body.packId : '';
    const pack = SERVER_STORE_PACKS[packId];
    if (!pack) {
      return jsonResponse({ error: 'Invalid store pack requested.' }, 400);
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
      return jsonResponse(
        { error: 'Stripe Checkout Session did not return a redirect URL.' },
        500,
      );
    }

    return jsonResponse({ url: session.url, sessionId: session.id }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to create Checkout Session.';
    return jsonResponse({ error: message }, 500);
  }
}

export const config: Config = {
  path: '/api/create-checkout-session',
};
