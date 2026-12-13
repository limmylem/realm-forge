/** Map sizes from the roadmap ("Open world and map", Map sizes table). */
export type MapSizeKey = 'small' | 'medium' | 'large' | 'huge';

export interface MapSize {
  key: MapSizeKey;
  name: string;
  width: number;
  height: number;
  provinces: number;
  /** Suggested number of bot lords, used from Phase 1 on. */
  bots: readonly [number, number];
}

export const MAP_SIZES: Record<MapSizeKey, MapSize> = {
  small: { key: 'small', name: 'Small', width: 120, height: 84, provinces: 20, bots: [4, 8] },
  medium: { key: 'medium', name: 'Medium', width: 240, height: 168, provinces: 40, bots: [8, 16] },
  large: { key: 'large', name: 'Large', width: 360, height: 250, provinces: 60, bots: [16, 30] },
  huge: { key: 'huge', name: 'Huge', width: 480, height: 334, provinces: 80, bots: [30, 40] },
};

export const MAP_SIZE_KEYS: readonly MapSizeKey[] = ['small', 'medium', 'large', 'huge'];

export function isMapSizeKey(value: unknown): value is MapSizeKey {
  return typeof value === 'string' && value in MAP_SIZES;
}
