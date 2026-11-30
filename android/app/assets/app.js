"use strict";

const $ = id => document.getElementById(id);
let port;
let counter = 0;
const pending = new Map();
let settings = {};
let monthPage = 0;
let listRequest = 0;
let usageRequest = 0;
let mode = "manual";
let draftData = [];
let previewReady = false;
let history = [];
let working = false;
let recording = false;
let timer;
let audioUrl;

window.addEventListener("message", event => {
  if (event.data !== "cashbook-android" || !event.ports[0]) return;
  port = event.ports[0];
  port.onmessage = ({ data }) => {
    const response = JSON.parse(data);
    if (response.event === "photoProgress") $("photo-progress").textContent = response.detail;
    if (response.event === "transcript") $("chat-text").value = response.detail;
    if (response.event === "recordingStopped") setRecording(false);
    if (response.event === "usageIssue") say(response.detail, true);
    const call = pending.get(response.id);
    if (!call) return;
    pending.delete(response.id);
    if (response.error) call.reject(new Error(response.error));
    else call.resolve(response.result);
  };
  initialize().catch(report);
}, { once: true });

function request(action, args = {}) {
  if (!port) return Promise.reject(new Error("正在打开账本，请稍后"));
  const id = ++counter;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    port.postMessage(JSON.stringify({ id, action, args }));
  });
}

function localDate() {
  const now = new Date();
  const pad = value => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function yuan(value) {
  return "¥" + Number(value).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function say(text = "", isError = false, dialog = document.querySelector("dialog[open]")) {
  const message = dialog ? dialog.querySelector(".message") : $("home-message");
  message.textContent = text;
  message.classList.toggle("error", isError);
}

function report(error) {
  say(error.message || "请稍后重试", true);
}

function bind(id, handler, event = "click") {
  $(id).addEventListener(event, async e => {
    e.preventDefault();
    try {
      await handler(e);
    } catch (err) {
      report(err);
    }
  });
}

async function initialize() {
  $("month").value ||= localDate().slice(0, 7);
  await Promise.all([readSettings(), refreshLedger()]);
}

async function readSettings() {
  settings = await request("settings");
  $("key-state").textContent = settings.apiKey ? "已保存密钥。填写新密钥可以替换。" :
    "使用图片、语音或自动汇率时需要填写密钥。";
  $("clear-key").hidden = !settings.apiKey;
  $("legacy").hidden = !settings.legacy;
  $("version").textContent = "版本 " + settings.version;
}

async function refreshLedger(reset = true) {
  const statement = ++listRequest;
  if (reset) monthPage = 0;
  const data = await request("list", { month: $("month").value, page: monthPage });
  if (statement !== listRequest) return;
  $("out").textContent = yuan(data.outCents / 100);
  $("in").textContent = yuan(data.inCents / 100);
  $("count").textContent = data.count + " 笔";
  $("empty").hidden = data.count > 0;
  $("more").hidden = !data.more;
  if (reset) $("entries").replaceChildren();
  for (const entry of data.rows) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    const info = document.createElement("span");
    const title = document.createElement("span");
    title.className = "entry-title";
    title.textContent = entry.name;
    const meta = document.createElement("span");
    meta.className = "caption";
    meta.textContent = [entry.day, entry.flowType, entry.description].filter(Boolean).join(" · ");
    info.append(title, meta);
    const value = document.createElement("span");
    value.className = "entry-money" + (entry.flowType === "支出" ? " expense" : "");
    value.textContent = yuan(entry.money);
    button.append(info, value);
    button.addEventListener("click", () => {
      if (!working) openReview("edit", [{
        ...entry, existingCurrency: entry.currency, existingDay: entry.day, existingRate: entry.fxRate,
        existingRateDay: entry.fxDate, existingRateSource: entry.fxSource
      }]);
    });
    item.append(button);
    $("entries").append(item);
  }
}

function openSettings(message = "") {
  const dialog = $("settings-dialog");
  $("key").value = "";
  if (!dialog.open) dialog.showModal();
  say(message, false, dialog);
}

function haveKey() {
  if (settings.apiKey) return true;
  openSettings("先保存 DeepSeek API 密钥，再开始识别。");
  return false;
}

function openReview(next, rows, failures = []) {
  mode = next;
  history = [];
  $("review-title").textContent = { manual: "手动记账", voice: "语音记账", photos: "核对图片流水", edit: "编辑流水" }[mode];
  $("voice-panel").hidden = mode !== "voice";
  $("delete").hidden = mode !== "edit";
  $("chat").replaceChildren();
  $("chat-text").value = "";
  const photoErrors = $("photo-errors");
  photoErrors.textContent = failures.join("\n");
  photoErrors.hidden = !failures.length;
  setRecording(false);
  clearAudio();
  renderDrafts(rows);
  $("review-dialog").showModal();
  say();
}

function renderDrafts(rows) {
  draftData = rows;
  previewReady = false;
  const target = $("drafts");
  target.replaceChildren();
  rows.forEach((row, index) => {
    const fragment = $("draft-template").content.cloneNode(true);
    const fieldset = fragment.querySelector("fieldset");
    fieldset.disabled = working;
    fragment.querySelector("legend").textContent = rows.length > 1 ? `第 ${index + 1} 笔` : "流水";
    fragment.querySelector(".draft-select").hidden = rows.length === 1 && !row.imageName;
    fragment.querySelector("[data-image]").textContent = row.imageName || "";
    for (const input of fragment.querySelectorAll("[data-field]:not([type=checkbox])")) {
      input.value = row[input.dataset.field] ?? "";
    }
    fieldset.addEventListener("input", () => {
      previewReady = false;
      for (const quote of target.querySelectorAll(".quote")) quote.hidden = true;
      buttons();
    });
    target.append(fragment);
  });
  buttons();
}

function selectedRows() {
  return Array.from($("drafts").querySelectorAll("fieldset"))
    .map((node, index) => ({ node, data: draftData[index] }))
    .filter(item => item.node.querySelector("[data-field=selected]").checked)
    .map(({ node, data }) => {
      const fields = {};
      for (const input of node.querySelectorAll("[data-field]:not([type=checkbox])")) {
        fields[input.dataset.field] = input.value.trim();
      }
      fields.currency = fields.currency.toUpperCase();
      return { node, draft: { ...data, ...fields } };
    });
}

function buttons() {
  const rows = selectedRows();
  const foreign = rows.some(({ draft }) => draft.currency && draft.currency !== "CNY");
  $("preview").hidden = !foreign;
  $("preview").disabled = working || recording;
  $("save").disabled = working || recording || rows.length === 0 || (foreign && !previewReady);
  $("delete").disabled = working;
  $("record").disabled = working;
  $("chat-text").disabled = working || recording;
  $("chat-form").querySelector("button").disabled = working || recording;
}

function setWorking(value) {
  working = value;
  $("manual").disabled = value;
  $("voice").disabled = value;
  $("photos").disabled = value;
  $("settings").disabled = value;
  for (const fieldset of $("drafts").querySelectorAll("fieldset")) fieldset.disabled = value;
  for (const btn of document.querySelectorAll("dialog button[data-close]")) btn.disabled = value || recording;
  buttons();
}

function setRecording(value) {
  recording = value;
  clearTimeout(timer);
  $("record").textContent = value ? "停止并发送" : "开始说话";
  $("cancel-record").hidden = !value;
  for (const btn of $("review-dialog").querySelectorAll("button[data-close]")) btn.disabled = value || working;
  buttons();
  if (value) timer = setTimeout(() => $("record").click(), 60000);
}

function clearAudio() {
  const player = $("voice-audio");
  player.pause();
  player.hidden = true;
  player.removeAttribute("src");
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = undefined;
}

function conversationArgs() {
  return {
    history: history.slice(-12),
    drafts: selectedRows().map(({ draft }) => draft),
  };
}

function addChat(role, text) {
  const bubble = document.createElement("p");
  bubble.className = role;
  bubble.textContent = text;
  $("chat").append(bubble);
  $("chat").scrollTop = $("chat").scrollHeight;
  history.push({ role, content: text });
}

async function processTurn(action, message = "") {
  setWorking(true);
  say(action === "stopRecord" ? "转写并整理草稿中…" : "整理草稿中…");
  try {
    const answer = await request(action, { ...conversationArgs(), message });
    $("chat-text").value = "";
    addChat("user", answer.transcript || message);
    addChat("assistant", answer.reply);
    renderDrafts(answer.records);
    say();
    if ($("read-aloud").checked) {
      try {
        clearAudio();
        const data = await request("speak", { text: answer.reply });
        const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
        audioUrl = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
        const player = $("voice-audio");
        player.src = audioUrl;
        player.hidden = false;
        await player.play().catch(() => {});
      } catch (error) {
        say(error.message, true);
      }
    }
  } finally {
    setWorking(false);
  }
}

bind("storage", () => request("storage"));
bind("settings", () => openSettings());
bind("key-form", async () => {
  await request("saveKey", { value: $("key").value });
  $("key").value = "";
  await readSettings();
  say("密钥已保存在手机。");
}, "submit");
bind("clear-key", async () => {
  await request("clearKey");
  await readSettings();
  say("已移除密钥。");
});
bind("export", async () => {
  if (await request("export")) say("账本备份已保存。");
});
bind("restore", async () => {
  const count = await request("restore");
  if (count === null) return;
  await refreshLedger();
  say(`已导入 ${count} 笔流水。`);
});
bind("legacy", () => request("openLegacy"));
bind("api-costs", async () => {
  $("settings-dialog").close();
  $("cost-dialog").showModal();
  $("cost-month").value ||= localDate().slice(0, 7);
  $("balance-result").textContent = "";
  await refreshUsage();
});
bind("cost-month", refreshUsage, "change");
bind("pricing", () => request("pricing"));
bind("balance", async () => {
  if (!settings.apiKey) {
    $("cost-dialog").close();
    openSettings("请先保存 DeepSeek API 密钥，再查询账户余额。");
    return;
  }
  const button = $("balance");
  button.disabled = true;
  $("balance-result").textContent = "正在查询账户余额…";
  try {
    const result = await request("balance");
    const balances = (result.balance_infos || []).map(item => `${item.currency} ${item.total_balance}`);
    $("balance-result").textContent = balances.length ? "当前账户可用余额 " + balances.join(" · ") : "当前账户没有余额数据。";
    if (result.is_available === false) $("balance-result").textContent += " 当前余额不足以调用 API。";
  } catch (error) {
    $("balance-result").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
bind("month", () => refreshLedger(), "change");
bind("more", () => {
  monthPage++;
  return refreshLedger(false);
});
bind("manual", () => openReview("manual", [{ day: localDate(), flowType: "支出", currency: "CNY" }]));
bind("voice", () => {
  if (haveKey()) openReview("voice", []);
});
bind("chat-form", async () => {
  const message = $("chat-text").value.trim();
  if (message) await processTurn("chat", message);
}, "submit");
bind("record", async () => {
  if (recording) {
    setRecording(false);
    await processTurn("stopRecord");
  } else {
    setWorking(true);
    try {
      await request("record");
      setRecording(true);
    } finally {
      setWorking(false);
    }
  }
});
bind("cancel-record", async () => {
  await request("cancelRecord");
  setRecording(false);
});
bind("photos", async () => {
  if (!haveKey()) return;
  setWorking(true);
  $("photo-progress").textContent = "请选取图片…";
  $("photo-task").hidden = false;
  say();
  try {
    const answer = await request("photos");
    if (!answer) return;
    const failures = answer.stopped ? ["已停止后续识别。", ...answer.failures] : answer.failures;
    if (answer.rows.length > 0) openReview("photos", answer.rows, failures);
    else say(failures.join("\n") || "未识别到流水", true);
  } finally {
    $("photo-task").hidden = true;
    setWorking(false);
  }
});
bind("stop-photos", async () => {
  await request("cancelPhotos");
  $("photo-progress").textContent = "等待当前图片返回，随后停止…";
});

bind("preview", async () => {
  const rows = selectedRows();
  setWorking(true);
  say("查找交易日汇率…");
  try {
    const result = await request("preview", { rows: rows.map(({ draft }) => draft) });
    previewReady = !result.some(item => item.error);
    result.forEach((value, index) => {
      const quote = rows[index].node.querySelector(".quote");
      quote.hidden = false;
      quote.textContent = value.error ||
        (value.currency === "CNY" ? yuan(value.money) :
          `${yuan(value.money)} · ${value.fxDate} · 汇率 ${value.fxRate} · ${value.fxSource}`);
      quote.classList.toggle("error", Boolean(value.error));
    });
    say();
  } finally {
    setWorking(false);
  }
});
bind("save", async () => {
  const rows = selectedRows().map(({ draft }) => draft);
  setWorking(true);
  try {
    const count = await request("save", { rows });
    $("review-dialog").close();
    clearAudio();
    $("month").value = rows[0].day.slice(0, 7);
    await refreshLedger();
    const skipped = rows.length - count;
    say(`已保存 ${count} 笔流水${skipped ? `，跳过 ${skipped} 笔重复记录` : ""}。`);
  } finally {
    setWorking(false);
  }
});
bind("delete", async () => {
  if (!window.confirm("删除这笔流水？")) return;
  await request("delete", { id: draftData[0].id });
  $("review-dialog").close();
  await refreshLedger();
});

for (const dialog of document.querySelectorAll("dialog")) {
  dialog.querySelector("[data-close]").addEventListener("click", () => {
    if (!working && !recording) dialog.close();
  });
  dialog.addEventListener("cancel", event => {
    if (working || recording) event.preventDefault();
  });
}
$("review-dialog").addEventListener("close", clearAudio);
window.cashbookBack = () => {
  const dialog = document.querySelector("dialog[open]");
  if (dialog) {
    if (!working && !recording) dialog.close();
    return true;
  }
  return false;
};

function dollars(value) {
  return "$" + Number(value).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 9});
}

function estimate(low, high) {
  if (low === null) return "待确认";
  return Number(low) === Number(high) ? dollars(low) : dollars(low) + "–" + dollars(high);
}

function costItem(label, description, price) {
  const row = document.createElement("li");
  const info = document.createElement("span");
  info.textContent = label;
  if (description) {
    const detail = document.createElement("span");
    detail.className = "caption";
    detail.textContent = "\n" + description;
    info.append(detail);
  }
  const amount = document.createElement("strong");
  amount.textContent = price;
  row.append(info, amount);
  return row;
}

async function refreshUsage() {
  const call = ++usageRequest;
  const data = await request("usage", { month: $("cost-month").value });
  if (call !== usageRequest) return;
  $("cost-total").textContent = estimate(data.low, data.high);
  $("cost-empty").hidden = data.count > 0;
  $("cost-details").hidden = !data.rows.length;
  $("cost-groups").replaceChildren(...data.groups.map(row =>
    costItem(row.kind, row.count + " 次调用", row.count === row.unknown ? "待确认" : estimate(row.low, row.high))));
  $("cost-rows").replaceChildren(...data.rows.map(row =>
    costItem(row.kind, new Date(row.time).toLocaleString("zh-CN") + "\n" + row.usage, estimate(row.low, row.high))));
  $("cost-basis").textContent = "按 " + data.priceDate +
    " DeepSeek 公开价格估算。高峰时段和语音优惠显示区间。实际扣费以 DeepSeek 账单为准。" +
    (data.unknown ? "\n" + data.unknown + " 条调用缺少用量，暂未计入合计。" : "");
}
