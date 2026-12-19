// Synthetic responses only. No service credentials are required.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInThisContext } from "node:vm";
import { webcrypto } from "node:crypto";
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const load = (file, name) => runInThisContext(readFileSync(new URL(file, import.meta.url), "utf8") + "\n" + name);
const L = load("ledger.js", "CashbookLedger");
const R = load("receipts.js", "CashbookReceipts");
const A = load("api.js", "CashbookAPI");
const fresh = () => ({ ...L.empty(), shortcut: { enabled: true } });
const sample = { day: "2024-02-29", dateText: "2024-02-29", name: "样本商店", flowType: "支出", industryType: "购物",
  originalMoney: 12.5, paidText: "12.50", currency: "CNY", clear: true, completed: true, reviewFields: [] };
const hash = i => i.toString(16).padStart(64,"0");

async function recognize(changes = {}, i = 1, singleReceipt = true, more = []) {
  const records = [{ ...sample, ...changes }, ...more];
  const normalized = records.map(raw => A.predicted(raw, L.categories(L.empty())));
  return R.prepare(R.extract({ singleReceipt, records }, normalized, hash(i)), "2024-03-05");
}

test("only a clear, completed, dated CNY receipt posts without confirmation", async () => {
  const s = fresh();
  const result = R.process(s, await recognize({ id: "remote", apiKey: "remote-key", sourceImportKey: "remote", image: "data:dummy" }));
  assert.equal(result.type, "edit");
  assert.equal(result.money, 12.5);
  assert.equal(s.flows[0].sourceImportKey, "image:" + hash(1) + ":0");
  assert.notEqual(result.id, "remote");
  assert.equal(R.find(s, result.id).money, 12.5);
  assert.doesNotMatch(JSON.stringify(s), /remote|paidText|dateText|data:dummy/);
  assert.equal(R.process(s, await recognize({ flowType: "收入" }, 2)).type, "edit");
  assert.equal(R.process(s, await recognize({ currency: "GBP", originalMoney: 1, cnyPaidAmount: 1111.35,
    paidText: "1,111.35" }, 3)).money, 1111.35);
  assert.equal(R.process(s, { rows: [], source: hash(4) }).type, "manual");
  assert.equal(s.flows.length, 3);
  assert.deepEqual(R.options(L.empty()), {enabled:false,seconds:5});
  const prepared = await recognize();
  assert.throws(() => R.process(L.empty(), prepared), /已关闭/);
});

test("missing, conflicting, ambiguous or forged evidence remains a draft", async () => {
  const cases = [
    { clear: "true" }, { completed: 1 }, { completed: false }, { paidText: "12,5" }, { paidText: "12.51" },
    { paidText: 12.5 }, { paidText: null }, { dateText: "2024-03-01" }, { day: "2024-02-30", dateText: "2024-02-30" },
    { day: "2024-03-06", dateText: "2024-03-06" }, { day: null }, { currency: "EUR" }, { currency: null },
    { name: "不详" }, { name: [] }, { name: null }, { originalMoney: null }, { originalMoney: 0, paidText: "0.00" },
    { flowType: "不计收支" }, { flowType: "转账" }, { reviewFields: ["industryType"] }, { industryType: "不存在" },
    { reviewFields: "[]" }, { reviewFields: ["bill"] }, { reviewFields: undefined }, { cnyPaidAmount: "1.123" },
    { originalMoney: [12.5] }, { originalMoney: "12.511" }, { originalMoney: 1000000001, paidText: "1000000001" }
  ];
  for (const item of cases) {
    const s = fresh();
    assert.equal(R.process(s, await recognize({ ...item, verified: true, verifiedReceipt: true })).type, "review", JSON.stringify(item));
    assert.equal(s.flows.length, 0);
    assert(!L.backup(s).includes("样本商店"));
  }
  for (const flag of [false, 1, "true", null]) {
    assert.equal(R.process(fresh(), await recognize({}, 1, flag)).type, "review");
  }
});

test("repeat picture, changed pixels, similar pending and cross-tab duplicate detection", async () => {
  const s = fresh();
  const one = await recognize();
  const first = R.process(s, one);
  const duplicate = R.process(s, one);
  assert.equal(duplicate.type, "review");
  assert.equal(R.process(s, one).id, duplicate.id);
  const { existing, rows } = R.review(s, duplicate.id);
  assert.equal(existing.id, first.id);
  assert.equal(R.process(s, await recognize({name:"另一商户"},2)).type, "review");
  assert.equal(R.pending(s).length, 2);
  const ready = await L.preview(rows);
  assert.throws(() => R.confirm(s, {id:duplicate.id}, ready), /疑似重复/);
  R.confirm(s, {id:duplicate.id,known:[{source:rows[0].sourceImportKey,id:first.id}]}, ready);
  assert.equal(s.flows.length, 2);
  assert.notEqual(s.flows[0].id, first.id);
  assert(!s.flows[0].sourceImportKey);
  assert.throws(() => R.review(s, duplicate.id));
  const pending = fresh();
  R.process(pending, await recognize({ clear: false }));
  assert.match(R.process(pending, await recognize({},4)).caption, /同日同额/);
  assert.equal(pending.flows.length, 0);
  const choice = R.review(pending, R.pending(pending)[0].id);
  L.merge(pending, await L.preview([sample]));
  const prepared = await L.preview(choice.rows);
  assert.throws(() => R.confirm(pending, choice, prepared), /疑似重复/);
  assert.equal(R.confirm(pending, {...choice,rechecked:true},prepared),1);
});

test("multi-row confirmation is selective, preserves remaining drafts, rejects stale sources", async () => {
  const s = fresh();
  const receipt = await recognize({},5,true,[{ ...sample, name:"第二笔", paidText:"5", originalMoney:5 }]);
  const { id } = R.process(s, receipt);
  const { rows } = R.review(s,id);
  assert.equal(rows.length,2);
  const ready = await L.preview(rows);
  assert.throws(() => R.confirm(s, {id}, [ready[0],ready[0]]));
  assert.throws(() => R.confirm(s, {id}, [{ ...ready[0],sourceImportKey:"tampered" }]));
  assert.throws(() => R.confirm(s, {id}, [ready[0],{error:"缺金额"}]));
  assert.equal(s.flows.length,0);
  assert.equal(R.confirm(s, {id}, [ready[1]]),1);
  assert.equal(R.review(s,id).rows[0].name,sample.name);
  assert.equal(R.queued(s,hash(5)).id,id);
  assert.equal(R.review(s,id).rows.length,1);
  assert.throws(() => R.confirm(s, {id}, [ready[1]]));
  R.discard(s,id);
  assert.equal(R.pending(s).length,0);
  assert.equal(s.flows.length,1);
  assert.equal(s.flows[0].money,5);
});

test("shortcut sends one image, accounts for RMB usage and checks cancellation before sending", async () => {
  let count = 0;
  const costs = [];
  const api = A.create(async (path, body) => {
    count++;
    assert.equal(path, "/chat/completions");
    assert.equal(body.messages.length, 2);
    assert.match(body.messages[0].content, /singleReceipt/);
    assert.equal(body.messages[1].content.filter(v => v.type === "image_url").length, 1);
    const content = JSON.stringify({ singleReceipt:true, records:[sample] });
    return { choices:[{ finish_reason:"stop",message:{content} }], usage:{prompt_tokens:1000,completion_tokens:120} };
  }, async cost => costs.push(cost), async () => L.categories(L.empty()), {image:"fixture"});
  await assert.rejects(api.recognize("example",hash(1),{beforeSend:() => {throw Error("cancel");}}), /cancel/);
  const receipt = await api.recognize("example",hash(2),{});
  assert.equal(count,1);
  assert(receipt.verified);
  assert.equal(costs[0].kind,"截图记账");
  assert.equal(costs[0].low,0.00148);
});
