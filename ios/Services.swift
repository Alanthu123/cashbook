import Foundation
import Security

// The app target also hosts the App Intent. Every ledger writer shares this
// actor, even if no scene exists yet. A stale WebView must never replace a
// version committed while the device was displaying another application.
actor LocalFiles {
    static let shared = LocalFiles()
    private init() {}
    private var revision = UUID().uuidString
    private func url() throws -> URL {
        let folder = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                                 appropriateFor: nil, create: true)
        return folder.appendingPathComponent("ledger-v1.json")
    }

    private func read() throws -> String {
        let path = try url()
        do { return try String(contentsOf: path, encoding: .utf8) }
        catch CocoaError.fileReadNoSuchFile { return "" }
        catch { throw BookError("无法读取本机账本，请先解锁设备并重新打开。") }
    }

    func snapshot(_ known: String = "") throws -> [String: String] {
        if known == revision { return ["revision": revision] }
        return ["revision": revision, "value": try read()]
    }

    func save(_ value: String, expected: String) throws -> String {
        guard expected == revision else { return "" }
        guard let parsed = try JSONSerialization.jsonObject(with: Data(value.utf8)) as? [String: Any],
              parsed["version"] as? Int == 1, parsed["flows"] is [Any], parsed["categories"] is [Any],
              parsed["usage"] is [Any], parsed["rates"] is [String: Any] else {
            throw BookError("账本格式有误，未写入文件")
        }
        try Task.checkCancellation()
        try Data(value.utf8).write(to: url(), options: [.atomic, .completeFileProtection])
        revision = UUID().uuidString
        return revision
    }
}

enum Vault {
    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: Bundle.main.bundleIdentifier!,
         kSecAttrAccount as String: "DeepSeek"]
    }

    static func exists() throws -> Bool {
        let code = SecItemCopyMatching(query as CFDictionary, nil)
        if code == errSecItemNotFound { return false }
        guard code == errSecSuccess else { throw BookError("请先解锁手机再访问钥匙串") }
        return true
    }

    static func read() throws -> String {
        var q = query
        q[kSecReturnData as String] = true
        var value: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &value)
        if status == errSecItemNotFound { throw BookError("请先在设置里填写 DeepSeek API 密钥") }
        guard status == errSecSuccess, let bytes = value as? Data,
              let key = String(data: bytes, encoding: .utf8), !key.isEmpty else {
            throw BookError("钥匙串暂时不可用，请解锁手机后重试。无需重新填写密钥。")
        }
        return key
    }

    static func save(_ key: String) throws {
        guard (1...256).contains(key.utf8.count), key.utf8.allSatisfy({ (33...126).contains($0) }) else {
            throw BookError("请输入有效的 DeepSeek API 密钥")
        }
        let fields: [String: Any] = [kSecValueData as String: Data(key.utf8),
             kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        // Preserve the existing service/account on upgrades. Never delete first.
        var status = SecItemUpdate(query as CFDictionary, fields as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(query.merging(fields, uniquingKeysWith: { _, new in new }) as CFDictionary, nil)
            if status == errSecDuplicateItem {
                status = SecItemUpdate(query as CFDictionary, fields as CFDictionary)
            }
        }
        guard status == errSecSuccess else { throw BookError("密钥未能保存到钥匙串，请解锁后重试") }
        guard try read() == key else { throw BookError("未能验证已保存的密钥，请重试") }
    }

    static func clear() throws {
        let code = SecItemDelete(query as CFDictionary)
        guard code == errSecSuccess || code == errSecItemNotFound else { throw BookError("密钥未能移除") }
    }
}

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

final class DeepSeekClient {
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.httpShouldSetCookies = false
        config.timeoutIntervalForRequest = 65
        config.timeoutIntervalForResource = 90
        return URLSession(configuration: config, delegate: NoRedirects(), delegateQueue: nil)
    }()

    func send(path: String, json: Any?, audio: Data?, background: Bool = false) async throws -> Any {
        guard ["/user/balance", "/chat/completions", "/v1/tools/asr", "/v1/tools/tts", "/v1/tools/fetch"].contains(path),
              let url = URL(string: "https://api.deepseek.com" + path) else { throw BookError("此接口不可用") }
        var request = URLRequest(url: url)
        if background { request.timeoutInterval = 18 }
        request.setValue("Bearer " + (try Vault.read()), forHTTPHeaderField: "Authorization")
        if path == "/v1/tools/asr" {
            guard let audio else { throw BookError("录音已停止，请重新录音") }
            let boundary = "Cashbook-" + UUID().uuidString
            let header = "--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"speech.wav\"\r\n" +
                         "Content-Type: audio/wav\r\n\r\n"
            var data = Data(header.utf8)
            data.append(audio)
            data.append(Data("\r\n--\(boundary)--\r\n".utf8))
            request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
            request.httpBody = data
            request.httpMethod = "POST"
        } else if path != "/user/balance" {
            guard let body = json as? [String: Any] else { throw BookError("请求格式有误") }
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            request.httpMethod = "POST"
        }
        let (data, response): (Data, URLResponse)
        do { (data, response) = try await session.data(for: request) }
        catch let error as URLError where error.code == .timedOut {
            throw BookError("识别超时，尚未入账。请检查网络或使用前台记账。")
        } catch { throw BookError("无法连接 DeepSeek，请检查网络并重试") }
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200...299).contains(code) else {
            let errors = [401: "密钥无效或已过期", 402: "账户余额不足", 403: "没有接口权限", 429: "请求过于频繁，请稍后重试"]
            throw BookError("DeepSeek " + (errors[code] ?? "请求失败（\(code)）"))
        }
        guard data.count < 8 * 1024 * 1024 else { throw BookError("接口返回的数据过大") }
        if path == "/v1/tools/tts" { return data.base64EncodedString() }
        guard let result = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw BookError("DeepSeek 没有返回有效数据")
        }
        return result
    }
}
