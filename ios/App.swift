import UIKit
import WebKit
import UserNotifications
import CryptoKit
import UniformTypeIdentifiers

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        ReceiptAlerts.shared.install()
        return true
    }

    func application(_ application: UIApplication,
                     configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Cashbook", sessionRole: session.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let cover = UIView()
    private let root = BookController()

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = root
        window.makeKeyAndVisible()
        self.window = window
        if let response = options.notificationResponse,
           response.actionIdentifier == UNNotificationDefaultActionIdentifier {
            ReceiptAlerts.shared.receive(response.notification.request.content.userInfo)
        }
    }

    func sceneWillResignActive(_ scene: UIScene) {
        guard let window else { return }
        cover.frame = window.bounds
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.backgroundColor = .paper
        window.addSubview(cover)
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        root.cancelAudio()
        ScreenshotInbox.shared.clear()
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        cover.removeFromSuperview()
        ScreenshotInbox.shared.onReady?()
    }
}

extension UIColor {
    static let paper = UIColor(red: 244 / 255, green: 248 / 255, blue: 246 / 255, alpha: 1)
}

struct BookError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

final class BookController: UIViewController, WKNavigationDelegate, WKScriptMessageHandlerWithReply,
                            UIDocumentPickerDelegate {
    private var web: WKWebView!
    private let index = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Web")!
    private let audio = VoiceCapture()
    private var picker: CheckedContinuation<Any, Error>?
    private var exporting: URL?
    private var lastRecording: Data?
    private let files = LocalFiles.shared
    private let service = DeepSeekClient()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .paper
        overrideUserInterfaceStyle = .light
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.allowsInlineMediaPlayback = true
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "cashbook")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.backgroundColor = .paper
        web.isOpaque = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            web.topAnchor.constraint(equalTo: view.topAnchor),
            web.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        ScreenshotInbox.shared.onReady = { [weak self] in
            guard let self, self.viewIfLoaded?.window?.windowScene?.activationState == .foregroundActive,
                  self.isBook(self.web.url) else { return }
            self.web.callAsyncJavaScript("window.cashbookShortcutReady?.()", arguments: [:],
                                         in: nil, in: .page, completionHandler: nil)
        }
        audio.onLevel = { [weak self] value in self?.event("audioLevel", value) }
        audio.onInterruption = { [weak self] in self?.cancelAudio() }
        #if DEBUG && targetEnvironment(simulator)
        Smoke.seedColdStart()
        #endif
        openBook()
    }

    private func openBook() {
        web.loadFileURL(index, allowingReadAccessTo: index.deletingLastPathComponent())
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        cancelAudio()
        openBook()
    }

    private func isBook(_ url: URL?) -> Bool {
        url?.isFileURL == true && url?.standardizedFileURL.path == index.standardizedFileURL.path
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.targetFrame?.isMainFrame == true && isBook(action.request.url) ? .allow : .cancel)
    }

    private func event(_ name: String, _ value: Double = 0) {
        web?.callAsyncJavaScript("window.cashbookEvent?.(name, value)",
                                  arguments: ["name": name, "value": value], in: nil, in: .page,
                                  completionHandler: nil)
    }

    func cancelAudio() {
        lastRecording = nil
        if audio.cancel() { event("recordingStopped") }
    }

    func userContentController(_ manager: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, isBook(message.webView?.url),
              let body = message.body as? [String: Any], let action = body["action"] as? String,
              let args = body["args"] as? [String: Any] else {
            replyHandler(nil, "无效请求")
            return
        }
        Task { @MainActor in
            do {
                let value = try await handle(action, args)
                replyHandler(["value": value], nil)
            } catch {
                replyHandler(["error": (error as? BookError)?.message ?? "操作未完成，请检查系统权限和存储空间。"], nil)
            }
        }
    }

    private func handle(_ action: String, _ args: [String: Any]) async throws -> Any {
        let value = args["value"] as? String ?? ""
        #if DEBUG && targetEnvironment(simulator)
        if Smoke.enabled {
            if action == "testScreenshot" { return try await Smoke.invoke() }
            if action == "testBackground" { return try await Smoke.invokeBackground() }
            if action == "testLastTitle" { return Smoke.lastAlert?.title ?? "" }
            if action == "tapAlert" { return try Smoke.tapLast() }
            if action == "api" { return try Smoke.response(args) }
        }
        #endif
        switch action {
        case "shortcutStatus": return await ReceiptAlerts.shared.status()
        case "shortcutAlerts": return try await ReceiptAlerts.shared.configure(args)
        case "shortcutSettings":
            guard let url = URL(string: UIApplication.openNotificationSettingsURLString) else { return false }
            return await UIApplication.shared.open(url)
        case "shortcutRoute":
            guard viewIfLoaded?.window?.windowScene?.activationState == .foregroundActive else { return [String: String]() }
            return ReceiptAlerts.shared.takeRoute()
        case "shortcutTest":
            ReceiptAlerts.shared.setTesting(args["active"] as? Bool == true)
        case "takeScreenshot":
            guard viewIfLoaded?.window?.windowScene?.activationState == .foregroundActive else { return NSNull() }
            return ScreenshotInbox.shared.take(accept: args["accept"] as? Bool == true)
        case "snapshot": return try await files.snapshot(args["revision"] as? String ?? "")
        case "commit": return try await files.save(value, expected: args["revision"] as? String ?? "")
        case "digest":
            guard let bytes = Data(base64Encoded: value) else { throw BookError("文件读取失败") }
            return SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
        case "hasKey": return try Vault.exists()
        case "saveKey": try Vault.save(value)
        case "clearKey": try Vault.clear()
        case "pricing":
            if let url = URL(string: "https://api-docs.deepseek.com/zh-cn/quick_start/pricing/") {
                return await UIApplication.shared.open(url)
            }
        case "import":
            return try await selectFile(nil)
        case "export":
            let date = DateFormatter()
            date.locale = Locale(identifier: "en_US_POSIX")
            date.dateFormat = "yyyy-MM-dd"
            let file = FileManager.default.temporaryDirectory
                .appendingPathComponent("Cashbook-" + date.string(from: Date()) + ".json")
            try Data(value.utf8).write(to: file, options: [.atomic, .completeFileProtection])
            defer { try? FileManager.default.removeItem(at: file) }
            return try await selectFile(file)
        case "record":
            lastRecording = nil
            return try await audio.start()
        case "cancelRecord": cancelAudio()
        case "stopRecord":
            let (bytes, duration) = try audio.finish()
            lastRecording = bytes
            return ["duration": duration]
        case "api":
            let path = args["path"] as? String ?? ""
            let voice = path == "/v1/tools/asr" ? lastRecording : nil
            if voice != nil { lastRecording = nil }
            return try await service.send(path: path, json: args["body"], audio: voice)
        default: throw BookError("当前操作不可用")
        }
        return true
    }

    private func selectFile(_ file: URL?) async throws -> Any {
        guard picker == nil, presentedViewController == nil else { throw BookError("请先完成文件选择") }
        let sheet = file.map { UIDocumentPickerViewController(forExporting: [$0], asCopy: true) }
            ?? UIDocumentPickerViewController(forOpeningContentTypes: [.json, .plainText, .data], asCopy: true)
        sheet.delegate = self
        sheet.allowsMultipleSelection = false
        exporting = file
        return try await withCheckedThrowingContinuation { continuation in
            picker = continuation
            present(sheet, animated: true)
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        picker?.resume(returning: NSNull())
        picker = nil
        exporting = nil
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        defer { picker = nil; exporting = nil }
        if exporting != nil {
            picker?.resume(returning: !urls.isEmpty)
        } else if let url = urls.first {
            // The picker supplies a private copy. Never delete the original in Files.
            defer {
                let temp = FileManager.default.temporaryDirectory.resolvingSymlinksInPath().path + "/"
                let inbox = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
                    .appendingPathComponent("Inbox").resolvingSymlinksInPath().path + "/"
                let path = url.resolvingSymlinksInPath().path
                if path.hasPrefix(temp) || path.hasPrefix(inbox) { try? FileManager.default.removeItem(at: url) }
            }
            do {
                let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? Int.max
                guard size <= 32 * 1024 * 1024 else { throw BookError("备份超过 32 MB，请分批导入") }
                let text = try String(contentsOf: url, encoding: .utf8)
                picker?.resume(returning: text)
            } catch { picker?.resume(throwing: error) }
        } else { picker?.resume(returning: NSNull()) }
    }

    #if DEBUG && targetEnvironment(simulator)
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        Smoke.run(on: webView)
    }
    #endif
}
