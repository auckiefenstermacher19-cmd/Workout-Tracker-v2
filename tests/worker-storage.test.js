'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

// The Worker is an ES module; load it the way Cloudflare does.
const load = () => import('../cloudflare-worker/worker.js');

const ORIGIN = 'https://auckiefenstermacher19-cmd.github.io';
const SEED = {
  'workout_tracker.csv': 'Date,Workout Day,Exercise\n2026-12-11,Shoulders,Farmer’s Carry\n',
  'personal_records.csv': 'Exercise,Reps,Weight\n',
  'exercises.json': '{"version":2}',
};

// One in-memory Durable Object behind a fake namespace binding.
async function makeEnv(opts) {
  const mod = await load();
  const map = new Map();
  const storage = {
    get: async k => map.get(k),
    put: async (k, v) => { map.set(k, structuredClone(v)); },
  };
  const env = {
    ALLOWED_ORIGIN: ORIGIN,
    SEED_OWNER: 'owner', SEED_REPO: 'repo', SEED_REF: 'main',
  };
  const obj = new mod.DataStore({ storage }, env);
  env.DATA = {
    idFromName: name => name,
    get: () => ({ fetch: (url, init) => obj.fetch(new Request(url, init)) }),
  };
  const seedCalls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    seedCalls.push(String(url));
    if (opts && opts.seedStatus) return new Response('nope', { status: opts.seedStatus });
    const file = String(url).split('/').pop();
    return new Response(SEED[file], { status: 200 });
  };
  const call = (path, init) => mod.default.fetch(new Request('https://w.example' + path, init), env);
  return { call, env, map, seedCalls, restore: () => { globalThis.fetch = realFetch; } };
}

test('first GET seeds once from the public repo, then reads storage', async () => {
  const w = await makeEnv();
  try {
    const res = await w.call('/csv');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
    const json = await res.json();
    assert.equal(json.content, SEED['workout_tracker.csv']);
    assert.match(json.sha, /^[0-9a-f]{40}$/);
    assert.deepEqual(w.seedCalls, ['https://raw.githubusercontent.com/owner/repo/main/workout_tracker.csv']);

    await w.call('/csv');
    await w.call('/raw/csv');
    assert.equal(w.seedCalls.length, 1, 'stored copy is used after the seed');
  } finally { w.restore(); }
});

test('two first reads at once seed only once', async () => {
  const w = await makeEnv();
  try {
    const [a, b] = await Promise.all([w.call('/records'), w.call('/raw/records')]);
    assert.equal(a.status, 200);
    assert.equal(await b.text(), SEED['personal_records.csv']);
    assert.equal(w.seedCalls.length, 1);
  } finally { w.restore(); }
});

test('PUT then GET round-trips non-ASCII text and returns the new sha', async () => {
  const w = await makeEnv();
  try {
    const { sha } = await (await w.call('/csv')).json();
    const content = 'Date,Workout Day,Exercise\n2026-12-13,Legs,Farmer’s Carry — é\n';
    const put = await w.call('/csv', { method: 'PUT', body: JSON.stringify({ content, sha, message: 'Autosave' }) });
    assert.equal(put.status, 200);
    const putJson = await put.json();
    assert.equal(putJson.success, true);
    assert.notEqual(putJson.sha, sha);

    const got = await (await w.call('/csv')).json();
    assert.equal(got.content, content);
    assert.equal(got.sha, putJson.sha);
    assert.equal(await (await w.call('/raw/csv')).text(), content);
  } finally { w.restore(); }
});

test('a save with an old sha gets 409 and changes nothing', async () => {
  const w = await makeEnv();
  try {
    const { sha } = await (await w.call('/exercises')).json();
    const first = await w.call('/exercises', { method: 'PUT', body: JSON.stringify({ content: '{"a":1}', sha }) });
    assert.equal(first.status, 200);
    const stale = await w.call('/exercises', { method: 'PUT', body: JSON.stringify({ content: '{"b":2}', sha }) });
    assert.equal(stale.status, 409);
    assert.equal(stale.headers.get('Access-Control-Allow-Origin'), ORIGIN);
    assert.match((await stale.json()).message, /expected/);
    assert.equal(await (await w.call('/raw/exercises')).text(), '{"a":1}');
  } finally { w.restore(); }
});

test('bad PUT bodies are refused with 400', async () => {
  const w = await makeEnv();
  try {
    assert.equal((await w.call('/csv', { method: 'PUT', body: 'not json' })).status, 400);
    assert.equal((await w.call('/csv', { method: 'PUT', body: JSON.stringify({ content: 'x' }) })).status, 400);
  } finally { w.restore(); }
});

test('a failed seed answers 502 and stores nothing', async () => {
  const w = await makeEnv({ seedStatus: 404 });
  try {
    const res = await w.call('/csv');
    assert.equal(res.status, 502);
    assert.match((await res.json()).message, /404/);
    assert.equal(w.map.size, 0);
  } finally { w.restore(); }
});

test('CORS preflight, unknown paths and wrong methods', async () => {
  const w = await makeEnv();
  try {
    const pre = await w.call('/csv', { method: 'OPTIONS' });
    assert.equal(pre.headers.get('Access-Control-Allow-Methods'), 'GET, PUT, OPTIONS');
    assert.equal((await w.call('/nope')).status, 404);
    assert.equal((await w.call('/raw/csv', { method: 'PUT', body: '{}' })).status, 404);
    assert.equal((await w.call('/csv', { method: 'DELETE' })).status, 404);
  } finally { w.restore(); }
});
