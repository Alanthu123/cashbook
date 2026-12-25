"use strict";

// Art is derived from full-day figures. It never changes a stored entry or
// creates a zero-spend record for a date with no ledger activity.
window.CashbookJournal = (() => {
  const animals = [
    ["panda", "大熊猫", "餐饮", ["餐饮"]],
    ["bird", "白腹蓝鹟", "交通与旅行", ["交通", "旅行"]],
    ["rabbit", "雪兔", "购物与缴费", ["购物", "生活缴费"]],
    ["owl", "长耳鸮", "教育与健康", ["教育", "医疗健康"]],
    ["fox", "赤狐", "娱乐", ["娱乐"]],
    ["cat", "三花猫", "其他与自定义", []],
    ["koala", "树袋熊", "无支出", []]
  ];
  let past = new Map();
  const node = (tag, cls, title) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (title) el.textContent = title;
    return el;
  };
  const decorate = (animal, kind) => {
    const image = node("img", "animal " + kind);
    image.src = "art/" + animal[0] + "-" + kind + ".webp";
    image.alt = "";
    return image;
  };

  function render(data) {
    const byDay = new Map();
    for (const [day, category] of Object.entries(data.mainCategories)) {
      byDay.set(day, category ? animals.find(a => a[3].includes(category)) || animals[5] : animals[6]);
    }
    past = byDay;
    $("calendar-tools").hidden = !Daily.day;
    const footer = document.querySelector(".summary-footer");
    footer.classList.toggle("wide", Math.max($("in").textContent.length, $("net").textContent.length) > 10);
    $("out").classList.toggle("huge", $("out").textContent.length > 15);
    for (const group of document.querySelectorAll(".day-group")) {
      const animal = byDay.get(group.dataset.day);
      const heading = group.querySelector("h3");
      if (!animal || heading.querySelector(".day-art")) continue;
      const button = node("button", "day-art quiet");
      button.setAttribute("aria-label", animal[1] + " · " + animal[2] + "，查看本月动物图鉴");
      button.append(decorate(animal, "stamp"));
      button.addEventListener("click", () => collection(animal));
      heading.append(button);
    }
    if (Daily.day) for (const cell of document.querySelectorAll(".date-cell")) {
      const animal = byDay.get(cell.dataset.day);
      if (animal && !cell.querySelector("img")) cell.querySelector("span").after(decorate(animal, "sticker"));
    }
  }

  function collection(highlight) {
    const target = $("journal-cards");
    const days = [...past.keys()].sort().reverse();
    const count = new Set(past.values()).size;
    $("journal-summary").textContent = $("month-text").textContent + " · 已记 " + days.length + " 天 · " + count + " / 7 种";
    target.replaceChildren();
    for (const animal of animals) {
      const dates = days.filter(day => past.get(day) === animal);
      const card = node("button", "collectible");
      card.classList.toggle("chosen", animal === highlight);
      card.append(decorate(animal, "sticker"), node("b", "", animal[1]),
        node("small", "", animal[2]), node("span", "", dates.length ? dates.length + " 天" : "未点亮"));
      card.disabled = !dates.length;
      if (dates.length) {
        const day = dates[(dates.indexOf(Daily.day) + 1) % dates.length];
        card.setAttribute("aria-label", animal[1] + " · " + dates.length + " 天，查看 " + day + " 流水");
        card.addEventListener("click", () => {
          if (working) return;
          $("journal-dialog").close();
          $("category-filter").value = "";
          Daily.selectDay(day).then(() => $("calendar-tools").scrollIntoView({ block: "nearest" })).catch(report);
        });
      }
      target.append(card);
    }
    $("journal-dialog").showModal();
    $("journal-dialog").querySelector(".sheet-body").scrollTop = 0;
  }

  // Keep the actual fields, default suggestions and validator. Switching the
  // direction fires normal input events. The single save gesture confirms
  // visible CNY suggestions, never missing amounts, duplicates or FX quotes.
  function review(mode, rows, record) {
    const dialog = $("review-dialog");
    dialog.classList.remove("short-review");
    if (!["manual", "quick", "photos", "edit"].includes(mode) || rows.length !== 1) return;
    const row = rows[0];
    if (row.duplicateOf || record?.existing || /重复|同日同额/.test(record?.reason || "") ||
        row.currency && row.currency !== "CNY" || row.flowType === "不计收支" || row.day > localDate() ||
        row.reviewFields?.includes("currency")) return;
    const form = $("drafts").querySelector("fieldset");
    const field = name => form.querySelector('[data-field="' + name + '"]');
    const amount = field("originalMoney"), select = field("flowType"), currency = field("currency");
    const grid = form.querySelector(".grid");
    const extras = node("details", "short-more");
    const summary = node("summary");
    const line = node("span", "short-summary");
    summary.append(line, node("b", "", "更多信息"));
    const money = amount.closest("label");
    money.classList.add("short-money");
    money.firstChild.nodeValue = "金额（元）";
    const toggle = node("div", "direction");
    toggle.setAttribute("role", "group");
    toggle.setAttribute("aria-label", "收支方向");
    for (const type of ["支出", "收入"]) {
      const button = node("button", "", type);
      button.type = "button";
      button.addEventListener("click", () => {
        select.value = type;
        select.dispatchEvent(new Event("input", { bubbles: true }));
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      toggle.append(button);
    }
    const payment = form.querySelector("details");
    grid.before(toggle, money, extras);
    extras.append(summary, grid, payment);
    const sync = () => {
      const cny = currency.value.trim().toUpperCase() === "CNY";
      const short = cny && ["支出", "收入"].includes(select.value) && field("day").value <= localDate();
      dialog.classList.toggle("short-review", short);
      money.firstChild.nodeValue = cny ? "金额（元）" : "原金额";
      if (!short || grid.querySelector('[data-state="missing"]') || payment.open) extras.open = true;
      for (const button of toggle.children) button.setAttribute("aria-pressed", String(select.value === button.textContent));
      toggle.classList.toggle("suggested", select.dataset.state === "review");
      const day = field("day").value;
      const category = select.value === "支出" ? field("industryType").value : "";
      line.textContent = [field("name").value, day === localDate() ? "今天" : day, category].filter(Boolean).join(" · ");
      line.classList.toggle("suggested", !!grid.querySelector('[data-state="review"]:not([data-field=flowType])'));
      if (short && mode !== "manual" && mode !== "edit") {
        $("review-title").textContent = "确认这笔收支";
        if (mode === "quick") $("quick-existing").textContent = "请确认金额和收支，其他信息可展开修改。";
      }
    };
    form.addEventListener("input", sync);
    form.addEventListener("change", sync);
    sync();
  }

  function canApprove(rows) {
    if (rows.length !== 1 || !$("review-dialog").classList.contains("short-review")) return false;
    const { node, draft } = rows[0];
    return !draft.duplicateOf && node.querySelector(".direction") && draft.currency === "CNY" &&
      ["支出", "收入"].includes(draft.flowType) && draft.day <= localDate() && Number(draft.originalMoney) > 0;
  }

  document.addEventListener("DOMContentLoaded", () => {
    bind("calendar-collection", () => collection());
    bind("journal-book", () => { $("settings-dialog").close(); collection(); });
  });
  return { render, review, canApprove };
})();
