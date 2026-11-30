<template>
  <Teleport to="body">
    <dialog ref="dialog" aria-labelledby="smart-entry-title" @cancel.prevent="close"
      class="fixed inset-0 m-auto h-fit max-h-none w-[calc(100%-1rem)] max-w-2xl overflow-hidden rounded-2xl border border-frame bg-surface p-0 text-ink-primary shadow-2xl backdrop:bg-black/55 dark:border-frame-dark dark:bg-surface-dark dark:text-ink-onDark">
      <div class="flex max-h-[calc(100dvh-1rem)] flex-col sm:max-h-[88dvh]">
        <header class="flex items-center justify-between gap-3 border-b border-frame-light px-4 py-3 dark:border-frame-dark sm:px-5">
          <div class="min-w-0">
            <h2 id="smart-entry-title" class="text-lg font-semibold">智能记账</h2>
            <p class="truncate text-xs text-ink-muted dark:text-gray-300">{{ bookName || "当前账本" }}</p>
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <button type="button" class="secondary" :aria-expanded="showKey" :disabled="busy"
              aria-controls="smart-key-panel" @click="showKey = !showKey">
              {{ apiKey.trim() ? "DeepSeek 设置" : "设置密钥" }}
            </button>
            <button type="button" aria-label="关闭智能记账" class="secondary p-2" :disabled="busy" @click="close">
              <XMarkIcon class="size-5" />
            </button>
          </div>
        </header>

        <div class="space-y-4 overflow-y-auto p-4 sm:p-5">
          <div v-if="showKey" id="smart-key-panel" class="space-y-2 rounded-xl border border-frame p-3 dark:border-frame-dark">
            <label for="smart-api-key" class="block text-sm font-medium">DeepSeek API 密钥</label>
            <input id="smart-api-key" ref="keyInput" v-model="apiKey" type="password" class="field w-full" maxlength="256"
              autocomplete="off" spellcheck="false" placeholder="sk-…" :disabled="busy" />
            <p class="text-xs text-ink-muted dark:text-gray-300">密钥在本次打开的流水页面内有效。识别时，所选图片或语音会发给 DeepSeek。</p>
          </div>

          <div aria-label="记账方式" role="group" class="grid grid-cols-2 gap-1 rounded-xl bg-surface-soft p-1 dark:bg-surface-darkMuted">
            <button v-for="option in modes" :key="option.value" type="button" :disabled="busy || quotes !== null"
              :aria-pressed="mode === option.value" @click="switchMode(option.value)"
              class="flex min-h-10 items-center justify-center gap-2 rounded-lg text-sm font-medium disabled:opacity-60"
              :class="mode === option.value ? 'bg-surface text-brand-700 shadow-sm dark:bg-surface-dark dark:text-brand-300' : 'hover:bg-surface/70 dark:hover:bg-surface-dark/60'">
              <component :is="option.icon" class="size-4" />
              {{ option.label }}
            </button>
          </div>

          <FlowVoiceInput v-show="mode === 'voice' && !quotes" :book-id="bookId" :api-key="apiKey"
            :drafts="voiceRows.filter(row => row.selected).map(row => row.draft)" :disabled="!bookId || busyOther || !!quotes"
            @need-key="promptForKey" @drafts="replaceVoiceRows" @busy="voiceBusy = $event" />

          <section v-if="mode === 'image' && !quotes" aria-label="账单图片" class="space-y-3">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
              <label class="secondary cursor-pointer">
                <PhotoIcon class="size-4" />
                选择图片
                <input type="file" multiple :accept="IMAGE_TYPES.join(',')" class="sr-only"
                  aria-label="选择账单图片" :disabled="busy" @change="selectImages" />
              </label>
              <p class="text-xs text-ink-muted dark:text-gray-300">每批最多 {{ MAX_IMAGES }} 张，每张不超过 10 MB</p>
              <button v-if="pendingCount" type="button" class="primary sm:ml-auto" :disabled="busy" @click="recognizePending">
                识别 {{ pendingCount }} 张
              </button>
            </div>
            <ul v-if="images.length" class="divide-y divide-frame-light rounded-xl border border-frame px-3 dark:divide-frame-dark dark:border-frame-dark">
              <li v-for="image in images" :key="image.url" class="flex items-center gap-3 py-2">
                <a :href="image.url" target="_blank" rel="noopener" :aria-label="`查看原图 ${image.file.name}`"
                  class="block size-10 shrink-0 overflow-hidden rounded-md bg-surface-soft dark:bg-surface-darkMuted">
                  <img :src="image.url" alt="" class="size-full object-cover" />
                </a>
                <div class="min-w-0 flex-1">
                  <p class="truncate text-sm font-medium" :title="image.file.name">{{ image.file.name }}</p>
                  <p class="text-xs" :class="image.status === 'error' ? 'text-state-danger' : 'text-ink-muted dark:text-gray-300'">
                    {{ image.message }}
                  </p>
                </div>
                <button v-if="image.status === 'error'" type="button" class="secondary" :disabled="busy" @click="retryImage(image)">重试</button>
                <button type="button" class="secondary p-2" :disabled="busy" :aria-label="`移除 ${image.file.name}`"
                  @click="removeImage(image)">
                  <XMarkIcon class="size-4" />
                </button>
              </li>
            </ul>
          </section>

          <section v-if="activeRows.length" aria-labelledby="smart-review-title" class="space-y-2">
            <div class="flex items-baseline justify-between gap-2">
              <h3 id="smart-review-title" class="font-semibold">{{ quotes ? "入账预览" : "核对草稿" }}</h3>
              <span class="text-xs text-ink-muted dark:text-gray-300">已选 {{ selectedRows.length }} 笔</span>
            </div>

            <template v-if="!quotes">
              <fieldset v-for="(row, index) in activeRows" :key="row.draft.sourceKey + ':' + index"
                :disabled="busy" class="space-y-2 rounded-xl border border-frame p-3 dark:border-frame-dark">
                <legend class="sr-only">流水草稿 {{ index + 1 }}</legend>
                <div class="flex items-center gap-2">
                  <input v-model="row.selected" type="checkbox" :aria-label="`选择第 ${index + 1} 笔`" class="rounded text-brand-700" />
                  <input v-model.trim="row.draft.name" aria-label="名称" maxlength="100" placeholder="商户或交易名称" class="field min-w-0 flex-1 font-medium" />
                  <select v-model="row.draft.flowType" aria-label="收支" class="field">
                    <option value="">选收支</option>
                    <option v-for="type in SMART_FLOW_TYPES" :key="type" :value="type">{{ type }}</option>
                  </select>
                </div>
                <div class="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem]">
                  <label class="space-y-1 text-xs">
                    <span>交易日期</span>
                    <input v-model="row.draft.day" type="date" class="field w-full" />
                  </label>
                  <label class="space-y-1 text-xs">
                    <span>原金额</span>
                    <input v-model="row.draft.originalMoney" type="number" inputmode="decimal" min="0" step="any" class="field w-full" />
                  </label>
                  <label class="space-y-1 text-xs">
                    <span>币种</span>
                    <input v-model.trim="row.draft.currency" list="smart-currencies" maxlength="3" placeholder="CNY"
                      class="field w-full uppercase" />
                  </label>
                </div>
                <label class="block space-y-1 text-xs">
                  <span>备注</span>
                  <input v-model.trim="row.draft.description" maxlength="300" class="field w-full" />
                </label>
                <details class="text-xs">
                  <summary class="w-fit cursor-pointer text-ink-secondary dark:text-gray-300">
                    分类与支付方式<span v-if="row.draft.industryType"> · {{ row.draft.industryType }}</span>
                  </summary>
                  <div class="mt-2 grid grid-cols-2 gap-2">
                    <label class="space-y-1"><span>分类</span><input v-model.trim="row.draft.industryType" maxlength="60" class="field w-full" /></label>
                    <label class="space-y-1"><span>支付方式</span><input v-model.trim="row.draft.payType" maxlength="60" class="field w-full" /></label>
                  </div>
                </details>
                <p v-if="row.imageName" class="truncate text-xs text-ink-muted dark:text-gray-300">来源 · {{ row.imageName }}</p>
                <p v-if="row.selected && !draftIsReady(row.draft)" class="text-xs text-state-danger">请补全名称、日期、金额、币种和收支。</p>
              </fieldset>
            </template>

            <ul v-else class="divide-y divide-frame-light rounded-xl border border-frame px-3 dark:divide-frame-dark dark:border-frame-dark">
              <li v-for="({ draft, quote }, index) in quotedRows" :key="index" class="flex items-start justify-between gap-3 py-2">
                <div class="min-w-0">
                  <p class="break-words text-sm font-medium">{{ draft.name }}</p>
                  <p class="text-xs text-ink-muted dark:text-gray-300">{{ draft.day }} · {{ draft.flowType }}<span v-if="draft.description"> · {{ draft.description }}</span></p>
                </div>
                <div v-if="quote" class="shrink-0 text-right text-sm">
                  <span v-if="'duplicate' in quote">已入账，将跳过</span>
                  <span v-else-if="'error' in quote" class="block max-w-52 text-xs text-state-danger">{{ quote.error }}</span>
                  <template v-else>
                    <p class="font-semibold tabular-nums">¥{{ quote.money.toFixed(2) }}</p>
                    <p v-if="quote.currency !== 'CNY'" class="text-xs text-ink-muted dark:text-gray-300">
                      {{ quote.originalMoney }} {{ quote.currency }} × {{ quote.fxRate }} · {{ quote.fxDate }}
                    </p>
                  </template>
                </div>
              </li>
            </ul>
          </section>

          <datalist id="smart-currencies">
            <option v-for="code in ['CNY', 'USD', 'GBP', 'EUR', 'JPY', 'HKD', 'CAD', 'AUD', 'SGD', 'KRW', 'CHF']" :key="code" :value="code" />
          </datalist>
          <p v-if="issue" role="alert" class="text-sm text-state-danger">{{ issue }}</p>
          <p v-if="imagesBusy" role="status" class="text-sm text-ink-muted dark:text-gray-300">正在识别 {{ images.filter(image => image.status === "working").length }} 张图片…</p>
        </div>

        <footer v-if="activeRows.length" class="flex justify-end gap-2 border-t border-frame-light px-4 py-3 dark:border-frame-dark sm:px-5">
          <button v-if="quotes" type="button" class="secondary" :disabled="busy" @click="quotes = null; issue = ''">返回修改</button>
          <button v-if="quotes" type="button" class="primary" :disabled="busy || quotes.some(quote => 'error' in quote)" @click="save">
            {{ saving ? "正在入账…" : "确认入账" }}
          </button>
          <button v-else type="button" class="primary" :disabled="busy || !bookId || !canSubmit" @click="needsFx ? preview() : save()">
            {{ needsFx ? (saving ? "正在查询汇率…" : "预览汇率") : (saving ? "正在入账…" : "确认入账") }}
          </button>
        </footer>
      </div>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import { MicrophoneIcon, PhotoIcon, XMarkIcon } from "@heroicons/vue/24/outline";
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import FlowVoiceInput from "./FlowVoiceInput.vue";
import { doApi } from "~/utils/api";
import { draftIsReady, IMAGE_TYPES, MAX_DRAFTS, MAX_IMAGE_BYTES, SMART_FLOW_TYPES } from "~~/shared/utils/smart-entry";
import type { SmartDraft, SmartQuote } from "~~/shared/utils/smart-entry";

type Mode = "voice" | "image";
type ReviewRow = { draft: SmartDraft; selected: boolean; imageName?: string };
type QueuedImage = {
  file: File;
  url: string;
  status: "pending" | "working" | "done" | "error";
  message: string;
  rows: ReviewRow[];
};

const props = defineProps<{ bookId: string; bookName: string; initialMode: Mode }>();
const apiKey = defineModel<string>("apiKey", { required: true });
const emit = defineEmits<{ close: []; saved: [result: { count: number; skipped: number }] }>();
const modes = [
  { value: "voice" as const, icon: MicrophoneIcon, label: "语音记账" },
  { value: "image" as const, icon: PhotoIcon, label: "图片导入" },
];
const MAX_IMAGES = 30;
const dialog = ref<HTMLDialogElement>();
const keyInput = ref<HTMLInputElement>();
const showKey = ref(false);
const mode = ref<Mode>(props.initialMode);
const issue = ref(props.bookId ? "" : "请先选择账本");
const voiceBusy = ref(false);
const imagesBusy = ref(false);
const saving = ref(false);
const busyOther = computed(() => imagesBusy.value || saving.value);
const busy = computed(() => voiceBusy.value || busyOther.value);
const images = ref<QueuedImage[]>([]);
const voiceRows = ref<ReviewRow[]>([]);
const quotes = ref<SmartQuote[] | null>(null);
const pendingCount = computed(() => images.value.filter(image => image.status === "pending").length);
const activeRows = computed(() => mode.value === "voice" ? voiceRows.value : images.value.flatMap(image => image.rows));
const selectedRows = computed(() => activeRows.value.filter(row => row.selected));
const canSubmit = computed(() => selectedRows.value.length > 0 && selectedRows.value.every(row => draftIsReady(row.draft)));
const needsFx = computed(() => selectedRows.value.some(row => row.draft.currency.toUpperCase() !== "CNY"));
const quotedRows = computed(() => selectedRows.value.map((row, index) => ({ draft: row.draft, quote: quotes.value?.[index] })));

onMounted(() => dialog.value?.showModal());
onBeforeUnmount(() => images.value.forEach(image => URL.revokeObjectURL(image.url)));

function close() {
  if (busy.value) return;
  dialog.value?.close();
  emit("close");
}

function switchMode(next: Mode) {
  issue.value = "";
  mode.value = next;
}

async function promptForKey() {
  issue.value = "请先填写 DeepSeek API 密钥";
  showKey.value = true;
  await nextTick();
  keyInput.value?.focus();
}

function replaceVoiceRows(drafts: SmartDraft[]) {
  issue.value = "";
  showKey.value = false;
  voiceRows.value = drafts.map(draft => ({ draft, selected: true }));
}

function selectImages(event: Event) {
  const input = event.target as HTMLInputElement;
  const warnings = new Set<string>();
  for (const file of Array.from(input.files ?? [])) {
    if (images.value.length >= MAX_IMAGES) {
      warnings.add(`每批最多选择 ${MAX_IMAGES} 张图片`);
      break;
    }
    if ((!IMAGE_TYPES.includes(file.type) && !(file.type === "" && /\.(jpe?g|png|webp|gif)$/i.test(file.name))) ||
        !file.size || file.size > MAX_IMAGE_BYTES) {
      warnings.add("已跳过空文件、超过 10 MB 或格式不支持的图片");
      continue;
    }
    images.value.push({ file, url: URL.createObjectURL(file), status: "pending", message: "等待识别", rows: [] });
  }
  input.value = "";
  issue.value = [...warnings].join("。");
}

function removeImage(image: QueuedImage) {
  URL.revokeObjectURL(image.url);
  images.value = images.value.filter(item => item !== image);
}

async function analyze(image: QueuedImage) {
  image.status = "working";
  image.message = "正在识别…";
  try {
    const form = new FormData();
    form.append("bookId", props.bookId);
    form.append("key", apiKey.value.trim());
    form.append("image", image.file);
    const drafts = await doApi.postform<SmartDraft[]>("api/entry/smart/recognize", form, { quiet: true });
    image.rows = drafts.map(draft => ({ draft, selected: true, imageName: image.file.name }));
    image.status = "done";
    image.message = drafts.length ? `识别出 ${drafts.length} 笔` : "未识别到交易";
    if (drafts.length === 30) image.message += "，长图如有更多流水请拆分识别";
  } catch (err) {
    image.status = "error";
    image.message = errorText(err);
  }
}

async function runRecognition(queue: QueuedImage[]) {
  if (!props.bookId || busy.value || !queue.length) return;
  if (!apiKey.value.trim()) {
    await promptForKey();
    return;
  }
  issue.value = "";
  imagesBusy.value = true;
  let index = 0;
  const runNext = async () => {
    while (index < queue.length) await analyze(queue[index++]!);
  };
  try {
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, runNext));
    if (queue.some(image => image.status === "done")) showKey.value = false;
  } finally {
    imagesBusy.value = false;
  }
}

function recognizePending() {
  return runRecognition(images.value.filter(image => image.status === "pending"));
}

function retryImage(image: QueuedImage) {
  return runRecognition([image]);
}

function errorText(err: unknown) {
  return err instanceof Error ? err.message : "请求失败，请稍后重试";
}

async function preview() {
  if (selectedRows.value.length > MAX_DRAFTS) {
    issue.value = `每次最多入账 ${MAX_DRAFTS} 笔，请取消选择其余流水`;
    return;
  }
  issue.value = "";
  saving.value = true;
  try {
    const result = await doApi.post<{ quotes: SmartQuote[] }>("api/entry/smart/import", {
      bookId: props.bookId,
      preview: true,
      rows: selectedRows.value.map(row => row.draft),
    }, { quiet: true });
    quotes.value = result.quotes;
  } catch (err) {
    issue.value = errorText(err);
  } finally {
    saving.value = false;
  }
}

async function save() {
  if (selectedRows.value.length > MAX_DRAFTS) {
    issue.value = `每次最多入账 ${MAX_DRAFTS} 笔，请取消选择其余流水`;
    return;
  }
  issue.value = "";
  saving.value = true;
  try {
    const result = await doApi.post<{ count: number; skipped: number }>("api/entry/smart/import", {
      bookId: props.bookId,
      rows: selectedRows.value.map(row => row.draft),
    }, { quiet: true });
    dialog.value?.close();
    emit("saved", result);
  } catch (err) {
    issue.value = errorText(err);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.field {
  @apply min-h-9 min-w-0 rounded-lg border border-frame bg-surface px-2 py-1 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-frame-dark dark:bg-surface-dark;
}
.secondary {
  @apply inline-flex min-h-9 items-center gap-2 rounded-lg px-2.5 text-sm font-medium hover:bg-surface-soft focus-within:ring-2 focus-within:ring-brand-500 disabled:opacity-50 dark:hover:bg-surface-darkMuted;
}
.primary {
  @apply inline-flex min-h-10 items-center rounded-lg bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-50;
}
</style>
