package io.github.alanthu123.cashbook;

import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import java.util.Arrays;

/** Selects which component is offered for manual authorization. Does not grant access. */
final class ReceiptMode {
    private static final int DEFAULT = PackageManager.COMPONENT_ENABLED_STATE_DEFAULT;
    private static final int ENABLED = PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    private static final int DISABLED = PackageManager.COMPONENT_ENABLED_STATE_DISABLED;
    private static final int KEEP_RUNNING = PackageManager.DONT_KILL_APP;

    private static ComponentName name(Context c, boolean independent) {
        return new ComponentName(c, independent ? IndependentReceiptService.class : ReceiptService.class);
    }

    static boolean matches(Context c, ComponentName service) {
        return name(c, false).equals(service) || name(c, true).equals(service);
    }

    static boolean independent(Context c) {
        return c.getPackageManager().getComponentEnabledSetting(name(c, true)) == ENABLED;
    }

    static void select(Context c, boolean independent) {
        if (!QuickAccess.enabled(c) || !QuickAccess.unlocked(c) || !MainActivity.visible()) {
            throw new IllegalArgumentException("请先启用截图记账");
        }
        // Never replace a running, selected or unreadable service. Switching
        // shortcuts must not discard an existing accessibility authorization.
        if (ReceiptService.bound() || !"off".equals(QuickAccess.systemSwitch(c))) {
            throw new IllegalArgumentException("请先在无障碍设置中手动关闭原服务，再切换模式");
        }
        PackageManager pm = c.getPackageManager();
        ComponentName original = name(c, false), separate = name(c, true);
        int oldOriginal = pm.getComponentEnabledSetting(original);
        int oldSeparate = pm.getComponentEnabledSetting(separate);
        int nextOriginal = independent ? DISABLED : DEFAULT;
        int nextSeparate = independent ? ENABLED : DEFAULT;
        if (oldOriginal == nextOriginal && oldSeparate == nextSeparate) return;
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                pm.setComponentEnabledSettings(Arrays.asList(
                        new PackageManager.ComponentEnabledSetting(original, nextOriginal, KEEP_RUNNING),
                        new PackageManager.ComponentEnabledSetting(separate, nextSeparate, KEEP_RUNNING)));
            } else {
                // Android 11/12 have no batch API. Enable the replacement first.
                if (independent) {
                    pm.setComponentEnabledSetting(separate, nextSeparate, KEEP_RUNNING);
                    pm.setComponentEnabledSetting(original, nextOriginal, KEEP_RUNNING);
                } else {
                    pm.setComponentEnabledSetting(original, nextOriginal, KEEP_RUNNING);
                    pm.setComponentEnabledSetting(separate, nextSeparate, KEEP_RUNNING);
                }
            }
        } catch (RuntimeException unsupported) {
            if (Build.VERSION.SDK_INT < 33) {
                try {
                    pm.setComponentEnabledSetting(original, oldOriginal, KEEP_RUNNING);
                    pm.setComponentEnabledSetting(separate, oldSeparate, KEEP_RUNNING);
                } catch (RuntimeException ignored) { /* System disallows component changes. */ }
            }
            throw new IllegalArgumentException("系统暂时无法切换模式，仍可使用临时截图");
        }
    }
}
