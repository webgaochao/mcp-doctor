# 规则参考手册（Rules Reference）

本文档逐条说明 `mcp-doctor` 的全部诊断规则（`MCP001`–`MCP011`）与安全审计规则（`SEC001`–`SEC007`），包括默认严重级别、触发条件、脱敏反例与推荐修复写法。

如需在本地或 CI 中按需跳过某条低级别提示，可使用：

```bash
mcp-doctor audit mcp.json --ignore-rule SEC007,SEC006
```

---

## 一、配置结构与路径诊断规则（`check`）

| 规则编号 | 默认级别 | 摘要 |
| :--- | :---: | :--- |
| `MCP001` | `error` | 缺失受支持的 MCP 配置根节点 |
| `MCP002` | `warn` | MCP 服务映射为空 |
| `MCP003` | `error` | 单个 server 条目不是 JSON/TOML 对象 |
| `MCP004` | `error` | server 既缺少 `command` 也缺少远端 `url` |
| `MCP005` | `warn` | server 同时定义了 `command` 与远端 `url` |
| `MCP006` | `error` | `args` 不是字符串数组 |
| `MCP007` | `error` | `env`、`headers` 或 `http_headers` 类型非法 |
| `MCP008` | `error` | 远端 `url` 格式非法或协议不受支持 |
| `MCP009` | `error`/`warn` | 找不到指定可执行命令或本地可执行文件 |
| `MCP010` | `warn` | `args` 引用的本地脚本/目录路径不存在 |
| `MCP011` | `warn` | `env`/`headers`/`http_headers` 存在空值或未替换占位符 |

### `MCP001` — 缺失受支持的 MCP 配置根节点
- **触发条件**：配置文件中不存在 `mcpServers`、`servers`、`mcp.servers` 或 Codex `mcp_servers` 任一对象。
- **修复建议**：将 server 配置放入对应客户端规范的顶层字段下（Claude/Cursor 使用 `mcpServers`，VS Code 使用 `servers`，OpenAI Codex `config.toml` 使用 `[mcp_servers.<name>]`）。

### `MCP002` — MCP 服务映射为空
- **触发条件**：根节点存在但未包含任何 server 条目。
- **修复建议**：至少添加一个有效的 stdio 或远端 HTTP/SSE server。

### `MCP003` — 单个 server 条目不是对象
- **反例**：`{ "mcpServers": { "demo": "npx server" } }`
- **修复**：`{ "mcpServers": { "demo": { "command": "npx", "args": ["-y", "@org/mcp@1.0.0"] } } }`

### `MCP004` — 缺少传输方式定义
- **触发条件**：server 对象既没有非空 `command`，也没有非空 `url` / `serverUrl` / `httpUrl`。
- **修复**：本地进程服务补充 `command`，远端服务补充 `url`。

### `MCP005` — 传输模式歧义
- **触发条件**：同一 server 同时声明了 `command` 与 `url`，不同客户端可能优先选择不同模式。
- **修复**：按实际连接方式仅保留 `command` 或 `url` 之一。

### `MCP006` — `args` 非字符串数组
- **反例**：`{ "command": "node", "args": "index.js" }`
- **修复**：`{ "command": "node", "args": ["index.js"] }`

### `MCP007` — `env` / `headers` / `http_headers` 类型非法
- **触发条件**：映射字段不是普通键值对象，或其中包含数组/嵌套对象/null 值。
- **修复**：统一改为字符串键值对（如 `"LOG_LEVEL": "info"`）。

### `MCP008` — 远端 `url` 格式或协议非法
- **触发条件**：`url` 无法通过标准 URL 解析，或协议不在 `http:` / `https:` / `ws:` / `wss:` 范围内。
- **修复**：使用合法的 `https://...` 或 `wss://...` 端点地址。

### `MCP009` — 找不到可执行命令
- **触发条件**：`check` 模式下（未开启 `--no-path-check`），无法在指定路径或本机 `PATH` 中找到可执行文件。若为显式绝对/相对路径则报 `error`，若为裸命令名则报 `warn`。
- **修复**：确认运行时已安装并加入 `PATH`，或在无运行时环境的 CI 中加上 `--no-path-check`。

### `MCP010` — `args` 中本地脚本路径不存在
- **触发条件**：参数形如 `/path/to/server.js`、`./script.py`、`~/tools/mcp.js` 但本机磁盘不存在该路径。
- **修复**：更正相对/绝对路径，或改用可移植的包命令启动。

### `MCP011` — 空值或未替换模板占位符
- **反例**：`"OPENAI_API_KEY": "<YOUR_API_KEY>"` 或 `"API_TOKEN": ""`
- **修复**：实际运行前填入环境变量引用（如 `"${OPENAI_API_KEY}"`）并在宿主环境中导出该变量。

---

## 二、安全审计规则（`audit`）

> 所有安全审计告警在终端、JSON 与 GitHub Actions 注解中均**自动脱敏**，绝不原样回显疑似明文密钥。

| 规则编号 | 默认级别 | 摘要 |
| :--- | :---: | :--- |
| `SEC001` | `error` | 命中已知高危云/平台凭据格式 |
| `SEC002` | `error` | `Authorization` 请求头包含疑似硬编码明文凭证 |
| `SEC003` | `warn` | 敏感字段（KEY/TOKEN/SECRET/PASSWORD 等）疑似写入明文值 |
| `SEC004` | `error` | 远端非本地 MCP 端点使用未加密 `http://` 或 `ws://` |
| `SEC005` | `warn` | URL 中嵌入认证信息或敏感查询参数 |
| `SEC006` | `warn` | 命令或参数包含本机个人主目录绝对路径 |
| `SEC007` | `info` | 通过 `npx`/`uvx` 启动的包未固定版本号 |

### `SEC001` — 已知高危云/平台凭据硬编码
- **触发条件**：在 `env`、`headers`、`http_headers` 或 `args` 中检测到常见云/AI/代码托管平台密钥前缀模式（OpenAI、Anthropic、GitHub Token/PAT、AWS Access Key ID、Slack Token、PEM 私钥头）。
- **修复**：立即吊销/轮换可能暴露的密钥，改为环境变量占位符注入（如 `${OPENAI_API_KEY}`），或执行 `mcp-doctor redact` 脱敏。

### `SEC002` — 认证请求头明文硬编码
- **反例**：
  ```json
  "headers": {
    "Authorization": "Bearer example-hardcoded-token-do-not-use"
  }
  ```
- **修复**：
  ```json
  "headers": {
    "Authorization": "Bearer ${MCP_API_TOKEN}"
  }
  ```
  在 Codex `config.toml` 中，推荐使用 `bearer_token_env_var = "MCP_API_TOKEN"` 或 `env_http_headers`（只存环境变量名，不会触发误报）。

### `SEC003` — 敏感字段疑似包含硬编码凭证
- **触发条件**：字段名包含 `key`、`token`、`secret`、`password`、`auth`、`credential`、`dsn`、`cookie` 等关键词，且写入了长度 `>= 12` 的非占位符具体字符串。
- **修复**：改为 `${ENV_VAR}` 占位符，通过系统或密钥管理器注入。

### `SEC004` — 非本地明文协议传输
- **触发条件**：远端端点使用 `http://` 或 `ws://`，且主机名不属于本地回环地址（自动豁免 `localhost`、`127.0.0.1`、`::1`、`0.0.0.0`）。
- **反例**：`"url": "http://mcp.example.com/sse"`
- **修复**：`"url": "https://mcp.example.com/sse"`

### `SEC005` — URL 凭据或敏感查询参数泄漏
- **反例**：`"url": "https://user:pass@mcp.example.com/sse?api_key=demo-secret"`
- **修复**：移除 URL 内基本认证与查询参数密钥，改为通过 `headers` / `http_headers` 配合环境变量传递。

### `SEC006` — 本机个人主目录绝对路径
- **反例**：`"args": ["/Users/alice/projects/demo-mcp/index.js"]`
- **修复**：改用项目相对路径或 `PATH` 可执行命令；分享/提交模板前可运行 `mcp-doctor redact` 自动替换为 `<HOME>/...`。

### `SEC007` — `npx` / `uvx` 包未固定版本号
- **反例**：`"args": ["-y", "@modelcontextprotocol/server-memory"]`
- **修复**：固定明确版本以降低上游更新引入破坏性变更或供应链漂移风险：
  ```json
  "args": ["-y", "@modelcontextprotocol/server-memory@0.6.2"]
  ```
