"use strict";

const CashbookAPI = (() => {
  const { clean, validDate } = CashbookLedger;
  const priceDate = "2026-12-19";
  const number = value => Math.max(0, Math.floor(Number(value) || 0));
  const cost = (time, kind, usage, low, high = low) => ({ time, kind, usage, low, high });

  // RMB prices mirror ApiCosts.java. A weekday can also be a national holiday.
  function flash(time, kind, u) {
    if (u?.prompt_tokens == null || u?.completion_tokens == null) return cost(time, kind, "接口未返回可计费用量", null);
    const input = number(u.prompt_tokens);
    const hit = Math.min(input, number(u.prompt_cache_hit_tokens ?? u.prompt_tokens_details?.cached_tokens));
    const miss = number(u.prompt_cache_miss_tokens ?? (input - hit));
    const output = number(u.completion_tokens);
    const price = (hit * 0.02 + miss + 4 * output) / 1e6;
    const utc = new Date(time);
    const hour = utc.getUTCHours();
    const peak = utc.getUTCDay() % 6 !== 0 && ((hour >= 1 && hour < 4) || (hour >= 6 && hour < 10));
    return cost(time, kind, "缓存命中 " + hit + " · 未命中 " + miss + " · 输出 " + output + " token", price, peak ? 2 * price : price);
  }

  function usage(state, month) {
    const total = () => ({ count: 0, unknown: 0, low: 0, high: 0 });
    const sum = total();
    const groups = new Map();
    const rows = [];
    for (const row of state.usage.slice().sort((a, b) => b.time - a.time)) {
      const time = new Date(row.time);
      if (time.getFullYear() + "-" + String(time.getMonth() + 1).padStart(2, "0") !== month) continue;
      if (!groups.has(row.kind)) groups.set(row.kind, { kind: row.kind, ...total() });
      for (const group of [sum, groups.get(row.kind)]) {
        group.count++;
        if (row.low === null) group.unknown++;
        else {
          group.low += row.low;
          group.high += row.high;
        }
      }
      if (rows.length < 20) rows.push(row);
    }
    return { ...sum, priceDate, rows, groups: Array.from(groups.values()) };
  }

  function fields(row) {
    const currency = clean(row.currency, 5).toUpperCase();
    return { name: clean(row.name, 100), day: clean(row.day, 10), flowType: clean(row.flowType, 10),
      industryType: clean(row.industryType, 60), description: clean(row.description, 300), payType: clean(row.payType, 60),
      originalMoney: clean(row.originalMoney, 40),
      currency: /^[A-Z]{3}$/.test(currency) && !["XXX", "XTS"].includes(currency) ? currency : "" };
  }

  function predicted(row, choices) {
    const result = fields(row);
    const flagged = Array.isArray(row.reviewFields) ? row.reviewFields : [];
    result.reviewFields = ["name", "day", "flowType", "originalMoney", "currency", "industryType", "payType"]
      .filter(field => flagged.includes(field));
    if (result.flowType === "支出" && !choices.includes(result.industryType)) {
      result.industryType = "其他";
      result.reviewFields.push("industryType");
    }
    const actual = clean(row.cnyPaidAmount, 40);
    if (/^\d{1,12}(\.\d{1,2}0{0,4})?$/.test(actual) && Number(actual) > 0 && Number(actual) <= 1e9) {
      result.originalMoney = String(Number(actual));
      result.currency = "CNY";
      result.settledCny = true;
    }
    return result;
  }

  function rate(content, currency, date) {
    for (const match of String(content || "").matchAll(/\{[^{}]{1,2048}\}/g)) {
      let quote;
      try { quote = JSON.parse(match[0]); } catch { continue; }
      if (quote.base !== currency || quote.quote !== "CNY" || !validDate(quote.date) || quote.date > date ||
        Date.parse(date) - Date.parse(quote.date) > 14 * 86400000) continue;
      if (Number(quote.rate) <= 0 || !/^\d{1,12}(\.\d{1,12})?$/.test(String(quote.rate))) continue;
      return { fxRate: Number(quote.rate), fxDate: quote.date, fxSource: "Frankfurter" };
    }
    throw new Error("未找到有效的历史汇率，请核对币种或手填汇率");
  }

  // Shared with the iOS App Intent. Building a request and parsing the response
  // are synchronous so that an active browser or WebView is never required.
  function requestBody(choices, instructions, user, history = []) {
    const content = instructions + "\n所有支出都填 industryType，从这些分类中选择一个：" +
      JSON.stringify(choices) + "。按消费用途分类，用途不明确时选其他。" +
      "\n每条流水另附 reviewFields 数组，列出缺失或把握不大的字段名。" +
      "仅可用 name、day、flowType、originalMoney、currency、industryType、payType，确定时填空数组。" +
      "支付方式缺失可忽略。不得推测缺失金额。";
    const messages = [{ role: "system", content }, ...history, { role: "user", content: user }];
    return { model: "deepseek-flash", messages, thinking: { type: "disabled" },
      response_format: { type: "json_object" }, max_tokens: 8192 };
  }

  function imageMessage(url) {
    return [{ type: "text", text: "请提取图片中的流水并返回 JSON。" },
      { type: "image_url", image_url: { url, detail: "high" } }];
  }

  function parseAnswer(answer, choices, limit, checkReceipt) {
    const choice = answer?.choices?.[0];
    try {
      if (choice?.finish_reason !== "stop") throw new Error();
      const result = JSON.parse(choice.message.content);
      if (!Array.isArray(result.records) || result.records.length > limit) throw new Error();
      const records = result.records.map(row => predicted(row, choices));
      if (checkReceipt) return checkReceipt(result, records);
      return { reply: clean(result.reply, 350) || "请核对草稿。", records };
    } catch { throw new Error("DeepSeek 未返回完整的账单数据，请重试"); }
  }

  function create(send, log, categories, prompts) {
    async function complete(kind, instructions, user, history, limit, checkReceipt, beforeSend) {
      const choices = await categories();
      const body = requestBody(choices, instructions, user, history);
      const now = Date.now();
      if (beforeSend) await beforeSend();
      const answer = await send("/chat/completions", body, beforeSend);
      await log(flash(now, kind, answer?.usage));
      return parseAnswer(answer, choices, limit, checkReceipt);
    }

    async function chat({ history, drafts, message }, today) {
      const transcript = clean(message, 2000);
      if (!transcript) throw new Error("请先录音或输入记账内容");
      const turns = history.slice(-12).filter(t => ["user", "assistant"].includes(t.role))
        .map(t => ({ role: t.role, content: clean(t.content, 2000) }));
      const content = JSON.stringify({ message: transcript, currentDrafts: drafts.slice(0, 20).map(fields) });
      const result = await complete("记账整理", prompts.chat + "\n用户当地今天：" + today, content, turns, 20);
      return { transcript, ...result };
    }

    async function recognize(url, hash, shortcut) {
      const user = imageMessage(url);
      if (shortcut) {
        return complete("截图记账", prompts.image + CashbookReceipts.instructions, user, [], 30,
          (raw, rows) => CashbookReceipts.extract(raw, rows, hash), shortcut.beforeSend);
      }
      const { records } = await complete("图片识别", prompts.image, user, [], 30);
      return records.map((r, index) => ({ ...r, sourceImportKey: "image:" + hash + ":" + index }));
    }

    async function historicalRate(currency, day) {
      const time = Date.now();
      const url = "https://api.frankfurter.dev/v2/rate/" + currency + "/CNY?date=" + day;
      const page = await send("/v1/tools/fetch", { url });
      await log(cost(time, "汇率查询", "1 次网页读取", 0.005));
      return rate(page.content, currency, day);
    }

    async function transcribe(audio) {
      const time = Date.now();
      const result = await send("/v1/tools/asr", audio);
      const seconds = Math.ceil(number(result?.duration_ms ?? audio.duration) / 1000);
      await log(cost(time, "语音转写", seconds + " 秒", 0.39 * seconds / 3600, 0.78 * seconds / 3600));
      const text = clean(result?.text, 2000);
      if (!text) throw new Error("没有听清，请重新录音或用文字输入");
      return text;
    }

    async function speak(text) {
      const time = Date.now();
      const reply = await send("/v1/tools/tts", { text, format: "wav", filter_markdown: false });
      const chars = Array.from(text).reduce((n, c) => n + (/\p{Script=Han}/u.test(c) ? 2 : 1), 0);
      await log(cost(time, "语音朗读", chars + " 计费字符", chars * 1.5 / 10000, chars * 3 / 10000));
      if (typeof reply !== "string" || !reply.startsWith("UklG")) throw new Error("DeepSeek 暂时无法朗读");
      return reply;
    }

    return { chat, recognize, historicalRate, transcribe, speak, balance: () => send("/user/balance") };
  }
  return { create, usage, flash, rate, predicted, requestBody, parseAnswer, imageMessage };
})();
