package io.github.alanthu123.cashbook;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.KeyguardManager;
import android.app.StatusBarManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.service.quicksettings.TileService;
import android.widget.Toast;
import java.util.Collections;
import org.json.JSONObject;

final class QuickAccess {
    private static final String SHORTCUT = "cashbook-quick-receipt";
    static final String ACTION = "io.github.alanthu123.cashbook.daily.RECEIPT";
    private static String next = "", token = "";

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("quick_receipts", Context.MODE_PRIVATE);
    }

    static boolean supported() { return Build.VERSION.SDK_INT >= 30; }
    static boolean enabled(Context c) { return supported() && prefs(c).getBoolean("enabled", false); }
    static int seconds(Context c) { return prefs(c).getInt("seconds", 5) == 3 ? 3 : 5; }
    static boolean connected() { return supported() && ReceiptService.connected(); }

    static boolean unlocked(Context c) {
        PowerManager power = c.getSystemService(PowerManager.class);
        KeyguardManager lock = c.getSystemService(KeyguardManager.class);
        return power != null && lock != null && power.isInteractive() && !lock.isKeyguardLocked();
    }

    // Android's list of *bound* services can be empty after a cold start.
    // Inspect only our component in the user-selected list. Never modify it.
    static String systemSwitch(Context c) {
        if (!supported()) return "off";
        try {
            String selected = Settings.Secure.getString(c.getContentResolver(),
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
            if (selected != null) {
                for (String name : selected.split(":")) {
                    if (ReceiptMode.matches(c, ComponentName.unflattenFromString(name))) return "on";
                }
            }
            return ReceiptService.bound() && selected == null ? "unknown" : "off";
        } catch (RuntimeException unavailable) {
            return "unknown";
        }
    }

    static void connectionChanged(Context c, boolean connected) {
        if (enabled(c)) prefs(c).edit().putLong(connected ? "lastConnected" : "lastDetached",
                System.currentTimeMillis()).apply();
        MainActivity.receiptStatusChanged();
        refreshTile(c);
    }

    private static void refreshTile(Context c) {
        try { TileService.requestListeningState(c, new ComponentName(c, ReceiptTile.class)); }
        catch (RuntimeException ignored) { /* OEM tile manager may not be available. */ }
    }

    private static ComponentName launcher(Context c) {
        return new ComponentName(c, ReceiptKeyActivity.class);
    }

    static JSONObject state(Context c) throws Exception {
        boolean ready = enabled(c);
        JSONObject info = new JSONObject().put("supported", supported()).put("enabled", ready)
                .put("connected", connected()).put("seconds", seconds(c))
                .put("canAddTile", Build.VERSION.SDK_INT >= 33)
                .put("showKey", c.getPackageManager().getComponentEnabledSetting(launcher(c)) ==
                        PackageManager.COMPONENT_ENABLED_STATE_ENABLED);
        if (ready) {
            info.put("systemSwitch", systemSwitch(c))
                    .put("independent", ReceiptMode.independent(c))
                    .put("lastConnected", prefs(c).getLong("lastConnected", 0))
                    .put("lastDetached", prefs(c).getLong("lastDetached", 0));
            // Honor's startup manager is independent. Report only what Android exposes.
            try {
                ActivityManager activity = c.getSystemService(ActivityManager.class);
                if (activity != null) info.put("restricted", activity.isBackgroundRestricted());
                PowerManager power = c.getSystemService(PowerManager.class);
                if (power != null) info.put("exempt", power.isIgnoringBatteryOptimizations(c.getPackageName()))
                        .put("saving", power.isPowerSaveMode());
            } catch (RuntimeException unavailable) { /* Keep unavailable checks unknown. */ }
        }
        return info;
    }

    static void configure(Activity c, boolean enable) {
        if (!supported()) throw new IllegalArgumentException("系统截图需要 Android 11 或以上版本");
        if (enable && !new ApiKeyVault(c).hasKey()) throw new IllegalArgumentException("请先在设置中保存 DeepSeek 密钥");
        prefs(c).edit().putBoolean("enabled", enable).apply();
        if (!enable) {
            TemporaryReceiptActivity.turnOff();
            ReceiptService.turnOff();
            setLauncher(c, false);
        }
        ShortcutManager shortcuts = c.getSystemService(ShortcutManager.class);
        if (shortcuts != null) {
            try {
                if (enable) {
                    ShortcutInfo shortcut = new ShortcutInfo.Builder(c, SHORTCUT).setShortLabel("截图记账")
                            .setLongLabel("识别当前页面的收支").setIcon(Icon.createWithResource(c, R.drawable.cashbook_logo))
                            .setActivity(new ComponentName(c, MainActivity.class))
                            .setIntent(trigger(c)).build();
                    shortcuts.enableShortcuts(Collections.singletonList(SHORTCUT));
                    shortcuts.addDynamicShortcuts(Collections.singletonList(shortcut));
                } else {
                    shortcuts.removeDynamicShortcuts(Collections.singletonList(SHORTCUT));
                    shortcuts.disableShortcuts(Collections.singletonList(SHORTCUT));
                }
            } catch (RuntimeException ignored) {
                // Some launchers disallow dynamic shortcuts. Tiles and the accessibility button remain independent.
            }
        }
        refreshTile(c);
    }

    static void setLauncher(Context c, boolean show) {
        if (show && !enabled(c)) throw new IllegalArgumentException("请先启用截图记账");
        c.getPackageManager().setComponentEnabledSetting(launcher(c),
                show ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED : PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                PackageManager.DONT_KILL_APP);
    }

    static void duration(Context c, int seconds) {
        prefs(c).edit().putInt("seconds", seconds == 3 ? 3 : 5).apply();
    }

    static void accessibility(Activity c) {
        try { c.startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)); }
        catch (RuntimeException missing) { throw new IllegalArgumentException("请在系统设置中搜索「无障碍」"); }
    }

    static void backgroundSettings(Activity c, boolean batteryList) {
        if (batteryList) {
            try {
                c.startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                return;
            } catch (RuntimeException unavailable) { /* Fall back to the per-app page. */ }
        }
        try {
            c.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", c.getPackageName(), null)));
        } catch (RuntimeException missing) {
            throw new IllegalArgumentException("请在手机设置中搜索「应用启动管理」或「电池优化」");
        }
    }

    static void addTile(Activity c) {
        if (Build.VERSION.SDK_INT >= 33) {
            c.getSystemService(StatusBarManager.class).requestAddTileService(
                    new ComponentName(c, ReceiptTile.class), "截图记账", Icon.createWithResource(c, R.drawable.ic_receipt),
                    c.getMainExecutor(), result -> {
                        String text = result == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED ||
                                result == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED ?
                                "控制中心已添加「截图记账」" : "可下拉控制中心，点编辑后添加「截图记账」";
                        Toast.makeText(c, text, Toast.LENGTH_LONG).show();
                    });
        }
    }

    // Android launches a dynamic shortcut as its publishing package. The immediate
    // capture activity is deliberately private and accepts no public deep links.
    static Intent trigger(Context c) {
        return new Intent(c, ReceiptTriggerActivity.class).setAction(ACTION)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION |
                        Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS | Intent.FLAG_ACTIVITY_NO_HISTORY);
    }

    static void open(Context c, String type, String id) {
        next = type;
        token = id;
        c.startActivity(new Intent(c, MainActivity.class).addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
    }

    static JSONObject takeRoute() throws Exception {
        JSONObject route = new JSONObject().put("type", next).put("id", token);
        next = token = "";
        return route;
    }

    static boolean hasRoute() { return !next.isEmpty(); }
}
