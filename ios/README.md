# Cashbook · 随手账本 iPhone 版

[下载 1.3.2 试装包](https://github.com/Alanthu123/cashbook/releases/download/ios-v1.3.2/Cashbook-iPhone-1.3.2-Windows.zip) · [手机图文教程](https://github.com/Alanthu123/cashbook/releases/download/ios-v1.3.2/Cashbook-iPhone-1.3.2-Guide.pdf) · [可转发简图](https://github.com/Alanthu123/cashbook/releases/download/ios-v1.3.2/Cashbook-iPhone-1.3.2-QuickStart.png) · [校验文件](https://github.com/Alanthu123/cashbook/releases/download/ios-v1.3.2/SHA256SUMS.txt) · [项目与更新历史](../README.md)

**想在付款页直接看到记账结果**　选择 iOS 原生版。开启后，按一次操作按钮传一张截图。点系统横幅才进入 Cashbook，可以修改金额或核对草稿。

**手边没有电脑**　可先保留 ZIP，等电脑和手机在一起时再安装。也可以先用 [Safari 主屏幕版](https://alanthu123.github.io/cashbook/) 记账，之后通过 JSON 导入原生版。主屏幕版只能手动粘贴或选图。

## Windows 个人试装

压缩包内有未签名的 IPA、6 页 PDF、简图、中文说明和校验文件。可整包转发，勿附上个人账本、密钥或签名材料。IPA 面向 iOS 16 及以上的 arm64 设备，无法直接从 Safari 或微信安装。本流程用于在自己的设备上试用，签名状态和系统限制以设备实际提示为准。

1. **备份旧账本。** 从原来的图标进入「设置 → 导出 JSON」，保存到「文件」。保留原图标。普通账户的个人开发签名通常只有 7 天有效期，应定期备份。
2. **准备工具。** 在可信的个人电脑上解压 ZIP。在 [Sideloadly 官网](https://sideloadly.io/) 查看 Windows 版和 iTunes、iCloud 依赖说明，避免与 Microsoft Store 版混装。请先了解[第三方工具的隐私说明](https://sideloadly.io/privacy)。可使用自己的专用测试账户，切勿把账户密码、验证码交给他人。
3. **连接手机并签装。** 用可传数据的 USB 线连接 iPhone，解锁并确认「信任此电脑」。在工具里选自己的设备，拖入 `Cashbook-iOS-1.3.2-unsigned.ipa`，输入自己的 Apple 账户，点 Start。由机主按提示完成验证，等工具显示安装完成。
4. **在手机上确认。** 若系统要求信任开发者，打开「设置 → 通用 → VPN 与设备管理」，核实为自己的签名账户再信任。按提示在「设置 → 隐私与安全性 → 开发者模式」开启，重启后确认。此模式会降低部分安全保护，请先了解风险。若找不到选项，先确认已配对并完成签装。
5. **核对账本。** 打开新安装的 Cashbook，在「设置」底部确认 **1.3.2 · iOS**。空账本点首页「导入备份」，已有流水请用「设置 → 导入 JSON」。核对笔数、日期和月收支。密钥和待核对的草稿不随 JSON 转移。
6. **续签或升级。** 到期前再次导出 JSON。使用同一个 Apple 账户、应用标识和签名设置重新签装，先别卸载。如果到期后应用打不开，先按原配置续签。若提示要先卸载或会清空数据，先停下核对备份。

[Apple 免费账户限制](https://developer.apple.com/cn/support/compare-memberships/) · [开发者模式说明](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device) · [安装工具常见问题](https://sideloadly.io/faq)

## 配置截图记账

以 iPhone 15 Pro、iOS 18.2 的菜单为例。安装后先打开一次原生版。首页点「配置操作按钮」或进「设置 → 截图记账」，可随时查看说明、测试或停用。

### 新建快捷指令

在苹果「快捷指令」App 点右上角「+」，命名为「随手记账」。第一个动作搜索「截屏」或「截取屏幕快照」（Take Screenshot）。第二个动作在下表中选一个，把「截图」输入设为上一步的输出。

| 想要的体验 | 按顺序添加的操作 | 触发后 |
| --- | --- | --- |
| 留在付款页看横幅 | **截屏 → 用 Cashbook 后台记账** | 原生版 1.3.2 后台处理。无需打开应用、存入相簿或复制粘贴 |
| 自动进入应用 | 截屏 → 用 Cashbook 记账 | 打开原生版，顶部显示应用内提示 |
| 在主屏幕版记账 | 截屏 → 拷贝至剪贴板 | 打开原图标，点「粘贴截图记账」，按系统提示允许粘贴 |

原生版请勿额外加「打开 App」「存储到相簿」「打开 URL」或「拷贝至剪贴板」。快捷指令里不需要填写任何密钥。

- **操作按钮**　打开「设置 → 操作按钮」，轻扫到「快捷指令」，点「选取快捷指令」，选「随手记账」。
- **轻点背面**　在「设置 → 辅助功能 → 触控 → 轻点背面」选轻点两下或三下，绑定整条「随手记账」指令。

### 先测试，再开启

1. 在 Cashbook 配置页下滑，点「测试快捷指令 · 不上传」。保持这个窗口打开，长按操作按钮。主屏幕版还要点「粘贴截图 · 仅测试」。看到「已收到一张截图」即可。测试不上传、不记账、不计费。
2. 在「设置」保存自己的 DeepSeek API 密钥，回到「截图记账」，阅读说明后点「同意并开启」。正式触发会把一张截图和分类发送给 DeepSeek 并计费。请避开密码、验证码、聊天和其他敏感页面。
3. 想留在付款页，再点「同意并开启后台记账」，允许通知和横幅。点「预览系统横幅 · 不记账」查看效果。想看到金额，勾选「在通知和快捷指令结果中显示金额」。默认隐藏金额。开启后锁屏、通知中心或配对设备也可能显示金额，可在 iPhone 通知设置限制预览。
4. 到一笔已完成的付款或收款详情页，解锁并长按操作按钮。明确的单笔人民币收支自动保存。点横幅可编辑。存疑、多笔、未见人民币实付的外币或疑似重复的记录会先进入「待核对」。点横幅或首页入口逐笔查看。重复的同一笔请忽略草稿，确有两笔再选「仍要新增」。

| 后台开关和金额选项 | 点击「去核对」查看草稿 |
| :--: | :--: |
| <img src="../docs/mobile/ios-background.png" width="290" alt="开启后台记账、允许通知和显示金额选项"> | <img src="../docs/mobile/ios-pending.png" width="290" alt="后台记账开启后的横幅提醒和两组待核对草稿"> |

图为模拟器界面节选，使用虚构数据。通知权限和金额开关相互独立，图中显示了尚未授权通知时的提示。

### 常见问题

- **没有出现横幅。** 先看账本与待核对，避免重复触发。到「设置 → 通知 → Cashbook」打开「允许通知」和「横幅」，样式建议选「临时」。专注模式、定时推送摘要和系统设置都会影响显示。横幅时长由 iOS 决定，应用内的 3 秒或 5 秒只影响前台提示。
- **想直接显示文字弹窗。** 在「用 Cashbook 后台记账」后追加「显示结果」，输入选上一步输出的结果。此弹窗只显示文字。想从提示直接修改流水，请用通知横幅。两种方式都开时可能看到两次提示。
- **搜不到后台动作。** 检查「设置」底部是否显示 1.3.2 · iOS。先打开一次原生版，再关掉并重新打开「快捷指令」搜索 Cashbook。主屏幕网页应用无法注册原生动作。
- **没有识别到交易。** 只截完整的成功支付或收款详情。网络超时、画面受保护或没有已完成交易时，请先核对账本，再手动记账。AI 可能识别错误，请定期对账。
- **想停用。** 在应用里关闭后台记账、关闭截图记账或移除密钥。后台请求发出后无法在应用内取消，已发出的请求仍可能计费。要让按键也停止截屏，请在系统里取消按键绑定。

[苹果操作按钮设置](https://support.apple.com/zh-cn/guide/shortcuts/apdfea15680b/ios) · [苹果轻点背面设置](https://support.apple.com/zh-cn/111772)

## 主屏幕版使用方法

1. 在 iPhone 上用 Safari [打开 Cashbook](https://alanthu123.github.io/cashbook/)。若在微信内打开，先从菜单选「在 Safari 中打开」。
2. 点「分享 → 添加到主屏幕」。如果系统显示「作为网页 App 打开」，保持开启。
3. 从桌面点 Cashbook，首次联网打开，在「设置」中确认「离线记账已就绪」。
4. 空账本点「导入备份」，从「文件」中选取 Cashbook 的 JSON。已有数据时从「设置 → 导入 JSON」进入。核对提示中的总笔数和各月金额。

主屏幕版是可离线使用的网页应用，安装不需要证书。标签页与桌面应用可能分别保存数据，建议固定使用桌面入口。如果已在 Safari 标签页记账，请先从那里导出，再在桌面版导入。更新时可在联网状态下关闭旧页面和桌面应用，再从图标打开。无需删除应用或清除网站数据。

从旧版更新时，联网打开原图标，等离线缓存准备好，完全关闭后再打开。不要删除图标。粘贴模式建议开启「仅本机」并缩短剪贴板有效期，不用「打开 URL」另开 Safari。应先填密钥再截屏，使用后及时清除或替换剪贴板内容。

| 主屏幕版配置 | 本机测试 | 记账成功 |
| :--: | :--: | :--: |
| <img src="../docs/mobile/shortcut-guide.png" width="240" alt="主屏幕版先截屏再拷贝至剪贴板"> | <img src="../docs/mobile/shortcut-test.png" width="240" alt="测试窗口收到一张模拟图片，没有上传或入账"> | <img src="../docs/mobile/shortcut-posted.png" width="240" alt="已记支出 18.50 元，点顶部提示可以修改"> |

图中为主屏幕版的本机测试和虚构流水。[WebKit 粘贴权限说明](https://webkit.org/blog/10855/async-clipboard-api/)

## 本机数据和智能记账

- 主屏幕版使用 IndexedDB 存储账本，Service Worker 缓存静态应用文件。普通手动记账和查看日历可离线完成，密钥只在本次打开期间保留。
- 「设置 → 导出 JSON」可通过系统分享菜单存储到「文件」，也可在下载列表中查看。JSON 仅含已入账流水和随流水保存的汇率、分类等信息。请定期备份，清除网站数据或移除主屏幕应用可能导致本机账本丢失。
- Android、iPhone 主屏幕版和 iOS 原生版各自保存数据，不会自动同步。导入会跳过相同 ID 或相同来源的流水，不能用来覆盖对端已经修改的同一笔。
- 图片、语音和文字整理需要自己的 [DeepSeek 密钥](https://platform.deepseek.com/api_keys) 和网络。使用时，所选内容与相关草稿或分类直接发送至官方接口。费用按人民币估算。AI 输出可能有误，保存前请核对金额、日期、收支方向和币种。
- 红色为待填写或修正，橙色为待核对。点「定位」可跳转。缺失的金额需手填。从相册导入多张图片时请使用「图片导入」。截图记账每次只处理一张。

## iOS 原生应用

[Cashbook-iOS-1.3.2-unsigned.ipa](https://github.com/Alanthu123/cashbook/releases/download/ios-v1.3.2/Cashbook-iOS-1.3.2-unsigned.ipa) 为 iOS 16 及以上的 arm64 设备构建，**未签名，无法在 Safari 中直接安装**。原生应用用 Swift 和 WKWebView 加载随包提供的界面。账本通过加保护的文件原子写入，密钥保存在仅当前设备解锁时可用的钥匙串中，语音和文件选择由系统处理。

若使用 Mac 和 Xcode 安装，先在仓库根目录运行以下命令。

```bash
node mobile/build.mjs --ios
open ios/Cashbook.xcodeproj
```

选择 Cashbook 目标，在 Signing & Capabilities 中选自己的开发团队和可用的 Bundle Identifier，连接 iPhone 后运行。签名有效期由账号类型决定。原生版更新应沿用相同的开发团队、应用标识符和兼容的签名配置，递增构建号。更换签名团队、标识符或卸载应用前，请导出 JSON。安卓签名无法用于 iOS。请勿将开发证书、私钥或 Apple 账号密码提交到仓库。

## 构建与测试

主屏幕版构建只用 Node.js 内置模块。推荐 Node.js 22 或更新版本。

```bash
node --test mobile/test.mjs mobile/receipts.test.mjs mobile/background.test.mjs
node mobile/build.mjs
```

将 `mobile/dist/` 内的静态文件部署到 HTTPS 站点，或在本机用 localhost 预览。不要发布仓库根目录、私有备份或构建凭据。主屏幕版和 iOS 原生版都复用 [Android 的共享界面](../android/app/assets)。构建时复用待核对界面，并换成 iPhone 的配置说明。原生版的前台动作通过 App Intents 交接单张截图，等待应用就绪时最多保留 20 秒。后台动作通过 JavaScriptCore 复用本机规则，保存前重读账本、检查授权和版本，冲突时重试。应用不把原图写入账本、URL 或备份。

macOS 上还可以通过以下命令构建设备 IPA，并在安装了 iOS 模拟器的 Xcode 环境中分别检查记账、重新启动与配置界面。

```bash
bash ios/build.sh --test
```

也可以在 [Cashbook iOS 工作流](https://github.com/Alanthu123/cashbook/actions/workflows/ios.yml) 手动构建。自动检查包括虚构流水的月、日汇总，表单缺项提示，应用重新启动后的数据、钥匙串读写和日历界面。另检查快捷操作元数据、未授权路径、模拟图片传递、编辑保护、自动入账、点按修改及重复草稿持久化。调试数据仅在显式启用测试参数的模拟器调试构建中使用。1.3.2 在 iPhone 15 Pro、iOS 18.6 模拟器上直接调用应用意图，模拟 DeepSeek 返回值及通知投递，核对点按跳转。Windows 签装、真机按键、支付页面、实际网络识别及 iOS 18.2 系统通知展示仍需真机确认。

[1.3.2 构建及模拟器检查](https://github.com/Alanthu123/cashbook/actions/runs/50584193706) · [1.3.1 构建及模拟器检查](https://github.com/Alanthu123/cashbook/actions/runs/50499933849) · [1.3 构建及模拟器检查](https://github.com/Alanthu123/cashbook/actions/runs/50486785801) · [Apple 的主屏幕网页应用说明](https://support.apple.com/zh-cn/guide/iphone/iph42ab2f3a7/ios)
