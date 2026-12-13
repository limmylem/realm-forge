import { BIOMES, Biome } from '../../content/biomes';
import { buildingHours, farmYield, landSuitability, type BuildingKey } from '../../content/buildings';
import {
  BOT_COLORS,
  BOT_COUNT,
  DEFAULT_PEACE_DAYS,
  DEFAULT_YEARS,
  EPITHETS,
  LORD_NAMES,
  NEUTRAL_COLOR,
  PERSONALITY_KEYS,
  PLAYER_COLOR,
  VICTORY_SHARE,
} from '../../content/lords';
import { emptyResources } from '../../content/resources';
import { Rng } from '../rng';
import { DAYS_PER_YEAR } from '../time';
import type { World } from '../world/world';
import { neutralGarrisonTarget } from './economy';
import { addEvent } from './events';
import type { Lord, RealmState, Settlement } from './state';
import { claimTerritory, computeLandmasses, largestLandmass } from './territory';

export interface NewGameOptions {
  /** Your name, shown to the bots and in the rankings. */
  playerName?: string;
  /** Days before lords may attack each other. */
  peaceDays?: number;
  /** Number of bot lords. */
  bots?: number;
  /** Years until the strongest lord wins; 0 for no limit. */
  years?: number;
}

export const START_RESOURCES = { gold: 250, food: 150, wood: 150, stone: 60 };
const START_POP = 45;

function makeLord(id: number, name: string, color: number, kind: Lord['kind']): Lord {
  return {
    id,
    name,
    color,
    kind,
    personality: null,
    alive: true,
    capital: -1,
    res: emptyResources(),
    ledger: { income: emptyResources(), spending: emptyResources() },
    stats: { won: 0, lost: 0, captured: 0, founded: 0 },
    ai: null,
    fellAt: -1,
  };
}

/** Land tiles within `radius` steps of a tile, over land only. */
function landAround(world: World, tile: number, radius: number): number[] {
  const out: number[] = [];
  const seen = new Set([tile]);
  let frontier = [tile];
  for (let d = 0; d < radius; d++) {
    const next: number[] = [];
    for (const c of frontier) {
      for (let k = 0; k < 6; k++) {
        const nb = world.grid.neighbors[c * 6 + k];
        if (nb < 0 || seen.has(nb)) continue;
        seen.add(nb);
        if (BIOMES[world.biome[nb]].water) continue;
        out.push(nb);
        next.push(nb);
      }
    }
    frontier = next;
  }
  return out;
}

/** Farmland around a place: the sum of fertility (0 to 1) of the land within 3 steps. */
function startFood(world: World, tile: number): number {
  let q = 0;
  for (const t of landAround(world, tile, 3)) if (world.biome[t] !== Biome.Mountains) q += world.fertility[t] / 100;
  return q;
}

/** How good a place is to start a realm: fertile land, wood and stone nearby. */
function startQuality(world: World, tile: number): number {
  let wood = 0;
  let stone = 0;
  for (const t of landAround(world, tile, 3)) {
    const b = world.biome[t];
    if (landSuitability('lumber', b, world.deposit[t]) >= 0.6) wood++;
    if (landSuitability('quarry', b, world.deposit[t]) > 0) stone++;
  }
  return startFood(world, tile) + Math.min(wood, 6) * 0.8 + Math.min(stone, 3) * 0.6;
}

/** Best free tile of a settlement's land for a land building, or -1. */
export function bestTileFor(realm: RealmState, world: World, s: Settlement, key: BuildingKey): number {
  let best = -1;
  let bestScore = 0;
  for (const t of s.tiles) {
    if (t === s.tile || realm.landBuildings.has(t)) continue;
    const suit = landSuitability(key, world.biome[t], world.deposit[t]);
    if (suit <= 0) continue;
    let score = suit;
    if (key === 'farm') score = farmYield(world.fertility[t], world.deposit[t]);
    else if (key === 'houses') score = 1 + (100 - world.fertility[t]) / 100 - (landSuitability('lumber', world.biome[t], 0) > 0 ? 0.5 : 0);
    else if (key === 'quarry') score = suit + (world.deposit[t] ? 1 : 0) * world.richness[t];
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

function addBuilding(realm: RealmState, s: Settlement, key: BuildingKey, tile: number, level: number): void {
  const slot = { type: key, tile, level, work: level > 0 ? 0 : buildingHours(key, 1) };
  s.buildings.push(slot);
  if (tile !== s.tile) realm.landBuildings.set(tile, { settlement: s.id, slot });
}

/** Sets up the lords, their capitals and the free villages on a freshly generated world. */
export function createRealm(world: World, options: NewGameOptions = {}): RealmState {
  const rng = Rng.fromText(`realmforge-realm|${world.seed}|${world.sizeKey}`);
  const bots = Math.max(1, Math.min(BOT_COLORS.length, options.bots ?? BOT_COUNT));
  const landmass = computeLandmasses(world);
  const mainland = largestLandmass(landmass);
  const realm: RealmState = {
    settings: {
      peaceDays: Math.max(0, options.peaceDays ?? DEFAULT_PEACE_DAYS),
      victoryShare: VICTORY_SHARE,
      dayLimit: Math.max(0, Math.round(options.years ?? DEFAULT_YEARS)) * DAYS_PER_YEAR,
    },
    lords: [],
    settlements: [],
    armies: [],
    people: [],
    reports: [],
    events: [],
    nextId: { army: 1, person: 1, report: 1, event: 1 },
    status: { phase: 'playing', winner: -1, tick: -1, reason: '' },
    rng,
    tileOwner: new Int32Array(world.grid.count).fill(-1),
    landBuildings: new Map(),
    centers: new Map(),
    landmass,
    changedTiles: [],
    settlementVersion: 1,
  };

  // Places for settlements: province seats on the main land mass, plus extra spots if it has few.
  const candidates: number[] = [];
  for (const p of world.provinces) {
    if (landmass[p.seat] === mainland && world.biome[p.seat] !== Biome.Mountains) candidates.push(p.seat);
  }
  const wanted = bots + 1 + 6;
  const mainTiles: number[] = [];
  for (let i = 0; i < world.grid.count; i++) if (landmass[i] === mainland && world.biome[i] !== Biome.Mountains) mainTiles.push(i);
  for (let attempt = 0; candidates.length < wanted && attempt < 4000 && mainTiles.length; attempt++) {
    const t = mainTiles[rng.int(0, mainTiles.length)];
    if (candidates.every((c) => world.grid.distance(c, t) >= 7)) candidates.push(t);
  }

  // Starting places: spread far apart on good land. Places with little farmland
  // (frozen tundra, desert) are left to the free villages when there are enough others.
  const quality = new Map(candidates.map((c) => [c, startQuality(world, c)]));
  const food = new Map(candidates.map((c) => [c, startFood(world, c)]));
  const foodMax = Math.max(1, ...food.values());
  let fair = candidates.filter((c) => food.get(c)! >= foodMax * 0.4);
  if (fair.length < bots + 1) fair = [...candidates].sort((a, b) => food.get(b)! - food.get(a)!).slice(0, Math.max(bots + 1, fair.length));
  const qmax = Math.max(1, ...fair.map((c) => quality.get(c)!));
  const byQuality = [...fair].sort((a, b) => quality.get(b)! - quality.get(a)!);
  const starts: number[] = [byQuality[rng.int(0, Math.max(1, Math.ceil(byQuality.length / 2)))]];
  while (starts.length < bots + 1 && starts.length < fair.length) {
    let best = -1;
    let bestScore = -1;
    for (const c of fair) {
      if (starts.includes(c)) continue;
      let minDist = Infinity;
      for (const s of starts) minDist = Math.min(minDist, world.grid.distance(c, s));
      const score = minDist * (0.45 + (0.55 * quality.get(c)!) / qmax);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    starts.push(best);
  }
  // You get one of the better starts; the bots share the rest in random order.
  starts.sort((a, b) => quality.get(b)! - quality.get(a)!);
  const yours = starts.splice(rng.int(0, Math.max(1, Math.ceil(starts.length / 2))), 1);
  rng.shuffle(starts);
  starts.unshift(...yours);

  // Lords: 0 is the free folk, 1 is you, the rest are bots.
  realm.lords.push(makeLord(0, 'Free villages', NEUTRAL_COLOR, 'neutral'));
  realm.lords.push(makeLord(1, options.playerName?.trim() || 'You', PLAYER_COLOR, 'player'));
  const names = rng.shuffle([...LORD_NAMES]);
  const epithets = rng.shuffle([...EPITHETS]);
  const personalities = rng.shuffle([...PERSONALITY_KEYS]);
  for (let b = 0; b < bots; b++) {
    const lord = makeLord(b + 2, `${names[b]} ${epithets[b]}`, BOT_COLORS[b], 'bot');
    lord.personality = personalities[b % personalities.length];
    lord.ai = { target: -1, lastFound: -999, founded: 0 };
    realm.lords.push(lord);
  }

  const provinceName = (tile: number) => {
    const p = world.province[tile];
    return p >= 0 ? world.provinces[p].name : 'Newstead';
  };
  const newSettlement = (tile: number, owner: number, pop: number): Settlement => {
    const s: Settlement = {
      id: realm.settlements.length,
      name: provinceName(tile),
      tile,
      owner,
      pop,
      garrison: [0, 0, 0],
      buildings: [],
      training: [],
      tiles: [],
      founded: 0,
      starving: false,
    };
    // Two settlements can share a province name when extra spots were added.
    if (realm.settlements.some((x) => x.name === s.name)) s.name = `${s.name} ${['Minor', 'Ford', 'End', 'Cross'][realm.settlements.length % 4]}`;
    realm.settlements.push(s);
    realm.centers.set(tile, s.id);
    return s;
  };

  starts.forEach((tile, k) => {
    const lord = realm.lords[k + 1];
    const s = newSettlement(tile, lord.id, START_POP);
    s.garrison = [20, 10, 0];
    lord.capital = s.id;
    lord.res = { ...START_RESOURCES };
    claimTerritory(realm, world, s);
    const farm = bestTileFor(realm, world, s, 'farm');
    if (farm >= 0) addBuilding(realm, s, 'farm', farm, 1);
    addBuilding(realm, s, 'barracks', s.tile, 1);
  });

  for (const tile of candidates) {
    if (starts.includes(tile)) continue;
    if (starts.some((st) => world.grid.distance(st, tile) < 5)) continue;
    if (realm.tileOwner[tile] >= 0) continue;
    const pop = Math.round(rng.range(25, 75));
    const s = newSettlement(tile, 0, pop);
    const target = neutralGarrisonTarget(pop);
    s.garrison = [Math.round(target * 0.6), target - Math.round(target * 0.6), 0];
    claimTerritory(realm, world, s);
    const farm = bestTileFor(realm, world, s, 'farm');
    if (farm >= 0) addBuilding(realm, s, 'farm', farm, 1);
    if (pop > 45) {
      const house = bestTileFor(realm, world, s, 'houses');
      if (house >= 0) addBuilding(realm, s, 'houses', house, 1);
    }
    if (rng.chance(0.35)) addBuilding(realm, s, 'palisade', s.tile, 1);
  }

  const capital = realm.settlements[realm.lords[1].capital];
  addEvent(
    realm,
    0,
    'info',
    realm.settings.peaceDays > 0
      ? `You rule ${capital.name}. The lords keep the peace for ${realm.settings.peaceDays} days, but free villages can be taken at any time.`
      : `You rule ${capital.name}. There is no peace: any lord may attack from the start.`,
    [1],
    capital.tile,
  );
  return realm;
}
