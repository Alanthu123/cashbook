"use strict";

// Suggestions are local to this form. They never take part in automatic posting
// and unconfirmed suggestions are excluded from follow-up messages to the model.
const DraftGuide = (() => {
  const labels = {
    name: "交易名称", flowType: "收支", day: "日期", originalMoney: "金额",
    currency: "币种", industryType: "分类", manualRate: "汇率", payType: "支付方式", description: "备注"
  };
  const inputs = new WeakMap();
  const directions = ["支出", "收入", "不计收支"];
  const validCurrency = value => /^[A-Z]{3}$/.test(value) && value !== "XXX" && value !== "XTS";
  const validDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= "1900-01-01" &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  const field = (node, key) => node.querySelector('[data-field="' + key + '"]');
  function defaultName(type, category) {
    if (type === "收入") return "日常收入";
    if (type === "不计收支") return "账户转账";
    return (category && !["其他", "未分类"].includes(category) ? category : "日常") + "支出";
  }

  function problem(key, value, form) {
    if (key === "name" && !value) return "请填写交易名称";
    if (key === "flowType" && !directions.includes(value)) return "请选择收支";
    if (key === "day" && !validDay(value)) return "请填写有效日期";
    if (key === "originalMoney") {
      if (!value) return "请填写金额";
      if (!/^\d{1,12}(\.\d{1,6})?$/.test(value)) return "请填数字，最多 6 位小数";
      if (!Number(value) && !form.wasZero) return "金额需大于零";
      if (Number(value) > 1e9) return "金额不能超过 10 亿";
    }
    if (key === "currency" && !validCurrency(value.toUpperCase())) return "请填三位代码，如 CNY";
    if (key === "manualRate" && form.fields.currency.value.toUpperCase() !== "CNY" &&
        value && (!/^\d{1,12}(\.\d{1,12})?$/.test(value) || !(Number(value) > 0))) return "请填有效的正数汇率";
    return "";
  }

  function paint(node) {
    const form = inputs.get(node);
    const { fields, warnings, suggested, messages } = form;
    const checked = field(node, "selected").checked;
    let errors = 0, needsReview = 0;
    for (const [key, control] of Object.entries(fields)) {
      const value = control.value.trim();
      const error = problem(key, value, form) || (key === "manualRate" ? form.rateError : "");
      const warn = key === "day" && value > localDate() && !error && !form.confirmed ?
        "日期晚于今天，请核对" : warnings.get(key) || "";
      const hint = key === "name" && suggested.has(key) ? "按分类命名，可修改" : "";
      const state = error ? "missing" : warn ? "review" : "";
      if (error) errors++;
      else if (warn) needsReview++;
      const message = messages[key];
      const text = error || warn || hint;
      if (control.dataset.state !== state) control.dataset.state = state;
      if (error) control.setAttribute("aria-invalid", "true");
      else control.removeAttribute("aria-invalid");
      if (message.textContent !== text) message.textContent = text;
      message.hidden = !text;
      if (text) control.setAttribute("aria-describedby", message.id);
      else control.removeAttribute("aria-describedby");
    }
    form.errors = errors;
    form.needsReview = needsReview;
    form.confirm.hidden = !needsReview;
    // WebKit can drop the click if blur/change replaces the tapped text node.
    const caption = "已核对这 " + needsReview + " 项";
    if (form.confirm.textContent !== caption) form.confirm.textContent = caption;
    node.classList.toggle("not-selected", !checked);
  }

  function setup(node, row, index, kind, existing) {
    const smart = ["quick", "photos", "voice"].includes(kind);
    const fields = {}, messages = {}, warnings = new Map(), suggested = new Set();
    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.className = "verify-fields";
    const form = { fields, messages, warnings, suggested, confirm, confirmed: false,
      wasZero: kind === "edit" && Number(row.originalMoney) === 0 };
    inputs.set(node, form);
    for (const key of Object.keys(labels)) {
      const control = field(node, key);
      fields[key] = control;
      const tip = document.createElement("small");
      tip.id = "hint-" + index + "-" + key;
      tip.className = "field-tip";
      messages[key] = tip;
      control.after(tip);
      if (smart && row.reviewFields?.includes(key)) warnings.set(key, "识别存疑，请核对");
    }
    node.append(confirm);
    function suggest(key, value, reason) {
      fields[key].value = value;
      suggested.add(key);
      if (smart) warnings.set(key, reason);
    }
    const fallback = kind === "quick" ? localDate() : Daily.day || localDate();
    if (!fields.flowType.value) suggest("flowType", "支出", "默认支出，请核对");
    if (!fields.day.value) suggest("day", fallback, fallback !== localDate() ? "沿用所选日期" : "默认今天，请核对");
    if (!fields.currency.value) suggest("currency", "CNY", "默认人民币，请核对");
    if (fields.flowType.value === "支出" && !row.industryType && kind !== "edit") {
      suggest("industryType", "其他", "默认其他，可调整");
    }
    if (!fields.name.value.trim() && kind !== "edit") {
      suggest("name", defaultName(fields.flowType.value, fields.industryType.value), "按分类补全，请核对");
    }
    if (kind === "quick") {
      if (existing || row.duplicateOf) {
        warnings.set("originalMoney", "疑似重复，请对照原流水");
        warnings.set("day", "核对交易日期");
      } else if (fields.originalMoney.value && !warnings.has("originalMoney")) {
        warnings.set("originalMoney", "请核对实付或实收金额");
      }
      if (!warnings.has("flowType")) warnings.set("flowType", "请核对收支方向");
    }
    if (smart && fields.currency.value && fields.currency.value !== "CNY" && !warnings.has("currency")) {
      warnings.set("currency", "请核对外币及汇率");
    }
    fields.name.addEventListener("focus", () => {
      if (suggested.has("name")) fields.name.select();
    });
    const update = event => {
      const key = event.target.dataset.field;
      if (key && key !== "selected") {
        if (["day", "currency", "originalMoney", "manualRate"].includes(key)) form.rateError = "";
        warnings.delete(key);
        suggested.delete(key);
        if (key === "day") form.confirmed = false;
        if (key === "flowType" && suggested.has("industryType")) {
          fields.industryType.value = fields.flowType.value === "支出" ? "其他" : "";
          if (!fields.industryType.value) warnings.delete("industryType");
        }
        if ((key === "flowType" || key === "industryType") && suggested.has("name")) {
          fields.name.value = defaultName(fields.flowType.value, fields.industryType.value);
        }
      }
      paint(node);
      clearNotice();
    };
    node.addEventListener("input", update);
    node.addEventListener("change", event => { update(event); scheduleFx(); });
    confirm.addEventListener("click", () => {
      form.confirmed = true;
      warnings.clear();
      clearNotice();
      suggested.clear();
      paint(node);
      scheduleFx();
    });
    if (warnings.has("payType")) node.querySelector("details").open = true;
    if (kind === "manual" && row.industryType === "其他") suggested.add("industryType");
    paint(node);
  }

  function clearNotice() {
    const message = $("review-dialog").querySelector(".message");
    if (/^请先补全红色|^请修改橙色/.test(message.textContent)) message.textContent = "";
  }

  function quote(node, error) {
    const form = inputs.get(node);
    if (!form || form.fields.currency.value.toUpperCase() === "CNY") return;
    form.rateError = error && /汇率|报价|DeepSeek|网络|接口|密钥/.test(error) ?
      "请手填汇率，或重试查询" : "";
    if (form.rateError) node.querySelector("details").open = true;
    paint(node);
  }

  function summary(rows) {
    let errors = 0, reviews = 0;
    for (const { node } of rows) {
      const form = inputs.get(node);
      if (form) { errors += form.errors; reviews += form.needsReview; }
    }
    const button = $("field-summary");
    button.hidden = !errors && !reviews;
    button.classList.toggle("has-errors", !!errors);
    const parts = [];
    if (errors) parts.push(errors + " 项待填写或修正");
    if (reviews) parts.push(reviews + " 项待核对");
    const title = parts.join("  ·  ") + "　定位 ›";
    if (button.textContent !== title) button.textContent = title;
    return { errors, reviews };
  }

  function jump(rows) {
    for (const state of ["missing", "review"]) {
      for (const { node } of rows) {
        const control = node.querySelector('[data-state="' + state + '"]');
        if (!control) continue;
        const details = control.closest("details");
        if (details) details.open = true;
        control.scrollIntoView({ block: "center" });
        if (state === "missing") control.focus({ preventScroll: true });
        else {
          control.classList.remove("guide-focus");
          void control.offsetWidth;
          control.classList.add("guide-focus");
        }
        return true;
      }
    }
    return false;
  }

  function forConversation({ node, draft }) {
    const result = { ...draft };
    for (const key of inputs.get(node)?.suggested || []) delete result[key];
    return result;
  }
  return { setup, summary, jump, quote, forConversation, defaultName, validDay, validCurrency };
})();
