/**
 * Cloudflare Worker -- storage relay for Workout Tracker
 *
 * The app's three data files live in a Cloudflare Durable Object
 * (class DataStore, binding DATA) that belongs to this Worker. No key,
 * token or secret is needed anywhere: the Worker reaches its own
 * storage through the binding.
 *
 * A Durable Object is used rather than Workers KV because KV can serve
 * a stale copy for up to a minute after a write. The app saves, then
 * re-reads the version and saves again within seconds, so a stale read
 * could let one save overwrite another. A Durable Object always returns
 * the latest write.
 *
 * First read of a file that is not stored yet copies it once from the
 * public GitHub repo (SEED_OWNER / SEED_REPO at SEED_REF). After that,
 * GitHub is only a backup: .github/workflows/data-backup.yml copies the
 * /raw/* files to the repo's data-backup branch every three hours.
 *
 * ── Settings (wrangler.toml [vars]) ──
 *   ALLOWED_ORIGIN - the GitHub Pages origin, for CORS
 *   SEED_OWNER, SEED_REPO, SEED_REF - where the one-time seed copy is read
 *
 * ── Endpoints exposed to the app ──
 *   GET  /csv              -> { content, sha } for workout_tracker.csv
 *   PUT  /csv               body: { content, sha, message } -> writes it
 *   GET  /records           -> { content, sha } for personal_records.csv
 *   PUT  /records            body: { content, sha, message }
 *   GET  /exercises          -> { content, sha } for exercises.json
 *   PUT  /exercises          body: { content, sha, message }
 *   GET  /raw/csv, /raw/records, /raw/exercises -> the file as plain text
 *
 * "sha" is the SHA-1 of the file's text. A PUT whose sha is not the
 * stored file's current sha gets 409, which the app retries on fresh
 * data, so two saves can never silently overwrite each other.
 */

const FILES = {
  csv: 'workout_tracker.csv',
  records: 'personal_records.csv',
  exercises: 'exercises.json',
};

const FILE_NAMES = new Set(Object.values(FILES));

class SeedError extends Error {}

function corsHeaders(env) {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function jsonResponse(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function textResponse(text, status) {
  return new Response(text, {
    status: status || 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

function withCors(res, env) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(corsHeaders(env))) out.headers.set(k, v);
  return out;
}

// Text is hashed as UTF-8 bytes, so names with non-ASCII characters
// (an iPhone smart apostrophe in "Farmer’s Carry") get a stable sha.
async function sha1Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The Durable Object holding the three files. One instance (named
 * "data") serves every request, so reads and writes happen in order.
 */
export class DataStore {
  constructor(state, env) {
    this.storage = state.storage;
    this.env = env;
    this.seeding = new Map(); // file -> promise, so two first reads seed once
  }

  async load(file) {
    const stored = await this.storage.get('file:' + file);
    if (stored) return stored;
    if (!this.seeding.has(file)) {
      this.seeding.set(file, this.seed(file).finally(() => this.seeding.delete(file)));
    }
    return this.seeding.get(file);
  }

  async seed(file) {
    const env = this.env;
    const url = 'https://raw.githubusercontent.com/' + env.SEED_OWNER + '/' +
      env.SEED_REPO + '/' + (env.SEED_REF || 'main') + '/' + file;
    const res = await fetch(url, { headers: { 'User-Agent': 'workout-tracker-worker' } });
    if (!res.ok) {
      throw new SeedError('Seed copy from GitHub failed: ' + res.status + ' for ' + file);
    }
    const content = await res.text();
    if (!content.trim()) throw new SeedError('Seed copy from GitHub was empty for ' + file);
    // A save may have landed while the seed was downloading; never overwrite it.
    const landed = await this.storage.get('file:' + file);
    if (landed) return landed;
    const record = { content, sha: await sha1Hex(content), updated: new Date().toISOString(), message: 'Seed from GitHub' };
    await this.storage.put('file:' + file, record);
    return record;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const [, mode, file] = url.pathname.split('/'); // /get|put|raw/<file>
    if (!FILE_NAMES.has(file)) return jsonResponse({ error: 'Unknown file' }, 404);

    try {
      if (mode === 'get') {
        const rec = await this.load(file);
        return jsonResponse({ content: rec.content, sha: rec.sha });
      }
      if (mode === 'raw') {
        const rec = await this.load(file);
        return textResponse(rec.content);
      }
      if (mode === 'put') return await this.put(file, await request.text());
    } catch (err) {
      if (err instanceof SeedError) return jsonResponse({ error: 'Storage read failed', message: err.message }, 502);
      throw err;
    }
    return jsonResponse({ error: 'Not found' }, 404);
  }

  async put(file, body) {
    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch (e) {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }
    const { content, sha, message } = parsed || {};
    if (typeof content !== 'string' || typeof sha !== 'string') {
      return jsonResponse({ error: 'content and sha are required' }, 400);
    }

    const current = await this.load(file);
    if (sha !== current.sha) {
      return jsonResponse({
        error: 'Conflict',
        status: 409,
        message: file + ' is at ' + current.sha + ' but this save expected ' + sha,
      }, 409);
    }

    const newSha = await sha1Hex(content);
    await this.storage.put('file:' + file, {
      content,
      sha: newSha,
      updated: new Date().toISOString(),
      message: typeof message === 'string' ? message : 'Update ' + file,
    });
    return jsonResponse({ success: true, sha: newSha });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method;

    if (method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders(env) });
    }

    // /csv, /records, /exercises (GET or PUT) and /raw/<name> (GET)
    const parts = url.pathname.split('/').filter(Boolean);
    let mode = null;
    let file = null;
    if (parts.length === 1 && FILES[parts[0]]) {
      file = FILES[parts[0]];
      mode = method === 'GET' ? 'get' : method === 'PUT' ? 'put' : null;
    } else if (parts.length === 2 && parts[0] === 'raw' && FILES[parts[1]] && method === 'GET') {
      file = FILES[parts[1]];
      mode = 'raw';
    }

    if (!mode) {
      return withCors(jsonResponse({ error: 'Not found', path: url.pathname }, 404), env);
    }

    try {
      const stub = env.DATA.get(env.DATA.idFromName('data'));
      const res = await stub.fetch('https://data/' + mode + '/' + file, {
        method: mode === 'put' ? 'PUT' : 'GET',
        body: mode === 'put' ? await request.text() : undefined,
      });
      return withCors(res, env);
    } catch (err) {
      return withCors(jsonResponse({ error: 'Worker exception', message: err.message }, 500), env);
    }
  },
};
