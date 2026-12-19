"use strict";

window.CashbookQuick = (() => {
  let quick = {};
  let pending;
  let revision = 0;
  let deferred;
  let discardTimer;
  let retry = "";

  function show(state) {
    quick = state;
    if (window.CashbookShortcut) return window.CashbookShortcut.show(state);
    const enabled = state.enabled;
    $("quick-state").textContent = !settings.apiKey ? "请先填写 DeepSeek 密钥" :
      !enabled ? "尚未开启" : state.connected ? "已就绪 · 每次只截一张" : "已开启 · 等待系统授权";
    $("quick-enable").hidden = !enabled && !settings.apiKey;
    $("quick-enable").textContent = enabled ? "关闭截图记账" : "同意并开启";
    $("quick-enable").className = enabled ? "danger" : "primary";
    $("quick-key").hidden = !!settings.apiKey;
    $("quick-steps").hidden = !enabled;
    $("quick-tile").hidden = !state.canAddTile;
    $("quick-launcher").textContent = state.showKey ? "隐藏「截图记账」入口" : "显示「截图记账」入口";
    $("quick-short").setAttribute("aria-pressed", String(state.seconds === 3));
    $("quick-long").setAttribute("aria-pressed", String(state.seconds === 5));
  }

  async function setup() {
    if ($("settings-dialog").open) $("settings-dialog").close();
    if (!$("quick-dialog").open) $("quick-dialog").showModal();
    $("quick-dialog").querySelector(".sheet-body").scrollTop = 0;
    show(await request("quickState"));
    say();
  }

  function displayPending() {
    window.CashbookShortcut?.home();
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
    if ($("quick-dialog").open) show(await request("quickState"));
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
    bind("quick-enable", async () => {
      const button = $("quick-enable");
      button.disabled = true;
      try { show(await request("quickConfigure", { enable: !quick.enabled })); }
      finally { button.disabled = false; }
    });
    bind("quick-key", () => {
      $("quick-dialog").close();
      openSettings("保存密钥后再开启截图记账。");
      $("key").focus();
    });
    if (window.CashbookShortcut) window.CashbookShortcut.install(setup, openCandidate);
    else {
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
  return { buttons, displayPending, refresh, install, resetReview, confirm };
})();
