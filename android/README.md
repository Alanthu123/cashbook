# Cashbook Android

从 1.1 开始，打开 Android 版即可使用手机本地账本。手动人民币记账可离线使用。使用图片或语音识别时，从「设置」保存 [DeepSeek API 密钥](https://platform.deepseek.com/api_keys)，手机会直连 DeepSeek 的官方接口。密钥使用 Android Keystore 加密保存，账本备份不包含密钥。Android 8.0 及以上可安装，界面使用设备自带的 Android System WebView。

- 「图片导入」可从相册多选，也可分次追加，共最多 30 张。支持 PNG、JPEG、WebP 和 GIF。确认整批选图后再识别，失败的图片可留在队列中重试。
- 微信、支付宝 NFC 等记录明确显示实付人民币时，直接采用实付金额。仅显示外币的流水会自动按交易日通过 [DeepSeek Fetch](https://api-docs.deepseek.com/api/fetch/) 读取 Frankfurter 历史报价。保存前可核对币种、日期、汇率及人民币金额。没有可验证的报价时可手填。
- 「分类统计」可按月切换收支折线图和柱状图，也可查看分类支出、筛选流水或新增分类。内置 11 个支出分类，图片和语音生成的分类在入账前可以修改。旧流水的空分类显示为「未分类」。
- 每笔流水左滑可打开「编辑」和「删除」，删除需再次确认。语音记账按住开始录音，松开发送并生成草稿，音量条随收音变化。也支持轻点开始，再轻点发送。朗读回复可以按需打开。
- 「设置 → API 费用」显示本机逐月用量、按项估算和最近调用。估算依据 2026-12-01 查看时的 DeepSeek 公开美元定价，语音优惠和可能处于高峰的调用以区间呈现。点「查询账户余额」可查看当前密钥关联账户的可用余额。实际扣费以 DeepSeek 账单为准。[DeepSeek 官方定价](https://api-docs.deepseek.com/quick_start/pricing/) · [余额接口](https://api-docs.deepseek.com/api/get-user-balance/)

## 手机存储

在顶部点「存储」。页面显示应用本体、应用数据、其中的缓存，以及本体和数据之和。缓存属于应用数据，合计只计一次。打开面板时自动读取，可点「刷新」重算。手机账本计入应用数据。保存在公共目录里的导出文件和 APK 由文件管理器管理。

## 版本与数据

- Android 发布参数在 [version.properties](version.properties) 中。保持 `applicationId` 和签名证书指纹一致，每次发布递增 `versionCode`。1.0、1.1、1.2 分别使用 10000、10100、10200。覆盖安装会保留已有流水、分类和 Android Keystore 加密的 DeepSeek 密钥。升级后首次打开会清理应用自己的临时缓存和 WebView 缓存。
- 签名密钥和密码应独立保存在本机或密码管理器中。发布只分发已签名 APK。仓库记录的是公开证书指纹，构建脚本会校验签名，与旧版本不一致时停止输出。
- 本地账本库 `cashbook-local.db` 及 API 用量记录由 SQLite 自行维护，数据结构与 APK 版本分别更新。已保存过 1.0 服务器地址的设备可从设置打开原服务账本，也可从原账本导出 JSON 后导入手机。
- 「设置 → 导出 JSON」保存全部本机流水，可用「导入 JSON」恢复。导出文件采用 `cashbook.ledger` 版本 1，兼容旧版网页直接输出流水数组的备份。原始币种、金额和汇率随流水保存。

```json
{
  "format": "cashbook.ledger",
  "schemaVersion": 1,
  "exportedAt": "2026-12-01T00:00:00.000Z",
  "flows": []
}
```

## 在 Windows 构建签名 APK

准备 JDK 21、Android SDK Platform 36 和 Build Tools 36.0.0。从仓库根目录运行以下命令，脚本会提示输入原有签名密码。

```powershell
./android/build.ps1 -SdkRoot 'C:/Android/Sdk' -JavaHome 'C:/Java/jdk-21' `
  -KeyStore 'D:/private/cashbook-android.p12' -Output 'Cashbook-Android-1.2.apk'
```

签名别名为 `cashbook-android`。构建会校验 APK 对齐、签名和证书指纹。需要非交互构建时，可以通过安全的构建环境注入 `CASHBOOK_ANDROID_SIGNING_PASSWORD`。APK 版本升级和服务器数据格式升级分别发布。

[Android 应用更新规则](https://developer.android.com/google/play/app-updates) · [Android 应用存储统计](https://developer.android.com/reference/android/app/usage/StorageStats)
