/* Roy's Portal — service worker (GitHub Pages version).
   Keeps the portal page and its libraries on the phone so it opens without a network,
   and serves the map tiles that the Field Map saved for offline use.
   Server calls (script.google.com) are never cached here: the portal keeps unsent records
   in its own outbox and sends them when the phone is back on a network. */
var V = 'drgl-shell-202612171130', SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-512-maskable.png', './apple-touch-icon.png', './apple-touch-icon-152.png', './apple-touch-icon-167.png'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(V).then(function (c) { return Promise.all(SHELL.map(function (u) { return c.add(u).catch(function () { }); })); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return /^drgl-shell-/.test(k) && k !== V; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
function timeout(ms, p) { return new Promise(function (res, rej) { var t = setTimeout(function () { rej(new Error('timeout')); }, ms); p.then(function (r) { clearTimeout(t); res(r); }, function (e) { clearTimeout(t); rej(e); }); }); }
self.addEventListener('fetch', function (e) {
  var r = e.request; if (r.method !== 'GET') return; var u = new URL(r.url);
  if (/(^|\.)script\.google\.com$|googleusercontent\.com$/.test(u.hostname)) return;
  // the page: fresh from the network when it answers within 6 s, otherwise the stored copy
  if (r.mode === 'navigate') {
    e.respondWith(timeout(6000, fetch(r)).then(function (res) { if (res && res.ok) { var cp = res.clone(); caches.open(V).then(function (c) { c.put('./index.html', cp); }); } return res; })
      .catch(function () { return caches.match('./index.html').then(function (m) { return m || caches.match('./'); }).then(function (m) { return m || new Response('<h3 style="font-family:sans-serif">Roy’s Portal is not stored on this phone yet. Open it once on a network.</h3>', { headers: { 'Content-Type': 'text/html' } }); }); }));
    return;
  }
  // map tiles saved by the Field Map (“Prepare this phone for the field” / “Save the area on screen”)
  if (/arcgisonline|arcgis\.com|tile\.openstreetmap|opentopomap|cartocdn|macrostrat/.test(u.hostname)) {
    var alt = r.url.replace(/\/\/[bcd]\.(tile\.opentopomap|basemaps\.cartocdn)/, '//a.$1');
    e.respondWith(caches.open('drgl-tiles').then(function (c) { return c.match(r.url).then(function (m) { return m || c.match(alt); }).then(function (m) { return m || fetch(r); }); }));
    return;
  }
  // the page's own files and the script libraries (Leaflet, pdf.js, docx …): stored copy first, refreshed in the background
  if (u.origin === self.location.origin || /cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com|fonts\.(googleapis|gstatic)\.com/.test(u.hostname)) {
    e.respondWith(caches.open(V).then(function (c) { return c.match(r).then(function (m) {
      var net = fetch(r).then(function (res) { if (res && (res.ok || res.type === 'opaque')) c.put(r, res.clone()); return res; }).catch(function () { return m; });
      return m || net; }); }));
  }
});
