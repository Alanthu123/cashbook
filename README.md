<div align="center">
  <img src="mobile/icon-192.png" width="76" alt="Cashbook 应用图标">
  <h1>Cashbook · 随手账本</h1>
  <p>让每笔收支留在自己的手机上。打开日历，看看今天花了多少。</p>
  <p>
    <a href="https://github.com/Alanthu123/cashbook/releases/download/mobile-v1.3/Cashbook-Android-1.3.apk"><strong>下载 Android 1.3</strong></a>
    &nbsp; · &nbsp;
    <a href="https://alanthu123.github.io/cashbook/"><strong>iPhone 打开主屏幕版</strong></a>
    &nbsp; · &nbsp;
    <a href="https://github.com/Alanthu123/cashbook/releases/tag/mobile-v1.3">全部安装文件</a>
  </p>
</div>

> **从 Android 1.2 迁移？先保留旧版。** 安装 1.3 后，打开深绿色底、白色图案的 Cashbook，点首页「导入备份」选择旧 JSON。核对总笔数和金额后，再决定是否移除旧版。[查看迁移步骤](#迁移与备份)

| 每天花了多少 | 哪天支出最多 | 哪些信息需要核对 |
| :--: | :--: | :--: |
| <img src="docs/mobile/ledger.png" width="253" alt="按日期汇总收支和交易笔数，点日期折叠明细"> | <img src="docs/mobile/calendar.png" width="253" alt="日历每格显示当天支出，选中 19 日查看三笔流水"> | <img src="docs/mobile/review.png" width="253" alt="金额空缺时用红色提示，收支方向、日期和币种用橙色提示核对"> |

图中均为虚构流水。以 12 月 19 日为例，咖啡 18.50 元、地铁 4 元、午餐 32 元，日历上合计 54.50 元。点当天即可核对这三笔。

## 选择安装方式

<p align="center">
  <img src="docs/mobile/install.png" width="740" alt="用手机相机扫码，左侧下载 Android 1.3 APK，右侧用 Safari 打开 iPhone 主屏幕版">
</p>

| 设备 | 安装 | 数据和密钥 |
| --- | --- | --- |
| Android 8.0 及以上 | [下载签名 APK](https://github.com/Alanthu123/cashbook/releases/download/mobile-v1.3/Cashbook-Android-1.3.apk)。截图记账需要 Android 11 及以上 | 账本存入手机 SQLite，密钥使用 Android Keystore 加密 |
| iPhone 日常使用 | 在 Safari [打开 Cashbook](https://alanthu123.github.io/cashbook/)，点「分享 → 添加到主屏幕」，从桌面图标启动 | 账本保存在当前应用的本机存储中，密钥仅在本次打开期间有效 |
| iOS 16 及以上原生版 | [下载未签名 IPA](https://github.com/Alanthu123/cashbook/releases/download/mobile-v1.3/Cashbook-iOS-1.3-unsigned.ipa)。需先完成 Apple 开发签名，无法点链接直接安装 | 本机账本受 iOS 文件保护，密钥保存在钥匙串 |

第一次用 iPhone，请联网打开桌面版，等「设置」里显示「离线记账已就绪」再导入备份。Safari 标签页和桌面应用可能分别保存账本。手动记账、查账和分类统计都可以离线使用，无需注册或搭建服务器。

## 记一笔，查一天

- **手动记账**　默认使用今天、支出、人民币和「其他」。在日历中补记会沿用选中日期，按分类筛选后会带入该分类。选「交通」时可自动填入「交通支出」，自行改名后保留手填名称。
- **拍照、图片或语音**　可从相册和文件追加图片，每批最多 30 张。语音支持按住说话、松开发送，也可以直接输入文字继续修正草稿。识别需要自己的 [DeepSeek API 密钥](https://platform.deepseek.com/api_keys)。
- **填写与核对**　红色提示框说明缺失或格式错误的原因，橙色提示框指出识别存疑或自动补全的内容。点「定位」跳到相应位置。金额缺失时须手填，其他建议值可以改，也可以核对后保留。
- **按日查账**　「流水」按日期分组，点日期可折叠。日历格显示当天支出，点日期看完整金额、收入和明细。「不计收支」保留在流水中，不计入收入或支出。单日超过一页时，日小计仍按全部记录计算。
- **改账和统计**　点流水可修改，左滑可编辑或删除，删除前有二次确认。进入「统计」切换折线图和柱状图，点支出分类可筛选流水，也可添加新分类。
- **外币与实付**　若账单明确显示实际结算的人民币金额，优先采用该金额。仅有外币时，可按交易日查询历史汇率，或手填汇率后核对折算金额。

## Android 截图记账

1. 在 Cashbook「设置」中保存 DeepSeek 密钥。打开「截图记账」，读完说明后点「同意并开启」。
2. 点「打开无障碍设置」，在系统中启用「Cashbook 截图记账」，然后返回应用，确认显示「已就绪」。
3. 点「添加到控制中心」，也可以从控制中心的编辑菜单添加「截图记账」。系统支持时还可使用无障碍快捷按钮。
4. 在付款或收款详情页触发一次。信息明确且未发现重复的单笔人民币收支会写入本地账本。顶部胶囊默认显示 **5 秒**，可选 **3 秒**。点胶囊可修改金额，识别过程中点击可取消入账。
5. 多笔、存疑或疑似重复的结果先进入首页「待核对」。对照原流水后，可忽略重复草稿。确实是不同的两笔时，选「仍要新增」。多笔草稿只保存勾选的部分，未选的仍保留。

**荣耀 MagicOS 11**　打开「设置 → 快捷键」，推荐选双击。若有「应用快捷方式」，选「Cashbook → 截图记账」。若只提供「打开应用」，可先在 Cashbook 的截图设置里显示独立的「截图记账」入口，再尝试绑定。系统无法确认触发来源时会多一次点按。若两个入口都没有，可直接用控制中心。

普通打开 Cashbook 不会截屏。实体键能否绑定由机型和系统决定。顶部提示由 Cashbook 绘制，外观与荣耀原生灵动胶囊有差异。详见[荣耀快捷键说明](https://www.honor.com/cn/support/content/zh-cn15911990/)、[灵动胶囊支持范围](https://www.honor.com/cn/support/content/zh-cn15908496/)和 [Android 使用说明](android/README.md)。

## 迁移与备份

1. 在旧版「设置 → 导出 JSON」保存完整账本。已有最新备份可直接使用。
2. Android 1.3 启用新的应用 ID 和签名，与旧版同名并存。系统无法用新签名覆盖旧包。iPhone 请先从桌面图标打开应用。
3. 空账本点首页「导入备份」，已有账本点「设置 → 导入 JSON」。导入合并新流水，跳过相同 ID 或相同来源的记录，保留原有流水。
4. 核对总笔数、最早和最晚日期、各月收支。确认后再移除旧版。识别功能需要重新填写密钥。

**各设备独立保存，不自动同步。** JSON 是已入账流水的迁移文件，包含原币、汇率和流水所用分类，不含 API 密钥、费用历史、未使用的分类、待核对草稿和原始图片。相同 ID 的修改不会覆盖对端记录。建议确定一个主账本，定期导出到可信位置。卸载、清除网站数据、换手机或更换签名前请先备份。文件包含明文交易信息，请勿上传到公开仓库或问题反馈区。

## 隐私与费用

手动输入、日历和统计在本机处理。使用智能功能时，应用按需把所选图片、语音、对话草稿和分类发给 DeepSeek。历史汇率查询通过 DeepSeek Fetch 读取 Frankfurter 的币种和日期报价。

截图功能默认关闭。启用后，每次主动触发只请求一次屏幕截图，不持续监视、不读取控件树、不代替用户点击。Cashbook 不保存截图原图，只保存结构化流水、待核对信息和用于去重的摘要。截图可能包含姓名、余额和订单号，**触发前请确认画面适合发送**。请避开密码、验证码和聊天页面。受系统保护的页面请改用手动记账。已发出的请求即使取消入账也可能产生费用。

「设置 → API 费用」按月展示本机用量、分类费用和最近 20 次调用。1.3 采用 [DeepSeek 官方人民币单价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) 估算，高峰时段或语音优惠可能显示区间。未返回用量的请求单独提示。余额沿用账户结算币种，实际扣款以服务商账单为准。AI 可能识别错误，建议定期对账。

## 版本沿革

本项目从 [dingdangdog/cashbook](https://github.com/dingdangdog/cashbook) 分支发展而来。早期工作围绕自建网页账本展开，后来将存储、记账和识别移到手机。现在的移动端有独立版本号，手机使用不依赖原服务。原项目的服务端代码和 [MIT 许可](LICENSE) 仍保留。

### 1.3　每日收支、快捷记账与 iPhone　2026-12-19

- 重新设计手机首页，增加按日分组、支出日历、按天补记和整日汇总。支持按月、按分类、按日交叉查看。
- 新增 iPhone 主屏幕版和 Swift 原生工程，复用账本格式、输入界面与计费规则。补充离线缓存、文件导入导出、钥匙串与重启读写检查。
- 安卓增加按次截图、控制中心、可选快捷键入口、顶部胶囊、疑似重复对照与持久保存的待核对列表。
- 增加逐项高亮、默认值、错误定位和人工核对。API 账单改用人民币估算。新签名版本在首页提供备份迁移入口。

[发布说明和校验值](https://github.com/Alanthu123/cashbook/releases/tag/mobile-v1.3) · [日历、iPhone 与计费](https://github.com/Alanthu123/cashbook/commit/6de428cb8913ea1e0a6f4dd274530c196abaed00) · [截图与表单核对](https://github.com/Alanthu123/cashbook/commit/d327310362196116c60521df139e2548a6f056e4)

### 1.2　批量导入与分类　2026-12-01

- 相册和文件支持多选、追加、失败重试。账单优先采用实付人民币，外币按交易日换算。
- 增加 11 个支出分类、自定义分类、分类筛选、按日折线图和柱状图。导入备份后立即刷新分类。
- 加入左滑编辑与删除、删除确认、按住录音、松开发送和实时音量条。该版本沿用 1.1 的签名与应用 ID。

[Android 1.2 发布记录](https://github.com/Alanthu123/cashbook/releases/tag/android-v1.2)

### 1.1　独立的手机本地账本　2026-12-01

将流水迁入手机 SQLite，加入离线手动记账、手机直连 DeepSeek、语音和文字连续修正、图片草稿、历史汇率及 API 用量。密钥通过 Android Keystore 加密保存，账本可单独导出。

[查看 1.1 变更](https://github.com/Alanthu123/cashbook/commit/7376e8c38740d70273a326898e57df44cc0171b9)

### 1.0　Android 入口和备份格式　2026-12-01

首个 Android 客户端连接自建 Cashbook 服务。增加本机存储统计和带版本号的 JSON 备份，保留旧流水数组的导入能力，随后修正文件选择器中的导出文件名。

[Android 客户端](https://github.com/Alanthu123/cashbook/commit/16b145bf98e1c16f2085d7fb7133cbbbe019878f) · [文件名修正](https://github.com/Alanthu123/cashbook/commit/f84e03466835c6472bf95e27b73c56e9e718ee73)

### 早期网页分支　2026 年 11 月至 12 月

在原有网页流水中加入 DeepSeek 小票识别、语音录入、草稿确认、原币与汇率字段，统一用人民币展示支出和汇总，并改善弹窗和键盘焦点。

[网页智能记账合并记录](https://github.com/Alanthu123/cashbook/pull/1) · [当时的服务端说明](https://github.com/Alanthu123/cashbook/blob/614e1def64f8ec4a7a75866cec49370d13067602/README.md)

## 开发与验证

- [Android 工程和签名说明](android/README.md) · [iOS 与主屏幕版构建说明](ios/README.md)
- [共享手机界面](android/app/assets) · [本地账本和离线构建](mobile) · [识别提示词](shared/cashbook-prompts.json)
- [iPhone 模拟器构建记录](https://github.com/Alanthu123/cashbook/actions/runs/50486785801) · [1.3 校验文件](https://github.com/Alanthu123/cashbook/releases/download/mobile-v1.3/SHA256SUMS.txt)

1.3 的验证包括安卓模拟器并存与迁移、快捷触发和核对流程、iPhone 模拟器重启、WebKit 与 Chrome 离线读写。截图验证使用虚构交易和模拟响应。荣耀实体键适配和真实模型的识别准确率仍需真机使用验证。
