import prompts from "~~/shared/cashbook-prompts.json";
import type { ChatMessage, SmartDraft } from "~~/shared/utils/smart-entry";
import { SMART_FLOW_TYPES, isCalendarDate, isCurrencyCode, readOriginalMoney } from "~~/shared/utils/smart-entry";
import { SmartEntryError } from "./smart-entry-request";

const BASE_URL = "https://api.deepseek.com";
const MODEL = "deepseek-flash";

export function readDeepSeekKey(value: unknown) {
  if (typeof value !== "string" || !value.trim()) {
    throw new SmartEntryError("请填写 DeepSeek API 密钥");
  }
  const key = value.trim();
  if (!/^[!-~]{1,256}$/.test(key)) throw new SmartEntryError("DeepSeek API 密钥格式有误");
  return key;
}

async function callDeepSeek(path: string, key: string, body: FormData | object) {
  const multipart = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(BASE_URL + path, {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: `Bearer ${key}`,
        ...(!multipart && { "Content-Type": "application/json" }),
      },
      body: multipart ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    });
  } catch {
    throw new SmartEntryError("连接 DeepSeek 失败或超时，请稍后重试");
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    switch (response.status) {
      case 401: case 403: throw new SmartEntryError("DeepSeek 密钥无效或没有接口权限");
      case 402: throw new SmartEntryError("DeepSeek 账户余额不足");
      case 429: throw new SmartEntryError("DeepSeek 请求过于频繁，请稍后重试");
      default: throw new SmartEntryError(`DeepSeek 请求失败（${response.status}），请稍后重试`);
    }
  }
  return response;
}

function shortText(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().replaceAll("\u0000", "").slice(0, max) : "";
}

function recordFields(value: unknown): Omit<SmartDraft, "sourceKey"> {
  const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const day = shortText(record.day, 12);
  const currency = shortText(record.currency, 4).toUpperCase();
  const settled = readOriginalMoney(record.cnyPaidAmount);
  return {
    day: isCalendarDate(day) ? day : "",
    flowType: SMART_FLOW_TYPES.find(type => type === record.flowType) || "",
    name: shortText(record.name, 100),
    originalMoney: settled ?? readOriginalMoney(record.originalMoney) ?? "",
    currency: settled !== null ? "CNY" : isCurrencyCode(currency) ? currency : "",
    description: shortText(record.description, 300),
    industryType: shortText(record.industryType, 60),
    payType: shortText(record.payType, 60),
  };
}

async function structuredCompletion(
  key: string,
  messages: Array<{ role: string; content: unknown }>,
  maxRecords: number,
): Promise<{ reply: string; records: Array<Omit<SmartDraft, "sourceKey">> }> {
  const response = await callDeepSeek("/chat/completions", key, {
    model: MODEL,
    messages,
    thinking: { type: "disabled" },
    response_format: { type: "json_object" },
    max_tokens: 8192,
  });
  try {
    const result = await response.json();
    const choice = result.choices?.[0];
    if (choice?.finish_reason !== "stop") throw new Error();
    const parsed = JSON.parse(choice.message.content);
    if (!Array.isArray(parsed.records) || parsed.records.length > maxRecords) throw new Error();
    return {
      reply: shortText(parsed.reply, 350),
      records: parsed.records.filter((item: unknown) => item && typeof item === "object").map(recordFields),
    };
  } catch {
    throw new SmartEntryError("DeepSeek 未返回完整的账单数据，请重试");
  }
}

export async function recognizeReceipt(key: string, imageUrl: string) {
  const { records } = await structuredCompletion(key, [
    { role: "system", content: prompts.image },
    { role: "user", content: [
      { type: "text", text: "请提取图片中的流水并返回 JSON。" },
      { type: "image_url", image_url: { url: imageUrl, detail: "high" } },
    ] },
  ], 30);
  return records;
}

export async function chatAboutEntries(
  key: string, today: string, transcript: string, history: ChatMessage[], drafts: SmartDraft[],
) {
  const { reply, records } = await structuredCompletion(key, [
    { role: "system", content: `${prompts.chat}\n用户当地今天：${today}` },
    ...history,
    { role: "user", content: JSON.stringify({
      currentDrafts: drafts.map(recordFields),
      message: transcript,
    }) },
  ], 20);
  return { reply: reply || "请核对草稿。", records };
}

export async function transcribeSpeech(key: string, file: File) {
  const form = new FormData();
  form.append("file", file, "speech.wav");
  const response = await callDeepSeek("/v1/tools/asr", key, form);
  const data = await response.json();
  const transcript = shortText(data.text, 2000);
  if (!transcript) throw new SmartEntryError("没有听清内容，请重新录音或用文字输入");
  return transcript;
}

export async function synthesizeSpeech(key: string, text: string) {
  const response = await callDeepSeek("/v1/tools/tts", key, { text, format: "wav" });
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 44 || bytes.toString("ascii", 8, 12) !== "WAVE") {
    throw new SmartEntryError("DeepSeek 暂时无法生成语音");
  }
  return bytes.toString("base64");
}
