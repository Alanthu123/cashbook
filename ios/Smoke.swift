#if DEBUG && targetEnvironment(simulator)
import WebKit
import AppIntents

// Runs only on a debug simulator explicitly launched with our test argument.
// No network calls and no personal data.
@MainActor
enum Smoke {
    static var enabled: Bool {
        ProcessInfo.processInfo.arguments.contains { ["--cashbook-fixture", "--cashbook-reopen"].contains($0) }
    }
    private static let picture = UIGraphicsImageRenderer(size: CGSize(width: 64, height: 80)).pngData { ctx in
        UIColor.systemGreen.setFill()
        ctx.fill(CGRect(x: 0, y: 0, width: 64, height: 80))
    }

    static func seedColdStart() {
        guard enabled else { return }
        try? ScreenshotInbox.shared.offer(ScreenshotPayload(picture))
    }

    static func invoke() async throws -> Bool {
        let intent = BookScreenshotIntent()
        intent.screenshot = IntentFile(data: picture, filename: "sample.png", type: .png)
        _ = try await intent.perform()
        return true
    }

    static func response(_ args: [String: Any]) throws -> [String: Any] {
        guard args["path"] as? String == "/chat/completions",
              let body = args["body"] as? [String: Any],
              let messages = body["messages"] as? [[String: Any]],
              let content = messages.last?["content"] as? [[String: Any]],
              let image = content.last?["image_url"] as? [String: Any],
              image["url"] as? String == "data:image/png;base64," + picture.base64EncodedString() else {
            throw BookError("Unexpected test request")
        }
        let receipt = #"{"singleReceipt":true,"records":[{"name":"模拟午餐","day":"2024-02-29","dateText":"2024-02-29","currency":"CNY","originalMoney":21.25,"paidText":"21.25","completed":true,"clear":true,"reviewFields":[],"flowType":"支出","industryType":"餐饮"}]}"#
        return ["usage": ["prompt_tokens": 200, "completion_tokens": 80],
                "choices": [["finish_reason": "stop", "message": ["content": receipt]]]]
    }
    static func run(on web: WKWebView) {
        let args = ProcessInfo.processInfo.arguments
        guard let mode = ["--cashbook-fixture", "--cashbook-reopen"].first(where: args.contains) else { return }
        let resultURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("smoke.txt")
        Task {
            var result = "CHECK FAILED"
            do {
                let response = try await web.callAsyncJavaScript(script, arguments: ["first": mode == "--cashbook-fixture"],
                                                                 in: nil, contentWorld: .page)
                result = String(describing: response ?? "empty")
            } catch { result = "ERROR " + String(describing: error) }
            try? result.write(to: resultURL, atomically: true, encoding: .utf8)
        }
    }

    private static let script = #"""
    const id = name => document.getElementById(name);
    const ready = async fn => {
      for (let n=0; n<100; n++) {
        if (fn()) return;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw Error("Timed out " + String(fn) + " " + Array.from(document.querySelectorAll(".message")).map(n=>n.textContent).join(" "));
    };
    try {
      await ready(() => id("version").textContent.includes("iOS"));
      const post = (action, args={}) => window.cashbookPlatform.request(action, args, () => {});
      const details = await post("settings");
      if (first) {
        if (details.total !== 0) return "Expected a fresh container";
        await ready(() => id("quick-dialog").open && document.querySelector("#quick-dialog .message").textContent.includes("未发送"));
        if (id("shot-next").textContent !== "用 Cashbook 记账") return "Missing native instructions";
        id("shot-test").click();
        const trigger = () => window.webkit.messageHandlers.cashbook.postMessage({action:"testScreenshot", args:{}});
        if (!(await trigger()).value) return "Intent delivery";
        await ready(() => document.querySelector("#shot-dialog .message").textContent.includes("已收到"));
        if ((await post("settings")).total !== 0) return "Test should not book";
        id("shot-dialog").close();
        id("manual").click();
        const amount = document.querySelector('[data-field="originalMoney"]');
        if (!amount || amount.dataset.state !== "missing" ||
            document.querySelector('[data-field="name"]').value !== "日常支出") return "Manual field assistance";
        amount.value = "19.50";
        amount.dispatchEvent(new Event("input", {bubbles:true}));
        if (!id("field-summary").hidden) return "Correction did not clear hint";
        await trigger();
        await ready(() => document.querySelector("#review-dialog .message").textContent.includes("已丢弃"));
        if (!id("review-dialog").open || amount.value !== "19.50") return "Edit overwritten";
        id("review-dialog").close();
        id("settings").click();
        id("key").value = "simulator-placeholder";
        id("key-form").requestSubmit();
        await ready(() => !id("clear-key").hidden);
        if (!(await post("settings")).apiKey) return "Keychain write";
        id("quick-open").click();
        await ready(() => !id("quick-enable").hidden);
        id("quick-enable").click();
        await ready(() => id("quick-state").textContent.includes("已开启"));
        id("quick-dialog").close();
        await trigger();
        await ready(() => !id("shot-pill").hidden && id("shot-caption").textContent.includes("21.25"));
        id("shot-pill").click();
        await ready(() => id("review-dialog").open);
        if (id("review-title").textContent !== "编辑流水") return "Tap to edit failed";
        id("review-dialog").close();
        await trigger();
        await ready(() => !id("quick-pending").hidden && !id("manual").disabled);
        const after = await post("settings");
        if (after.total !== 1 || after.pending.length !== 1) return "Duplicate was booked";
        id("quick-pending").click();
        await ready(() => id("review-dialog").open && !id("edit-existing").hidden);
        id("review-dialog").close();
        const rows = [
          ["2026-12-19","社区咖啡馆","餐饮",18.5],["2026-12-19","地铁","交通",4],
          ["2026-12-19","午间简餐","餐饮",32],["2026-12-18","生活超市","购物",126.8],
          ["2026-12-18","项目奖金","",3000,"收入"],["2026-12-17","家庭宽带","生活缴费",120],
          ["2026-12-16","旅行车票","旅行",498.5],["2026-12-12","通勤打车","交通",33.2],
          ["2026-12-10","晚餐","餐饮",82.6],["2026-12-08","运动课","娱乐",119],
          ["2026-12-04","课程","教育",312.5],["2026-12-02","工资","",4200,"收入"],
          ["2026-12-01","房租","住房",1500]
        ].map(([day,name,industryType,originalMoney,flowType="支出"]) =>
          ({day,name,industryType,originalMoney,flowType,currency:"CNY"}));
        if (await post("save",{rows}) !== 13) return "Save failed";
        id("migrate").hidden = true;
      } else {
        if (!details.apiKey || details.total !== 14 || details.pending.length !== 1) return "Relaunch storage";
        await ready(() => !id("shot-pill").hidden && id("shot-caption").textContent.includes("已在待核对"));
        if ((await post("settings")).total !== 14) return "Cold start repeated booking";
        id("shot-pill").click();
        await ready(() => id("review-dialog").open);
        id("ignore-quick").click();
        id("ignore-quick").click();
        await ready(() => id("quick-pending").hidden);
        await post("clearKey");
        if ((await post("settings")).apiKey) return "Keychain clear";
      }
      const ledger = await post("list", {month:"2026-12"});
      if (ledger.days[0].outCents !== 5450 || ledger.outCents !== 284710 || ledger.inCents !== 720000) return "Incorrect totals";
      id("month").value = "2026-12";
      id("month").dispatchEvent(new Event("change"));
      await ready(() => document.querySelectorAll(".day-group").length === 10);
      if (!first) {
        id("calendar-view").click();
        await ready(() => document.querySelectorAll(".date-cell").length === 31);
        document.querySelector('[data-day="2026-12-19"].date-cell').click();
        await ready(() => document.querySelectorAll(".entry").length === 3);
      }
      if (document.documentElement.scrollWidth > innerWidth + 1) return "Horizontal overflow";
      return "PASS";
    } catch (error) { return String(error); }
    """#
}
#endif
