import crypto from 'crypto';

export type ArtifactKind = 'source' | 'output';

export interface StoredArtifact {
  id: string;
  ownerId: string;
  kind: ArtifactKind;
  buffer: Buffer;
  contentType: string;
  filename: string;
  createdAt: number;
}

const TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_TOTAL_BYTES = 160 * 1024 * 1024; // 160 MB cap
const MAX_ITEMS = 100;

const store = new Map<string, StoredArtifact>();
let totalBytes = 0;

function removeEntry(id: string): void {
  const existing = store.get(id);
  if (!existing) return;
  totalBytes = Math.max(0, totalBytes - existing.buffer.length);
  store.delete(id);
}

export function pruneArtifacts(now = Date.now()): void {
  for (const [id, item] of store.entries()) {
    if (now - item.createdAt > TTL_MS) {
      removeEntry(id);
    }
  }
  // Evict oldest entries first if over count or memory budget
  while (store.size > MAX_ITEMS || totalBytes > MAX_TOTAL_BYTES) {
    const oldestKey = store.keys().next().value;
    if (!oldestKey) break;
    removeEntry(oldestKey);
  }
}

export function saveArtifact(
  ownerId: string,
  buffer: Buffer,
  contentType: string,
  filename: string,
  kind: ArtifactKind = 'output'
): string {
  pruneArtifacts();
  const id = crypto.randomUUID();
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'output.bin';
  const entry: StoredArtifact = {
    id,
    ownerId,
    kind,
    buffer,
    contentType,
    filename: safeName,
    createdAt: Date.now(),
  };
  store.set(id, entry);
  totalBytes += buffer.length;
  pruneArtifacts();
  return id;
}

export function getArtifactForOwner(
  id: string,
  ownerId: string,
  expectedKind?: ArtifactKind
): StoredArtifact | null {
  pruneArtifacts();
  const item = store.get(id);
  if (!item) return null;
  if (item.ownerId !== ownerId) return null;
  if (expectedKind && item.kind !== expectedKind) return null;
  // Refresh position for basic LRU feel
  store.delete(id);
  store.set(id, item);
  return item;
}

// Background cleanup that never blocks process exit
const timer = setInterval(() => pruneArtifacts(), 5 * 60 * 1000);
if (typeof timer.unref === 'function') {
  timer.unref();
}
