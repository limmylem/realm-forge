import { BIOMES } from '../../content/biomes';
import { SETTLEMENT_SIZES, sizeIndexForPop } from '../../content/settlements';
import type { World } from '../world/world';
import type { RealmState, Settlement } from './state';

/** Labels each land tile with the id of its land mass; water is -1. */
export function computeLandmasses(world: World): Int32Array {
  const { grid, biome } = world;
  const n = grid.count;
  const mass = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  let id = 0;
  for (let i = 0; i < n; i++) {
    if (mass[i] >= 0 || BIOMES[biome[i]].water) continue;
    mass[i] = id;
    stack.push(i);
    while (stack.length) {
      const c = stack.pop()!;
      for (let d = 0; d < 6; d++) {
        const nb = grid.neighbors[c * 6 + d];
        if (nb >= 0 && mass[nb] < 0 && !BIOMES[biome[nb]].water) {
          mass[nb] = id;
          stack.push(nb);
        }
      }
    }
    id++;
  }
  return mass;
}

/** Id of the largest land mass. */
export function largestLandmass(mass: Int32Array): number {
  const counts = new Map<number, number>();
  for (const m of mass) if (m >= 0) counts.set(m, (counts.get(m) ?? 0) + 1);
  let best = -1;
  let bestCount = -1;
  for (const [m, c] of counts) {
    if (c > bestCount) {
      best = m;
      bestCount = c;
    }
  }
  return best;
}

export function sizeOf(s: Settlement): number {
  return sizeIndexForPop(s.pop);
}

/**
 * Claims the free land around a settlement out to its size's radius. The
 * claim spreads over land only, and never through land someone else holds.
 * Returns the newly claimed tiles.
 */
export function claimTerritory(realm: RealmState, world: World, s: Settlement): number[] {
  const radius = SETTLEMENT_SIZES[sizeOf(s)].radius;
  const { grid, biome } = world;
  const claimed: number[] = [];
  const seen = new Set<number>([s.tile]);
  let frontier = [s.tile];
  if (realm.tileOwner[s.tile] !== s.id) {
    realm.tileOwner[s.tile] = s.id;
    s.tiles.unshift(s.tile);
    claimed.push(s.tile);
  }
  for (let depth = 0; depth < radius; depth++) {
    const next: number[] = [];
    for (const c of frontier) {
      for (let d = 0; d < 6; d++) {
        const nb = grid.neighbors[c * 6 + d];
        if (nb < 0 || seen.has(nb)) continue;
        seen.add(nb);
        if (BIOMES[biome[nb]].water) continue;
        const owner = realm.tileOwner[nb];
        if (owner === -1) {
          realm.tileOwner[nb] = s.id;
          s.tiles.push(nb);
          claimed.push(nb);
          next.push(nb);
        } else if (owner === s.id) {
          next.push(nb);
        }
      }
    }
    frontier = next;
  }
  realm.changedTiles.push(...claimed);
  return claimed;
}

/** Rebuilds the lookups that are not saved: tile owners, land buildings and settlement centers. */
export function rebuildDerived(realm: RealmState, world: World): void {
  realm.tileOwner = new Int32Array(world.grid.count).fill(-1);
  realm.landBuildings = new Map();
  realm.centers = new Map();
  for (const s of realm.settlements) {
    realm.centers.set(s.tile, s.id);
    for (const t of s.tiles) realm.tileOwner[t] = s.id;
    for (const slot of s.buildings) {
      if (slot.tile !== s.tile) realm.landBuildings.set(slot.tile, { settlement: s.id, slot });
    }
  }
  realm.landmass = computeLandmasses(world);
  realm.changedTiles = [];
  realm.settlementVersion++;
}
