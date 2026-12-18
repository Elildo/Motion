/**
 * StorageManager
 * IndexedDB + synchronous localStorage backup for instant auto-save,
 * browser persistence across reloads, and project recovery.
 */

const DB_NAME = 'MotionVectorStudioDB';
const DB_VERSION = 1;
const STORE_NAME = 'projects';
const ACTIVE_SESSION_KEY = 'mvs_active_session_v1';

export class StorageManager {
  constructor() {
    this._dbPromise = null;
  }

  _open() {
    if (this._dbPromise) return this._dbPromise;
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB indisponível neste navegador.'));
    }

    this._dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this._dbPromise;
  }

  saveSyncSnapshot(id, name, serializedJson, currentFrame = 0) {
    if (typeof localStorage === 'undefined') return false;
    try {
      localStorage.setItem(
        ACTIVE_SESSION_KEY,
        JSON.stringify({
          id,
          name,
          json: serializedJson,
          currentFrame,
          updatedAt: Date.now(),
        })
      );
      return true;
    } catch {
      // QuotaExceededError or private browsing restriction — IndexedDB still handles large projects
      return false;
    }
  }

  getSyncSnapshot() {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(ACTIVE_SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.json ? parsed : null;
    } catch {
      return null;
    }
  }

  async saveProject(id, name, serializedJson, currentFrame = 0) {
    this.saveSyncSnapshot(id, name, serializedJson, currentFrame);
    const db = await this._open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({
        id,
        name,
        json: serializedJson,
        currentFrame,
        updatedAt: Date.now(),
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async loadProject(id) {
    const db = await this._open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async getLatestSession() {
    const syncSnap = this.getSyncSnapshot();
    try {
      const items = await this.listProjects();
      const dbLatest = items[0] || null;
      if (syncSnap && dbLatest) {
        return syncSnap.updatedAt >= dbLatest.updatedAt ? syncSnap : dbLatest;
      }
      return syncSnap || dbLatest;
    } catch {
      return syncSnap;
    }
  }

  async listProjects() {
    const db = await this._open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (req.result || []).sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async deleteProject(id) {
    const syncSnap = this.getSyncSnapshot();
    if (syncSnap && syncSnap.id === id && typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(ACTIVE_SESSION_KEY);
      } catch {
        // ignore
      }
    }
    const db = await this._open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }
}
