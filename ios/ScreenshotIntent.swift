import AppIntents
import Foundation
import ImageIO
import UniformTypeIdentifiers

private extension AppIntent {
    func askOwner(_ message: IntentDialog) async throws {
        if #available(iOS 18.0, *) {
            try await requestConfirmation(dialog: message)
        } else {
            try await requestConfirmation(result: .result(dialog: message))
        }
    }
}

/// Optional first action. Cancellation stops Shortcuts before Apple's separate
/// Take Screenshot action. It does not grant permission to upload a picture.
struct ConfirmScreenshotIntent: AppIntent {
    static var title: LocalizedStringResource = "Cashbook 截屏前询问"
    static var description = IntentDescription("可选。放在系统「截屏」之前，取消时停止指令。此操作本身不截屏。")
    static var openAppWhenRun: Bool { false }
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }

    func perform() async throws -> some IntentResult {
        try await askOwner("要截取当前页面用于记账吗？请避开密码、验证码或聊天页面。")
        try Task.checkCancellation()
        return .result()
    }
}

/// Shortcuts captures the screen *before* this action opens Cashbook.
/// No custom URL, shared file, pasteboard read or background screen access.
struct BookScreenshotIntent: AppIntent {
    static var title: LocalizedStringResource = "用 Cashbook 记账"
    static var description = IntentDescription("接收「截屏」操作传来的一张图片。开启截图记账后，将截图交给已配置的 DeepSeek 识别。")
    static var openAppWhenRun: Bool { true }
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }

    @Parameter(title: "截图", supportedTypeIdentifiers: ["public.image"],
               inputConnectionBehavior: .connectToPreviousIntentResult)
    var screenshot: IntentFile

    static var parameterSummary: some ParameterSummary {
        Summary("用 Cashbook 记账 \(\.$screenshot)")
    }

    func perform() async throws -> some IntentResult {
        let payload = try ScreenshotPayload(screenshot)
        try Task.checkCancellation()
        try await ReceiptAlerts.shared.foreground(payload)
        return .result()
    }
}

/// The system Shortcuts action supplies a single image before Cashbook runs.
/// It runs in this app's process, without foregrounding the app. The returned
/// text can also be used by a shortcut's Show Result action if banners are off.
struct BackgroundBookIntent: AppIntent {
    static var title: LocalizedStringResource = "用 Cashbook 后台记账"
    static var description = IntentDescription("在当前页面处理一张截屏。未开启自动发送时，逐次询问是否交给 DeepSeek 识别。点通知核对或修改。")
    static var openAppWhenRun: Bool { false }
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }

    @Parameter(title: "截图", supportedTypeIdentifiers: ["public.image"],
               inputConnectionBehavior: .connectToPreviousIntentResult)
    var screenshot: IntentFile

    static var parameterSummary: some ParameterSummary {
        Summary("用 Cashbook 后台记账 \(\.$screenshot)")
    }

    func perform() async throws -> some IntentResult & ReturnsValue<String> {
        let result: ReceiptResult
        do {
            let payload = try ScreenshotPayload(screenshot)
            try Task.checkCancellation()
            if try await ReceiptAlerts.shared.test(payload) {
                return .result(value: "测试成功 · 未上传或入账")
            }
            result = try await ReceiptEngine.shared.book(payload) {
                #if DEBUG && targetEnvironment(simulator)
                if await Smoke.enabled {
                    guard await Smoke.approveOnce else { throw BookError("已取消，本次未发送。") }
                    return
                }
                #endif
                // A declined/unavailable prompt must never be treated as permission.
                do {
                    try await askOwner("仅这一次把刚才的截图和分类发给 DeepSeek 识别并记账吗？图片可能含个人信息，识别会计费。明确单笔自动入账，存疑待核对。")
                } catch { throw CancellationError() }
            }
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            try Task.checkCancellation()
            let reason = (error as? BookError)?.message ?? "截图未保存，请检查账本和存储空间"
            result = ReceiptResult(status: "error", reason: reason)
        }
        let text = try await ReceiptAlerts.shared.finish(result)
        return .result(value: text)
    }
}

struct ScreenshotPayload: Sendable {
    static let limit = 10 * 1024 * 1024
    let data: Data
    let type: String

    init(_ screenshot: IntentFile) throws {
        if let url = screenshot.fileURL,
           let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize,
           size > ScreenshotPayload.limit {
            throw BookError("截图超过 10 MB，请裁剪后使用图片导入。")
        }
        try self.init(screenshot.data)
    }

    init(_ data: Data) throws {
        guard data.count <= Self.limit else { throw BookError("截图超过 10 MB，请裁剪后使用图片导入。") }
        guard !data.isEmpty,
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              CGImageSourceGetCount(source) == 1,
              CGImageSourceGetStatus(source) == .statusComplete,
              let identifier = CGImageSourceGetType(source),
              let mime = UTType(identifier as String)?.preferredMIMEType,
              ["image/png", "image/jpeg", "image/heic", "image/heif", "image/webp"].contains(mime),
              let info = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = info[kCGImagePropertyPixelWidth] as? Int,
              let height = info[kCGImagePropertyPixelHeight] as? Int,
              (1...8192).contains(width), (1...8192).contains(height), width * height <= 24000000 else {
            throw BookError("请把「截屏」操作的单张截图传给 Cashbook。")
        }
        self.data = data
        self.type = mime
    }
}

/// A single-use handoff for warm starts and cold starts. The only consumer is
/// the foreground local WebView, which checks consent and key availability.
/// Drop unused input instead of writing images to application storage.
@MainActor
final class ScreenshotInbox {
    static let shared = ScreenshotInbox()
    var onReady: (() -> Void)?
    private var pending: ScreenshotPayload?
    private var testOnly = false
    private var expires: TimeInterval = 0

    func offer(_ payload: ScreenshotPayload, testOnly: Bool = false) throws {
        let now = Date.timeIntervalSinceReferenceDate
        guard pending == nil || now >= expires else { throw BookError("上一张截图还在传送，请稍后重试。") }
        self.testOnly = testOnly
        pending = payload
        expires = now + 20
        let expiry = expires
        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 20_000_000_000)
            if self?.expires == expiry { self?.clear() }
        }
        onReady?()
    }

    func take(accept: Bool) -> Any {
        defer { clear() }
        guard let pending, Date.timeIntervalSinceReferenceDate < expires else { return NSNull() }
        guard accept else { return ["skipped": true] }
        return ["image": pending.data.base64EncodedString(), "type": pending.type, "testOnly": testOnly]
    }

    func clear() {
        testOnly = false
        pending = nil
        expires = 0
    }
}
