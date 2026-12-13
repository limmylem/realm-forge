/** The four Phase 1 resources. Phase 2 adds production chains with 25+ goods. */

export const RESOURCE_KEYS = ['gold', 'food', 'wood', 'stone'] as const;
export type ResourceKey = (typeof RESOURCE_KEYS)[number];
export type Resources = Record<ResourceKey, number>;
export type Cost = Partial<Resources>;

export const RESOURCE_INFO: Record<ResourceKey, { name: string; color: number; hint: string }> = {
  gold: { name: 'Gold', color: 0xd4a72c, hint: 'Taxes, markets and mines. Pays for buildings, troops and staff wages.' },
  food: { name: 'Food', color: 0x7fae4a, hint: 'Farms. Feeds your people and soldiers; without it people starve and troops desert.' },
  wood: { name: 'Wood', color: 0x8a5a32, hint: 'Lumber camps on forest land. Used for most buildings and bows.' },
  stone: { name: 'Stone', color: 0x9a968c, hint: 'Quarries on hills, mountains and mineral deposits. Used for stronger buildings.' },
};

export function emptyResources(): Resources {
  return { gold: 0, food: 0, wood: 0, stone: 0 };
}

export function canAfford(have: Resources, cost: Cost): boolean {
  return RESOURCE_KEYS.every((k) => (cost[k] ?? 0) <= have[k] + 1e-9);
}

export function pay(have: Resources, cost: Cost): void {
  for (const k of RESOURCE_KEYS) have[k] -= cost[k] ?? 0;
}

export function scaleCost(cost: Cost, factor: number): Cost {
  const out: Cost = {};
  for (const k of RESOURCE_KEYS) if (cost[k]) out[k] = Math.round((cost[k] ?? 0) * factor);
  return out;
}

/** "40 gold, 20 wood". */
export function formatCost(cost: Cost): string {
  const parts = RESOURCE_KEYS.filter((k) => cost[k]).map((k) => `${cost[k]} ${RESOURCE_INFO[k].name.toLowerCase()}`);
  return parts.length ? parts.join(', ') : 'free';
}

/** The resources still missing to pay a cost, e.g. "12 more wood". */
export function missingFor(have: Resources, cost: Cost): string {
  const parts = RESOURCE_KEYS.filter((k) => (cost[k] ?? 0) > have[k] + 1e-9).map(
    (k) => `${Math.ceil((cost[k] ?? 0) - have[k])} more ${RESOURCE_INFO[k].name.toLowerCase()}`,
  );
  return parts.join(', ');
}
