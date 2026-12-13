import { Biome, type BiomeId } from './biomes';

/** Special resource deposits found on tiles. 0 means none. */
export const Deposit = {
  None: 0,
  Iron: 1,
  Copper: 2,
  Coal: 3,
  Gold: 4,
  Gems: 5,
  Stone: 6,
  Clay: 7,
  Salt: 8,
  Horses: 9,
  Game: 10,
  Herbs: 11,
  Furs: 12,
  Fish: 13,
} as const;

export type DepositId = (typeof Deposit)[keyof typeof Deposit];

export interface DepositInfo {
  id: DepositId;
  name: string;
  /** One or two letters drawn on the map. */
  glyph: string;
  color: number;
}

export const DEPOSITS: readonly DepositInfo[] = [
  { id: Deposit.None, name: 'None', glyph: '', color: 0x000000 },
  { id: Deposit.Iron, name: 'Iron ore', glyph: 'Fe', color: 0x8c5a46 },
  { id: Deposit.Copper, name: 'Copper ore', glyph: 'Cu', color: 0xc77a3c },
  { id: Deposit.Coal, name: 'Coal', glyph: 'C', color: 0x2e2e2e },
  { id: Deposit.Gold, name: 'Gold ore', glyph: 'Au', color: 0xe0b52c },
  { id: Deposit.Gems, name: 'Gems', glyph: 'G', color: 0x9b4fc9 },
  { id: Deposit.Stone, name: 'Fine stone', glyph: 'St', color: 0xd8d4cc },
  { id: Deposit.Clay, name: 'Clay', glyph: 'Cl', color: 0xb5643c },
  { id: Deposit.Salt, name: 'Salt', glyph: 'Sa', color: 0xf4f4f4 },
  { id: Deposit.Horses, name: 'Wild horses', glyph: 'H', color: 0x7b4a2a },
  { id: Deposit.Game, name: 'Game', glyph: 'Gm', color: 0x6b8e23 },
  { id: Deposit.Herbs, name: 'Herbs', glyph: 'Hb', color: 0x3cb371 },
  { id: Deposit.Furs, name: 'Furs', glyph: 'Fu', color: 0xa0826d },
  { id: Deposit.Fish, name: 'Fish', glyph: 'Fi', color: 0x9fd3f0 },
];

/** How often a tile of each biome has a deposit, and which deposits (with weights). */
export const DEPOSIT_TABLE: Partial<Record<BiomeId, { chance: number; options: readonly [DepositId, number][] }>> = {
  [Biome.Hills]: { chance: 0.12, options: [[Deposit.Iron, 4], [Deposit.Copper, 3], [Deposit.Stone, 4], [Deposit.Coal, 3], [Deposit.Gold, 1]] },
  [Biome.Mountains]: { chance: 0.16, options: [[Deposit.Gold, 2], [Deposit.Gems, 2], [Deposit.Coal, 3], [Deposit.Iron, 3], [Deposit.Stone, 2]] },
  [Biome.Forest]: { chance: 0.06, options: [[Deposit.Game, 5], [Deposit.Herbs, 3], [Deposit.Coal, 1]] },
  [Biome.Grassland]: { chance: 0.04, options: [[Deposit.Horses, 5], [Deposit.Clay, 1], [Deposit.Herbs, 1]] },
  [Biome.RiverValley]: { chance: 0.04, options: [[Deposit.Clay, 4], [Deposit.Gold, 1], [Deposit.Horses, 2]] },
  [Biome.Marsh]: { chance: 0.07, options: [[Deposit.Clay, 4], [Deposit.Herbs, 3], [Deposit.Salt, 1]] },
  [Biome.Desert]: { chance: 0.05, options: [[Deposit.Salt, 5], [Deposit.Gold, 1], [Deposit.Gems, 1]] },
  [Biome.Tundra]: { chance: 0.06, options: [[Deposit.Furs, 5], [Deposit.Game, 2], [Deposit.Iron, 1]] },
  [Biome.Coast]: { chance: 0.05, options: [[Deposit.Salt, 3], [Deposit.Clay, 2]] },
  [Biome.Sea]: { chance: 0.05, options: [[Deposit.Fish, 1]] },
  [Biome.Lake]: { chance: 0.08, options: [[Deposit.Fish, 1]] },
};
