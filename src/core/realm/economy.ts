import {
  HOUSES_ROOM,
  LUMBER_WOOD,
  MARKET_GOLD,
  MARKET_TAX,
  MAX_BUILDING_LEVEL,
  QUARRY_STONE,
  buildingInfo,
  farmYield,
  landSuitability,
  quarryDeposit,
} from '../../content/buildings';
import { CENTER_HOUSING, CENTER_YIELD, PERSON_FOOD, SETTLEMENT_SIZES, TAX_PER_PERSON, WORKFORCE_SHARE, sizeIndexForPop, storageCap } from '../../content/settlements';
import { RESOURCE_KEYS, emptyResources, type Resources } from '../../content/resources';
import { COMPANY, SOLDIER_FOOD, UNITS, troopCount } from '../../content/units';
import type { World } from '../world/world';
import { addEvent } from './events';
import { staffSkill } from './people';
import type { DayLedger, Lord, RealmState, Settlement } from './state';
import { claimTerritory } from './territory';

/** Extra food and gold a lord's own estate around the capital yields each day. */
export const CAPITAL_BONUS = { food: 3, gold: 4 };

export interface SettlementEconomy {
  size: number;
  housing: number;
  workforce: number;
  jobs: number;
  /** Share of jobs filled, 0 to 1. Every building works at this rate. */
  staffing: number;
  /** Food, wood, stone and gold made per day (gold includes taxes). */
  produced: Resources;
  tax: number;
  /** Food eaten by the people (soldiers are counted per lord). */
  eats: number;
  /** Gold for building upkeep. */
  upkeep: number;
  /** People gained (or lost) per day at the current rate. */
  growth: number;
}

/** Highest level a building may reach in a settlement of this size. */
export function maxLevelFor(size: number): number {
  return Math.min(MAX_BUILDING_LEVEL, size + 1);
}

export function housingOf(s: Settlement): number {
  let room = CENTER_HOUSING;
  for (const b of s.buildings) if (b.type === 'houses') room += HOUSES_ROOM * b.level;
  return room;
}

export function growthRate(pop: number, housing: number): number {
  if (pop < housing) return Math.min(housing - pop, 0.4 + pop * 0.025);
  if (pop > housing) return -(pop - housing) * 0.1;
  return 0;
}

/** What a settlement makes and costs per day. Pure: used by the daily update, the interface and bots. */
export function settlementEconomy(realm: RealmState, world: World, s: Settlement): SettlementEconomy {
  const size = sizeIndexForPop(s.pop);
  const housing = housingOf(s);
  let jobs = 0;
  let upkeep = 0;
  for (const b of s.buildings) {
    if (b.level <= 0) continue;
    const info = buildingInfo(b.type);
    jobs += info.workers * b.level;
    upkeep += info.upkeep * b.level;
  }
  const workforce = s.pop * WORKFORCE_SHARE;
  const staffing = jobs > 0 ? Math.min(1, workforce / jobs) : 1;
  const steward = 1 + 0.06 * staffSkill(realm, 'settlement', s.id, 'steward');
  const produced = emptyResources();
  let taxMult = 1 + 0.08 * staffSkill(realm, 'settlement', s.id, 'collector');
  for (const b of s.buildings) {
    if (b.level <= 0) continue;
    const t = b.tile;
    switch (b.type) {
      case 'farm':
        produced.food += farmYield(world.fertility[t], world.deposit[t]) * b.level * staffing * steward;
        break;
      case 'lumber':
        produced.wood += LUMBER_WOOD * landSuitability('lumber', world.biome[t], world.deposit[t]) * b.level * staffing * steward;
        break;
      case 'quarry': {
        const dep = quarryDeposit(world.deposit[t], world.richness[t]);
        produced.stone += QUARRY_STONE * landSuitability('quarry', world.biome[t], world.deposit[t]) * dep.stone * b.level * staffing * steward;
        produced.gold += dep.gold * b.level * staffing;
        break;
      }
      case 'market':
        produced.gold += MARKET_GOLD * b.level * staffing;
        taxMult += MARKET_TAX * b.level;
        break;
      default:
        break;
    }
  }
  const tax = s.owner === 0 ? 0 : s.pop * TAX_PER_PERSON * taxMult;
  produced.gold += tax;
  if (s.owner !== 0) {
    produced.food += CENTER_YIELD.food;
    produced.wood += CENTER_YIELD.wood;
    produced.stone += CENTER_YIELD.stone;
  }
  const lord = realm.lords[s.owner];
  if (lord && lord.capital === s.id) {
    produced.food += CAPITAL_BONUS.food;
    produced.gold += CAPITAL_BONUS.gold;
  }
  return { size, housing, workforce, jobs, staffing, produced, tax, eats: s.pop * PERSON_FOOD, upkeep, growth: growthRate(s.pop, housing) };
}

/** All soldiers a lord has, in garrisons and armies. */
export function soldiersOf(realm: RealmState, lord: number): { count: number; upkeep: number } {
  let count = 0;
  let upkeep = 0;
  const add = (t: readonly number[]) => {
    for (let k = 0; k < 3; k++) {
      count += t[k];
      upkeep += t[k] * UNITS[k].upkeep;
    }
  };
  for (const s of realm.settlements) if (s.owner === lord) add(s.garrison);
  for (const a of realm.armies) if (a.owner === lord) add(a.troops);
  return { count, upkeep };
}

export function wagesOf(realm: RealmState, lord: number): number {
  let w = 0;
  for (const p of realm.people) if (p.hired && p.owner === lord) w += p.wage;
  return w;
}

/** A lord's daily income and spending at the current rate. */
export function lordLedger(realm: RealmState, world: World, lord: number): DayLedger {
  const income = emptyResources();
  const spending = emptyResources();
  for (const s of realm.settlements) {
    if (s.owner !== lord) continue;
    const e = settlementEconomy(realm, world, s);
    for (const k of RESOURCE_KEYS) income[k] += e.produced[k];
    spending.food += e.eats;
    spending.gold += e.upkeep;
  }
  const soldiers = soldiersOf(realm, lord);
  spending.food += soldiers.count * SOLDIER_FOOD;
  for (const a of realm.armies) if (a.owner === lord) spending.food += a.settlers * PERSON_FOOD;
  spending.gold += soldiers.upkeep + wagesOf(realm, lord);
  return { income, spending };
}

function desert(realm: RealmState, lord: number, share: number): void {
  const cut = (t: number[]) => {
    for (let k = 0; k < 3; k++) t[k] = Math.floor(t[k] * (1 - share));
  };
  for (const s of realm.settlements) if (s.owner === lord) cut(s.garrison);
  for (const a of realm.armies) if (a.owner === lord) cut(a.troops);
  realm.armies = realm.armies.filter((a) => a.settlers > 0 || troopCount(a.troops) > 0);
}

/** Once a day: production, eating, wages, growth. */
export function dailyEconomy(realm: RealmState, world: World, tick: number): void {
  for (const lord of realm.lords) {
    if (!lord.alive || lord.kind === 'neutral') continue;
    runLordDay(realm, world, lord, tick);
  }
  for (const s of realm.settlements) if (s.owner === 0) neutralDay(s);
}

function runLordDay(realm: RealmState, world: World, lord: Lord, tick: number): void {
  const ledger = lordLedger(realm, world, lord.id);
  lord.ledger = ledger;
  for (const k of RESOURCE_KEYS) lord.res[k] += ledger.income[k] - ledger.spending[k];
  const cap = storageCap(realm.settlements.filter((s) => s.owner === lord.id).length);
  for (const k of ['food', 'wood', 'stone'] as const) if (lord.res[k] > cap) lord.res[k] = cap;
  const day = Math.floor(tick / 24);
  let starving = false;
  if (lord.res.food < 0) {
    lord.res.food = 0;
    starving = true;
    desert(realm, lord.id, 0.03);
    if (day % 5 === 0) addEvent(realm, tick, 'warning', 'Your people are starving. Build farms, or fewer soldiers will be fed.', [lord.id]);
  }
  if (lord.res.gold < 0) {
    lord.res.gold = 0;
    desert(realm, lord.id, 0.04);
    const staff = realm.people.filter((p) => p.hired && p.owner === lord.id).sort((a, b) => b.wage - a.wage);
    if (staff.length) {
      realm.people = realm.people.filter((p) => p !== staff[0]);
      addEvent(realm, tick, 'warning', `${staff[0].name} left your service unpaid.`, [lord.id]);
    }
    if (day % 5 === 0) addEvent(realm, tick, 'warning', 'Your treasury is empty. Unpaid soldiers are deserting.', [lord.id]);
  }
  for (const s of realm.settlements) {
    if (s.owner !== lord.id) continue;
    s.starving = starving;
    const before = sizeIndexForPop(s.pop);
    const housing = housingOf(s);
    if (starving) s.pop *= 0.96;
    else s.pop += growthRate(s.pop, housing);
    s.pop = Math.max(1, s.pop);
    const after = sizeIndexForPop(s.pop);
    if (after > before) {
      claimTerritory(realm, world, s);
      realm.settlementVersion++;
      addEvent(realm, tick, 'grew', `${s.name} has grown into a ${SETTLEMENT_SIZES[after].name.toLowerCase()}.`, [lord.id], s.tile);
    } else if (after !== before) {
      realm.settlementVersion++;
    }
  }
}

/** Free villages grow slowly and rebuild their militia. */
function neutralDay(s: Settlement): void {
  const housing = housingOf(s);
  s.pop = Math.max(1, s.pop + growthRate(s.pop, housing) * 0.5);
  const target = neutralGarrisonTarget(s.pop);
  const have = troopCount(s.garrison);
  if (have < target) s.garrison[have % 3 === 2 ? 1 : 0] += 1;
}

export function neutralGarrisonTarget(pop: number): number {
  return Math.round(10 + pop * 0.35);
}

/** Every hour: building work and troop training. */
export function hourlyWork(realm: RealmState, tick: number): void {
  for (const s of realm.settlements) {
    if (s.owner === 0) continue;
    const crews = SETTLEMENT_SIZES[sizeIndexForPop(s.pop)].crews;
    const rate = 1 + 0.2 * staffSkill(realm, 'settlement', s.id, 'builder');
    let active = 0;
    for (const b of s.buildings) {
      if (b.work <= 0) continue;
      if (active >= crews) break;
      active++;
      b.work -= rate;
      if (b.work <= 0) {
        b.work = 0;
        b.level++;
        if (b.tile !== s.tile) realm.changedTiles.push(b.tile);
        const name = buildingInfo(b.type).name;
        addEvent(realm, tick, 'built', b.level === 1 ? `${name} finished in ${s.name}.` : `${name} in ${s.name} reached level ${b.level}.`, [s.owner], b.tile);
      }
    }
    const order = s.training[0];
    if (order) {
      const unit = UNITS[order.unit];
      const building = s.buildings.find((b) => b.type === unit.building && b.level > 0);
      if (building) {
        order.hours -= 1 + 0.25 * (building.level - 1);
        if (order.hours <= 0) {
          s.garrison[order.unit] += order.companies * COMPANY;
          s.training.shift();
          addEvent(realm, tick, 'trained', `${order.companies * COMPANY} ${unit.plural} are ready in ${s.name}.`, [s.owner], s.tile);
        }
      }
    }
  }
}
