var PREFIX = 'babochka-test-pwa-';
var CACHE = PREFIX + 'v2';
var ROOT = new URL('./', self.location.href);
var FILES = ['./','index.html','style.css','app.js','google-journal.js','test-journal.js','engine.js','sections.js',
  'docx-export.js','catalog-snapshot.js','vendor/docx.iife.js','manifest.webmanifest',
  'icon-192.png','icon-512.png','apple-touch-icon.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); })
    .then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf(PREFIX) === 0 && k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== ROOT.origin || u.pathname.indexOf(ROOT.pathname) !== 0) return;
  e.respondWith(fetch(e.request, {cache:'no-store'}).then(function (response) {
    if (response.ok) {
      var copy = response.clone();
      e.waitUntil(caches.open(CACHE).then(function (c) { return c.put(e.request, copy); }));
    }
    return response;
  }).catch(function () {
    return caches.open(CACHE).then(function (c) {
      return c.match(e.request).then(function (hit) {
        return hit || (e.request.mode === 'navigate' ? c.match(new URL('index.html', ROOT).href) : Response.error());
      });
    });
  }));
});
