import { readFile } from "node:fs/promises";

const URL_KEYS = ["url", "serverUrl", "httpUrl"];

/**
 * 判断值是否为非数组的普通对象。
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 提取 server 配置中的远端 URL 字段（兼容多种客户端键名）。
 * @param {Record<string, unknown>} serverConfig
 * @returns {{ key: string, value: unknown } | null}
 */
export function getServerUrlField(serverConfig) {
  for (const key of URL_KEYS) {
    if (Object.prototype.hasOwnProperty.call(serverConfig, key)) {
      return { key, value: serverConfig[key] };
    }
  }
  return null;
}

/**
 * 推断单台 MCP server 的传输方式。
 * @param {unknown} serverConfig
 * @returns {"stdio" | "http" | "ambiguous" | "unknown"}
 */
export function detectTransport(serverConfig) {
  if (!isPlainObject(serverConfig)) {
    return "unknown";
  }
  const hasCommand = typeof serverConfig.command === "string" && serverConfig.command.trim().length > 0;
  const urlField = getServerUrlField(serverConfig);
  const hasUrl = urlField !== null && typeof urlField.value === "string" && urlField.value.trim().length > 0;

  if (hasCommand && hasUrl) {
    return "ambiguous";
  }
  if (hasCommand) {
    return "stdio";
  }
  if (hasUrl) {
    return "http";
  }
  return "unknown";
}

/**
 * 识别并定位 MCP 配置中的服务器映射表。
 * 支持：
 * - { mcpServers: { ... } } (Claude Desktop / Cursor / Windsurf / Antigravity)
 * - { servers: { ... } } (VS Code .vscode/mcp.json)
 * - { mcp: { servers: { ... } } } (嵌套配置格式)
 * @param {unknown} raw
 */
export function locateServersContainer(raw) {
  if (!isPlainObject(raw)) {
    return null;
  }
  if (isPlainObject(raw.mcpServers)) {
    return { format: "mcpServers", path: ["mcpServers"], container: raw.mcpServers };
  }
  if (isPlainObject(raw.servers)) {
    return { format: "vscode-servers", path: ["servers"], container: raw.servers };
  }
  if (isPlainObject(raw.mcp) && isPlainObject(raw.mcp.servers)) {
    return { format: "nested-mcp-servers", path: ["mcp", "servers"], container: raw.mcp.servers };
  }
  return null;
}

/**
 * 解析 MCP 配置文件文本内容并返回归一化结构。
 * @param {string} rawText
 * @param {string} [filePath="<memory>"]
 */
export function parseConfigContent(rawText, filePath = "<memory>") {
  let raw;
  try {
    raw = JSON.parse(rawText);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const parseError = new Error(`JSON 解析失败 (${filePath}): ${message}`);
    parseError.code = "INVALID_JSON";
    throw parseError;
  }

  const located = locateServersContainer(raw);
  const servers = [];

  if (located) {
    for (const [name, config] of Object.entries(located.container)) {
      servers.push({
        name,
        config,
        transport: detectTransport(config)
      });
    }
  }

  return {
    filePath,
    raw,
    format: located ? located.format : "unknown",
    containerPath: located ? located.path : null,
    servers
  };
}

/**
 * 从磁盘读取并解析 MCP 配置文件。
 * @param {string} filePath
 */
export async function loadConfigFile(filePath) {
  let rawText;
  try {
    rawText = await readFile(filePath, "utf8");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const ioError = new Error(`无法读取文件 (${filePath}): ${message}`);
    ioError.code = "FILE_READ_ERROR";
    throw ioError;
  }
  return parseConfigContent(rawText, filePath);
}
