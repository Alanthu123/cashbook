import UIKit
import UserNotifications

/// The notification never includes a merchant, date, screenshot or API result.
/// A tap opens a *local* ID; no URL or receipt data is passed to another app.
@MainActor
final class ReceiptAlerts: NSObject, UNUserNotificationCenterDelegate {
    static let shared = ReceiptAlerts()
    private let center = UNUserNotificationCenter.current()
    private var route: [String: String]?
    private var lastTap: (id: String, delivered: Date)?
    private var dirty = false
    // If iOS terminates the app while a local-only test is open, fail closed
    // on the next invocation rather than treating the test screenshot as real.
    private(set) var testing = false
    private let testFlag = "localReceiptTest"
    private var previewAmount: Bool {
        get { UserDefaults.standard.bool(forKey: "showReceiptAmount") }
        set { UserDefaults.standard.set(newValue, forKey: "showReceiptAmount") }
    }

    func install() {
        center.delegate = self
    }

    func status() async -> [String: Any] {
        let alerts = await center.notificationSettings()
        let permission: String
        switch alerts.authorizationStatus {
        case .authorized:
            permission = alerts.alertSetting == .enabled && alerts.alertStyle != .none ? "allowed" : "silent"
        case .notDetermined: permission = "undecided"
        case .denied: permission = "denied"
        default: permission = "silent"
        }
        return ["permission": permission, "amount": previewAmount]
    }

    func configure(_ args: [String: Any]) async throws -> [String: Any] {
        if args["request"] as? Bool == true {
            _ = try await center.requestAuthorization(options: [.alert])
        }
        if let show = args["amount"] as? Bool { previewAmount = show }
        if args["preview"] as? Bool == true {
            let sample = try ReceiptResult(["type": "edit", "id": String(repeating: "0", count: 32),
                                            "flowType": "支出", "amount": "18.50"])
            guard await present(sample, preview: true) else {
                throw BookError("请先在系统设置中允许 Cashbook 显示通知横幅")
            }
        }
        return await status()
    }

    func setTesting(_ active: Bool) {
        testing = active
        UserDefaults.standard.set(active, forKey: testFlag)
    }

    // While the no-upload test is open, send the image exclusively to that
    // test, even if the user has previously enabled background recognition.
    func test(_ payload: ScreenshotPayload) throws -> Bool {
        guard testing || UserDefaults.standard.bool(forKey: testFlag) else { return false }
        guard testing else {
            UserDefaults.standard.removeObject(forKey: testFlag)
            throw BookError("上次测试已中断，本次未发送。请重新打开测试页。")
        }
        try ScreenshotInbox.shared.offer(payload, testOnly: true)
        return true
    }

    func foreground(_ payload: ScreenshotPayload) throws {
        if try test(payload) { return }
        try ScreenshotInbox.shared.offer(payload)
    }

    func content(for result: ReceiptResult, showAmount: Bool, preview: Bool) -> UNMutableNotificationContent {
        let content = UNMutableNotificationContent()
        content.title = (preview ? "测试 · " : "") + result.text(showAmount: showAmount)
        if preview {
            content.body = "仅预览横幅，没有提交或保存流水。"
            return content
        }
        switch result.type {
        case "edit": content.body = "点按修改这笔流水"
        case "review": content.body = result.reason.contains("重复") ? "可能重复，点按对照原流水" : "点按核对截图草稿"
        case "manual": content.body = "点按手动记账"
        case "invalid": content.body = "点按打开账本核对"
        default: content.body = "点按查看记账设置"
        }
        if ["edit", "review", "manual"].contains(result.type) {
            content.userInfo = ["action": result.type, "record": result.id]
        } else {
            content.userInfo = ["action": "setup"]
        }
        content.threadIdentifier = "cashbook.receipts"
        return content
    }

    @discardableResult
    func present(_ result: ReceiptResult, preview: Bool = false) async -> Bool {
        let content = content(for: result, showAmount: previewAmount, preview: preview)
        #if DEBUG && targetEnvironment(simulator)
        if Smoke.enabled {
            Smoke.lastAlert = content
            return true
        }
        #endif
        let settings = await center.notificationSettings()
        guard settings.authorizationStatus == .authorized, settings.alertSetting == .enabled, settings.alertStyle != .none else { return false }
        do {
            let key = preview ? "preview" : result.type + "." + result.id
            try await center.add(UNNotificationRequest(identifier: "receipt." + key,
                                                        content: content, trigger: nil))
            return true
        } catch { return false }
    }

    func finish(_ result: ReceiptResult) async throws -> String {
        // Synchronous delivery of an edit/review link is only allowed *after*
        // an explicit notification tap. A normal app resume refreshes the list.
        if ["edit","review","manual","invalid","disabled"].contains(result.type) {
            dirty = true
            ScreenshotInbox.shared.onReady?()
        }
        let delivered = await present(result)
        let text = result.text(showAmount: previewAmount)
        // If banners are denied, surface errors through Shortcuts itself.
        // Never report an already committed entry as a failed intent.
        if !delivered && result.type == "error" { throw BookError(text) }
        return text
    }

    func receive(_ info: [AnyHashable: Any]) {
        guard let action = info["action"] as? String, ["review", "edit", "manual", "setup"].contains(action) else { return }
        let id = info["record"] as? String ?? ""
        if (action == "edit" || action == "review") && !ReceiptResult.validID(id) { return }
        route = ["type": action, "id": id]
        dirty = true
        ScreenshotInbox.shared.onReady?()
    }

    // A cold launch may supply the same notification to the scene and the
    // notification delegate. Open that particular delivery only once.
    func tapped(_ response: UNNotificationResponse) {
        guard response.actionIdentifier == UNNotificationDefaultActionIdentifier else { return }
        let notification = response.notification
        let id = notification.request.identifier
        if lastTap?.id == id && lastTap?.delivered == notification.date { return }
        lastTap = (id, notification.date)
        receive(notification.request.content.userInfo)
    }

    func takeRoute() -> [String: String] {
        defer { route = nil; dirty = false }
        return route ?? (dirty ? ["type": "refresh"] : [:])
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
                                            willPresent notification: UNNotification,
                                            withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list])
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                            withCompletionHandler completionHandler: @escaping () -> Void) {
        Task { @MainActor in
            self.tapped(response)
            completionHandler()
        }
    }
}
