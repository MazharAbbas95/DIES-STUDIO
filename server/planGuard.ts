import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from './auth.ts';
import { resolvePlanForUser } from './polarPlan.ts';

/**
 * Server-side plan enforcement + abuse controls.
 *
 * Previously the Free 20-operations/day limit and batch/compression file
 * caps were enforced only in the browser, so any signed-in user could call
 * the API directly for unlimited processing. This module is the server
 * source of truth:
 *  - plan is resolved live from Polar (cached in polarPlan.ts); when Polar
 *    cannot give a definitive answer the user is treated as Free
 *    (fail-closed for quota, never fail-open to unlimited).
 *  - Free: 20 operations per UTC day (batch/compression count per file),
 *    max 5 files per batch/compression request. Pro: unlimited ops,
 *    12 batch / 10 compression files.
 *  - A global processing semaphore caps concurrent heavy image work so a
 *    few users cannot exhaust the small Render instance (CPU/memory DoS).
 *
 * Counters are in-memory: they reset on deploy/restart and are per
 * instance. That is acceptable for the current single-instance deploy;
 * move to Firestore/Redis before scaling to multiple instances.
 */

export const FREE_DAILY_OPERATIONS = 20;
export const PLAN_FILE_CAPS = {
  free: { batch: 5, compression: 5 },
  pro: { batch: 12, compression: 10 },
} as const;

type Plan = 'free' | 'pro';

const dailyCounts = new Map<string, { day: string; count: number }>();

function utcDay(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function consumeDailyOperations(uid: string, weight: number, now = Date.now()): boolean {
  const day = utcDay(now);
  const entry = dailyCounts.get(uid);
  const current = entry && entry.day === day ? entry.count : 0;
  if (current + weight > FREE_DAILY_OPERATIONS) return false;
  dailyCounts.set(uid, { day, count: current + weight });
  if (dailyCounts.size > 10_000) {
    for (const [key, value] of dailyCounts) {
      if (value.day !== day) dailyCounts.delete(key);
    }
  }
  return true;
}

export async function effectivePlan(req: AuthenticatedRequest): Promise<Plan> {
  const uid = req.user?.uid || '';
  const email = (req.user?.email || '').trim().toLowerCase();
  if (!uid) return 'free';
  try {
    const plan = await resolvePlanForUser(uid, email);
    return plan === 'pro' ? 'pro' : 'free';
  } catch {
    return 'free';
  }
}

function quotaExceeded(res: Response): void {
  res.status(429).json({
    error:
      'Daily free limit reached (20 operations). Upgrade to Pro for unlimited operations — see Pricing.',
    code: 'FREE_LIMIT_REACHED',
  });
}

/** Middleware: consume `weight` operations for Free users before processing. */
export function operationGuard(weight = 1) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const uid = req.user?.uid;
    if (!uid) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const plan = await effectivePlan(req);
    if (plan === 'free' && !consumeDailyOperations(uid, weight)) {
      quotaExceeded(res);
      return;
    }
    next();
  };
}

/**
 * For batch/compression: enforce the per-request file cap for the plan and
 * consume one daily operation per file for Free users. Returns false when
 * the response has already been sent (caller must stop; temp files are
 * cleaned by the route's finally block).
 */
export async function enforceFilePlan(
  req: AuthenticatedRequest,
  res: Response,
  kind: 'batch' | 'compression',
  fileCount: number,
): Promise<boolean> {
  const uid = req.user?.uid;
  if (!uid) {
    res.status(401).json({ error: 'Authentication required.' });
    return false;
  }
  const plan = await effectivePlan(req);
  const cap = PLAN_FILE_CAPS[plan][kind];
  if (fileCount > cap) {
    res.status(403).json({
      error:
        plan === 'free'
          ? `Free plan allows up to ${cap} files per ${kind} request. Upgrade to Pro for up to ${PLAN_FILE_CAPS.pro[kind]}.`
          : `A maximum of ${cap} files is allowed per ${kind} request.`,
      code: 'PLAN_FILE_LIMIT',
    });
    return false;
  }
  if (plan === 'free' && !consumeDailyOperations(uid, fileCount)) {
    quotaExceeded(res);
    return false;
  }
  return true;
}

// --- Global processing concurrency cap (CPU/memory DoS protection) ---
const MAX_CONCURRENT = 2;
const MAX_QUEUED = 8;
const QUEUE_TIMEOUT_MS = 30_000;
let active = 0;
const waiters: Array<() => void> = [];

export function processingConcurrencyGuard(
  _req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  const acquire = (): void => {
    active += 1;
    let released = false;
    const release = (): void => {
      if (released) return;
      released = true;
      active = Math.max(0, active - 1);
      const nextWaiter = waiters.shift();
      if (nextWaiter) nextWaiter();
    };
    res.on('finish', release);
    res.on('close', release);
    next();
  };

  if (active < MAX_CONCURRENT) {
    acquire();
    return;
  }
  if (waiters.length >= MAX_QUEUED) {
    res.status(503).json({ error: 'The processing server is busy. Please try again in a moment.' });
    return;
  }
  let settled = false;
  const waiter = (): void => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    acquire();
  };
  const timer = setTimeout(() => {
    if (settled) return;
    settled = true;
    const idx = waiters.indexOf(waiter);
    if (idx >= 0) waiters.splice(idx, 1);
    if (!res.headersSent) {
      res.status(503).json({ error: 'The processing server is busy. Please try again in a moment.' });
    }
  }, QUEUE_TIMEOUT_MS);
  waiters.push(waiter);
}
