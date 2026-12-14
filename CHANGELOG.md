# Changelog

本项目变更记录遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 规范，版本号遵循 [Semantic Versioning](https://semver.org/)。

## [0.1.0] - 2026-12-14

### Added
- 零第三方运行时依赖的 `mcp-doctor` CLI 与 ESM API（支持 Node.js `>=20`），附带 `types/index.d.ts` 类型声明。
- `check` 命令：支持 `mcpServers`、`servers`、`mcp.servers` 三种配置格式，提供 `MCP001`–`MCP011` 结构、URL 协议、本机 PATH/路径与占位符校验。
- `audit` 命令：提供 `SEC001`–`SEC007` 安全审计规则（已知平台密钥格式、硬编码认证头、敏感字段明文、非本地明文协议、URL 凭据、本机个人路径与未锁版本 `npx`/`uvx` 包），且报告输出自动脱敏。
- `redact` 命令：一键脱敏敏感凭据与本机用户路径，支持 `--out` 写入安全模板文件与 `--keep-paths`。
- `diff` 命令：支持跨客户端/跨环境 MCP 配置对比，自动脱敏敏感字段差异。
- 报告渲染支持 `text`、`json`、`github`（GitHub Actions 注解）三种格式及标准 CI 退出码（`0`/`1`/`2`）。
- 完整 `node:test` 单元与 CLI 集成测试、GitHub Actions CI 工作流及开源贡献/安全文档。
