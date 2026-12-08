-- =============================================================================
-- Catch Your Ring! — Supabase Cloud Save & Stripe Order Fulfillment Schema
-- =============================================================================
-- Run in the Supabase SQL Editor or via `supabase db query` / migrations.
-- Security highlights:
-- - RLS enabled on all exposed tables in `public`.
-- - `stripe_orders` is read-only for the owning user; only the server-side
--   webhook (using the secret/service key) can fulfill orders.
-- - `SECURITY DEFINER` fulfillment function lives in an unexposed `private`
--   schema (never exposed via the PostgREST Data API).

create schema if not exists private;

-- 1. Cloud save table (one row per authenticated player)
create table if not exists public.player_saves (
  user_id uuid primary key references auth.users(id) on delete cascade,
  save_data jsonb not null default '{}'::jsonb,
  rings integer not null default 0 check (rings >= 0),
  gems integer not null default 0 check (gems >= 0),
  updated_at timestamptz not null default now()
);

alter table public.player_saves enable row level security;

drop policy if exists "Players can read own save" on public.player_saves;
create policy "Players can read own save"
  on public.player_saves
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Players can insert own save" on public.player_saves;
create policy "Players can insert own save"
  on public.player_saves
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Players can update own save" on public.player_saves;
create policy "Players can update own save"
  on public.player_saves
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 2. Idempotent Stripe order ledger (prevents duplicate webhook credits)
create table if not exists public.stripe_orders (
  session_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  pack_id text not null,
  rings_granted integer not null check (rings_granted >= 0),
  gems_granted integer not null check (gems_granted >= 0),
  amount_total integer,
  currency text,
  payment_status text not null,
  fulfilled_at timestamptz not null default now()
);

create index if not exists stripe_orders_user_id_idx on public.stripe_orders (user_id);

alter table public.stripe_orders enable row level security;

drop policy if exists "Players can read own orders" on public.stripe_orders;
create policy "Players can read own orders"
  on public.stripe_orders
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Explicit grants for Data API access (RLS still enforces row ownership)
grant select, insert, update on public.player_saves to authenticated;
grant select on public.stripe_orders to authenticated;

-- 3. Atomic, idempotent order fulfillment function in unexposed `private` schema.
-- Called ONLY by the server-side Stripe webhook handler with the service key.
create or replace function private.fulfill_stripe_order(
  p_session_id text,
  p_user_id uuid,
  p_pack_id text,
  p_rings integer,
  p_gems integer,
  p_amount_total integer,
  p_currency text,
  p_payment_status text
)
returns boolean
language plpgsql
security definer
set search_path = public, private
as $$
declare
  inserted_count integer;
begin
  insert into public.stripe_orders (
    session_id,
    user_id,
    pack_id,
    rings_granted,
    gems_granted,
    amount_total,
    currency,
    payment_status
  )
  values (
    p_session_id,
    p_user_id,
    p_pack_id,
    p_rings,
    p_gems,
    p_amount_total,
    p_currency,
    p_payment_status
  )
  on conflict (session_id) do nothing;

  get diagnostics inserted_count = row_count;
  if inserted_count = 0 then
    -- Already fulfilled by an earlier webhook delivery; idempotent no-op.
    return false;
  end if;

  insert into public.player_saves (user_id, save_data, rings, gems, updated_at)
  values (
    p_user_id,
    jsonb_build_object('rings', p_rings, 'gems', p_gems),
    p_rings,
    p_gems,
    now()
  )
  on conflict (user_id) do update
  set
    rings = public.player_saves.rings + p_rings,
    gems = public.player_saves.gems + p_gems,
    save_data = jsonb_set(
      jsonb_set(
        coalesce(public.player_saves.save_data, '{}'::jsonb),
        '{rings}',
        to_jsonb(public.player_saves.rings + p_rings),
        true
      ),
      '{gems}',
      to_jsonb(public.player_saves.gems + p_gems),
      true
    ),
    updated_at = now();

  return true;
end;
$$;

revoke all on function private.fulfill_stripe_order(text, uuid, text, integer, integer, integer, text, text) from public, anon, authenticated;
grant execute on function private.fulfill_stripe_order(text, uuid, text, integer, integer, integer, text, text) to service_role;
