import type { Cost } from './resources';

/**
 * The three Phase 1 unit types. They counter each other in a circle:
 * spearmen beat horsemen, horsemen beat archers, archers beat spearmen.
 * Phase 4 grows this to 12 types with equipment.
 */
export const UNIT_KEYS = ['spear', 'archer', 'horse'] as const;
export type UnitKey = (typeof UNIT_KEYS)[number];

/** Soldier counts by unit type, in UNIT_KEYS order. */
export type Troops = [number, number, number];

/** Soldiers are recruited in companies of this many. */
export const COMPANY = 10;
/** Food each soldier eats per day, wherever they are. */
export const SOLDIER_FOOD = 0.12;
/** People a settlement must keep when giving up recruits or settlers. */
export const MIN_POP_LEFT = 15;

export interface UnitInfo {
  key: UnitKey;
  name: string;
  /** Plural, lower case, for sentences. */
  plural: string;
  attack: number;
  defense: number;
  hp: number;
  /** Movement points per hour; a grassland tile costs 1. */
  speed: number;
  /** Cost of one company. */
  cost: Cost;
  trainHours: number;
  /** Gold per soldier per day. */
  upkeep: number;
  /** Building needed to recruit. */
  building: 'barracks' | 'range' | 'stables';
  strongAgainst: UnitKey;
  /** Damage multiplier against the unit it counters. */
  counterBonus: number;
  /** Ranged units fire a volley before the lines meet. */
  ranged: boolean;
  description: string;
}

export const UNITS: readonly UnitInfo[] = [
  {
    key: 'spear',
    name: 'Spearmen',
    plural: 'spearmen',
    attack: 3,
    defense: 3,
    hp: 10,
    speed: 0.5,
    cost: { gold: 30, food: 20, wood: 10 },
    trainHours: 24,
    upkeep: 0.05,
    building: 'barracks',
    strongAgainst: 'horse',
    counterBonus: 2.2,
    ranged: false,
    description: 'Cheap, sturdy infantry. A wall of spears stops horsemen cold.',
  },
  {
    key: 'archer',
    name: 'Archers',
    plural: 'archers',
    attack: 3.5,
    defense: 1.5,
    hp: 8,
    speed: 0.5,
    cost: { gold: 40, food: 20, wood: 25 },
    trainHours: 30,
    upkeep: 0.06,
    building: 'range',
    strongAgainst: 'spear',
    counterBonus: 1.7,
    ranged: true,
    description: 'Open every battle with a volley. Deadly to slow spearmen, easy prey for horsemen.',
  },
  {
    key: 'horse',
    name: 'Horsemen',
    plural: 'horsemen',
    attack: 5,
    defense: 2.5,
    hp: 14,
    speed: 0.85,
    cost: { gold: 80, food: 40, wood: 5 },
    trainHours: 40,
    upkeep: 0.1,
    building: 'stables',
    strongAgainst: 'archer',
    counterBonus: 2.2,
    ranged: false,
    description: 'Fast and hard-hitting. They ride down archers and chase beaten armies, but fear spears.',
  },
];

export function unitIndex(key: UnitKey): number {
  return UNIT_KEYS.indexOf(key);
}

export function emptyTroops(): Troops {
  return [0, 0, 0];
}

export function troopCount(t: Troops): number {
  return t[0] + t[1] + t[2];
}

/** A rough fighting value, used for estimates in the interface and by bots. */
export function troopStrength(t: Troops): number {
  let s = 0;
  for (let k = 0; k < 3; k++) s += t[k] * UNITS[k].attack * UNITS[k].hp * (1 + UNITS[k].defense * 0.15);
  return s / 40;
}

/** "30 spearmen, 10 archers". */
export function formatTroops(t: Troops): string {
  const parts: string[] = [];
  for (let k = 0; k < 3; k++) if (t[k] > 0) parts.push(`${Math.round(t[k])} ${UNITS[k].plural}`);
  return parts.length ? parts.join(', ') : 'no soldiers';
}

/** Speed of a group: the slowest unit type present sets the pace. */
export function troopSpeed(t: Troops): number {
  let speed = Infinity;
  for (let k = 0; k < 3; k++) if (t[k] > 0) speed = Math.min(speed, UNITS[k].speed);
  return Number.isFinite(speed) ? speed : UNITS[0].speed;
}
