import { Biome } from './biomes';
import { Deposit } from './deposits';
import { scaleCost, type Cost } from './resources';

/**
 * The ten Phase 1 buildings. Land buildings stand on a tile of a settlement's
 * territory, one per tile. Town buildings use the settlement's town slots.
 */
export const BUILDING_KEYS = ['farm', 'lumber', 'quarry', 'houses', 'market', 'tavern', 'barracks', 'range', 'stables', 'palisade'] as const;
export type BuildingKey = (typeof BUILDING_KEYS)[number];

export const MAX_BUILDING_LEVEL = 3;
const COST_BY_LEVEL = [1, 2.2, 4];
const HOURS_BY_LEVEL = [1, 1.5, 2];

export interface BuildingInfo {
  key: BuildingKey;
  name: string;
  site: 'land' | 'town';
  /** Cost of level 1; higher levels cost more. */
  cost: Cost;
  /** Hours to build level 1. */
  hours: number;
  /** Workers needed per level. */
  workers: number;
  /** Gold upkeep per level per day. */
  upkeep: number;
  /** Lowest settlement size (0 hamlet, 1 village, 2 town, 3 city). */
  minSize: number;
  /** One-line summary of what it does. */
  summary: string;
  /** What one level adds, for the interface. */
  perLevel: string;
}

export const BUILDINGS: readonly BuildingInfo[] = [
  { key: 'farm', name: 'Farm', site: 'land', cost: { gold: 30, wood: 25 }, hours: 36, workers: 5, upkeep: 0.2, minSize: 0, summary: 'Grows food. Fertile land grows much more.', perLevel: 'about 6 food a day on fertile land' },
  { key: 'lumber', name: 'Lumber camp', site: 'land', cost: { gold: 25, wood: 10 }, hours: 30, workers: 4, upkeep: 0.2, minSize: 0, summary: 'Cuts wood. Needs forest, taiga, marsh or wooded hills.', perLevel: 'about 5 wood a day in forest' },
  { key: 'quarry', name: 'Quarry', site: 'land', cost: { gold: 40, wood: 30 }, hours: 48, workers: 5, upkeep: 0.3, minSize: 0, summary: 'Cuts stone on hills and mountains. On a mineral deposit it also earns gold.', perLevel: 'about 4 stone a day, plus gold from ore' },
  { key: 'houses', name: 'Houses', site: 'land', cost: { gold: 25, wood: 35, stone: 5 }, hours: 30, workers: 0, upkeep: 0.1, minSize: 0, summary: 'Homes for more people, so the settlement can grow.', perLevel: 'room for 30 more people' },
  { key: 'market', name: 'Market', site: 'town', cost: { gold: 70, wood: 40, stone: 20 }, hours: 60, workers: 4, upkeep: 0.3, minSize: 0, summary: 'Trade brings gold and raises the taxes the settlement pays.', perLevel: '5 gold a day and 10% more tax' },
  { key: 'tavern', name: 'Tavern', site: 'town', cost: { gold: 50, wood: 40 }, hours: 40, workers: 2, upkeep: 0.3, minSize: 0, summary: 'Travellers looking for work: lets you hire staff at court.', perLevel: '2 more people to hire each week, and better ones' },
  { key: 'barracks', name: 'Barracks', site: 'town', cost: { gold: 60, wood: 50, stone: 20 }, hours: 48, workers: 3, upkeep: 0.3, minSize: 0, summary: 'Trains spearmen.', perLevel: 'trains 25% faster' },
  { key: 'range', name: 'Archery range', site: 'town', cost: { gold: 60, wood: 70, stone: 10 }, hours: 48, workers: 3, upkeep: 0.3, minSize: 0, summary: 'Trains archers.', perLevel: 'trains 25% faster' },
  { key: 'stables', name: 'Stables', site: 'town', cost: { gold: 90, wood: 50, stone: 30 }, hours: 60, workers: 4, upkeep: 0.4, minSize: 1, summary: 'Trains horsemen. Needs a village or larger.', perLevel: 'trains 25% faster' },
  { key: 'palisade', name: 'Palisade', site: 'town', cost: { gold: 30, wood: 70, stone: 20 }, hours: 48, workers: 0, upkeep: 0.2, minSize: 0, summary: 'Wooden walls. Defenders fight much harder behind them.', perLevel: '+30% defense for the garrison' },
];

export function buildingInfo(key: BuildingKey): BuildingInfo {
  return BUILDINGS[BUILDING_KEYS.indexOf(key)];
}

/** Cost to build up to `level` (1 for a new building). */
export function buildingCost(key: BuildingKey, level: number): Cost {
  return scaleCost(buildingInfo(key).cost, COST_BY_LEVEL[level - 1] ?? 4);
}

/** Hours of work to reach `level`. */
export function buildingHours(key: BuildingKey, level: number): number {
  return Math.round(buildingInfo(key).hours * (HOURS_BY_LEVEL[level - 1] ?? 2));
}

/** Production per level, before staffing and fertility. */
export const FARM_FOOD = 6;
export const LUMBER_WOOD = 5;
export const QUARRY_STONE = 4;
export const HOUSES_ROOM = 30;
export const MARKET_GOLD = 5;
export const MARKET_TAX = 0.1;
export const PALISADE_DEFENSE = 0.3;

const MINERALS: readonly number[] = [Deposit.Stone, Deposit.Iron, Deposit.Copper, Deposit.Coal, Deposit.Gold, Deposit.Gems, Deposit.Clay, Deposit.Salt];
const FOOD_DEPOSITS: readonly number[] = [Deposit.Game, Deposit.Herbs, Deposit.Furs, Deposit.Horses];

/**
 * How well a land building suits a tile: 0 means it cannot be built there,
 * 1 is normal. Farms use fertility instead, so any farmable tile returns 1.
 */
export function landSuitability(key: BuildingKey, biome: number, deposit: number): number {
  switch (key) {
    case 'farm':
      return biome === Biome.Mountains ? 0 : 1;
    case 'lumber':
      if (biome === Biome.Forest) return 1;
      if (biome === Biome.Tundra || biome === Biome.Marsh) return 0.6;
      if (biome === Biome.Hills) return 0.4;
      return 0;
    case 'quarry':
      if (biome === Biome.Mountains) return 1.2;
      if (biome === Biome.Hills) return 1;
      return MINERALS.includes(deposit) ? 0.8 : 0;
    case 'houses':
      return biome === Biome.Mountains ? 0 : 1;
    default:
      return 0;
  }
}

/** Why a land building cannot go on a tile, for the interface. */
export function landRequirement(key: BuildingKey): string {
  switch (key) {
    case 'farm':
      return 'Any land except mountains.';
    case 'lumber':
      return 'Forest, taiga (tundra), marsh or hills.';
    case 'quarry':
      return 'Hills, mountains or a mineral deposit.';
    case 'houses':
      return 'Any land except mountains.';
    default:
      return 'In the settlement.';
  }
}

/** Food a level-1 farm grows on a tile, at full staffing. */
export function farmYield(fertility: number, deposit: number): number {
  const bonus = FOOD_DEPOSITS.includes(deposit) ? 1.25 : 1;
  return FARM_FOOD * (0.3 + fertility / 100) * bonus;
}

/** Extra stone multiplier and gold per level from the deposit a quarry works. */
export function quarryDeposit(deposit: number, richness: number): { stone: number; gold: number } {
  switch (deposit) {
    case Deposit.Stone:
      return { stone: 1 + 0.3 * richness, gold: 0 };
    case Deposit.Clay:
      return { stone: 1.2, gold: 0 };
    case Deposit.Gold:
      return { stone: 1, gold: 3 * richness };
    case Deposit.Gems:
      return { stone: 1, gold: 2.5 * richness };
    case Deposit.Iron:
    case Deposit.Copper:
    case Deposit.Coal:
    case Deposit.Salt:
      return { stone: 1, gold: 1 * richness };
    default:
      return { stone: 1, gold: 0 };
  }
}
