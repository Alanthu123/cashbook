# Cashbook Android

Android 客户端连接自行部署的 Cashbook 服务。首次打开 APK 时输入服务器首页地址，例如 `https://cashbook.example.com`。连接后可以在顶部「服务器」里更改地址。语音记账使用受信任的 HTTPS 连接。开发时也可连接手机自身的 localhost。Android 8.0 及以上可安装，APK 使用设备自带的 Android System WebView。

## 手机存储

在首次连接屏幕或连接后的顶部点「存储」。页面显示应用本体、应用数据、其中的缓存，以及本体和数据之和。缓存属于应用数据，合计只计一次。刷新时从 Android 读取当前包的实际用量，无需访问其他应用的用量权限。放在公共目录的导出文件以及服务器端账本分别由对应设备管理。

## 版本与数据

- Android 发布参数在 [version.properties](version.properties) 中。保持 `applicationId` 和签名证书指纹一致，每次发布递增 `versionCode`。例如 1.0 使用 10000，1.1 可以使用 10100。用同一个签名密钥构建，Android 安装器可以直接将已安装的 1.0 更新为 1.1。操作系统保留应用私有数据，包括已填写的服务器地址和同一服务的 WebView 数据。
- 签名密钥和密码应独立保存在本机或密码管理器中。发布只分发已签名 APK。仓库记录的是公开证书指纹，构建脚本会校验签名，与旧版本不一致时停止输出。
- PostgreSQL 保存账本、用户及流水，小票二进制文件存放在服务端数据目录。升级服务端程序时挂载原 PostgreSQL 数据卷和小票数据卷，由 `prisma/migrations` 负责数据库结构变化。升级 APK 时继续连接同一服务，即可使用原有账本。
- 「流水 → 导入导出 → JSON 导出」导出当前筛选范围的流水。导出文件有独立的 `schemaVersion`，与 APK 版本分别管理。第一次正式格式为 `cashbook.ledger` 版本 1，兼容旧版直接输出流水数组的 JSON。全量备份前清除流水筛选，另外备份服务器的小票文件。应用内可保存 32 MB 以内的网页导出文件，更大的备份可在服务器或浏览器中整理。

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
  -KeyStore 'D:/private/cashbook-android.p12' -Output 'Cashbook-Android-1.0.apk'
```

签名别名为 `cashbook-android`。构建会校验 APK 对齐、签名和证书指纹。需要非交互构建时，可以通过安全的构建环境注入 `CASHBOOK_ANDROID_SIGNING_PASSWORD`。APK 版本升级和服务器数据格式升级分别发布。

[Android 应用更新规则](https://developer.android.com/google/play/app-updates) · [Android 应用存储统计](https://developer.android.com/reference/android/app/usage/StorageStats)
