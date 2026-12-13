import { BIOMES, Biome } from '../../content/biomes';
import { MAX_BUILDING_LEVEL, buildingCost, buildingInfo, landSuitability, type BuildingKey } from '../../content/buildings';
import { PERSONALITIES, type PersonalityInfo } from '../../content/lords';
import { PROFESSIONS, hireFee } from '../../content/people';
import { canAfford, type Cost } from '../../content/resources';
import { FOUND_COST, FOUND_MAX_DISTANCE, FOUND_MIN_POP, SETTLEMENT_SIZES, sizeIndexForPop, storageCap } from '../../content/settlements';
import { COMPANY, MIN_POP_LEFT, UNITS, UNIT_KEYS, troopCount, troopStrength, type Troops } from '../../content/units';
import type { World } from '../world/world';
import { applyRealmCommand, type RealmCommand } from '../realm/commands';
import { housingOf, lordLedger, maxLevelFor, settlementEconomy, soldiersOf } from '../realm/economy';
import { defenseStrength, foundProblem, hostile, inPeace } from '../realm/military';
import { findPath } from '../realm/path';
import { bestTileFor } from '../realm/setup';
import { settlementAt, type Army, type Lord, type RealmState, type Settlement } from '../realm/state';

/**
 * A basic bot lord (Phase 1). Once a day it looks after its economy, hires
 * staff, recruits, sends settlers and picks a target to attack. It acts only
 * through the same commands as the player, so it follows the same rules and
 * pays the same costs. Phase 5 replaces this with goal-based AI in a worker.
 */

interface Ctx {
  realm: RealmState;
  world: World;
  tick: number;
  lord: Lord;
  plan: PersonalityInfo;
  mine: Settlement[];
}

function act(ctx: Ctx, cmd: RealmCommand): boolean {
  return applyRealmCommand(ctx.realm, ctx.world, ctx.tick, cmd).ok;
}

/** Gold kept back for emergencies. */
function reserve(ctx: Ctx): number {
  return 40 + ctx.mine.length * 15;
}

function affordable(ctx: Ctx, cost: Cost, keepGold = reserve(ctx)): boolean {
  const r = ctx.lord.res;
  return canAfford({ ...r, gold: r.gold - keepGold }, cost);
}

export function thinkBot(realm: RealmState, world: World, tick: number, lord: Lord): void {
  if (!lord.personality || !lord.ai) return;
  const mine = realm.settlements.filter((s) => s.owner === lord.id);
  if (!mine.length) return;
  const ctx: Ctx = { realm, world, tick, lord, plan: PERSONALITIES[lord.personality], mine };
  economy(ctx);
  hiring(ctx);
  recruiting(ctx);
  expansion(ctx);
  warfare(ctx);
}

// ---------- economy ----------

function trade(ctx: Ctx): void {
  const { realm, lord } = ctx;
  const cap = storageCap(ctx.mine.length);
  for (const r of ['wood', 'stone', 'food'] as const) {
    if (lord.res[r] < 50 && lord.res.gold > 260) act(ctx, { type: 'trade', lord: lord.id, resource: r, lots: Math.min(6, Math.floor((lord.res.gold - 200) / 15)) });
    else if (lord.res[r] > cap * 0.95) act(ctx, { type: 'trade', lord: lord.id, resource: r, lots: -5 });
  }
  void realm;
}

function economy(ctx: Ctx): void {
  const { realm, world, lord } = ctx;
  trade(ctx);
  const ledger = lordLedger(realm, world, lord.id);
  const net = {
    food: ledger.income.food - ledger.spending.food,
    wood: ledger.income.wood - ledger.spending.wood,
    stone: ledger.income.stone - ledger.spending.stone,
    gold: ledger.income.gold - ledger.spending.gold,
  };
  const soldiers = soldiersOf(realm, lord.id).count;
  const sorted = [...ctx.mine].sort((a, b) => b.pop - a.pop);
  for (const s of sorted) {
    const size = sizeIndexForPop(s.pop);
    const busy = s.buildings.filter((b) => b.work > 0).length;
    if (busy >= SETTLEMENT_SIZES[size].crews) continue;
    const e = settlementEconomy(realm, world, s);
    const wants: BuildingKey[] = [];
    const crowded = s.pop >= housingOf(s) - 6;
    // Without workers a new workplace adds nothing: grow first.
    const shortHanded = e.staffing < 0.8;
    if (crowded || shortHanded) wants.push('houses');
    if (net.food < 1 || (lord.res.food < 120 && net.food < 4 + soldiers * 0.02)) {
      if (!shortHanded || net.food < 0) wants.push('farm');
    }
    if (!shortHanded) {
      if (net.wood < 2 + ctx.mine.length * 1.5 || lord.res.wood < 60) wants.push('lumber');
      if (net.stone < 1 + ctx.mine.length * 0.5 || lord.res.stone < 30) wants.push('quarry');
    }
    const town = nextTownBuilding(ctx, s);
    if (lord.res.gold > 400 && !ctx.mine.some((x) => x.buildings.some((b) => b.type === 'market')) && !s.buildings.some((b) => b.type === 'market')) wants.unshift('market');
    if (town) wants.push(town);
    let done = false;
    for (const key of wants) {
      if (tryBuild(ctx, s, key)) {
        done = true;
        if (key === 'farm') net.food += 5;
        if (key === 'lumber') net.wood += 4;
        if (key === 'quarry') net.stone += 3;
        break;
      }
    }
    if (!done && lord.res.gold > 250 && lord.res.wood > 150) upgradeSomething(ctx, s, net.food < 6);
  }
}

function nextTownBuilding(ctx: Ctx, s: Settlement): BuildingKey | null {
  const size = sizeIndexForPop(s.pop);
  const used = s.buildings.filter((b) => buildingInfo(b.type).site === 'town').length;
  if (used >= SETTLEMENT_SIZES[size].townSlots) return null;
  for (const key of ctx.plan.townPlan as readonly BuildingKey[]) {
    if (s.buildings.some((b) => b.type === key)) continue;
    if (buildingInfo(key).minSize > size) continue;
    // Small outposts only need walls and a barracks.
    if (s.id !== ctx.lord.capital && size === 0 && key !== 'palisade' && key !== 'barracks') continue;
    return key;
  }
  return null;
}

function tryBuild(ctx: Ctx, s: Settlement, key: BuildingKey): boolean {
  const info = buildingInfo(key);
  const cost = buildingCost(key, 1);
  const keep = key === 'farm' ? 0 : reserve(ctx);
  if (!affordable(ctx, cost, keep)) return false;
  const tile = info.site === 'town' ? s.tile : bestTileFor(ctx.realm, ctx.world, s, key);
  if (tile < 0) return false;
  return act(ctx, { type: 'build', lord: ctx.lord.id, settlement: s.id, building: key, tile });
}

function upgradeSomething(ctx: Ctx, s: Settlement, foodFirst: boolean): void {
  const max = maxLevelFor(sizeIndexForPop(s.pop));
  const order: BuildingKey[] = foodFirst
    ? ['farm', 'houses', 'market', 'lumber', 'barracks', 'palisade', 'quarry']
    : ['houses', 'market', 'farm', 'palisade', 'lumber', 'barracks', 'range', 'quarry', 'stables', 'tavern'];
  for (const key of order) {
    const slot = s.buildings.filter((b) => b.type === key && b.work === 0 && b.level > 0 && b.level < Math.min(max, MAX_BUILDING_LEVEL)).sort((a, b) => a.level - b.level)[0];
    if (!slot) continue;
    if (!affordable(ctx, buildingCost(key, slot.level + 1))) continue;
    if (act(ctx, { type: 'upgrade', lord: ctx.lord.id, settlement: s.id, building: key, tile: slot.tile })) return;
  }
}

// ---------- staff ----------

function hiring(ctx: Ctx): void {
  const { realm, lord } = ctx;
  const staff = realm.people.filter((p) => p.owner === lord.id && p.hired);
  // Put idle staff to work.
  for (const p of staff) {
    if (p.post) continue;
    const place = PROFESSIONS[p.profession].place;
    if (place === 'army') {
      const army = realm.armies
        .filter((a) => a.owner === lord.id && a.settlers === 0 && !staff.some((q) => q.post?.kind === 'army' && q.post.id === a.id))
        .sort((a, b) => troopCount(b.troops) - troopCount(a.troops))[0];
      if (army) act(ctx, { type: 'assign', lord: lord.id, person: p.id, post: { kind: 'army', id: army.id } });
    } else {
      const s = [...ctx.mine]
        .filter((x) => !staff.some((q) => q.profession === p.profession && q.post?.kind === 'settlement' && q.post.id === x.id))
        .sort((a, b) => b.pop - a.pop)[0];
      if (s) act(ctx, { type: 'assign', lord: lord.id, person: p.id, post: { kind: 'settlement', id: s.id } });
    }
  }
  if (lord.res.gold < 220 || staff.length >= 2 + ctx.mine.length * 2) return;
  const candidates = realm.people.filter((p) => p.owner === lord.id && !p.hired).sort((a, b) => b.skill - a.skill);
  const has = (k: string) => staff.filter((p) => p.profession === k).length;
  const want = (k: string) => {
    if (k === 'commander') return has(k) < 1 + Math.floor(ctx.mine.length / 3);
    return has(k) < Math.ceil(ctx.mine.length / 2);
  };
  const pick = candidates.find((p) => want(p.profession) && p.skill >= 2 && hireFee(p.wage) < lord.res.gold - reserve(ctx));
  if (pick) act(ctx, { type: 'hire', lord: lord.id, person: pick.id });
}

// ---------- recruiting ----------

function threatNear(ctx: Ctx, s: Settlement, radius: number): number {
  let threat = 0;
  for (const a of ctx.realm.armies) {
    if (a.owner === ctx.lord.id || a.settlers > 0) continue;
    if (!hostile(ctx.realm, ctx.lord.id, a.owner, ctx.tick)) continue;
    if (ctx.world.grid.distance(a.tile, s.tile) <= radius) threat += troopStrength(a.troops);
  }
  return threat;
}

function recruiting(ctx: Ctx): void {
  const { realm, world, lord, plan } = ctx;
  const totalPop = ctx.mine.reduce((n, s) => n + s.pop, 0);
  const soldiers = soldiersOf(realm, lord.id).count;
  const threatened = ctx.mine.some((s) => threatNear(ctx, s, 8) > 0);
  const target = 25 + totalPop * plan.armyShare * (threatened ? 1.4 : 1);
  if (soldiers >= target) return;
  const ledger = lordLedger(realm, world, lord.id);
  if (ledger.income.food - ledger.spending.food < -1 && lord.res.food < 60) return;
  let orders = 0;
  const sorted = [...ctx.mine].sort((a, b) => b.pop - a.pop);
  for (const s of sorted) {
    if (orders >= 2 || s.training.length >= 2) continue;
    const choices: number[] = [];
    const weights: number[] = [];
    UNITS.forEach((u, k) => {
      if (s.buildings.some((b) => b.type === u.building && b.level > 0)) {
        choices.push(k);
        weights.push(plan.mix[k]);
      }
    });
    if (!choices.length) continue;
    const k = choices[realm.rng.weightedIndex(weights)];
    const companies = Math.max(1, Math.min(3, Math.floor((s.pop - MIN_POP_LEFT - 10) / COMPANY)));
    if (s.pop - companies * COMPANY < MIN_POP_LEFT + 10) continue;
    const unit = UNITS[k];
    const cost: Cost = {};
    for (const [r, v] of Object.entries(unit.cost)) cost[r as keyof Cost] = (v ?? 0) * companies;
    if (!affordable(ctx, cost)) continue;
    if (act(ctx, { type: 'recruit', lord: lord.id, settlement: s.id, unit: UNIT_KEYS[k], companies })) orders++;
  }
}

// ---------- expansion ----------

function siteScore(world: World, tile: number): number {
  let score = 0;
  let wood = 0;
  const seen = new Set([tile]);
  let frontier = [tile];
  for (let d = 0; d < 2; d++) {
    const next: number[] = [];
    for (const c of frontier) {
      for (let k = 0; k < 6; k++) {
        const nb = world.grid.neighbors[c * 6 + k];
        if (nb < 0 || seen.has(nb)) continue;
        seen.add(nb);
        if (BIOMES[world.biome[nb]].water) continue;
        score += world.fertility[nb] / 100;
        if (landSuitability('lumber', world.biome[nb], 0) >= 0.6) wood++;
        next.push(nb);
      }
    }
    frontier = next;
  }
  return score + Math.min(wood, 4) * 0.6 + world.fertility[tile] / 200;
}

function expansion(ctx: Ctx): void {
  const { realm, world, lord, plan, tick } = ctx;
  const ai = lord.ai!;
  const day = Math.floor(tick / 24);
  if (ai.founded >= plan.foundLimit || day - ai.lastFound < 10) return;
  if (realm.armies.some((a) => a.owner === lord.id && a.settlers > 0)) return;
  if (!affordable(ctx, FOUND_COST, reserve(ctx) + 40)) return;
  const source = [...ctx.mine].filter((s) => s.pop >= FOUND_MIN_POP + 8).sort((a, b) => b.pop - a.pop)[0];
  if (!source) return;
  let best = -1;
  let bestScore = -Infinity;
  const seen = new Set([source.tile]);
  let frontier = [source.tile];
  for (let d = 1; d <= Math.min(9, FOUND_MAX_DISTANCE); d++) {
    const next: number[] = [];
    for (const c of frontier) {
      for (let k = 0; k < 6; k++) {
        const nb = world.grid.neighbors[c * 6 + k];
        if (nb < 0 || seen.has(nb)) continue;
        seen.add(nb);
        if (BIOMES[world.biome[nb]].water) continue;
        next.push(nb);
        if (d < 5 || world.biome[nb] === Biome.Mountains) continue;
        if (realm.tileOwner[nb] >= 0) continue;
        const score = siteScore(world, nb) - d * 0.25;
        if (score > bestScore && !foundProblem(realm, world, lord.id, nb)) {
          bestScore = score;
          best = nb;
        }
      }
    }
    frontier = next;
  }
  if (best < 0) return;
  if (act(ctx, { type: 'found', lord: lord.id, settlement: source.id, target: best })) ai.lastFound = day;
}

// ---------- war ----------

/** Soldiers a settlement keeps at home. */
function homeGuard(ctx: Ctx, s: Settlement): number {
  const base = s.id === ctx.lord.capital ? 20 : 12;
  return Math.max(base, Math.round(troopCount(s.garrison) * (s.id === ctx.lord.capital ? 0.35 : 0.25)));
}

function spareTroops(ctx: Ctx, s: Settlement): Troops {
  const keep = homeGuard(ctx, s);
  const total = troopCount(s.garrison);
  if (total <= keep) return [0, 0, 0];
  const share = (total - keep) / total;
  return s.garrison.map((x) => Math.floor(x * share)) as Troops;
}

function warfare(ctx: Ctx): void {
  const { realm, world, lord, tick, plan } = ctx;
  const ai = lord.ai!;
  const armies = realm.armies.filter((a) => a.owner === lord.id && a.settlers === 0);

  // Garrison newly taken settlements.
  for (const a of armies) {
    if (a.path.length) continue;
    const s = settlementAt(realm, a.tile);
    if (!s || s.owner !== lord.id) continue;
    const need = Math.max(0, 16 - troopCount(s.garrison));
    if (need > 0 && troopCount(a.troops) > need) {
      const share = need / troopCount(a.troops);
      act(ctx, { type: 'dropTroops', lord: lord.id, army: a.id, troops: a.troops.map((x) => Math.floor(x * share)) as Troops });
    }
  }

  // Defend: call idle armies home when an enemy army closes in.
  for (const s of ctx.mine) {
    const threat = threatNear(ctx, s, 5);
    if (threat > 0 && threat > defenseStrength(realm, world, s)) {
      for (const a of armies) {
        if (a.path.length && !a.station) continue;
        if (world.grid.distance(a.tile, s.tile) <= 12 && a.tile !== s.tile) act(ctx, { type: 'moveArmy', lord: lord.id, army: a.id, target: s.tile, station: true });
      }
      ai.target = -1;
      return;
    }
  }

  // One campaign at a time.
  const marching = armies.filter((a) => a.path.length > 0 && !a.station);
  if (marching.length) return;
  if (ai.target >= 0) {
    const t = realm.settlements[ai.target];
    if (!t || t.owner === lord.id) ai.target = -1;
  }

  const peace = inPeace(realm, tick);
  const myMass = new Set(ctx.mine.map((s) => realm.landmass[s.tile]));
  let best: Settlement | null = null;
  let bestScore = 0;
  for (const t of realm.settlements) {
    if (t.owner === lord.id || !myMass.has(realm.landmass[t.tile])) continue;
    if (!hostile(realm, lord.id, t.owner, tick)) continue;
    let dist = Infinity;
    for (const s of ctx.mine) dist = Math.min(dist, world.grid.distance(s.tile, t.tile));
    if (dist > 28) continue;
    const def = defenseStrength(realm, world, t);
    const owner = realm.lords[t.owner];
    let value = 60 + t.pop;
    if (owner.kind !== 'neutral') {
      value *= lord.personality === 'conqueror' ? 1.4 : lord.personality === 'builder' ? 0.8 : 1.1;
      if (owner.capital === t.id) value += 60;
    }
    const score = value / (def + 8) / (1 + dist / 8);
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  if (!best) return;
  const needed = defenseStrength(realm, world, best) * plan.attackRatio + 6;
  void peace;

  // An idle army strong enough on its own goes straight there.
  const idle = armies.filter((a) => a.path.length === 0).sort((a, b) => troopStrength(b.troops) - troopStrength(a.troops));
  for (const a of idle) {
    if (troopStrength(a.troops) >= needed && findPath(world, a.tile, best.tile)) {
      if (act(ctx, { type: 'moveArmy', lord: lord.id, army: a.id, target: best.tile, station: false })) {
        ai.target = best.id;
        return;
      }
    }
  }

  // Otherwise gather spare soldiers at the settlement nearest the target.
  const staging = [...ctx.mine].sort((a, b) => world.grid.distance(a.tile, best!.tile) - world.grid.distance(b.tile, best!.tile))[0];
  let available = troopStrength(spareTroops(ctx, staging));
  for (const s of ctx.mine) if (s !== staging) available += troopStrength(spareTroops(ctx, s));
  for (const a of idle) available += troopStrength(a.troops);
  if (available < needed) return;

  const stagingSpare = spareTroops(ctx, staging);
  const atStaging = idle.filter((a) => a.tile === staging.tile);
  let here = troopStrength(stagingSpare);
  for (const a of atStaging) here += troopStrength(a.troops);
  if (here >= needed) {
    let armyId = -1;
    if (troopCount(stagingSpare) > 0) {
      const res = applyRealmCommand(realm, world, tick, { type: 'formArmy', lord: lord.id, settlement: staging.id, troops: stagingSpare });
      if (res.ok && res.id !== undefined) armyId = res.id;
    }
    for (const a of atStaging) {
      if (armyId < 0) armyId = a.id;
      else if (a.id !== armyId) act(ctx, { type: 'mergeArmies', lord: lord.id, army: a.id, into: armyId });
    }
    if (armyId >= 0 && act(ctx, { type: 'moveArmy', lord: lord.id, army: armyId, target: best.tile, station: false })) {
      ai.target = best.id;
      // Give the army a commander if one is free.
      const free = realm.people.find((p) => p.owner === lord.id && p.hired && p.profession === 'commander' && !p.post);
      if (free) act(ctx, { type: 'assign', lord: lord.id, person: free.id, post: { kind: 'army', id: armyId } });
    }
    return;
  }

  // Send spare soldiers from other settlements, and idle armies, to the staging settlement.
  for (const s of ctx.mine) {
    if (s === staging) continue;
    const spare = spareTroops(ctx, s);
    if (troopCount(spare) < 10) continue;
    const res = applyRealmCommand(realm, world, tick, { type: 'formArmy', lord: lord.id, settlement: s.id, troops: spare });
    if (res.ok && res.id !== undefined) act(ctx, { type: 'moveArmy', lord: lord.id, army: res.id, target: staging.tile, station: true });
  }
  for (const a of idle) {
    if (a.tile !== staging.tile) act(ctx, { type: 'moveArmy', lord: lord.id, army: a.id, target: staging.tile, station: true });
  }
}

export type { Army };
