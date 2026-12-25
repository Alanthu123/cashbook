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
let quoteKey = "";
let attemptedKey = "";
let fxRequest = "";
let fxTimer;
let history = [];
let working = false;
let recording = false;
let voiceStarting = false;
let voicePress;
let timer;
let audioUrl;
let openEntry;
let deleteEntry;
let photoItems = [];
let monthStats;
let chartMode = "line";
let statsRequest = 0;

function notice(event, detail) {
  if (event === "quickRefresh") window.CashbookQuick?.refresh().catch(report);
  if (event === "quickStatus") window.CashbookQuick?.status().catch(report);
  if (event === "photoProgress") $("photo-progress").textContent = detail;
  if (event === "audioLevel" && recording) renderAudioLevel(detail);
  if (event === "transcript") $("chat-text").value = detail;
  if (event === "recordingStopped") setRecording(false);
  if (event === "usageIssue") say(detail, true);
}

if (!window.cashbookPlatform) window.addEventListener("message", event => {
  if (event.data !== "cashbook-android" || !event.ports[0]) return;
  port = event.ports[0];
  port.onmessage = ({ data }) => {
    const response = JSON.parse(data);
    if (response.event) notice(response.event, response.detail);
    const call = pending.get(response.id);
    if (!call) return;
    pending.delete(response.id);
    if (response.error) call.reject(new Error(response.error));
    else call.resolve(response.result);
  };
  initialize().catch(report);
}, { once: true });

function request(action, args = {}) {
  if (window.cashbookPlatform) return window.cashbookPlatform.request(action, args, notice);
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

function say(text = "", isError = false, dialog = activeDialog()) {
  const message = dialog ? dialog.querySelector(".message") : $("home-message");
  message.textContent = text;
  message.classList.toggle("error", isError);
}

function activeDialog() {
  const dialogs = document.querySelectorAll("dialog[open]");
  return dialogs[dialogs.length - 1];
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
  await window.CashbookQuick?.refresh(true);
}

async function readSettings() {
  settings = await request("settings");
  $("migrate").hidden = settings.total !== 0;
  $("key-state").textContent = settings.sessionKey ?
    (settings.apiKey ? "本次已启用。关闭或重新载入后需再填写。" : "密钥仅用于本次打开，不写入账本或浏览器存储。") :
    settings.apiKey ? "已保存密钥。填写新密钥可以替换。" : "使用图片、语音或自动汇率时需要填写密钥。";
  $("clear-key").hidden = !settings.apiKey;
  $("legacy").hidden = !settings.legacy;
  $("version").textContent = "版本 " + settings.version;
  window.CashbookQuick?.displayPending();
  populateCategories();
}

function populateCategories() {
  const filter = $("category-filter");
  const previous = filter.value;
  filter.replaceChildren(new Option("全部流水", ""));
  for (const name of [...(settings.categories || []), "未分类"]) filter.add(new Option(name, name));
  filter.value = Array.from(filter.options).some(option => option.value === previous) ? previous : "";
  $("category-names").textContent = (settings.categories || []).join("、");
}

async function refreshLedger(reset = true) {
  const statement = ++listRequest;
  const page = reset ? 0 : monthPage + 1;
  $("month").value ||= localDate().slice(0, 7);
  const category = $("category-filter").value;
  $("more").disabled = true;
  try {
    const data = await request("list", { month: $("month").value, page, category, day: Daily.day });
    if (statement !== listRequest) return;
    Daily.render(data, reset, category);
    window.CashbookJournal?.render(data);
    monthPage = page;
  } finally {
    if (statement === listRequest) $("more").disabled = false;
  }
}

function entryItem(entry) {
  const item = document.createElement("li");
  item.className = "entry";
  const front = document.createElement("div");
  front.className = "entry-front";
  const button = document.createElement("button");
  button.className = "entry-body";
  const info = document.createElement("span");
  info.className = "entry-info";
  const title = document.createElement("span");
  title.className = "entry-title";
  title.textContent = entry.name;
  const meta = document.createElement("span");
  meta.className = "caption";
  meta.textContent = [entry.flowType === "支出" ? entry.industryType || "未分类" : entry.flowType,
    entry.description || entry.payType].filter(Boolean).join(" · ");
  info.append(title, meta);
  const value = document.createElement("span");
  value.className = "entry-money " + ({ 支出: "expense", 收入: "income" }[entry.flowType] || "neutral");
  value.textContent = (entry.flowType === "支出" ? "−" : entry.flowType === "收入" ? "+" : "") + yuan(entry.money);
  button.setAttribute("aria-label", [entry.day, entry.name, entry.flowType, yuan(entry.money), meta.textContent].join("，"));
  button.append(Daily.badge(entry), info, value);
  const actions = document.createElement("div");
  actions.className = "entry-actions";
  const edit = document.createElement("button");
  edit.textContent = "编辑";
  edit.addEventListener("click", () => editFlow(entry));
  const remove = document.createElement("button");
  remove.textContent = "删除";
  remove.className = "danger";
  remove.addEventListener("click", () => confirmDelete(entry));
  actions.append(edit, remove);
  const menu = document.createElement("button");
  menu.className = "entry-menu quiet";
  menu.textContent = "⋯";
  menu.setAttribute("aria-label", entry.name + "的流水操作");
  menu.setAttribute("aria-expanded", "false");
  menu.addEventListener("click", () => {
    if (!working) showEntryActions(openEntry === item ? null : item);
  });
  button.addEventListener("click", () => {
    if (!working) {
      if (openEntry === item) showEntryActions();
      else editFlow(entry);
    }
  });
  front.append(button, menu);
  item.append(actions, front);
  addSwipe(front, item);
  return item;
}

function editFlow(entry) {
  if (working) return;
  showEntryActions();
  openReview("edit", [{
    ...entry, existingCurrency: entry.currency, existingDay: entry.day, existingRate: entry.fxRate,
    existingRateDay: entry.fxDate, existingRateSource: entry.fxSource
  }]);
}

function showEntryActions(item = null) {
  if (openEntry) {
    openEntry.classList.remove("is-open");
    openEntry.querySelector(".entry-menu").setAttribute("aria-expanded", "false");
  }
  openEntry = item;
  if (item) {
    item.classList.add("is-open");
    item.querySelector(".entry-menu").setAttribute("aria-expanded", "true");
  }
}

function addSwipe(front, item) {
  let start;
  let suppressClickUntil = 0;
  front.addEventListener("pointerdown", event => {
    if (working || !event.isPrimary || event.button !== 0 || event.target.closest(".entry-menu")) return;
    start = { id: event.pointerId, x: event.clientX, y: event.clientY, horizontal: false, open: openEntry === item };
  });
  front.addEventListener("pointermove", event => {
    if (!start || event.pointerId !== start.id) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.horizontal) {
      if (Math.abs(dy) >= 12 && Math.abs(dy) > Math.abs(dx)) {
        start = null;
        return;
      }
      if (Math.abs(dx) < 12 || Math.abs(dx) < 1.2 * Math.abs(dy)) return;
      start.horizontal = true;
      front.setPointerCapture(event.pointerId);
      if (openEntry && openEntry !== item) showEntryActions();
      item.classList.add("is-open");
      front.style.transition = "none";
    }
    front.style.transform = "translateX(" + Math.max(-132, Math.min(0, dx - (start.open ? 132 : 0))) + "px)";
  });
  const end = event => {
    if (event.type === "lostpointercapture" && event.target !== front) return;
    if (!start || event.pointerId !== start.id) return;
    const gesture = start;
    start = null;
    if (!gesture.horizontal) return;
    suppressClickUntil = performance.now() + 350;
    front.style.transition = "";
    front.style.transform = "";
    const dx = event.clientX - gesture.x;
    const keepOpen = event.type !== "pointerup" ? gesture.open : gesture.open ? dx <= 48 : dx < -48;
    if (keepOpen) showEntryActions(item);
    else {
      item.classList.remove("is-open");
      if (openEntry === item) showEntryActions();
    }
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) front.addEventListener(type, end);
  front.addEventListener("click", event => {
    if (event.detail && event.target.closest(".entry-body") && performance.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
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

function openReview(next, rows, failures = [], quickRecord) {
  mode = next;
  history = [];
  window.CashbookQuick?.resetReview(quickRecord);
  $("review-title").textContent = { manual: "手动记账", voice: "语音记账", photos: "核对图片流水",
    quick: "核对截图流水", edit: "编辑流水" }[mode];
  $("voice-panel").hidden = mode !== "voice";
  $("delete").hidden = mode !== "edit";
  $("chat").replaceChildren();
  $("chat-text").value = "";
  const photoErrors = $("photo-errors");
  photoErrors.textContent = failures.join("\n");
  photoErrors.hidden = !failures.length;
  setRecording(false);
  clearAudio();
  renderDrafts(rows, !!quickRecord?.existing);
  window.CashbookJournal?.review(mode, rows, quickRecord);
  $("review-dialog").showModal();
  $("review-dialog").querySelector(".sheet-body").scrollTop = 0;
  scheduleFx();
  say();
}

function renderDrafts(rows, quickExisting = false) {
  draftData = rows;
  quoteKey = "";
  attemptedKey = "";
  const target = $("drafts");
  target.replaceChildren();
  rows.forEach((row, index) => {
    const fragment = $("draft-template").content.cloneNode(true);
    const fieldset = fragment.querySelector("fieldset");
    fieldset.disabled = working;
    fragment.querySelector("legend").textContent = rows.length > 1 ? `第 ${index + 1} 笔` : "流水";
    fragment.querySelector(".draft-select").hidden = rows.length === 1 && !row.imageName;
    const info = fragment.querySelector("[data-image]");
    info.textContent = row.imageName || "";
    if (mode === "quick" && rows.length > 1) {
      fragment.querySelector("[data-field=selected]").checked = false;
      const old = row.duplicateOf;
      if (old) {
        info.textContent = "疑似重复 · 已有「" + old.name + "」" + old.day + " " + yuan(old.money);
        info.classList.add("error");
      }
    }
    const category = fragment.querySelector("[data-field=industryType]");
    const saved = row.industryType || (row.flowType === "支出" ? "其他" : "");
    category.add(new Option("请选择", ""));
    for (const name of new Set([...(settings.categories || []), saved].filter(Boolean))) {
      category.add(new Option(name, name));
    }
    for (const input of fragment.querySelectorAll("[data-field]:not([type=checkbox])")) {
      input.value = row[input.dataset.field] ?? "";
    }
    category.value = saved;
    const settlement = fragment.querySelector("[data-settlement]");
    settlement.hidden = !row.settledCny;
    DraftGuide.setup(fieldset, row, index, mode, quickExisting);
    fieldset.addEventListener("input", event => {
      if (["currency", "originalMoney"].includes(event.target.dataset.field)) {
        settlement.hidden = !row.settledCny || fieldset.querySelector("[data-field=currency]").value !== "CNY" ||
          fieldset.querySelector("[data-field=originalMoney]").value !== String(row.originalMoney);
      }
      scheduleFx();
    });
    target.append(fragment);
  });
  buttons();
  scheduleFx();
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
  const guide = DraftGuide.summary(rows);
  const foreign = rows.some(({ draft }) => draft.currency && draft.currency !== "CNY");
  $("preview").hidden = !foreign;
  $("preview").disabled = working || recording || Boolean(fxRequest);
  const label = fxRequest ? "查询汇率中…" : attemptedKey ? "重查汇率" : "查汇率";
  if ($("preview").textContent !== label) $("preview").textContent = label;
  $("save").disabled = working || recording || voiceStarting || rows.length === 0 ||
    (!guide.errors && !guide.reviews && foreign && quoteKey !== rateKey(rows));
  $("delete").disabled = working;
  window.CashbookQuick?.buttons(rows);
  $("record").disabled = working;
  $("chat-text").disabled = working || recording || voiceStarting;
  $("chat-form").querySelector("button").disabled = working || recording || voiceStarting;
}

function rateKey(rows) {
  return JSON.stringify(rows.map(({ node, draft }) => [
    Array.prototype.indexOf.call($("drafts").children, node), draft.currency, draft.day, draft.originalMoney, draft.manualRate
  ]));
}

function scheduleFx() {
  clearTimeout(fxTimer);
  const rows = selectedRows();
  const key = rateKey(rows);
  if (key !== quoteKey) for (const row of rows) row.node.querySelector(".quote").hidden = true;
  const available = rows.length <= 300 && rows.every(({ node, draft }) =>
    !node.querySelector('[data-state="missing"]:not([data-field="manualRate"])') &&
    draft.name && draft.flowType && /^\d{4}-\d{2}-\d{2}$/.test(draft.day) &&
    /^[A-Z]{3}$/.test(draft.currency) && /^\d+(\.\d+)?$/.test(draft.originalMoney));
  if ($("review-dialog").open && key !== quoteKey && key !== attemptedKey && !fxRequest && !working && !recording &&
      !voiceStarting && available && rows.some(({ draft }) => draft.currency !== "CNY")) {
    fxTimer = setTimeout(() => previewFx().catch(report), 500);
  }
  buttons();
}

function setWorking(value) {
  working = value;
  $("manual").disabled = value;
  $("voice").disabled = value;
  $("photos").disabled = value;
  $("settings").disabled = value;
  $("import-home").disabled = value;
  $("restore").disabled = value;
  $("export").disabled = value;
  for (const fieldset of $("drafts").querySelectorAll("fieldset")) fieldset.disabled = value;
  for (const btn of document.querySelectorAll("dialog button[data-close]")) btn.disabled = value || recording;
  updatePhotoControls();
  scheduleFx();
}

function setRecording(value) {
  recording = value;
  clearTimeout(timer);
  $("record").textContent = value ? "录音中" : "按住说话";
  $("record").setAttribute("aria-pressed", String(value));
  $("voice-meter").classList.toggle("listening", value);
  $("cancel-record").hidden = !value;
  if (!value) renderAudioLevel(0);
  for (const btn of $("review-dialog").querySelectorAll("button[data-close]")) {
    btn.disabled = value || working || voiceStarting;
  }
  scheduleFx();
  if (value) timer = setTimeout(() => stopVoice().catch(report), 60000);
}

function renderAudioLevel(level) {
  const shape = [0.36, 0.62, 0.85, 1, 0.73, 0.56, 0.30];
  $("voice-meter").querySelectorAll("i").forEach((bar, index) => {
    bar.style.height = (5 + Number(level) * 33 * shape[index]) + "px";
  });
}

async function startVoice(gesture) {
  if (working || voiceStarting || recording) return;
  voiceStarting = true;
  $("record").textContent = "打开麦克风…";
  $("review-dialog").querySelector("[data-close]").disabled = true;
  $("record-help").textContent = "松开发送。也可以轻点开始，再点一次发送。";
  buttons();
  try {
    const started = await request("record");
    if (!started) {
      setRecording(false);
      $("record-help").textContent = "麦克风权限已开启，请按住说话。";
      return;
    }
    setRecording(true);
    if (gesture?.cancelled) await cancelVoice();
    else if (gesture?.longRelease) await stopVoice();
  } finally {
    voiceStarting = false;
    if (!recording) $("record").textContent = "按住说话";
    $("review-dialog").querySelector("[data-close]").disabled = working || recording;
    scheduleFx();
  }
}

async function stopVoice() {
  if (!recording) return;
  voicePress = null;
  setRecording(false);
  await processTurn("stopRecord");
}

async function cancelVoice() {
  voicePress = null;
  await request("cancelRecord");
  setRecording(false);
}

const recordControl = $("record");
recordControl.addEventListener("pointerdown", event => {
  if (working || voiceStarting || !event.isPrimary || event.button !== 0) return;
  recordControl.setPointerCapture(event.pointerId);
  voicePress = { id: event.pointerId, time: performance.now(), finish: recording };
  if (!recording) startVoice(voicePress).catch(report);
});

for (const eventName of ["pointerup", "pointercancel", "lostpointercapture"]) {
  recordControl.addEventListener(eventName, event => {
    if (!voicePress || voicePress.id !== event.pointerId) return;
    const press = voicePress;
    voicePress = null;
    if (eventName !== "pointerup") {
      press.cancelled = true;
      if (recording) cancelVoice().catch(report);
      return;
    }
    press.longRelease = press.finish || performance.now() - press.time >= 320;
    if (press.longRelease && recording) stopVoice().catch(report);
    else if (!press.longRelease) $("record-help").textContent = "正在录音，再轻点一次发送。";
  });
}

bind("record", event => {
  if (event.detail) return;
  if (recording) return stopVoice();
  return startVoice();
});
bind("cancel-record", cancelVoice);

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
    drafts: selectedRows().map(DraftGuide.forConversation),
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

bind("storage", async () => {
  const result = await request("storage");
  if (result?.message) {
    $("storage-size").textContent = result.message;
    $("storage-dialog").showModal();
  }
});
bind("settings", () => openSettings());
bind("key-form", async () => {
  await request("saveKey", { value: $("key").value });
  $("key").value = "";
  await readSettings();
  if (settings.keyIssue || !settings.apiKey) return say(settings.keyIssue || "未能验证本机密钥，请重试。", true);
  say(settings.sessionKey ? "密钥仅在本次打开期间有效。" : "密钥已保存在本机。");
  await window.CashbookShortcut?.keySaved();
}, "submit");
bind("clear-key", async () => {
  await request("clearKey");
  await readSettings();
  say("已移除密钥。");
});
bind("export", async () => {
  const done = await request("export");
  if (done) say(typeof done === "string" ? done : "账本备份已保存。");
});
async function restoreBackup() {
  if (working) return;
  setWorking(true);
  try {
    const result = await request("restore");
    if (result === null) return;
    await readSettings();
    $("category-filter").value = "";
    if (result.latest) $("month").value = result.latest.slice(0, 7);
    await Daily.selectDay("");
    say(`新增 ${result.added} 笔，账本共 ${result.total} 笔。相同记录已跳过。`);
  } finally {
    setWorking(false);
  }
}
bind("restore", restoreBackup);
bind("import-home", restoreBackup);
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
    const balances = (result.balance_infos || []).map(item =>
      item.currency === "CNY" ? apiYuan(item.total_balance) : `${item.currency} ${item.total_balance}`);
    $("balance-result").textContent = balances.length ? "当前账户可用余额 " + balances.join(" · ") : "当前账户没有余额数据。";
    if (result.is_available === false) $("balance-result").textContent += " 当前余额不足以调用 API。";
  } catch (error) {
    $("balance-result").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
bind("category-filter", () => refreshLedger(), "change");
bind("more", () => refreshLedger(false));
bind("manual", () => openReview("manual", [{ day: Daily.day || localDate(), flowType: "支出", currency: "CNY",
  industryType: $("category-filter").value || "其他" }]));
bind("voice", () => {
  if (haveKey()) openReview("voice", []);
});
bind("chat-form", async () => {
  const message = $("chat-text").value.trim();
  if (message) await processTurn("chat", message);
}, "submit");
bind("photos", async () => {
  if (!haveKey()) return;
  renderPhotoQueue(await request("photoQueue"));
  $("photo-dialog").showModal();
  say();
});

function updatePhotoControls() {
  $("pick-gallery").disabled = working || photoItems.length >= 30;
  $("pick-files").disabled = working || photoItems.length >= 30;
  $("recognize-photos").disabled = working || !photoItems.length;
  $("recognize-photos").textContent = photoItems.length ? `识别 ${photoItems.length} 张` : "开始识别";
  for (const button of $("photo-items").querySelectorAll("button")) button.disabled = working;
}

function renderPhotoQueue(data) {
  photoItems = data.items;
  $("photo-count").textContent = `已选 ${photoItems.length} / 30 张，可分多次添加`;
  $("photo-items").replaceChildren();
  photoItems.forEach((name, index) => {
    const row = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = name;
    const remove = document.createElement("button");
    remove.className = "quiet";
    remove.textContent = "移除";
    remove.setAttribute("aria-label", "移除 " + name);
    remove.addEventListener("click", async () => {
      setWorking(true);
      try {
        renderPhotoQueue(await request("removePhoto", { index }));
      } catch (error) {
        report(error);
      } finally {
        setWorking(false);
      }
    });
    row.append(label, remove);
    $("photo-items").append(row);
  });
  updatePhotoControls();
}

async function pickPhotos(fromFiles) {
  setWorking(true);
  try {
    const selection = await request("pickPhotos", { fromFiles });
    if (!selection) return;
    renderPhotoQueue(selection);
    say(selection.full ? "已保留前 30 张图片。" : "");
  } finally {
    setWorking(false);
  }
}

bind("pick-gallery", () => pickPhotos(false));
bind("pick-files", () => pickPhotos(true));
bind("recognize-photos", async () => {
  setWorking(true);
  $("photo-progress").textContent = "准备识别…";
  $("photo-task").hidden = false;
  say();
  try {
    const answer = await request("recognizePhotos");
    renderPhotoQueue(answer.remaining);
    const failures = answer.stopped ? ["已停止后续识别。", ...answer.failures] : answer.failures;
    if (answer.rows.length > 0) {
      $("photo-dialog").close();
      openReview("photos", answer.rows, failures);
    } else {
      say(failures.join("\n") || "未识别到流水", true);
    }
  } finally {
    $("photo-task").hidden = true;
    setWorking(false);
  }
});
bind("stop-photos", async () => {
  await request("cancelPhotos");
  $("photo-progress").textContent = "等待当前图片返回，随后停止…";
});

async function previewFx() {
  const rows = selectedRows();
  if (fxRequest || !rows.some(({ draft }) => draft.currency && draft.currency !== "CNY")) return;
  const key = rateKey(rows);
  fxRequest = key;
  attemptedKey = key;
  buttons();
  try {
    const result = await request("preview", { rows: rows.map(({ draft }) => draft) });
    if (!$("review-dialog").open || rows[0]?.node.parentNode !== $("drafts") || rateKey(selectedRows()) !== key) return;
    quoteKey = result.some(item => item.error) ? "" : key;
    result.forEach((value, index) => {
      const quote = rows[index].node.querySelector(".quote");
      quote.hidden = false;
      quote.textContent = value.error ||
        (value.currency === "CNY" ? yuan(value.money) :
          `${yuan(value.money)} · ${value.fxDate} · 汇率 ${value.fxRate} · ${value.fxSource}`);
      quote.classList.toggle("error", Boolean(value.error));
      DraftGuide.quote(rows[index].node, value.error);
    });
  } finally {
    fxRequest = "";
    if (rateKey(selectedRows()) !== key || rows[0]?.node.parentNode !== $("drafts")) scheduleFx();
    else buttons();
  }
}
bind("preview", previewFx);
bind("field-summary", () => DraftGuide.jump(selectedRows()));
bind("save", async () => {
  if (working) return;
  const selected = selectedRows();
  const { errors, reviews } = DraftGuide.summary(selected);
  if (errors || (reviews && !window.CashbookJournal?.canApprove(selected))) {
    DraftGuide.jump(selected);
    say(errors ? "请先补全红色标出的信息。" : "请修改橙色标出的内容，或点「已核对」确认。", true);
    return;
  }
  const rows = selected.map(({ draft }) => draft);
  setWorking(true);
  try {
    const count = mode === "quick" ? await window.CashbookQuick.confirm(rows) : await request("save", { rows });
    if (count == null) return;
    $("review-dialog").close();
    clearAudio();
    $("month").value = rows[0].day.slice(0, 7);
    const category = $("category-filter").value;
    if (category && (rows[0].flowType !== "支出" || rows[0].industryType !== category)) $("category-filter").value = "";
    await readSettings();
    await Daily.selectDay(Daily.day ? rows[0].day : "");
    const skipped = rows.length - count;
    const rest = mode === "quick" ? draftData.length - rows.length : 0;
    say(rest ? `已保存 ${count} 笔，另有 ${rest} 笔留在待核对中。` :
      `已保存 ${count} 笔流水${skipped ? `，跳过 ${skipped} 笔重复记录` : ""}。`);
  } finally {
    setWorking(false);
  }
});
bind("delete", async () => {
  confirmDelete(draftData[0]);
});

function confirmDelete(entry) {
  if (working || !entry?.id) return;
  deleteEntry = entry;
  $("delete-text").textContent = `确认删除「${entry.name}」${yuan(entry.money)} 这笔流水？`;
  $("delete-dialog").showModal();
  say();
}

bind("confirm-delete", async () => {
  if (working || !deleteEntry) return;
  setWorking(true);
  try {
    await request("delete", { id: deleteEntry.id });
    $("delete-dialog").close();
    if ($("review-dialog").open) $("review-dialog").close();
    await readSettings();
    await refreshLedger();
    say("已删除这笔流水。");
  } finally {
    setWorking(false);
  }
});

for (const dialog of document.querySelectorAll("dialog")) {
  dialog.querySelector("[data-close]").addEventListener("click", () => {
    if (!working && !recording && !voiceStarting) dialog.close();
  });
  dialog.addEventListener("cancel", event => {
    if (working || recording || voiceStarting) event.preventDefault();
  });
}
$("review-dialog").addEventListener("close", () => {
  clearTimeout(fxTimer);
  clearAudio();
});
$("delete-dialog").addEventListener("close", () => { deleteEntry = null; });
window.cashbookBack = () => {
  const dialog = activeDialog();
  if (dialog) {
    if (!working && !recording && !voiceStarting) dialog.close();
    return true;
  }
  return false;
};


bind("stats", async () => {
  $("stats-month").value = $("month").value;
  $("stats-dialog").showModal();
  await refreshStatistics();
});
bind("stats-month", refreshStatistics, "change");
bind("line-chart", () => setChartMode("line"));
bind("bar-chart", () => setChartMode("bar"));
bind("category-form", async () => {
  const name = $("category-name").value.trim();
  settings.categories = await request("addCategory", { name });
  populateCategories();
  $("category-name").value = "";
  say("已添加「" + name + "」。");
}, "submit");
addEventListener("resize", () => {
  if ($("stats-dialog").open) drawTrend();
});

function setChartMode(next) {
  chartMode = next;
  $("line-chart").setAttribute("aria-pressed", String(next === "line"));
  $("bar-chart").setAttribute("aria-pressed", String(next === "bar"));
  $("trend-chart").setAttribute("aria-label", next === "line" ? "每日收支折线图" : "每日收支柱状图");
  drawTrend();
}

async function refreshStatistics() {
  const current = ++statsRequest;
  $("stats-month").value ||= localDate().slice(0, 7);
  const data = await request("statistics", { month: $("stats-month").value });
  if (current !== statsRequest) return;
  monthStats = data;
  drawTrend();
  const categories = $("category-chart");
  categories.replaceChildren();
  $("stats-empty").hidden = data.categories.length > 0;
  const max = Math.max(1, ...data.categories.map(row => row.cents));
  for (const row of data.categories) {
    const li = document.createElement("li");
    const button = document.createElement("button");
    const title = document.createElement("span");
    title.textContent = row.name + " · " + row.count + " 笔";
    const amount = document.createElement("strong");
    amount.textContent = yuan(row.cents / 100);
    title.append(amount);
    const bar = document.createElement("progress");
    bar.max = max;
    bar.value = row.cents;
    bar.setAttribute("aria-hidden", "true");
    button.append(title, bar);
    button.addEventListener("click", async () => {
      $("category-filter").value = row.name;
      $("month").value = $("stats-month").value;
      $("stats-dialog").close();
      try {
        await Daily.selectDay("");
      } catch (error) {
        report(error);
      }
    });
    li.append(button);
    categories.append(li);
  }
  $("daily-details").hidden = !data.daily.length;
  $("daily-rows").replaceChildren(...data.daily.map(row =>
    costItem(row.day, row.kind, yuan(row.cents / 100))));
  say();
}

function drawTrend() {
  if (!monthStats || !$("stats-dialog").open) return;
  const canvas = $("trend-chart");
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const pixelRatio = Math.min(3, devicePixelRatio || 1);
  canvas.width = Math.ceil(width * pixelRatio);
  canvas.height = Math.ceil(height * pixelRatio);
  const ctx = canvas.getContext("2d");
  ctx.scale(pixelRatio, pixelRatio);
  ctx.font = "11px system-ui";
  ctx.fillStyle = "#4f6e64";
  if (!monthStats.daily.length) {
    ctx.textAlign = "center";
    ctx.fillText("这个月暂无收支", width / 2, height / 2);
    return;
  }
  const days = monthStats.days;
  const cents = { 支出: Array(days).fill(0), 收入: Array(days).fill(0) };
  for (const row of monthStats.daily) cents[row.kind][Number(row.day.slice(-2)) - 1] = row.cents;
  const peak = Math.max(1, ...cents.支出, ...cents.收入);
  const labels = [...new Set([1, 8, 15, 22, days])];
  const axis = value => {
    const amount = value / 100;
    return "¥" + (amount >= 10000 ? (amount / 10000).toLocaleString("zh-CN", { maximumFractionDigits: 1 }) + "万" :
      amount.toLocaleString("zh-CN", { maximumFractionDigits: 2 }));
  };
  const top = 10;
  const bottom = height - 26;
  const left = Math.max(40, ctx.measureText(axis(peak)).width + 9);
  const plot = width - left - 10;
  const x = index => left + (index + 0.5) / days * plot;
  const y = value => bottom - value / peak * (bottom - top);
  for (let i = 0; i <= 4; i++) {
    const value = peak * i / 4;
    ctx.strokeStyle = "#d8e7df";
    ctx.beginPath();
    ctx.moveTo(left, y(value));
    ctx.lineTo(width - 8, y(value));
    ctx.stroke();
    ctx.textAlign = "right";
    ctx.fillText(axis(value), left - 5, y(value) + 4);
  }
  ctx.textAlign = "center";
  labels.forEach(day => ctx.fillText(day + "日", x(day - 1), height - 7));
  const step = plot / days;
  [["支出", "#b4533c"], ["收入", "#176247"]].forEach(([kind, color], series) => {
    ctx.strokeStyle = ctx.fillStyle = color;
    if (chartMode === "bar") {
      const size = Math.max(1, step * 0.35);
      cents[kind].forEach((value, index) => ctx.fillRect(x(index) + (series - 1) * size, y(value), size, bottom - y(value)));
    } else {
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      cents[kind].forEach((value, index) => {
        if (index) ctx.lineTo(x(index), y(value));
        else ctx.moveTo(x(index), y(value));
      });
      ctx.stroke();
    }
  });
}

function apiYuan(value) {
  return "¥" + Number(value).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 8 });
}

function estimate(low, high) {
  if (low === null) return "待确认";
  return apiYuan(low) === apiYuan(high) ? apiYuan(low) : apiYuan(low) + "–" + apiYuan(high);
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
  $("cost-total").textContent = data.count && data.count === data.unknown ? "待确认" : estimate(data.low, data.high);
  $("cost-empty").hidden = data.count > 0;
  $("cost-details").hidden = !data.rows.length;
  $("cost-groups").replaceChildren(...data.groups.map(row =>
    costItem(row.kind, row.count + " 次调用", row.count === row.unknown ? "待确认" : estimate(row.low, row.high))));
  $("cost-rows").replaceChildren(...data.rows.map(row =>
    costItem(row.kind, new Date(row.time).toLocaleString("zh-CN") + "\n" + row.usage, estimate(row.low, row.high))));
  $("cost-basis").textContent = "按 " + data.priceDate +
    " DeepSeek 官方人民币单价估算。可能的高峰时段和语音折扣以区间显示。实际扣费以 DeepSeek 账单为准。" +
    (data.unknown ? "\n" + data.unknown + " 条调用缺少用量，暂未计入合计。" : "");
}

Daily.install();
window.CashbookQuick?.install();
if (window.cashbookPlatform) initialize().catch(report);
