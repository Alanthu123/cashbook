package io.github.alanthu123.cashbook;

import android.content.Context;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigDecimal;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

final class DeepSeekLocal {
    private static final String BASE = "https://api.deepseek.com";
    private static final int JSON_LIMIT = 1_048_576;
    private static final Pattern RATE_OBJECT = Pattern.compile("\\{[^{}]{1,2048}\\}");
    private final JSONObject prompts;
    private final Consumer<ApiCosts> usage;

    DeepSeekLocal(Context context, Consumer<ApiCosts> usage) throws Exception {
        this.usage = usage;
        try (InputStream in = context.getAssets().open("cashbook-prompts.json")) {
            prompts = new JSONObject(new String(read(in, 32 * 1024), StandardCharsets.UTF_8));
        }
    }

    JSONArray recognize(String key, byte[] image, List<String> categories) throws Exception {
        return recognize(key, image, categories, false);
    }

    JSONArray recognize(String key, byte[] image, List<String> categories, boolean quick) throws Exception {
        String mime = imageMime(image);
        String data = "data:" + mime + ";base64," + Base64.encodeToString(image, Base64.NO_WRAP);
        JSONArray content = new JSONArray()
                .put(new JSONObject().put("type", "text").put("text", "请提取图片中的流水并返回 JSON。"))
                .put(new JSONObject().put("type", "image_url")
                        .put("image_url", new JSONObject().put("url", data).put("detail", "high")));
        JSONObject result = complete(key, quick ? "截图记账" : "图片识别",
                prompts.getString("image") + (quick ? QuickLedger.INSTRUCTIONS : ""), content, new JSONArray(), 30, categories);
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(image);
        StringBuilder source = new StringBuilder("image:");
        for (byte value : digest) source.append(String.format(Locale.ROOT, "%02x", value & 255));
        JSONArray rows = result.getJSONArray("records");
        for (int i = 0; i < rows.length(); i++) rows.getJSONObject(i).put("sourceImportKey", source + ":" + i);
        return rows;
    }

    JSONObject chat(String key, String transcript, JSONArray history, JSONArray drafts, List<String> categories) throws Exception {
        JSONArray safeHistory = new JSONArray();
        for (int i = Math.max(0, history.length() - 12); i < history.length(); i++) {
            JSONObject turn = history.optJSONObject(i);
            String role = LocalLedger.text(turn, "role", 12);
            if ("user".equals(role) || "assistant".equals(role)) {
                safeHistory.put(new JSONObject().put("role", role).put("content", LocalLedger.text(turn, "content", 2000)));
            }
        }
        JSONArray safeDrafts = new JSONArray();
        for (int i = 0; i < Math.min(20, drafts.length()); i++) {
            JSONObject draft = drafts.optJSONObject(i);
            if (draft != null) safeDrafts.put(draftFields(draft));
        }
        String content = new JSONObject().put("message", transcript).put("currentDrafts", safeDrafts).toString();
        JSONObject result = complete(key, "记账整理", prompts.getString("chat") + "\n用户当地今天：" + LocalDate.now(),
                content, safeHistory, 20, categories);
        result.put("transcript", transcript);
        if (LocalLedger.text(result, "reply", 300).isEmpty()) result.put("reply", "请核对草稿。");
        return result;
    }

    String transcribe(String key, byte[] wav) throws Exception {
        String boundary = "Cashbook" + UUID.randomUUID();
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"speech.wav\"\r\n" +
                "Content-Type: audio/wav\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        body.write(wav);
        body.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        Instant started = Instant.now();
        byte[] reply = request(key, "/v1/tools/asr", "multipart/form-data; boundary=" + boundary, body.toByteArray(), JSON_LIMIT);
        JSONObject result = new JSONObject(new String(reply, StandardCharsets.UTF_8));
        usage.accept(ApiCosts.asr(result.optLong("duration_ms", (wav.length - 44L + 31) / 32), started));
        String transcript = LocalLedger.text(result, "text", 2000);
        if (transcript.isEmpty()) throw new IllegalArgumentException("没有听清内容，请重新录音或用文字输入");
        return transcript;
    }

    String speech(String key, String text) throws Exception {
        JSONObject body = new JSONObject().put("text", text).put("format", "wav").put("filter_markdown", false);
        Instant started = Instant.now();
        byte[] audio = request(key, "/v1/tools/tts", "application/json",
                body.toString().getBytes(StandardCharsets.UTF_8), 2 * JSON_LIMIT);
        usage.accept(ApiCosts.tts(text, started));
        if (audio.length < 44 || !starts(audio, "RIFF") || !new String(audio, 8, 4, StandardCharsets.US_ASCII).equals("WAVE")) {
            throw new IOException("DeepSeek 暂时无法朗读");
        }
        return Base64.encodeToString(audio, Base64.NO_WRAP);
    }

    JSONObject historicalRate(String key, String currency, String day) throws Exception {
        if (!currency.matches("[A-Z]{3}") || !day.matches("\\d{4}-\\d{2}-\\d{2}")) {
            throw new IllegalArgumentException("币种或日期有误");
        }
        String url = "https://api.frankfurter.dev/v2/rate/" + currency + "/CNY?date=" + day;
        Instant started = Instant.now();
        JSONObject page = json(key, "/v1/tools/fetch", new JSONObject().put("url", url));
        usage.accept(ApiCosts.fetch(started));
        return parseRate(page.optString("content"), currency, day);
    }

    static JSONObject parseRate(String content, String currency, String day) throws Exception {
        Matcher objects = RATE_OBJECT.matcher(content);
        LocalDate requested = LocalDate.parse(day);
        while (objects.find()) {
            JSONObject data;
            try {
                data = new JSONObject(objects.group());
            } catch (org.json.JSONException ignored) {
                continue;
            }
            if (!currency.equals(data.optString("base")) || !"CNY".equals(data.optString("quote"))) continue;
            try {
                LocalDate effective = LocalDate.parse(data.getString("date"));
                if (effective.isAfter(requested) || effective.isBefore(requested.minusDays(14))) continue;
                BigDecimal factor = new BigDecimal(data.get("rate").toString()).stripTrailingZeros();
                if (factor.signum() > 0 && factor.scale() <= 12 && factor.compareTo(new BigDecimal("1000000000000")) < 0) {
                    return LocalLedger.rate(factor, effective.toString(), "Frankfurter");
                }
            } catch (Exception ignored) {
                // Only accept quotes with a usable date and decimal rate.
            }
        }
        throw new IllegalArgumentException("DeepSeek 未取到这天的有效汇率，请核对币种或手填汇率");
    }

    private JSONObject complete(String key, String kind, String system, Object user, JSONArray history, int maxRows,
                                List<String> categories) throws Exception {
        JSONArray messages = new JSONArray().put(new JSONObject().put("role", "system")
                .put("content", system + ExpenseCategories.prompt(categories) +
                        "\n每条流水另附 reviewFields 数组，列出缺失或把握不大的字段名。" +
                        "仅可用 name、day、flowType、originalMoney、currency、industryType、payType，确定时填空数组。" +
                        "支付方式缺失可忽略。不得推测缺失金额。"));
        for (int i = 0; i < history.length(); i++) messages.put(history.get(i));
        messages.put(new JSONObject().put("role", "user").put("content", user));
        JSONObject request = new JSONObject().put("model", "deepseek-flash").put("messages", messages)
                .put("thinking", new JSONObject().put("type", "disabled"))
                .put("response_format", new JSONObject().put("type", "json_object")).put("max_tokens", 8192);
        Instant started = Instant.now();
        JSONObject answer = json(key, "/chat/completions", request);
        usage.accept(ApiCosts.flash(kind, answer.optJSONObject("usage"), started));
        try {
            JSONObject choice = answer.getJSONArray("choices").getJSONObject(0);
            if (!"stop".equals(choice.optString("finish_reason"))) throw new IllegalArgumentException();
            JSONObject parsed = new JSONObject(choice.getJSONObject("message").getString("content"));
            JSONArray predictions = parsed.getJSONArray("records");
            if (predictions.length() > maxRows) throw new IllegalArgumentException();
            JSONArray records = new JSONArray();
            for (int index = 0; index < predictions.length(); index++) {
                JSONObject row = predictions.optJSONObject(index);
                if (row != null) {
                    JSONObject draft = recognizedDraft(row, categories);
                    if ("截图记账".equals(kind)) {
                        boolean proven = QuickLedger.evidence(parsed, row, draft, predictions.length());
                        JSONArray flags = draft.getJSONArray("reviewFields");
                        draft.put("verifiedReceipt", proven && flags.length() == 0);
                        if (row.isNull("dateText") || !draft.optString("day").equals(row.optString("dateText"))) {
                            flags.put("day");
                        }
                        if (!proven && !Boolean.TRUE.equals(row.opt("clear"))) {
                            flags.put("flowType").put("originalMoney");
                        }
                    }
                    records.put(draft);
                }
            }
            return new JSONObject().put("records", records).put("reply", LocalLedger.text(parsed, "reply", 350));
        } catch (Exception invalid) {
            throw new IOException("DeepSeek 未返回完整的账单数据，请重试");
        }
    }

    private static JSONObject draftFields(JSONObject row) throws Exception {
        String currency = LocalLedger.text(row, "currency", 5).toUpperCase(Locale.ROOT);
        if (!currency.matches("[A-Z]{3}") || "XXX".equals(currency) || "XTS".equals(currency)) currency = "";
        return new JSONObject().put("day", LocalLedger.text(row, "day", 10))
                .put("flowType", LocalLedger.text(row, "flowType", 10)).put("name", LocalLedger.text(row, "name", 100))
                .put("currency", currency)
                .put("originalMoney", LocalLedger.text(row, "originalMoney", 40))
                .put("description", LocalLedger.text(row, "description", 300))
                .put("industryType", LocalLedger.text(row, "industryType", 60))
                .put("payType", LocalLedger.text(row, "payType", 60));
    }

    static JSONObject recognizedDraft(JSONObject row, List<String> categories) throws Exception {
        JSONObject draft = draftFields(row);
        JSONArray flags = new JSONArray();
        JSONArray fields = row.optJSONArray("reviewFields");
        if (fields != null) {
            for (String field : new String[]{"name", "day", "flowType", "originalMoney", "currency", "industryType", "payType"}) {
                for (int i = 0; i < fields.length(); i++) {
                    if (field.equals(fields.optString(i))) { flags.put(field); break; }
                }
            }
        }
        draft.put("reviewFields", flags);
        if ("支出".equals(draft.getString("flowType"))) {
            if (!categories.contains(draft.getString("industryType"))) flags.put("industryType");
            draft.put("industryType", ExpenseCategories.fromModel(draft.getString("industryType"), categories));
        }
        String settled = LocalLedger.text(row, "cnyPaidAmount", 40);
        if (settled.isEmpty()) return draft;
        BigDecimal paid;
        try {
            paid = LocalLedger.decimal(settled, 6).stripTrailingZeros();
        } catch (IllegalArgumentException malformed) {
            return draft;
        }
        if (paid.scale() <= 2 && paid.compareTo(new BigDecimal("1000000000")) <= 0) {
            draft.put("currency", "CNY").put("originalMoney", paid.toPlainString()).put("settledCny", true);
        }
        return draft;
    }

    private JSONObject json(String key, String endpoint, JSONObject body) throws Exception {
        return new JSONObject(new String(request(key, endpoint, "application/json",
                body.toString().getBytes(StandardCharsets.UTF_8), JSON_LIMIT), StandardCharsets.UTF_8));
    }

    JSONObject balance(String key) throws Exception {
        return new JSONObject(new String(request(key, "/user/balance", null, null, JSON_LIMIT), StandardCharsets.UTF_8));
    }

    private byte[] request(String key, String endpoint, String contentType, byte[] body, int limit) throws IOException {
        if (key == null || key.isEmpty()) throw new IllegalArgumentException("请在设置里填写 DeepSeek API 密钥");
        HttpsURLConnection connection = (HttpsURLConnection) new URL(BASE + endpoint).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(60000);
            connection.setRequestProperty("Authorization", "Bearer " + key);
            connection.setRequestMethod(body == null ? "GET" : "POST");
            if (body != null) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", contentType);
                connection.setFixedLengthStreamingMode(body.length);
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(body);
                }
            }
            int status = connection.getResponseCode();
            switch (status) {
                case 401: case 403: throw new IOException("DeepSeek 密钥无效或没有接口权限");
                case 402: throw new IOException("DeepSeek 账户余额不足");
                case 429: throw new IOException("DeepSeek 请求过于频繁，请稍后重试");
                default:
                    if (status < 200 || status >= 300) throw new IOException("DeepSeek 请求失败（" + status + "）");
            }
            try (InputStream in = connection.getInputStream()) {
                return read(in, limit);
            }
        } catch (java.net.SocketTimeoutException timeout) {
            throw new IOException("DeepSeek 响应超时，请重试");
        } catch (java.net.UnknownHostException | javax.net.ssl.SSLException network) {
            throw new IOException("无法连接 DeepSeek，请检查手机网络");
        } finally {
            connection.disconnect();
        }
    }

    static byte[] read(InputStream in, int limit) throws IOException {
        if (in == null) throw new IOException("无法读取文件");
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[8192];
        int count;
        while ((count = in.read(chunk)) != -1) {
            if (buffer.size() + count > limit) throw new IOException("文件或接口响应超过大小限制");
            buffer.write(chunk, 0, count);
        }
        return buffer.toByteArray();
    }

    private static String imageMime(byte[] bytes) {
        if (bytes.length >= 3 && (bytes[0] & 255) == 255 && (bytes[1] & 255) == 216 && (bytes[2] & 255) == 255) return "image/jpeg";
        if (bytes.length >= 8 && (bytes[0] & 255) == 137 && new String(bytes, 1, 7, StandardCharsets.US_ASCII).equals("PNG\r\n\u001a\n")) return "image/png";
        if (starts(bytes, "GIF87a") || starts(bytes, "GIF89a")) return "image/gif";
        if (bytes.length >= 12 && starts(bytes, "RIFF") && new String(bytes, 8, 4, StandardCharsets.US_ASCII).equals("WEBP")) return "image/webp";
        throw new IllegalArgumentException("图片支持 PNG、JPEG、GIF 和 WebP");
    }

    private static boolean starts(byte[] bytes, String prefix) {
        return bytes.length >= prefix.length() && new String(bytes, 0, prefix.length(), StandardCharsets.US_ASCII).equals(prefix);
    }
}
