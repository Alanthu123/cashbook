import { MAX_AUDIO_BYTES } from "~~/shared/utils/smart-entry";
import { readDeepSeekKey, transcribeSpeech } from "~~/server/utils/deepseek";
import {
  readSmartForm, requireSmartBook, SmartEntryError, smartEntryErrorMessage,
} from "~~/server/utils/smart-entry-request";

export default defineEventHandler(async (event) => {
  try {
    const form = await readSmartForm(event, MAX_AUDIO_BYTES);
    await requireSmartBook(event, form.get("bookId"));
    const key = readDeepSeekKey(form.get("key"));
    const audio = form.get("audio");
    if (!(audio instanceof File) || audio.size < 46 || audio.size > MAX_AUDIO_BYTES || audio.type !== "audio/wav") {
      throw new SmartEntryError("录音文件无效，请重新录音");
    }
    return success(await transcribeSpeech(key, audio));
  } catch (err) {
    return error(smartEntryErrorMessage(err));
  }
});
