"use strict";

const prefix = "cashbook-mobile-";
const name = prefix + "a5ff736c33de86ec";
const assets = ["./app.js","./daily.js","./drafts.js","./app.css","./logo.png","./ledger.js","./api.js","./media.js","./storage.js","./platform.js","./prompts.js","./manifest.webmanifest","./icon-180.png","./icon-192.png","./icon-512.png","./index.html"];
const url = path => new URL(path, self.registration.scope).href;
const allowed = new Set(assets.map(url));

self.addEventListener("install", event => {
  event.waitUntil(caches.open(name).then(cache =>
    cache.addAll(assets.map(path => new Request(url(path), { cache: "reload" })))));
});

self.addEventListener("activate", event => event.waitUntil((async () => {
  const old = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== name);
  await Promise.all(old.map(key => caches.delete(key)));
  await self.clients.claim();
})()));

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const address = new URL(event.request.url);
  if (address.origin !== self.location.origin) return;
  address.search = "";
  const target = address.href === self.registration.scope ? url("./index.html") : address.href;
  if (!allowed.has(target)) return;
  event.respondWith(caches.open(name).then(async cache => (await cache.match(target)) || fetch(event.request)));
});
