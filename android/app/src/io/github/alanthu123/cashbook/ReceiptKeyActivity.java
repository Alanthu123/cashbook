package io.github.alanthu123.cashbook;

import android.os.Build;
import android.os.Process;

/** Optional launcher entry for OEM keys that can only open an app.
 * Non-system or unidentified callers must get a fresh, unobscured user tap. */
public final class ReceiptKeyActivity extends ReceiptTriggerActivity {
    @Override boolean needsTap() {
        return Build.VERSION.SDK_INT < 35 || getLaunchedFromUid() != Process.SYSTEM_UID;
    }
}
