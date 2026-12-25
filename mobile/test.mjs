// Run with node --test mobile/test.mjs. All data is synthetic.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInThisContext } from "node:vm";
import { webcrypto } from "node:crypto";
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const script = file => readFileSync(new URL(file, import.meta.url), "utf8");
const L = runInThisContext(script("ledger.js") + "\nCashbookLedger");
const A = runInThisContext(script("api.js") + "\nCashbookAPI");
const prompts = JSON.parse(script("../shared/cashbook-prompts.json"));
const guide = runInThisContext(script("../android/app/assets/drafts.js") + "\nDraftGuide");

test("draft suggestions, ambiguous recognition fields, and export privacy", async () => {
  assert.equal(guide.defaultName("支出", "交通"), "交通支出");
  assert.equal(guide.defaultName("支出", "未分类"), "日常支出");
  assert.equal(guide.defaultName("收入", "交通"), "日常收入");
  assert(guide.validDay("2024-02-29"));
  assert(!guide.validDay("2025-02-29"));
  assert(!guide.validCurrency("XXX"));
  const prediction = A.predicted({ day: "2024-02-29", currency: "CNY", name: "测试", flowType: "支出",
    originalMoney: 8.5, industryType: "交通", reviewFields: ["day", "originalMoney", "id", "day"] }, ["交通"]);
  assert.deepEqual(prediction.reviewFields, ["day", "originalMoney"]);
  const s = L.empty();
  L.merge(s, await L.preview([prediction]));
  assert(!L.backup(s).includes("reviewFields"));
  assert.equal(A.predicted({ originalMoney: null }, []).originalMoney, "");
});
const row = (overrides = {}) => ({ day: "2024-02-29", name: "示例", currency: "CNY", flowType: "支出",
  industryType: "餐饮", originalMoney: 10.25, ...overrides });

test("whole days, month boundaries, 100-row pages, category and income separation", async () => {
  const s = L.empty();
  const rows = Array.from({ length: 105 }, () => row({ originalMoney: 0.1 }));
  rows.push(row({ flowType: "不计收支", originalMoney: 1000 }), row({ flowType: "收入", originalMoney: 50 }),
    row({ day: "2024-02-28", industryType: "购物" }), row({ day: "2024-03-01" }));
  assert.equal(L.merge(s, await L.preview(rows)), 109);
  const filter = { month: "2024-02" };
  const data = L.list(s, filter);
  assert.deepEqual(data.days[0], { day: "2024-02-29", count: 107, outCents: 1050, inCents: 5000 });
  assert.equal(data.count, 108);
  assert.equal(data.inCents, 5000);
  assert.equal(data.outCents, 2075);
  assert.equal(data.rows.length, 100);
  assert.equal(data.more, true);
  assert.equal(L.list(s, { ...filter, page: 1 }).rows.length, 8);
  const same = L.list(s, { ...filter, day: "2024-02-29", page: 1 });
  assert.equal(same.rows.length, 7);
  assert.equal(same.outCents, data.outCents);
  assert.equal(same.more, false);
  const only = L.list(s, { ...filter, category: "餐饮" });
  assert.equal(only.count, 105);
  assert.equal(only.days.length, 1);
  assert.equal(only.inCents, 0);
  assert.equal(only.outCents, 1050);
  assert.equal(L.statistics(s, filter.month).days, 29);
  assert.deepEqual(L.statistics(s, filter.month).categories.map(c => c.cents), [1050, 1025]);
  assert.equal(L.list(s, { month: "2024-03" }).count, 1);
  assert.equal(L.list(s, { ...filter, day: "2024-02-26" }).rows.length, 0);
  assert.throws(() => L.list(s, { ...filter, day: "2024-03-01" }));
});

test("fixed-point cents, original currency, historical and user-entered rates", async () => {
  assert.equal(L.cny("1.005"), 101);
  assert.equal(L.cny("9.99", "0.5"), 500);
  assert.equal(L.cny("0.00499"), 0);
  assert.equal(L.cny("1000000", "0.00000001"), 1);
  assert.throws(() => L.cny("1", "0"));
  assert.throws(() => L.cny("-2.5"));
  const [a, b, c] = await L.preview([row({ currency: "usd", manualRate: "7.1" }),
    row({ currency: "GBP", existingCurrency: "GBP", existingDay: "2024-02-29", existingRate: "9",
      existingRateDay: "2024-02-28", existingRateSource: "Frankfurter" }), row({ day: "2025-02-29" })]);
  assert.equal(a.money, 72.78);
  assert.equal(b.money, 92.25);
  assert.equal(b.fxDate, "2024-02-28");
  assert.match(c.error, /日期/);
  const q = { date: "2024-02-28", base: "USD", quote: "CNY", rate: 7.17 };
  const rate = (r, date) => A.rate(JSON.stringify(r), "USD", date);
  assert.equal(rate(q, "2024-02-29").fxRate, 7.17);
  assert.throws(() => rate(q, "2024-02-25"));
  assert.throws(() => rate(q, "2024-03-26"));
  assert.throws(() => rate({ ...q, base: "GBP" }, "2024-02-28"));
});

test("v1 export round trip, whitelisting, duplicate ID/source, edit and malformed import", async () => {
  const s = L.empty();
  const [one] = await L.preview([row({ id: "entry1", sourceImportKey: "image:sample:0",
    apiKey: "forbidden", name: "<b>示例</b>", industryType: "宠物" })]);
  L.merge(s, [one, { ...one, id: "duplicate" }]);
  assert.equal(s.flows.length, 1);
  assert.equal(L.merge(s, [{ ...one, name: "改名" }], true), 1);
  assert.equal(s.flows[0].name, "改名");
  const text = L.backup(s);
  assert.equal(text.includes("forbidden"), false);
  const restored = await L.parseBackup("\uFEFF" + text);
  assert.deepEqual(restored, s.flows);
  assert.equal(L.merge(s, restored), 0);
  assert(L.categories(s).includes("宠物"));
  assert.throws(() => L.addCategory(s, "宠物"));
  assert(L.addCategory(s, "游戏").includes("游戏"));
  const old = await L.parseBackup('[{"id":1,"money":12,"day":"2024-01-01","flowType":"支出"}]', async () => "fixture");
  assert.equal(old[0].currency, "CNY");
  L.merge(s, old);
  assert.equal(L.list(s, { month: "2024-01", category: "未分类" }).count, 1);
  await assert.rejects(L.parseBackup('{"format":"cashbook.ledger","schemaVersion":2,"flows":[]}'));
  await assert.rejects(L.parseBackup(JSON.stringify([one, { ...one, day: "2024-02-30" }])));
  assert.equal(s.flows.length, 2);
});

test("RMB Flash tariffs, discount ranges and missing usage", async () => {
  const time = Date.parse("2026-12-14T02:00:00Z");
  const usage = { prompt_tokens: 2000000, prompt_cache_hit_tokens: 1000000, completion_tokens: 1000000 };
  const a = A.flash(time, "图片识别", usage);
  assert.equal(a.low, 5.02);
  assert.equal(a.high, 10.04);
  const b = A.flash(Date.parse("2026-12-19T02:00:00Z"), "记账整理", usage);
  assert.equal(b.high, 5.02);
  const unknown = A.flash(time, "记账整理", null);
  assert.equal(unknown.low, null);
  const s = L.empty();
  s.usage.push(a, b, unknown);
  assert.equal(A.usage(s, "2026-12").unknown, 1);
  assert.equal(A.usage(s, "2026-12").low, 10.04);
  assert.equal(A.usage(s, "2026-11").count, 0);
  assert(!L.backup(s).includes("图片识别"));
});

test("mocked speech, FX, receipt settlement takes priority, no remote IDs accepted", async () => {
  const seen = [];
  const output = { records: [row({ currency: "USD", cnyPaidAmount: 63.2, id: "unsafe", industryType: "不在列表" })] };
  const api = A.create(async path => {
    if (path.endsWith("fetch")) return { content: '{"date":"2024-02-29","base":"USD","quote":"CNY","rate":7.2}' };
    if (path.endsWith("asr")) return { text: "餐费", duration_ms: 1010 };
    if (path.endsWith("tts")) return "UklG";
    return { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(output) } }] };
  }, async item => seen.push(item), async () => L.categories(L.empty()), prompts);
  const [entry] = await api.recognize("example", "hash");
  assert.equal(entry.currency, "CNY");
  assert.equal(entry.originalMoney, "63.2");
  assert.equal(entry.industryType, "其他");
  assert.equal(entry.sourceImportKey, "image:hash:0");
  assert.equal(entry.id, undefined);
  assert.equal((await api.historicalRate("USD", "2024-02-29")).fxRate, 7.2);
  assert.equal(await api.transcribe({}), "餐费");
  await api.speak("餐A");
  assert.equal(seen[1].low, 0.005);
  assert.equal(seen[2].low, 2 * 0.39 / 3600);
  assert.equal(seen[3].high, 3 * 3 / 10000);
});

test("daily stickers follow total spend by category across pages and filters; no empty days are added", async () => {
  const state = L.empty();
  const rows = Array.from({ length: 103 }, (_, i) => ({
    day: i === 0 ? "2024-02-25" : "2024-02-26", name: "测试" + i, flowType: i ? "支出" : "收入",
    originalMoney: i === 1 ? 99 : 1, currency: "CNY", industryType: i === 1 ? "购物" : "餐饮"
  }));
  L.merge(state, await L.preview(rows));
  const expected = { "2024-02-25": "", "2024-02-26": "餐饮" };
  for (const args of [{}, { page: 1 }, { category: "购物" }, { day: "2024-02-25" }]) {
    assert.deepEqual(L.list(state, { month: "2024-02", ...args }).mainCategories, expected);
  }
  assert(!L.backup(state).includes("mainCategories"));
});
