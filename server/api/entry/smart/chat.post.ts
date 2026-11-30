import { randomUUID } from "node:crypto";
import { isCalendarDate } from "~~/shared/utils/smart-entry";
import type { ChatMessage } from "~~/shared/utils/smart-entry";
import { chatAboutEntries, readDeepSeekKey } from "~~/server/utils/deepseek";
import {
  readSmartJson, requireSmartBook, SmartEntryError, smartEntryErrorMessage,
} from "~~/server/utils/smart-entry-request";

export default defineEventHandler(async (event) => {
  try {
    const body = await readSmartJson(event);
    await requireSmartBook(event, body.bookId);
    const key = readDeepSeekKey(body.key);
    if (typeof body.today !== "string" || !isCalendarDate(body.today) ||
        typeof body.message !== "string" || !body.message.trim() || body.message.length > 2000) {
      throw new SmartEntryError("请填写有效的对话内容");
    }
    const history: ChatMessage[] = (Array.isArray(body.history) ? body.history.slice(-12) : [])
      .filter((row: ChatMessage) => (row?.role === "user" || row?.role === "assistant") &&
        typeof row.content === "string")
      .map((row: ChatMessage) => ({ role: row.role, content: row.content.slice(0, 2000) }));
    const drafts = Array.isArray(body.drafts) ? body.drafts.slice(0, 20) : [];
    const { reply, records } = await chatAboutEntries(key, body.today, body.message, history, drafts);
    const id = randomUUID().replaceAll("-", "");
    return success({ reply, records: records.map((record, index) => ({ ...record, sourceKey: `voice:${id}:${index}` })) });
  } catch (err) {
    return error(smartEntryErrorMessage(err));
  }
});
