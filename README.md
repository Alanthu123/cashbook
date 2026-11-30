<div align="center" style="display:flex;align-items:center;justify-content:center;">
<img src="/public/logo.png" width="80px" alt="cashbook" />
<h1>Cashbook</h1>
</div>

<p align="center">
  <img alt="release" src="https://img.shields.io/github/v/release/dingdangdog/cashbook" />
  <img alt="stars" src="https://img.shields.io/github/stars/dingdangdog/cashbook" />
  <img alt="dorks" src="https://img.shields.io/github/forks/dingdangdog/cashbook" />
</p>
<p align="center">
  <img alt="issues-open" src="https://img.shields.io/github/issues/dingdangdog/cashbook?color=important" />
  <img alt="issues-close" src="https://img.shields.io/github/issues-closed/dingdangdog/cashbook?color=green" />
  <img alt="license" src="https://img.shields.io/badge/license-MIT-yellow.svg" />
  <img alt="Docker Pulls" src="https://img.shields.io/docker/pulls/dingdangdog/cashbook.svg" />
<!--   <img alt="GitHub Releases Download" src="https://img.shields.io/github/downloads/dingdangdog/cashbook/total.svg" /> -->
</p>

**重要声明：**
1. **本仓库不再增加新功能，只做BUG维护，并且随时可能停更~**；
2. **本仓库即便维护，也只会维护主分支（Postgre数据库），其他分支有需要者请自行拉取维护~**
3. **新仓库 https://github.com/dingdangdog/Jimily-release 正在建设中~**


记米粒（Jimily）在线体验：https://jimily.oldmoon.top (体验账号: `jimilydemo`/`jimily2026`)

- 官方文档站：[https://doc.cashbook.oldmoon.top](https://doc.cashbook.oldmoon.top)
- 在线体验：[cashbook.oldmoon.top](https://cashbook.oldmoon.top/) (体验账号: `cashbook`/`cashbook`)
- QQ交流群：`564081656`

## 简述（Description）

Cashbook记账本。

- 在数据记录上追求简单、易用、自主可控；
- 在统计分析上力求清晰、美观、简洁有效。

**重要提示：如果需要部署到公网，请自行修改各类环境变量！！！**  
（如：后台账号密码、数据库密码等）

## 开始使用（Get Started）

- [使用说明](https://doc.cashbook.oldmoon.top/guide/)
- [部署手册](https://doc.cashbook.oldmoon.top/deploy/)
- [开发指南](https://doc.cashbook.oldmoon.top/development/)
- [常见问题](https://doc.cashbook.oldmoon.top/question/)

## 版本对照表

请阅读下面的版本对照表，选择适合你的版本进行部署！

|latest|指定版本|数据库|系统自适应|
|---|---|---|---|
|latest|4.3.0|Postgresql|x86/arm64|

详情请查看 [DockerHub](https://hub.docker.com/repository/docker/dingdangdog/cashbook/tags)

## 主要功能

- [x] 前台后台分离，独立后台方便对系统进行管理；
- [x] 前台注册功能；
- [x] 明暗主题；
- [x] `Docker` 部署；
- [x] 支持 *支付宝CSV* 账单文件导入；
- [x] 支持 *微信CSV* 账单文件导入；
- [x] 支持 *京东金融CSV* 账单文件导入；
- [x] 三方数据导入时，消费类型自动转换（可以自行配置转换结果）；
- [x] 支持 *模板导入* ；
- [x] 直观的消费日历看板；
- [x] 月度账单分析（后期集成个AI？）；
- [x] 美观的数据分析图表，包括图标如下：
  - [x] 支出类型统计饼图；
  - [x] 支付方式统计饼图；
  - [x] 每日流水统计曲线图；
  - [x] 每月流水统计柱状图；
  - [x] 流水归属统计饼图；
- [x] 多用户模式，用户之间数据隔离；
- [x] 多账本模式，账本之间数据独立；
- [x] 需要数据库：Postgre/Mysql/SqlServer/Sqlite数据库；
- [x] 可以上传小票图片；
- [x] 账本数据快速迁移（账本数据导入/导出）；
- [x] 系统数据快速迁移（系统数据导入/导出）；
- [x] 自助平账（收入/支出抵消）；
- [x] 共享账本（多用户共用一个账本）；
- [x] WEB移动端适配；
- [ ] 主题系统（没做过，不会做，但想做）；
- [ ] ……

## 智能记账

在「流水 → 智能记账」打开语音或文字记账，也可以从「导入导出 → 图片账单导入」选取多张收据或截图。首次使用时，在面板里的「设置密钥」填入 [DeepSeek API 密钥](https://platform.deepseek.com/api_keys)。密钥只保留在当前打开的流水页。使用识别时，选定的图片、语音或对话内容会发送给 DeepSeek，API 调用由该密钥所属账户计费。

- **语音记账**需要 HTTPS 或 localhost 和麦克风权限。点「开始说话」，说“今天中午在食堂花了十八元”，点「停止并发送」。系统转写并生成草稿，可继续说“改成二十元”，也可以用文字或直接修改草稿。勾选朗读后，助手会尝试播放语音回复。
- **图片导入**支持 JPG、PNG、WebP 和 GIF，每批最多选 30 张，每张不超过 10 MB。某张图片识别失败时可单独重试。对识别不清的日期、金额或币种，可在草稿里手动补充。批量确认会跳过同一账本里已经录过的相同图片条目。识别时使用的原图可在导入面板查看，如需长期保留可使用流水原有的小票附件功能。
- **外币换算**按交易日期把 USD、GBP、JPY 等币种折合成人民币。流水列表、日历总支出和报表金额统一用人民币。原金额、原币、汇率及其日期可在入账预览和流水编辑中查看，也可随 JSON 导出备份。当天没有报价时采用服务商返回的较早参考汇率，有效历史汇率缺失时请核对日期和币种。[Frankfurter 历史汇率说明](https://frankfurter.dev/methodology/)

这项功能使用 [DeepSeek 图像接口](https://api-docs.deepseek.com/guides/vision/)、[语音识别接口](https://api-docs.deepseek.com/guides/asr/)和[语音合成接口](https://api-docs.deepseek.com/guides/tts/)。自行部署时需要让 Cashbook 服务访问 `api.deepseek.com` 和 `api.frankfurter.dev`。使用 Docker 的部署可从本仓库构建新镜像（`docker build -t cashbook-local:smart-entry .`），然后把现有 Compose 中的 Cashbook 镜像改为 `cashbook-local:smart-entry` 并重新启动。继续使用现有数据库和数据卷。数据库迁移默认在应用启动时应用，如部署关闭了自动迁移，请先用 `npx prisma migrate deploy` 更新数据库。

## Android 客户端

Android 1.1 支持手机本地账本、DeepSeek 图片和语音记账以及本机 API 费用估算。手动人民币记账可以离线使用，识别时填写自己的 DeepSeek API 密钥。顶部「存储」可查看手机上的应用和数据总占用。版本更新可用同签名的新 APK 覆盖安装。[Android 构建与版本维护](android/README.md)

## Star

[![Star History Chart](https://api.star-history.com/svg?repos=dingdangdog/cashbook&type=Date)](https://star-history.com/#dingdangdog/cashbook&Date)

## 贡献者（Contributor）

<a href="https://github.com/dingdangdog/cashbook/graphs/contributors"><img src="https://contrib.rocks/image?repo=dingdangdog/cashbook" /></a>

<!-- ### 开发工具（Tools）

<div style="display:flex; align-item:left">
<a href='https://www.jetbrains.com/community/opensource' ref='nofollow'><img src='https://github.com/gilbarbara/logos/blob/main/logos/webstorm.svg' width='60px' height='60px'/></a> &nbsp;
<a href='https://www.jetbrains.com/community/opensource' ref='nofollow'><img src='https://github.com/gilbarbara/logos/blob/main/logos/goland.svg' width='60px' height='60px'/></a> &nbsp;
<a href='https://www.jetbrains.com/community/opensource' ref='nofollow'><img src='https://github.com/get-icon/geticon/blob/master/icons/intellij-idea.svg' width='60px' height='60px'/></a> &nbsp; 
<a href='https://code.visualstudio.com/'><img src='https://github.com/get-icon/geticon/blob/master/icons/visual-studio-code.svg' width='60px' height='60px'/></a>
</div> -->
