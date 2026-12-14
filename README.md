# mcp-doctor

> **English Summary**: Zero-dependency Node.js CLI & library to validate, security-audit, redact, and diff MCP (Model Context Protocol) configuration files (`mcpServers`, VS Code `servers`, and OpenAI Codex `config.toml`) across Codex, Claude Code, Cursor, and Windsurf — with built-in JSON and GitHub Actions annotations.

**零依赖的 MCP（Model Context Protocol）配置诊断、密钥防泄漏审计、脱敏导出与跨客户端差异比对 CLI 工具。**

当你同时使用 Codex、Claude Code、Cursor、VS Code 等 AI 编程客户端时，很容易遇到 MCP 配置结构失效、本地命令路径找不到、明文 API Key 误提交进仓库、或不同客户端配置漂移的问题。`mcp-doctor` 用一条命令在本地或 CI 中自动拦截这些问题。

---

## 核心功能

- **`check` 配置诊断**：兼容常见 MCP 客户端配置结构（`mcpServers`、VS Code `servers`、`mcp.servers` 与 **OpenAI Codex `config.toml` `[mcp_servers.<name>]`**）及 JSONC 注释/尾逗号，检查合法性、传输字段完整性、本机 `PATH`/脚本路径存在性与未替换占位符。
- **`audit` 安全审计**：识别疑似硬编码凭据（OpenAI / Anthropic / GitHub / AWS / Slack / Private Key / Bearer Token）、未加密非本地 `http://` 或 `ws://` 端点、URL 凭据参数、本机个人绝对路径及未锁版本的 `npx`/`uvx` 包；报告输出自动脱敏，避免 CI 日志二次泄漏。
- **`redact` 一键脱敏**：将真实配置中的密钥和本机主目录路径自动替换为 `${ENV_VAR}` 与 `<HOME>`，快速生成可安全提交到 Git 的 `mcp.example.json`。
- **`diff` 跨配置比对**：对比两份不同客户端或不同环境的 MCP 配置差异（敏感字段值自动脱敏展示）。
- **零第三方运行时依赖**：仅依赖 Node.js (`>=20`) 内置标准库，支持 `text` / `json` / `github`（GitHub Actions 注解）/ `sarif`（SARIF 2.1.0）四种输出格式。

---

## 快速开始

### 环境要求

- Node.js `>= 20.0.0`

### 本地安装与试跑

```bash
git clone https://github.com/webgaochao/mcp-doctor.git
cd mcp-doctor

# 1. 运行自动化测试套件
npm test

# 2. 对合规示例配置执行诊断
node bin/mcp-doctor.js check examples/mcp.valid.json --no-path-check

# 3. 对包含隐患的示例配置执行安全审计
node bin/mcp-doctor.js audit examples/mcp.insecure.json

# 4. 生成可安全提交到 Git 的脱敏模板
node bin/mcp-doctor.js redact examples/mcp.insecure.json --out /tmp/mcp.example.json

# 5. 对比两份 MCP 配置文件差异（支持 JSON 与 Codex TOML 跨格式对比）
node bin/mcp-doctor.js diff examples/mcp.valid.json examples/codex.config.toml

# 6. 诊断与审计 OpenAI Codex config.toml
node bin/mcp-doctor.js check examples/codex.config.toml --no-path-check
node bin/mcp-doctor.js audit examples/codex.config.toml
```

如需全局命令体验，可在仓库目录执行一次：

```bash
npm link
mcp-doctor --help
```

---

## 终端输出示例

```text
$ node bin/mcp-doctor.js audit examples/mcp.insecure.json
MCP 安全审计报告 — examples/mcp.insecure.json
格式: mcpServers | Servers: 3 | Errors: 2 | Warnings: 3 | Info: 1

[WARN ] SEC003 (mcpServers.local-tool.env.OPENAI_API_KEY)
  问题: 敏感字段 `OPENAI_API_KEY` 疑似包含硬编码凭证（长度 43，已脱敏）。
  建议: 建议将值替换为 `${OPENAI_API_KEY}` 并通过系统环境变量提供。
[WARN ] SEC006 (mcpServers.local-tool.args[0])
  问题: 参数 args[0] 包含本机用户主目录绝对路径。
  建议: 提交到仓库前请替换为占位符或项目相对路径。
[ERROR] SEC002 (mcpServers.remote-api.headers.Authorization)
  问题: 认证请求头 `Authorization` 包含疑似硬编码明文凭证（已脱敏）。
  建议: 请改用 `Bearer ${API_TOKEN}` 等环境变量占位符，或运行 `mcp-doctor redact` 脱敏。
[ERROR] SEC004 (mcpServers.remote-api.url)
  问题: 远端 MCP 端点使用了未加密协议 "http:"（主机：mcp.example.com）。
  建议: 请升级为 `https://` 或 `wss://`，避免工具调用与认证信息明文传输。
```

---

## 命令速查与退出码

| 命令 | 说明 | 常用选项 |
| :--- | :--- | :--- |
| `mcp-doctor check <file>` | 校验配置结构、命令与路径可用性 | `--format text\|json\|github\|sarif`、`--strict`、`--no-path-check`、`--ignore-rule <ids>` |
| `mcp-doctor audit <file>` | 检测密钥泄漏、明文传输与路径风险 | `--format text\|json\|github\|sarif`、`--strict`、`--ignore-rule <ids>` |
| `mcp-doctor redact <file>` | 生成脱敏后的安全示例配置 | `--out <path>`、`--keep-paths`、`--format text\|json` |
| `mcp-doctor diff <left> <right>` | 对比两份 MCP 配置差异 | `--format text\|json` |

**退出码说明**：
- `0`：检查通过或操作成功
- `1`：检出 `error`（启用 `--strict` 时检出 `warn` 也返回 `1`）
- `2`：参数错误、文件不可读或 JSON 解析失败

---

## 规则一览

- **结构与路径检查（`check`）**：`MCP001` 缺失根节点、`MCP002` 空服务列表、`MCP003` 非对象条目、`MCP004` 缺失 `command`/`url`、`MCP005` 传输模式歧义、`MCP006` 非法 `args`、`MCP007` 非法 `env`/`headers`/`http_headers`、`MCP008` 非法 URL/协议、`MCP009` 找不到可执行命令、`MCP010` 找不到本地脚本路径、`MCP011` 空值或未替换模板占位符。
- **安全审计（`audit`）**：`SEC001` 命中已知高危云/平台密钥格式、`SEC002` 硬编码认证请求头、`SEC003` 敏感字段疑似明文凭证、`SEC004` 非本地明文 `http://`/`ws://`、`SEC005` URL 嵌入认证或敏感查询参数、`SEC006` 本机个人主目录绝对路径、`SEC007` `npx`/`uvx` 未固定版本号。
- 每条规则的详细触发条件、脱敏反例与修复写法请查阅 **[规则参考手册（docs/rules.md）](docs/rules.md)**。

---

## GitHub Actions CI 集成示例

```yaml
- name: Audit MCP configuration
  run: node bin/mcp-doctor.js audit .vscode/mcp.json --format github --strict
```

如需接入 GitHub Security / Code Scanning，可导出标准 SARIF 2.1.0 报告并上传：

```yaml
- name: Audit MCP configuration (SARIF)
  run: node bin/mcp-doctor.js audit .vscode/mcp.json --format sarif > mcp-doctor.sarif
  continue-on-error: true

- name: Upload SARIF to GitHub Code Scanning
  uses: github/codeql-action/upload-sarif@v3
  with:
    sarif_file: mcp-doctor.sarif
```

---

## 编程式 API 调用

```js
import { loadConfigFile, checkConfig, auditConfig, redactConfig } from "@webgaochao/mcp-doctor";

const parsed = await loadConfigFile("./examples/mcp.valid.json");
const checkReport = checkConfig(parsed, { checkPath: false });
const auditReport = auditConfig(parsed);
const { redactedJson } = redactConfig(parsed);
```

---

## 路线图与参与贡献

- 版本路线图与计划特性见 [docs/roadmap-and-issues.md](docs/roadmap-and-issues.md)（计划在 `v0.2.0` 支持真实 stdio/HTTP MCP 握手与 `tools/list` 连通性探测）。
- 欢迎提交 Issue 与 Pull Request，参与前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。
- 发现安全问题请按 [SECURITY.md](SECURITY.md) 指引私下报告。
- 版本变更记录见 [CHANGELOG.md](CHANGELOG.md)。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
