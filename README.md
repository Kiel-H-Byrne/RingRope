<p align="center">
  <img src="./public/og-image.png" alt="Catch Your Ring! — Cut the rope. Nail the bullseye." width="760" />
</p>

# Catch Your Ring!

A mobile-first physics puzzle game in TypeScript with zero runtime dependencies — 25 handcrafted levels across 5 tours, 14 upgradeable ring tiers, 7 customizable catchers, and a Rings & Gems progression economy.

## Gameplay
- Swipe across any cuttable strand to sever it under real gravity (9.8 m/s², at 100 px = 1 m).
- Aim your swipe with live cut-intersection crosshairs, steel `X` markers, and multi-cut (`×2`/`×3`) badges.
- Land your ring cleanly onto the target tip (tight, physically honest catch tolerance!) and let it settle for 1 second.
- **Star Rating (1–3 ★)** rewards both **cut efficiency** (multi-cutting ropes to hit minimum par cuts) and **landing precision** (dead-center **Bullseye** = 3 ★; off-center **Clean** = 2 ★; outer **Edge Catch** or extra cuts = 1 ★).
- Earn **Rings (🪙)** on first-time level clears, and earn **Gems (💎)** by mastering levels: **+1 💎** per 3-star level (also earnable on retry if not yet 3-starred) plus **+1 bonus 💎** for perfecting all 5 levels in a tour (**6 💎 per perfected tour**).
- Spend Rings (or exchange Gems / browse the demo store packs) in the **Boutique (`S`)**:
  - **14 Ring Tiers**: Plain Wood → Silicone → Rubber → Copper → Brass → Sterling Silver → 14K Gold → Rose Gold → White Gold → 24K Pure Gold → Platinum → Solitaire Diamond → Emerald Halo → Imperial Crown (Multi-Stone), each boosting your Ring earnings.
  - **7 Catchers**: Classic Cone, Wide Cone (easier), Slim Spire (harder, +40% Rings), Ring Finger *(open isometric hand with skin-tone & custom color picker)*, Brass Hook, Golf Club, and Big Toe *(with skin-tone & custom color picker)*.

## Admin / Dev Mode
- The **"Unlock all"** toggle in the Levels drawer is gated behind `isAdmin` / `isDevMode` ([src/config.ts](src/config.ts)).
- It is enabled automatically during `npm run dev` and disabled in production builds unless `VITE_ADMIN_MODE=true` or `VITE_DEV_MODE=true` is set (see `.env.example`).

## Analytics, Cloud Save & Stripe Checkout Setup
All external services degrade gracefully when unconfigured (local `localStorage` play works out of the box with zero keys):

1. **Google Analytics 4 (GA4) Funnel Tracking** ([src/analytics.ts](src/analytics.ts)):
   - Set `VITE_GA_MEASUREMENT_ID=G-XXXXXXXXXX`.
   - Tracks `level_start`, `level_cut`, `level_win`, `level_miss`, `tip_revealed`, `shop_open`, `item_purchased`, `gems_exchanged`, `checkout_started`, `checkout_completed`, `cloud_sync`, and `session_end` with Consent Mode v2 and in-app opt-out.
2. **Supabase Cloud Save** ([supabase/schema.sql](supabase/schema.sql), [src/cloud.ts](src/cloud.ts)):
   - Run `supabase/schema.sql` in your Supabase SQL Editor (creates `player_saves`, `stripe_orders`, RLS policies, and the private idempotent `fulfill_stripe_order` function).
   - Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (client), plus `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (server-only in Netlify Environment Variables, scoped to Functions).
3. **Stripe Checkout & Webhooks** ([netlify/functions/create-checkout-session.ts](netlify/functions/create-checkout-session.ts), [netlify/functions/stripe-webhook.ts](netlify/functions/stripe-webhook.ts), [netlify/functions/checkout-status.ts](netlify/functions/checkout-status.ts)):
   - Create a Stripe Sandbox (recommended for dev/testing) and generate a **Restricted API Key (`rk_...`)** with Checkout Sessions write permission.
   - Set `STRIPE_API_KEY` and `STRIPE_WEBHOOK_SECRET` as Netlify Secret Environment Variables (scoped to Functions), and set `VITE_STRIPE_CHECKOUT_ENABLED=true`.
   - Register the webhook endpoint `https://ringrope.kielbyrne.com/api/stripe-webhook` in Stripe for events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, and `checkout.session.async_payment_failed`.
4. **Legal Pages**:
   - [Privacy Policy](public/privacy.html) (`/privacy.html`) and [Terms of Service](public/terms.html) (`/terms.html`) are linked from the game footer, Boutique store tab, and Cloud Save & Privacy modal.

## The 5 Tours (25 Levels)
1. **Tour 1 · Gravity Basics (`1-1`–`1-5`)**: Standard ropes, sag, sliding equilibrium, and minimal cuts.
2. **Tour 2 · Obstacles (`2-1`–`2-5`)**: Wooden ramps, bouncy amber bumpers, metal barriers, and uncuttable steel cables.
3. **Tour 3 · Elasticity (`3-1`–`3-5`)**: Pre-tensioned violet elastic cords storing spring energy for slingshots and vaults.
4. **Tour 4 · Living Systems (`4-1`–`4-5`)**: Leafy vines whose anchored spans freeze into solid organic bridges/chutes when cut.
5. **Tour 5 · Machines (`5-1`–`5-5`)**: Motorized crane pegs, sliding mechanical shutters, gliding targets, and clockwork contraptions.

## Controls & Shortcuts
- **Swipe / Drag**: Aim blade and cut on release.
- **`R`**: Instant retry.
- **`S`**: Open/close Boutique (Rings, Catchers, Gem Exchange & Store).
- **`L`**: Open/close Tours & Levels drawer.
- **`M`**: Mute/unmute procedural Web Audio foley.
- **`Enter` / `Space`**: Advance or retry on completion/miss overlay.
- **URL Hash**: `#1`..`#25` or `#3-2` opens that level directly.

## Run

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```
