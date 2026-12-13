import type { BuildingKey } from '../../content/buildings';
import type { PersonalityKey } from '../../content/lords';
import type { ProfessionKey, TraitKey } from '../../content/people';
import type { Resources } from '../../content/resources';
import type { Troops } from '../../content/units';
import type { Rng } from '../rng';

/**
 * Everything about the realms in a game: lords, settlements, armies, staff,
 * battle reports and events. Plain data so it can be saved; the few derived
 * lookups at the bottom are rebuilt after loading.
 */

export interface DayLedger {
  income: Resources;
  spending: Resources;
}

export interface BotMemory {
  /** Settlement id the bot is currently marching on, or -1. */
  target: number;
  /** Day the bot last sent settlers. */
  lastFound: number;
  /** Settlements this bot founded. */
  founded: number;
}

export interface Lord {
  id: number;
  name: string;
  color: number;
  kind: 'neutral' | 'player' | 'bot';
  personality: PersonalityKey | null;
  alive: boolean;
  /** Settlement id of the capital, or -1. */
  capital: number;
  res: Resources;
  /** Yesterday's income and spending, for the interface. */
  ledger: DayLedger;
  stats: { won: number; lost: number; captured: number; founded: number };
  ai: BotMemory | null;
  /** Tick when the lord was knocked out, or -1. */
  fellAt: number;
}

export interface BuildingSlot {
  type: BuildingKey;
  /** Tile it stands on: a territory tile for land buildings, the settlement tile for town buildings. */
  tile: number;
  /** Working level, 0 while the first level is being built. */
  level: number;
  /** Hours of work left before the next level is done; 0 when nothing is being built. */
  work: number;
}

export interface TrainingOrder {
  unit: number;
  companies: number;
  /** Hours left. */
  hours: number;
}

export interface Settlement {
  id: number;
  name: string;
  tile: number;
  owner: number;
  pop: number;
  garrison: Troops;
  buildings: BuildingSlot[];
  training: TrainingOrder[];
  /** Territory tiles, the settlement tile first. */
  tiles: number[];
  founded: number;
  starving: boolean;
}

export interface Army {
  id: number;
  owner: number;
  tile: number;
  /** Tile the army last left, so it can be drawn moving between the two. */
  from: number;
  troops: Troops;
  /** Tiles still to enter, in order. */
  path: number[];
  /** Movement points gathered toward the next tile. */
  progress: number;
  /** Join the garrison when it arrives at one of its own settlements. */
  station: boolean;
  /** People carried by a settler party (0 for a fighting army). */
  settlers: number;
  /** Settlement it set out from. */
  home: number;
}

export interface Person {
  id: number;
  name: string;
  profession: ProfessionKey;
  skill: number;
  trait: TraitKey;
  /** Gold per day once hired. */
  wage: number;
  owner: number;
  hired: boolean;
  post: { kind: 'settlement' | 'army'; id: number } | null;
}

export interface BattleReport {
  id: number;
  tick: number;
  tile: number;
  attacker: number;
  defender: number;
  /** Settlement fought over, or -1 for a battle in the field. */
  settlement: number;
  attackerBefore: Troops;
  attackerAfter: Troops;
  defenderBefore: Troops;
  defenderAfter: Troops;
  winner: 'attacker' | 'defender';
  rounds: number;
  captured: boolean;
  notes: string[];
}

export type EventKind = 'battle' | 'capture' | 'lost' | 'found' | 'built' | 'trained' | 'grew' | 'hired' | 'warning' | 'fell' | 'peace' | 'end' | 'info';

export interface GameEvent {
  id: number;
  tick: number;
  kind: EventKind;
  text: string;
  /** Tile to show, or -1. */
  tile: number;
  /** Lords the event concerns; the interface shows the player's. */
  lords: number[];
  report: number;
}

export interface GameStatus {
  phase: 'playing' | 'won' | 'lost';
  winner: number;
  tick: number;
  reason: string;
}

export interface RealmSettings {
  peaceDays: number;
  victoryShare: number;
  /** Days after which the strongest lord wins; 0 means no limit. */
  dayLimit: number;
}

export interface RealmState {
  settings: RealmSettings;
  lords: Lord[];
  settlements: Settlement[];
  armies: Army[];
  people: Person[];
  reports: BattleReport[];
  events: GameEvent[];
  nextId: { army: number; person: number; report: number; event: number };
  status: GameStatus;
  /** Seeded randomness for the simulation and the bots. Its state is saved. */
  rng: Rng;

  // ----- derived, rebuilt after loading -----
  /** Settlement id per tile, or -1. */
  tileOwner: Int32Array;
  /** Land building standing on a tile. */
  landBuildings: Map<number, { settlement: number; slot: BuildingSlot }>;
  /** Settlement id by its tile. */
  centers: Map<number, number>;
  /** Land-mass id per tile (-1 for water); armies cannot cross water yet. */
  landmass: Int32Array;
  /** Tiles whose owner or building changed since the renderer last looked. */
  changedTiles: number[];
  /** Bumped when settlements change size, owner or appear. */
  settlementVersion: number;
}

export const PLAYER_ID = 1;

export function lordOfTile(realm: RealmState, tile: number): number {
  const s = realm.tileOwner[tile];
  return s >= 0 ? realm.settlements[s].owner : -1;
}

export function settlementAt(realm: RealmState, tile: number): Settlement | null {
  const id = realm.centers.get(tile);
  return id === undefined ? null : realm.settlements[id];
}

export function armiesAt(realm: RealmState, tile: number): Army[] {
  return realm.armies.filter((a) => a.tile === tile);
}

export function armyById(realm: RealmState, id: number): Army | undefined {
  return realm.armies.find((a) => a.id === id);
}

export function personById(realm: RealmState, id: number): Person | undefined {
  return realm.people.find((p) => p.id === id);
}

export function settlementsOf(realm: RealmState, lord: number): Settlement[] {
  return realm.settlements.filter((s) => s.owner === lord);
}

export function armiesOf(realm: RealmState, lord: number): Army[] {
  return realm.armies.filter((a) => a.owner === lord);
}

/** Staff of a lord placed at a settlement or army, by profession. */
export function staffAt(realm: RealmState, kind: 'settlement' | 'army', id: number): Person[] {
  return realm.people.filter((p) => p.hired && p.post && p.post.kind === kind && p.post.id === id);
}
