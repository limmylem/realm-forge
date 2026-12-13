import { BIOMES } from '../../content/biomes';
import { BUILDING_KEYS, buildingCost, buildingHours, buildingInfo, landRequirement, landSuitability, type BuildingKey } from '../../content/buildings';
import { PROFESSIONS, hireFee } from '../../content/people';
import { canAfford, formatCost, missingFor, pay, scaleCost } from '../../content/resources';
import { FOUND_COST, FOUND_MAX_DISTANCE, FOUND_MIN_POP, MARKET_BUY_PRICE, MARKET_SELL_PRICE, SETTLEMENT_SIZES, SETTLERS, TRADE_LOT, sizeIndexForPop, storageCap } from '../../content/settlements';
import { COMPANY, MIN_POP_LEFT, UNITS, UNIT_KEYS, troopCount, type Troops, type UnitKey } from '../../content/units';
import type { World } from '../world/world';
import { maxLevelFor } from './economy';
import { foundProblem, hostile, inPeace, stationArmy } from './military';
import { findPath } from './path';
import { armyById, personById, settlementAt, type Army, type RealmState, type Settlement } from './state';

/** Commands that change the realms. The player and the bots both use these, with the same rules. */
export type RealmCommand =
  | { type: 'build'; lord: number; settlement: number; building: BuildingKey; tile: number }
  | { type: 'upgrade'; lord: number; settlement: number; building: BuildingKey; tile: number }
  | { type: 'recruit'; lord: number; settlement: number; unit: UnitKey; companies: number }
  | { type: 'formArmy'; lord: number; settlement: number; troops: Troops }
  | { type: 'moveArmy'; lord: number; army: number; target: number; station?: boolean }
  | { type: 'stopArmy'; lord: number; army: number }
  | { type: 'stationArmy'; lord: number; army: number }
  | { type: 'dropTroops'; lord: number; army: number; troops: Troops }
  | { type: 'mergeArmies'; lord: number; army: number; into: number }
  | { type: 'found'; lord: number; settlement: number; target: number }
  | { type: 'hire'; lord: number; person: number }
  | { type: 'assign'; lord: number; person: number; post: { kind: 'settlement' | 'army'; id: number } | null }
  | { type: 'dismiss'; lord: number; person: number }
  | { type: 'trade'; lord: number; resource: 'food' | 'wood' | 'stone'; lots: number };

export type CommandResult = { ok: true; id?: number } | { ok: false; reason: string };

const REALM_COMMANDS = new Set(['build', 'upgrade', 'recruit', 'formArmy', 'moveArmy', 'stopArmy', 'stationArmy', 'dropTroops', 'mergeArmies', 'found', 'hire', 'assign', 'dismiss', 'trade']);

export function isRealmCommand(c: { type: string }): c is RealmCommand {
  return REALM_COMMANDS.has(c.type);
}

const fail = (reason: string): CommandResult => ({ ok: false, reason });

function ownSettlement(realm: RealmState, lord: number, id: number): Settlement | string {
  const s = realm.settlements[id];
  if (!s) return 'That settlement does not exist.';
  if (s.owner !== lord) return `${s.name} is not yours.`;
  return s;
}

function ownArmy(realm: RealmState, lord: number, id: number): Army | string {
  const a = armyById(realm, id);
  if (!a) return 'That army no longer exists.';
  if (a.owner !== lord) return 'That army is not yours.';
  return a;
}

/** Why a building cannot be built (or null if it can), without paying anything. */
export function buildProblem(realm: RealmState, world: World, s: Settlement, key: BuildingKey, tile: number): string | null {
  if (!BUILDING_KEYS.includes(key)) return 'Unknown building.';
  const info = buildingInfo(key);
  const size = sizeIndexForPop(s.pop);
  if (size < info.minSize) return `${info.name} needs a ${SETTLEMENT_SIZES[info.minSize].name.toLowerCase()} or larger.`;
  if (info.site === 'town') {
    if (tile !== s.tile) return `${info.name} is built in the settlement itself.`;
    if (s.buildings.some((b) => b.type === key)) return `${s.name} already has a ${info.name.toLowerCase()}.`;
    const used = s.buildings.filter((b) => buildingInfo(b.type).site === 'town').length;
    const slots = SETTLEMENT_SIZES[size].townSlots;
    if (used >= slots) return `All ${slots} town slots of ${s.name} are used. It gets more as it grows.`;
  } else {
    if (key === 'houses') {
      const houses = s.buildings.filter((b) => b.type === 'houses').length;
      const cap = SETTLEMENT_SIZES[size].houses;
      if (houses >= cap) {
        return `A ${SETTLEMENT_SIZES[size].name.toLowerCase()} has room for ${cap} houses, and ${s.name} has them all. Upgrade them, or let it grow for more.`;
      }
    }
    if (realm.tileOwner[tile] !== s.id) return `That tile is not part of ${s.name}'s land.`;
    if (tile === s.tile) return 'The settlement itself stands there. Choose another tile of its land.';
    if (realm.landBuildings.has(tile)) return 'Something is already built on that tile.';
    if (landSuitability(key, world.biome[tile], world.deposit[tile]) <= 0) {
      return `${info.name} cannot go on ${BIOMES[world.biome[tile]].name.toLowerCase()}. ${landRequirement(key)}`;
    }
  }
  return null;
}

/** Applies one command if the rules allow it. */
export function applyRealmCommand(realm: RealmState, world: World, tick: number, c: RealmCommand): CommandResult {
  const lord = realm.lords[c.lord];
  if (!lord || !lord.alive) return fail('That lord is no longer in the game.');

  switch (c.type) {
    case 'build': {
      const s = ownSettlement(realm, c.lord, c.settlement);
      if (typeof s === 'string') return fail(s);
      const problem = buildProblem(realm, world, s, c.building, c.tile);
      if (problem) return fail(problem);
      const cost = buildingCost(c.building, 1);
      if (!canAfford(lord.res, cost)) return fail(`Not enough to build: you need ${missingFor(lord.res, cost)}.`);
      pay(lord.res, cost);
      const slot = { type: c.building, tile: c.tile, level: 0, work: buildingHours(c.building, 1) };
      s.buildings.push(slot);
      if (c.tile !== s.tile) {
        realm.landBuildings.set(c.tile, { settlement: s.id, slot });
        realm.changedTiles.push(c.tile);
      }
      return { ok: true };
    }

    case 'upgrade': {
      const s = ownSettlement(realm, c.lord, c.settlement);
      if (typeof s === 'string') return fail(s);
      const slot = s.buildings.find((b) => b.type === c.building && b.tile === c.tile);
      if (!slot) return fail('That building is not there.');
      if (slot.work > 0) return fail('Work on it is already under way.');
      const max = maxLevelFor(sizeIndexForPop(s.pop));
      if (slot.level >= max) {
        return fail(slot.level >= 3 ? 'It is already at the highest level.' : `${s.name} must grow before this can reach level ${slot.level + 1}.`);
      }
      const cost = buildingCost(c.building, slot.level + 1);
      if (!canAfford(lord.res, cost)) return fail(`Not enough to upgrade: you need ${missingFor(lord.res, cost)}.`);
      pay(lord.res, cost);
      slot.work = buildingHours(c.building, slot.level + 1);
      return { ok: true };
    }

    case 'recruit': {
      const s = ownSettlement(realm, c.lord, c.settlement);
      if (typeof s === 'string') return fail(s);
      const k = UNIT_KEYS.indexOf(c.unit);
      if (k < 0) return fail('Unknown unit.');
      const unit = UNITS[k];
      const companies = Math.floor(c.companies);
      if (companies < 1 || companies > 5) return fail('Recruit between 1 and 5 companies at a time.');
      if (!s.buildings.some((b) => b.type === unit.building && b.level > 0)) {
        return fail(`${unit.name} are trained at a ${buildingInfo(unit.building).name.toLowerCase()}, and ${s.name} has none yet.`);
      }
      if (s.training.length >= 5) return fail('The training queue is full.');
      const people = companies * COMPANY;
      if (s.pop - people < MIN_POP_LEFT) return fail(`${s.name} does not have ${people} people to spare.`);
      const cost = scaleCost(unit.cost, companies);
      if (!canAfford(lord.res, cost)) return fail(`Not enough to recruit: you need ${missingFor(lord.res, cost)}.`);
      pay(lord.res, cost);
      s.pop -= people;
      s.training.push({ unit: k, companies, hours: unit.trainHours * companies });
      return { ok: true };
    }

    case 'formArmy': {
      const s = ownSettlement(realm, c.lord, c.settlement);
      if (typeof s === 'string') return fail(s);
      const t = c.troops.map((x) => Math.max(0, Math.floor(x))) as Troops;
      if (troopCount(t) <= 0) return fail('Choose some soldiers for the army.');
      for (let k = 0; k < 3; k++) if (t[k] > s.garrison[k]) return fail(`${s.name} does not have that many ${UNITS[k].plural}.`);
      for (let k = 0; k < 3; k++) s.garrison[k] -= t[k];
      const army: Army = { id: realm.nextId.army++, owner: c.lord, tile: s.tile, from: s.tile, troops: t, path: [], progress: 0, station: false, settlers: 0, home: s.id };
      realm.armies.push(army);
      return { ok: true, id: army.id };
    }

    case 'moveArmy': {
      const a = ownArmy(realm, c.lord, c.army);
      if (typeof a === 'string') return fail(a);
      if (a.settlers > 0) return fail('Settlers go where they were sent.');
      const target = c.target;
      if (target < 0 || target >= world.grid.count || BIOMES[world.biome[target]].water) return fail('Armies cannot go onto water yet.');
      const dest = settlementAt(realm, target);
      if (dest && dest.owner !== c.lord && !hostile(realm, c.lord, dest.owner, tick)) {
        return fail(`The peace holds until day ${realm.settings.peaceDays + 1}. You cannot attack ${dest.name} before then.`);
      }
      if (target === a.tile) {
        a.path = [];
        if (dest && dest.owner === c.lord && (c.station ?? true)) stationArmy(realm, a, dest);
        return { ok: true };
      }
      const path = findPath(world, a.tile, target);
      if (!path) return fail('There is no land route there.');
      a.path = path;
      a.progress = Math.min(a.progress, 0.5);
      a.station = c.station ?? (dest !== null && dest.owner === c.lord);
      return { ok: true };
    }

    case 'stopArmy': {
      const a = ownArmy(realm, c.lord, c.army);
      if (typeof a === 'string') return fail(a);
      if (a.settlers > 0) return fail('Settlers go where they were sent.');
      a.path = [];
      return { ok: true };
    }

    case 'stationArmy': {
      const a = ownArmy(realm, c.lord, c.army);
      if (typeof a === 'string') return fail(a);
      const s = settlementAt(realm, a.tile);
      if (!s || s.owner !== c.lord || a.settlers > 0) return fail('The army must stand in one of your settlements.');
      stationArmy(realm, a, s);
      return { ok: true };
    }

    case 'dropTroops': {
      const a = ownArmy(realm, c.lord, c.army);
      if (typeof a === 'string') return fail(a);
      const s = settlementAt(realm, a.tile);
      if (!s || s.owner !== c.lord || a.settlers > 0) return fail('The army must stand in one of your settlements.');
      const t = c.troops.map((x) => Math.max(0, Math.floor(x))) as Troops;
      for (let k = 0; k < 3; k++) if (t[k] > a.troops[k]) return fail(`The army does not have that many ${UNITS[k].plural}.`);
      if (troopCount(t) <= 0) return fail('Choose some soldiers to leave behind.');
      if (troopCount(t) >= troopCount(a.troops)) {
        stationArmy(realm, a, s);
        return { ok: true };
      }
      for (let k = 0; k < 3; k++) {
        a.troops[k] -= t[k];
        s.garrison[k] += t[k];
      }
      return { ok: true };
    }

    case 'mergeArmies': {
      const a = ownArmy(realm, c.lord, c.army);
      if (typeof a === 'string') return fail(a);
      const b = ownArmy(realm, c.lord, c.into);
      if (typeof b === 'string') return fail(b);
      if (a === b || a.tile !== b.tile) return fail('Armies must stand on the same tile to join.');
      if (a.settlers > 0 || b.settlers > 0) return fail('Settlers cannot join an army.');
      for (let k = 0; k < 3; k++) b.troops[k] += a.troops[k];
      realm.armies = realm.armies.filter((x) => x !== a);
      for (const p of realm.people) {
        if (p.post?.kind === 'army' && p.post.id === a.id) p.post = realm.people.some((q) => q.post?.kind === 'army' && q.post.id === b.id) ? null : { kind: 'army', id: b.id };
      }
      return { ok: true, id: b.id };
    }

    case 'found': {
      const s = ownSettlement(realm, c.lord, c.settlement);
      if (typeof s === 'string') return fail(s);
      if (s.pop < FOUND_MIN_POP) return fail(`${s.name} needs ${FOUND_MIN_POP} people before it can send ${SETTLERS} settlers.`);
      const problem = foundProblem(realm, world, c.lord, c.target);
      if (problem) return fail(problem);
      if (world.grid.distance(s.tile, c.target) > FOUND_MAX_DISTANCE) return fail(`Too far: settlers travel at most ${FOUND_MAX_DISTANCE} tiles from ${s.name}.`);
      if (!canAfford(lord.res, FOUND_COST)) return fail(`Settlers need ${formatCost(FOUND_COST)}; you need ${missingFor(lord.res, FOUND_COST)}.`);
      const path = findPath(world, s.tile, c.target);
      if (!path) return fail('There is no land route there.');
      pay(lord.res, FOUND_COST);
      s.pop -= SETTLERS;
      const army: Army = { id: realm.nextId.army++, owner: c.lord, tile: s.tile, from: s.tile, troops: [0, 0, 0], path, progress: 0, station: false, settlers: SETTLERS, home: s.id };
      realm.armies.push(army);
      return { ok: true, id: army.id };
    }

    case 'hire': {
      const p = personById(realm, c.person);
      if (!p || p.owner !== c.lord || p.hired) return fail('That person is no longer looking for work.');
      const fee = hireFee(p.wage);
      if (lord.res.gold < fee) return fail(`Hiring ${p.name} costs ${fee} gold up front.`);
      lord.res.gold -= fee;
      p.hired = true;
      return { ok: true };
    }

    case 'assign': {
      const p = personById(realm, c.person);
      if (!p || p.owner !== c.lord || !p.hired) return fail('That person is not in your service.');
      if (c.post === null) {
        p.post = null;
        return { ok: true };
      }
      const info = PROFESSIONS[p.profession];
      if (info.place !== c.post.kind) return fail(`A ${info.name.toLowerCase()} works in ${info.place === 'army' ? 'an army' : 'a settlement'}.`);
      if (c.post.kind === 'settlement') {
        const s = ownSettlement(realm, c.lord, c.post.id);
        if (typeof s === 'string') return fail(s);
      } else {
        const a = ownArmy(realm, c.lord, c.post.id);
        if (typeof a === 'string') return fail(a);
        if (a.settlers > 0) return fail('Settlers have no need of a commander.');
      }
      // One of each profession per place: the newcomer replaces whoever held the post.
      for (const q of realm.people) {
        if (q !== p && q.hired && q.owner === c.lord && q.profession === p.profession && q.post?.kind === c.post.kind && q.post.id === c.post.id) q.post = null;
      }
      p.post = { kind: c.post.kind, id: c.post.id };
      return { ok: true };
    }

    case 'trade': {
      if (!['food', 'wood', 'stone'].includes(c.resource)) return fail('Only food, wood and stone are traded.');
      const lots = Math.trunc(c.lots);
      if (lots === 0 || Math.abs(lots) > 20) return fail('Trade between 1 and 20 lots at a time.');
      const hasMarket = realm.settlements.some((s) => s.owner === c.lord && s.buildings.some((b) => b.type === 'market' && b.level > 0));
      if (!hasMarket) return fail('You need a finished market to trade.');
      const units = Math.abs(lots) * TRADE_LOT;
      if (lots > 0) {
        const price = Math.round(units * MARKET_BUY_PRICE);
        if (lord.res.gold < price) return fail(`Buying ${units} ${c.resource} costs ${price} gold.`);
        const cap = storageCap(realm.settlements.filter((s) => s.owner === c.lord).length);
        if (lord.res[c.resource] + units > cap) return fail(`Your stores hold at most ${cap} ${c.resource}.`);
        lord.res.gold -= price;
        lord.res[c.resource] += units;
      } else {
        if (lord.res[c.resource] < units) return fail(`You do not have ${units} ${c.resource} to sell.`);
        lord.res[c.resource] -= units;
        lord.res.gold += Math.round(units * MARKET_SELL_PRICE);
      }
      return { ok: true };
    }

    case 'dismiss': {
      const p = personById(realm, c.person);
      if (!p || p.owner !== c.lord || !p.hired) return fail('That person is not in your service.');
      realm.people = realm.people.filter((x) => x !== p);
      return { ok: true };
    }
  }
}

export { inPeace };
