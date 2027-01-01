import crypto from 'crypto';
import type { Request, Response } from 'express';
import { SignJWT, importPKCS8 } from 'jose';
import fs from 'fs';
import path from 'path';

/**
 * Polar webhook: POST /api/webhooks/polar
 *
 * Verifies the Standard Webhooks signature (webhook-id / webhook-timestamp /
 * webhook-signature headers, HMAC-SHA256 over `${id}.${timestamp}.${rawBody}`),
 * then syncs the user's Firestore profile plan:
 *   subscription.created / subscription.active / order.paid  -> plan 'pro'
 *   subscription.canceled / subscription.revoked             -> plan 'free'
 * (canceled keeps access until period end in Polar; 'revoked' is when access
 * actually ends. We downgrade on canceled only if status is not active.)
 *
 * User matching: checkout link carries ?customer_email=...&reference_id=<uid>
 * (reference_id is copied into subscription/order metadata). We match by
 * metadata.reference_id first, then by customer email against users.email.
 *
 * Firestore writes use the REST API with a service account
 * (FIREBASE_SERVICE_ACCOUNT_JSON env, full JSON string). Admin writes bypass
 * security rules, so clients still cannot set their own plan.
 *
 * The service account is OPTIONAL: plan resolution primarily happens live
 * via GET /api/plan (server/polarPlan.ts, Polar access token only). Without
 * FIREBASE_SERVICE_ACCOUNT_JSON — or without POLAR_WEBHOOK_SECRET — this
 * endpoint just logs and acks 200 so Polar does not retry/disable it.
 */

const ACTIVATING = new Set(['subscription.created', 'subscription.active', 'order.paid']);
const DEACTIVATING = new Set(['subscription.canceled', 'subscription.revoked']);

function secretKeyCandidates(secret: string): Buffer[] {
  const candidates: Buffer[] = [Buffer.from(secret, 'utf-8')];
  for (const prefix of ['whsec_', 'polar_whs_']) {
    if (secret.startsWith(prefix)) {
      const rest = secret.slice(prefix.length);
      candidates.push(Buffer.from(rest, 'utf-8'));
      try {
        const decoded = Buffer.from(rest, 'base64');
        if (decoded.length > 0) candidates.push(decoded);
      } catch { /* ignore */ }
    }
  }
  return candidates;
}

export function verifyPolarSignature(
  rawBody: Buffer,
  headers: Record<string, string | string[] | undefined>,
  secret: string,
): boolean {
  const id = String(headers['webhook-id'] || '');
  const timestamp = String(headers['webhook-timestamp'] || '');
  const signatureHeader = String(headers['webhook-signature'] || '');
  if (!id || !timestamp || !signatureHeader) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) return false;

  const signed = Buffer.concat([Buffer.from(`${id}.${timestamp}.`, 'utf-8'), rawBody]);
  const provided = signatureHeader.split(' ').map((part) => {
    const [version, sig] = part.split(',');
    return version === 'v1' ? sig : '';
  }).filter(Boolean);
  if (provided.length === 0) return false;

  for (const key of secretKeyCandidates(secret)) {
    const expected = crypto.createHmac('sha256', key).update(signed).digest();
    for (const sig of provided) {
      try {
        const given = Buffer.from(sig, 'base64');
        if (given.length === expected.length && crypto.timingSafeEqual(given, expected)) return true;
      } catch { /* ignore malformed */ }
    }
  }
  return false;
}

// --- Firestore REST (service account) ---

interface ServiceAccount { client_email: string; private_key: string; project_id?: string }

let cachedToken: { token: string; expiresAt: number } | null = null;

function loadServiceAccount(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.client_email && parsed?.private_key) return parsed as ServiceAccount;
  } catch { /* fall through */ }
  return null;
}

function firestoreBase(): { projectId: string; databaseId: string } {
  let projectId = process.env.FIREBASE_PROJECT_ID || '';
  let databaseId = process.env.FIRESTORE_DATABASE_ID || '(default)';
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      if (!projectId && typeof raw?.projectId === 'string') projectId = raw.projectId;
      if (!process.env.FIRESTORE_DATABASE_ID && typeof raw?.firestoreDatabaseId === 'string') {
        databaseId = raw.firestoreDatabaseId;
      }
    }
  } catch { /* ignore */ }
  return { projectId, databaseId };
}

async function getAccessToken(sa: ServiceAccount): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token;
  const key = await importPKCS8(sa.private_key.replace(/\\n/g, '\n'), 'RS256');
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/datastore' })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.client_email)
    .setSubject(sa.client_email)
    .setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) throw new Error(`Google OAuth token exchange failed (${res.status})`);
  const data = (await res.json()) as { access_token: string; expires_in?: number };
  cachedToken = { token: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return cachedToken.token;
}

async function findUserDocByEmail(
  token: string, projectId: string, databaseId: string, email: string,
): Promise<string | null> {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'users' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'email' },
            op: 'EQUAL',
            value: { stringValue: email },
          },
        },
        limit: 1,
      },
    }),
  });
  if (!res.ok) throw new Error(`Firestore query failed (${res.status})`);
  const rows = (await res.json()) as Array<{ document?: { name?: string } }>;
  return rows.find((r) => r.document?.name)?.document?.name ?? null;
}

async function patchUserPlan(
  token: string, docName: string,
  fields: Record<string, string>,
): Promise<void> {
  const mask = Object.keys(fields).map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&');
  const body = {
    fields: Object.fromEntries(
      Object.entries(fields).map(([k, v]) => [k, k === 'updatedAt' ? { timestampValue: v } : { stringValue: v }]),
    ),
  };
  const res = await fetch(`https://firestore.googleapis.com/v1/${docName}?${mask}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Firestore patch failed (${res.status})`);
}

// --- Handler ---

interface PolarEvent {
  type?: string;
  data?: {
    id?: string;
    status?: string;
    customer_id?: string;
    customer?: { id?: string; email?: string; external_id?: string };
    metadata?: Record<string, unknown>;
    subscription_id?: string;
  };
}

export async function polarWebhookHandler(req: Request, res: Response): Promise<void> {
  const secret = process.env.POLAR_WEBHOOK_SECRET || '';
  const rawBody: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body ?? {}));
  if (secret) {
    if (!verifyPolarSignature(rawBody, req.headers, secret)) {
      res.status(401).json({ error: 'Invalid signature' });
      return;
    }
  } else {
    // No secret configured: nothing is written without a service account
    // anyway, and plan comes from GET /api/plan, so ack as a no-op.
    console.warn('[Polar] POLAR_WEBHOOK_SECRET not set; acking webhook as no-op');
    res.status(200).json({ received: true, synced: false, reason: 'webhook-secret-not-configured' });
    return;
  }

  let event: PolarEvent;
  try {
    event = JSON.parse(rawBody.toString('utf-8')) as PolarEvent;
  } catch {
    res.status(400).json({ error: 'Invalid JSON' });
    return;
  }

  const type = event.type || '';
  const data = event.data || {};
  // subscription.canceled: access continues until period end unless status
  // already shows it ended; subscription.revoked always ends access.
  let plan: 'pro' | 'free' | null = null;
  if (ACTIVATING.has(type)) plan = 'pro';
  else if (type === 'subscription.revoked') plan = 'free';
  else if (type === 'subscription.canceled' && data.status !== 'active') plan = 'free';

  if (!plan) {
    res.status(200).json({ received: true, ignored: type });
    return;
  }

  const email = (data.customer?.email || '').trim().toLowerCase();
  const referenceId = typeof data.metadata?.reference_id === 'string' ? data.metadata.reference_id : '';
  const externalId = data.customer?.external_id || '';

  const sa = loadServiceAccount();
  if (!sa) {
    // Signature already verified above. Without a service account we cannot
    // write Firestore, but GET /api/plan resolves the plan live from Polar,
    // so ack 200 (no Polar retries) and log for visibility.
    console.log(`[Polar] ${type} -> plan=${plan} (no FIREBASE_SERVICE_ACCOUNT_JSON; acking no-op, /api/plan is source of truth)`);
    res.status(200).json({ received: true, synced: false, reason: 'service-account-not-configured', plan });
    return;
  }

  try {
    const { projectId, databaseId } = firestoreBase();
    const token = await getAccessToken(sa);
    let docName: string | null = null;
    const uid = referenceId || externalId;
    if (uid && /^[a-zA-Z0-9_-]+$/.test(uid)) {
      docName = `projects/${projectId}/databases/${databaseId}/documents/users/${uid}`;
    } else if (email) {
      docName = await findUserDocByEmail(token, projectId, databaseId, email);
    }
    if (!docName) {
      // Ack so Polar does not retry forever; log for manual reconciliation.
      console.warn(`[Polar] ${type}: no matching user (email=${email || 'none'})`);
      res.status(200).json({ received: true, matched: false });
      return;
    }
    const fields: Record<string, string> = {
      plan,
      updatedAt: new Date().toISOString(),
    };
    const customerId = data.customer?.id || data.customer_id;
    if (customerId) fields.polarCustomerId = customerId;
    const subscriptionId = type.startsWith('subscription.') ? data.id : data.subscription_id;
    if (subscriptionId) fields.polarSubscriptionId = subscriptionId;
    await patchUserPlan(token, docName, fields);
    console.log(`[Polar] ${type} -> plan=${plan} for ${docName.split('/').pop()}`);
    res.status(200).json({ received: true, plan });
  } catch (err) {
    console.error('[Polar] webhook handling failed:', err instanceof Error ? err.message : 'unknown');
    // 500 so Polar retries delivery.
    res.status(500).json({ error: 'Webhook processing failed' });
  }
}
