"use strict";

// Keep the web credential separate from ledger snapshots, backups and Cache Storage.
// A non-extractable key protects against a plaintext dump, not malicious same-origin
// code. Only the native app can use the iOS Keychain. Never send an auth token over
// BroadcastChannel, even to another Cashbook tab.
function openCashbookVault(onChange) {
  const unavailable = "未能读取本机密钥。请重新打开原来的 Cashbook，或在设置中重新保存。";
  const failed = "未能验证本机保存。请检查网站存储权限和剩余空间，或选择仅本次使用。";
  const label = new TextEncoder().encode("Cashbook / DeepSeek / v1");
  let temporary = "";
  let channel;
  try {
    channel = new BroadcastChannel("cashbook-credential-v1");
    channel.onmessage = () => { temporary = ""; onChange(); };
  } catch { /* Re-read on pageshow, resume and before each request. */ }

  // Open a short-lived connection. iOS may discard an IDB connection on suspend.
  // Crypto promises run OUTSIDE the transaction, so WebKit cannot auto-commit
  // halfway through a replacement. Both halves are one structured-clone record.
  function access(mode, change) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("cashbook-credentials-v1", 1);
      let blocked = false;
      request.onupgradeneeded = () => request.result.createObjectStore("credentials");
      request.onerror = () => reject(request.error);
      request.onblocked = () => { blocked = true; reject(new Error(unavailable)); };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) { db.close(); return; }
        try {
          const tx = db.transaction("credentials", mode);
          tx.onabort = () => reject(tx.error);
          const operation = change(tx.objectStore("credentials"));
          tx.oncomplete = () => resolve(operation.result);
        } catch (error) { reject(error); }
        finally { db.close(); }
      };
    });
  }

  async function decrypt(entry) {
    if (entry.version !== 1 || entry.key?.extractable !== false) throw new Error(unavailable);
    const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: entry.iv, additionalData: label },
      entry.key, entry.cipher);
    const value = new TextDecoder().decode(bytes);
    if (!/^[!-~]{1,256}$/.test(value)) throw new Error(unavailable);
    return value;
  }

  async function read() {
    if (temporary) return temporary;
    try {
      const entry = await access("readonly", store => store.get("DeepSeek"));
      return entry === undefined ? "" : await decrypt(entry);
    } catch { throw new Error(unavailable); }
  }

  async function save(value, remember) {
    if (!remember) {
      // Never silently replace a durable credential with an in-memory one.
      if (await access("readonly", store => store.count("DeepSeek")).catch(() => 0)) {
        throw new Error("已有保存的密钥。只想临时使用时，请先移除原密钥。");
      }
      temporary = value;
      return;
    }
    try {
      const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: label }, key,
        new TextEncoder().encode(value));
      const entry = { version: 1, iv, key, cipher };
      // Test support before replacing a previously usable entry.
      if (await decrypt(structuredClone(entry)) !== value) throw new Error();
      await access("readwrite", store => store.put(entry, "DeepSeek"));
      temporary = "";
      channel?.postMessage("changed");
      if (await read() !== value) throw new Error();
    } catch { throw new Error(failed); }
  }

  async function clear() {
    if (temporary) { temporary = ""; return; }
    try {
      await access("readwrite", store => store.delete("DeepSeek"));
      channel?.postMessage("changed");
    } catch { throw new Error("本机密钥未能移除，请重新打开后再试。"); }
  }

  return { read, save, clear, session: () => !!temporary };
}
