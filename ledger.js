"use strict";

// The iOS app and Safari share the Android v1 interchange format. Keep only
// validated, whitelisted fields, and never put a credential in this object.
const CashbookLedger = (() => {
  const defaults = ["餐饮", "交通", "购物", "住房", "生活缴费", "医疗健康", "教育", "娱乐", "旅行", "人情", "其他"];
  const empty = () => ({ version: 1, flows: [], categories: [], rates: {}, usage: [] });
  const clean = (value, limit) => String(value ?? "").replaceAll("\0", "").trim().slice(0, limit);
  const fail = message => { throw new Error(message); };

  function validDate(day) {
    if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day < "1900-01-01") return false;
    const value = new Date(day + "T00:00:00Z");
    return Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === day;
  }

  function monthLength(month) {
    if (!validDate(month + "-01")) fail("请选择有效的账单月份");
    const [y, m] = month.split("-").map(Number);
    return new Date(y, m, 0).getDate();
  }

  // Use integers for decimal multiplication, round half up once at the
  // boundary to CNY cents and reject totals beyond safe integer precision.
  function decimal(value, places) {
    let s = typeof value === "number" && value > 0 && value < 0.000001 ?
      value.toFixed(places).replace(/0+$/, "").replace(/\.$/, "") : String(value ?? "").trim();
    if (typeof value === "number" && Number(s) !== value) fail("请核对金额或汇率的精度");
    if (!/^\d{1,12}(\.\d+)?$/.test(s)) fail("请填写有效的金额或汇率");
    const [whole, fraction = ""] = s.split(".");
    if (fraction.length > places) fail("小数位不能超过 " + places + " 位");
    return { units: BigInt(whole + fraction), scale: 10n ** BigInt(fraction.length), number: Number(s) };
  }

  function cny(original, rate = 1) {
    const a = decimal(original, 6);
    const b = decimal(rate, 12);
    if (!b.units) fail("汇率必须大于零");
    const scale = a.scale * b.scale;
    const cents = (a.units * b.units * 100n + scale / 2n) / scale;
    if (cents > 100000000000000n) fail("折合人民币的金额超出范围");
    return Number(cents);
  }

  function draft(row) {
    if (!validDate(row.day)) fail("请填写有效的交易日期");
    const name = clean(row.name, 100);
    if (!name) fail("请填写交易名称");
    if (!["支出", "收入", "不计收支"].includes(row.flowType)) fail("请选择收支类型");
    const currency = clean(row.currency, 5).toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency) || ["XXX", "XTS"].includes(currency)) fail("请填写三位币种代码");
    const original = decimal(row.originalMoney, 6);
    if (original.units > 1000000000n * original.scale) fail("原金额超出范围");
    const data = { day: row.day, flowType: row.flowType, name, currency, originalMoney: original.number,
      description: clean(row.description, 300), industryType: clean(row.industryType, 60), payType: clean(row.payType, 60) };
    if (typeof row.id === "string" && /^[a-zA-Z0-9:-]{1,120}$/.test(row.id)) data.id = row.id;
    const source = clean(row.sourceImportKey, 120);
    if (source) data.sourceImportKey = source;
    return data;
  }

  function priced(entry, quote, actual) {
    if (!validDate(quote.fxDate) || quote.fxDate > entry.day) fail("请核对汇率日期");
    const fx = decimal(quote.fxRate, 12);
    if (fx.units === 0n) fail("汇率必须大于零");
    const cents = actual === undefined ? cny(entry.originalMoney, quote.fxRate) : cny(actual);
    return { ...entry, money: cents / 100, fxDate: quote.fxDate, fxSource: clean(quote.fxSource, 40), fxRate: fx.number };
  }

  function priceCny(row) {
    const entry = draft(row);
    if (entry.currency !== "CNY") fail("请先核对外币");
    if (entry.flowType === "支出" && !entry.industryType) entry.industryType = "其他";
    return priced(entry, { fxRate: 1, fxDate: entry.day, fxSource: "CNY" });
  }

  async function preview(rows, lookup) {
    if (!Array.isArray(rows) || !rows.length || rows.length > 300) fail("每次可确认 1 到 300 笔流水");
    const result = [];
    for (const row of rows) {
      try {
        const entry = draft(row);
        if (entry.flowType === "支出" && !entry.industryType) entry.industryType = "其他";
        const { day, currency } = entry;
        let quote;
        if (currency === "CNY") quote = { fxRate: 1, fxDate: day, fxSource: "CNY" };
        else if (row.manualRate) quote = { fxRate: row.manualRate, fxDate: day, fxSource: "手填" };
        else if (currency === row.existingCurrency && day === row.existingDay && row.existingRate) {
          quote = { fxRate: row.existingRate, fxDate: row.existingRateDay, fxSource: row.existingRateSource };
        } else quote = await lookup(currency, day);
        result.push(priced(entry, quote));
      } catch (error) {
        result.push({ error: error.message || "请检查金额和汇率" });
      }
    }
    return result;
  }

  function id() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  }

  function merge(state, prepared, editing = false) {
    const records = new Map(state.flows.map(r => [r.id, r]));
    const sources = new Set(state.flows.map(r => r.sourceImportKey).filter(Boolean));
    const additions = [];
    let count = 0;
    for (const [index, row] of prepared.entries()) {
      if (row.error) fail("第 " + (index + 1) + " 笔：" + row.error);
      const key = row.id || id();
      const old = records.get(key);
      if (old && !editing) continue;
      if (row.sourceImportKey && row.sourceImportKey !== old?.sourceImportKey && sources.has(row.sourceImportKey)) continue;
      if (editing && row.id && !old) fail("该笔流水已被删除，请重新打开账本");
      const entry = { ...row, id: key };
      if (!old) additions.push(entry);
      if (entry.sourceImportKey) sources.add(entry.sourceImportKey);
      records.set(key, entry);
      count++;
    }
    state.flows = additions.concat(state.flows.map(row => records.get(row.id)));
    return count;
  }

  async function parseBackup(text, fingerprint) {
    let data;
    try { data = JSON.parse(text.replace(/^\uFEFF/, "")); }
    catch { fail("文件不是有效的 JSON 账本"); }
    if (!Array.isArray(data)) {
      if (data?.format !== "cashbook.ledger" || data.schemaVersion !== 1 || !Array.isArray(data.flows)) {
        fail("不支持这个账本备份版本");
      }
      data = data.flows;
    }
    const ready = [];
    for (const [index, row] of data.entries()) {
      try {
        if (!row || typeof row !== "object" || row.money == null) fail("缺少金额");
        const raw = { ...row, name: clean(row.name, 100) || "未命名流水", flowType: row.flowType || "不计收支" };
        if (!raw.currency) Object.assign(raw, { currency: "CNY", originalMoney: row.money });
        if (raw.currency === "CNY") Object.assign(raw, { fxRate: 1, fxDate: row.day, fxSource: "CNY" });
        const entry = draft(raw);
        if (!entry.id) entry.id = "legacy:" + await fingerprint(JSON.stringify([index, row]));
        ready.push(priced(entry, raw, row.money));
      } catch (err) {
        fail("备份第 " + (index + 1) + " 笔格式有误：" + err.message + "。未导入任何记录。");
      }
    }
    return ready;
  }

  const byDay = (a, b) => a.day < b.day ? 1 : a.day > b.day ? -1 : 0;
  const categoryOf = row => row.industryType || "未分类";
  function categories(state) {
    const used = state.flows.filter(r => r.flowType === "支出").map(categoryOf);
    return [...new Set([...defaults, ...state.categories, ...used])].filter(name => name && name !== "未分类");
  }

  function overview(state) {
    return { total: state.flows.length, latest: state.flows.reduce((day, r) => r.day > day ? r.day : day, "") };
  }

  function addCategory(state, value) {
    const name = String(value).trim();
    if (name.length > 30 || !name || name === "未分类") fail("请输入 1 到 30 个字的分类名称");
    if (categories(state).includes(name)) fail("已有这个分类");
    state.categories.push(name);
    return categories(state);
  }

  function backup(state) {
    return JSON.stringify({ format: "cashbook.ledger", schemaVersion: 1, exportedAt: new Date().toISOString(),
      flows: state.flows.slice().sort(byDay) });
  }

  function list(state, { month, category, day, page = 0 }) {
    monthLength(month);
    if (day && (!validDate(day) || !day.startsWith(month + "-"))) fail("请选择当月日期");
    const totals = new Map();
    const expenses = new Map();
    const matches = [];
    let count = 0, outCents = 0, inCents = 0;
    for (const row of state.flows) {
      if (!row.day.startsWith(month + "-")) continue;
      // Decorations describe the entire day, even while filtering or paging.
      if (!expenses.has(row.day)) expenses.set(row.day, new Map());
      if (row.flowType === "支出" && row.money > 0) {
        const group = expenses.get(row.day), name = categoryOf(row);
        group.set(name, (group.get(name) || 0) + Math.round(row.money * 100));
      }
      if (category && (row.flowType !== "支出" || categoryOf(row) !== category)) continue;
      if (!day || row.day === day) matches.push(row);
      const current = totals.get(row.day) || { day: row.day, count: 0, outCents: 0, inCents: 0 };
      const cents = Math.round(row.money * 100);
      if (row.flowType === "支出") {
        current.outCents += cents;
        outCents += cents;
      } else if (row.flowType === "收入") {
        current.inCents += cents;
        inCents += cents;
      }
      current.count++;
      count++;
      totals.set(row.day, current);
    }
    if (![inCents, outCents].every(Number.isSafeInteger)) fail("金额合计超出安全范围");
    const offset = page * 100;
    const mainCategories = Object.fromEntries(Array.from(expenses, ([date, groups]) => {
      const best = Array.from(groups.keys()).sort((a, b) => groups.get(b) - groups.get(a) || a.localeCompare(b, "zh-CN"))[0];
      return [date, best || ""];
    }));
    return { count, outCents, inCents, mainCategories, days: Array.from(totals.values()).sort(byDay),
      rows: matches.sort(byDay).slice(offset, offset + 100), more: matches.length > offset + 100 };
  }

  function statistics(state, month) {
    const data = list(state, { month });
    const daily = [];
    for (const row of data.days.slice().reverse()) {
      if (row.outCents) daily.push({ day: row.day, kind: "支出", cents: row.outCents });
      if (row.inCents) daily.push({ day: row.day, kind: "收入", cents: row.inCents });
    }
    const groups = new Map();
    for (const row of state.flows) {
      if (!row.day.startsWith(month + "-") || row.flowType !== "支出") continue;
      const name = categoryOf(row);
      const part = groups.get(name) || { name, count: 0, cents: 0 };
      part.cents += Math.round(row.money * 100);
      part.count++;
      groups.set(name, part);
    }
    return { days: monthLength(month), daily, categories: Array.from(groups.values()).sort((a, b) => b.cents - a.cents) };
  }

  return { empty, id, validDate, clean, draft, cny, priceCny, preview, merge, parseBackup, overview, categories, addCategory,
    backup, list, statistics };
})();
