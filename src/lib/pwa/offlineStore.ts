import type { OfflineRunRecord } from "@/lib/types";

export const OFFLINE_DB_NAME = "tubwiggles-offline-v1";
export const OFFLINE_DB_VERSION = 1;
const STORE_RUNS = "runs";
const STORE_META = "meta";

export interface OfflineReadResult {
  runs: OfflineRunRecord[];
  lastSyncedAt: string | null;
}

export interface OfflineStore {
  reconcileOfflineRuns(namespace: string, records: OfflineRunRecord[]): Promise<void>;
  upsertOfflineRun(namespace: string, record: OfflineRunRecord): Promise<void>;
  removeOfflineRun(namespace: string, runId: string): Promise<void>;
  readOfflineRuns(namespace: string): Promise<OfflineReadResult>;
  purgeForeignNamespaces(activeNamespace: string): Promise<void>;
  clearOfflineCache(): Promise<void>;
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_RUNS)) {
        db.createObjectStore(STORE_RUNS, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open Offline RSVP IndexedDB."));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed."));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted."));
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed."));
  });
}

export class IndexedDbOfflineStore implements OfflineStore {
  async reconcileOfflineRuns(namespace: string, records: OfflineRunRecord[]): Promise<void> {
    const db = await openOfflineDb();
    if (!db) return;
    const now = new Date().toISOString();
    const tx = db.transaction([STORE_RUNS, STORE_META], "readwrite");
    const runsStore = tx.objectStore(STORE_RUNS);
    const metaStore = tx.objectStore(STORE_META);

    const existing = await reqPromise<OfflineRunRecord[]>(runsStore.getAll());
    const keepKeys = new Set(records.map((r) => `${namespace}:${r.id}`));
    for (const item of existing) {
      if (item.namespace !== namespace || !keepKeys.has(item.key)) {
        runsStore.delete(item.key);
      }
    }
    for (const rec of records) {
      runsStore.put({
        ...rec,
        namespace,
        key: `${namespace}:${rec.id}`,
        lastSyncedAt: rec.lastSyncedAt || now,
      });
    }
    metaStore.put({ id: "active", namespace, lastSyncedAt: now });
    await txDone(tx);
  }

  async upsertOfflineRun(namespace: string, record: OfflineRunRecord): Promise<void> {
    const db = await openOfflineDb();
    if (!db) return;
    const now = new Date().toISOString();
    const tx = db.transaction([STORE_RUNS, STORE_META], "readwrite");
    tx.objectStore(STORE_RUNS).put({
      ...record,
      namespace,
      key: `${namespace}:${record.id}`,
      lastSyncedAt: record.lastSyncedAt || now,
    });
    tx.objectStore(STORE_META).put({ id: "active", namespace, lastSyncedAt: now });
    await txDone(tx);
  }

  async removeOfflineRun(namespace: string, runId: string): Promise<void> {
    const db = await openOfflineDb();
    if (!db) return;
    const tx = db.transaction([STORE_RUNS], "readwrite");
    tx.objectStore(STORE_RUNS).delete(`${namespace}:${runId}`);
    await txDone(tx);
  }

  async readOfflineRuns(namespace: string): Promise<OfflineReadResult> {
    const db = await openOfflineDb();
    if (!db) return { runs: [], lastSyncedAt: null };
    const tx = db.transaction([STORE_RUNS, STORE_META], "readonly");
    const [allRuns, meta] = await Promise.all([
      reqPromise<OfflineRunRecord[]>(tx.objectStore(STORE_RUNS).getAll()),
      reqPromise<{ id: string; namespace: string; lastSyncedAt: string } | undefined>(
        tx.objectStore(STORE_META).get("active")
      ),
    ]);
    await txDone(tx);

    const filtered = allRuns
      .filter((r) => r.namespace === namespace)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));

    return {
      runs: filtered,
      lastSyncedAt: meta && meta.namespace === namespace ? meta.lastSyncedAt : null,
    };
  }

  async purgeForeignNamespaces(activeNamespace: string): Promise<void> {
    const db = await openOfflineDb();
    if (!db) return;
    const tx = db.transaction([STORE_RUNS, STORE_META], "readwrite");
    const runsStore = tx.objectStore(STORE_RUNS);
    const metaStore = tx.objectStore(STORE_META);
    const allRuns = await reqPromise<OfflineRunRecord[]>(runsStore.getAll());
    for (const item of allRuns) {
      if (item.namespace !== activeNamespace) {
        runsStore.delete(item.key);
      }
    }
    const meta = await reqPromise<{ id: string; namespace: string; lastSyncedAt: string } | undefined>(
      metaStore.get("active")
    );
    if (meta && meta.namespace !== activeNamespace) {
      metaStore.delete("active");
    }
    await txDone(tx);
  }

  async clearOfflineCache(): Promise<void> {
    const db = await openOfflineDb();
    if (!db) return;
    const tx = db.transaction([STORE_RUNS, STORE_META], "readwrite");
    tx.objectStore(STORE_RUNS).clear();
    tx.objectStore(STORE_META).clear();
    await txDone(tx);
  }
}

export class InMemoryOfflineStore implements OfflineStore {
  private runs = new Map<string, OfflineRunRecord>();
  private meta: { namespace: string; lastSyncedAt: string } | null = null;

  async reconcileOfflineRuns(namespace: string, records: OfflineRunRecord[]): Promise<void> {
    const now = new Date().toISOString();
    const keepKeys = new Set(records.map((r) => `${namespace}:${r.id}`));
    for (const [k, v] of this.runs.entries()) {
      if (v.namespace !== namespace || !keepKeys.has(k)) {
        this.runs.delete(k);
      }
    }
    for (const rec of records) {
      const key = `${namespace}:${rec.id}`;
      this.runs.set(key, {
        ...rec,
        namespace,
        key,
        lastSyncedAt: rec.lastSyncedAt || now,
      });
    }
    this.meta = { namespace, lastSyncedAt: now };
  }

  async upsertOfflineRun(namespace: string, record: OfflineRunRecord): Promise<void> {
    const now = new Date().toISOString();
    const key = `${namespace}:${record.id}`;
    this.runs.set(key, {
      ...record,
      namespace,
      key,
      lastSyncedAt: record.lastSyncedAt || now,
    });
    this.meta = { namespace, lastSyncedAt: now };
  }

  async removeOfflineRun(namespace: string, runId: string): Promise<void> {
    this.runs.delete(`${namespace}:${runId}`);
  }

  async readOfflineRuns(namespace: string): Promise<OfflineReadResult> {
    const runs = Array.from(this.runs.values())
      .filter((r) => r.namespace === namespace)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    return {
      runs,
      lastSyncedAt: this.meta && this.meta.namespace === namespace ? this.meta.lastSyncedAt : null,
    };
  }

  async purgeForeignNamespaces(activeNamespace: string): Promise<void> {
    for (const [k, v] of this.runs.entries()) {
      if (v.namespace !== activeNamespace) {
        this.runs.delete(k);
      }
    }
    if (this.meta && this.meta.namespace !== activeNamespace) {
      this.meta = null;
    }
  }

  async clearOfflineCache(): Promise<void> {
    this.runs.clear();
    this.meta = null;
  }
}

export function createInMemoryOfflineStore(): OfflineStore {
  return new InMemoryOfflineStore();
}
