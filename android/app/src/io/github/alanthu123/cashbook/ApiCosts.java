package io.github.alanthu123.cashbook;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import org.json.JSONObject;

final class ApiCosts {
    // RMB list prices, https://api-docs.deepseek.com/zh-cn/quick_start/pricing/
    static final String PRICE_DATE = "2026-12-19";
    final String kind;
    final String usage;
    final BigDecimal low;
    final BigDecimal high;
    final Instant time;

    private ApiCosts(String kind, String usage, BigDecimal low, BigDecimal high, Instant time) {
        this.kind = kind;
        this.usage = usage;
        this.low = low;
        this.high = high;
        this.time = time;
    }

    static ApiCosts flash(String kind, JSONObject usage, Instant time) {
        if (usage == null || usage.isNull("completion_tokens") || usage.isNull("prompt_tokens")) {
            return new ApiCosts(kind, "接口未返回可计费用量", null, null, time);
        }
        long prompt = Math.max(0, usage.optLong("prompt_tokens"));
        JSONObject details = usage.optJSONObject("prompt_tokens_details");
        long fallbackHit = details == null ? 0 : details.optLong("cached_tokens");
        long hit = Math.min(prompt, Math.max(0, usage.optLong("prompt_cache_hit_tokens", fallbackHit)));
        long miss = Math.max(0, usage.optLong("prompt_cache_miss_tokens", prompt - hit));
        long output = Math.max(0, usage.optLong("completion_tokens"));
        BigDecimal low = bill("0.02", hit, 1000000).add(bill("1", miss, 1000000)).add(bill("4", output, 1000000));
        BigDecimal high = possiblyPeak(time) ? low.multiply(BigDecimal.valueOf(2)) : low;
        return new ApiCosts(kind, "缓存命中 " + hit + " · 未命中 " + miss + " · 输出 " + output + " token", low, high, time);
    }

    static ApiCosts asr(long milliseconds, Instant time) {
        long seconds = Math.max(0, (milliseconds + 999) / 1000);
        return new ApiCosts("语音转写", seconds + " 秒", bill("0.39", seconds, 3600),
                bill("0.78", seconds, 3600), time);
    }

    static ApiCosts tts(String text, Instant time) {
        long characters = text.codePoints().map(cp -> Character.UnicodeScript.of(cp) == Character.UnicodeScript.HAN ? 2 : 1).sum();
        return new ApiCosts("语音朗读", characters + " 计费字符", bill("1.5", characters, 10000),
                bill("3", characters, 10000), time);
    }

    static ApiCosts fetch(Instant time) {
        BigDecimal amount = new BigDecimal("0.005");
        return new ApiCosts("汇率查询", "1 次网页读取", amount, amount, time);
    }

    private static boolean possiblyPeak(Instant time) {
        ZonedDateTime utc = time.atZone(ZoneOffset.UTC);
        if (utc.getDayOfWeek() == DayOfWeek.SATURDAY || utc.getDayOfWeek() == DayOfWeek.SUNDAY) return false;
        int hour = utc.getHour();
        return (hour >= 1 && hour < 4) || (hour >= 6 && hour < 10);
    }

    private static BigDecimal bill(String price, long units, long base) {
        return new BigDecimal(price).multiply(BigDecimal.valueOf(units))
                .divide(BigDecimal.valueOf(base), 12, RoundingMode.HALF_UP);
    }
}
