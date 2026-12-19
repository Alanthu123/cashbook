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
        if let url = screenshot.fileURL,
           let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize,
           size > ScreenshotPayload.limit {
            throw BookError("截图超过 10 MB，请裁剪后使用图片导入。")
        }
        let payload = try ScreenshotPayload(screenshot.data)
        try Task.checkCancellation()
        try await ScreenshotInbox.shared.offer(payload)
        return .result()
    }
}

struct ScreenshotPayload: Sendable {
    static let limit = 10 * 1024 * 1024
    let data: Data
    let type: String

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
