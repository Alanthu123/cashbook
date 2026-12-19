import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const assets = resolve(root, "android/app/assets");
const native = process.argv.includes("--ios");
const out = resolve(root, native ? "ios/Web" : "mobile/dist");
mkdirSync(out, { recursive: true });
const files = [];
const version = createHash("sha256");
function output(name, content) {
  writeFileSync(resolve(out, name), content);
  version.update(name).update(content);
  files.push("./" + name);
}

const get = (dir, name) => readFileSync(resolve(dir, name));
const prompts = JSON.parse(get(root, "shared/cashbook-prompts.json"));
const scripts = ["ledger.js", "api.js", "media.js", "storage.js", "prompts.js", "platform.js", "app.js"];
let html = get(assets, "index.html").toString().replace('  <script src="app.js" defer></script>',
  scripts.map(file => '  <script src="' + file + '" defer></script>').join("\n"));

for (const file of ["app.js", "daily.js", "drafts.js", "app.css"]) output(file, get(assets, file));
output("logo.png", get(root, "public/logo.png"));
for (const file of ["ledger.js", "api.js", "media.js", "storage.js", "platform.js"]) output(file, get(here, file));
output("prompts.js", '"use strict";\nwindow.cashbookPrompts = ' + JSON.stringify(prompts) + ";\n");

if (!native) {
  html = html.replace("form-action 'none'", "form-action 'none'; base-uri 'none'; object-src 'none'; " +
    "connect-src 'self' https://api.deepseek.com; manifest-src 'self'; worker-src 'self'")
    .replace("img-src 'self'", "img-src 'self' blob:")
    .replace("<title>Cashbook</title>", `<title>Cashbook</title>
  <meta name="referrer" content="no-referrer">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="Cashbook">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="default">
  <meta name="description" content="按日查看收支、分类统计，保存在设备上的离线账本。">
  <link rel="apple-touch-icon" href="./icon-180.png">
  <link rel="icon" href="./icon-192.png">
  <link rel="manifest" href="./manifest.webmanifest">`);
  for (const name of ["manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png"]) output(name, get(here, name));
} else {
  html = html.replace("img-src 'self'", "img-src 'self' blob:");
}
html = html.replace(/^[ \t]*<!-- android-quick -->[\s\S]*?<!-- end-android-quick -->\n?/gm, "");
output("index.html", html);

if (!native) {
  const worker = get(here, "sw.js").toString();
  const revision = version.update(worker).digest("hex").slice(0, 16);
  writeFileSync(resolve(out, "sw.js"), worker.replace("__REVISION__", revision)
    .replace("/* PRECACHE */[]", JSON.stringify(files)));
  writeFileSync(resolve(out, ".nojekyll"), "");
}
console.log("Built " + (native ? "iOS assets" : "offline web app") + " in " + out);
