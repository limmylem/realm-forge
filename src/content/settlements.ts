/** Settlement sizes. A settlement grows by population, and each size controls more land. */
export interface SettlementSize {
  name: string;
  /** Population needed to reach this size. */
  minPop: number;
  /** Radius, in tiles, of the land it controls. */
  radius: number;
  /** Slots for town buildings. */
  townSlots: number;
  /** Buildings it can work on at the same time. */
  crews: number;
  /** Most houses it can have. Upgrading houses adds room too. */
  houses: number;
}

export const SETTLEMENT_SIZES: readonly SettlementSize[] = [
  { name: 'Hamlet', minPop: 0, radius: 2, townSlots: 2, crews: 1, houses: 2 },
  { name: 'Village', minPop: 60, radius: 3, townSlots: 3, crews: 2, houses: 4 },
  { name: 'Town', minPop: 150, radius: 4, townSlots: 5, crews: 2, houses: 6 },
  { name: 'City', minPop: 350, radius: 5, townSlots: 6, crews: 3, houses: 8 },
];

/** People the settlement center houses before any houses are built. */
export const CENTER_HOUSING = 50;
/** Share of the population that works. */
export const WORKFORCE_SHARE = 0.5;
/** Food each person eats per day. */
export const PERSON_FOOD = 0.1;
/** Gold each person pays in tax per day. */
export const TAX_PER_PERSON = 0.08;
/** What the people of any settlement gather by themselves each day, before buildings. */
export const CENTER_YIELD = { food: 2, wood: 2.5, stone: 0.6 } as const;

/** Most food, wood and stone a lord can store: the rest spoils or is wasted. */
export function storageCap(settlements: number): number {
  return 400 + 250 * settlements;
}

/** Market trade: gold per unit when buying or selling food, wood or stone in lots of 10. */
export const MARKET_BUY_PRICE = 1.5;
export const MARKET_SELL_PRICE = 0.6;
export const TRADE_LOT = 10;

export function sizeIndexForPop(pop: number): number {
  let idx = 0;
  for (let k = 0; k < SETTLEMENT_SIZES.length; k++) if (pop >= SETTLEMENT_SIZES[k].minPop) idx = k;
  return idx;
}

/** Founding a new settlement. */
export const FOUND_COST = { gold: 120, food: 60, wood: 60 } as const;
export const SETTLERS = 15;
/** People the home settlement needs before it can send settlers. */
export const FOUND_MIN_POP = 35;
/** A new settlement must be at least this far from any other. */
export const FOUND_MIN_DISTANCE = 4;
/** And no farther than this from the settlement that sends the settlers. */
export const FOUND_MAX_DISTANCE = 14;
export const SETTLER_SPEED = 0.45;
