# Cashbook · 随手账本 iPhone 版

[Safari 打开主屏幕版](https://alanthu123.github.io/cashbook/) · [1.3 安装文件](https://github.com/Alanthu123/cashbook/releases/tag/mobile-v1.3) · [项目与更新历史](../README.md)

## 推荐安装方式

1. 在 iPhone 上用 Safari 打开上方链接。若在微信内打开，先从菜单选「在 Safari 中打开」。
2. 点「分享 → 添加到主屏幕」。如果系统显示「作为网页 App 打开」，保持开启。
3. 从桌面点 Cashbook，首次联网打开，在「设置」中确认「离线记账已就绪」。
4. 空账本点「导入备份」，从「文件」中选取 Cashbook 的 JSON。已有数据时从「设置 → 导入 JSON」进入。核对提示中的总笔数和各月金额。

主屏幕版是可离线使用的网页应用，安装不需要证书。标签页与桌面应用可能分别保存数据，建议固定使用桌面入口。如果已在 Safari 标签页记账，请先从那里导出，再在桌面版导入。更新时可在联网状态下关闭旧页面和桌面应用，再从图标打开。无需删除应用或清除网站数据。

## 本机数据和智能记账

- 主屏幕版使用 IndexedDB 存储账本，Service Worker 缓存静态应用文件。普通手动记账和查看日历可离线完成，密钥只在本次打开期间保留。
- 「设置 → 导出 JSON」可通过系统分享菜单存储到「文件」，也可在下载列表中查看。JSON 仅含已入账流水和随流水保存的汇率、分类等信息。请定期备份，清除网站数据或移除主屏幕应用可能导致本机账本丢失。
- Android、iPhone 主屏幕版和 iOS 原生版各自保存数据，不会自动同步。导入会跳过相同 ID 或相同来源的流水，不能用来覆盖对端已经修改的同一笔。
- 图片、语音和文字整理需要自己的 [DeepSeek 密钥](https://platform.deepseek.com/api_keys) 和网络。使用时，所选内容与相关草稿或分类直接发送至官方接口。费用按人民币估算。AI 输出可能有误，保存前请核对金额、日期、收支方向和币种。
- 红色为待填写或修正，橙色为待核对。点「定位」可跳转。缺失的金额需手填。iPhone 可以从相册选已保存的截图进行识别，跨应用快捷截屏功能仅提供给 Android。

## iOS 原生应用

[Cashbook-iOS-1.3-unsigned.ipa](https://github.com/Alanthu123/cashbook/releases/download/mobile-v1.3/Cashbook-iOS-1.3-unsigned.ipa) 为 iOS 16 及以上的 arm64 设备构建，**未签名，无法在 Safari 中直接安装**。原生应用用 Swift 和 WKWebView 加载随包提供的界面。账本通过加保护的文件原子写入，密钥保存在仅当前设备解锁时可用的钥匙串中，语音和文件选择由系统处理。

若使用 Mac 和 Xcode 安装，先在仓库根目录运行以下命令。

```bash
node mobile/build.mjs --ios
open ios/Cashbook.xcodeproj
```

选择 Cashbook 目标，在 Signing & Capabilities 中选自己的开发团队和可用的 Bundle Identifier，连接 iPhone 后运行。签名有效期由账号类型决定。更换签名团队、标识符或卸载应用前，请导出 JSON。请勿将开发证书、私钥或 Apple 账号密码提交到仓库。

## 构建与测试

主屏幕版构建只用 Node.js 内置模块。推荐 Node.js 22 或更新版本。

```bash
node --test mobile/test.mjs
node mobile/build.mjs
```

将 `mobile/dist/` 内的静态文件部署到 HTTPS 站点，或在本机用 localhost 预览。不要发布仓库根目录、私有备份或构建凭据。主屏幕版和 iOS 原生版都复用 [Android 的共享界面](../android/app/assets)。构建脚本会移除仅 Android 可用的截图入口。

macOS 上还可以通过以下命令构建设备 IPA，并在安装了 iOS 模拟器的 Xcode 环境中执行两次启动检查。

```bash
bash ios/build.sh --test
```

也可以在 [Cashbook iOS 工作流](https://github.com/Alanthu123/cashbook/actions/workflows/ios.yml) 手动构建。自动检查包括虚构流水的月、日汇总，表单缺项提示，应用重新启动后的数据、钥匙串读写和日历界面。调试数据仅在显式启用测试参数的模拟器调试构建中使用。

[1.3 构建及模拟器检查](https://github.com/Alanthu123/cashbook/actions/runs/50486785801) · [Apple 的主屏幕网页应用说明](https://support.apple.com/zh-cn/guide/iphone/iph42ab2f3a7/ios)
