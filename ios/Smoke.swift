#if DEBUG && targetEnvironment(simulator)
import WebKit

// Runs only on a debug simulator explicitly launched with our test argument.
// No network calls and no personal data.
@MainActor
enum Smoke {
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
      throw Error("Timed out " + (id("home-message")?.textContent || ""));
    };
    try {
      await ready(() => id("version").textContent.includes("iOS"));
      const post = (action, args={}) => window.cashbookPlatform.request(action, args, () => {});
      const details = await post("settings");
      if (first) {
        if (details.total !== 0) return "Expected a fresh container";
        id("manual").click();
        const amount = document.querySelector('[data-field="originalMoney"]');
        if (!amount || amount.dataset.state !== "missing" ||
            document.querySelector('[data-field="name"]').value !== "日常支出") return "Manual field assistance";
        amount.value = "19.50";
        amount.dispatchEvent(new Event("input", {bubbles:true}));
        if (!id("field-summary").hidden) return "Correction did not clear hint";
        id("review-dialog").close();
        await post("saveKey", {value: "simulator-placeholder"});
        if (!(await post("settings")).apiKey) return "Keychain write";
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
        if (!details.apiKey || details.total !== 13) return "Relaunch storage";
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
