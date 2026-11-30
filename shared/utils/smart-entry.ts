export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
export const MAX_DRAFTS = 300;
export const SMART_FLOW_TYPES = ["支出", "收入", "不计收支"] as const;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const IMAGE_ORIGIN = "DeepSeek 图片识别";
export const VOICE_ORIGIN = "DeepSeek 对话记账";

export interface SmartDraft {
  sourceKey: string;
  day: string;
  flowType: string;
  name: string;
  originalMoney: number | string;
  currency: string;
  description: string;
  industryType: string;
  payType: string;
}

export interface FxSnapshot {
  originalMoney: number;
  currency: string;
  fxRate: number;
  fxDate: string;
  money: number;
}

export type SmartQuote = FxSnapshot | { error: string } | { duplicate: true };
export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "1900-01-01") return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value);
}

export function readOriginalMoney(value: unknown): number | null {
  if (typeof value === "string" && !/^\d+(?:\.\d+)?$/.test(value.trim())) return null;
  if (typeof value !== "number" && typeof value !== "string") return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 && amount <= 1_000_000_000 ? amount : null;
}

export function isCurrencyCode(value: string): boolean {
  return /^[A-Z]{3}$/.test(value) && value !== "XXX" && value !== "XTS";
}

export function draftIsReady(draft: SmartDraft): boolean {
  return !!draft.name.trim() && isCalendarDate(draft.day) &&
    SMART_FLOW_TYPES.some(type => draft.flowType === type) &&
    isCurrencyCode(draft.currency.trim().toUpperCase()) &&
    readOriginalMoney(draft.originalMoney) !== null;
}

export function localCalendarDate(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}
