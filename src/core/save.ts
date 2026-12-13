import { BIOMES } from '../content/biomes';
import { DEPOSITS } from '../content/deposits';
import { MAP_SIZES, isMapSizeKey } from '../content/mapSizes';
import type { GameState } from './game';
import { HexGrid } from './hex';
import type { RealmState } from './realm/state';
import { rebuildDerived } from './realm/territory';
import { Rng } from './rng';
import { isSpeed } from './time';
import { GENERATOR_VERSION, type Province, type World } from './world/world';

/** Version of the save format. Bump it when the layout changes. */
export const SAVE_VERSION = 2;

/** Camera and other view settings stored with a save, owned by the UI. */
export interface ViewState {
  x: number;
  y: number;
  zoom: number;
  overlay: string;
}

/** A save as stored in the browser: plain data plus typed arrays. */
export interface SaveData {
  saveVersion: number;
  generatorVersion: number;
  world: {
    seed: string;
    sizeKey: string;
    width: number;
    height: number;
    seaLevel: number;
    landTiles: number;
    provinces: Province[];
    elevation: Float32Array;
    temperature: Float32Array;
    moisture: Float32Array;
    biome: Uint8Array;
    fertility: Uint8Array;
    flow: Float32Array;
    river: Uint8Array;
    downstream: Int32Array;
    deposit: Uint8Array;
    richness: Uint8Array;
    province: Int16Array;
  };
  clock: { tick: number; speed: number; paused: boolean };
  realm: RealmSave;
  view?: ViewState;
}

/** The saved part of the realms: plain JSON-safe data. */
export type RealmSave = Pick<RealmState, 'settings' | 'lords' | 'settlements' | 'armies' | 'people' | 'reports' | 'events' | 'nextId' | 'status'> & {
  rngState: number;
};

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function serializeRealm(r: RealmState): RealmSave {
  return copy({
    settings: r.settings,
    lords: r.lords,
    settlements: r.settlements,
    armies: r.armies,
    people: r.people,
    reports: r.reports,
    events: r.events,
    nextId: r.nextId,
    status: r.status,
    rngState: r.rng.state,
  });
}

function deserializeRealm(data: RealmSave | undefined, world: World): RealmState {
  if (!data || !Array.isArray(data.lords) || !Array.isArray(data.settlements) || !Array.isArray(data.armies)) {
    throw new Error('The save is damaged (realms).');
  }
  const n = world.grid.count;
  for (const s of data.settlements) {
    if (!Number.isInteger(s.tile) || s.tile < 0 || s.tile >= n) throw new Error('The save is damaged (settlement).');
    if (!data.lords[s.owner]) throw new Error('The save is damaged (owner).');
  }
  for (const a of data.armies) {
    if (!Number.isInteger(a.tile) || a.tile < 0 || a.tile >= n) throw new Error('The save is damaged (army).');
  }
  const rng = new Rng(1);
  rng.state = Number(data.rngState) >>> 0;
  const d = copy(data);
  const realm: RealmState = {
    // Saves made before the time limit existed have none.
    settings: { ...d.settings, dayLimit: Number.isFinite(d.settings?.dayLimit) ? Math.max(0, d.settings.dayLimit) : 0 },
    lords: d.lords,
    settlements: d.settlements,
    armies: d.armies,
    people: d.people ?? [],
    reports: d.reports ?? [],
    events: d.events ?? [],
    nextId: d.nextId,
    status: d.status,
    rng,
    tileOwner: new Int32Array(n),
    landBuildings: new Map(),
    centers: new Map(),
    landmass: new Int32Array(n),
    changedTiles: [],
    settlementVersion: 1,
  };
  rebuildDerived(realm, world);
  return realm;
}

const ARRAY_FIELDS = [
  'elevation', 'temperature', 'moisture', 'biome', 'fertility', 'flow', 'river',
  'downstream', 'deposit', 'richness', 'province',
] as const;

type ArrayField = (typeof ARRAY_FIELDS)[number];

export function serializeGame(state: GameState, view?: ViewState): SaveData {
  const w = state.world;
  return {
    saveVersion: SAVE_VERSION,
    generatorVersion: GENERATOR_VERSION,
    world: {
      seed: w.seed,
      sizeKey: w.sizeKey,
      width: w.width,
      height: w.height,
      seaLevel: w.seaLevel,
      landTiles: w.landTiles,
      provinces: w.provinces.map((p) => ({ ...p })),
      elevation: w.elevation.slice(),
      temperature: w.temperature.slice(),
      moisture: w.moisture.slice(),
      biome: w.biome.slice(),
      fertility: w.fertility.slice(),
      flow: w.flow.slice(),
      river: w.river.slice(),
      downstream: w.downstream.slice(),
      deposit: w.deposit.slice(),
      richness: w.richness.slice(),
      province: w.province.slice(),
    },
    clock: { ...state.clock },
    realm: serializeRealm(state.realm),
    view: view ? { ...view } : undefined,
  };
}

/** Rebuilds a game from a save, checking it carefully. Throws a readable error if the save is broken. */
export function deserializeGame(data: SaveData): GameState {
  if (!data || typeof data !== 'object') throw new Error('This is not a Realmforge save.');
  if (data.saveVersion === 1) {
    throw new Error('This save is from an earlier version of the game, before lords and settlements existed. Start a new game.');
  }
  if (data.saveVersion !== SAVE_VERSION) {
    throw new Error(`This save uses format ${data.saveVersion}, but this version of the game reads format ${SAVE_VERSION}.`);
  }
  const sw = data.world;
  if (!sw || !isMapSizeKey(sw.sizeKey)) throw new Error('The save has an unknown map size.');
  const size = MAP_SIZES[sw.sizeKey];
  if (sw.width !== size.width || sw.height !== size.height) throw new Error('The save map dimensions do not match its size.');
  const n = sw.width * sw.height;
  for (const field of ARRAY_FIELDS) {
    const arr = sw[field as ArrayField] as ArrayLike<number> | undefined;
    if (!arr || arr.length !== n) throw new Error(`The save is damaged (${field}).`);
  }
  for (let i = 0; i < n; i++) {
    if (sw.biome[i] >= BIOMES.length) throw new Error('The save is damaged (unknown biome).');
    if (sw.deposit[i] >= DEPOSITS.length) throw new Error('The save is damaged (unknown deposit).');
  }
  const world: World = {
    seed: String(sw.seed),
    sizeKey: sw.sizeKey,
    width: sw.width,
    height: sw.height,
    grid: new HexGrid(sw.width, sw.height),
    seaLevel: sw.seaLevel,
    landTiles: sw.landTiles,
    provinces: sw.provinces.map((p) => ({ ...p })),
    elevation: Float32Array.from(sw.elevation),
    temperature: Float32Array.from(sw.temperature),
    moisture: Float32Array.from(sw.moisture),
    biome: Uint8Array.from(sw.biome),
    fertility: Uint8Array.from(sw.fertility),
    flow: Float32Array.from(sw.flow),
    river: Uint8Array.from(sw.river),
    downstream: Int32Array.from(sw.downstream),
    deposit: Uint8Array.from(sw.deposit),
    richness: Uint8Array.from(sw.richness),
    province: Int16Array.from(sw.province),
  };
  const c = data.clock;
  const tick = Number.isFinite(c?.tick) && c.tick >= 0 ? Math.floor(c.tick) : 0;
  return {
    world,
    clock: { tick, speed: isSpeed(c?.speed) ? c.speed : 1, paused: true },
    realm: deserializeRealm(data.realm, world),
  };
}

// ---------- Portable format (for exporting saves to a file) ----------

/** A JSON-safe copy of a save: typed arrays become base64 strings. */
export interface PortableSave {
  format: 'realmforge-save';
  data: unknown;
}

type TypedArray = Float32Array | Uint8Array | Int32Array | Int16Array;
const TYPED: Record<string, new (buffer: ArrayBuffer) => TypedArray> = {
  Float32Array,
  Uint8Array,
  Int32Array,
  Int16Array,
};

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function encode(value: unknown): unknown {
  if (ArrayBuffer.isView(value)) {
    const v = value as TypedArray;
    const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    return { $typed: v.constructor.name, b64: bytesToBase64(bytes) };
  }
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = encode(v);
    return out;
  }
  return value;
}

function decode(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decode);
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.$typed === 'string' && typeof obj.b64 === 'string') {
      const Ctor = TYPED[obj.$typed];
      if (!Ctor) throw new Error('The save file is damaged (unknown array type).');
      const bytes = base64ToBytes(obj.b64);
      return new Ctor(bytes.slice().buffer);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) out[k] = decode(v);
    return out;
  }
  return value;
}

export function toPortable(save: SaveData): PortableSave {
  return { format: 'realmforge-save', data: encode(save) };
}

export function fromPortable(portable: unknown): SaveData {
  const p = portable as PortableSave;
  if (!p || p.format !== 'realmforge-save') throw new Error('This file is not a Realmforge save.');
  return decode(p.data) as SaveData;
}
