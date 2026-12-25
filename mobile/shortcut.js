"use strict";

window.CashbookShortcut = (() => {
  const native = window.cashbookPlatform.native;
  let setup, openCandidate, returnToGuide = false;
  let busy, noticeTimer, tap, waiting, initialized = false, taking = false, again = false;
  let preview, previewTimer;
  let permission = "", alertVersion = 0, destination, routing = false, refreshAgain = false;
  const main = document.querySelector("main");
  const message = "请长按操作按钮运行「随手记账」，或使用已绑定的轻点背面。";
  const one = "请只粘贴一张付款或收款截图。";

  let credentialRequest = 0;
  function keyDisplay() {
    const persistent = settings.apiKey && !settings.sessionKey;
    const choice = $("remember-key");
    if (persistent) choice.checked = true;
    choice.disabled = !!persistent;
    $("key-form").querySelector("[type=submit]").textContent = native || choice.checked ?
      (persistent ? "替换密钥" : "保存密钥") : "仅本次使用";
    $("key-state").textContent = settings.keyIssue || (persistent ?
      (native ? "已保存在此 iPhone 的钥匙串。续签请沿用原账号和应用标识。" :
        "已在当前入口加密保存。刷新后可继续使用。") : settings.sessionKey ?
        "本次已启用。关闭或刷新后需重新填写。" : "识别图片、语音或查询汇率时使用。备份不含密钥。");
    $("key-state").classList.toggle("error", !!settings.keyIssue);
    $("clear-key").hidden = !settings.apiKey && !settings.keyIssue;
  }

  async function refreshKey() {
    if (!initialized || document.hidden) return;
    const id = ++credentialRequest;
    const state = await request("credential");
    if (id !== credentialRequest) return;
    Object.assign(settings, state);
    if ($("quick-dialog").open) show(settings.shortcut);
    else home();
  }

  function home() {
    ++credentialRequest;
    keyDisplay();
    const enabled = settings.shortcut?.enabled;
    $("shot-home").hidden = false;
    $("shot-label").textContent = !enabled ? "快捷截图记账" : !settings.apiKey ? "启用识别密钥" :
      native ? (settings.shortcut?.background ? "后台记账已开启" : "截图记账已开启") : "粘贴截图记账";
    $("shot-how").textContent = native && settings.shortcut?.background && permission && permission !== "allowed" ?
      "检查结果横幅 ›" : enabled ? "配置说明 ›" : "配置操作按钮 ›";
  }

  function show(state) {
    settings.shortcut = state;
    if (native) {
      const on = state.enabled && !!settings.apiKey;
      $("background-enable").hidden = !on;
      $("background-hint").hidden = on;
      $("background-state").textContent = state.background ? "已开启" : "未开启";
      $("background-enable").textContent = state.background ? "关闭后台记账" : "同意并开启后台记账";
      $("background-enable").className = state.background ? "danger" : "primary";
      if ($("quick-dialog").open) updateAlerts().catch(backgroundError);
    }
    home();
    const { enabled, seconds } = state;
    $("quick-state").textContent = !settings.apiKey ? "请先填写 DeepSeek 密钥" :
      !enabled ? "开启截图记账" : "已开启 · 每次一张";
    $("quick-key").hidden = !!settings.apiKey;
    $("quick-enable").hidden = !enabled && !settings.apiKey;
    $("start-background").hidden = !native || enabled || !settings.apiKey;
    $("quick-enable").className = enabled ? "danger" : native ? "" : "primary";
    $("quick-enable").textContent = enabled ? "关闭截图记账" : native ? "仅开启前台记账" : "同意并开启";
    $("quick-short").setAttribute("aria-pressed", String(seconds === 3));
    $("quick-long").setAttribute("aria-pressed", String(seconds === 5));
  }

  function guide() {
    document.querySelector(".shot-edition").textContent = native ? "iOS 原生版" : "主屏幕版";
    $("shot-consent").textContent = (native ? "启用后，每次运行会将单张截图和分类发给 DeepSeek 识别并计费。未开启时，发送前单次询问。后台记账可留在付款页，并会申请通知权限。" :
      "开启后，主动粘贴或选择的截图和分类将发给 DeepSeek 识别并计费。不会自动读剪贴板。可在设置中选择加密保存密钥。");
    $("background-options").hidden = $("shot-alternative").hidden = !native;
    $("shot-next").textContent = native ? "用 Cashbook 后台记账" : "拷贝至剪贴板";
    $("shot-before").textContent = native ?
      "可在「截屏」之前增加「Cashbook 截屏前询问」。取消会停止本次指令。若只想在发送前确认，保持后台记账关闭即可。" :
      "可在「截屏」前加「显示提醒」，内容填「截取这一页记账吗？」并打开取消按钮。取消会停止指令。";
    $("shot-input").textContent = native ?
      "第二步搜索 Cashbook，选带「后台」的动作。把「截图」设为上一步的截屏结果。不要添加「打开 App」「拷贝至剪贴板」或「打开 URL」。" :
      "第二步搜索「剪贴板」，把上一步的截屏结果拷贝到剪贴板。展开选项，建议开启「仅本机」并设置较短的过期时间。";
    $("shot-question").textContent = native ? "没有找到记账操作？" : "为什么搜不到 Cashbook？";
    $("shot-answer").textContent = native ?
      "确认已安装并打开过 1.4.0 或更新的原生版。若只有旧动作，请更新后重新打开「快捷指令」搜索 Cashbook。" :
      "主屏幕版无法自动接收截图。若想长按后留在付款页并显示结果横幅，需要另行签名安装 iOS 原生版 1.4.0 或更新版本。更换前请先导出 JSON，两个版本的本机账本分开保存。";
    $("shot-use").textContent = native ?
      "启用后台记账和结果横幅后，解锁并长按操作按钮，首次按系统提示授权。点横幅可修改或核对，不点就留在当前页面。" :
      "解锁后长按操作按钮，回到主屏幕打开原来的 Cashbook，点「粘贴截图记账」，按提示允许粘贴。不要用「打开 URL」，Safari 可能是另一份账本。用完请清除或替换剪贴板内容。";
    $("shot-check-help").textContent = message + (native ? "前台和后台动作都可测试，横幅可在配置页单独预览。" : "然后点「粘贴截图」，按提示允许粘贴。");
    $("shot-web").hidden = native;
  }

  function backgroundError(error) {
    const box = $("background-message");
    box.classList.add("error");
    box.textContent = error.message || "请检查 Cashbook 通知设置";
  }

  async function updateAlerts(args) {
    const version = ++alertVersion;
    const button = $("background-alerts");
    const state = await request(args ? "shortcutAlerts" : "shortcutStatus", args || {});
    if (!state || version !== alertVersion) return;
    permission = state.permission;
    home();
    $("background-amount").checked = state.amount;
    $("background-sample").textContent = state.amount ? "已记支出 ¥18.50" : "已记一笔支出";
    button.textContent = permission === "allowed" ? "预览系统横幅 · 不记账" :
      permission === "undecided" ? "允许结果横幅" : "打开系统通知设置";
    const hint = $("background-permission");
    hint.classList.toggle("needs-attention", !!settings.shortcut?.background && permission !== "allowed");
    hint.textContent = ({
      allowed: args?.preview ? "已请求发送一条示例通知。" : "已允许横幅。点按可修改流水或核对草稿。",
      undecided: "尚未允许通知。请点上方按钮授权。",
      silent: "横幅已关闭。请在系统设置中勾选「横幅」，或为指令添加「显示结果」。",
      denied: "通知已关闭。请在系统设置中允许通知和横幅，或为指令添加「显示结果」。"
    })[permission];
  }

  function installBackground() {
    const action = (id, fn, event = "click") => {
      const control = $(id);
      control.addEventListener(event, async () => {
        control.disabled = true;
        $("background-message").textContent = "";
        try { await fn(); }
        catch (error) { backgroundError(error); }
        finally { control.disabled = false; }
      });
    };
    action("start-background", async () => {
      show(await request("quickBackground", { enable: true, both: true }));
      await updateAlerts({ request: true });
      if ($("quick-dialog").open) $("background-permission").scrollIntoView({ block: "nearest" });
    });
    action("background-enable", async () => {
      const enable = !settings.shortcut?.background;
      show(await request("quickBackground", { enable }));
      if (enable) {
        await updateAlerts({ request: true });
        if ($("quick-dialog").open) $("background-permission").scrollIntoView({ block: "nearest" });
      }
    });
    action("background-alerts", async () => {
      if (permission === "denied" || permission === "silent") {
        if (!await request("shortcutSettings")) throw new Error("请打开 iPhone 设置 → 通知 → Cashbook");
      } else await updateAlerts(permission === "allowed" ? { preview: true } : { request: true });
    });
    action("background-amount", () => updateAlerts({ amount: $("background-amount").checked }), "change");
    $("shot-dialog").addEventListener("close", () => request("shortcutTest", { active: false }).catch(report));
    for (const sheet of document.querySelectorAll("dialog")) {
      sheet.addEventListener("close", () => { if (destination) route().catch(report); });
    }
  }

  // Only a local notification tap may navigate. A silent ledger refresh never
  // steals focus or replaces a partially completed entry.
  async function route() {
    if (!native || !initialized || document.hidden) return;
    if (routing) { refreshAgain = true; return; }
    routing = true;
    try {
      const task = await request("shortcutRoute");
      if (task?.type && task.type !== "refresh") destination = task;
      if (task?.type || destination) {
        await readSettings();
        await refreshLedger();
      }
      if (!destination || document.hidden) return;
      if (working || recording || voiceStarting) {
        setTimeout(() => route().catch(report), 350);
        return;
      }
      const current = activeDialog();
      if (current && ["quick-dialog", "pending-dialog", "cost-dialog", "stats-dialog"].includes(current.id)) current.close();
      if (activeDialog()) {
        say("请先完成当前操作，关闭后将打开通知中的流水。");
        return;
      }
      const link = destination;
      destination = null;
      hide();
      if (link.type === "edit") editFlow(await request("quickFind", { id: link.id }));
      if (link.type === "review") await openCandidate(link.id);
      if (link.type === "manual") $("manual").click();
      if (link.type === "setup") await setup();
    } finally {
      routing = false;
      if (refreshAgain) { refreshAgain = false; route().catch(report); }
    }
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

  function forgetPreview() {
    clearTimeout(previewTimer);
    if (preview) URL.revokeObjectURL(preview.url);
    preview = undefined;
    $("once-preview").removeAttribute("src");
  }

  function askOnce(file) {
    if (working || busy || preview || activeDialog()) throw new Error("请先结束当前操作，再试一次");
    if (!file?.size || file.size > 10 * 1024 * 1024) throw new Error("请选择不超过 10 MB 的单张截图");
    if (!settings.apiKey) return openSettings("本次未发送。请先保存 DeepSeek 密钥。");
    const url = URL.createObjectURL(file);
    preview = { file, url, until: Date.now() + 60000 };
    $("once-preview").src = url;
    $("once-send").disabled = false;
    $("once-dialog").showModal();
    say();
    previewTimer = setTimeout(() => {
      if (!$("once-dialog").open) return;
      forgetPreview();
      $("once-dialog").close();
      say("预览已过期，截图未发送。");
    }, 60000);
  }

  async function capture(file, confirmedOnce = false) {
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
      outcome = await request("quickCapture", { file, beforeSend, committing, confirmedOnce });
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
        const hasKey = test || blocked ? false : (await request("credential")).apiKey;
        const item = await request("quickTake", { accept: !blocked && (test || hasKey) });
        if (!item) continue;
        if (blocked || source !== activeDialog() || test !== testing() || document.hidden) {
          say("请先完成当前操作，再重新截屏。本次截图已丢弃。", true);
          continue;
        }
        if (item.testOnly && !test) {
          say("测试已结束，本次截图没有发送。");
          continue;
        }
        if (!test && !hasKey) {
          await readSettings();
          await setup();
          say(settings.keyIssue || "本次截图未发送。请先保存密钥，然后重新截屏。");
          continue;
        }
        if (!item.image) throw new Error("截图未送达，请重新触发快捷指令");
        if (source?.id === "quick-dialog") source.close();
        const bytes = Uint8Array.from(atob(item.image), c => c.charCodeAt(0));
        const file = new Blob([bytes], { type: item.type });
        if (!test && !settings.shortcut.enabled) askOnce(file);
        else receive(file, test).catch(report);
      } while (again);
    } finally { taking = false; }
  }

  function ready() {
    initialized = true;
    if (native) {
      window.cashbookShortcutReady = () => {
        take().catch(report);
        route().catch(report);
        if ($("quick-dialog").open || settings.shortcut?.background) updateAlerts().catch(backgroundError);
      };
      window.cashbookShortcutReady();
    }
  }

  function install(open, review) {
    setup = open;
    openCandidate = review;
    guide();
    if (native) installBackground();
    $("remember-key").addEventListener("change", keyDisplay);
    window.addEventListener("pageshow", () => refreshKey().catch(report));
    bind("shot-how", setup);
    bind("shot-retry", () => {
      if (!settings.apiKey) return $("quick-key").click();
      $("once-file").click();
    });
    bind("once-file", event => {
      const file = event.target.files[0];
      event.target.value = "";
      if (!file || !$("quick-dialog").open) return;
      $("quick-dialog").close();
      askOnce(file);
    }, "change");
    $("once-dialog").addEventListener("close", forgetPreview);
    bind("once-send", () => {
      const item = preview;
      $("once-send").disabled = true;
      forgetPreview();
      $("once-dialog").close();
      if (!item || Date.now() >= item.until || document.hidden) return say("预览已过期，截图未发送。");
      return capture(item.file, true);
    });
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
    bind("shot-test", async () => {
      if (native) await request("shortcutTest", { active: true });
      dialog(true);
    });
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
      if (document.hidden) {
        if ($("once-dialog").open) { forgetPreview(); $("once-dialog").close(); }
        return;
      }
      refreshKey().catch(report);
      if (waiting) { result(waiting); waiting = null; }
      if (native) window.cashbookShortcutReady?.();
    });
  }

  return { home, show, install, ready, keySaved, refreshKey };
})();
