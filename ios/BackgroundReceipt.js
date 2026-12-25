"use strict";

// Executed in a fresh JavaScriptCore context with the exact receipt rules,
// prompts, accounting and ledger implementation shipped in the foreground.
// No browser bridge, web storage, untrusted program text or network access.
const BackgroundReceipt = (() => {
  const api = CashbookAPI, ledger = CashbookLedger, receipts = CashbookReceipts;
  function load(encoded) {
    const state = encoded === "" ? ledger.empty() : JSON.parse(encoded);
    if (state.version !== 1 || !Array.isArray(state.flows) || !Array.isArray(state.categories) ||
        !Array.isArray(state.usage) || !state.rates ||
        (state.quickReviews != null && !Array.isArray(state.quickReviews))) {
      throw new Error("账本无法读取");
    }
    return state;
  }
  function permitted(state, expected) {
    const options = state.shortcut || {};
    return options.enabled === true && options.background === true &&
      typeof options.activation === "string" && /^[0-9a-f]{32}$/.test(options.activation) &&
      (!expected || options.activation === expected);
  }
  function begin(encoded, hash, confirmedOnce = false) {
    const state = load(encoded);
    if (confirmedOnce !== true && !permitted(state)) return { disabled: true };
    const prior = receipts.queued(state, hash);
    const activation = confirmedOnce === true ? receipts.singleUse(state, hash) : state.shortcut.activation;
    return { prior, choices: ledger.categories(state), activation };
  }
  function body(choices) {
    // Swift inserts only the image field, after the permission check. Never
    // round-trip a multi-megabyte base64 payload through the JavaScript VM.
    return api.requestBody(choices, window.cashbookPrompts.image + receipts.instructions, api.imageMessage(""));
  }
  function decode(answer, choices, hash, today, time) {
    const usage = api.flash(time, "截图记账", answer?.usage);
    try {
      const result = api.parseAnswer(answer, choices, 30, (raw, rows) => receipts.extract(raw, rows, hash));
      return { usage, hash, result: receipts.prepare(result, today) };
    } catch { return { usage, hash, invalid: true }; }
  }
  function finish(encoded, activation, decoded) {
    const state = load(encoded);
    if (decoded.usage) state.usage.push(decoded.usage);
    let outcome;
    const once = typeof activation === "string" && activation.startsWith("once/");
    const allowed = once ? !!decoded.hash && activation === receipts.singleUse(state, decoded.hash) &&
      (decoded.invalid || decoded.hash === decoded.result?.source) : !!activation && permitted(state, activation);
    if (!allowed) outcome = { type: "disabled" };
    else if (decoded.invalid) outcome = { type: "invalid" };
    else {
      outcome = receipts.process(state, decoded.result, once ? activation : undefined);
      if (outcome.type === "edit") outcome.amount = Number(outcome.money).toFixed(2);
    }
    return { value: JSON.stringify(state), outcome };
  }
  return { begin, body, decode, finish };
})();
