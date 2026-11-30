import { Prisma } from "~~/prisma/generated/client";
import { isCalendarDate, isCurrencyCode } from "~~/shared/utils/smart-entry";
import type { FxSnapshot } from "~~/shared/utils/smart-entry";
import { SmartEntryError } from "./smart-entry-request";

type Rate = { fxRate: number; fxDate: string };
const cache = new Map<string, { expires: number; request: Promise<Rate> }>();
const MAX_CACHE_ENTRIES = 1000;
const CACHE_TTL = 15 * 60 * 1000;

async function fetchRate(currency: string, day: string): Promise<Rate> {
  const missing = () => new SmartEntryError(`${day} 的 ${currency} 兑人民币汇率不可用，请核对币种和日期`);
  const url = new URL(`https://api.frankfurter.dev/v2/rate/${currency}/CNY`);
  url.searchParams.set("date", day);
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  } catch {
    throw new SmartEntryError("暂时无法连接汇率服务，请稍后重试");
  }
  if (response.status === 400 || response.status === 404 || response.status === 422) throw missing();
  if (!response.ok) throw new SmartEntryError("汇率服务暂不可用，请稍后重试");
  const data = await response.json();
  if (data.base !== currency || data.quote !== "CNY" ||
      typeof data.date !== "string" || !isCalendarDate(data.date) || data.date > day ||
      typeof data.rate !== "number" || !Number.isFinite(data.rate) || data.rate <= 0) {
    throw missing();
  }
  return { fxRate: data.rate, fxDate: data.date };
}

export async function getHistoricalRate(currency: string, day: string): Promise<Rate> {
  if (!isCurrencyCode(currency) || !isCalendarDate(day)) {
    throw new SmartEntryError("请填写有效的币种和交易日期");
  }
  if (currency === "CNY") return { fxDate: day, fxRate: 1 };
  const key = `${currency}/${day}`;
  const existing = cache.get(key);
  const now = Date.now();
  if (existing && existing.expires > now) return existing.request;
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  const request = fetchRate(currency, day);
  cache.set(key, { expires: now + CACHE_TTL, request });
  try {
    return await request;
  } catch (err) {
    if (cache.get(key)?.request === request) cache.delete(key);
    throw err;
  }
}

export function toCny(originalMoney: number, currency: string, rate: Rate): FxSnapshot {
  const money = new Prisma.Decimal(originalMoney).times(rate.fxRate)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toNumber();
  if (!Number.isFinite(money) || money > 1_000_000_000_000) {
    throw new SmartEntryError("换算后的金额超出范围，请核对原金额与币种");
  }
  return { originalMoney, currency, ...rate, money };
}
