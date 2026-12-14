# Roadmap 与首批 GitHub Issue 模板

> 说明：推送仓库到 `https://github.com/webgaochao/mcp-doctor` 后，可直接用下方文案创建 **1 个置顶 Roadmap Issue** 与 **3 个带 `good first issue` 标签的开放 Issue**，并发布 `v0.1.0` Release。

---

## 1. 置顶 Roadmap Issue（建议 Pin 到仓库顶部）

**标题**：`Roadmap: mcp-doctor v0.1 -> v0.3`

**正文**：
```markdown
本文记录 `mcp-doctor` 未来两个阶段的迭代目标，欢迎在评论区提出你最需要的客户端格式或审计规则。

### v0.1.0（已发布）
- [x] 支持 `mcpServers` / VS Code `servers` / `mcp.servers` 配置解析
- [x] `check`：结构、协议、本机 PATH 与脚本路径检查（`MCP001`–`MCP011`）
- [x] `audit`：高危密钥、认证头、明文传输、本机路径与未锁版本包审计（`SEC001`–`SEC007`）
- [x] `redact`：脱敏导出可提交 Git 的配置模板
- [x] `diff`：跨客户端配置差异对比
- [x] `text` / `json` / `github` 三种输出格式与 GitHub Actions CI

### v0.2.0（开发中）
- [ ] 支持 JSONC（带注释和尾逗号的 `settings.json` / `.vscode/mcp.json`）与 TOML（Codex `config.toml`）解析
- [ ] 新增 `probe` 子命令：可选执行非破坏性的 stdio / Streamable HTTP `initialize` 握手探测与超时检测
- [ ] 支持 `.mcpdoctorrc.json` 忽略规则与自定义严重级别覆盖

### v0.3.0（规划中）
- [ ] 自动发现本机主流客户端配置文件路径（`mcp-doctor scan`）
- [ ] 输出 SARIF 格式以接入 GitHub Code Scanning
- [ ] 提供官方 GitHub Action 封装
```

---

## 2. 首批 3 个 `good first issue` 提案

### Issue A（标签：`good first issue`, `enhancement`）
- **标题**：`支持解析带注释的 JSONC 配置文件（VS Code / Cursor settings.json）`
- **说明**：部分用户会在 `.vscode/mcp.json` 中使用 `//` 行注释或尾逗号，目前 `src/parser.js` 直接调用 `JSON.parse` 会报错。希望在不引入第三方依赖的前提下实现一个轻量的 JSONC 预处理函数，并补充单测覆盖字符串内含 `//`（如 `https://`）的边界用例。

### Issue B（标签：`good first issue`, `enhancement`）
- **标题**：`支持在 CLI 中通过 --ignore-rule 跳过指定规则编号`
- **说明**：例如 `mcp-doctor audit mcp.json --ignore-rule SEC007,SEC006`，便于本地或 CI 按项目需要忽略特定低级别告警，并补充 `test/cli.test.js` 集成测试。

### Issue C（标签：`good first issue`, `documentation`）
- **标题**：`为每条 MCP/SEC 规则补充独立修复示例文档（docs/rules.md）`
- **说明**：将 `MCP001`–`MCP011` 与 `SEC001`–`SEC007` 的触发条件、反例配置（脱敏）与推荐修复写法整理到 `docs/rules.md`，方便用户在 CI 报错时快速查阅。
