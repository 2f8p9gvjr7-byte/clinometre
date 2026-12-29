"use strict";

/* À chaque nouvelle version, changer ce numéro en même temps que
   APP_VERSION dans app.js. */
var VERSION = "1.2.0";
var CACHE = "clinometre-hauteur-v" + VERSION;
var FICHIERS = [
  ".",
  "index.html",
  "styles.css",
  "calc.js",
  "app.js",
  "manifest.webmanifest",
  "icon-192.png",
  "icon-512.png"
];

self.addEventListener("install", function (evenement) {
  evenement.waitUntil(
    caches.open(CACHE).then(function (cache) { return cache.addAll(FICHIERS); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (evenement) {
  evenement.waitUntil(
    caches.keys().then(function (noms) {
      return Promise.all(noms.map(function (nom) {
        return nom === CACHE ? null : caches.delete(nom);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (evenement) {
  if (evenement.request.method !== "GET") return;
  evenement.respondWith(
    caches.match(evenement.request, { ignoreSearch: true }).then(function (enCache) {
      return enCache || fetch(evenement.request);
    })
  );
});
