"use strict";

window.CashbookShortcut = (() => {
  const native = window.cashbookPlatform.native;
  let setup, openCandidate, returnToGuide = false;
  let busy, noticeTimer, tap, waiting, initialized = false, taking = false, again = false;
  const main = document.querySelector("main");
  const message = "请长按操作按钮运行「随手记账」，或使用已绑定的轻点背面。";
  const one = "请只粘贴一张付款或收款截图。";

  function home() {
    const enabled = settings.shortcut?.enabled;
    $("shot-home").hidden = false;
    $("shot-label").textContent = !enabled ? "快捷截图记账" : !settings.apiKey ? "启用识别密钥" :
      native ? "截图记账已开启" : "粘贴截图记账";
    $("shot-how").textContent = enabled ? "配置说明 ›" : "配置操作按钮 ›";
  }

  function show(state) {
    settings.shortcut = state;
    home();
    const { enabled, seconds } = state;
    $("quick-state").textContent = !settings.apiKey ? "请先填写 DeepSeek 密钥" :
      !enabled ? "开启截图记账" : "已开启 · 每次一张";
    $("quick-key").hidden = !!settings.apiKey;
    $("quick-enable").hidden = !enabled && !settings.apiKey;
    $("quick-enable").className = enabled ? "danger" : "primary";
    $("quick-enable").textContent = enabled ? "关闭截图记账" : "同意并开启";
    $("quick-short").setAttribute("aria-pressed", String(seconds === 3));
    $("quick-long").setAttribute("aria-pressed", String(seconds === 5));
  }

  function guide() {
    document.querySelector(".shot-edition").textContent = native ? "iOS 原生版" : "主屏幕版";
    $("shot-consent").textContent = (native ? "开启后，运行快捷指令会将传入的单张截图和分类发给 DeepSeek 识别并计费。" :
      "开启后，主动粘贴或选择的截图和分类将发给 DeepSeek 识别并计费。不会自动读剪贴板。密钥仅本次打开有效，请先填写再截屏。");
    $("shot-next").textContent = native ? "用 Cashbook 记账" : "拷贝至剪贴板";
    $("shot-input").textContent = native ?
      "第二步搜索 Cashbook，选「用 Cashbook 记账」。把「截图」设为上一步的截屏结果。不要先打开 Cashbook。" :
      "第二步搜索「剪贴板」，把上一步的截屏结果拷贝到剪贴板。展开选项，建议开启「仅本机」并设置较短的过期时间。";
    $("shot-question").textContent = native ? "没有找到记账操作？" : "为什么搜不到 Cashbook？";
    $("shot-answer").textContent = native ?
      "先安装并打开一次签名后的原生版，在 Cashbook 设置中确认版本至少为 1.3.1，再回到「快捷指令」搜索 Cashbook。" :
      "主屏幕版无法注册系统记账操作。请搜索系统自带的剪贴板操作，再到原来的桌面图标粘贴。若系统列出「打开 App → Cashbook」，请确认它打开的是同一份账本。";
    $("shot-use").textContent = native ?
      "解锁后长按操作按钮，首次按系统提示授权。iPhone 会先截屏，再打开 Cashbook 识别。无需粘贴。" :
      "解锁后长按操作按钮，回到主屏幕打开原来的 Cashbook，点「粘贴截图记账」，按提示允许粘贴。不要用「打开 URL」，Safari 可能是另一份账本。用完请清除或替换剪贴板内容。";
    $("shot-check-help").textContent = message + (native ? "" : "然后点「粘贴截图」，按提示允许粘贴。");
    $("shot-web").hidden = native;
  }

  async function keySaved() {
    if (!returnToGuide) return;
    returnToGuide = false;
    await setup();
  }

  function hide() {
    clearTimeout(noticeTimer);
    tap = null;
    $("shot-pill").hidden = true;
  }

  function pill(text, action, fn, temporary = false) {
    hide();
    $("shot-caption").textContent = text;
    $("shot-action").textContent = action;
    $("shot-pill").hidden = false;
    $("shot-pill").disabled = !fn;
    tap = fn;
    if (temporary) noticeTimer = setTimeout(hide, settings.shortcut.seconds * 1000);
  }

  function result(outcome) {
    if (document.hidden) { waiting = outcome; return; }
    if (outcome.type === "edit") {
      pill("已记" + outcome.flowType + " " + yuan(outcome.money), "点此修改",
        async () => editFlow(await request("quickFind", { id: outcome.id })), true);
    } else if (outcome.type === "review") {
      pill(outcome.caption, "去核对", () => openCandidate(outcome.id), true);
    } else {
      pill(outcome.caption, "手动记账", () => $("manual").click(), true);
    }
  }

  function finish(job) {
    if (busy !== job) return;
    busy = null;
    main.inert = false;
    setWorking(false);
    hide();
  }

  async function capture(file) {
    if (busy || working || activeDialog()) throw new Error("请先完成当前操作，再重新截屏");
    if (!file || !file.size || file.size > 10 * 1024 * 1024) throw new Error("请使用不超过 10 MB 的单张截图");
    const job = {};
    busy = job;
    say();
    main.inert = true;
    setWorking(true);
    const beforeSend = () => {
      if (busy !== job) throw new Error("本次入账已取消");
    };
    const committing = () => pill("正在更新账本…", "", null);
    pill("正在识别截图…", "取消入账", () => {
      finish(job);
      say("已取消，本次不会入账。已发出的请求仍可能计费。");
    });
    let outcome;
    try {
      outcome = await request("quickCapture", { file, beforeSend, committing });
      if (busy !== job) return;
      await readSettings();
      if (outcome.type === "edit") {
        $("category-filter").value = "";
        $("month").value = outcome.day.slice(0, 7);
        await Daily.selectDay(Daily.day ? outcome.day : "");
      }
    } catch (error) {
      if (busy === job) say(outcome ? "已处理截图，刷新失败，请重新打开账本核对。" : error.message, true);
    } finally {
      if (busy === job) {
        finish(job);
        if (outcome) result(outcome);
      }
    }
  }

  function dialog(test) {
    hide();
    if ($("quick-dialog").open) $("quick-dialog").close();
    $("shot-title").textContent = test ? "测试快捷指令" : "粘贴截图记账";
    $("shot-check").hidden = !test;
    $("shot-send-warning").hidden = test;
    $("shot-done").hidden = !test;
    $("shot-web").hidden = native;
    $("shot-choose").hidden = test;
    $("shot-paste").textContent = test ? "粘贴截图 · 仅测试" : "粘贴并发送给 DeepSeek";
    $("shot-dialog").showModal();
    say();
  }

  const testing = () => $("shot-dialog").open && !$("shot-check").hidden;
  async function receive(file, test) {
    if (!(file instanceof Blob) || !file.size || file.size > 10 * 1024 * 1024) throw new Error("请使用不超过 10 MB 的单张截图");
    if (test) {
      // This path intentionally has no API, key, ledger or storage dependency.
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        if (testing()) say("已收到一张截图（" + img.naturalWidth + " × " + img.naturalHeight + "）。没有上传或入账。");
      } catch { throw new Error("未收到可读取的图片，请检查「截屏」的输出。"); }
      finally { URL.revokeObjectURL(url); }
      return;
    }
    if ($("shot-dialog").open) $("shot-dialog").close();
    await capture(file);
  }

  // WebKit needs clipboard.read() inside this very gesture. Never inspect
  // the clipboard on startup, page visibility changes or a timer.
  async function paste() {
    if (working || busy) return;
    const test = testing();
    const source = activeDialog();
    let file;
    try {
      const items = await navigator.clipboard.read();
      if (items.length === 1) {
        const type = items[0].types.find(value => ["image/png", "image/jpeg", "image/webp"].includes(value));
        if (type) file = await items[0].getType(type);
      }
    } catch { /* WebKit denied automatic paste. Offer an explicit system paste target. */ }
    if (source !== activeDialog() || test !== testing() || working || busy) return;
    if (!file) {
      if (!source) dialog(false);
      say("没有读到一张可用截图。" + one, true);
      return;
    }
    await receive(file, test);
  }

  // The intent may arrive before the WebView, on resume, or while an edit
  // is open. Pull the single-use payload only from an initialized, visible app.
  async function take() {
    if (!native || !initialized || document.hidden) return;
    if (taking) { again = true; return; }
    taking = true;
    try {
      do {
        again = false;
        const test = testing();
        const source = activeDialog();
        const blocked = busy || working || recording || voiceStarting ||
          (source && source.id !== "quick-dialog" && !test);
        const ready = settings.shortcut.enabled && settings.apiKey;
        const item = await request("quickTake", { accept: !blocked && (test || ready) });
        if (!item) continue;
        if (blocked || source !== activeDialog() || test !== testing() || document.hidden) {
          say("请先完成当前操作，再重新截屏。本次截图已丢弃。", true);
          continue;
        }
        if (!test && !ready) {
          await setup();
          say("本次截图未发送。请先设置密钥并开启，再重新截屏。");
          continue;
        }
        if (!item.image) throw new Error("截图未送达，请重新触发快捷指令");
        if (source?.id === "quick-dialog") source.close();
        const bytes = Uint8Array.from(atob(item.image), c => c.charCodeAt(0));
        const file = new Blob([bytes], { type: item.type });
        receive(file, test).catch(report);
      } while (again);
    } finally { taking = false; }
  }

  function ready() {
    initialized = true;
    if (native) {
      window.cashbookShortcutReady = () => take().catch(report);
      window.cashbookShortcutReady();
    }
  }

  function install(open, review) {
    setup = open;
    openCandidate = review;
    guide();
    bind("shot-how", setup);
    bind("shot-start", () => {
      if (working) return;
      if (!settings.shortcut?.enabled || native) return setup();
      if (!settings.apiKey) return $("quick-key").click();
      return paste();
    });
    $("quick-key").addEventListener("click", () => {
      returnToGuide = true;
      $("key").scrollIntoView({ block: "center" });
    });
    $("settings-dialog").addEventListener("close", () => { returnToGuide = false; });
    bind("shot-pill", () => {
      const fn = tap;
      hide();
      return fn?.();
    });
    bind("shot-test", () => dialog(true));
    bind("shot-done", () => { $("shot-dialog").close(); return setup(); });
    bind("shot-paste", paste);
    bind("shot-target", event => {
      if (!$("shot-dialog").open || native) return;
      const data = event.clipboardData;
      const files = data?.files?.length ? Array.from(data.files) :
        Array.from(data?.items || []).filter(item => item.kind === "file").map(item => item.getAsFile()).filter(Boolean);
      if (files.length !== 1 || !files[0].type.startsWith("image/")) throw new Error(one);
      return receive(files[0], testing());
    }, "paste");
    for (const event of ["beforeinput", "drop"]) $("shot-target").addEventListener(event, e => e.preventDefault());
    $("shot-target").addEventListener("input", () => $("shot-target").replaceChildren());
    bind("shot-file", event => {
      const file = event.target.files[0];
      event.target.value = "";
      if (file) return receive(file, testing());
    }, "change");
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) return;
      if (waiting) { result(waiting); waiting = null; }
      if (native) take().catch(report);
    });
  }

  return { home, show, install, ready, keySaved };
})();
