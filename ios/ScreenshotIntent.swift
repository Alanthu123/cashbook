import AppIntents
import Foundation
import ImageIO
import UniformTypeIdentifiers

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
        try await ScreenshotInbox.shared.offer(payload)
        return .result()
    }
}

/// The system Shortcuts action supplies a single image before Cashbook runs.
/// It runs in this app's process, without foregrounding the app. The returned
/// text can also be used by a shortcut's Show Result action if banners are off.
struct BackgroundBookIntent: AppIntent {
    static var title: LocalizedStringResource = "用 Cashbook 后台记账"
    static var description = IntentDescription("在当前页面处理一张截屏。开启后台记账后，将图片交给已配置的 DeepSeek，结果可通过本机横幅查看。")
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
            result = try await ReceiptEngine.shared.book(payload)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            try Task.checkCancellation()
            let reason = (error as? BookError)?.message ?? "截图未保存，请检查账本和存储空间"
            result = ReceiptResult(status: "error", reason: reason)
        }
        let text = await ReceiptAlerts.shared.finish(result)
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
    private var expires: TimeInterval = 0

    func offer(_ payload: ScreenshotPayload) throws {
        let now = Date.timeIntervalSinceReferenceDate
        guard pending == nil || now >= expires else { throw BookError("上一张截图还在传送，请稍后重试。") }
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
        return ["image": pending.data.base64EncodedString(), "type": pending.type]
    }

    func clear() {
        pending = nil
        expires = 0
    }
}
