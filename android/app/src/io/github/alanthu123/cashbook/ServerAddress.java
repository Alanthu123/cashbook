package io.github.alanthu123.cashbook;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

final class ServerAddress {
    final String url;
    final String host;
    final String origin;
    private final String scheme;
    private final int port;

    private ServerAddress(URI address) {
        scheme = address.getScheme().toLowerCase(Locale.ROOT);
        host = address.getHost().toLowerCase(Locale.ROOT);
        port = address.getPort() == defaultPort(scheme) ? -1 : address.getPort();
        origin = scheme + "://" + host + (port == -1 ? "" : ":" + port);
        String path = address.getRawPath();
        url = URI.create(origin + (path.isEmpty() ? "/" : path)).normalize().toASCIIString();
    }

    static ServerAddress parse(String text) {
        String input = text.trim();
        if (input.isEmpty() || input.length() > 2048) {
            throw new IllegalArgumentException("请填写 Cashbook 服务器地址");
        }
        if (!input.contains("://")) input = "https://" + input;
        try {
            URI uri = new URI(input);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (host == null || uri.getRawUserInfo() != null || uri.getRawQuery() != null ||
                    uri.getRawFragment() != null || uri.getPort() == 0 || uri.getPort() > 65535 ||
                    (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme))) {
                throw new IllegalArgumentException("请输入有效的 Cashbook 首页地址");
            }
            if ("http".equalsIgnoreCase(scheme) && !isLocalHost(host)) {
                throw new IllegalArgumentException("公网地址请使用 HTTPS");
            }
            return new ServerAddress(uri);
        } catch (URISyntaxException exception) {
            throw new IllegalArgumentException("服务器地址格式有误");
        }
    }

    boolean matchesOrigin(String candidate) {
        if (candidate == null) return false;
        try {
            URI other = new URI(candidate);
            int effectivePort = other.getPort() == defaultPort(scheme) ? -1 : other.getPort();
            return scheme.equalsIgnoreCase(other.getScheme()) && host.equalsIgnoreCase(other.getHost()) &&
                    other.getUserInfo() == null && port == effectivePort;
        } catch (URISyntaxException exception) {
            return false;
        }
    }

    boolean allowsWebMicrophone() {
        return scheme.equals("https") || isLoopback(host);
    }

    private static int defaultPort(String scheme) {
        return scheme.equals("https") ? 443 : 80;
    }

    private static boolean isLoopback(String host) {
        return host.equalsIgnoreCase("localhost") || host.equals("[::1]") || host.startsWith("127.");
    }

    private static boolean isLocalHost(String host) {
        if (host.equalsIgnoreCase("localhost") || host.equals("[::1]")) return true;
        if (!host.matches("\\d{1,3}(?:\\.\\d{1,3}){3}")) return false;
        String[] parts = host.split("\\.");
        int first = Integer.parseInt(parts[0]);
        int second = Integer.parseInt(parts[1]);
        for (String part : parts) {
            if (Integer.parseInt(part) > 255 || (part.length() > 1 && part.startsWith("0"))) return false;
        }
        return first == 127 || first == 10 || (first == 192 && second == 168) ||
                (first == 172 && second >= 16 && second <= 31);
    }
}
