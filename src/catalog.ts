export type RingCategory = 'Everyday' | 'Base Metal' | 'Precious Metal' | 'Fine Jewelry';

export interface RingGemSpec {
  offsetX: number;
  offsetY: number;
  size: number;
  color: string;
  hiColor: string;
  shape: 'diamond' | 'emerald' | 'round';
}

export interface RingItem {
  id: string;
  name: string;
  category: RingCategory;
  price: number;
  /** Fractional bonus to Rings earned per clear (e.g. 0.25 = +25%). */
  ringBonus: number;
  description: string;
  outer: string;
  mid: string;
  far: string;
  highlight: string;
  matte?: boolean;
  grain?: string;
  glow?: string;
  sparkle?: boolean;
  gems?: RingGemSpec[];
}

export type CatcherId = 'cone' | 'wide_cone' | 'slim_cone' | 'finger' | 'hook' | 'golf_club' | 'big_toe';

export interface CatcherItem {
  id: CatcherId;
  name: string;
  tag: string;
  price: number;
  /** Horizontal catch tolerance multiplier (1.0 = classic cone). */
  catchScale: number;
  /** Payout multiplier on Rings earned per clear. */
  payoutMult: number;
  /** Vertical resting adjustment in world px so the ring seats naturally. */
  restOffsetY: number;
  supportsColorPicker?: boolean;
  description: string;
  accent: string;
}

export interface GemExchangePack {
  id: string;
  gemsCost: number;
  ringsGain: number;
  bonusLabel?: string;
}

export interface StorePack {
  id: string;
  name: string;
  rings: number;
  gems: number;
  priceUsd: string;
  badge?: string;
}

export const SKIN_TONES = [
  { name: 'Porcelain', hex: '#fde0c8' },
  { name: 'Warm Peach', hex: '#f3c4a0' },
  { name: 'Honey', hex: '#dca377' },
  { name: 'Caramel', hex: '#b87b52' },
  { name: 'Chestnut', hex: '#8d5534' },
  { name: 'Espresso', hex: '#5c3721' },
];

export const RING_CATALOG: RingItem[] = [
  {
    id: 'wood',
    name: 'Plain Wood',
    category: 'Everyday',
    price: 0,
    ringBonus: 0,
    description: 'Hand-turned walnut band. Humble beginnings.',
    outer: '#4a2e19',
    mid: '#8f5d38',
    far: '#6b4225',
    highlight: '#bd8a5e',
    matte: true,
    grain: '#3c2311',
  },
  {
    id: 'silicone',
    name: 'Silicone',
    category: 'Everyday',
    price: 60,
    ringBonus: 0.05,
    description: 'Matte ocean-teal flex ring built for everyday grip.',
    outer: '#115e59',
    mid: '#2dd4bf',
    far: '#14b8a6',
    highlight: '#99f6e4',
    matte: true,
  },
  {
    id: 'rubber',
    name: 'Vulcanized Rubber',
    category: 'Everyday',
    price: 120,
    ringBonus: 0.1,
    description: 'Stealth matte-obsidian band with molded rim.',
    outer: '#18181b',
    mid: '#3f3f46',
    far: '#27272a',
    highlight: '#71717a',
    matte: true,
  },
  {
    id: 'copper',
    name: 'Burnished Copper',
    category: 'Base Metal',
    price: 220,
    ringBonus: 0.15,
    description: 'Warm hand-hammered copper with rosy metallic glint.',
    outer: '#6e301b',
    mid: '#d97757',
    far: '#a85134',
    highlight: '#fdbba0',
  },
  {
    id: 'brass',
    name: 'Brushed Brass',
    category: 'Base Metal',
    price: 360,
    ringBonus: 0.22,
    description: 'Classic workshop brass with crisp golden polish.',
    outer: '#705021',
    mid: '#c59a42',
    far: '#9a7835',
    highlight: '#f0c85f',
  },
  {
    id: 'silver',
    name: 'Sterling Silver',
    category: 'Precious Metal',
    price: 550,
    ringBonus: 0.3,
    description: 'Gleaming 925 sterling silver with crisp cool reflections.',
    outer: '#525b6b',
    mid: '#cbd5e1',
    far: '#94a3b8',
    highlight: '#ffffff',
  },
  {
    id: 'gold14k',
    name: '14K Gold',
    category: 'Precious Metal',
    price: 850,
    ringBonus: 0.4,
    description: 'Timeless yellow gold forged for clean catches.',
    outer: '#7d5710',
    mid: '#e5b53a',
    far: '#b88c22',
    highlight: '#fde68a',
  },
  {
    id: 'rosegold',
    name: 'Rose Gold',
    category: 'Precious Metal',
    price: 1150,
    ringBonus: 0.5,
    description: 'Luminous copper-blushed gold with warm champagne sheen.',
    outer: '#7a4042',
    mid: '#e7a19a',
    far: '#bd7672',
    highlight: '#ffe4e6',
    glow: 'rgba(244, 169, 162, 0.28)',
  },
  {
    id: 'whitegold',
    name: 'White Gold',
    category: 'Precious Metal',
    price: 1500,
    ringBonus: 0.62,
    description: 'Rhodium-plated white gold with icy mirror brightness.',
    outer: '#5b677d',
    mid: '#e2e8f0',
    far: '#b6c2d2',
    highlight: '#ffffff',
    glow: 'rgba(226, 232, 240, 0.3)',
  },
  {
    id: 'gold24k',
    name: '24K Pure Gold',
    category: 'Precious Metal',
    price: 2100,
    ringBonus: 0.75,
    description: 'Deep, saturated bullion gold with unmistakable radiance.',
    outer: '#854d0e',
    mid: '#facc15',
    far: '#ca8a04',
    highlight: '#fef9c3',
    glow: 'rgba(250, 204, 21, 0.35)',
    sparkle: true,
  },
  {
    id: 'platinum',
    name: 'Platinum',
    category: 'Precious Metal',
    price: 2900,
    ringBonus: 0.9,
    description: 'Dense liquid-mercury platinum with starlight luster.',
    outer: '#475569',
    mid: '#f1f5f9',
    far: '#cbd5e1',
    highlight: '#ffffff',
    glow: 'rgba(186, 230, 253, 0.42)',
    sparkle: true,
  },
  {
    id: 'diamond',
    name: 'Solitaire Diamond',
    category: 'Fine Jewelry',
    price: 4200,
    ringBonus: 1.05,
    description: 'Platinum band crowned with a brilliant-cut solitaire diamond.',
    outer: '#475569',
    mid: '#e2e8f0',
    far: '#94a3b8',
    highlight: '#ffffff',
    glow: 'rgba(224, 242, 254, 0.48)',
    sparkle: true,
    gems: [{ offsetX: 0, offsetY: -22, size: 8.5, color: '#e0f2fe', hiColor: '#ffffff', shape: 'diamond' }],
  },
  {
    id: 'emerald',
    name: 'Emerald Halo',
    category: 'Fine Jewelry',
    price: 5800,
    ringBonus: 1.2,
    description: 'White gold crowned with a vivid emerald flanked by diamonds.',
    outer: '#475569',
    mid: '#e2e8f0',
    far: '#94a3b8',
    highlight: '#ffffff',
    glow: 'rgba(52, 211, 153, 0.45)',
    sparkle: true,
    gems: [
      { offsetX: -9, offsetY: -18, size: 4.2, color: '#e0f2fe', hiColor: '#ffffff', shape: 'round' },
      { offsetX: 9, offsetY: -18, size: 4.2, color: '#e0f2fe', hiColor: '#ffffff', shape: 'round' },
      { offsetX: 0, offsetY: -22, size: 8, color: '#10b981', hiColor: '#a7f3d0', shape: 'emerald' },
    ],
  },
  {
    id: 'imperial',
    name: 'Imperial Crown',
    category: 'Fine Jewelry',
    price: 8500,
    ringBonus: 1.4,
    description: '24K gold set with a royal diamond, ruby, and sapphire cluster.',
    outer: '#854d0e',
    mid: '#facc15',
    far: '#ca8a04',
    highlight: '#fef9c3',
    glow: 'rgba(250, 204, 21, 0.5)',
    sparkle: true,
    gems: [
      { offsetX: -12, offsetY: -15, size: 4.5, color: '#3b82f6', hiColor: '#bfdbfe', shape: 'round' },
      { offsetX: 12, offsetY: -15, size: 4.5, color: '#f43f5e', hiColor: '#fecdd3', shape: 'round' },
      { offsetX: -6, offsetY: -21, size: 4.5, color: '#f43f5e', hiColor: '#fecdd3', shape: 'round' },
      { offsetX: 6, offsetY: -21, size: 4.5, color: '#3b82f6', hiColor: '#bfdbfe', shape: 'round' },
      { offsetX: 0, offsetY: -24, size: 9, color: '#f0f9ff', hiColor: '#ffffff', shape: 'diamond' },
    ],
  },
];

export const CATCHER_CATALOG: CatcherItem[] = [
  {
    id: 'cone',
    name: 'Classic Cone',
    tag: 'STANDARD',
    price: 0,
    catchScale: 1.0,
    payoutMult: 1.0,
    restOffsetY: 0,
    description: 'Balanced emerald cone with honest precision.',
    accent: '#65d6ae',
  },
  {
    id: 'wide_cone',
    name: 'Wide Cone',
    tag: 'EASIER · -15% 🪙',
    price: 180,
    catchScale: 1.28,
    payoutMult: 0.85,
    restOffsetY: -6,
    description: 'Broader target catch zone for trickier levels.',
    accent: '#38bdf8',
  },
  {
    id: 'finger',
    name: 'Ring Finger',
    tag: '+15% 🪙 · COLOR',
    price: 320,
    catchScale: 0.94,
    payoutMult: 1.15,
    restOffsetY: 10,
    supportsColorPicker: true,
    description: 'Catch your ring right onto an outstretched finger!',
    accent: '#f3c4a0',
  },
  {
    id: 'hook',
    name: 'Brass Hook',
    tag: '+20% 🪙',
    price: 480,
    catchScale: 0.95,
    payoutMult: 1.2,
    restOffsetY: 4,
    description: 'Curved vintage J-hook that snags the falling ring.',
    accent: '#f0c85f',
  },
  {
    id: 'slim_cone',
    name: 'Slim Spire',
    tag: 'HARDER · +40% 🪙',
    price: 650,
    catchScale: 0.76,
    payoutMult: 1.4,
    restOffsetY: 12,
    description: 'Razor-slim precision tip for massive Ring payouts.',
    accent: '#fb7185',
  },
  {
    id: 'golf_club',
    name: 'Golf Club',
    tag: 'PRO · +30% 🪙',
    price: 900,
    catchScale: 0.86,
    payoutMult: 1.3,
    restOffsetY: 8,
    description: 'Land the ring cleanly down the upright iron shaft.',
    accent: '#cbd5e1',
  },
  {
    id: 'big_toe',
    name: 'Big Toe',
    tag: '+25% 🪙 · COLOR',
    price: 1250,
    catchScale: 0.96,
    payoutMult: 1.25,
    restOffsetY: 16,
    supportsColorPicker: true,
    description: 'A playful foot with the big toe sticking straight up!',
    accent: '#dca377',
  },
];

export const GEM_EXCHANGES: GemExchangePack[] = [
  { id: 'gem-1', gemsCost: 1, ringsGain: 250 },
  { id: 'gem-3', gemsCost: 3, ringsGain: 850, bonusLabel: '+13% BONUS' },
  { id: 'gem-6', gemsCost: 6, ringsGain: 1900, bonusLabel: '+27% · 1 TOUR' },
];

export const STORE_PACKS: StorePack[] = [
  { id: 'pack-starter', name: 'Starter Pouch', rings: 500, gems: 0, priceUsd: '$0.99' },
  { id: 'pack-jeweler', name: "Jeweler's Box", rings: 1800, gems: 3, priceUsd: '$2.99', badge: 'POPULAR' },
  { id: 'pack-vault', name: 'Vault Bundle', rings: 5000, gems: 10, priceUsd: '$6.99', badge: 'BEST VALUE' },
  { id: 'pack-royal', name: 'Royal Crown Pack', rings: 15000, gems: 30, priceUsd: '$14.99', badge: 'ULTIMATE' },
];

export function getRingItem(id: string): RingItem {
  return RING_CATALOG.find((r) => r.id === id) ?? RING_CATALOG[0];
}

export function getCatcherItem(id: string): CatcherItem {
  return CATCHER_CATALOG.find((c) => c.id === id) ?? CATCHER_CATALOG[0];
}
