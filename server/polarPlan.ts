import type { Response } from 'express';
import type { AuthenticatedRequest } from './auth.ts';

/**
 * GET /api/plan — resolve the signed-in user's plan directly from Polar.
 *
 * This is the primary plan source: it needs only a Polar organization
 * access token (POLAR_ACCESS_TOKEN, scopes customers:read +
 * subscriptions:read) and no Firebase service account. The client falls
 * back to the Firestore profile.plan whenever this returns plan: null
 * (token not configured, Polar unreachable, or identity inconclusive).
 *
 * Identity comes from the verified Firebase ID token (requireFirebaseAuth
 * runs before this handler); an ?email= query param, if present, must
 * match the token email. Matching against Polar, in order:
 *   1. Customers filtered by the token email (also accepting a customer
 *      whose metadata.reference_id / external_id equals the uid), then
 *      that customer's active subscriptions.
 *   2. If no customer matches the email (e.g. checkout used a different
 *      email), scan active subscriptions for metadata.reference_id = uid
 *      (the checkout link appends reference_id=<uid>), capped at
 *      MAX_SCAN_PAGES pages of 100.
 * An active/trialing subscription (or a canceled one still inside its
 * paid period) means 'pro'; otherwise 'free'.
 *
 * Definitive answers are cached per uid for 5 minutes.
 */

const POLAR_API_BASE = 'https://api.polar.sh/v1';
const PAGE_LIMIT = 100;
const MAX_SCAN_PAGES = 10;
const REQUEST_TIMEOUT_MS = 8_000;
const CACHE_TTL_MS = 5 * 60_000;

type Plan = 'pro' | 'free';

interface PolarCustomer {
  id?: string;
  email?: string;
  external_id?: string;
  metadata?: Record<string, unknown>;
}

interface PolarSubscription {
  id?: string;
  status?: string;
  active?: boolean;
  cancel_at_period_end?: boolean;
  current_period_end?: string;
  customer_id?: string;
  customer?: PolarCustomer;
  metadata?: Record<string, unknown>;
}

interface PolarList<T> {
  items?: T[];
  pagination?: { total_count?: number; max_page?: number };
}

const planCache = new Map<string, { plan: Plan; expiresAt: number }>();

function referenceIdOf(metadata: Record<string, unknown> | undefined): string {
  return typeof metadata?.reference_id === 'string' ? metadata.reference_id : '';
}

async function polarGet<T>(token: string, pathAndQuery: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${POLAR_API_BASE}${pathAndQuery}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Polar API ${res.status} for ${pathAndQuery.split('?')[0]}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch every page of a Polar list endpoint (limit=100), up to maxPages. */
async function polarListAll<T>(token: string, baseQuery: string, maxPages: number): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const sep = baseQuery.includes('?') ? '&' : '?';
    const data = await polarGet<PolarList<T>>(
      token,
      `${baseQuery}${sep}limit=${PAGE_LIMIT}&page=${page}`,
    );
    const batch = Array.isArray(data.items) ? data.items : [];
    items.push(...batch);
    const maxPage = data.pagination?.max_page;
    if (batch.length < PAGE_LIMIT || (typeof maxPage === 'number' && page >= maxPage)) break;
  }
  return items;
}

function isEntitled(sub: PolarSubscription): boolean {
  if (sub.status === 'active' || sub.status === 'trialing') return true;
  // Canceled in Polar = cancel at period end; access continues until the
  // paid period actually ends (then the subscription is revoked).
  if (sub.status === 'canceled') {
    if (sub.active === true) return true;
    const end = sub.current_period_end ? Date.parse(sub.current_period_end) : NaN;
    return Number.isFinite(end) && end > Date.now();
  }
  return false;
}

function customerMatches(customer: PolarCustomer, uid: string, email: string): boolean {
  if (email && (customer.email || '').trim().toLowerCase() === email) return true;
  if (referenceIdOf(customer.metadata) === uid) return true;
  return Boolean(customer.external_id) && customer.external_id === uid;
}

function subscriptionMatches(
  sub: PolarSubscription,
  uid: string,
  email: string,
  knownCustomerIds: Set<string>,
): boolean {
  if (referenceIdOf(sub.metadata) === uid) return true;
  if (sub.customer && customerMatches(sub.customer, uid, email)) return true;
  return Boolean(sub.customer_id) && knownCustomerIds.has(sub.customer_id as string);
}

async function resolvePlanFromPolar(token: string, uid: string, email: string): Promise<Plan | null> {
  const customerIds = new Set<string>();

  if (email) {
    const customers = await polarListAll<PolarCustomer>(
      token,
      `/customers?email=${encodeURIComponent(email)}`,
      MAX_SCAN_PAGES,
    );
    for (const customer of customers) {
      if (customer.id && customerMatches(customer, uid, email)) customerIds.add(customer.id);
    }
    for (const customerId of customerIds) {
      const subs = await polarListAll<PolarSubscription>(
        token,
        `/subscriptions?customer_id=${encodeURIComponent(customerId)}&active=true`,
        MAX_SCAN_PAGES,
      );
      if (subs.some((sub) => isEntitled(sub) && subscriptionMatches(sub, uid, email, customerIds))) {
        return 'pro';
      }
    }
    if (customerIds.size > 0) return 'free';
  }

  // No customer under the token email: the checkout may have used another
  // email, but it carried reference_id=<uid> into subscription metadata.
  const activeSubs = await polarListAll<PolarSubscription>(
    token,
    '/subscriptions?active=true',
    MAX_SCAN_PAGES,
  );
  const found = activeSubs.some(
    (sub) => isEntitled(sub) && subscriptionMatches(sub, uid, email, customerIds),
  );
  if (found) return 'pro';
  // Without an email the capped scan is the only evidence; a miss is
  // inconclusive, so let the client fall back to the Firestore profile.
  return email ? 'free' : null;
}

export async function resolvePlanForUser(uid: string, email: string): Promise<Plan | null> {
  const token = (process.env.POLAR_ACCESS_TOKEN || '').trim();
  if (!token || !uid) return null;
  const cached = planCache.get(uid);
  if (cached && cached.expiresAt > Date.now()) return cached.plan;
  const plan = await resolvePlanFromPolar(token, uid, email);
  if (plan) planCache.set(uid, { plan, expiresAt: Date.now() + CACHE_TTL_MS });
  return plan;
}

export async function planHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const uid = req.user?.uid || '';
  const email = (req.user?.email || '').trim().toLowerCase();
  if (!uid) {
    res.status(401).json({ plan: null, error: 'Authentication required.' });
    return;
  }

  const queryEmail = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';
  if (queryEmail && queryEmail !== email) {
    res.status(403).json({ plan: null, error: 'Email does not match the signed-in user.' });
    return;
  }

  const token = (process.env.POLAR_ACCESS_TOKEN || '').trim();
  if (!token) {
    res.status(200).json({ plan: null, source: 'unconfigured' });
    return;
  }

  try {
    const plan = await resolvePlanForUser(uid, email);
    if (plan) {
      res.status(200).json({ plan, source: 'polar' });
    } else {
      res.status(200).json({ plan: null, source: 'inconclusive' });
    }
  } catch (err) {
    console.error('[Polar] plan lookup failed:', err instanceof Error ? err.message : 'unknown');
    res.status(200).json({ plan: null, source: 'error' });
  }
}
