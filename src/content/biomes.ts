/** Biomes from the roadmap ("Open world and map", Biomes table). */

export const Biome = {
  DeepOcean: 0,
  Sea: 1,
  Lake: 2,
  Grassland: 3,
  RiverValley: 4,
  Forest: 5,
  Hills: 6,
  Mountains: 7,
  Marsh: 8,
  Desert: 9,
  Tundra: 10,
  Coast: 11,
} as const;

export type BiomeId = (typeof Biome)[keyof typeof Biome];

export interface BiomeInfo {
  id: BiomeId;
  name: string;
  water: boolean;
  /** Base map color (0xRRGGBB). */
  color: number;
  /** Relative movement cost for armies; water uses ships later. */
  moveCost: number;
  /** Defense bonus for a defender standing here, in percent. */
  defense: number;
  /** Starting fertility, 0 to 100, before climate adjustments. */
  baseFertility: number;
  /** Number of building slots a tile of this biome offers (roadmap: 1 to 6). */
  buildingSlots: number;
  goodFor: string;
}

export const BIOMES: readonly BiomeInfo[] = [
  { id: Biome.DeepOcean, name: 'Deep ocean', water: true, color: 0x1d3f5e, moveCost: 0, defense: 0, baseFertility: 0, buildingSlots: 0, goodFor: 'Open-sea fishing and trade routes (later)' },
  { id: Biome.Sea, name: 'Sea', water: true, color: 0x2f6488, moveCost: 0, defense: 0, baseFertility: 0, buildingSlots: 0, goodFor: 'Fishing, coastal trade' },
  { id: Biome.Lake, name: 'Lake', water: true, color: 0x3d7aa0, moveCost: 0, defense: 0, baseFertility: 0, buildingSlots: 0, goodFor: 'Fresh water, fishing' },
  { id: Biome.Grassland, name: 'Grassland', water: false, color: 0x9fbf63, moveCost: 1, defense: 0, baseFertility: 62, buildingSlots: 5, goodFor: 'Farms, pasture, horses' },
  { id: Biome.RiverValley, name: 'River valley', water: false, color: 0x5fb26c, moveCost: 1, defense: 10, baseFertility: 85, buildingSlots: 6, goodFor: 'Best farming, mills, river trade' },
  { id: Biome.Forest, name: 'Forest', water: false, color: 0x4f7f3c, moveCost: 1.6, defense: 20, baseFertility: 40, buildingSlots: 3, goodFor: 'Timber, hunting, herbs' },
  { id: Biome.Hills, name: 'Hills', water: false, color: 0xa69a64, moveCost: 2, defense: 30, baseFertility: 35, buildingSlots: 3, goodFor: 'Stone, iron, copper, vineyards' },
  { id: Biome.Mountains, name: 'Mountains', water: false, color: 0x8a837c, moveCost: 4, defense: 60, baseFertility: 5, buildingSlots: 1, goodFor: 'Gold, gems, coal, natural fortresses' },
  { id: Biome.Marsh, name: 'Marsh', water: false, color: 0x6f8a6a, moveCost: 2.5, defense: 15, baseFertility: 30, buildingSlots: 2, goodFor: 'Clay, reeds, peat; disease risk' },
  { id: Biome.Desert, name: 'Desert', water: false, color: 0xe2b874, moveCost: 1.8, defense: 0, baseFertility: 10, buildingSlots: 2, goodFor: 'Salt, glass sand, caravan routes' },
  { id: Biome.Tundra, name: 'Tundra', water: false, color: 0xb9c2b4, moveCost: 1.8, defense: 15, baseFertility: 15, buildingSlots: 2, goodFor: 'Furs, timber, hardy livestock' },
  { id: Biome.Coast, name: 'Coast', water: false, color: 0xd8d6a4, moveCost: 1, defense: 0, baseFertility: 50, buildingSlots: 4, goodFor: 'Fish, salt, ports, shipbuilding' },
];

export function biomeInfo(id: number): BiomeInfo {
  return BIOMES[id];
}

export function isWaterBiome(id: number): boolean {
  return BIOMES[id].water;
}
