<template>
  <div class="space-y-3">
    <div v-if="history.length" ref="transcriptLog" role="log" aria-label="记账对话"
      class="max-h-48 space-y-2 overflow-auto rounded-xl bg-surface-soft p-3 text-sm dark:bg-surface-darkMuted">
      <p v-for="(message, index) in history" :key="index"
        class="w-fit max-w-[90%] break-words rounded-xl px-3 py-2"
        :class="message.role === 'user' ? 'ml-auto bg-brand-700 text-white' : 'bg-surface text-ink-primary dark:bg-surface-dark dark:text-ink-onDark'">
        <span class="sr-only">{{ message.role === "user" ? "你：" : "助手：" }}</span>{{ message.content }}
      </p>
    </div>
    <p v-else class="text-sm text-ink-secondary dark:text-ink-onDark">
      试试说「今天中午在食堂花了十八元」。也可以接着说「改成二十元」。
    </p>

    <form class="flex flex-wrap items-center gap-2" @submit.prevent="sendText">
      <input v-model="typed" type="text" maxlength="2000" aria-label="文字记账"
        placeholder="也可以在这里输入" :disabled="disabled || recording || !!working"
        class="min-w-0 flex-1 rounded-lg border border-frame bg-surface px-3 py-2 text-sm dark:border-frame-dark dark:bg-surface-dark" />
      <button type="submit" class="voice-secondary" :disabled="!typed.trim() || disabled || recording || !!working">发送</button>
    </form>

    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <button type="button" class="inline-flex min-h-11 items-center gap-2 rounded-lg px-4 text-sm font-medium text-white disabled:opacity-50"
        :class="recording ? 'bg-state-danger' : 'bg-brand-700 hover:bg-brand-800'"
        :disabled="disabled || !!working" @click="recording ? finishRecording() : beginRecording()">
        <StopIcon v-if="recording" class="size-5" />
        <MicrophoneIcon v-else class="size-5" />
        {{ recording ? `停止并发送 · ${seconds} 秒` : "开始说话" }}
      </button>
      <button v-if="recording" type="button" class="voice-secondary" @click="cancelRecording">取消录音</button>
      <label class="flex items-center gap-2 text-sm">
        <input v-model="readAloud" type="checkbox" class="rounded text-brand-700" />
        朗读语音回复
      </label>
      <span v-if="working" role="status" class="text-sm text-ink-muted dark:text-ink-onDark">{{ working }}</span>
    </div>

    <audio v-if="speechUrl" ref="audioPlayer" :src="speechUrl" controls aria-label="助手语音回复" class="h-9 w-full max-w-sm" />
    <p v-if="messageError" role="alert" class="text-sm text-state-danger">{{ messageError }}</p>
  </div>
</template>

<script setup lang="ts">
import { MicrophoneIcon, StopIcon } from "@heroicons/vue/24/outline";
import { nextTick, onBeforeUnmount, ref, watchEffect } from "vue";
import { useRuntimeConfig } from "#imports";
import { doApi } from "~/utils/api";
import { startWavRecording } from "~/utils/wav-recorder";
import { localCalendarDate } from "~~/shared/utils/smart-entry";
import type { ChatMessage, SmartDraft } from "~~/shared/utils/smart-entry";

const props = defineProps<{ bookId: string; apiKey: string; drafts: SmartDraft[]; disabled: boolean }>();
const emit = defineEmits<{ drafts: [rows: SmartDraft[]]; busy: [active: boolean]; needKey: [] }>();
const history = ref<ChatMessage[]>([]);
const transcriptLog = ref<HTMLElement>();
const typed = ref("");
const working = ref("");
const recording = ref(false);
const seconds = ref(0);
const readAloud = ref(true);
const messageError = ref("");
const speechUrl = ref("");
const audioPlayer = ref<HTMLAudioElement>();
const baseUrl = useRuntimeConfig().app.baseURL;
const lifecycle = new AbortController();
let recorder: Awaited<ReturnType<typeof startWavRecording>> | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
let speechRequest = 0;

watchEffect(() => emit("busy", Boolean(working.value || recording.value)));
onBeforeUnmount(() => {
  clearInterval(timer);
  lifecycle.abort();
  if (speechUrl.value) URL.revokeObjectURL(speechUrl.value);
  emit("busy", false);
});

function keyOrPrompt() {
  if (props.apiKey.trim()) return props.apiKey.trim();
  emit("needKey");
  return "";
}

async function beginRecording() {
  if (!keyOrPrompt()) return;
  messageError.value = "";
  speechRequest++;
  audioPlayer.value?.pause();
  working.value = "正在打开麦克风…";
  try {
    recorder = await startWavRecording(`${baseUrl}wav-capture.js`, lifecycle.signal);
    recording.value = true;
    seconds.value = 0;
    timer = setInterval(() => {
      seconds.value++;
      if (seconds.value >= 60) void finishRecording();
    }, 1000);
  } catch (err) {
    messageError.value = err instanceof Error ? err.message : "无法启动录音，请使用文字输入";
  } finally {
    working.value = "";
  }
}

async function finishRecording() {
  if (!recorder) return;
  clearInterval(timer);
  const audio = recorder.finish();
  recorder = undefined;
  recording.value = false;
  if (audio.size < 44 + 8000) {
    messageError.value = "录音太短，请重新说一遍";
    return;
  }
  working.value = "正在转写…";
  let transcript = "";
  try {
    const form = new FormData();
    form.append("bookId", props.bookId);
    form.append("key", props.apiKey.trim());
    form.append("audio", audio, "speech.wav");
    transcript = await doApi.postform<string>("api/entry/smart/transcribe", form, { quiet: true });
    await sendMessage(transcript, true);
  } catch (err) {
    typed.value = transcript;
    reportError(err);
  } finally {
    working.value = "";
  }
}

function cancelRecording() {
  clearInterval(timer);
  recorder?.stop();
  recorder = undefined;
  recording.value = false;
}

async function sendText() {
  if (!typed.value.trim() || !keyOrPrompt()) return;
  try {
    await sendMessage(typed.value.trim(), false);
    typed.value = "";
  } catch (err) {
    reportError(err);
  } finally {
    working.value = "";
  }
}

function reportError(err: unknown) {
  messageError.value = err instanceof Error ? err.message : "请求失败，请重试";
}

async function sendMessage(content: string, spoken: boolean) {
  messageError.value = "";
  speechRequest++;
  working.value = "正在整理草稿…";
  audioPlayer.value?.pause();
  const reply = await doApi.post<{ reply: string; records: SmartDraft[] }>("api/entry/smart/chat", {
    bookId: props.bookId,
    key: props.apiKey.trim(),
    today: localCalendarDate(),
    history: history.value.slice(-12),
    message: content,
    drafts: props.drafts,
  }, { quiet: true });
  if (lifecycle.signal.aborted) return;
  const turn: ChatMessage[] = [{ role: "user", content }, { role: "assistant", content: reply.reply }];
  history.value = [...history.value, ...turn].slice(-30);
  emit("drafts", reply.records);
  await nextTick();
  if (transcriptLog.value) transcriptLog.value.scrollTop = transcriptLog.value.scrollHeight;
  if (spoken && readAloud.value) void speak(reply.reply);
}

async function speak(text: string) {
  const request = ++speechRequest;
  try {
    const source = await doApi.post<string>("api/entry/smart/speech", {
      bookId: props.bookId, key: props.apiKey.trim(), text,
    }, { quiet: true });
    if (lifecycle.signal.aborted || request !== speechRequest || recording.value || working.value) return;
    if (speechUrl.value) URL.revokeObjectURL(speechUrl.value);
    const bytes = Uint8Array.from(atob(source), character => character.charCodeAt(0));
    speechUrl.value = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
    await nextTick();
    await audioPlayer.value?.play().catch(() => {});
  } catch {
    if (!lifecycle.signal.aborted && request === speechRequest) {
      messageError.value = "语音朗读暂不可用，文字回复仍可查看";
    }
  }
}
</script>

<style scoped>
.voice-secondary {
  @apply rounded-lg border border-frame px-3 py-2 text-sm font-medium hover:bg-surface-soft disabled:opacity-50 dark:border-frame-dark dark:hover:bg-surface-darkMuted;
}
</style>
