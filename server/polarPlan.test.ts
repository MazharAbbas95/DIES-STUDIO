import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { planHandler } from './polarPlan.ts';
import { polarWebhookHandler } from './polarWebhook.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */

function fakeRes() {
  const res: any = { statusCode: 0, body: undefined };
  res.status = (code: number) => { res.statusCode = code; return res; };
  res.json = (body: unknown) => { res.body = body; return res; };
  return res;
}

function fakeReq(uid: string, email?: string, query: Record<string, string> = {}) {
  return { user: { uid, email, emailVerified: true }, query } as any;
}

type Route = (url: string) => { status?: number; json: unknown } | undefined;

function mockPolar(t: import('node:test').TestContext, route: Route) {
  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: any) => {
    const url = String(input);
    calls.push(url);
    const hit = route(url);
    if (!hit) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify(hit.json), {
      status: hit.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  t.after(() => { globalThis.fetch = original; });
  return calls;
}

function list(items: unknown[]) {
  return { items, pagination: { total_count: items.length, max_page: 1 } };
}

test('unconfigured token returns plan null', async (t) => {
  delete process.env.POLAR_ACCESS_TOKEN;
  const res = fakeRes();
  await planHandler(fakeReq('u-unconfigured', 'a@example.com'), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { plan: null, source: 'unconfigured' });
});

test('query email must match token email', async () => {
  process.env.POLAR_ACCESS_TOKEN = 'test-token';
  const res = fakeRes();
  await planHandler(fakeReq('u-mismatch', 'a@example.com', { email: 'b@example.com' }), res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.plan, null);
});

test('active subscription for email-matched customer is pro', async (t) => {
  process.env.POLAR_ACCESS_TOKEN = 'test-token';
  const calls = mockPolar(t, (url) => {
    if (url.includes('/v1/customers?')) {
      assert.match(url, /email=a%40example\.com/);
      assert.match(url, /limit=100/);
      return { json: list([{ id: 'cust_1', email: 'A@Example.com' }]) };
    }
    if (url.includes('/v1/subscriptions?')) {
      assert.match(url, /customer_id=cust_1/);
      assert.match(url, /active=true/);
      return { json: list([{ id: 'sub_1', status: 'active', customer_id: 'cust_1' }]) };
    }
    return undefined;
  });
  const res = fakeRes();
  await planHandler(fakeReq('u-pro', 'a@example.com'), res);
  assert.deepEqual(res.body, { plan: 'pro', source: 'polar' });

  // Second call within 5 minutes is served from cache (no new Polar calls).
  const before = calls.length;
  const res2 = fakeRes();
  await planHandler(fakeReq('u-pro', 'a@example.com'), res2);
  assert.deepEqual(res2.body, { plan: 'pro', source: 'polar' });
  assert.equal(calls.length, before);
});

test('customer without active subscription is free', async (t) => {
  process.env.POLAR_ACCESS_TOKEN = 'test-token';
  mockPolar(t, (url) => {
    if (url.includes('/v1/customers?')) return { json: list([{ id: 'cust_2', email: 'b@example.com' }]) };
    if (url.includes('/v1/subscriptions?')) return { json: list([]) };
    return undefined;
  });
  const res = fakeRes();
  await planHandler(fakeReq('u-free', 'b@example.com'), res);
  assert.deepEqual(res.body, { plan: 'free', source: 'polar' });
});

test('no customer by email falls back to metadata.reference_id scan', async (t) => {
  process.env.POLAR_ACCESS_TOKEN = 'test-token';
  mockPolar(t, (url) => {
    if (url.includes('/v1/customers?')) return { json: list([]) };
    if (url.includes('/v1/subscriptions?')) {
      return {
        json: list([
          { id: 'sub_x', status: 'active', customer: { email: 'other@example.com' }, metadata: { reference_id: 'someone-else' } },
          { id: 'sub_y', status: 'trialing', customer: { email: 'checkout@example.com' }, metadata: { reference_id: 'u-ref' } },
        ]),
      };
    }
    return undefined;
  });
  const res = fakeRes();
  await planHandler(fakeReq('u-ref', 'c@example.com'), res);
  assert.deepEqual(res.body, { plan: 'pro', source: 'polar' });
});

test('canceled but still in paid period keeps pro', async (t) => {
  process.env.POLAR_ACCESS_TOKEN = 'test-token';
  mockPolar(t, (url) => {
    if (url.includes('/v1/customers?')) return { json: list([{ id: 'cust_3', email: 'd@example.com' }]) };
    if (url.includes('/v1/subscriptions?')) {
      return {
        json: list([{
          id: 'sub_3', status: 'canceled', active: true, cancel_at_period_end: true,
          current_period_end: new Date(Date.now() + 86_400_000).toISOString(), customer_id: 'cust_3',
        }]),
      };
    }
    return undefined;
  });
  const res = fakeRes();
  await planHandler(fakeReq('u-canceled', 'd@example.com'), res);
  assert.deepEqual(res.body, { plan: 'pro', source: 'polar' });
});

test('Polar error returns plan null for client fallback', async (t) => {
  process.env.POLAR_ACCESS_TOKEN = 'test-token';
  mockPolar(t, () => ({ status: 500, json: { error: 'boom' } }));
  const res = fakeRes();
  await planHandler(fakeReq('u-error', 'e@example.com'), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { plan: null, source: 'error' });
});

test('webhook without service account acks 200 after signature verify', async () => {
  const secret = 'whsec_testsecret';
  process.env.POLAR_WEBHOOK_SECRET = secret;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const body = Buffer.from(JSON.stringify({
    type: 'subscription.active',
    data: { id: 'sub_9', status: 'active', customer: { id: 'cust_9', email: 'f@example.com' }, metadata: { reference_id: 'u-hook' } },
  }));
  const id = 'msg_1';
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sig = crypto.createHmac('sha256', Buffer.from(secret, 'utf-8'))
    .update(Buffer.concat([Buffer.from(`${id}.${timestamp}.`), body]))
    .digest('base64');
  const res = fakeRes();
  await polarWebhookHandler(
    { body, headers: { 'webhook-id': id, 'webhook-timestamp': timestamp, 'webhook-signature': `v1,${sig}` } } as any,
    res,
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.synced, false);
  assert.equal(res.body.plan, 'pro');
});

test('webhook without secret acks 200 no-op; bad signature still 401', async () => {
  delete process.env.POLAR_WEBHOOK_SECRET;
  const res = fakeRes();
  await polarWebhookHandler({ body: Buffer.from('{}'), headers: {} } as any, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.synced, false);

  process.env.POLAR_WEBHOOK_SECRET = 'whsec_testsecret';
  const res2 = fakeRes();
  await polarWebhookHandler(
    {
      body: Buffer.from('{}'),
      headers: {
        'webhook-id': 'msg_2',
        'webhook-timestamp': String(Math.floor(Date.now() / 1000)),
        'webhook-signature': 'v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      },
    } as any,
    res2,
  );
  assert.equal(res2.statusCode, 401);
  delete process.env.POLAR_WEBHOOK_SECRET;
});
