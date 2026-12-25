// Run the same rule modules as JavaScriptCore, using only synthetic receipts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInThisContext } from "node:vm";
import { webcrypto } from "node:crypto";
if (!globalThis.crypto) globalThis.crypto = webcrypto;
globalThis.window = { cashbookPrompts: { image: "Sample" } };
const load = (file, name) => runInThisContext(readFileSync(new URL(file, import.meta.url), "utf8") + "\n" + name);
const ledger = load("ledger.js", "CashbookLedger");
load("receipts.js", "CashbookReceipts");
load("api.js", "CashbookAPI");
const bg = load("../ios/BackgroundReceipt.js", "BackgroundReceipt");
const openStore = load("storage.js", "openCashbookStore");
const token = "f".repeat(32), hash = "b".repeat(64), today = "2024-03-03";
const fresh = () => ({ ...ledger.empty(), shortcut: { enabled: true, background: true, activation: token } });
const sample = { day: "2024-02-29", dateText: "2024-02-29", name: "模拟商店", flowType: "支出", industryType: "购物",
  originalMoney: 18.5, paidText: "18.50", currency: "CNY", clear: true, completed: true, reviewFields: [] };
const reply = (records, reason = "stop") => ({
  usage: { prompt_tokens: 1000, completion_tokens: 120 },
  choices: [{ finish_reason: reason, message: { content: JSON.stringify({ singleReceipt: records.length === 1, records }) } }]
});
const decode = (answer, source = hash) => bg.decode(answer, ledger.categories(fresh()), source, today, Date.parse(today));
const finish = (state, decoded, activation = token) => {
  const { value, outcome } = bg.finish(JSON.stringify(state), activation, decoded);
  return { state: JSON.parse(value), outcome };
};

test("background requires explicit consent and a valid activation, including on upgrade", () => {
  assert.deepEqual(bg.begin("", hash), { disabled: true });
  for (const shortcut of [{ enabled: true }, { ...fresh().shortcut, enabled: false },
    { ...fresh().shortcut, background: false }, { ...fresh().shortcut, activation: "x".repeat(32) }]) {
    assert.deepEqual(bg.begin(JSON.stringify({ ...fresh(), shortcut }), hash), { disabled: true });
  }
  assert.throws(() => bg.begin('{"version":1}', hash));
  const encoded = JSON.stringify(fresh());
  const begin = bg.begin(encoded, hash);
  assert.equal(begin.activation, token);
  const body = bg.body(begin.choices);
  assert.equal(body.messages.length, 2);
  assert.match(body.messages[0].content, /singleReceipt/);
  assert.equal(body.messages[1].content.filter(part => part.type === "image_url").length, 1);
  assert(!JSON.stringify(body).includes(token));
  assert(!ledger.backup(fresh()).includes(token));
});

test("revoking or renewing consent in flight suppresses posting, while metered usage is retained", () => {
  const decoded = decode(reply([sample]));
  for (const shortcut of [{ enabled: false }, { ...fresh().shortcut, activation: "c".repeat(32) }]) {
    const { outcome, state } = finish({ ...fresh(), shortcut }, decoded);
    assert.equal(outcome.type, "disabled");
    assert.equal(state.flows.length, 0);
    assert(!state.quickReviews);
    assert.equal(state.usage.length, 1);
    assert.equal(state.usage[0].low, 0.00148);
  }
});

test("an exact single income posts with two decimals, repeated images queue once, never store API data", () => {
  const decoded = decode(reply([{ ...sample, flowType: "收入", id: "injected", image: "data:example" }]));
  const first = finish(fresh(), decoded);
  assert.equal(first.outcome.type, "edit");
  assert.equal(first.outcome.flowType, "收入");
  assert.equal(first.outcome.amount, "18.50");
  assert.equal(first.outcome.id, first.state.flows[0].id);
  const repeated = finish(first.state, decoded);
  assert.equal(repeated.outcome.type, "review");
  assert.match(repeated.outcome.caption, /重复/);
  assert.equal(repeated.state.flows.length, 1);
  assert.equal(repeated.state.quickReviews.length, 1);
  assert.equal(bg.begin(JSON.stringify(repeated.state), hash).prior.id, repeated.outcome.id);
  assert.doesNotMatch(JSON.stringify(repeated.state), /injected|data:example|paidText|dateText|singleReceipt/);
});

test("incomplete replies never post; missing amounts and multiple transactions stay editable", () => {
  for (const [answer, expected] of [[reply([sample], "length"), "invalid"], [{}, "invalid"],
    [reply([]), "manual"], [reply([{ ...sample, originalMoney: null }]), "review"],
    [reply([{ ...sample, dateText: "2024-02-28" }]), "review"], [reply([sample, sample]), "review"]]) {
    const { state, outcome } = finish(fresh(), decode(answer));
    assert.equal(outcome.type, expected);
    assert.equal(state.flows.length, 0);
    assert.equal(state.quickReviews?.length || 0, expected === "review" ? 1 : 0);
    assert.equal(state.usage.length, 1);
  }
});

test("a foreground edit retries after background save without losing or duplicating either entry", async () => {
  let state = fresh(), revision = "initial", attempts = 0;
  const store = openStore(async (method, args) => {
    if (method === "snapshot") return revision === args.revision ? { revision } : { revision, value: JSON.stringify(state) };
    assert.equal(method, "commit");
    if (++attempts === 1) {
      state = finish(state, decode(reply([sample]))).state;
      revision = "background";
    }
    if (args.revision !== revision) return "";
    state = JSON.parse(args.value);
    return revision = "foreground";
  });
  const rows = await ledger.preview([{ ...sample, name: "手填", originalMoney: 42 }]);
  assert.equal(await store.write(s => ledger.merge(s, rows)), 1);
  assert.equal(attempts, 2);
  assert.equal(state.flows.length, 2);
  assert.equal(state.usage.length, 1);
  assert.equal(await store.read(s => ledger.list(s, { month: "2024-02" }).outCents), 6050);
  state = finish(state, decode(reply([sample]), "7".repeat(64))).state;
  revision = "new-draft";
  assert.equal(await store.read(s => s.quickReviews.length), 1);
});

test("a failed save is never reported or cached as a successful write", async () => {
  let attempts = 0;
  const store = openStore(async method => {
    if (method === "snapshot") return { revision: "same", value: JSON.stringify(fresh()) };
    if (++attempts > 4) throw new Error("disk");
    return "";
  });
  const change = s => { s.categories.push("Test"); };
  await assert.rejects(store.write(change), /账本正在更新/);
  await assert.rejects(store.write(change), /disk/);
  assert.equal(await store.read(s => s.categories.length), 0);
});

test("one explicit approval applies to one image only and never activates background permission", () => {
  const initial = ledger.empty();
  const encoded = JSON.stringify(initial);
  const decoded = decode(reply([sample]));
  const once = bg.begin(encoded, hash, true).activation;
  assert(!bg.begin(encoded, hash, "true").activation);
  assert.equal(finish(initial, decoded, once).outcome.type, "edit");
  const saved = finish(initial, decoded, once).state;
  assert.deepEqual(bg.begin(JSON.stringify(saved), hash), { disabled: true });
  assert.equal(saved.flows.length, 1);
  assert(!JSON.stringify(saved).includes("once/"));
  for (const [s, input] of [[initial, decode(reply([sample]), "c".repeat(64))],
    [fresh(), decoded], [{ ...initial, shortcut: { enabled: false, change: "changed" } }, decoded]]) {
    const { outcome, state } = finish(s, input, once);
    assert.equal(outcome.type, "disabled");
    assert.equal(state.flows.length, 0);
    assert.equal(state.usage.length, 1);
  }
  assert.equal(finish(saved, decoded, once).outcome.type, "review");
  assert.equal(finish(initial, decode({}), once).outcome.type, "invalid");
  assert.equal(finish(fresh(), decoded, "").outcome.type, "disabled");
});
