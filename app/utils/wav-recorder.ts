function encodeWav(chunks: Float32Array[], sampleRate: number): Blob {
  const sampleCount = chunks.reduce((count, chunk) => count + chunk.length, 0);
  const bytes = new ArrayBuffer(44 + sampleCount * 2);
  const view = new DataView(bytes);
  const writeTag = (offset: number, tag: string) => {
    [...tag].forEach((letter, index) => view.setUint8(offset + index, letter.charCodeAt(0)));
  };
  writeTag(0, "RIFF");
  view.setUint32(4, bytes.byteLength - 8, true);
  writeTag(8, "WAVE");
  writeTag(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeTag(36, "data");
  view.setUint32(40, bytes.byteLength - 44, true);
  let offset = 44;
  for (const chunk of chunks) {
    for (const sample of chunk) {
      const clipped = Math.max(-1, Math.min(1, sample));
      view.setInt16(offset, Math.round(clipped * (clipped < 0 ? 32768 : 32767)), true);
      offset += 2;
    }
  }
  return new Blob([bytes], { type: "audio/wav" });
}

export async function startWavRecording(moduleUrl: string, signal: AbortSignal) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("录音需要 HTTPS 或 localhost，你也可以使用文字输入");
  }
  if (!window.AudioContext || !window.AudioWorkletNode) {
    throw new Error("此浏览器不支持录音，请使用文字输入");
  }
  const context = new AudioContext({ sampleRate: 16000 });
  const chunks: Float32Array[] = [];
  let stream: MediaStream | undefined;
  const stop = () => {
    stream?.getTracks().forEach(track => track.stop());
    if (context.state !== "closed") void context.close().catch(() => {});
    signal.removeEventListener("abort", stop);
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    // Resume on the original button gesture, before the permission dialog.
    const resumed = context.resume();
    // If microphone permission fails first, still handle a pending resume rejection.
    resumed.catch(() => {});
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    signal.throwIfAborted();
    await resumed;
    await context.audioWorklet.addModule(moduleUrl);
    signal.throwIfAborted();
    const input = context.createMediaStreamSource(stream);
    const capture = new AudioWorkletNode(context, "cashbook-wav-capture", { outputChannelCount: [1] });
    const mute = context.createGain();
    mute.gain.value = 0;
    capture.port.onmessage = (event: MessageEvent<Float32Array>) => chunks.push(event.data);
    input.connect(capture);
    capture.connect(mute).connect(context.destination);
    return {
      stop,
      finish() {
        stop();
        return encodeWav(chunks, context.sampleRate);
      },
    };
  } catch (err) {
    stop();
    if (err instanceof DOMException && err.name === "NotAllowedError") {
      throw new Error("麦克风权限未开启，你可以授权后重试或使用文字输入");
    }
    throw err;
  }
}
