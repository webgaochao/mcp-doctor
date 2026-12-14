# Changelog

本项目变更记录遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 规范，版本号遵循 [Semantic Versioning](https://semver.org/)。

## [0.2.0] - 2026-12-14

### Added
- 零依赖原生支持 OpenAI Codex CLI 的 `config.toml`（`[mcp_servers.<name>]`、`env`、`http_headers`、多行数组、带引号表名与内联表），打通 `check`、`audit`、`redact` 与跨格式（JSON vs TOML）`diff`，且避免误报 `env_http_headers`（PR #7）。
- 新增 `examples/codex.config.toml` 脱敏示例配置并导出 `parseTomlConfig()` / `stripJsonCommentsAndTrailingCommas()` API。
- 新增完整规则参考手册 [docs/rules.md](docs/rules.md)，涵盖 `MCP001`–`MCP011` 与 `SEC001`–`SEC007` 的触发条件、脱敏反例与修复示例（PR #8，Closes #4）。

### Fixed
- 规范化 `package.json` 中的 `bin` 路径（移除 `./` 前缀）以消除 npm 11 打包告警，并在 `publishConfig` 中显式锁定官方源 `https://registry.npmjs.org/`。

## [0.1.1] - 2026-12-14

### Added
- `parser` 支持零依赖解析带 `//` 行注释、`/* ... */` 块注释及尾逗号的 JSONC 配置文件（PR #5，Closes #2）。
- `check` 与 `audit` 命令新增 `--ignore-rule <ids>` 参数及 API `ignoreRules` 选项，支持大小写不敏感的规则过滤与同步重算摘要/退出码（PR #6，Closes #3）。

### Changed
- 将 npm 包名调整为 `@webgaochao/mcp-doctor` 并配置 `publishConfig.access = "public"`，避免与公共注册表同名包冲突。

## [0.1.0] - 2026-12-14

### Added
- 零第三方运行时依赖的 `mcp-doctor` CLI 与 ESM API（支持 Node.js `>=20`），附带 `types/index.d.ts` 类型声明。
- `check` 命令：支持 `mcpServers`、`servers`、`mcp.servers` 三种配置格式，提供 `MCP001`–`MCP011` 结构、URL 协议、本机 PATH/路径与占位符校验。
- `audit` 命令：提供 `SEC001`–`SEC007` 安全审计规则（已知平台密钥格式、硬编码认证头、敏感字段明文、非本地明文协议、URL 凭据、本机个人路径与未锁版本 `npx`/`uvx` 包），且报告输出自动脱敏。
- `redact` 命令：一键脱敏敏感凭据与本机用户路径，支持 `--out` 写入安全模板文件与 `--keep-paths`。
- `diff` 命令：支持跨客户端/跨环境 MCP 配置对比，自动脱敏敏感字段差异。
- 报告渲染支持 `text`、`json`、`github`（GitHub Actions 注解）三种格式及标准 CI 退出码（`0`/`1`/`2`）。
- 完整 `node:test` 单元与 CLI 集成测试、GitHub Actions CI 工作流及开源贡献/安全文档。
