'use strict';
/*
 * Keeps every phone on the newest version of the app.
 *
 * GitHub Pages lets browsers keep each file for up to 10 minutes, and each
 * file on its own clock, so a phone could show an old page, or a mix of old
 * and new files, after an update. Every page therefore carries its version
 * in <meta name="app-version"> and loads its files as name?v=<version>.
 * This script asks for version.json (never cached) when the page opens and
 * whenever it comes back to the screen. If the published version is newer,
 * it reloads the page at ?v=<new version>: a new address, so neither the
 * browser nor GitHub's cache can hand back the old copy.
 *
 * It never reloads while you are typing or a save is in flight; it waits
 * and checks again. tools/stamp-version.js sets the versions.
 */
(function () {
  var meta = document.querySelector('meta[name="app-version"]');
  var mine = meta ? meta.content : '';
  var busy = false;

  function midEdit() {
    var el = document.activeElement;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return true;
    var status = document.getElementById('save-status');
    var st = status && status.getAttribute('data-state');
    return st === 'pending' || st === 'saving';
  }

  function check() {
    if (busy || !mine || !window.fetch) return;
    busy = true;
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        var latest = data && data.version;
        if (!latest || latest === mine) return;
        var url = new URL(location.href);
        if (url.searchParams.get('v') === latest) return; // already asked for it; never loop
        if (midEdit()) { setTimeout(check, 5000); return; }
        url.searchParams.set('v', latest);
        location.replace(url.toString());
      })
      .catch(function () { /* offline: keep the copy we have */ })
      .then(function () { busy = false; });
  }

  check();
  window.addEventListener('pageshow', function (e) { if (e.persisted) check(); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') check();
  });
})();
