import prisma from "~~/server/lib/prisma";
import {
  draftIsReady, IMAGE_ORIGIN, MAX_DRAFTS, readOriginalMoney, VOICE_ORIGIN,
} from "~~/shared/utils/smart-entry";
import type { SmartDraft, SmartQuote } from "~~/shared/utils/smart-entry";
import { getHistoricalRate, toCny } from "~~/server/utils/historical-fx";
import {
  readSmartJson, requireSmartBook, SmartEntryError, smartEntryErrorMessage,
} from "~~/server/utils/smart-entry-request";

function validateDraft(value: unknown, index: number): SmartDraft {
  const invalid = () => new SmartEntryError(`第 ${index + 1} 条流水缺少有效的名称、日期、金额、币种或类型`);
  if (!value || typeof value !== "object") throw invalid();
  const row = value as Record<string, unknown>;
  const text = (field: string, max: number) => typeof row[field] === "string"
    ? row[field].trim().replaceAll("\u0000", "").slice(0, max)
    : "";
  const draft = {
    sourceKey: text("sourceKey", 80),
    day: text("day", 20),
    flowType: text("flowType", 10),
    name: text("name", 100),
    originalMoney: readOriginalMoney(row.originalMoney) ?? "",
    currency: text("currency", 8).toUpperCase(),
    description: text("description", 300),
    industryType: text("industryType", 60),
    payType: text("payType", 60),
  };
  if (!/^(?:image:[a-f0-9]{64}|voice:[a-f0-9]{32}):\d{1,2}$/.test(draft.sourceKey) || !draftIsReady(draft)) {
    throw invalid();
  }
  return draft;
}

export default defineEventHandler(async (event) => {
  try {
    const body = await readSmartJson(event);
    const { bookId, userId } = await requireSmartBook(event, body.bookId);
    if (!Array.isArray(body.rows) || !body.rows.length || body.rows.length > MAX_DRAFTS) {
      throw new SmartEntryError(`请选择 1 至 ${MAX_DRAFTS} 条待入账流水`);
    }
    const drafts: SmartDraft[] = body.rows.map(validateDraft);
    const keys = drafts.map(row => row.sourceKey);
    const saved = await prisma.flow.findMany({
      where: { bookId, sourceImportKey: { in: keys } },
      select: { sourceImportKey: true },
    });
    const seen = new Set(saved.map(row => row.sourceImportKey));
    const quotes: SmartQuote[] = [];
    for (let offset = 0; offset < drafts.length; offset += 8) {
      const batch = drafts.slice(offset, offset + 8);
      quotes.push(...await Promise.all(batch.map(async (draft): Promise<SmartQuote> => {
        if (seen.has(draft.sourceKey)) return { duplicate: true };
        seen.add(draft.sourceKey);
        try {
          const rate = await getHistoricalRate(draft.currency, draft.day);
          return toCny(Number(draft.originalMoney), draft.currency, rate);
        } catch (err) {
          return { error: smartEntryErrorMessage(err) };
        }
      })));
    }
    if (body.preview === true) return success({ quotes });

    const rows = quotes.flatMap((quote, index) => {
      if ("error" in quote) throw new SmartEntryError(quote.error);
      if ("duplicate" in quote) return [];
      const { sourceKey, originalMoney, currency, ...fields } = drafts[index]!;
      return [{
        ...fields,
        ...quote,
        bookId,
        userId,
        sourceImportKey: sourceKey,
        origin: sourceKey.startsWith("image:") ? IMAGE_ORIGIN : VOICE_ORIGIN,
      }];
    });
    const created = rows.length
      ? await prisma.flow.createMany({ data: rows, skipDuplicates: true })
      : { count: 0 };
    return success({ count: created.count, skipped: drafts.length - created.count });
  } catch (err) {
    return error(smartEntryErrorMessage(err));
  }
});
