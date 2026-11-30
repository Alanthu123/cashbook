import { createHash } from "node:crypto";
import { MAX_IMAGE_BYTES } from "~~/shared/utils/smart-entry";
import { readDeepSeekKey, recognizeReceipt } from "~~/server/utils/deepseek";
import {
  readSmartForm, requireSmartBook, SmartEntryError, smartEntryErrorMessage,
} from "~~/server/utils/smart-entry-request";

function imageType(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "image/png";
  if (bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return "image/jpeg";
  if (["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6))) return "image/gif";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  throw new SmartEntryError("请选择 JPG、PNG、WebP 或 GIF 图片");
}

export default defineEventHandler(async (event) => {
  try {
    const form = await readSmartForm(event, MAX_IMAGE_BYTES);
    await requireSmartBook(event, form.get("bookId"));
    const key = readDeepSeekKey(form.get("key"));
    const image = form.get("image");
    if (!(image instanceof File) || !image.size || image.size > MAX_IMAGE_BYTES) {
      throw new SmartEntryError("请上传一张不超过 10 MB 的图片");
    }
    const bytes = Buffer.from(await image.arrayBuffer());
    const mime = imageType(bytes);
    const digest = createHash("sha256").update(bytes).digest("hex");
    const records = await recognizeReceipt(key, `data:${mime};base64,${bytes.toString("base64")}`);
    return success(records.map((record, index) => ({ ...record, sourceKey: `image:${digest}:${index}` })));
  } catch (err) {
    return error(smartEntryErrorMessage(err));
  }
});
