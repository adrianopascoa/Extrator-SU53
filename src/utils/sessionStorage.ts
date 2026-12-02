import type { SavedExtractionSession } from '../components/SessionHistoryModal';
import {
  BatchExtractionResult,
  ExtractedField,
  ExtractedObject,
} from '../types/su53';
import { createSafeUserValuesMap } from './su53Parser';

const LEGACY_HISTORY_STORAGE_KEY = 'sap_su53_local_sessions_v1';
const DB_NAME = 'su53_extractor_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const SESSIONS_KEY = 'sessions_v1';
export const MAX_SAVED_SESSIONS = 8;

function isValidExtractedField(entry: unknown): entry is ExtractedField {
  if (!entry || typeof entry !== 'object') return false;
  const field = entry as Partial<ExtractedField>;
  if (
    typeof field.name !== 'string' ||
    !Array.isArray(field.values) ||
    !field.values.every((v) => typeof v === 'string')
  ) {
    return false;
  }
  if (field.valuesByUser !== undefined) {
    if (!field.valuesByUser || typeof field.valuesByUser !== 'object') {
      return false;
    }
  }
  return true;
}

function isValidExtractedObject(entry: unknown): entry is ExtractedObject {
  if (!entry || typeof entry !== 'object') return false;
  const obj = entry as Partial<ExtractedObject>;
  return (
    typeof obj.name === 'string' &&
    Array.isArray(obj.fields) &&
    obj.fields.every(isValidExtractedField) &&
    Array.isArray(obj.users) &&
    obj.users.every((u) => typeof u === 'string')
  );
}

function isValidSavedSession(entry: unknown): entry is SavedExtractionSession {
  if (!entry || typeof entry !== 'object') return false;
  const candidate = entry as Partial<SavedExtractionSession>;
  if (
    typeof candidate.id !== 'string' ||
    typeof candidate.createdAt !== 'string' ||
    !Array.isArray(candidate.fileNames) ||
    !candidate.fileNames.every((f) => typeof f === 'string') ||
    !candidate.result ||
    typeof candidate.result !== 'object'
  ) {
    return false;
  }
  const res = candidate.result as Partial<BatchExtractionResult>;
  if (
    !Array.isArray(res.objects) ||
    !res.objects.every(isValidExtractedObject) ||
    !Array.isArray(res.detectedCriticals) ||
    !res.detectedCriticals.every((c) => typeof c === 'string') ||
    !res.metadata ||
    typeof res.metadata !== 'object'
  ) {
    return false;
  }
  const meta = res.metadata;
  return (
    typeof meta.user === 'string' &&
    Array.isArray(meta.users) &&
    meta.users.every((u) => typeof u === 'string') &&
    typeof meta.sys === 'string' &&
    typeof meta.rowLabel === 'string'
  );
}

function sanitizeSavedSession(session: SavedExtractionSession): SavedExtractionSession {
  return {
    ...session,
    result: {
      ...session.result,
      objects: session.result.objects.map((obj) => ({
        ...obj,
        fields: obj.fields.map((f) => ({
          ...f,
          valuesByUser: f.valuesByUser
            ? createSafeUserValuesMap(f.valuesByUser)
            : undefined,
        })),
      })),
    },
  };
}

function parseAndSanitizeSessionArray(raw: unknown): SavedExtractionSession[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isValidSavedSession)
    .slice(0, MAX_SAVED_SESSIONS)
    .map(sanitizeSavedSession);
}

function toCloneableSessions(
  sessions: SavedExtractionSession[]
): SavedExtractionSession[] {
  return sessions.slice(0, MAX_SAVED_SESSIONS).map((session) => ({
    ...session,
    result: {
      ...session.result,
      objects: session.result.objects.map((obj) => ({
        ...obj,
        fields: obj.fields.map((f) => {
          if (!f.valuesByUser) return f;
          const plainMap: Record<string, string[]> = {};
          for (const key of Object.keys(f.valuesByUser)) {
            plainMap[key] = [...f.valuesByUser[key]];
          }
          return { ...f, valuesByUser: plainMap };
        }),
      })),
    },
  }));
}

function readLegacyLocalStorageSessions(): SavedExtractionSession[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    return parseAndSanitizeSessionArray(JSON.parse(raw));
  } catch {
    return [];
  }
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openSessionsDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

async function idbGetSessions(db: IDBDatabase): Promise<unknown> {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(SESSIONS_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (err) {
      reject(err);
    }
  });
}

async function idbPutSessions(
  db: IDBDatabase,
  sessions: SavedExtractionSession[]
): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(toCloneableSessions(sessions), SESSIONS_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    } catch (err) {
      reject(err);
    }
  });
}

export async function loadSavedSessionsAsync(): Promise<SavedExtractionSession[]> {
  const db = await openSessionsDb();
  if (!db) {
    return readLegacyLocalStorageSessions();
  }

  try {
    const stored = await idbGetSessions(db);
    if (Array.isArray(stored)) {
      return parseAndSanitizeSessionArray(stored);
    }

    // Migração transparente de sessões antigas do localStorage para IndexedDB
    const legacy = readLegacyLocalStorageSessions();
    if (legacy.length > 0) {
      await idbPutSessions(db, legacy);
      try {
        window.localStorage.removeItem(LEGACY_HISTORY_STORAGE_KEY);
      } catch {
        // Ignora caso localStorage esteja bloqueado
      }
    }
    return legacy;
  } catch {
    return readLegacyLocalStorageSessions();
  }
}

export async function saveSavedSessionsAsync(
  sessions: SavedExtractionSession[]
): Promise<void> {
  const limited = sessions.slice(0, MAX_SAVED_SESSIONS);
  const db = await openSessionsDb();
  if (db) {
    try {
      await idbPutSessions(db, limited);
      return;
    } catch {
      // Fallback para localStorage se IndexedDB falhar em tempo de execução
    }
  }

  try {
    window.localStorage.setItem(
      LEGACY_HISTORY_STORAGE_KEY,
      JSON.stringify(toCloneableSessions(limited))
    );
  } catch {
    // Ignora erro caso armazenamento esteja bloqueado/cheio
  }
}
