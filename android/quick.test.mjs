import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const file = name => readFileSync(new URL("./app/assets/" + name, import.meta.url), "utf8");

// Load the real Android controller. Fake only the platform bridge, DOM and clock.
function screen(initial = {}) {
  const node = () => ({
    classList: { toggle() {} }, addEventListener(name, fn) { this[name] = fn; },
    before(el) { this.previous = el; }, append(first) { this.firstElementChild = first; },
    querySelector() { return this; }, showModal() { this.open = true; },
    scrollIntoView() {}, focus() {}, replaceChildren() {}, setAttribute() {}
  });
  const fields = Object.fromEntries([...file("index.html").matchAll(/\bid="([^"]+)"/g)].map(m => [m[1], node()]));
  const get = id => {
    assert.ok(fields[id], "missing control " + id);
    return fields[id];
  };
  const calls = [], timers = new Set();
  const state = { enabled: true, systemSwitch: "off", connected: false, ...initial };
  const context = {
    $: get, window: {}, settings: { quick: true, apiKey: true },
    document: { createElement: node, querySelectorAll: () => [] },
    say() {}, report(e) { throw e; },
    setTimeout(fn) { timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
    bind(id, fn) { get(id).click = fn; },
    async request(name, args) {
      calls.push(name);
      if (name === "quickConfigure") state.enabled = args.enable;
      else if (name === "quickMode") state.independent = args.independent;
      else assert.equal(name, "quickState", "status check must only read quickState");
      return { ...state };
    }
  };
  runInNewContext(file("quick.js"), context);
  const quick = context.window.CashbookQuick;
  quick.install();
  return {
    quick, get, calls, state, context, timers, warning: get("quick-pending").previous,
    open: () => get("quick-open").click(),
    async tick() {
      const task = timers.values().next().value;
      assert.ok(timers.delete(task));
      task();
      await new Promise(done => setImmediate(done));
    }
  };
}

test("a disabled system switch offers recovery without taking a screenshot or requesting a grant", async () => {
  const s = screen();
  await s.open();
  assert.equal(s.warning.hidden, false);
  assert.equal(s.get("quick-mode-change").hidden, false);
  assert.match(s.get("quick-summary").textContent, /已关闭/);
  await s.get("quick-check").click();
  assert.equal(s.timers.size, 0);
  assert.deepEqual(s.calls, ["quickState", "quickState"]);
  await s.get("quick-mode-change").click();
  assert.ok(s.state.independent);
  assert.match(s.get("quick-hint").textContent, /主开关/);
  assert.equal(s.state.systemSwitch, "off");
  assert.equal(s.calls.at(-1), "quickMode");
});

test("permission still on: retry briefly, remove warning on rebind, never poll in the background", async () => {
  const s = screen({ systemSwitch: "on" });
  await s.open();
  assert.match(s.get("quick-summary").textContent, /等待服务/);
  assert.ok(s.get("quick-mode-change").hidden);
  for (let n = 0; n < 3; n++) await s.tick();
  assert.equal(s.timers.size, 0);
  assert.equal(s.calls.length, 4);
  await s.quick.status();
  s.state.connected = true;
  await s.tick();
  assert.match(s.get("quick-summary").textContent, /已就绪/);
  assert.ok(s.warning.hidden);
  assert.equal(s.timers.size, 0);
  s.state.connected = false;
  await s.quick.status();
  s.get("quick-dialog").close();
  assert.equal(s.timers.size, 0);
  assert.ok(s.calls.every(action => action === "quickState"));
});

test("unknown authorization remains unknown, and a delayed response cannot override a newer status", async () => {
  const s = screen({ systemSwitch: "unknown" });
  await s.open();
  assert.equal(s.get("quick-switch").textContent, "未知");
  assert.equal(s.get("quick-background").textContent, "未知");
  assert.equal(s.get("quick-mode-change").hidden, true);
  let resolve;
  const saved = s.context.request;
  s.context.request = () => new Promise(done => { resolve = done; });
  const earlier = s.quick.status();
  s.context.request = saved;
  Object.assign(s.state, { systemSwitch: "on", connected: true, restricted: true, exempt: false });
  await s.quick.status();
  resolve({ enabled: true, systemSwitch: "off", connected: false });
  await earlier;
  assert.ok(s.warning.hidden);
  assert.equal(s.get("quick-background").textContent, "受限");
  assert.equal(s.get("quick-optimized").textContent, "未豁免");
});

test("disabling requires a separate confirmation, cancelling keeps the shortcut", async () => {
  const s = screen();
  await s.open();
  await s.get("quick-disable").click();
  assert.equal(s.get("quick-off-confirm").hidden, false);
  await s.get("quick-keep").click();
  assert.equal(s.get("quick-off-confirm").hidden, true);
  assert.deepEqual(s.calls, ["quickState"]);
  assert.ok(s.state.enabled);
  await s.get("quick-disable").click();
  await s.get("quick-off").click();
  assert.equal(s.state.enabled, false);
  assert.ok(s.warning.hidden);
  assert.ok(s.get("quick-steps").hidden);
  assert.equal(s.get("quick-consent").hidden, false);
});
