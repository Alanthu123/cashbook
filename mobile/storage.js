"use strict";

function openCashbookStore(nativeCall) {
  const { empty } = CashbookLedger;
  function validate(data) {
    if (!data || data.version !== 1 || !Array.isArray(data.flows) || !Array.isArray(data.categories) ||
        !data.rates || !Array.isArray(data.usage)) {
      throw new Error("账本数据无法读取。请先保留原数据，不要清除或卸载。");
    }
    return data;
  }

  if (nativeCall) {
    // An App Intent may update the file while a foreground page is suspended.
    // Re-read on revision changes. Retry only the pure synchronous mutation,
    // never the surrounding network, camera or keychain operation.
    let pending = Promise.resolve();
    let current, revision = "";
    const run = (write, fn) => {
      const task = pending.then(async () => {
        for (let attempt = 0; attempt < 4; attempt++) {
          const snapshot = await nativeCall("snapshot", { revision });
          if (snapshot.revision !== revision || !current) {
            current = snapshot.value === "" ? empty() : validate(JSON.parse(snapshot.value));
            revision = snapshot.revision;
          }
          const next = write ? JSON.parse(JSON.stringify(current)) : current;
          const result = fn(next);
          if (!write) return result;
          const saved = await nativeCall("commit", { revision, value: JSON.stringify(next) });
          if (!saved) continue;
          current = next;
          revision = saved;
          return result;
        }
        throw new Error("账本正在更新，请稍后再保存。");
      });
      pending = task.catch(() => {});
      return task;
    };
    return { read: fn => run(false, fn), write: fn => run(true, fn) };
  }

  let opening;
  const open = () => opening ||= new Promise((resolve, reject) => {
    const req = indexedDB.open("cashbook-mobile-v1", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("ledger");
    req.onblocked = () => reject(new Error("请关闭其他 Cashbook 页面后重试"));
    req.onerror = () => reject(new Error("无法打开本机存储，请确认 Safari 允许保存网站数据"));
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); opening = null; };
      db.onclose = () => { opening = null; };
      resolve(db);
    };
  });

  // Read and modify within a single IndexedDB transaction. This also
  // serializes writes from two open tabs. Never hold a transaction over I/O.
  async function run(write, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("ledger", write ? "readwrite" : "readonly");
      const store = tx.objectStore("ledger");
      let result, reason;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(reason || new Error(tx.error?.name === "QuotaExceededError" ?
        "本机存储空间不足，请先导出账本再释放空间。" : "未能完成账本读写，请重新打开后重试。"));
      const get = store.get("current");
      get.onsuccess = () => {
        try {
          const state = get.result === undefined ? empty() : validate(get.result);
          result = fn(state);
          if (write) store.put(state, "current");
        } catch (error) {
          reason = error;
          tx.abort();
        }
      };
    });
  }

  return { read: fn => run(false, fn), write: fn => run(true, fn) };
}
