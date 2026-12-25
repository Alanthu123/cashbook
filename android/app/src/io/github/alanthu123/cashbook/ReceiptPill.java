package io.github.alanthu123.cashbook;

import android.content.Context;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/** Shown only after a user-initiated capture. No SYSTEM_ALERT_WINDOW permission. */
final class ReceiptPill {
    private final Context context;
    private final WindowManager windows;
    private final Handler main = new Handler(Looper.getMainLooper());
    private View current;

    ReceiptPill(Context context) {
        this.context = context;
        windows = context.getSystemService(WindowManager.class);
    }

    void dismiss() {
        main.removeCallbacksAndMessages(null);
        if (current == null) return;
        current.animate().cancel();
        try { windows.removeViewImmediate(current); } catch (RuntimeException ignored) {}
        current = null;
    }

    private int dp(int n) {
        return Math.round(n * context.getResources().getDisplayMetrics().density);
    }

    private TextView text(String value, int color, int size, boolean strong) {
        TextView line = new TextView(context);
        line.setText(value);
        line.setTextSize(size);
        line.setTextColor(color);
        line.setMaxLines(2);
        line.setMaxWidth(dp(240));
        if (strong) line.setTypeface(Typeface.DEFAULT_BOLD);
        return line;
    }

    void show(String title, String hint, int duration, Runnable action) {
        dismiss();
        LinearLayout panel = new LinearLayout(context);
        panel.setOrientation(LinearLayout.HORIZONTAL);
        panel.setGravity(Gravity.CENTER_VERTICAL);
        panel.setPadding(dp(13), dp(9), dp(16), dp(9));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xff51372b);
        bg.setCornerRadius(dp(32));
        panel.setBackground(bg);
        panel.setElevation(dp(6));
        ImageView logo = new ImageView(context);
        logo.setImageResource(R.drawable.cashbook_logo);
        GradientDrawable badge = new GradientDrawable();
        badge.setColor(0xffffe39d);
        badge.setCornerRadius(dp(9));
        logo.setBackground(badge);
        logo.setClipToOutline(true);
        panel.addView(logo, new LinearLayout.LayoutParams(dp(34), dp(34)));
        LinearLayout labels = new LinearLayout(context);
        labels.setOrientation(LinearLayout.VERTICAL);
        labels.setPadding(dp(9), 0, dp(9), 0);
        labels.addView(text(title, Color.WHITE, 15, true));
        labels.addView(text("Cashbook · " + hint, 0xffffde8e, 12, false));
        panel.addView(labels);
        if (action != null) {
            panel.addView(text("›", 0xffffde8e, 24, false));
            panel.setFilterTouchesWhenObscured(true);
            panel.setContentDescription(title + "，" + hint);
            panel.setOnClickListener(v -> {
                if (current != panel) return;
                dismiss();
                action.run();
            });
        }
        WindowManager.LayoutParams layout = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL |
                        WindowManager.LayoutParams.FLAG_SECURE, PixelFormat.TRANSLUCENT);
        layout.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        int top = 0;
        try {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.view.WindowInsets insets = windows.getCurrentWindowMetrics().getWindowInsets();
                top = insets.getInsetsIgnoringVisibility(android.view.WindowInsets.Type.statusBars() |
                        android.view.WindowInsets.Type.displayCutout()).top;
            }
        } catch (RuntimeException unavailable) { /* Some services don't expose window metrics. */ }
        layout.y = Math.max(dp(34), top + dp(6));
        layout.setTitle("Cashbook Receipt");
        try {
            windows.addView(panel, layout);
            current = panel;
            panel.setAlpha(0f);
            panel.setTranslationY(-dp(10));
            panel.animate().alpha(1f).translationY(0).setDuration(140).start();
            main.postDelayed(this::dismiss, duration);
        } catch (RuntimeException denied) {
            Toast.makeText(context, title + "，请打开 Cashbook 查看", Toast.LENGTH_SHORT).show();
        }
    }
}
