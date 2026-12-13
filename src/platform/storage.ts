import type { SaveData } from '../core/save';

/** Save slots shown to the player. */
export const SLOTS = ['autosave', 'slot-1', 'slot-2', 'slot-3'] as const;
export type SlotId = (typeof SLOTS)[number];

export function slotName(slot: SlotId): string {
  return slot === 'autosave' ? 'Autosave' : `Slot ${slot.slice(-1)}`;
}

/** Short description of a save, shown in the save and load menu. */
export interface SaveMeta {
  slot: SlotId;
  seed: string;
  sizeName: string;
  dateText: string;
  /** Real time of saving, in milliseconds since 1970. */
  savedAt: number;
}

interface Record_ {
  slot: SlotId;
  meta: SaveMeta;
  data: SaveData;
}

export interface SaveStore {
  /** False when saves only last until the page is closed. */
  readonly persistent: boolean;
  list(): Promise<SaveMeta[]>;
  read(slot: SlotId): Promise<SaveData | null>;
  write(meta: SaveMeta, data: SaveData): Promise<void>;
  remove(slot: SlotId): Promise<void>;
}

const DB_NAME = 'realmforge';
const STORE = 'saves';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

class IndexedDbStore implements SaveStore {
  readonly persistent = true;
  constructor(private readonly db: IDBDatabase) {}

  private store(mode: IDBTransactionMode): IDBObjectStore {
    return this.db.transaction(STORE, mode).objectStore(STORE);
  }

  async list(): Promise<SaveMeta[]> {
    const all = (await request(this.store('readonly').getAll())) as Record_[];
    return all.map((r) => r.meta);
  }

  async read(slot: SlotId): Promise<SaveData | null> {
    const r = (await request(this.store('readonly').get(slot))) as Record_ | undefined;
    return r ? r.data : null;
  }

  async write(meta: SaveMeta, data: SaveData): Promise<void> {
    await request(this.store('readwrite').put({ slot: meta.slot, meta, data } satisfies Record_));
  }

  async remove(slot: SlotId): Promise<void> {
    await request(this.store('readwrite').delete(slot));
  }
}

/** Used when the browser blocks storage (for example inside some embedded pages). */
class MemoryStore implements SaveStore {
  readonly persistent = false;
  private readonly records = new Map<SlotId, Record_>();

  async list(): Promise<SaveMeta[]> {
    return [...this.records.values()].map((r) => r.meta);
  }

  async read(slot: SlotId): Promise<SaveData | null> {
    return this.records.get(slot)?.data ?? null;
  }

  async write(meta: SaveMeta, data: SaveData): Promise<void> {
    this.records.set(meta.slot, { slot: meta.slot, meta, data });
  }

  async remove(slot: SlotId): Promise<void> {
    this.records.delete(slot);
  }
}

/** Opens browser storage for saves, falling back to memory if it is not allowed. */
export async function openSaveStore(): Promise<SaveStore> {
  try {
    if (typeof indexedDB === 'undefined') throw new Error('no IndexedDB');
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE, { keyPath: 'slot' });
    };
    const db = await Promise.race([
      request(open),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('IndexedDB timed out')), 3000)),
    ]);
    const store = new IndexedDbStore(db);
    await store.list(); // make sure reading works
    return store;
  } catch (err) {
    console.warn('Realmforge: browser storage is not available; saves will last until the page is closed.', err);
    return new MemoryStore();
  }
}
