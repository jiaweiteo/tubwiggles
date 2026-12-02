import { createSeedData, type DemoDatabaseState } from "./seedData";

const DEMO_DB_NAME = "tubwiggles-demo-v1";
const DEMO_DB_VERSION = 1;
const STORE_NAME = "state";
const STATE_KEY = "singleton";

export interface DemoStore {
  load(): Promise<DemoDatabaseState>;
  mutate<T>(fn: (state: DemoDatabaseState) => T): Promise<T>;
  setActivePersona(handle: string | null): Promise<void>;
  reset(): Promise<void>;
  subscribe(listener: () => void): () => void;
}

function cloneState<T>(obj: T): T {
  return structuredClone(obj);
}

function openDemoDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DEMO_DB_NAME, DEMO_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open Demo IndexedDB."));
  });
}

function readFromIdb(db: IDBDatabase): Promise<DemoDatabaseState | null> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(STATE_KEY);
    req.onsuccess = () => resolve((req.result as DemoDatabaseState | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

function writeToIdb(db: IDBDatabase, state: DemoDatabaseState): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(state, STATE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export class IndexedDbDemoStore implements DemoStore {
  private cache: DemoDatabaseState | null = null;
  private listeners = new Set<() => void>();

  private notify() {
    for (const fn of this.listeners) {
      fn();
    }
  }

  async load(): Promise<DemoDatabaseState> {
    if (this.cache) return cloneState(this.cache);
    const db = await openDemoDb();
    if (db) {
      const stored = await readFromIdb(db);
      if (stored) {
        this.cache = stored;
        return cloneState(stored);
      }
      const seeded = createSeedData();
      this.cache = seeded;
      await writeToIdb(db, seeded);
      return cloneState(seeded);
    }
    const seeded = createSeedData();
    this.cache = seeded;
    return cloneState(seeded);
  }

  async mutate<T>(fn: (state: DemoDatabaseState) => T): Promise<T> {
    const current = await this.load();
    const result = fn(current);
    this.cache = cloneState(current);
    const db = await openDemoDb();
    if (db) {
      await writeToIdb(db, this.cache);
    }
    this.notify();
    return result;
  }

  async setActivePersona(handle: string | null): Promise<void> {
    await this.mutate((state) => {
      if (!handle) {
        state.activeUserId = null;
        return;
      }
      const user = state.profiles.find((p) => p.handle === handle);
      state.activeUserId = user ? user.id : null;
    });
  }

  async reset(): Promise<void> {
    const seeded = createSeedData();
    this.cache = seeded;
    const db = await openDemoDb();
    if (db) {
      await writeToIdb(db, seeded);
    }
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export class InMemoryDemoStore implements DemoStore {
  private state: DemoDatabaseState;
  private listeners = new Set<() => void>();

  constructor(initialState?: DemoDatabaseState) {
    this.state = cloneState(initialState ?? createSeedData());
  }

  async load(): Promise<DemoDatabaseState> {
    return cloneState(this.state);
  }

  async mutate<T>(fn: (state: DemoDatabaseState) => T): Promise<T> {
    const draft = cloneState(this.state);
    const result = fn(draft);
    this.state = draft;
    for (const fnListener of this.listeners) fnListener();
    return result;
  }

  async setActivePersona(handle: string | null): Promise<void> {
    await this.mutate((state) => {
      if (!handle) {
        state.activeUserId = null;
        return;
      }
      const user = state.profiles.find((p) => p.handle === handle);
      state.activeUserId = user ? user.id : null;
    });
  }

  async reset(): Promise<void> {
    this.state = createSeedData();
    for (const fnListener of this.listeners) fnListener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export function createInMemoryDemoStore(initialState?: DemoDatabaseState): DemoStore {
  return new InMemoryDemoStore(initialState);
}
