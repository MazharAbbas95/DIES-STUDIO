import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type {
  CustomPreset,
  OutputFormat,
  ProcessingHistoryRecord,
  UserProfile,
} from '../types/dies';

function clampString(val: string, maxLen: number, fallback = ''): string {
  const clean = (val ?? '').trim();
  if (!clean) return fallback;
  return clean.slice(0, maxLen);
}

function sanitizeMap(obj: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!obj || typeof obj !== 'object') return {};
  const entries = Object.entries(obj)
    .filter(([, v]) => v !== undefined && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'))
    .slice(0, 20);
  return Object.fromEntries(entries);
}

export async function getOrCreateUserProfile(): Promise<UserProfile | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;

  const docPath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }

    const profile: UserProfile = {
      uid: user.uid,
      displayName: clampString(user.displayName || user.email?.split('@')[0] || 'DIES User', 100, 'DIES User'),
      email: clampString(user.email || 'user@dies.local', 254, 'user@dies.local'),
      ...(user.photoURL ? { photoURL: clampString(user.photoURL, 500) } : {}),
      defaultExportFormat: 'png',
      defaultJpegQuality: 92,
      theme: 'light',
      plan: 'free',
    };

    await setDoc(ref, {
      ...profile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function updateUserProfileSettings(
  updates: Partial<Pick<UserProfile, 'displayName' | 'defaultExportFormat' | 'defaultJpegQuality' | 'theme'>>
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const docPath = `users/${user.uid}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof updates.displayName === 'string') {
    payload.displayName = clampString(updates.displayName, 100, 'DIES User');
  }
  if (updates.defaultExportFormat && ['png', 'jpeg', 'webp'].includes(updates.defaultExportFormat)) {
    payload.defaultExportFormat = updates.defaultExportFormat;
  }
  if (typeof updates.defaultJpegQuality === 'number') {
    payload.defaultJpegQuality = Math.min(100, Math.max(50, Math.round(updates.defaultJpegQuality)));
  }
  if (updates.theme && ['light', 'dark'].includes(updates.theme)) {
    payload.theme = updates.theme;
  }

  try {
    await getOrCreateUserProfile();
    await updateDoc(doc(db, 'users', user.uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function recordProcessingHistory(
  entry: Omit<ProcessingHistoryRecord, 'id' | 'ownerId' | 'createdAt'>
): Promise<string | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;

  const colPath = 'processingHistory';
  const payload: Record<string, unknown> = {
    ownerId: user.uid,
    originalFilename: clampString(entry.originalFilename, 200, 'image.png'),
    imageWidth: Math.max(1, Math.min(20000, Math.round(entry.imageWidth || 1))),
    imageHeight: Math.max(1, Math.min(20000, Math.round(entry.imageHeight || 1))),
    module: entry.module,
    operation: clampString(entry.operation, 80, 'custom'),
    operationLabel: clampString(entry.operationLabel, 120, 'Image Operation'),
    parametersSummary: clampString(entry.parametersSummary, 500, ''),
    parameters: sanitizeMap(entry.parameters),
    outputFormat: (['png', 'jpeg', 'webp'].includes(entry.outputFormat) ? entry.outputFormat : 'png') as OutputFormat,
    processingMs: Math.max(0, Math.min(120000, Number(entry.processingMs.toFixed(1)))),
    status: entry.status === 'failed' ? 'failed' : 'completed',
    createdAt: serverTimestamp(),
  };

  if (typeof entry.mse === 'number' && Number.isFinite(entry.mse)) {
    payload.mse = Math.max(0, Math.min(65025, Number(entry.mse.toFixed(3))));
  }
  if (typeof entry.psnr === 'number' && Number.isFinite(entry.psnr)) {
    payload.psnr = Math.max(0, Math.min(200, Number(entry.psnr.toFixed(2))));
  }
  if (typeof entry.ssim === 'number' && Number.isFinite(entry.ssim)) {
    payload.ssim = Math.max(-1, Math.min(1, Number(entry.ssim.toFixed(4))));
  }

  try {
    const docRef = await addDoc(collection(db, colPath), payload);
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, colPath);
  }
}

function timestampToMs(ts: unknown): number {
  if (!ts || typeof ts !== 'object') return 0;
  if ('seconds' in ts && typeof (ts as { seconds: unknown }).seconds === 'number') {
    return (ts as { seconds: number }).seconds * 1000;
  }
  if ('toMillis' in ts && typeof (ts as { toMillis: unknown }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export async function fetchProcessingHistory(maxItems = 50): Promise<ProcessingHistoryRecord[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];

  const colPath = 'processingHistory';
  try {
    const safeLimit = Math.min(100, Math.max(1, maxItems));
    const q = query(
      collection(db, colPath),
      where('ownerId', '==', user.uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ProcessingHistoryRecord, 'id'>),
      }))
      .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt))
      .slice(0, safeLimit);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function deleteProcessingHistoryRecord(recordId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const docPath = `processingHistory/${recordId}`;
  try {
    await deleteDoc(doc(db, 'processingHistory', recordId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function fetchCustomPresets(): Promise<CustomPreset[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];

  const colPath = 'presets';
  try {
    const q = query(
      collection(db, colPath),
      where('ownerId', '==', user.uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<CustomPreset, 'id'>),
      }))
      .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function createCustomPreset(
  preset: Pick<CustomPreset, 'name' | 'description' | 'module' | 'parameters'>
): Promise<string | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;

  const colPath = 'presets';
  try {
    const docRef = await addDoc(collection(db, colPath), {
      ownerId: user.uid,
      name: clampString(preset.name, 80, 'Custom Preset'),
      description: clampString(preset.description, 240, ''),
      module: preset.module,
      parameters: sanitizeMap(preset.parameters),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, colPath);
  }
}

export async function deleteCustomPreset(presetId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const docPath = `presets/${presetId}`;
  try {
    await deleteDoc(doc(db, 'presets', presetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

/** Count today's completed+failed processing runs from history (local day). */
export async function countTodayOperations(): Promise<number> {
  const records = await fetchProcessingHistory(100);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return records.filter((r) => timestampToMs(r.createdAt) >= start.getTime()).length;
}

/** Pro waitlist capture (pricing page). No read access from clients. */
export async function joinProWaitlist(email: string): Promise<void> {
  const clean = clampString(email, 254).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) {
    throw new Error('Please enter a valid email address.');
  }
  await addDoc(collection(db, 'proWaitlist'), {
    email: clean,
    uid: auth.currentUser?.uid || '',
    createdAt: serverTimestamp(),
  });
}
