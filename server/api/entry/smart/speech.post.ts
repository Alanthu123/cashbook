import { readDeepSeekKey, synthesizeSpeech } from "~~/server/utils/deepseek";
import {
  readSmartJson, requireSmartBook, SmartEntryError, smartEntryErrorMessage,
} from "~~/server/utils/smart-entry-request";

export default defineEventHandler(async (event) => {
  try {
    const body = await readSmartJson(event);
    await requireSmartBook(event, body.bookId);
    const key = readDeepSeekKey(body.key);
    if (typeof body.text !== "string" || !body.text.trim() || body.text.length > 350) {
      throw new SmartEntryError("朗读内容无效");
    }
    return success(await synthesizeSpeech(key, body.text));
  } catch (err) {
    return error(smartEntryErrorMessage(err));
  }
});
