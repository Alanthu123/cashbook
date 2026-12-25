// Optional browser regression check. Run after node mobile/build.mjs.
// Uses a fresh loopback origin and disposable profiles, never a real wallet or token.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices, webkit } from "playwright";

const root = fileURLToPath(new URL("dist/", import.meta.url));
const worker = await readFile(join(root, "sw.js"), "utf8");
const files = JSON.parse(worker.match(/^const assets = (\[.*\]);$/m)[1]);
const types = {
  ".js": "text/javascript", ".css": "text/css", ".html": "text/html",
  ".png": "image/png", ".webp": "image/webp", ".webmanifest": "application/manifest+json",
  ".woff": "font/woff", ".txt": "text/plain"
};
const assets = new Map();
for (const file of ["./sw.js", ...files]) {
  assert.match(file, /^\.\/(?:art\/)?[\w-]+\.[a-z0-9]+$/);
  assets.set("/cashbook/" + file.slice(2), await readFile(join(root, file)));
}
const server = createServer((req, res) => {
  const name = req.url === "/cashbook/" ? "/cashbook/index.html" : req.url;
  if (req.method !== "GET" || !assets.has(name)) return res.writeHead(404).end();
  res.writeHead(200, { "Content-Type": types[extname(name)], "Cache-Control": "no-cache" });
  res.end(assets.get(name));
});
await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
const url = "http://127.0.0.1:" + server.address().port + "/cashbook/";
const temp = await realpath(tmpdir());

async function check(engine) {
  const profile = await mkdtemp(join(temp, "cashbook-test-"));
  const token = "example-" + randomUUID();
  const replacement = "example-" + randomUUID();
  const errors = [];
  let context, page;
  async function launch() {
    context = await engine.launchPersistentContext(profile, {
      ...devices["iPhone 13"], locale: "zh-CN", timezoneId: "Asia/Shanghai",
      ...(engine === chromium && process.argv.includes("--chrome") ? { channel: "chrome" } : {})
    });
    context.setDefaultTimeout(15000);
    context.on("page", tab => tab.on("pageerror", error => errors.push(error.name)));
    await context.route("**/*", route => {
      const request = route.request();
      const target = new URL(request.url());
      const localBlob = target.protocol === "blob:" && target.origin === new URL(url).origin;
      if (request.method() === "GET" && (request.url().startsWith(url) || localBlob)) return route.continue();
      errors.push("Unexpected network request");
      return route.abort();
    });
    await context.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
    page = await context.newPage();
    await page.goto(url);
    await page.waitForFunction(() => document.getElementById("offline-state").textContent.includes("已就绪"));
    await page.waitForSelector("#shot-home");
  }
  async function save(value) {
    await page.fill("#key", value);
    await page.click("#key-form button[type=submit]");
    await page.waitForFunction(() => document.getElementById("key").value === "");
  }
  const state = tab => tab.evaluate(async () => {
    const { apiKey, sessionKey, keyIssue } = await request("credential");
    return [apiKey, sessionKey, Boolean(keyIssue)];
  });
  const verify = value => page.evaluate(async expected => {
    const get = (db, store, key) => new Promise((resolve, reject) => {
      const open = indexedDB.open(db);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const read = open.result.transaction(store).objectStore(store).get(key);
        open.result.close();
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
      };
    });
    const entry = await get("cashbook-credentials-v1", "credentials", "DeepSeek");
    const ledger = await get("cashbook-mobile-v1", "ledger", "current");
    const plain = await crypto.subtle.decrypt({
      name: "AES-GCM", iv: entry.iv, additionalData: new TextEncoder().encode("Cashbook / DeepSeek / v1")
    }, entry.key, entry.cipher);
    return new TextDecoder().decode(plain) === expected && entry.key.extractable === false &&
      !JSON.stringify([CashbookLedger.backup(ledger), ledger, entry, localStorage, sessionStorage]).includes(expected);
  }, value);
  try {
    await launch();
    await page.click("#manual");
    await page.fill("[data-field=originalMoney]", "6.28");
    await page.click("#save");
    await page.waitForSelector(".entry");
    await page.click("#settings");
    await save(token);
    assert.deepEqual(await state(page), [true, false, false]);
    assert(await verify(token));
    await context.close();

    // A real browser restart checks IndexedDB support for stored CryptoKeys.
    await launch();
    await page.waitForSelector(".entry");
    assert(await verify(token));
    await context.setOffline(true);
    await page.reload();
    await page.waitForSelector(".entry");
    assert.deepEqual(await state(page), [true, false, false]);
    assert.equal(await page.innerText("#out"), "¥6.28");
    await context.setOffline(false);

    const other = await context.newPage();
    await other.goto(url);
    await other.click("#settings");
    await other.waitForSelector("#clear-key");
    await page.click("#settings");
    await save(replacement);
    assert(await verify(replacement));
    await page.click("#clear-key");
    await page.waitForSelector("#clear-key", { state: "hidden" });
    await other.bringToFront();
    await other.waitForSelector("#clear-key", { state: "hidden" });
    assert.deepEqual(await state(other), [false, false, false]);
    await other.close();

    await page.uncheck("#remember-key");
    await save(token);
    assert.deepEqual(await state(page), [true, true, false]);
    await page.reload();
    await page.waitForSelector(".entry");
    assert.deepEqual(await state(page), [false, false, false]);

    // A browser without CryptoKey cloning must show an error, not pretend a save worked.
    await page.click("#settings");
    await page.evaluate(() => { window.structuredClone = () => { throw new Error("unsupported"); }; });
    await page.fill("#key", token);
    await page.click("#key-form button[type=submit]");
    await page.waitForFunction(() => document.querySelector("#settings-dialog .message").textContent.includes("未能验证"));
    assert.deepEqual(await state(page), [false, false, false]);
    // An unreadable synthetic record should leave manual bookkeeping available.
    await page.reload();
    await page.waitForSelector(".entry");
    await page.click("#settings");
    await save(token);
    await page.evaluate(() => new Promise((resolve, reject) => {
      const open = indexedDB.open("cashbook-credentials-v1");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction("credentials", "readwrite");
        tx.objectStore("credentials").put({ version: 1 }, "DeepSeek");
        tx.onabort = () => reject(tx.error);
        tx.oncomplete = () => resolve();
        open.result.close();
      };
    }));
    await page.reload();
    await page.waitForSelector(".entry");
    assert.deepEqual(await state(page), [false, false, true]);
    assert.equal(await page.innerText("#out"), "¥6.28");
    await page.click("#settings");
    await page.waitForSelector("#key-state.error");
    await save(replacement);
    assert(await verify(replacement));
    assert.deepEqual(errors, []);
    console.log(engine.name(), "PASS: restart, offline ledger, key replacement, removal, temporary use and recovery");
  } finally {
    await context?.close();
    const target = await realpath(profile);
    assert.equal(dirname(target), temp);
    assert.equal(target, profile);
    await rm(target, { recursive: true, force: true, maxRetries: 3 });
  }
}

try {
  for (const engine of [webkit, chromium]) await check(engine);
} finally {
  server.close();
}
