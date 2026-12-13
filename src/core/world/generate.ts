import { Biome, BIOMES, isWaterBiome, type BiomeId } from '../../content/biomes';
import { DEPOSIT_TABLE } from '../../content/deposits';
import { MAP_SIZES, type MapSizeKey } from '../../content/mapSizes';
import { MinHeap } from '../heap';
import { SQRT3, hexCenter } from '../hex';
import { createNoise2D, fbm, ridged } from '../noise';
import { Rng } from '../rng';
import { makeNameGenerator } from './names';
import { createEmptyWorld, type Province, type World } from './world';

/** Share of the map that starts as water. */
const WATER_SHARE = 0.42;
/** Depressions deeper than this (in elevation units) become lakes. */
const LAKE_DEPTH = 0.05;
/** Ocean tiles farther than this from land are deep ocean. */
const DEEP_OCEAN_DISTANCE = 3;

const WATER_NONE = 0;
const WATER_OCEAN = 1;
const WATER_LAKE = 2;

/**
 * Generates a world from a text seed. The same seed and size always give the
 * same world. Steps follow the roadmap: height map, rivers, climate, biomes,
 * deposits, provinces.
 */
export function generateWorld(seed: string, sizeKey: MapSizeKey): World {
  const size = MAP_SIZES[sizeKey];
  const world = createEmptyWorld(seed, sizeKey, size.width, size.height);
  const rng = Rng.fromText(`realmforge|${seed}|${sizeKey}`);

  const coords = tileCoordinates(world);
  shapeLand(world, rng, coords);
  const waterKind = classifyWater(world);
  const filled = drainage(world, waterKind);
  applyClimate(world, rng, coords, waterKind);
  accumulateFlow(world, filled, waterKind);
  assignBiomes(world, waterKind);
  assignFertility(world, rng, coords);
  placeDeposits(world, rng);
  buildProvinces(world, rng, size.provinces);

  let land = 0;
  for (let i = 0; i < world.grid.count; i++) if (!isWaterBiome(world.biome[i])) land++;
  world.landTiles = land;
  return world;
}

interface Coords {
  /** Tile x and y, scaled so the map is 1 unit wide. */
  x: Float32Array;
  y: Float32Array;
  /** Map height in the same units. */
  aspect: number;
  /** Detail multiplier: bigger maps get more, smaller features. */
  detail: number;
}

function tileCoordinates(world: World): Coords {
  const { grid, width, height } = world;
  const worldW = width * SQRT3 + SQRT3 / 2;
  const x = new Float32Array(grid.count);
  const y = new Float32Array(grid.count);
  for (let i = 0; i < grid.count; i++) {
    const c = hexCenter(grid.col(i), grid.row(i), 1);
    x[i] = c.x / worldW;
    y[i] = c.y / worldW;
  }
  return { x, y, aspect: (height * 1.5 + 0.5) / worldW, detail: Math.sqrt(width / 120) };
}

function smoothstep(edge0: number, edge1: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function quantile(values: ArrayLike<number>, q: number): number {
  if (values.length === 0) return 0;
  const sorted = Float32Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))];
}

/** Step 1: a height map with one main continent, islands and mountain ridges. */
function shapeLand(world: World, rng: Rng, c: Coords): void {
  const { grid } = world;
  const n = grid.count;
  const elevNoise = createNoise2D(rng.fork('elevation'));
  const warpNoise = createNoise2D(rng.fork('warp'));
  const ridgeNoise = createNoise2D(rng.fork('ridges'));
  const f = 2.4 * c.detail;
  const raw = new Float32Array(n);
  const ridge = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const x = c.x[i];
    const y = c.y[i];
    const wx = x + 0.12 * fbm(warpNoise, x * 3 * c.detail, y * 3 * c.detail, 3);
    const wy = y + 0.12 * fbm(warpNoise, x * 3 * c.detail + 17.3, y * 3 * c.detail + 9.1, 3);
    const e = fbm(elevNoise, wx * f, wy * f, 6) * 0.5 + 0.5;
    const dx = (x - 0.5) / 0.5;
    const dy = (y - c.aspect / 2) / (c.aspect / 2);
    const mask = 1 - smoothstep(0.45, 1.05, Math.sqrt(dx * dx + dy * dy));
    raw[i] = e * 0.65 + mask * 0.55;
    ridge[i] = ridged(ridgeNoise, wx * f * 1.3, wy * f * 1.3, 4);
  }

  const sea = quantile(raw, WATER_SHARE);
  for (let i = 0; i < n; i++) {
    // Keep a ring of water around the map edge.
    const col = grid.col(i);
    const row = grid.row(i);
    const edgeDist = Math.min(col, row, grid.width - 1 - col, grid.height - 1 - row);
    if (edgeDist < 3) raw[i] = Math.min(raw[i], sea - 0.02 * (3 - edgeDist));
    // Raise mountain ridges on land only, so the water share is unchanged.
    const landness = clamp01((raw[i] - sea) / 0.08);
    raw[i] += landness * Math.pow(ridge[i], 3) * 0.35;
  }

  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < n; i++) {
    if (raw[i] < min) min = raw[i];
    if (raw[i] > max) max = raw[i];
  }
  const span = max - min || 1;
  for (let i = 0; i < n; i++) world.elevation[i] = (raw[i] - min) / span;
  world.seaLevel = (sea - min) / span;
}

/** Step 2: splits water below sea level into ocean (open seas and large inland seas) and small enclosed lakes. */
function classifyWater(world: World): Uint8Array {
  const { grid, elevation, seaLevel } = world;
  const n = grid.count;
  const kind = new Uint8Array(n);
  const seen = new Uint8Array(n);
  const stack: number[] = [];
  const members: number[] = [];
  for (let start = 0; start < n; start++) {
    if (seen[start] || elevation[start] >= seaLevel) continue;
    members.length = 0;
    let touchesEdge = false;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      members.push(i);
      if (grid.onEdge(i)) touchesEdge = true;
      for (let d = 0; d < 6; d++) {
        const nb = grid.neighbors[i * 6 + d];
        if (nb >= 0 && !seen[nb] && elevation[nb] < seaLevel) {
          seen[nb] = 1;
          stack.push(nb);
        }
      }
    }
    const ocean = touchesEdge || members.length >= n * 0.002;
    for (const i of members) kind[i] = ocean ? WATER_OCEAN : WATER_LAKE;
  }
  return kind;
}

/**
 * Step 3: works out where water flows, using a priority flood from all water.
 * Every land tile gets a downstream tile and ends up draining to water.
 * Deep enclosed hollows become lakes.
 */
function drainage(world: World, waterKind: Uint8Array): Float32Array {
  const { grid, elevation, downstream } = world;
  const n = grid.count;
  const filled = Float32Array.from(elevation);
  const visited = new Uint8Array(n);
  const heap = new MinHeap(n);
  for (let i = 0; i < n; i++) {
    if (waterKind[i] !== WATER_NONE) {
      visited[i] = 1;
      downstream[i] = -1;
      heap.push(i, filled[i]);
    }
  }
  // A map with no water at all drains off its edge.
  if (heap.length === 0) {
    for (let i = 0; i < n; i++) {
      if (grid.onEdge(i)) {
        visited[i] = 1;
        heap.push(i, filled[i]);
      }
    }
  }
  while (heap.length) {
    const c = heap.pop();
    for (let d = 0; d < 6; d++) {
      const nb = grid.neighbors[c * 6 + d];
      if (nb < 0 || visited[nb]) continue;
      visited[nb] = 1;
      filled[nb] = Math.max(elevation[nb], filled[c] + 1e-6);
      downstream[nb] = c;
      heap.push(nb, filled[nb]);
    }
  }
  for (let i = 0; i < n; i++) {
    if (waterKind[i] === WATER_NONE && filled[i] - elevation[i] > LAKE_DEPTH) waterKind[i] = WATER_LAKE;
  }
  // Lake tiles that came from the flood keep their downstream link, so rivers pass through them.
  return filled;
}

/** Breadth-first distance (in tiles) from every tile to the nearest tile where isSource is true. */
function distanceFrom(world: World, isSource: (i: number) => boolean, passable: (i: number) => boolean): Int32Array {
  const { grid } = world;
  const n = grid.count;
  const dist = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < n; i++) {
    if (isSource(i)) {
      dist[i] = 0;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const c = queue[head++];
    for (let d = 0; d < 6; d++) {
      const nb = grid.neighbors[c * 6 + d];
      if (nb >= 0 && dist[nb] < 0 && passable(nb)) {
        dist[nb] = dist[c] + 1;
        queue[tail++] = nb;
      }
    }
  }
  return dist;
}

/** Step 4: temperature (cold north, warm south, colder up high) and rainfall. */
function applyClimate(world: World, rng: Rng, c: Coords, waterKind: Uint8Array): void {
  const { grid, elevation, seaLevel, temperature, moisture } = world;
  const n = grid.count;
  const tempNoise = createNoise2D(rng.fork('temperature'));
  const moistNoise = createNoise2D(rng.fork('moisture'));
  const waterDist = distanceFrom(world, (i) => waterKind[i] !== WATER_NONE, () => true);
  const f = 2.4 * c.detail;
  for (let i = 0; i < n; i++) {
    const x = c.x[i];
    const y = c.y[i];
    const height = Math.max(0, (elevation[i] - seaLevel) / (1 - seaLevel));
    let t = -0.02 + 1.05 * (y / c.aspect);
    t += 0.12 * fbm(tempNoise, x * f, y * f, 3);
    t -= 0.3 * height;
    temperature[i] = clamp01(t);

    let m = 0.5 + 0.55 * fbm(moistNoise, x * f * 1.4, y * f * 1.4, 4);
    m += 0.25 * Math.exp(-Math.max(0, waterDist[i]) / (5 * c.detail)) - 0.1;
    m -= Math.max(0, temperature[i] - 0.58) * 0.9;
    moisture[i] = clamp01(m);
  }
}

/** Step 5: gathers rainfall downhill to find rivers. */
function accumulateFlow(world: World, filled: Float32Array, waterKind: Uint8Array): void {
  const { grid, flow, river, downstream, moisture } = world;
  const n = grid.count;
  const order: number[] = [];
  for (let i = 0; i < n; i++) if (waterKind[i] !== WATER_OCEAN) order.push(i);
  order.sort((a, b) => filled[b] - filled[a]);
  for (const i of order) {
    flow[i] += 0.3 + moisture[i];
    const ds = downstream[i];
    if (ds >= 0) flow[ds] += flow[i];
  }
  const landFlows: number[] = [];
  for (let i = 0; i < n; i++) if (waterKind[i] === WATER_NONE) landFlows.push(flow[i]);
  const threshold = Math.max(8, quantile(landFlows, 0.955));
  for (let i = 0; i < n; i++) {
    if (waterKind[i] !== WATER_NONE) continue;
    const fl = flow[i];
    river[i] = fl >= threshold * 16 ? 3 : fl >= threshold * 4 ? 2 : fl >= threshold ? 1 : 0;
  }
}

/** Step 6: biomes from height, temperature, rainfall, rivers and coasts. */
function assignBiomes(world: World, waterKind: Uint8Array): void {
  const { grid, elevation, temperature: temp, moisture: moist, biome, river } = world;
  const n = grid.count;
  const heights: number[] = [];
  for (let i = 0; i < n; i++) if (waterKind[i] === WATER_NONE) heights.push(elevation[i]);
  const mountainCut = quantile(heights, 0.93);
  const hillCut = quantile(heights, 0.8);
  const lowCut = quantile(heights, 0.25);

  const landDist = distanceFrom(
    world,
    (i) => waterKind[i] === WATER_NONE,
    (i) => waterKind[i] !== WATER_NONE,
  );

  for (let i = 0; i < n; i++) {
    if (waterKind[i] === WATER_LAKE) {
      biome[i] = Biome.Lake;
      continue;
    }
    if (waterKind[i] === WATER_OCEAN) {
      biome[i] = landDist[i] < 0 || landDist[i] > DEEP_OCEAN_DISTANCE ? Biome.DeepOcean : Biome.Sea;
      continue;
    }
    const e = elevation[i];
    const t = temp[i];
    const m = moist[i];
    let b: BiomeId;
    if (e >= mountainCut) b = Biome.Mountains;
    else if (e >= hillCut) b = Biome.Hills;
    else if (t < 0.13) b = Biome.Tundra;
    else if (m > 0.68 && e < lowCut) b = Biome.Marsh;
    else if (t > 0.6 && m < 0.4) b = Biome.Desert;
    else if (m > 0.56) b = Biome.Forest;
    else b = Biome.Grassland;
    biome[i] = b;
  }

  for (let i = 0; i < n; i++) {
    const b = biome[i];
    if ((river[i] > 0 && (b === Biome.Grassland || b === Biome.Desert)) || (river[i] >= 2 && b === Biome.Forest)) {
      biome[i] = Biome.RiverValley;
      continue;
    }
    if (b === Biome.Grassland || b === Biome.Desert || b === Biome.Forest) {
      for (let d = 0; d < 6; d++) {
        const nb = grid.neighbors[i * 6 + d];
        if (nb >= 0 && waterKind[nb] === WATER_OCEAN) {
          biome[i] = Biome.Coast;
          break;
        }
      }
    }
  }
}

/** Step 7: fertility from biome, rainfall, warmth and rivers. */
function assignFertility(world: World, rng: Rng, c: Coords): void {
  const { grid, biome, moisture, temperature, river, fertility } = world;
  const noise = createNoise2D(rng.fork('fertility'));
  for (let i = 0; i < grid.count; i++) {
    const info = BIOMES[biome[i]];
    if (info.water) {
      fertility[i] = 0;
      continue;
    }
    let v = info.baseFertility;
    v += (moisture[i] - 0.5) * 20;
    v -= Math.abs(temperature[i] - 0.55) * 30;
    if (river[i] > 0) v += 8;
    v += noise(c.x[i] * 40, c.y[i] * 40) * 8;
    fertility[i] = Math.round(Math.min(100, Math.max(0, v)));
  }
}

/** Step 8: scatters resource deposits by biome. */
function placeDeposits(world: World, rng: Rng): void {
  const r = rng.fork('deposits');
  const { grid, biome, deposit, richness } = world;
  for (let i = 0; i < grid.count; i++) {
    const entry = DEPOSIT_TABLE[biome[i] as BiomeId];
    if (!entry || !r.chance(entry.chance)) continue;
    if (biome[i] === Biome.Sea) {
      // Fish gather near shores.
      let nearLand = false;
      for (let d = 0; d < 6; d++) {
        const nb = grid.neighbors[i * 6 + d];
        if (nb >= 0 && !isWaterBiome(biome[nb])) nearLand = true;
      }
      if (!nearLand) continue;
    }
    const idx = r.weightedIndex(entry.options.map((o) => o[1]));
    deposit[i] = entry.options[idx][0];
    richness[i] = 1 + r.weightedIndex([60, 30, 10]);
  }
}

/** Step 9: divides land into named provinces whose borders follow mountains, rivers and seas. */
function buildProvinces(world: World, rng: Rng, target: number): void {
  const r = rng.fork('provinces');
  const { grid, biome, river, province } = world;
  const n = grid.count;
  const land: number[] = [];
  for (let i = 0; i < n; i++) if (!isWaterBiome(biome[i])) land.push(i);
  if (land.length === 0) return;

  const count = Math.max(1, Math.min(target, Math.floor(land.length / 40)));
  const candidates = land.filter((i) => biome[i] !== Biome.Mountains);
  const pool = candidates.length >= count ? candidates : land;
  let minDist = 0.95 * Math.sqrt(land.length / count);
  const seeds: number[] = [];
  while (seeds.length < count) {
    seeds.length = 0;
    for (let attempt = 0; attempt < count * 60 && seeds.length < count; attempt++) {
      const t = pool[r.int(0, pool.length)];
      let ok = true;
      for (const s of seeds) {
        if (grid.distance(s, t) < minDist) {
          ok = false;
          break;
        }
      }
      if (ok) seeds.push(t);
    }
    minDist *= 0.9;
  }

  const cost = new Float64Array(n).fill(Infinity);
  const heap = new MinHeap(n);
  seeds.forEach((s, id) => {
    cost[s] = 0;
    province[s] = id;
    heap.push(s, 0);
  });
  while (heap.length) {
    const key = heap.peekKey();
    const c = heap.pop();
    if (key > cost[c]) continue;
    for (let d = 0; d < 6; d++) {
      const nb = grid.neighbors[c * 6 + d];
      if (nb < 0) continue;
      const info = BIOMES[biome[nb]];
      const step = info.water ? 5 : info.moveCost + (river[nb] >= 2 ? 2 : 0);
      const next = cost[c] + step;
      if (next < cost[nb]) {
        cost[nb] = next;
        province[nb] = province[c];
        heap.push(nb, next);
      }
    }
  }

  const nameOf = makeNameGenerator(r.fork('names'));
  const provinces: Province[] = seeds.map((seat, id) => ({ id, name: nameOf(), seat, tiles: 0 }));
  for (let i = 0; i < n; i++) {
    if (isWaterBiome(biome[i])) province[i] = -1;
    else if (province[i] >= 0) provinces[province[i]].tiles++;
  }
  world.provinces = provinces;
}
