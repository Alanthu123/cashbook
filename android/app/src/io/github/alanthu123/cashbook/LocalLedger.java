package io.github.alanthu123.cashbook;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

final class LocalLedger extends SQLiteOpenHelper {
    private static final int DATABASE_VERSION = 5;
    private static final int PAGE_SIZE = 100;

    interface ExchangeRates {
        JSONObject lookup(String currency, String day) throws Exception;
    }

    LocalLedger(Context context) {
        super(context, "cashbook-local.db", null, DATABASE_VERSION);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE flows (id TEXT PRIMARY KEY, source_key TEXT UNIQUE, day TEXT NOT NULL, " +
                "kind TEXT NOT NULL, title TEXT NOT NULL, note TEXT NOT NULL, category TEXT NOT NULL, " +
                "payment TEXT NOT NULL, currency TEXT NOT NULL, original_amount TEXT NOT NULL, " +
                "cny_cents INTEGER NOT NULL, rate TEXT NOT NULL, rate_day TEXT NOT NULL, rate_source TEXT NOT NULL)");
        db.execSQL("CREATE INDEX flows_by_day ON flows(day DESC)");
        db.execSQL("CREATE TABLE rates (currency TEXT NOT NULL, day TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(currency, day))");
        createUsage(db);
        createCategories(db);
        createReviews(db);
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        if (oldVersion < 2 && newVersion >= 2) createUsage(db);
        if (oldVersion < 3 && newVersion >= 3) createCategories(db);
        if (oldVersion >= 2 && oldVersion < 4 && newVersion >= 4) {
            // Reprice v2/v3 rows using the equivalent per-unit RMB tariffs, preserving absent usage.
            db.execSQL("ALTER TABLE api_usage RENAME TO usage_usd");
            db.execSQL("DROP INDEX IF EXISTS api_usage_by_time");
            createUsage(db);
            String factor = " * (CASE WHEN kind = '语音转写' THEN 0.39 / 0.058 ELSE 1.0 / 0.15 END)";
            db.execSQL("INSERT INTO api_usage SELECT id, at_ms, kind, units, ROUND(low_usd" + factor +
                    ", 12), ROUND(high_usd" + factor + ", 12) FROM usage_usd");
            db.execSQL("DROP TABLE usage_usd");
        }
        if (oldVersion < 5 && newVersion >= 5) createReviews(db);
    }

    private static void createReviews(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE quick_reviews (id TEXT PRIMARY KEY, reason TEXT NOT NULL, " +
                "drafts TEXT NOT NULL, existing TEXT NOT NULL, source TEXT, created INTEGER NOT NULL)");
        db.execSQL("CREATE INDEX flows_by_amount ON flows(day,kind,cny_cents)");
    }

    private static void createCategories(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE expense_categories (name TEXT PRIMARY KEY)");
    }

    List<String> expenseCategories() {
        LinkedHashSet<String> names = new LinkedHashSet<>(ExpenseCategories.DEFAULTS);
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor rows = db.rawQuery(
                "SELECT name FROM expense_categories UNION SELECT category FROM flows WHERE kind = '支出' AND category <> '' ORDER BY 1",
                null)) {
            while (rows.moveToNext()) names.add(rows.getString(0));
        }
        names.remove(ExpenseCategories.UNCLASSIFIED);
        return new ArrayList<>(names);
    }

    void addExpenseCategory(String value) {
        String name = value.trim();
        if (name.isEmpty() || name.length() > 30 || name.equals(ExpenseCategories.UNCLASSIFIED)) {
            throw new IllegalArgumentException("请输入 1 到 30 个字的分类名称");
        }
        if (expenseCategories().contains(name)) throw new IllegalArgumentException("已有这个分类");
        ContentValues row = new ContentValues();
        row.put("name", name);
        getWritableDatabase().insertOrThrow("expense_categories", null, row);
    }

    private static void createUsage(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE api_usage (id INTEGER PRIMARY KEY, at_ms INTEGER NOT NULL, kind TEXT NOT NULL, " +
                "units TEXT NOT NULL, low_cny TEXT, high_cny TEXT)");
        db.execSQL("CREATE INDEX api_usage_by_time ON api_usage(at_ms DESC)");
    }

    void logUsage(ApiCosts event) {
        ContentValues row = new ContentValues();
        row.put("at_ms", event.time.toEpochMilli());
        row.put("kind", event.kind);
        row.put("units", event.usage);
        if (event.low != null) {
            row.put("low_cny", event.low.toPlainString());
            row.put("high_cny", event.high.toPlainString());
        }
        getWritableDatabase().insertOrThrow("api_usage", null, row);
    }

    JSONObject usage(String month) throws Exception {
        YearMonth selected = YearMonth.parse(month);
        ZoneId zone = ZoneId.systemDefault();
        String[] bounds = {String.valueOf(selected.atDay(1).atStartOfDay(zone).toInstant().toEpochMilli()),
                String.valueOf(selected.plusMonths(1).atDay(1).atStartOfDay(zone).toInstant().toEpochMilli())};
        LinkedHashMap<String, UsageTotal> categories = new LinkedHashMap<>();
        UsageTotal total = new UsageTotal();
        JSONArray rows = new JSONArray();
        try (Cursor cursor = getReadableDatabase().query("api_usage", null, "at_ms >= ? AND at_ms < ?",
                bounds, null, null, "at_ms DESC, id DESC")) {
            while (cursor.moveToNext()) {
                String kind = cursor.getString(2);
                BigDecimal low = cursor.isNull(4) ? null : new BigDecimal(cursor.getString(4));
                BigDecimal high = cursor.isNull(5) ? null : new BigDecimal(cursor.getString(5));
                total.add(low, high);
                categories.computeIfAbsent(kind, ignored -> new UsageTotal()).add(low, high);
                if (rows.length() < 20) {
                    rows.put(new JSONObject().put("time", cursor.getLong(1)).put("kind", kind)
                            .put("usage", cursor.getString(3)).put("low", low == null ? JSONObject.NULL : low)
                            .put("high", high == null ? JSONObject.NULL : high));
                }
            }
        }
        JSONArray groupRows = new JSONArray();
        for (java.util.Map.Entry<String, UsageTotal> entry : categories.entrySet()) {
            groupRows.put(entry.getValue().json().put("kind", entry.getKey()));
        }
        return total.json().put("groups", groupRows).put("rows", rows).put("priceDate", ApiCosts.PRICE_DATE);
    }

    private static final class UsageTotal {
        BigDecimal low = BigDecimal.ZERO;
        BigDecimal high = BigDecimal.ZERO;
        int count;
        int unknown;

        void add(BigDecimal min, BigDecimal max) {
            count++;
            if (min == null) unknown++;
            else {
                low = low.add(min);
                high = high.add(max);
            }
        }

        JSONObject json() throws Exception {
            return new JSONObject().put("low", low).put("high", high).put("count", count).put("unknown", unknown);
        }
    }

    JSONObject overview() throws Exception {
        try (Cursor cursor = getReadableDatabase().rawQuery("SELECT COUNT(*), MAX(day) FROM flows", null)) {
            cursor.moveToFirst();
            return new JSONObject().put("total", cursor.getLong(0)).put("latest", cursor.getString(1));
        }
    }

    JSONObject list(String month, int page, String category, String day) throws Exception {
        YearMonth selected = YearMonth.parse(month);
        String[] bounds = {selected.atDay(1).toString(), selected.plusMonths(1).atDay(1).toString()};
        String range = "day >= ? AND day < ?";
        if (!category.isEmpty()) {
            bounds = new String[]{bounds[0], bounds[1], category};
            range += " AND kind = '支出' AND ";
            range += category.equals(ExpenseCategories.UNCLASSIFIED) ? "(category = '' OR category = ?)" : "category = ?";
        }
        SQLiteDatabase db = getReadableDatabase();
        // Display one decoration per real ledger day, independent of filters or pagination.
        // No schema change, artwork, or derived totals are written to the database.
        JSONObject mainCategories = new JSONObject();
        try (Cursor cursor = db.rawQuery("SELECT day, CASE WHEN kind='支出' AND cny_cents>0 " +
                "THEN COALESCE(NULLIF(category,''),'未分类') ELSE '' END AS section, " +
                "SUM(CASE WHEN kind='支出' THEN cny_cents ELSE 0 END) AS spent " +
                "FROM flows WHERE day>=? AND day<? GROUP BY day, section " +
                "ORDER BY day DESC, spent DESC, section ASC", new String[]{bounds[0], bounds[1]})) {
            while (cursor.moveToNext()) {
                String stamp = cursor.getString(0);
                if (!mainCategories.has(stamp)) mainCategories.put(stamp, cursor.getString(1));
            }
        }
        long out = 0;
        long in = 0;
        long count = 0;
        // Compute complete, filtered days before pagination. A day may span several pages.
        JSONArray days = new JSONArray();
        long dayCount = 0;
        try (Cursor cursor = db.rawQuery("SELECT day, " +
                "SUM(CASE WHEN kind = '支出' THEN cny_cents ELSE 0 END), " +
                "SUM(CASE WHEN kind = '收入' THEN cny_cents ELSE 0 END), COUNT(*) " +
                "FROM flows WHERE " + range + " GROUP BY day ORDER BY day DESC", bounds)) {
            while (cursor.moveToNext()) {
                days.put(new JSONObject().put("day", cursor.getString(0)).put("outCents", cursor.getLong(1))
                        .put("inCents", cursor.getLong(2)).put("count", cursor.getLong(3)));
                out = Math.addExact(out, cursor.getLong(1));
                in = Math.addExact(in, cursor.getLong(2));
                count += cursor.getLong(3);
                if (day.equals(cursor.getString(0))) dayCount = cursor.getLong(3);
            }
        }
        if (!day.isEmpty()) {
            if (!YearMonth.from(LocalDate.parse(day)).equals(selected)) throw new IllegalArgumentException("请选择当月日期");
            range += " AND day = ?";
            bounds = java.util.Arrays.copyOf(bounds, bounds.length + 1);
            bounds[bounds.length - 1] = day;
        }
        int offset = Math.max(0, Math.min(1000000, page)) * PAGE_SIZE;
        JSONArray rows = queryRows(range, bounds, PAGE_SIZE + " OFFSET " + offset);
        return new JSONObject().put("rows", rows).put("count", count).put("days", days).put("mainCategories", mainCategories)
                .put("more", (day.isEmpty() ? count : dayCount) > offset + rows.length())
                .put("outCents", out).put("inCents", in);
    }

    JSONObject monthStats(String month) throws Exception {
        YearMonth selected = YearMonth.parse(month);
        String[] bounds = {selected.atDay(1).toString(), selected.plusMonths(1).atDay(1).toString()};
        SQLiteDatabase db = getReadableDatabase();
        JSONArray daily = new JSONArray();
        try (Cursor rows = db.rawQuery("SELECT day, kind, SUM(cny_cents) FROM flows " +
                "WHERE day >= ? AND day < ? AND kind IN ('支出','收入') GROUP BY day, kind ORDER BY day", bounds)) {
            while (rows.moveToNext()) {
                daily.put(new JSONObject().put("day", rows.getString(0)).put("kind", rows.getString(1))
                        .put("cents", rows.getLong(2)));
            }
        }
        JSONArray categories = new JSONArray();
        try (Cursor rows = db.rawQuery("SELECT CASE WHEN category = '' THEN '未分类' ELSE category END AS group_name, " +
                "SUM(cny_cents), COUNT(*) FROM flows WHERE day >= ? AND day < ? AND kind = '支出' " +
                "GROUP BY group_name ORDER BY SUM(cny_cents) DESC, group_name", bounds)) {
            while (rows.moveToNext()) {
                categories.put(new JSONObject().put("name", rows.getString(0))
                        .put("cents", rows.getLong(1)).put("count", rows.getLong(2)));
            }
        }
        return new JSONObject().put("days", selected.lengthOfMonth()).put("daily", daily).put("categories", categories);
    }

    JSONObject find(String id) throws Exception {
        return queryRows("id = ?", new String[]{id}, "1").optJSONObject(0);
    }

    private JSONArray queryRows(String selection, String[] args, String limit) throws Exception {
        JSONArray rows = new JSONArray();
        try (Cursor c = getReadableDatabase().query("flows", null, selection, args, null, null, "day DESC, rowid DESC", limit)) {
            while (c.moveToNext()) {
                JSONObject row = new JSONObject();
                String[] columns = {"id", "sourceImportKey", "day", "flowType", "name", "description",
                        "industryType", "payType", "currency", "originalMoney", "money", "fxRate", "fxDate", "fxSource"};
                for (int index = 0; index < columns.length; index++) {
                    if (index == 10) {
                        row.put("money", BigDecimal.valueOf(c.getLong(index), 2));
                    } else if (index == 9 || index == 11) {
                        row.put(columns[index], new BigDecimal(c.getString(index)));
                    } else if (!c.isNull(index)) {
                        row.put(columns[index], c.getString(index));
                    }
                }
                rows.put(row);
            }
        }
        return rows;
    }

    JSONArray preview(JSONArray drafts, ExchangeRates remote) throws Exception {
        if (drafts.length() < 1 || drafts.length() > 300) throw new IllegalArgumentException("每次可确认 1 到 300 笔流水");
        JSONArray result = new JSONArray();
        for (int i = 0; i < drafts.length(); i++) {
            try {
                JSONObject draft = drafts.getJSONObject(i);
                JSONObject entry = validate(draft);
                if ("支出".equals(entry.getString("flowType")) && entry.getString("industryType").isEmpty()) {
                    entry.put("industryType", ExpenseCategories.OTHER);
                }
                String currency = entry.getString("currency");
                String day = entry.getString("day");
                String manual = text(draft, "manualRate", 40);
                JSONObject rate;
                if ("CNY".equals(currency)) {
                    rate = rate(BigDecimal.ONE, day, "CNY");
                } else if (!manual.isEmpty()) {
                    rate = rate(decimal(manual, 12), day, "手填");
                } else if (currency.equals(draft.optString("existingCurrency")) && day.equals(draft.optString("existingDay"))
                        && !text(draft, "existingRate", 40).isEmpty()) {
                    rate = rate(decimal(draft.optString("existingRate"), 12), date(draft.optString("existingRateDay")), text(draft, "existingRateSource", 40));
                } else {
                    rate = cachedRate(currency, day, remote);
                }
                BigDecimal factor = decimal(rate.getString("fxRate"), 12);
                BigDecimal amount = amount(entry.getString("originalMoney"), 6);
                BigDecimal money = amount.multiply(factor).setScale(2, RoundingMode.HALF_UP);
                validateCny(money);
                result.put(entry.put("fxRate", factor).put("fxDate", rate.getString("fxDate"))
                        .put("fxSource", rate.getString("fxSource")).put("money", money));
            } catch (Exception error) {
                String message = error.getMessage();
                result.put(new JSONObject().put("error", message == null ? "请检查流水和汇率" : message));
            }
        }
        return result;
    }

    private JSONObject cachedRate(String currency, String day, ExchangeRates remote) throws Exception {
        try (Cursor c = getReadableDatabase().query("rates", new String[]{"data"}, "currency = ? AND day = ?",
                new String[]{currency, day}, null, null, null)) {
            if (c.moveToFirst()) return new JSONObject(c.getString(0));
        }
        JSONObject result = remote.lookup(currency, day);
        ContentValues v = new ContentValues();
        v.put("currency", currency);
        v.put("day", day);
        v.put("data", result.toString());
        getWritableDatabase().insertWithOnConflict("rates", null, v, SQLiteDatabase.CONFLICT_REPLACE);
        return result;
    }

    static JSONObject rate(BigDecimal value, String day, String source) throws Exception {
        return new JSONObject().put("fxRate", value.toPlainString()).put("fxDate", day).put("fxSource", source);
    }

    int save(JSONArray prepared, boolean updateExisting) throws Exception {
        if (prepared.length() < 1) throw new IllegalArgumentException("没有可保存的流水");
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        int written = 0;
        try {
            for (int i = 0; i < prepared.length(); i++) {
                JSONObject row = prepared.getJSONObject(i);
                if (row.has("error")) throw new IllegalArgumentException("第 " + (i + 1) + " 笔：" + row.getString("error"));
                JSONObject draft = validate(row);
                ContentValues v = new ContentValues();
                String id = draft.optString("id");
                if (!id.matches("[a-zA-Z0-9:-]{1,120}")) id = UUID.randomUUID().toString();
                v.put("id", id);
                String key = draft.optString("sourceImportKey");
                if (!key.isEmpty()) v.put("source_key", key);
                v.put("day", draft.getString("day"));
                v.put("kind", draft.getString("flowType"));
                v.put("title", draft.getString("name"));
                v.put("note", draft.getString("description"));
                v.put("category", draft.getString("industryType"));
                v.put("payment", draft.getString("payType"));
                v.put("currency", draft.getString("currency"));
                v.put("original_amount", draft.getString("originalMoney"));
                BigDecimal money = new BigDecimal(text(row, "money", 40)).setScale(2, RoundingMode.HALF_UP);
                validateCny(money);
                v.put("cny_cents", money.movePointRight(2).longValueExact());
                v.put("rate", decimal(text(row, "fxRate", 40), 12).toPlainString());
                String rateDay = date(row.optString("fxDate"));
                if (rateDay.compareTo(draft.getString("day")) > 0) throw new IllegalArgumentException("汇率日期晚于交易日期");
                v.put("rate_day", rateDay);
                v.put("rate_source", text(row, "fxSource", 40));
                if (updateExisting && db.update("flows", v, "id = ?", new String[]{id}) > 0) {
                    written++;
                } else if (db.insertWithOnConflict("flows", null, v, SQLiteDatabase.CONFLICT_IGNORE) != -1) {
                    written++;
                }
            }
            db.setTransactionSuccessful();
            return written;
        } finally {
            db.endTransaction();
        }
    }

    void remove(String id) {
        getWritableDatabase().delete("flows", "id = ?", new String[]{id});
    }

    byte[] backup() throws Exception {
        JSONObject envelope = new JSONObject().put("format", "cashbook.ledger").put("schemaVersion", 1)
                .put("exportedAt", Instant.now().toString()).put("flows", queryRows(null, null, null));
        return envelope.toString().getBytes(StandardCharsets.UTF_8);
    }

    int restore(byte[] bytes) throws Exception {
        String text = new String(bytes, StandardCharsets.UTF_8).replaceFirst("^\\uFEFF", "").trim();
        JSONArray rows;
        if (text.startsWith("[")) {
            rows = new JSONArray(text);
        } else {
            JSONObject envelope = new JSONObject(text);
            if (!"cashbook.ledger".equals(envelope.optString("format")) || envelope.optInt("schemaVersion") != 1) {
                throw new IllegalArgumentException("不支持这个账本备份版本");
            }
            rows = envelope.getJSONArray("flows");
        }
        if (rows.length() == 0) return 0;
        JSONArray ready = new JSONArray();
        for (int index = 0; index < rows.length(); index++) {
            JSONObject row = rows.getJSONObject(index);
            try {
                String day = date(row.getString("day"));
                if (text(row, "name", 100).isEmpty()) row.put("name", "未命名流水");
                if (text(row, "flowType", 10).isEmpty()) row.put("flowType", "不计收支");
                if (text(row, "currency", 4).isEmpty()) {
                    row.put("currency", "CNY").put("originalMoney", row.get("money")).put("fxRate", "1")
                            .put("fxDate", day).put("fxSource", "CNY");
                }
                String id = row.optString("id");
                if (!(row.opt("id") instanceof String) || !id.matches("[a-zA-Z0-9:-]{1,120}")) {
                    String identity = row.optString("bookId") + ":" + id + ":" + row.toString() + ":" + index;
                    row.put("id", UUID.nameUUIDFromBytes(identity.getBytes(StandardCharsets.UTF_8)).toString());
                }
                ready.put(row);
            } catch (Exception e) {
                throw new IllegalArgumentException("备份第 " + (index + 1) + " 笔流水格式有误");
            }
        }
        // Backups list the newest record first. Recreate its original row order within each date.
        JSONArray ordered = new JSONArray();
        for (int i = ready.length() - 1; i >= 0; i--) ordered.put(ready.getJSONObject(i));
        return save(ordered, false);
    }

    static JSONObject validate(JSONObject draft) throws Exception {
        String day = date(text(draft, "day", 12));
        String kind = text(draft, "flowType", 10);
        String title = text(draft, "name", 100);
        if (title.isEmpty()) throw new IllegalArgumentException("请填写交易名称");
        if (!"收入".equals(kind) && !"支出".equals(kind) && !"不计收支".equals(kind)) {
            throw new IllegalArgumentException("请选择收支类型");
        }
        String currency = text(draft, "currency", 5).toUpperCase(Locale.ROOT);
        if (!currency.matches("[A-Z]{3}") || "XXX".equals(currency) || "XTS".equals(currency)) {
            throw new IllegalArgumentException("请填写三位币种代码");
        }
        BigDecimal original = amount(text(draft, "originalMoney", 40), 6);
        if (original.compareTo(new BigDecimal("1000000000")) > 0) throw new IllegalArgumentException("原金额超出范围");
        return new JSONObject().put("id", text(draft, "id", 120)).put("sourceImportKey", text(draft, "sourceImportKey", 120))
                .put("day", day).put("flowType", kind).put("name", title).put("originalMoney", original)
                .put("currency", currency).put("description", text(draft, "description", 300))
                .put("industryType", text(draft, "industryType", 60)).put("payType", text(draft, "payType", 60));
    }

    static String text(JSONObject object, String key, int max) {
        if (object == null || object.isNull(key)) return "";
        Object raw = object.opt(key);
        String value = raw instanceof Number
                ? new BigDecimal(raw.toString()).toPlainString()
                : object.optString(key).replace(String.valueOf((char) 0), "").trim();
        return value.substring(0, Math.min(max, value.length()));
    }

    static BigDecimal decimal(String value, int fractional) {
        BigDecimal result = amount(value, fractional);
        if (result.signum() == 0) throw new IllegalArgumentException("汇率必须大于零");
        return result;
    }

    private static BigDecimal amount(String value, int fractional) {
        try {
            if (!value.matches("\\d{1,12}(?:\\.\\d{1," + fractional + "})?")) throw new NumberFormatException();
            return new BigDecimal(value);
        } catch (NumberFormatException error) {
            throw new IllegalArgumentException("请填写有效的金额或汇率");
        }
    }

    private static String date(String value) {
        if (value.matches("\\d{4}-\\d{2}-\\d{2}") && value.compareTo("1900-01-01") >= 0) {
            try {
                return LocalDate.parse(value).toString();
            } catch (java.time.DateTimeException ignored) {
                // Report the same date validation message for every invalid value.
            }
        }
        throw new IllegalArgumentException("请填写有效的交易日期");
    }

    private static void validateCny(BigDecimal money) {
        if (money.signum() < 0 || money.compareTo(new BigDecimal("1000000000000")) > 0) {
            throw new IllegalArgumentException("折合人民币的金额超出范围");
        }
    }
}
