# 求职筛选助手

[![CI](https://github.com/Yixing07y/resume-sender/actions/workflows/ci.yml/badge.svg)](https://github.com/Yixing07y/resume-sender/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

本地优先的 Chrome / Edge Manifest V3 扩展：根据简历与自定义求职条件，在 BOSS 直聘网页端筛选岗位，经过硬门槛与 AI 语义复筛后进入待投队列，并按安全限额受控地自动打招呼。

> 项目名称是 `resume-sender`，当前实现的是**受控投递 / 自动打招呼**，不会自动发送附件，也不会自动聊天。

## 功能特性

- **简历与能力画像**
  - 支持 PDF、DOCX 上传或直接粘贴文本
  - AI 解析简历，生成能力画像与筛选条件初稿
  - 支持人工编辑并确认保存
- **岗位发现与筛选**
  - 条件搜索、首页推荐、自定义关键词、城市、求职类型
  - BOSS 原生筛选：公司规模、融资阶段、公司行业、薪资区间
  - 卡片粗筛 → 完整 JD 硬门槛 → AI 语义复筛 → 去重
  - 同岗位 / 同 HR / 同公司同岗位窗口去重
  - 查询结果缓存，减少重复评估
- **待投队列与投递**
  - 仅筛选模式：只入队，不投递
  - 筛选且投递模式：流式执行，通过筛选的岗位立即投递
  - 一键投递待投队列：不重新搜索、不扫描新岗位，队列清空后自动停止
  - 队列状态区分：待投 / 投递中 / 已投递 / 结果未知 / 失败
  - 结果未知项支持人工确认；手动跟进与评估失败独立管理
- **安全与风控**
  - 每日上限、单轮上限、候选上限、随机间隔、批次休息
  - 识别 BOSS 每日 150 次投递上限并自动暂停
  - 识别验证码、登录失效、安全验证页、频率限制等风控信号并暂停
  - 停止按钮可中断进行中的 AI 请求和等待间隔
- **可观测性**
  - Popup 显示当前筛选/投递岗位、最近 8 条岗位操作明细
  - Dashboard 提供档案与条件、队列与投递、运行历史、操作日志、设置
  - 记录任务、岗位处理、投递尝试、操作日志与时间信息
- **本地优先**
  - 简历、API Key、条件、队列与记录均保存在浏览器本地
  - 无遥测、无第三方统计、无自建服务器

## 风险提示

- BOSS 直聘用户协议可能限制第三方工具接入，自动投递存在被限流、临时封禁等账号风险。
- 本项目只降低触发风控的概率，**不保证不会触发风控**。
- 默认只点击“立即沟通”，发送 BOSS 中已设置的招呼语；不自动发附件、不自动聊天。
- 首次使用请只运行“仅筛选”，确认筛选准确性，并设置极小的每日限额。
- 因页面结构、账号状态或接口变化导致的失败，需要人工核对 BOSS 页面。

## 环境要求

- Chrome 或 Edge（Manifest V3）
- Node.js 22+
- pnpm 12+
- 一个 OpenAI 兼容的 AI 接口（Base URL / API Key / Model）
- 已登录的 BOSS 直聘网页端账号

## 开发

```bash
pnpm install
pnpm test
pnpm run test:integration
pnpm run compile
pnpm run build
pnpm run build:edge
```

构建产物：

- Chrome：`.output/chrome-mv3`
- Edge：`.output/edge-mv3`

在浏览器扩展管理页开启“开发者模式”，选择“加载已解压的扩展程序”，加载对应构建目录。

## 使用流程

1. 打开扩展 Popup → “打开面板” → **设置**
2. 配置 OpenAI 兼容接口的 Base URL、API Key、Model，点击“测试连接”，保存设置
3. 调整安全限额，建议首次保持较小值（如单轮 1–2、每日 1–2）
4. 进入 **档案与条件**，上传简历或粘贴文本，点击“AI 解析生成初稿”，检查并保存确认
5. 登录 BOSS 直聘网页端，保持 BOSS 标签页打开
6. 先在 Popup 点击 **开始筛选**，检查队列和拒绝原因
7. 确认无误后，再使用 **开始筛选并投递** 或 **投递待投队列**
8. 在 Dashboard 的 **队列与投递**、**运行历史**、**操作日志** 中检查结果与日志
9. 出现验证码、安全验证或风控提示时，停止任务，人工处理后再重新开始

## 项目结构

```text
src/
  boss/                   BOSS 页面适配、选择器、DOM 提取、搜索 URL、原生筛选
  background/             后台控制器、消息网关
  core/                   类型、默认值、AI 客户端、提示词、硬门槛、去重、决策
  entrypoints/
    background.ts         MV3 Service Worker
    content.ts            BOSS 页面内容脚本
    popup/                Popup UI
    dashboard/            Dashboard UI（档案、队列、历史、日志、设置）
  messaging/              前后台 RPC 协议与处理器
  services/               筛选、评估、投递、安全、简历解析等业务服务
  storage/                IndexedDB 仓储、Chrome 本地设置存储
  ui/                     UI 样式、表单模型、格式化与权限工具
tests/                    单元测试、集成测试与 fixture
docs/                     设计文档与实施计划
```

## 测试

```bash
pnpm test
pnpm run test:integration
pnpm run compile
```

测试覆盖核心筛选流程、AI 评估、硬门槛、去重、队列与投递、停止中断、日志存储、数据库升级、BOSS DOM 提取与搜索 URL 等。

## 已知限制

- 仅支持 BOSS 直聘网页端，不支持移动端或其他招聘平台。
- 单档案、手动触发，无定时任务。
- BOSS 页面结构、接口和风控策略可能随时变化，需要更新 `src/boss/selectors.ts` 并补充 fixture 测试。
- 部分薪资、公司信息或活跃度在页面中可能缺失或被混淆，此时不会强行推断。
- 自动投递会真实发送 BOSS 打招呼，请自行评估账号风险并控制限额。
- 运行期间需保持 BOSS 标签页打开；浏览器回收后台或页面跳转异常时，任务可能暂停并产生“结果未知”记录，需人工核对。

## 隐私与安全

- 数据默认只保存在当前浏览器本地。
- API Key 保存在 `chrome.storage.local`，不会上传到本项目服务器。
- 只有在执行 AI 解析或 AI 复筛时，才会向用户配置的 AI 服务商发送必要内容（简历文本、条件、岗位 JD 等）。
- 详见 [PRIVACY.md](./PRIVACY.md) 与 [SECURITY.md](./SECURITY.md)。

## 参与贡献

欢迎提交 Issue 和 Pull Request，开发与测试约定见 [CONTRIBUTING.md](./CONTRIBUTING.md)。

## 更新记录

见 [CHANGELOG.md](./CHANGELOG.md)。

## 许可证

[MIT](./LICENSE)
