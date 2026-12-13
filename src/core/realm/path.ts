import { BIOMES } from '../../content/biomes';
import { MinHeap } from '../heap';
import type { World } from '../world/world';

/** Movement points needed to enter a tile; Infinity for water (no ships yet). */
export function moveCost(world: World, tile: number): number {
  const b = BIOMES[world.biome[tile]];
  if (b.water) return Infinity;
  return b.moveCost + (world.river[tile] >= 2 ? 0.5 : 0);
}

/** Scratch buffers reused between searches so pathing does not churn memory. */
let scratch: { n: number; stamp: Uint32Array; cost: Float64Array; came: Int32Array; gen: number; heap: MinHeap } | null = null;

function buffers(n: number) {
  if (!scratch || scratch.n !== n) {
    scratch = { n, stamp: new Uint32Array(n), cost: new Float64Array(n), came: new Int32Array(n), gen: 0, heap: new MinHeap(4096) };
  }
  scratch.gen++;
  if (scratch.gen === 0xffffffff) {
    scratch.stamp.fill(0);
    scratch.gen = 1;
  }
  scratch.heap.clear();
  return scratch;
}

/**
 * Shortest land route from one tile to another (A*). Returns the tiles to
 * enter in order, ending with the target, or null when there is no route
 * or the search gives up after `maxVisits` tiles.
 */
export function findPath(world: World, from: number, to: number, maxVisits = 80_000): number[] | null {
  if (from === to) return [];
  if (!Number.isFinite(moveCost(world, to))) return null;
  const { grid } = world;
  const b = buffers(grid.count);
  const { stamp, cost, came, heap, gen } = b;
  const tc = grid.col(to);
  const tr = grid.row(to);
  const heuristic = (i: number) => {
    const c = grid.col(i);
    const r = grid.row(i);
    // Axial distance, inlined for speed (odd-r offset layout).
    const aq = c - (r - (r & 1)) / 2;
    const bq = tc - (tr - (tr & 1)) / 2;
    const dq = aq - bq;
    const dr = r - tr;
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
  };
  stamp[from] = gen;
  cost[from] = 0;
  came[from] = -1;
  heap.push(from, heuristic(from));
  let visits = 0;
  while (heap.length) {
    const cur = heap.pop();
    if (cur === to) break;
    if (++visits > maxVisits) return null;
    const base = cost[cur];
    for (let d = 0; d < 6; d++) {
      const nb = grid.neighbors[cur * 6 + d];
      if (nb < 0) continue;
      const step = moveCost(world, nb);
      if (!Number.isFinite(step)) continue;
      const next = base + step;
      if (stamp[nb] !== gen || next < cost[nb]) {
        stamp[nb] = gen;
        cost[nb] = next;
        came[nb] = cur;
        heap.push(nb, next + heuristic(nb));
      }
    }
  }
  if (stamp[to] !== gen) return null;
  const path: number[] = [];
  for (let t = to; t !== from; t = came[t]) path.push(t);
  path.reverse();
  return path;
}

/** Total movement points along a path. */
export function pathCost(world: World, path: readonly number[]): number {
  let c = 0;
  for (const t of path) c += moveCost(world, t);
  return c;
}
