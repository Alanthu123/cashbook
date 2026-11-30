package io.github.alanthu123.cashbook;

import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.webkit.URLUtil;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.UUID;
import org.json.JSONObject;

final class LedgerDownload {
    private static final int MAX_EXPORT_BYTES = 32 * 1024 * 1024;
    private static final int MAX_ENCODED_CHUNK = 64 * 1024;
    private final ServerActivity activity;
    private final WebView web;
    private final ServerAddress address;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable timeout = () -> fail("保存超时，请重试。");
    private WebMessagePort receiver;
    private byte[] pendingSave;

    LedgerDownload(ServerActivity activity, WebView web, ServerAddress address) {
        this.activity = activity;
        this.web = web;
        this.address = address;
    }

    void start(String url, String userAgent, String disposition, String mimeType, long size) {
        if (!address.matchesOrigin(web.getUrl())) return;
        if (!url.startsWith("blob:")) {
            activity.openBrowser(Uri.parse(url));
            return;
        }
        if (!address.matchesOrigin(url.substring(5)) || receiver != null || pendingSave != null) return;
        String fallbackName = displayName(URLUtil.guessFileName(url, disposition, mimeType));
        String mime = mimeType == null || mimeType.isEmpty() ? "application/octet-stream" : mimeType;
        String token = UUID.randomUUID().toString();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        WebMessagePort[] ports = web.createWebMessageChannel();
        receiver = ports[0];
        receiver.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            private String fileName = fallbackName;

            @Override
            public void onMessage(WebMessagePort port, WebMessage message) {
                if (receiver != port) return;
                String data = message.getData();
                if ("done".equals(data)) {
                    closePort();
                    pendingSave = bytes.toByteArray();
                    Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .setType(mime)
                            .putExtra(Intent.EXTRA_TITLE, fileName);
                    try {
                        activity.startActivityForResult(save, ServerActivity.SAVE_EXPORT);
                    } catch (android.content.ActivityNotFoundException error) {
                        fail("找不到用于保存备份的应用。");
                    }
                    return;
                }
                if (data == null || data.length() > MAX_ENCODED_CHUNK || data.startsWith("error:")) {
                    fail("无法保存文件，应用内支持保存 32 MB 以内的导出文件。");
                    return;
                }
                if (data.startsWith("name:")) {
                    fileName = displayName(data.substring(5));
                    return;
                }
                try {
                    byte[] chunk = Base64.decode(data, Base64.DEFAULT);
                    if (bytes.size() + chunk.length > MAX_EXPORT_BYTES) throw new IllegalArgumentException();
                    bytes.write(chunk, 0, chunk.length);
                } catch (IllegalArgumentException error) {
                    fail("导出文件读取失败。");
                }
            }
        });
        String script = "(() => {"
                + "const token=" + JSONObject.quote(token) + ";"
                + "const url=" + JSONObject.quote(url) + ";"
                + "const listener=async event=>{"
                + " if(event.data!==token||!event.ports[0])return;"
                + " window.removeEventListener('message',listener);const port=event.ports[0];"
                + " try {const link=Array.from(document.querySelectorAll('a[download]')).find(a=>a.href===url);"
                + " if(link&&link.download)port.postMessage('name:'+link.download.slice(0,200));"
                + " const response=await fetch(url);if(!response.ok)throw Error();"
                + " const file=await response.blob();if(file.size>" + MAX_EXPORT_BYTES + ")throw Error();"
                + " for(let start=0;start<file.size;start+=32768){"
                + " const chunk=new Uint8Array(await file.slice(start,start+32768).arrayBuffer());"
                + " port.postMessage(btoa(String.fromCharCode(...chunk)));}"
                + " port.postMessage('done');}catch(error){port.postMessage('error:read');}finally{port.close();}};"
                + "window.addEventListener('message',listener);"
                + "setTimeout(()=>window.removeEventListener('message',listener),60000);return true;})()";
        handler.postDelayed(timeout, 60000);
        web.evaluateJavascript(script, value -> {
            if (receiver != ports[0] || !"true".equals(value) || !address.matchesOrigin(web.getUrl())) {
                ports[1].close();
                if (receiver == ports[0]) fail("无法读取导出文件，请重试。");
                return;
            }
            web.postWebMessage(new WebMessage(token, new WebMessagePort[]{ports[1]}), Uri.parse(address.origin));
        });
    }

    void finish(Uri uri) {
        byte[] bytes = pendingSave;
        pendingSave = null;
        if (bytes == null || uri == null || !"content".equals(uri.getScheme())) return;
        new Thread(() -> {
            try (OutputStream out = activity.getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new IOException("Cannot open export destination");
                out.write(bytes);
                activity.runOnUiThread(() -> activity.toast("文件已保存"));
            } catch (IOException | SecurityException error) {
                activity.runOnUiThread(() -> activity.toast("无法写入所选位置。"));
            }
        }, "cashbook-save-export").start();
    }

    void close() {
        closePort();
        pendingSave = null;
    }

    private void closePort() {
        handler.removeCallbacks(timeout);
        if (receiver != null) receiver.close();
        receiver = null;
    }

    private static String displayName(String name) {
        String result = name.replaceAll("[/\\\\\\p{Cntrl}]", "_").trim();
        return result.isEmpty() || result.equals(".") || result.equals("..") ? "cashbook-export" : result;
    }

    private void fail(String message) {
        close();
        activity.toast(message);
    }
}
