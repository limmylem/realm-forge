import { BIOMES, Biome } from '../../content/biomes';
import { NEUTRAL, PLAYER } from '../../content/lords';
import { PALISADE_DEFENSE } from '../../content/buildings';
import { FOUND_MIN_DISTANCE, SETTLER_SPEED } from '../../content/settlements';
import { TRAITS, effectiveSkill } from '../../content/people';
import { troopCount, troopSpeed, troopStrength, type Troops } from '../../content/units';
import { randomPlaceName } from '../world/names';
import type { World } from '../world/world';
import { fight } from './battle';
import { addEvent, lordLabel } from './events';
import { findPath, moveCost } from './path';
import { commanderOf, staffSkill, unpostStaff } from './people';
import { armiesAt, settlementAt, type Army, type BattleReport, type RealmState, type Settlement } from './state';
import { claimTerritory } from './territory';
import { checkVictory } from './victory';

const MAX_REPORTS = 60;

export function inPeace(realm: RealmState, tick: number): boolean {
  return tick < realm.settings.peaceDays * 24;
}

/** Whether two lords fight when they meet. Free villages always defend; lords keep the peace at first. */
export function hostile(realm: RealmState, a: number, b: number, tick: number): boolean {
  if (a === b) return false;
  if (a === NEUTRAL || b === NEUTRAL) return true;
  return !inPeace(realm, tick);
}

export function armySpeed(realm: RealmState, army: Army): number {
  const base = army.settlers > 0 ? SETTLER_SPEED : troopSpeed(army.troops);
  return base * (1 + 0.03 * staffSkill(realm, 'army', army.id, 'commander'));
}

export function wallLevel(s: Settlement): number {
  return s.buildings.find((b) => b.type === 'palisade')?.level ?? 0;
}

/** Defense bonus for troops holding a settlement: terrain plus walls. */
export function settlementDefense(world: World, s: Settlement): number {
  return BIOMES[world.biome[s.tile]].defense / 100 + PALISADE_DEFENSE * wallLevel(s);
}

/** A rough strength of everything defending a settlement, for estimates. */
export function defenseStrength(realm: RealmState, world: World, s: Settlement): number {
  let troops = troopStrength(s.garrison);
  for (const a of armiesAt(realm, s.tile)) if (a.owner === s.owner) troops += troopStrength(a.troops);
  return troops * (1 + settlementDefense(world, s));
}

/** Every hour: armies advance along their paths and fight what they meet. */
export function moveArmies(realm: RealmState, world: World, tick: number): void {
  for (const army of [...realm.armies]) {
    if (!realm.armies.includes(army) || army.path.length === 0) continue;
    const next = army.path[0];
    const cost = moveCost(world, next);
    if (!Number.isFinite(cost)) {
      army.path = [];
      continue;
    }
    army.progress += armySpeed(realm, army);
    if (army.progress < cost) continue;
    if (!enterTile(realm, world, army, next, tick)) continue;
    army.progress -= cost;
    army.from = army.tile;
    army.tile = next;
    army.path.shift();
    if (army.path.length === 0) arrive(realm, world, army, tick);
  }
}

function removeArmy(realm: RealmState, army: Army): void {
  realm.armies = realm.armies.filter((a) => a !== army);
  unpostStaff(realm, 'army', army.id);
}

/**
 * The army tries to step onto a tile. Returns false when it may not: it lost
 * a battle there, or it is a settler party that was caught.
 */
function enterTile(realm: RealmState, world: World, army: Army, tile: number, tick: number): boolean {
  const here = armiesAt(realm, tile).filter((a) => a !== army);
  const settlement = settlementAt(realm, tile);

  if (army.settlers > 0) {
    const threat = here.find((a) => a.settlers === 0 && hostile(realm, army.owner, a.owner, tick));
    if (threat) {
      removeArmy(realm, army);
      addEvent(realm, tick, 'lost', `Settlers of ${lordLabel(realm, army.owner)} were caught by soldiers of ${lordLabel(realm, threat.owner)}.`, [army.owner, threat.owner], tile);
      return false;
    }
    return true;
  }

  // Who holds this tile against us?
  let defender = -1;
  if (settlement && hostile(realm, army.owner, settlement.owner, tick)) defender = settlement.owner;
  else {
    const enemy = here.find((a) => a.settlers === 0 && hostile(realm, army.owner, a.owner, tick));
    if (enemy) defender = enemy.owner;
  }
  // Hostile settler parties on the tile are scattered either way.
  for (const a of here) {
    if (a.settlers > 0 && hostile(realm, army.owner, a.owner, tick)) {
      removeArmy(realm, a);
      addEvent(realm, tick, 'lost', `Settlers of ${lordLabel(realm, a.owner)} were scattered by ${lordLabel(realm, army.owner)}.`, [a.owner, army.owner], tile);
    }
  }
  if (defender < 0) return true;

  const defArmies = here.filter((a) => a.owner === defender && a.settlers === 0 && realm.armies.includes(a));
  const holdsSettlement = settlement !== null && settlement.owner === defender;
  const garrison: Troops = holdsSettlement ? settlement.garrison : [0, 0, 0];
  const defTroops: Troops = [garrison[0], garrison[1], garrison[2]];
  for (const a of defArmies) for (let k = 0; k < 3; k++) defTroops[k] += a.troops[k];

  if (troopCount(defTroops) === 0) {
    if (holdsSettlement) capture(realm, settlement, army, tick, -1);
    return true;
  }

  const attCommander = commanderOf(realm, army.id);
  const defCommander = defArmies.map((a) => commanderOf(realm, a.id)).filter((p) => p !== undefined).sort((x, y) => effectiveSkill(y!.skill, y!.trait) - effectiveSkill(x!.skill, x!.trait))[0];
  const terrain = BIOMES[world.biome[tile]].defense / 100;
  const walls = holdsSettlement ? wallLevel(settlement) : 0;
  const result = fight(
    { troops: [...army.troops], commander: attCommander ? effectiveSkill(attCommander.skill, attCommander.trait) : 0, brave: attCommander?.trait === 'brave', defense: 0, walls: false },
    {
      troops: defTroops,
      commander: defCommander ? effectiveSkill(defCommander.skill, defCommander.trait) : 0,
      brave: defCommander?.trait === 'brave',
      defense: terrain + PALISADE_DEFENSE * walls,
      walls: walls > 0,
    },
    realm.rng,
  );

  const attBefore: Troops = [...army.troops];
  army.troops = result.attacker;
  // Spread the defenders' losses over the garrison and each army.
  for (let k = 0; k < 3; k++) {
    const keep = defTroops[k] > 0 ? result.defender[k] / defTroops[k] : 0;
    if (holdsSettlement) settlement.garrison[k] = Math.round(settlement.garrison[k] * keep);
    for (const a of defArmies) a.troops[k] = Math.round(a.troops[k] * keep);
  }

  const won = result.winner === 'attacker';
  const report: BattleReport = {
    id: realm.nextId.report++,
    tick,
    tile,
    attacker: army.owner,
    defender,
    settlement: holdsSettlement ? settlement.id : -1,
    attackerBefore: attBefore,
    attackerAfter: [...army.troops],
    defenderBefore: defTroops,
    defenderAfter: [...result.defender],
    winner: result.winner,
    rounds: result.rounds,
    captured: won && holdsSettlement,
    notes: [...result.notes],
  };
  if (walls > 0) report.notes.unshift(`The defenders fought behind a level ${walls} palisade.`);
  if (terrain > 0) report.notes.unshift(`The ground (${BIOMES[world.biome[tile]].name.toLowerCase()}) helped the defenders.`);
  if (attCommander) report.notes.push(`${attCommander.name} led the attack (${TRAITS[attCommander.trait].name.toLowerCase()}).`);
  if (defCommander) report.notes.push(`${defCommander.name} led the defense.`);
  realm.reports.push(report);
  if (realm.reports.length > MAX_REPORTS) realm.reports.splice(0, realm.reports.length - MAX_REPORTS);

  const winnerLord = won ? army.owner : defender;
  const loserLord = won ? defender : army.owner;
  realm.lords[winnerLord].stats.won++;
  realm.lords[loserLord].stats.lost++;
  const place = holdsSettlement ? settlement.name : 'the field';
  addEvent(
    realm,
    tick,
    'battle',
    `${lordLabel(realm, army.owner)} attacked ${lordLabel(realm, defender)} at ${place}. ${won ? 'The attackers won' : 'The defenders held'}.`,
    [army.owner, defender],
    tile,
    report.id,
  );

  if (won) {
    for (const a of defArmies) {
      if (!realm.armies.includes(a)) continue;
      if (troopCount(a.troops) === 0) removeArmy(realm, a);
      else retreat(realm, world, a, tick);
    }
    if (holdsSettlement) {
      settlement.garrison = [0, 0, 0];
      capture(realm, settlement, army, tick, report.id);
    }
    if (troopCount(army.troops) === 0) {
      removeArmy(realm, army);
      return false;
    }
    return true;
  }
  // The attack failed.
  for (const a of defArmies) if (realm.armies.includes(a) && troopCount(a.troops) === 0) removeArmy(realm, a);
  if (troopCount(army.troops) === 0) removeArmy(realm, army);
  else retreat(realm, world, army, tick);
  return false;
}

/** Sends a beaten army back to its nearest settlement, or scatters it if it has nowhere to go. */
export function retreat(realm: RealmState, world: World, army: Army, tick: number): void {
  army.progress = 0;
  const own = realm.settlements
    .filter((s) => s.owner === army.owner && realm.landmass[s.tile] === realm.landmass[army.tile])
    .sort((x, y) => world.grid.distance(x.tile, army.tile) - world.grid.distance(y.tile, army.tile));
  for (const s of own.slice(0, 3)) {
    if (s.tile === army.tile) {
      stationArmy(realm, army, s);
      return;
    }
    const path = findPath(world, army.tile, s.tile);
    if (path) {
      army.path = path;
      army.station = true;
      return;
    }
  }
  removeArmy(realm, army);
  addEvent(realm, tick, 'lost', `An army of ${lordLabel(realm, army.owner)} had nowhere to fall back to and scattered.`, [army.owner], army.tile);
}

/** The army joins the garrison of a settlement it stands in. */
export function stationArmy(realm: RealmState, army: Army, s: Settlement): void {
  for (let k = 0; k < 3; k++) s.garrison[k] += army.troops[k];
  removeArmy(realm, army);
}

function arrive(realm: RealmState, world: World, army: Army, tick: number): void {
  army.progress = 0;
  if (army.settlers > 0) {
    foundSettlement(realm, world, army, tick);
    return;
  }
  const s = settlementAt(realm, army.tile);
  if (army.station && s && s.owner === army.owner) stationArmy(realm, army, s);
}

/** Why a settlement cannot be founded on a tile, or null if it can. */
export function foundProblem(realm: RealmState, world: World, lord: number, tile: number): string | null {
  const b = BIOMES[world.biome[tile]];
  if (b.water) return 'Settlements must be on land.';
  if (world.biome[tile] === Biome.Mountains) return 'Mountains are too steep to settle.';
  const owner = realm.tileOwner[tile];
  if (owner >= 0 && realm.settlements[owner].owner !== lord) return 'That land belongs to someone else.';
  if (realm.landBuildings.has(tile)) return 'A building already stands there.';
  for (const s of realm.settlements) {
    if (world.grid.distance(s.tile, tile) < FOUND_MIN_DISTANCE) return `Too close to ${s.name}; settlements need ${FOUND_MIN_DISTANCE} tiles between them.`;
  }
  return null;
}

function newSettlementName(realm: RealmState): string {
  const taken = new Set(realm.settlements.map((s) => s.name));
  for (let k = 0; k < 50; k++) {
    const name = randomPlaceName(realm.rng);
    if (!taken.has(name)) return name;
  }
  return `${randomPlaceName(realm.rng)} ${realm.settlements.length}`;
}

function foundSettlement(realm: RealmState, world: World, army: Army, tick: number): void {
  const tile = army.tile;
  const problem = foundProblem(realm, world, army.owner, tile);
  removeArmy(realm, army);
  if (problem) {
    const home = realm.settlements[army.home];
    if (home && home.owner === army.owner) home.pop += army.settlers;
    addEvent(realm, tick, 'warning', `Settlers of ${lordLabel(realm, army.owner)} could not settle: ${problem}`, [army.owner], tile);
    return;
  }
  const prev = realm.tileOwner[tile];
  if (prev >= 0) {
    const ps = realm.settlements[prev];
    ps.tiles = ps.tiles.filter((t) => t !== tile);
    realm.tileOwner[tile] = -1;
  }
  const s: Settlement = {
    id: realm.settlements.length,
    name: newSettlementName(realm),
    tile,
    owner: army.owner,
    pop: army.settlers,
    garrison: [0, 0, 0],
    buildings: [],
    training: [],
    tiles: [],
    founded: tick,
    starving: false,
  };
  realm.settlements.push(s);
  realm.centers.set(tile, s.id);
  claimTerritory(realm, world, s);
  realm.settlementVersion++;
  const lord = realm.lords[army.owner];
  lord.stats.founded++;
  if (lord.ai) lord.ai.founded++;
  addEvent(realm, tick, 'found', `${lordLabel(realm, army.owner)} founded ${s.name}.`, [army.owner], tile);
  checkVictory(realm, tick);
}

function capture(realm: RealmState, s: Settlement, army: Army, tick: number, report: number): void {
  const oldOwner = s.owner;
  const newOwner = army.owner;
  const winner = realm.lords[newOwner];
  const loser = realm.lords[oldOwner];
  const lootGold = Math.round(s.pop * 1.5) + (loser.kind !== 'neutral' ? Math.round(loser.res.gold * 0.15) : 0);
  const lootFood = Math.round(s.pop);
  if (loser.kind !== 'neutral') loser.res.gold = Math.max(0, loser.res.gold - Math.round(loser.res.gold * 0.15));
  winner.res.gold += lootGold;
  winner.res.food += lootFood;
  s.owner = newOwner;
  s.garrison = [0, 0, 0];
  s.training = [];
  s.pop = Math.max(5, s.pop * 0.85);
  unpostStaff(realm, 'settlement', s.id);
  realm.changedTiles.push(...s.tiles);
  realm.settlementVersion++;
  winner.stats.captured++;
  addEvent(
    realm,
    tick,
    'capture',
    `${lordLabel(realm, newOwner)} captured ${s.name}${oldOwner === NEUTRAL ? '' : ` from ${lordLabel(realm, oldOwner)}`} and took ${lootGold} gold.`,
    [newOwner, oldOwner],
    s.tile,
    report,
  );
  if (loser.kind !== 'neutral' && loser.capital === s.id) {
    const rest = realm.settlements.filter((x) => x.owner === oldOwner).sort((x, y) => y.pop - x.pop);
    if (rest.length) {
      loser.capital = rest[0].id;
      addEvent(realm, tick, 'warning', `${lordLabel(realm, oldOwner)} moved the capital to ${rest[0].name}.`, [oldOwner], rest[0].tile);
    } else {
      eliminate(realm, oldOwner, newOwner, tick);
    }
  }
  if (winner.capital < 0) winner.capital = s.id;
  checkVictory(realm, tick);
}

function eliminate(realm: RealmState, lordId: number, by: number, tick: number): void {
  const lord = realm.lords[lordId];
  lord.alive = false;
  lord.capital = -1;
  lord.fellAt = tick;
  for (const a of realm.armies.filter((x) => x.owner === lordId)) removeArmy(realm, a);
  realm.people = realm.people.filter((p) => p.owner !== lordId);
  addEvent(realm, tick, 'fell', lordId === PLAYER ? 'Your last settlement has fallen.' : `${lord.name} has lost every settlement and is out of the game.`, [lordId, by]);
}
