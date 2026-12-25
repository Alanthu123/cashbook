import Foundation
import CryptoKit
import JavaScriptCore
import ImageIO
import UniformTypeIdentifiers

/// Runs only bundled source code. Inputs are passed as function arguments.
/// JavaScriptCore supplies the same decimal, duplicate, review and cost rules
/// as the WebView without starting or resuming a UI scene.
private final class ReceiptRules {
    private let context: JSContext

    init() throws {
        guard let context = JSContext() else { throw BookError("无法启动本机记账规则") }
        self.context = context
        let randomID: @convention(block) () -> String = {
            UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "")
        }
        context.setObject(randomID, forKeyedSubscript: "newReceiptID" as NSString)
        // The ledger requests 16 bytes when assigning a new local identifier.
        context.evaluateScript("""
        const window = {};
        const crypto = { getRandomValues(bytes) {
          if (bytes.length !== 16) throw new Error("Unexpected ID length");
          const id = newReceiptID();
          for (let i = 0; i < 16; i++) bytes[i] = parseInt(id.slice(i*2, i*2+2), 16);
          return bytes;
        }};
        """)
        for name in ["ledger", "receipts", "api", "prompts", "BackgroundReceipt"] {
            guard let url = Bundle.main.url(forResource: name, withExtension: "js", subdirectory: "Web") else {
                throw BookError("记账组件不完整，请更新 Cashbook")
            }
            context.evaluateScript(try String(contentsOf: url, encoding: .utf8))
            guard context.exception == nil else { throw BookError("记账组件加载失败，请更新 Cashbook") }
        }
    }

    func call(_ method: String, _ args: [Any]) throws -> [String: Any] {
        guard let functions = context.evaluateScript("BackgroundReceipt"),
              let result = functions.invokeMethod(method, withArguments: args),
              context.exception == nil, let object = result.toDictionary() as? [String: Any] else {
            throw BookError("本机账本或识别结果无法读取，未入账。请在 Cashbook 中核对。")
        }
        return object
    }
}

struct ReceiptResult: Sendable {
    let type: String
    var id = ""
    var direction = ""
    var amount = ""
    var reason = ""

    init(_ object: [String: Any]) throws {
        guard let type = object["type"] as? String, ["edit","review","manual","invalid","disabled"].contains(type) else {
            throw BookError("没有有效的记账结果")
        }
        self.type = type
        id = object["id"] as? String ?? ""
        direction = object["flowType"] as? String ?? ""
        amount = object["amount"] as? String ?? ""
        reason = object["caption"] as? String ?? ""
        if ["review","edit"].contains(type) && !Self.validID(id) { throw BookError("流水编号无效") }
        if type == "edit" && (!["支出","收入"].contains(direction) || Double(amount) == nil) {
            throw BookError("流水金额无效")
        }
    }

    init(status: String, reason: String) {
        self.type = status
        self.reason = reason
    }

    static func validID(_ id: String) -> Bool {
        id.range(of: "^[a-f0-9]{32}$", options: .regularExpression) != nil
    }

    func text(showAmount: Bool) -> String {
        switch type {
        case "edit": return showAmount ? "已记\(direction) ¥\(amount)" : "已记一笔\(direction)"
        case "review": return "待核对 · 尚未入账"
        case "manual": return "未识别到已完成的交易"
        case "invalid": return "识别结果不完整，未入账"
        case "disabled": return "后台记账已关闭，未入账"
        default: return reason
        }
    }
}

/// The actor serializes one-shot background captures. Its network suspension
/// never locks out editing. Check the latest ledger again before saving.
actor ReceiptEngine {
    static let shared = ReceiptEngine()
    private var running = false
    private let files = LocalFiles.shared
    private let client = DeepSeekClient()

    private func makeBody(_ rules: ReceiptRules, choices: [String], payload: ScreenshotPayload) throws -> [String: Any] {
        var body = try rules.call("body", [choices])
        guard var messages = body["messages"] as? [[String: Any]], messages.count == 2,
              var parts = messages[1]["content"] as? [[String: Any]], parts.count == 2 else {
            throw BookError("截图记账请求不完整")
        }
        let (data, mime) = try payload.forRecognition()
        parts[1]["image_url"] = ["detail": "high", "url": "data:\(mime);base64," + data.base64EncodedString()]
        messages[1]["content"] = parts
        body["messages"] = messages
        return body
    }

    private func send(_ body: [String: Any]) async throws -> [String: Any] {
        #if DEBUG && targetEnvironment(simulator)
        if await Smoke.enabled {
            return try await Smoke.backgroundResponse(body)
        }
        #endif
        guard let response = try await client.send(path: "/chat/completions", json: body, audio: nil,
                                                   background: true) as? [String: Any] else {
            throw BookError("识别结果有误，请重试")
        }
        return response
    }

    func book(_ payload: ScreenshotPayload, confirmOnce: () async throws -> Void) async throws -> ReceiptResult {
        guard !running else { throw BookError("正在识别上一张截图，请勿重复触发") }
        running = true
        defer { running = false }
        try Task.checkCancellation()
        let hash = SHA256.hash(data: payload.data).map { String(format: "%02x", $0) }.joined()
        let rules = try ReceiptRules()
        let start = try await files.snapshot()
        let encoded = start["value"] ?? ""
        var begin = try rules.call("begin", [encoded, hash])
        let once = begin["disabled"] as? Bool == true
        if once {
            guard try Vault.exists() else { throw BookError("未发送。请在 Cashbook 设置中先保存 DeepSeek 密钥。") }
            try await confirmOnce()
            try Task.checkCancellation()
            begin = try rules.call("begin", [encoded, hash, true])
        }
        guard let activation = begin["activation"] as? String, let choices = begin["choices"] as? [String] else {
            throw BookError("请先打开 Cashbook → 截图记账，开启后台记账。本次未发送。")
        }
        if let prior = begin["prior"] as? [String: Any] { return try ReceiptResult(prior) }
        guard try Vault.exists() else { throw BookError("请先在 Cashbook 设置里填写 DeepSeek 密钥") }
        let body = try makeBody(rules, choices: choices, payload: payload)
        let check = try await files.snapshot(start["revision"] ?? "")
        if let newer = check["value"] {
            let latest = try rules.call("begin", [newer, hash, once])
            guard latest["activation"] as? String == activation else { throw BookError("设置已改变，本次截图未发送") }
            if let prior = latest["prior"] as? [String: Any] { return try ReceiptResult(prior) }
        }
        try Task.checkCancellation()
        guard await !ReceiptAlerts.shared.testing else { throw BookError("测试中，本次截图未发送。") }
        let started = Date()
        let answer = try await send(body)
        try Task.checkCancellation()
        let calendar = Calendar(identifier: .gregorian)
        let fields = calendar.dateComponents([.year, .month, .day], from: started)
        let today = String(format: "%04d-%02d-%02d", fields.year!, fields.month!, fields.day!)
        let decoded = try rules.call("decode", [answer, choices, hash, today, started.timeIntervalSince1970 * 1000])
        for _ in 0..<5 {
            try Task.checkCancellation()
            let latest = try await files.snapshot()
            guard let encoded = latest["value"], let revision = latest["revision"] else { break }
            let result = try rules.call("finish", [encoded, activation, decoded])
            guard let output = result["outcome"] as? [String: Any], let updated = result["value"] as? String else { break }
            let outcome = try ReceiptResult(output)
            if !(try await files.save(updated, expected: revision)).isEmpty {
                return outcome
            }
        }
        throw BookError("账本正忙，本次未保存，请打开 Cashbook 查看")
    }
}

extension ScreenshotPayload {
    /// Fast path for screenshots. Bound memory for large files, avoid passing
    /// HEIF to a service that expects JPEG or PNG, and never create a temp file.
    func forRecognition() throws -> (Data, String) {
        if ["image/jpeg", "image/png", "image/webp"].contains(type), data.count <= 3 * 1024 * 1024 {
            return (data, type)
        }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 2560
        ]
        let output = NSMutableData()
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let thumb = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              let writer = CGImageDestinationCreateWithData(output, UTType.jpeg.identifier as CFString, 1, nil) else {
            throw BookError("无法读取这张截图，请用前台记账")
        }
        CGImageDestinationAddImage(writer, thumb, [kCGImageDestinationLossyCompressionQuality: 0.92] as CFDictionary)
        guard CGImageDestinationFinalize(writer), output.length <= 6 * 1024 * 1024 else {
            throw BookError("截图太大，请裁剪后再导入")
        }
        return (output as Data, "image/jpeg")
    }
}
