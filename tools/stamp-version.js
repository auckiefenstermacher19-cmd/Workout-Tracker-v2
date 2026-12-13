#!/usr/bin/env node
'use strict';
/*
 * Sets the app version: a short hash of every file the pages load.
 * Writes it into each page's <meta name="app-version">, every ?v= on the
 * page's own script and stylesheet tags, and version.json, which
 * update-check.js reads to move phones onto a new version.
 *
 *   node tools/stamp-version.js          update the files
 *   node tools/stamp-version.js --check  exit 1 if they are out of date
 *
 * Run it after changing any page, script or stylesheet. CI runs --check
 * (tests/version-stamp.test.js), so a forgotten stamp fails the build.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const PAGES = ['index.html', 'dashboard.html', 'records.html', 'exercise-library.html'];
const ASSETS = ['styles.css', 'config.js', 'core.js', 'app.js', 'update-check.js'];
const ASSET_RE = new RegExp('((?:src|href)=")(' + ASSETS.map(a => a.replace('.', '\\.')).join('|') + ')(?:\\?v=[0-9a-f]*)?(")', 'g');
const META_RE = /(<meta name="app-version" content=")[0-9a-f]*(")/;

function unversioned(text) {
  return text.replace(ASSET_RE, '$1$2$3').replace(META_RE, '$1$2');
}

function computeVersion() {
  const h = crypto.createHash('sha256');
  for (const f of [...PAGES, ...ASSETS]) {
    h.update(f + '\0' + unversioned(fs.readFileSync(path.join(ROOT, f), 'utf8')) + '\0');
  }
  return h.digest('hex').slice(0, 12);
}

function stamped(text, v) {
  return text.replace(ASSET_RE, '$1$2?v=' + v + '$3').replace(META_RE, '$1' + v + '$2');
}

function main(check) {
  const v = computeVersion();
  const changes = [];
  for (const f of PAGES) {
    const p = path.join(ROOT, f);
    const before = fs.readFileSync(p, 'utf8');
    if (!META_RE.test(before)) throw new Error(f + ' has no <meta name="app-version">');
    const after = stamped(before, v);
    if (after !== before) { changes.push(f); if (!check) fs.writeFileSync(p, after); }
  }
  const vPath = path.join(ROOT, 'version.json');
  const vText = JSON.stringify({ version: v }) + '\n';
  const old = fs.existsSync(vPath) ? fs.readFileSync(vPath, 'utf8') : '';
  if (old !== vText) { changes.push('version.json'); if (!check) fs.writeFileSync(vPath, vText); }
  return { version: v, changes };
}

if (require.main === module) {
  const check = process.argv.includes('--check');
  const { version, changes } = main(check);
  if (check && changes.length) {
    console.error('Version stamp out of date (' + changes.join(', ') + '). Run: node tools/stamp-version.js');
    process.exit(1);
  }
  console.log((check ? 'Up to date: ' : 'Stamped: ') + version + (changes.length && !check ? ' (' + changes.join(', ') + ')' : ''));
}

module.exports = { computeVersion, main };
