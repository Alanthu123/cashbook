# Cashbook · 随手账本 Android 1.3.1

[下载正式 APK](https://github.com/Alanthu123/cashbook/releases/download/mobile-v1.3.1/Cashbook-Android-1.3.1.apk) · [主说明与更新历史](../README.md) · [发布与校验值](https://github.com/Alanthu123/cashbook/releases/tag/mobile-v1.3.1)

使用 Android 8.0 或更新系统，并保持 Android System WebView 为可用的新版本。手动记账、查看日历与统计无需服务器或密钥。图片、语音、文字整理和自动汇率需要用户自己的 [DeepSeek API 密钥](https://platform.deepseek.com/api_keys)。

## 安装与迁移

**已安装正式版 1.3**　建议先导出一份 JSON 备份。点上方链接下载 1.3.1，打开 APK 选择「更新」。直接覆盖会保留手机上的流水、待核对草稿和原有密钥设置，无需卸载或再导入。如果系统提示签名冲突，请先取消并核对安装来源。

**从 1.2 或更早版本迁移**

1. 若有旧版账本，请保留旧应用，先在「设置 → 导出 JSON」备份。已保存最新 JSON 可跳过导出。
2. 安装 1.3.1。新版保持 Cashbook 名称，使用深绿色底白色图案的图标。打开设置可以查看版本。
3. 在新版首页点「导入备份」选择 JSON。非空账本从「设置 → 导入 JSON」进入。确认总笔数、日期范围和各月金额后再移除旧版。
4. 需要识别时，重新填写密钥。密钥经 Android Keystore 加密，不随备份迁移。

| 版本 | 应用 ID | 版本代码 | 升级方式 |
| --- | --- | --- | --- |
| 1.0、1.1、1.2 | `io.github.alanthu123.cashbook` | 10000、10100、10200 | 历史签名系列 |
| 1.3 | `io.github.alanthu123.cashbook.daily` | 10300 | 新签名，与原应用并存，通过 JSON 迁移 |
| 1.3.1 | `io.github.alanthu123.cashbook.daily` | 10301 | 同签名覆盖 1.3，保留应用数据 |

Android 要求覆盖安装满足应用 ID、签名和版本规则。请长期妥善保存 1.3 系列的签名材料，以便后续正常升级。新签名应用不能读取旧应用的私有目录。若还在使用 1.0 的服务端账本，可先在原网页清除流水筛选，再导出 JSON。

## 首页与核对

「流水」按日显示笔数、支出和收入，点日期可折叠。「日历」每格显示当天支出，点日期查看明细，再选「手动记账」即可补记。金额按人民币分汇总。「统计」支持按分类查看、增添分类，按月切换收支折线图和柱状图。

手动表单会沿用日历日期和所选分类，带入支出、CNY 和可修改的名称。识别返回的存疑项、界面补全的值会以橙色显示。请核对后点「已核对」，或逐项修改。红色表示必填信息缺失或格式不正确，点「定位」可跳转。没有金额时不自动补数值。

图片导入支持 PNG、JPEG、WebP 和 GIF，每批最多 30 张，每张最多 10 MB。可在识别前分次追加，失败项可重试。语音可按住录音、松开发送，也可点按开始和结束。在提交前继续用文字或语音修正草稿。

## 截图记账

此功能需要 Android 11 或以上，默认关闭。请阅读授权告知，确认接受每次触发后将当前屏幕发给 DeepSeek。识别会按量计费，截图可能包含姓名、余额、订单号和通知。请只在适合发送的交易页面使用。

1. 保存密钥后，进入「设置 → 截图记账 → 同意并开启」。
2. 点「打开无障碍设置」，选择系统里的「Cashbook 截图记账」并授权。返回应用，检查「已就绪」状态。部分系统会限制侧载应用使用无障碍，请按手机的安全提示决定是否授权。如无法开启，仍可使用「图片导入」。
3. 根据手机支持情况选择入口。建议先在不含个人信息的付款示例页测试。

| 入口 | 如何添加 |
| --- | --- |
| 控制中心 | Android 13 及以上可在应用里请求添加，也可下拉控制中心后点编辑，添加「截图记账」 |
| 无障碍快捷按钮 | 系统无障碍设置中若有快捷按钮或音量键快捷方式，可将它关联到同名服务 |
| 荣耀实体键 | 在系统「设置 → 快捷键」尝试选双击，再选「Cashbook → 截图记账」应用快捷方式 |
| 只能打开应用的实体键 | 在应用截图设置中点「显示『截图记账』入口」，回到系统尝试绑定这个入口。来源无法确认时再点一次顶部确认按钮 |

如果系统只支持预置功能，使用控制中心或无障碍快捷按钮。**直接打开普通 Cashbook 图标只会显示账本。** 受系统保护的页面无法识别，请手动记账。荣耀文档可参考[快捷键](https://www.honor.com/cn/support/content/zh-cn15911990/)和[灵动胶囊](https://www.honor.com/cn/support/content/zh-cn15908496/)。

### 触发后会发生什么

- 系统只在主动触发时请求一次截图。服务未启用控件树读取、按键监听或手势控制，不扫描历史照片。锁屏时不启动截图。关闭截图记账会停用服务和快捷入口。
- 截图在内存中裁去上下边缘并编码。空白或受保护的整屏不会尝试绕过限制。识别通过 HTTPS 直连 DeepSeek。原图不会写入 Cashbook 数据库、相册、备份或调试日志。处理后的服务端数据由服务商按其政策管理。
- 信息清晰、交易已完成、日期完整且非未来、人民币金额与实付证据一致、未发现重复的单笔收入或支出可以自动记账。缺少必要信息或识别到多笔时，先进入「待核对」。没有识别出交易时不会入账。
- 同一张图或同一天、同方向、同金额的候选会检查已有账目。同一张待核对的图再次触发时，会打开原草稿。多笔结果默认不勾选，勾选并确认后，剩余项仍留在列表里。忽略整组有二次确认。
- Cashbook 顶部胶囊显示金额或核对提示，默认 5 秒，可改为 3 秒。点胶囊可以编辑或核对，错过后仍可从首页操作。点「取消入账」可阻止尚未完成的保存，已经发出的请求可能计费。

## 数据与计费

「存储」显示应用本体、应用数据和其中的缓存，合计不重复计算缓存。公共目录里的导出文件、APK 由文件管理器管理。已入账流水放在本机 SQLite，中途待核对草稿单独保存。备份为以下格式，也兼容旧网页输出的流水数组。导入上限为 32 MB。

```json
{
  "format": "cashbook.ledger",
  "schemaVersion": 1,
  "exportedAt": "2026-12-19T00:00:00Z",
  "flows": []
}
```

导入时按 ID 和来源去重，不覆盖已有记录。原币、金额、汇率、备注和流水使用的分类随记录保存。备份不包含原始图片、未入账草稿、密钥、API 费用历史或未使用的自定义分类。请妥善保存明文 JSON，卸载或清除应用数据前先备份。

账单明确给出人民币实际扣款或退款时优先使用该金额。外币可按交易日通过 [DeepSeek Fetch](https://api-docs.deepseek.com/api/fetch/) 查询 Frankfurter 历史报价，也可手填。API 费用页按 [DeepSeek 人民币公开单价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) 估算。1.3 计价基准日为 2026-12-19。

| 服务 | 本机估算依据 |
| --- | --- |
| Flash | 每百万 token 缓存命中 ¥0.02、未命中 ¥1、输出 ¥4，可能的高峰期显示区间 |
| 语音转写 | 每小时 ¥0.39 至 ¥0.78，按秒计 |
| 语音朗读 | 每万计费字符 ¥1.50 至 ¥3，汉字计两个字符 |
| 历史汇率查询 | 每次 Fetch ¥0.005，使用本机缓存时不发起请求 |

缺少计费用量的调用单独标记。查询账户余额时保留账户实际币种。最终以 DeepSeek 账单为准。

## 合作开发与正式发布

正式版的 Android 签名用于证明两个安装包来自同一发布者。DeepSeek API 密钥只用于手机上的识别，两者分别管理。合作者开发和发版均无需取得签名文件、口令或个人账本。

1. 合作者提交代码，修改 [version.properties](version.properties)，更新说明并合入 `main`。版本代码按 `主版本 × 10000 + 次版本 × 100 + 补丁` 计算。例如下个补丁版 1.3.2 对应 10302。次版本、补丁各为 0 到 99，正式版代码须高于已发布的全部安卓包。保持应用 ID 和证书指纹不变。
2. 有仓库写入权限的合作者打开 [Actions → Cashbook Android release](https://github.com/Alanthu123/cashbook/actions/workflows/android-release.yml)，点「Run workflow」，选 `main` 和 `publish`。构建任务不接触签名，会检查版本、APK 内的应用 ID 和对应的提交。只测试未签名包可运行下面的本地命令。
3. 仓库所有者在运行页面核对提交、版本、交付模式和工作流变更。特别检查是否有人增加了读取或传出签名材料的步骤。确认后点「Review deployments」，勾选 `android-release`，点「Approve and deploy」。每次签名都单独审批。对不认识的请求请拒绝。
4. 通过后，独立的 GitHub 托管执行器只下载该次构建的 APK，校验哈希、应用 ID 和版本，签名并核验公开证书。正常模式会在 [Releases](https://github.com/Alanthu123/cashbook/releases) 创建新标签和 APK，保留既有版本。下载正式包打开并选「更新」即可。选择 `artifact` 时只生成签名产物，供安卓与 iPhone 联合验证和发版，不会自动创建公开 Release。

正式环境仅允许 `main` 分支，配置仓库所有者为唯一审批人，关闭管理员绕过。签名文件和口令由受保护环境的 Secrets 提供。签名步骤完成后清除临时文件，发布步骤独立执行。请另行妥善保管离线备份，GitHub 不提供已存密钥的明文下载。开发者个人签名、调试包或未签名文件均不能覆盖正式版。

[1.3.1 签名验证记录](https://github.com/Alanthu123/cashbook/actions/runs/50498253790) · [工作流源文件](../.github/workflows/android-release.yml)

## 构建与验证

需要 JDK 21、Android SDK Platform 36 和 Build Tools 36.0.0。构建使用 PowerShell，参数来自 [version.properties](version.properties)。配置好 `ANDROID_HOME`、`JAVA_HOME` 后，从仓库根目录运行以下命令。

仅编译和检查 APK，无需正式签名。输出文件不能直接安装。

```powershell
./android/build.ps1 -UnsignedOnly -Output 'D:/build/Cashbook-unsigned.apk'
```

具备相应签名的维护者也可在本地构建。

```powershell
./android/build.ps1 -KeyStore 'D:/private/cashbook-daily.p12' -Output 'D:/build/Cashbook-Android-1.3.1.apk'
```

脚本会提示输入口令，非交互构建可在受保护的环境中注入 `CASHBOOK_ANDROID_SIGNING_PASSWORD`。别名为 `cashbook-android`。脚本检查 APK 对齐、签名和公开证书 SHA-256 指纹。独立构建请使用自己的证书，并在私有的版本配置中更新公开指纹，通过 `-VersionFile` 指定。不要提交签名密钥或口令。后续同系列正式版保持 ID 和签名不变，并递增版本代码。

[Android 应用更新规则](https://developer.android.com/google/play/app-updates) · [系统截图接口](https://developer.android.com/reference/android/accessibilityservice/AccessibilityService#takeScreenshot(int,%20java.util.concurrent.Executor,%20android.accessibilityservice.AccessibilityService.TakeScreenshotCallback)) · [应用存储统计](https://developer.android.com/reference/android/app/usage/StorageStats)
