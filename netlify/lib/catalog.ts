/**
 * Server-authoritative store pack catalog.
 * Clients only send `packId` — prices and currency rewards are strictly resolved server-side.
 */
export interface ServerStorePack {
  id: string;
  name: string;
  description: string;
  rings: number;
  gems: number;
  amountCents: number;
  currency: 'usd';
}

export const SERVER_STORE_PACKS: Record<string, ServerStorePack> = {
  'pack-starter': {
    id: 'pack-starter',
    name: 'Starter Pouch',
    description: '500 Rings for Catch Your Ring!',
    rings: 500,
    gems: 0,
    amountCents: 99,
    currency: 'usd',
  },
  'pack-jeweler': {
    id: 'pack-jeweler',
    name: "Jeweler's Box",
    description: '1,800 Rings + 3 Bonus Gems for Catch Your Ring!',
    rings: 1800,
    gems: 3,
    amountCents: 299,
    currency: 'usd',
  },
  'pack-vault': {
    id: 'pack-vault',
    name: 'Vault Bundle',
    description: '5,000 Rings + 10 Bonus Gems for Catch Your Ring!',
    rings: 5000,
    gems: 10,
    amountCents: 699,
    currency: 'usd',
  },
  'pack-royal': {
    id: 'pack-royal',
    name: 'Royal Crown Pack',
    description: '15,000 Rings + 30 Bonus Gems for Catch Your Ring!',
    rings: 15000,
    gems: 30,
    amountCents: 1499,
    currency: 'usd',
  },
};
