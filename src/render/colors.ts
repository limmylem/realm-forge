import { BIOMES, Biome } from '../content/biomes';
import type { World } from '../core/world/world';

/** Map overlays the player can switch between. */
export type Overlay = 'terrain' | 'realms' | 'elevation' | 'fertility' | 'provinces';

export const OVERLAYS: readonly { key: Overlay; name: string }[] = [
  { key: 'terrain', name: 'Terrain' },
  { key: 'realms', name: 'Realms' },
  { key: 'provinces', name: 'Provinces' },
  { key: 'elevation', name: 'Elevation' },
  { key: 'fertility', name: 'Fertility' },
];

export function isOverlay(value: unknown): value is Overlay {
  return OVERLAYS.some((o) => o.key === value);
}

function rgb(r: number, g: number, b: number): number {
  return (clampByte(r) << 16) | (clampByte(g) << 8) | clampByte(b);
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/** Mixes two colors; t = 0 gives a, t = 1 gives b. */
export function mix(a: number, b: number, t: number): number {
  return rgb(
    ((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t,
    ((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t,
    (a & 255) * (1 - t) + (b & 255) * t,
  );
}

/** Brightens (amount > 0) or darkens (amount < 0) a color. */
export function shade(color: number, amount: number): number {
  return amount >= 0 ? mix(color, 0xffffff, amount) : mix(color, 0x000000, -amount);
}

/** A small, stable per-tile variation so large areas do not look flat. */
function jitter(i: number): number {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967296) * 2 - 1;
}

/** Interpolates along a list of color stops spread evenly from 0 to 1. */
export function ramp(stops: readonly number[], t: number): number {
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  return mix(stops[i], stops[i + 1], x - i);
}

export const ELEVATION_RAMP = [0x3f6b3a, 0x8fae5d, 0xd9cf8a, 0xb08a5a, 0x8c7768, 0xf2f2f2] as const;
export const FERTILITY_RAMP = [0x8c6a4a, 0xc9b26a, 0x9cc25a, 0x3f8f3a] as const;
const WATER_DEEP = 0x18324c;
const WATER_SHALLOW = 0x3c79a3;

/** Color of province number id, well spread around the color wheel. */
export function provinceColor(id: number): number {
  const hue = (id * 0.61803398875) % 1;
  return hslToRgb(hue, 0.42, 0.62);
}

function hslToRgb(h: number, s: number, l: number): number {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return rgb(f(0) * 255, f(8) * 255, f(4) * 255);
}

/** The color of tile i under the given overlay. */
export function tileColor(world: World, i: number, overlay: Overlay): number {
  const b = world.biome[i];
  const info = BIOMES[b];
  const e = world.elevation[i];
  const sea = world.seaLevel;

  if (info.water) {
    const depth = Math.min(1, (sea - e) / Math.max(0.0001, sea));
    let c = b === Biome.Lake ? info.color : mix(WATER_SHALLOW, WATER_DEEP, Math.pow(depth, 0.6));
    if (overlay !== 'terrain' && overlay !== 'realms') c = shade(c, -0.25);
    return shade(c, jitter(i) * 0.02);
  }

  const height = (e - sea) / (1 - sea);
  switch (overlay) {
    case 'elevation':
      return ramp(ELEVATION_RAMP, Math.pow(height, 0.75));
    case 'fertility':
      return ramp(FERTILITY_RAMP, world.fertility[i] / 100);
    case 'provinces': {
      const p = world.province[i];
      const base = p >= 0 ? provinceColor(p) : 0x999999;
      return shade(base, (height - 0.3) * 0.25 + jitter(i) * 0.03);
    }
    case 'realms':
      return mix(tileColor(world, i, 'terrain'), 0xd9d0b8, 0.45);
    case 'terrain':
    default: {
      let c = info.color;
      if (b === Biome.Mountains) c = mix(c, 0xf4f4f4, Math.max(0, (height - 0.75) * 2.2));
      if (b === Biome.Tundra) c = mix(c, 0xeef2f0, Math.max(0, 0.13 - world.temperature[i]) * 3);
      return shade(c, (height - 0.35) * 0.22 + jitter(i) * 0.045);
    }
  }
}
