/* ═══════════════════════════════════════════════════════════════════════
   DRGL portal — media host LOADER (permanent: this file never needs changing)

   The in-app calls and the meeting recorder are kept in Apps Script
   (file MediaHost.gs). This loader fetches the latest version from the
   portal's web app every time the page opens, so updates made in Apps Script
   (then Deploy → new version) reach every phone and computer automatically.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;   /* belongs on the GitHub page only */
  if (window.__zubLoader) return; window.__zubLoader = 1;
  var EXEC = 'https://script.google.com/macros/s/AKfycbwxKu1tDhI7mm8HNsLR3YwQZ7Ohvi4DAgQvrVhNWc8Ufd3_FXeeRfLU-Ca_UzMQE-PS7A/exec';
  try {   /* use the same web app as the portal on this page, if it is a different one */
    var f = document.querySelector('iframe[data-src*="/macros/s/"], iframe[src*="/macros/s/"]');
    var u = f && (f.getAttribute('data-src') || f.getAttribute('src') || '');
    var m = /^(https:\/\/script\.google\.com\/(?:a\/[^/]+\/)?macros\/s\/[^/?#]+\/exec)/.exec(u || '');
    if (m) EXEC = m[1];
  } catch (e) {}
  var tries = 0;
  function load() {
    var s = document.createElement('script');
    s.src = EXEC + '?page=mediahost&v=' + Math.floor(Date.now() / 60000);   /* always the latest (at most a minute old) */
    s.async = true;
    s.onload = function () { if (!window.__zubMediaHost && ++tries < 20) { s.remove(); setTimeout(load, Math.min(30000, 2000 * tries)); } };
    s.onerror = function () { s.remove(); if (++tries < 20) setTimeout(load, Math.min(30000, 2000 * tries)); };
    document.head.appendChild(s);
  }
  load();
})();
