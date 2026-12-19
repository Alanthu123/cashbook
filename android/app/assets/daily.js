"use strict";

// Shared by the Android WebView, iOS and the offline web app.
const Daily = (() => {
  const paths = {
    database: "M4 6a8 3 0 1 0 16 0a8 3 0 1 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0",
    settings: "M4 7h4m4 0h8M4 17h8m4 0h4M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M16 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
    add: "M12 5v14M5 12h14", close: "m6 6 12 12M18 6 6 18",
    prev: "m15 6-6 6 6 6", next: "m9 6 6 6-6 6", down: "m6 9 6 6 6-6",
    mic: "M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6",
    photo: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM3 17l5-5 4 4 4-5 5 5M11 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0",
    list: "M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1",
    calendar: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3 10h18M8 3v4m8-4v4M8 14h.1m4 0h.1m4 0h.1M8 17h.1m4 0h.1",
    chart: "M4 20v-7h3v7H4Zm6 0V4h3v16h-3Zm6 0V9h3v11h-3Z",
    import: "M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
    export: "M12 15V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
    餐饮: "M4 3v5a3 3 0 0 0 6 0V3M7 3v18M19 3c-4 1-5 6-5 11h5M19 3v18",
    购物: "M5 7h14l1 13H4L5 7Zm4 2V6a3 3 0 0 1 6 0v3",
    交通: "M4 10l2-5h12l2 5M3 12a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5H3ZM5 17v3m14-3v3M6 13.5h2m8 0h2",
    住房: "m3 11 9-8 9 8m-16-2v11h5v-6h4v6h5V9",
    生活缴费: "M14 2 5 14h6l-1 8 9-12h-6Z",
    医疗健康: "M9 4h6v5h5v6h-5v5H9v-5H4V9h5Z",
    教育: "m2 9 10-5 10 5-10 5L2 9ZM6 11v6q6 4 12 0v-6m4-2v7",
    娱乐: "M9 17V6l11-2v11M9 17a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0m11-2a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0",
    旅行: "m3 12 18-9-8 18-2-7-8-2Zm8 2L21 3",
    人情: "M3 8h18v4H3zM5 12v8h14v-8M12 8v12M12 8C5 8 4 3 8 3c2 0 4 3 4 5Zm0 0c7 0 8-5 4-5-2 0-4 3-4 5Z",
    收入: "M4 11v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M12 3v12m-5-5 5 5 5-5",
    不计收支: "M3 8h17l-4-4M21 16H4l4 4",
    其他: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM17 14v6m-3-3h6"
  };

  function icon(key) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", Object.hasOwn(paths, key) ? paths[key] : paths.其他);
    svg.append(path);
    return svg;
  }

  function node(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }

  function badge(entry) {
    const kind = entry.flowType === "支出" ? entry.industryType : entry.flowType;
    const badge = node("span", "category-icon");
    badge.dataset.kind = kind || "";
    badge.append(icon(kind));
    return badge;
  }

  let date = "";
  let summaries = [];
  let month = "";
  const pad = number => String(number).padStart(2, "0");
  const dateParts = iso => iso.split("-").map(Number);
  const asDate = iso => {
    const [y, m, d] = dateParts(iso);
    return new Date(y, m - 1, d, 12);
  };
  const dateTitle = iso => {
    const day = asDate(iso);
    return (day.getMonth() + 1) + "月" + day.getDate() + "日";
  };
  const currentMonth = () => $("month").value || localDate().slice(0, 7);
  function monthTitle(key) {
    const [y, m] = dateParts(key);
    return y + "年" + m + "月";
  }

  function setMonth(value) {
    const today = localDate();
    if (date) date = value === today.slice(0, 7) ? today : value + "-01";
    $("month").value = value;
    return refreshLedger();
  }

  function moveMonth(step) {
    const [y, m] = dateParts(currentMonth());
    const target = new Date(y, m - 1 + step, 1);
    const year = target.getFullYear();
    if (year >= 1900 && year <= 9999) return setMonth(year + "-" + pad(target.getMonth() + 1));
  }

  function selectDay(iso) {
    date = iso;
    if (date) $("month").value = date.slice(0, 7);
    return refreshLedger();
  }

  function install() {
    for (const el of document.querySelectorAll("[data-icon]")) el.prepend(icon(el.dataset.icon));
    bind("month", () => setMonth(currentMonth()), "change");
    bind("prev", () => moveMonth(-1));
    bind("next", () => moveMonth(1));
    bind("list-view", () => selectDay(""));
    bind("calendar-view", () => {
      const m = currentMonth();
      return selectDay(date || (m === localDate().slice(0, 7) ? localDate() :
        (month === m && summaries[0]?.day) || m + "-01"));
    });
    bind("today", () => selectDay(localDate()));
    bind("hide-install", () => { $("install-note").hidden = true; });
  }

  function compact(cents) {
    const n = cents / 100;
    if (n >= 1e8) return +(n / 1e8).toFixed(1) + "亿";
    if (n >= 1e4) return +(n / 1e4).toFixed(1) + "万";
    if (n >= 1000) return String(Math.floor(n));
    return String(+n.toFixed(2));
  }

  function renderCalendar(totals) {
    const [year, m] = dateParts(month);
    const days = new Date(year, m, 0).getDate();
    const offset = (new Date(year, m - 1, 1).getDay() + 6) % 7;
    const dates = $("dates");
    const focus = dates.contains(document.activeElement);
    const today = localDate();
    dates.replaceChildren();
    for (let n = 0; n < offset; n++) dates.append(node("span"));
    for (let d = 1; d <= days; d++) {
      const day = month + "-" + pad(d);
      const row = totals.get(day);
      const cell = node("button", "date-cell");
      const amount = row?.outCents ?? 0;
      cell.dataset.day = day;
      cell.setAttribute("aria-pressed", String(day === date));
      if (day === today) cell.setAttribute("aria-current", "date");
      cell.setAttribute("aria-label", dateTitle(day) + " 支出 " + yuan(amount / 100) +
        (row?.inCents ? " 收入 " + yuan(row.inCents / 100) : "") + " " + (row?.count || 0) + " 笔");
      cell.append(node("span", "", d), node("small", "", amount ? compact(amount) : row ? "0" : ""));
      cell.addEventListener("click", () => selectDay(day).catch(report));
      dates.append(cell);
      if (focus && day === date) cell.focus({ preventScroll: true });
    }
  }

  function group(info) {
    const { day, count, outCents, inCents } = info;
    const section = node("section", "day-group");
    section.dataset.day = day;
    const heading = node("h3");
    const button = node("button", "day-heading");
    const stamp = node("span", "day-stamp");
    const today = localDate();
    const yesterday = asDate(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const actual = asDate(day);
    const relative = day === today ? "今天" : actual.valueOf() === yesterday.valueOf() ? "昨天" : "";
    const label = node("time", "", dateTitle(day));
    label.dateTime = day;
    const detail = "周" + "日一二三四五六"[actual.getDay()] + " · " + count + " 笔";
    stamp.append(label);
    if (relative) stamp.append(node("span", "relative", relative));
    stamp.append(node("small", "", detail));
    const numbers = node("span", "day-numbers");
    const spent = node("span", "", "支出 ");
    spent.append(node("b", "", yuan(outCents / 100)));
    numbers.append(spent);
    if (inCents) numbers.append(node("small", "day-income", "收入 " + yuan(inCents / 100)));
    const list = node("ul", "day-list");
    list.id = "flows-" + day;
    button.setAttribute("aria-controls", list.id);
    button.setAttribute("aria-expanded", "true");
    button.append(stamp, numbers, icon("down"));
    button.addEventListener("click", () => {
      showEntryActions();
      list.hidden = !list.hidden;
      button.setAttribute("aria-expanded", String(!list.hidden));
    });
    heading.append(button);
    section.append(heading, list);
    $("entries").append(section);
    return list;
  }

  function render(data, reset, category) {
    month = currentMonth();
    summaries = data.days;
    const totals = new Map(summaries.map(row => [row.day, row]));
    $("month-text").textContent = monthTitle(month);
    $("prev").disabled = month === "1900-01";
    $("next").disabled = month === "9999-12";
    $("filter-text").textContent = category || "全部流水";
    $("summary-label").textContent = category ? category + "支出" : "月度支出";
    $("income-line").hidden = $("net-line").hidden = !!category;
    $("out").textContent = yuan(data.outCents / 100);
    $("out").classList.toggle("long", $("out").textContent.length > 12);
    $("in").textContent = yuan(data.inCents / 100);
    const diff = data.inCents - data.outCents;
    $("net").textContent = (diff < 0 ? "−" : "") + yuan(Math.abs(diff) / 100);
    $("count").textContent = data.count + " 笔";
    $("empty").hidden = date ? totals.has(date) : data.count > 0;
    $("empty").textContent = date ? dateTitle(date) + (category ? "没有该分类的支出。" : "没有流水，点「手动记账」补记。") :
      category ? "这个月暂无该分类的支出。" : "这个月还没有流水，点「手动记账」记一笔。";
    $("more").hidden = !data.more;
    $("list-view").setAttribute("aria-pressed", String(!date));
    $("calendar-view").setAttribute("aria-pressed", String(!!date));
    $("calendar").hidden = !date;
    if (reset) {
      showEntryActions();
      $("entries").replaceChildren();
      if (date) {
        $("calendar-heading").textContent = (category || "每日") + "支出（元）";
        renderCalendar(totals);
      }
    }
    for (const entry of data.rows) {
      const list = $("flows-" + entry.day) || group(totals.get(entry.day));
      list.append(entryItem(entry));
    }
  }
  return { install, render, badge, get day() { return date; }, selectDay };
})();
