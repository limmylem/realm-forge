import type { MapSizeKey } from '../../content/mapSizes';
import { HexGrid } from '../hex';

/** A named region of the map with a seat tile where its main town will stand. */
export interface Province {
  id: number;
  name: string;
  /** Tile index of the province seat. */
  seat: number;
  /** Number of land tiles in the province. */
  tiles: number;
}

/**
 * The world map. Per-tile data is stored as typed arrays ("structure of
 * arrays") indexed by tile index, which keeps large maps fast and compact.
 */
export interface World {
  seed: string;
  sizeKey: MapSizeKey;
  width: number;
  height: number;
  grid: HexGrid;
  /** Elevation 0 to 1; tiles below seaLevel are water. */
  elevation: Float32Array;
  seaLevel: number;
  /** 0 (freezing) to 1 (hot). */
  temperature: Float32Array;
  /** 0 (dry) to 1 (wet). */
  moisture: Float32Array;
  /** BiomeId per tile. */
  biome: Uint8Array;
  /** 0 to 100. */
  fertility: Uint8Array;
  /** Water flowing through the tile (rainfall gathered from upstream). */
  flow: Float32Array;
  /** River size on the tile: 0 none, 1 stream, 2 river, 3 great river. */
  river: Uint8Array;
  /** Tile that water flows into, or -1 for sea tiles (lakes pass water on to their outlet). */
  downstream: Int32Array;
  /** DepositId per tile, 0 for none. */
  deposit: Uint8Array;
  /** Deposit richness 1 to 3, 0 for none. */
  richness: Uint8Array;
  /** Province id per tile, -1 for water. */
  province: Int16Array;
  provinces: Province[];
  /** Number of land tiles. */
  landTiles: number;
}

/** Version of the world generator; saves record it. */
export const GENERATOR_VERSION = 1;

export function createEmptyWorld(seed: string, sizeKey: MapSizeKey, width: number, height: number): World {
  const grid = new HexGrid(width, height);
  const n = grid.count;
  return {
    seed,
    sizeKey,
    width,
    height,
    grid,
    elevation: new Float32Array(n),
    seaLevel: 0,
    temperature: new Float32Array(n),
    moisture: new Float32Array(n),
    biome: new Uint8Array(n),
    fertility: new Uint8Array(n),
    flow: new Float32Array(n),
    river: new Uint8Array(n),
    downstream: new Int32Array(n).fill(-1),
    deposit: new Uint8Array(n),
    richness: new Uint8Array(n),
    province: new Int16Array(n).fill(-1),
    provinces: [],
    landTiles: 0,
  };
}
