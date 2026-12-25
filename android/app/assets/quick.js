"use strict";

window.CashbookQuick = (() => {
  let quick = {};
  let pending;
  let revision = 0;
  let deferred;
  let discardTimer;
  let retry = "";

  let statusRevision = 0;
  let statusTimer;
  let warning;

  function show(state) {
    quick = state;
    if (window.CashbookShortcut) return window.CashbookShortcut.show(state);
    ++statusRevision;
    clearTimeout(statusTimer);
    const enabled = state.enabled;
    const ready = enabled && state.connected && state.systemSwitch !== "off";
    $("quick-checked").hidden = true;
    const off = state.systemSwitch === "off";
    const connecting = state.systemSwitch === "on";
    $("quick-consent").hidden = !!enabled;
    $("quick-state").textContent = settings.apiKey ? "尚未开启" : "请先填写 DeepSeek 密钥";
    $("quick-enable").hidden = !settings.apiKey;
    $("quick-key").hidden = !!settings.apiKey;
    $("quick-steps").hidden = !enabled;
    warning.hidden = !enabled || ready || !settings.apiKey;
    if (!enabled) return;
    warning.firstElementChild.textContent = off ? "截图记账 · 无障碍开关已关闭" : "截图记账 · 服务未连接";
    $("quick-health").classList.toggle("needs-check", !ready);
    $("quick-summary").textContent = ready ? "已就绪 · 每次只截一张" : off ? "系统无障碍开关已关闭" :
      connecting ? "开关已开 · 等待服务连接" : "暂时无法确认无障碍状态";
    $("quick-hint").textContent = ready ? "请在付款或收款详情页按快捷键。检查状态不会截图。" :
      off && state.independent ? "请手动开启「Cashbook 截图记账（独立开关）」的服务主开关。无需勾选系统快捷方式。" :
      off ? "请在无障碍设置中手动开启「Cashbook 截图记账」。着急记账时也可以临时截一张。" :
      connecting ? "解锁后请稍等几秒。若仍未连接，请检查后台设置，或回到付款页临时截一张。" :
        "请到系统设置查看「Cashbook 截图记账」。也可以回到付款页临时截一张。";
    $("quick-access").className = ready ? "" : "primary";
    const changeable = off && !state.connected;
    $("quick-mode-name").textContent = state.independent ? "当前使用独立开关" :
      changeable ? "经常掉线？可改用独立开关" : "当前使用无障碍快捷按钮模式";
    $("quick-mode-detail").textContent = state.independent ?
      "请通过荣耀应用快捷方式或控制中心记账。系统的无障碍快捷按钮只会开关服务，请勿将它用作截图键。" :
      "使用荣耀实体键或控制中心时，可让截图服务独立于系统无障碍快捷按钮，避免移除按钮时连带停用服务。常用无障碍悬浮按钮记账的用户请保留原模式。";
    $("quick-mode-help").textContent = changeable ?
      "切换后请点上方「打开无障碍设置」手动授权。账本和应用快捷方式不变。" :
      "切换前请先在系统无障碍设置中手动关闭原服务。";
    $("quick-mode-change").hidden = !changeable;
    $("quick-mode-change").textContent = state.independent ? "改回无障碍快捷按钮模式" : "改用独立开关";
    function indicator(id, value, yes, no, warnWhen) {
      const node = $(id);
      node.textContent = typeof value === "boolean" ? (value ? yes : no) : "未知";
      node.classList.toggle("needs-check", value === warnWhen);
    }
    indicator("quick-switch", off ? false : connecting ? true : null, "已开", "已关", false);
    indicator("quick-service", ready, "已连接", "未连接", false);
    indicator("quick-background", state.restricted, "受限", "未受限", true);
    indicator("quick-optimized", state.exempt, "已豁免", "未豁免", false);
    const stamp = value => new Date(value).toLocaleString("zh-CN",
      { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
    const times = [state.lastConnected && "上次连接 " + stamp(state.lastConnected),
      state.lastDetached && "上次断开 " + stamp(state.lastDetached)].filter(Boolean);
    $("quick-times").hidden = !times.length;
    $("quick-times").textContent = times.join(" · ");
    $("quick-saving").hidden = !state.saving;
    $("quick-tile").hidden = !state.canAddTile;
    $("quick-launcher").textContent = state.showKey ? "隐藏「截图记账」入口" : "显示「截图记账」入口";
    $("quick-short").setAttribute("aria-pressed", String(state.seconds === 3));
    $("quick-long").setAttribute("aria-pressed", String(state.seconds === 5));
  }

  // Read-only, short-lived retries while the sheet is visible. Never reopen a draft or fire a shortcut.
  async function status(retries = 3) {
    if (window.CashbookShortcut || !settings.quick) return;
    const seq = ++statusRevision;
    clearTimeout(statusTimer);
    const state = await request("quickState");
    if (seq !== statusRevision) return;
    show(state);
    if (retries && state.enabled && !state.connected && state.systemSwitch === "on" && $("quick-dialog").open) {
      statusTimer = setTimeout(() => {
        if ($("quick-dialog").open && !document.hidden) status(retries - 1).catch(report);
      }, 900);
    }
  }

  function confirmOff(ask) {
    $("quick-off-confirm").hidden = !ask;
    $("quick-disable").hidden = ask;
    if (ask) {
      $("quick-off-confirm").scrollIntoView({ block: "nearest" });
      $("quick-keep").focus();
    }
  }

  async function configure(enable) {
    const button = $(!enable && !window.CashbookShortcut ? "quick-off" : "quick-enable");
    button.disabled = true;
    try {
      show(await request("quickConfigure", { enable }));
      if (!window.CashbookShortcut) {
        confirmOff(false);
        $("quick-checked").hidden = true;
        $("quick-dialog").querySelector(".sheet-body").scrollTop = 0;
      }
    } finally { button.disabled = false; }
  }

  async function setup() {
    if ($("settings-dialog").open) $("settings-dialog").close();
    if (!$("quick-dialog").open) $("quick-dialog").showModal();
    $("quick-dialog").querySelector(".sheet-body").scrollTop = 0;
    if (window.CashbookShortcut) show(await request("quickState"));
    else {
      confirmOff(false);
      $("quick-checked").hidden = true;
      await status();
      $("quick-mode").open = quick.systemSwitch === "off" && !quick.independent;
      $("quick-honor").open = !quick.connected || !!quick.restricted || !!quick.saving;
    }
    say();
  }

  function displayPending() {
    window.CashbookShortcut?.home();
    if (warning && !settings.apiKey) warning.hidden = true;
    $("quick-open").hidden = !settings.quick;
    const rows = settings.pending || [];
    $("quick-pending").hidden = !rows.length;
    $("quick-count").textContent = "截图记账 · " + rows.length + " 组待核对";
    const list = $("pending-items");
    list.replaceChildren();
    for (const record of rows) {
      const item = document.createElement("button");
      item.textContent = (record.name || "未命名流水") + (record.day ? " · " + record.day : "");
      const reason = document.createElement("span");
      reason.className = "caption";
      reason.textContent = record.reason;
      item.append(reason);
      item.addEventListener("click", () => openCandidate(record.id).catch(report));
      list.append(item);
    }
  }

  function resetReview(record) {
    pending = record;
    retry = "";
    clearTimeout(discardTimer);
    $("quick-warning").hidden = $("ignore-quick").hidden = !pending;
    $("ignore-quick").textContent = "忽略草稿";
    $("save").textContent = pending?.existing ? "仍要新增" : "确认入账";
    if (!pending) return;
    const old = pending.existing;
    $("quick-reason").textContent = pending.reason;
    $("edit-existing").hidden = !old;
    $("quick-existing").textContent = old ?
      "已有「" + old.name + "」" + old.day + " · " + old.flowType + " " + yuan(old.money) +
        "。同一笔请忽略草稿，确为另一笔才点「仍要新增」。" :
        pending.rows.length > 1 ? "逐笔勾选要保存的流水。未选的会留在待核对中。「忽略草稿」会移除整组。" :
          "核对金额、方向和日期后再入账。";
  }

  async function openCandidate(id) {
    const record = await request("quickReview", { id });
    if ($("pending-dialog").open) $("pending-dialog").close();
    openReview("quick", record.rows, [], record);
  }

  async function route() {
    if (!deferred || working || recording || voiceStarting) return;
    const active = activeDialog();
    if (active && ["quick-dialog", "pending-dialog", "cost-dialog", "stats-dialog"].includes(active.id)) active.close();
    if (activeDialog()) {
      say("请先完成当前操作。关闭后将打开截图记账结果。");
      return;
    }
    const task = deferred;
    deferred = null;
    if (task.type === "setup") await setup();
    if (task.type === "manual") $("manual").click();
    if (task.type === "edit") editFlow(await request("quickFind", { id: task.id }));
    if (task.type === "review") await openCandidate(task.id);
  }

  async function refresh(initial = false) {
    const seq = ++revision;
    if (!initial) await readSettings();
    if (!settings.quick || seq !== revision) return;
    if (!window.CashbookShortcut) await status();
    else if ($("quick-dialog").open) show(await request("quickState"));
    if (!initial && !$("review-dialog").open && !working) await refreshLedger();
    if (seq !== revision) return;
    if (window.CashbookShortcut) {
      if (initial) window.CashbookShortcut.ready();
      return;
    }
    const target = await request("quickRoute");
    if (target.type) deferred = target;
    await route();
  }

  function install() {
    bind("quick-open", setup);
    bind("quick-enable", () => configure(window.CashbookShortcut ? !settings.shortcut?.enabled : true));
    bind("quick-key", () => {
      $("quick-dialog").close();
      openSettings("保存密钥后再开启截图记账。");
      $("key").focus();
    });
    if (window.CashbookShortcut) window.CashbookShortcut.install(setup, openCandidate);
    else {
      warning = document.createElement("button");
      warning.className = "pending-strip quick-repair";
      warning.hidden = true;
      const action = document.createElement("span");
      action.textContent = "去检查 ›";
      warning.append(document.createElement("span"), action);
      warning.addEventListener("click", () => setup().catch(report));
      $("quick-pending").before(warning);
      $("quick-dialog").addEventListener("close", () => {
        clearTimeout(statusTimer);
        confirmOff(false);
      });
      bind("quick-check", async () => {
        await status();
        $("quick-checked").textContent = "已检查 · " + new Date().toLocaleTimeString("zh-CN", { hour12: false }) + " · 未截图";
        $("quick-checked").hidden = false;
      });
      bind("quick-app-info", () => request("quickAppInfo"));
      bind("quick-mode-change", async () => {
        const button = $("quick-mode-change");
        button.disabled = true;
        try {
          show(await request("quickMode", { independent: !quick.independent }));
          $("quick-checked").hidden = true;
          $("quick-dialog").querySelector(".sheet-body").scrollTop = 0;
          $("quick-access").focus();
        } finally { button.disabled = false; }
      });
      bind("quick-battery", () => request("quickBattery"));
      bind("quick-disable", () => confirmOff(true));
      bind("quick-keep", () => confirmOff(false));
      bind("quick-off", () => configure(false));
      bind("quick-launcher", async () => show(await request("quickLauncher", { show: !quick.showKey })));
      bind("quick-access", () => request("quickAccess"));
      bind("quick-tile", () => request("quickTile"));
    }
    bind("quick-short", async () => show(await request("quickDuration", { seconds: 3 })));
    bind("quick-long", async () => show(await request("quickDuration", { seconds: 5 })));
    bind("quick-pending", () => {
      if (settings.pending.length === 1) return openCandidate(settings.pending[0].id);
      $("pending-dialog").showModal();
    });
    bind("ignore-quick", async () => {
      if (!pending || working) return;
      if ($("ignore-quick").textContent !== "确认忽略") {
        $("ignore-quick").textContent = "确认忽略";
        discardTimer = setTimeout(() => { $("ignore-quick").textContent = "忽略草稿"; }, 4000);
        return;
      }
      await request("quickDiscard", { id: pending.id });
      $("review-dialog").close();
      await readSettings();
      say("已忽略草稿，原账本未改动。");
    });
    bind("edit-existing", () => {
      if (!pending?.existing || working) return;
      const old = pending.existing;
      $("review-dialog").close();
      editFlow(old);
      say("这是已有的流水。截图草稿仍保留在待核对中。");
    });
    for (const dialog of document.querySelectorAll("dialog")) {
      dialog.addEventListener("close", () => route().catch(report));
    }
  }

  function buttons(selected) {
    if (!pending || mode !== "quick") return;
    const current = JSON.stringify(selected.map(item => item.draft));
    if (current !== retry) retry = "";
    const duplicate = pending.existing || selected.some(item => item.draft.duplicateOf) || retry;
    const label = duplicate ? "仍要新增" : pending.rows.length > 1 ? "保存所选" : "确认入账";
    if ($("save").textContent !== label) $("save").textContent = label;
  }

  async function confirm(rows) {
    const current = JSON.stringify(rows);
    const known = !!pending.existing || rows.some(row => row.duplicateOf);
    try {
      const args = { rows, id: pending.id, another: known || retry === current };
      if (window.CashbookShortcut) {
        args.known = rows.map(row => ({ source: row.sourceImportKey, id: (pending.existing || row.duplicateOf)?.id }));
        args.rechecked = retry === current;
      }
      return await request("quickConfirm", args);
    } catch (error) {
      if (!error.message.includes("疑似重复")) throw error;
      retry = current;
      $("quick-reason").textContent = "已有同日同金额的流水";
      $("quick-existing").textContent = "请确认当前选择是另一笔收支。再次点击「仍要新增」会保留两笔。";
      $("quick-warning").scrollIntoView({ block: "start" });
      return null;
    }
  }
  return { buttons, displayPending, refresh, status, install, resetReview, confirm };
})();
