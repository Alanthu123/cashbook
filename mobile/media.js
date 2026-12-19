"use strict";

const CashbookMedia = (() => {
  function pickFiles(images, fromFiles) {
    return new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = images;
      input.accept = images ? (fromFiles ? ".jpeg,.jpg,.png,.webp,.gif,.heic,.heif" : "image/*") : ".json,application/json,text/plain";
      input.hidden = true;
      (document.querySelector("dialog[open]") || document.body).append(input);
      let timer, finished = false;
      function finish(error) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        window.removeEventListener("focus", onFocus);
        const files = Array.from(input.files || []);
        input.remove();
        if (error) reject(error);
        else resolve(files);
      }
      // Older WebKit does not emit 'cancel' when the picker is dismissed.
      const onFocus = () => { timer = setTimeout(() => finish(), 1500); };
      window.addEventListener("focus", onFocus, { once: true });
      input.onchange = input.oncancel = () => finish();
      try { input.click(); } catch { finish(new Error("无法打开文件选择器，请重试")); }
    });
  }

  function base64(bytes) {
    const chars = [];
    for (let i = 0; i < bytes.length; i += 16384) chars.push(String.fromCharCode(...bytes.subarray(i, i + 16384)));
    return btoa(chars.join(""));
  }

  async function digest(bytes, nativeCall) {
    if (!crypto.subtle && nativeCall) return nativeCall("digest", { value: base64(bytes) });
    const result = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(result), v => v.toString(16).padStart(2, "0")).join("");
  }

  async function image(file, nativeCall) {
    if (file.size > 10 * 1024 * 1024) throw new Error("图片超过 10 MB");
    let bytes = new Uint8Array(await file.arrayBuffer());
    const hash = await digest(bytes, nativeCall);
    const header = String.fromCharCode(...bytes.slice(0, 12));
    let mime = header.startsWith("\xff\xd8\xff") ? "image/jpeg" :
      header.startsWith("\x89PNG\r\n\x1a\n") ? "image/png" :
      /^GIF8[79]a/.test(header) ? "image/gif" :
      header.startsWith("RIFF") && header.endsWith("WEBP") ? "image/webp" : "";
    if (!mime && /heic|heif|heix|mif1/i.test(header)) {
      // Safari can decode iPhone HEIF photos even when the remote API cannot.
      const src = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = src;
        await img.decode();
        const scale = Math.min(1, 2560 / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        const jpeg = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.92));
        bytes = new Uint8Array(await jpeg.arrayBuffer());
        canvas.width = canvas.height = 0;
        mime = "image/jpeg";
      } catch { throw new Error("无法读取这张照片，请换用截图或 JPEG 图片"); }
      finally { URL.revokeObjectURL(src); }
    }
    if (!mime) throw new Error("请使用 JPEG、PNG、GIF 或 WebP 图片");
    return { hash, url: "data:" + mime + ";base64," + base64(bytes) };
  }

  function wav(samples) {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const data = new DataView(buffer);
    const tag = (i, str) => Array.from(str).forEach((c, n) => data.setUint8(i + n, c.charCodeAt(0)));
    tag(0, "RIFF");
    data.setUint32(4, buffer.byteLength - 8, true);
    tag(8, "WAVEfmt ");
    data.setUint32(16, 16, true);
    data.setUint16(20, 1, true);
    data.setUint16(22, 1, true);
    data.setUint32(24, 16000, true);
    data.setUint32(28, 32000, true);
    data.setUint16(32, 2, true);
    data.setUint16(34, 16, true);
    tag(36, "data");
    data.setUint32(40, buffer.byteLength - 44, true);
    for (let i = 0; i < samples.length; i++) {
      data.setInt16(44 + 2 * i, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
    }
    return new Blob([buffer], { type: "audio/wav" });
  }

  function browserRecorder(emit) {
    let session;
    function release(s) {
      cancelAnimationFrame(s.frame);
      s.stream?.getTracks().forEach(t => t.stop());
      s.context.close().catch(() => {});
      if (session === s) session = undefined;
    }
    function cancel() {
      const s = session;
      if (!s) return;
      if (s.recorder?.state === "recording") s.recorder.stop();
      release(s);
      emit("recordingStopped");
    }
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error("请在 Safari 中允许录音，或使用文字输入");
      if (session) cancel();
      const s = { context: new AudioContext(), parts: [] };
      session = s;
      try {
        s.context.resume().catch(() => {});
        s.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
        if (document.hidden || session !== s) throw new Error();
        const analyser = s.context.createAnalyser();
        s.context.createMediaStreamSource(s.stream).connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        const meter = () => {
          if (session !== s) return;
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (const sample of data) sum += (sample - 128) ** 2;
          emit("audioLevel", Math.min(1, Math.sqrt(sum / data.length) / 20));
          s.frame = requestAnimationFrame(meter);
        };
        s.recorder = new MediaRecorder(s.stream);
        s.recorder.ondataavailable = e => { if (e.data.size) s.parts.push(e.data); };
        s.recorder.onerror = () => { if (session === s) cancel(); };
        s.recorder.start();
        meter();
        return true;
      } catch {
        release(s);
        throw new Error("无法打开麦克风，请允许录音权限，或直接输入文字");
      }
    }

    async function stop() {
      const s = session;
      if (!s || s.recorder?.state !== "recording") throw new Error("请重新录音");
      try {
        await new Promise((resolve, reject) => {
          s.recorder.onstop = resolve;
          s.recorder.onerror = reject;
          s.recorder.stop();
        });
        s.stream.getTracks().forEach(t => t.stop());
        const audio = await s.context.decodeAudioData(await new Blob(s.parts).arrayBuffer());
        if (audio.duration < 0.2 || audio.duration > 65) throw new Error();
        const offline = new OfflineAudioContext(1, Math.ceil(audio.duration * 16000), 16000);
        const source = offline.createBufferSource();
        source.buffer = audio;
        source.connect(offline.destination);
        source.start();
        const result = await offline.startRendering();
        if (document.hidden || session !== s) throw new Error();
        return { file: wav(result.getChannelData(0)), duration: Math.ceil(result.duration * 1000) };
      } catch { throw new Error("未能读取有效录音，请重试或使用文字输入"); }
      finally { release(s); }
    }
    document.addEventListener("visibilitychange", () => { if (document.hidden) cancel(); });
    window.addEventListener("pagehide", cancel);
    return { start, stop, cancel };
  }

  return { pickFiles, digest, base64, image, browserRecorder };
})();
