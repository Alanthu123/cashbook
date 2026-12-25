"use strict";

window.cashbookPlatform = (() => {
  const native = window.webkit?.messageHandlers?.cashbook;
  const call = native ? async (action, args = {}) => {
    const result = await native.postMessage({ action, args });
    if (result.error) throw new Error(result.error);
    return result.value;
  } : null;
  const store = openCashbookStore(call);
  const ledger = CashbookLedger;
  const media = CashbookMedia;
  const receipts = CashbookReceipts;
  const el = id => document.getElementById(id);
  const today = () => {
    const now = new Date();
    return [now.getFullYear(), ...[now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, "0"))].join("-");
  };
  const vault = call ? null : openCashbookVault(() => window.CashbookShortcut?.refreshKey());
  let notify = () => {};
  const sendEvent = (event, detail) => notify(event, detail);
  const recorder = call ? null : media.browserRecorder(sendEvent);
  const files = [];
  let stopping = false;

  if (native) {
    window.cashbookEvent = sendEvent;
    el("storage-help").textContent = "本地账本保存在应用内。请在更换签名账号、清理或卸载前导出 JSON。";
  } else {
    const standalone = window.navigator.standalone || matchMedia("(display-mode: standalone)").matches;
    const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    el("install-note").hidden = !iOS || !!standalone;
    el("backup-help").textContent = "仅保存在此设备的当前应用内。请定期导出 JSON 到「文件」。清除网站数据或移除应用可能丢失账本，备份不含密钥。";
    el("key-choice").hidden = false;
    const status = el("offline-state");
    status.hidden = false;
    status.textContent = "正在准备离线记账…";
    const missing = () => { status.textContent = "离线资源尚未就绪，请联网后刷新页面。"; };
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js", { scope: "./", updateViaCache: "none" }).then(async () => {
        await navigator.serviceWorker.ready;
        status.textContent = "离线记账已就绪。识别、查汇率和查余额需要网络。";
      }).catch(missing);
    } else missing();
  }

  async function send(path, body, beforeSend) {
    if (call) return call("api", { path, body: body || null });
    const key = await vault.read();
    if (!key) throw new Error("请先在设置里填写 DeepSeek API 密钥");
    const headers = { Authorization: "Bearer " + key };
    let data;
    if (path === "/v1/tools/asr") {
      data = new FormData();
      data.append("file", body.file, "speech.wav");
    } else if (body) {
      data = JSON.stringify(body);
      headers["Content-Type"] = "application/json";
    }
    if (beforeSend) await beforeSend();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 65000);
    try {
      const response = await fetch("https://api.deepseek.com" + path, {
        method: data ? "POST" : "GET", headers, body: data, redirect: "error", referrerPolicy: "no-referrer",
        credentials: "omit", cache: "no-store", signal: controller.signal
      });
      if (!response.ok) {
        const messages = { 401: "密钥无效或已过期", 403: "当前密钥没有接口权限", 402: "账户余额不足", 429: "请求过于频繁，请稍后重试" };
        throw new Error("DeepSeek " + (messages[response.status] || "请求失败（" + response.status + "）"));
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length > 8 * 1024 * 1024) throw new Error("接口返回的数据过大");
      if (path === "/v1/tools/tts") return media.base64(bytes);
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (error) {
      if (error.name === "AbortError") throw new Error("DeepSeek 响应超时，请重试");
      if (error instanceof TypeError) throw new Error("无法连接 DeepSeek，请检查网络或浏览器访问限制");
      if (error instanceof SyntaxError) throw new Error("DeepSeek 没有返回有效的数据");
      throw error;
    } finally { clearTimeout(timeout); }
  }

  const api = CashbookAPI.create(send, event => store.write(s => { s.usage.push(event); })
    .catch(() => notify("usageIssue", "本次用量未能保存。")), () => store.read(ledger.categories), window.cashbookPrompts);

  async function lookup(currency, date) {
    const id = currency + ":" + date;
    const cached = await store.read(s => s.rates[id]);
    if (cached) return cached;
    const quote = await api.historicalRate(currency, date);
    await store.write(s => { s.rates[id] = quote; });
    return quote;
  }

  function queue(full) {
    return { items: files.map(f => f.name), full };
  }

  async function recognizePhotos() {
    const rows = [], failures = [];
    const batch = files.slice();
    stopping = false;
    for (const [index, file] of batch.entries()) {
      if (stopping) break;
      notify("photoProgress", (index + 1) + " / " + batch.length + " · " + file.name);
      try {
        const { hash, url } = await media.image(file, call);
        const result = await api.recognize(url, hash);
        if (!result.length) throw new Error("未识别到可入账流水");
        if (rows.length + result.length > 300) throw new Error("请先确认本批流水后再试");
        for (const row of result) rows.push({ ...row, imageName: file.name });
        files.splice(files.indexOf(file), 1);
      } catch (error) { failures.push(file.name + " · " + error.message); }
    }
    return { rows, failures, stopped: stopping, remaining: queue(false) };
  }

  async function hasKey() {
    return call ? call("hasKey") : !!(await vault.read());
  }

  async function credential() {
    try {
      return { apiKey: await hasKey(), sessionKey: !!vault?.session(), keyIssue: "" };
    } catch (error) {
      // A locked Keychain or unavailable web vault must never block manual use.
      return { apiKey: false, sessionKey: false, keyIssue: error.message };
    }
  }

  async function capture({ file, beforeSend, committing, confirmedOnce = false }) {
    const start = await store.read(s => ({ enabled: receipts.options(s).enabled, change: s.shortcut?.change }));
    if (!start.enabled && confirmedOnce !== true) throw new Error("请先确认本次截图");
    if (!(await hasKey())) throw new Error("请先在设置里填写 DeepSeek 密钥");
    beforeSend();
    const { hash, url } = await media.image(file, call);
    const check = s => {
      if (start.change !== s.shortcut?.change || start.enabled !== receipts.options(s).enabled) {
        throw new Error("截图记账设置已更改，请重新确认");
      }
      beforeSend();
    };
    const { prior, once } = await store.read(s => {
      check(s);
      return { prior: receipts.queued(s, hash), once: confirmedOnce === true ? receipts.singleUse(s, hash) : undefined };
    });
    if (prior) return prior;
    const result = await api.recognize(url, hash, { beforeSend: () => store.read(check) });
    beforeSend();
    const prepared = await receipts.prepare(result, today());
    persist();
    return store.write(state => {
      check(state);
      committing();
      return receipts.process(state, prepared, once);
    });
  }

  function persist() {
    if (!call && navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  }

  async function restore() {
    let text;
    if (call) {
      text = await call("import");
      if (text === null) return null;
    } else {
      const [file] = await media.pickFiles(false);
      if (!file) return null;
      if (file.size > 32 * 1024 * 1024) throw new Error("备份超过 32 MB，请分批导入");
      text = await file.text();
    }
    const ready = await ledger.parseBackup(text, input => media.digest(new TextEncoder().encode(input), call));
    persist();
    return store.write(state => {
      const added = ledger.merge(state, ready);
      return { added, ...ledger.overview(state) };
    });
  }

  async function exportFile() {
    const text = await store.read(ledger.backup);
    const name = "Cashbook-" + today() + ".json";
    if (call) return call("export", { value: text, name });
    const file = new File([text], name, { type: "application/json" });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return "已完成分享，请确认备份已存入「文件」。";
      } catch (error) {
        if (error.name === "AbortError") return false;
      }
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = name;
    (document.querySelector("dialog[open]") || document.body).append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    return "已请求下载。请在下载列表查看，或点「分享 → 存储到文件」。";
  }

  async function request(action, args, emit) {
    notify = emit;
    switch (action) {
      case "settings": {
        const keyState = await credential();
        return store.read(s => ({ ...keyState, legacy: false, version: call ? "1.4.0 · iOS" : "1.4.0 · 主屏幕版",
          quick: true, shortcut: receipts.options(s), pending: receipts.pending(s),
          categories: ledger.categories(s), ...ledger.overview(s) }));
      }
      case "credential": return credential();
      case "quickState": return store.read(receipts.options);
      case "quickConfigure":
        if (args.enable && !(await hasKey())) throw new Error("请先设置 DeepSeek 密钥");
        return store.write(s => (s.shortcut = { seconds: receipts.options(s).seconds, enabled: args.enable === true, change: ledger.id() }));
      case "quickBackground": {
        if (!call) throw new Error("后台记账需要 iOS 原生版");
        if (args.enable && !(await hasKey())) throw new Error("请先填写 DeepSeek 密钥");
        return store.write(s => {
          const { enabled, seconds } = receipts.options(s);
          if (!enabled && args.enable && args.both !== true) throw new Error("请先开启截图记账");
          const background = args.enable ? { background: true, activation: ledger.id() } : {};
          return (s.shortcut = { enabled: enabled || !!args.enable, seconds, ...background, change: ledger.id() });
        });
      }
      case "shortcutStatus":
      case "shortcutAlerts":
      case "shortcutTest":
      case "shortcutRoute":
      case "shortcutSettings":
        return call ? call(action, args) : null;
      case "quickDuration":
        return store.write(s => (s.shortcut = { ...receipts.options(s), change: s.shortcut?.change, seconds: args.seconds === 3 ? 3 : 5 }));
      case "quickReview": return store.read(s => receipts.review(s, args.id));
      case "quickDiscard": return store.write(s => receipts.discard(s, args.id));
      case "quickFind": return store.read(s => receipts.find(s, args.id));
      case "quickConfirm": {
        const prepared = await ledger.preview(args.rows, lookup);
        return store.write(s => receipts.confirm(s, args, prepared));
      }
      case "quickTake": return call ? call("takeScreenshot", { accept: args.accept }) : null;
      case "quickCapture": return capture(args);
      case "storage": return store.read(s => {
        const size = new Blob([JSON.stringify(s)]).size;
        return { message: "本机共 " + s.flows.length + " 笔流水，账本和用量数据约 " +
          (size > 1048576 ? (size / 1048576).toFixed(2) + " MB" : (size / 1024).toFixed(1) + " KB") + "。" };
      });
      case "saveKey": {
        const value = args.value.trim();
        if (!/^[!-~]{1,256}$/.test(value)) throw new Error("请输入有效的 DeepSeek API 密钥");
        if (call) return call("saveKey", { value });
        const remember = el("remember-key").checked;
        if (remember) persist();
        await vault.save(value, remember);
        return true;
      }
      case "clearKey":
        await store.write(s => { s.shortcut = { enabled: false, seconds: receipts.options(s).seconds, change: ledger.id() }; });
        if (call) return call("clearKey");
        await vault.clear();
        return true;
      case "pricing":
        if (call) return call("pricing");
        window.open("https://api-docs.deepseek.com/zh-cn/quick_start/pricing/", "_blank", "noopener,noreferrer");
        return true;
      case "list": return store.read(s => ledger.list(s, args));
      case "statistics": return store.read(s => ledger.statistics(s, args.month));
      case "addCategory": return store.write(s => ledger.addCategory(s, args.name));
      case "preview": return ledger.preview(args.rows, lookup);
      case "save": {
        const rows = await ledger.preview(args.rows, lookup);
        persist();
        return store.write(s => ledger.merge(s, rows, true));
      }
      case "delete": return store.write(s => { s.flows = s.flows.filter(flow => flow.id !== args.id); });
      case "restore": return restore();
      case "export": return exportFile();
      case "usage": return store.read(s => CashbookAPI.usage(s, args.month));
      case "balance": return api.balance();
      case "chat": return api.chat(args, today());
      case "speak": return api.speak(args.text);
      case "record": return call ? call("record") : recorder.start();
      case "cancelRecord": return call ? call("cancelRecord") : recorder.cancel();
      case "stopRecord": {
        const audio = call ? await call("stopRecord") : await recorder.stop();
        const message = await api.transcribe(audio);
        notify("transcript", message);
        return api.chat({ ...args, message }, today());
      }
      case "photoQueue": return queue(false);
      case "pickPhotos": {
        const selected = await media.pickFiles(true, args.fromFiles);
        const available = 30 - files.length;
        files.push(...selected.slice(0, available));
        return queue(selected.length > available);
      }
      case "removePhoto": files.splice(args.index, 1); return queue(false);
      case "recognizePhotos": return recognizePhotos();
      case "cancelPhotos": stopping = true; return true;
      default: throw new Error("暂不支持此操作");
    }
  }
  return { request, native: !!native };
})();
