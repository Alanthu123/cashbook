"use strict";

const prefix = "cashbook-mobile-";
const name = prefix + "e8805d04ea7e08ba";
const assets = ["./app.js","./daily.js","./drafts.js","./quick.js","./app.css","./logo.png","./art/OFL.txt","./art/bird-stamp.webp","./art/bird-sticker.webp","./art/cat-stamp.webp","./art/cat-sticker.webp","./art/fox-stamp.webp","./art/fox-sticker.webp","./art/koala-stamp.webp","./art/koala-sticker.webp","./art/nunito.woff","./art/owl-stamp.webp","./art/owl-sticker.webp","./art/panda-stamp.webp","./art/panda-sticker.webp","./art/paper.webp","./art/rabbit-stamp.webp","./art/rabbit-sticker.webp","./ledger.js","./receipts.js","./api.js","./media.js","./storage.js","./vault.js","./platform.js","./shortcut.js","./journal.js","./prompts.js","./manifest.webmanifest","./icon-180.png","./icon-192.png","./icon-512.png","./index.html"];
const url = path => new URL(path, self.registration.scope).href;
const allowed = new Set(assets.map(url));

self.addEventListener("install", event => {
  // Make the next launch use the new files even if a Safari tab stays open.
  // Keep the current document (including unsaved edits and any temporary key) intact.
  event.waitUntil(caches.open(name).then(cache =>
    cache.addAll(assets.map(path => new Request(url(path), { cache: "reload" }))))
    .then(() => self.skipWaiting()));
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
