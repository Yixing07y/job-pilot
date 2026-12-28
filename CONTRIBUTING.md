# 贡献指南

感谢你愿意改进 JobPilot 求职助手。提交修改前请先阅读以下约定。

## 开发前

- 先在 Issue 中描述问题或方案，避免重复工作。
- 不要提交真实 API Key、简历、Cookie、账号信息或本地数据库。
- 涉及 BOSS 页面结构、选择器或风控逻辑的修改，请尽量附带脱敏后的 fixture 或 DOM 结构说明。

## 本地开发

```bash
pnpm install
pnpm run dev
```

验证修改：

```bash
pnpm test
pnpm run test:integration
pnpm run compile
pnpm run build
pnpm run build:edge
```

## 代码约定

- 使用 TypeScript 与 Vue 3 `<script setup>`。
- 业务逻辑放在 `src/services/`、`src/core/` 与 `src/boss/`，UI 组件尽量只做展示和交互。
- 新增核心行为时补充单元测试；修复 BOSS 页面适配时补充 fixture 测试。
- 涉及存储结构变化时，必须提供 IndexedDB 升级兼容逻辑与测试。
- 提交信息使用英文，推荐 Conventional Commits：`feat:`、`fix:`、`docs:`、`test:`、`chore:`。

## Pull Request

- 说明改动目的、涉及功能与风险。
- 列出执行过的测试命令。
- UI 改动建议附截图或说明。
- 不要在 PR 描述或代码中包含真实密钥、个人信息或 BOSS 账号信息。

## 安全与隐私

请勿在公开 Issue 中粘贴 API Key、简历原文、Cookie、验证码或带个人信息的截图。安全问题请按 [SECURITY.md](./SECURITY.md) 的方式反馈。
