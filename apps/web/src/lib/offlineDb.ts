import type { ConversationDTO, MessageDTO, SendMessageInput } from '@chat/shared';

const DB_NAME = 'relay-offline-v1';
const DB_VERSION = 1;

export interface OutboxItem {
  clientId: string;
  conversationId: string;
  payload: SendMessageInput;
  createdAt: string;
}

const memConversations: { items: ConversationDTO[] } = { items: [] };
const memMessages = new Map<string, MessageDTO[]>();
const memDrafts = new Map<string, string>();
const memOutbox = new Map<string, OutboxItem>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) {
          db.createObjectStore('kv');
        }
        if (!db.objectStoreNames.contains('drafts')) {
          db.createObjectStore('drafts');
        }
        if (!db.objectStoreNames.contains('outbox')) {
          db.createObjectStore('outbox', { keyPath: 'clientId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

async function kvPut<T>(storeName: 'kv' | 'drafts', key: string, value: T): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function kvGet<T>(storeName: 'kv' | 'drafts', key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function kvDelete(storeName: 'kv' | 'drafts', key: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveConversationsCache(conversations: ConversationDTO[]): Promise<void> {
  memConversations.items = conversations.slice(0, 100);
  await kvPut('kv', 'conversations', memConversations.items);
}

export async function loadConversationsCache(): Promise<ConversationDTO[]> {
  const cached = await kvGet<ConversationDTO[]>('kv', 'conversations');
  if (Array.isArray(cached) && cached.length > 0) return cached;
  return memConversations.items;
}

export async function saveMessagesCache(conversationId: string, messages: MessageDTO[]): Promise<void> {
  const slice = messages.slice(-60);
  memMessages.set(conversationId, slice);
  await kvPut('kv', `messages:${conversationId}`, slice);
}

export async function loadMessagesCache(conversationId: string): Promise<MessageDTO[]> {
  const cached = await kvGet<MessageDTO[]>('kv', `messages:${conversationId}`);
  if (Array.isArray(cached) && cached.length > 0) return cached;
  return memMessages.get(conversationId) ?? [];
}

export async function saveDraft(conversationId: string, text: string): Promise<void> {
  if (!text) {
    await clearDraft(conversationId);
    return;
  }
  memDrafts.set(conversationId, text);
  await kvPut('drafts', conversationId, text);
}

export async function loadDraft(conversationId: string): Promise<string> {
  const cached = await kvGet<string>('drafts', conversationId);
  if (typeof cached === 'string') return cached;
  return memDrafts.get(conversationId) ?? '';
}

export async function clearDraft(conversationId: string): Promise<void> {
  memDrafts.delete(conversationId);
  await kvDelete('drafts', conversationId);
}

export async function enqueueOutbox(item: OutboxItem): Promise<void> {
  memOutbox.set(item.clientId, item);
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction('outbox', 'readwrite');
      tx.objectStore('outbox').put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function listOutbox(): Promise<OutboxItem[]> {
  const db = await openDb();
  if (!db) {
    return Array.from(memOutbox.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  return new Promise<OutboxItem[]>((resolve) => {
    try {
      const tx = db.transaction('outbox', 'readonly');
      const req = tx.objectStore('outbox').getAll();
      req.onsuccess = () => {
        const items = Array.isArray(req.result) ? (req.result as OutboxItem[]) : [];
        items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        resolve(items);
      };
      req.onerror = () =>
        resolve(Array.from(memOutbox.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
    } catch {
      resolve(Array.from(memOutbox.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
    }
  });
}

export async function removeOutbox(clientId: string): Promise<void> {
  memOutbox.delete(clientId);
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction('outbox', 'readwrite');
      tx.objectStore('outbox').delete(clientId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function resetOfflineMemoryForTests(): void {
  memConversations.items = [];
  memMessages.clear();
  memDrafts.clear();
  memOutbox.clear();
}

export async function clearOfflineCache(): Promise<void> {
  memConversations.items = [];
  memMessages.clear();
  memDrafts.clear();
  memOutbox.clear();
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const storeNames = ['kv', 'drafts', 'outbox'].filter((s) =>
        db.objectStoreNames.contains(s),
      );
      if (storeNames.length === 0) {
        resolve();
        return;
      }
      const tx = db.transaction(storeNames, 'readwrite');
      for (const name of storeNames) {
        tx.objectStore(name).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
