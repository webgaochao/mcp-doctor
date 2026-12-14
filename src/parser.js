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
 * - { mcp_servers: { ... } } (OpenAI Codex config.toml)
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
  if (isPlainObject(raw.mcp_servers)) {
    return { format: "codex-toml", path: ["mcp_servers"], container: raw.mcp_servers };
  }
  return null;
}

/**
 * 移除 JSONC 文本中的单行注释（//）、块注释（/* ... *\/）与尾逗号，
 * 同时完整保留双引号字符串字面量内的字符（如 URL 中的 "https://"）。
 * @param {string} rawText
 * @returns {string}
 */
export function stripJsonCommentsAndTrailingCommas(rawText) {
  let withoutComments = "";
  let inString = false;
  let escaped = false;

  for (let i = 0; i < rawText.length; i += 1) {
    const ch = rawText[i];
    const next = rawText[i + 1];

    if (inString) {
      withoutComments += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      withoutComments += ch;
      continue;
    }

    // 单行注释：跳过到行尾并保留换行符
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < rawText.length && rawText[i] !== "\n" && rawText[i] !== "\r") {
        i += 1;
      }
      if (i < rawText.length) {
        withoutComments += rawText[i];
      }
      continue;
    }

    // 块注释：跳过到 */ 并保留内部换行，未闭合则报错
    if (ch === "/" && next === "*") {
      i += 2;
      let closed = false;
      while (i < rawText.length) {
        if (rawText[i] === "*" && rawText[i + 1] === "/") {
          i += 1;
          closed = true;
          break;
        }
        if (rawText[i] === "\n" || rawText[i] === "\r") {
          withoutComments += rawText[i];
        }
        i += 1;
      }
      if (!closed) {
        throw new SyntaxError("未闭合的块注释 /*");
      }
      withoutComments += " ";
      continue;
    }

    withoutComments += ch;
  }

  // 移除非字符串内的对象/数组尾逗号
  let result = "";
  inString = false;
  escaped = false;

  for (let i = 0; i < withoutComments.length; i += 1) {
    const ch = withoutComments[i];

    if (inString) {
      result += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      result += ch;
      continue;
    }

    if (ch === ",") {
      let j = i + 1;
      while (j < withoutComments.length && /\s/.test(withoutComments[j])) {
        j += 1;
      }
      if (withoutComments[j] === "}" || withoutComments[j] === "]") {
        continue;
      }
    }

    result += ch;
  }

  return result;
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * 剥离 TOML 单行中处于字符串外部的 # 注释。
 * @param {string} line
 */
function stripTomlLineComment(line) {
  let inDouble = false;
  let inSingle = false;
  let escaped = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === '"') inDouble = true;
    else if (ch === "'") inSingle = true;
    else if (ch === "#") return line.slice(0, i);
  }
  return line;
}

/**
 * 统计 TOML 表达式中未闭合的方括号或花括号深度，用于拼合多行数组/内联表。
 * @param {string} expr
 */
function countTomlBracketBalance(expr) {
  let inDouble = false;
  let inSingle = false;
  let escaped = false;
  let square = 0;
  let curly = 0;

  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === '"') inDouble = true;
    else if (ch === "'") inSingle = true;
    else if (ch === "[") square += 1;
    else if (ch === "]") square -= 1;
    else if (ch === "{") curly += 1;
    else if (ch === "}") curly -= 1;
  }
  return { square, curly };
}

/**
 * 解析 TOML 点分键路径（支持裸键、双引号键、单引号键）。
 * @param {string} keyExpr
 * @returns {string[]}
 */
function parseTomlKeyPath(keyExpr) {
  const parts = [];
  let i = 0;
  const s = keyExpr.trim();

  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i += 1;
    if (i >= s.length) break;

    if (s[i] === '"') {
      let end = i + 1;
      let escaped = false;
      while (end < s.length) {
        if (escaped) escaped = false;
        else if (s[end] === "\\") escaped = true;
        else if (s[end] === '"') break;
        end += 1;
      }
      if (end >= s.length) throw new SyntaxError(`TOML 键缺少闭合双引号: ${keyExpr}`);
      parts.push(JSON.parse(s.slice(i, end + 1)));
      i = end + 1;
    } else if (s[i] === "'") {
      const end = s.indexOf("'", i + 1);
      if (end === -1) throw new SyntaxError(`TOML 键缺少闭合单引号: ${keyExpr}`);
      parts.push(s.slice(i + 1, end));
      i = end + 1;
    } else {
      let end = i;
      while (end < s.length && s[end] !== "." && !/\s/.test(s[end])) end += 1;
      const bare = s.slice(i, end);
      if (!/^[A-Za-z0-9_-]+$/.test(bare)) {
        throw new SyntaxError(`TOML 非法裸键: ${bare}`);
      }
      parts.push(bare);
      i = end;
    }

    while (i < s.length && /\s/.test(s[i])) i += 1;
    if (i < s.length) {
      if (s[i] !== ".") throw new SyntaxError(`TOML 键路径语法错误: ${keyExpr}`);
      i += 1;
    }
  }

  if (parts.length === 0) {
    throw new SyntaxError(`空的 TOML 键路径: ${keyExpr}`);
  }
  return parts;
}

/**
 * 按顶层分隔符拆分 TOML 数组元素或内联表条目。
 * @param {string} body
 * @param {string} delimiter
 */
function splitTomlTopLevel(body, delimiter) {
  const items = [];
  let current = "";
  let inDouble = false;
  let inSingle = false;
  let escaped = false;
  let square = 0;
  let curly = 0;

  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (inDouble) {
      current += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      current += ch;
      if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      current += ch;
    } else if (ch === "'") {
      inSingle = true;
      current += ch;
    } else if (ch === "[") {
      square += 1;
      current += ch;
    } else if (ch === "]") {
      square -= 1;
      current += ch;
    } else if (ch === "{") {
      curly += 1;
      current += ch;
    } else if (ch === "}") {
      curly -= 1;
      current += ch;
    } else if (ch === delimiter && square === 0 && curly === 0) {
      items.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0) {
    items.push(current);
  }
  return items;
}

/**
 * 查找单条 TOML 赋值语句中处于顶层且在引号外的首个等号位置。
 * @param {string} stmt
 */
function findTopLevelEquals(stmt) {
  let inDouble = false;
  let inSingle = false;
  let escaped = false;

  for (let i = 0; i < stmt.length; i += 1) {
    const ch = stmt[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === '"') inDouble = true;
    else if (ch === "'") inSingle = true;
    else if (ch === "=") return i;
  }
  return -1;
}

/**
 * 在目标对象上安全写入嵌套键路径（阻止原型链污染）。
 * @param {Record<string, unknown>} root
 * @param {string[]} pathSegments
 * @param {unknown} value
 */
function assignTomlPath(root, pathSegments, value) {
  let cursor = root;
  for (let i = 0; i < pathSegments.length - 1; i += 1) {
    const seg = pathSegments[i];
    if (FORBIDDEN_KEYS.has(seg)) return;
    if (!isPlainObject(cursor[seg])) {
      cursor[seg] = {};
    }
    cursor = cursor[seg];
  }
  const leaf = pathSegments[pathSegments.length - 1];
  if (FORBIDDEN_KEYS.has(leaf)) return;
  cursor[leaf] = value;
}

/**
 * 解析 TOML 值字面量（字符串、数组、内联表、布尔值、数字）。
 * @param {string} rawVal
 * @returns {unknown}
 */
function parseTomlValue(rawVal) {
  const val = rawVal.trim();
  if (!val) {
    throw new SyntaxError("TOML 赋值缺少值");
  }
  if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
    return JSON.parse(val);
  }
  if (val.startsWith("'") && val.endsWith("'") && val.length >= 2) {
    return val.slice(1, -1);
  }
  if (val === "true") return true;
  if (val === "false") return false;
  if (/^[+-]?\d+(?:_\d+)*(?:\.\d+(?:_\d+)*)?$/.test(val)) {
    return Number(val.replace(/_/g, ""));
  }
  if (val.startsWith("[") && val.endsWith("]")) {
    const inner = val.slice(1, -1).trim();
    if (!inner) return [];
    return splitTomlTopLevel(inner, ",").map((item) => parseTomlValue(item));
  }
  if (val.startsWith("{") && val.endsWith("}")) {
    const inner = val.slice(1, -1).trim();
    const obj = {};
    if (!inner) return obj;
    for (const entry of splitTomlTopLevel(inner, ",")) {
      const eqIdx = findTopLevelEquals(entry);
      if (eqIdx === -1) {
        throw new SyntaxError(`TOML 内联表条目缺少 "=": ${entry}`);
      }
      const keyPath = parseTomlKeyPath(entry.slice(0, eqIdx));
      const parsedVal = parseTomlValue(entry.slice(eqIdx + 1));
      assignTomlPath(obj, keyPath, parsedVal);
    }
    return obj;
  }
  throw new SyntaxError(`不支持或非法的 TOML 值: ${val}`);
}

/**
 * 轻量零依赖 TOML 解析器，面向 OpenAI Codex `config.toml` 及常见 MCP 配置语法。
 * @param {string} rawText
 * @returns {Record<string, unknown>}
 */
export function parseTomlConfig(rawText) {
  const root = {};
  let currentTable = root;
  const lines = rawText.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = stripTomlLineComment(lines[i]).trim();
    if (!line) continue;

    // 跳过数组表 [[...]]（Codex 非 MCP 配置项），避免污染 mcp_servers
    if (line.startsWith("[[") && line.endsWith("]]")) {
      currentTable = {};
      continue;
    }

    if (line.startsWith("[") && line.endsWith("]")) {
      const header = line.slice(1, -1).trim();
      const segments = parseTomlKeyPath(header);
      let cursor = root;
      for (const seg of segments) {
        if (FORBIDDEN_KEYS.has(seg)) {
          cursor = {};
          break;
        }
        if (!isPlainObject(cursor[seg])) {
          cursor[seg] = {};
        }
        cursor = cursor[seg];
      }
      currentTable = cursor;
      continue;
    }

    const eqIdx = findTopLevelEquals(line);
    if (eqIdx === -1) {
      throw new SyntaxError(`第 ${i + 1} 行缺少 "=" 赋值符: ${line}`);
    }

    const keyPath = parseTomlKeyPath(line.slice(0, eqIdx));
    let valExpr = line.slice(eqIdx + 1).trim();
    let balance = countTomlBracketBalance(valExpr);

    while ((balance.square > 0 || balance.curly > 0) && i + 1 < lines.length) {
      i += 1;
      const nextLine = stripTomlLineComment(lines[i]).trim();
      if (!nextLine) continue;
      valExpr = `${valExpr} ${nextLine}`;
      balance = countTomlBracketBalance(valExpr);
    }

    if (balance.square !== 0 || balance.curly !== 0) {
      throw new SyntaxError(`第 ${i + 1} 行存在未闭合的括号: ${valExpr}`);
    }

    const parsedVal = parseTomlValue(valExpr);
    assignTomlPath(currentTable, keyPath, parsedVal);
  }

  return root;
}

/**
 * 判断输入是否应按 TOML 格式（如 Codex config.toml）解析。
 * @param {string} rawText
 * @param {string} filePath
 */
function shouldParseAsToml(rawText, filePath) {
  if (typeof filePath === "string" && /\.toml$/i.test(filePath)) {
    return true;
  }
  const trimmed = rawText.trimStart();
  if (trimmed.startsWith("{")) {
    return false;
  }
  return /^\s*\[mcp_servers\b/m.test(rawText);
}

/**
 * 解析 MCP 配置文件文本内容（支持 JSON、JSONC 与 Codex TOML）并返回归一化结构。
 * @param {string} rawText
 * @param {string} [filePath="<memory>"]
 */
export function parseConfigContent(rawText, filePath = "<memory>") {
  let raw;
  const isToml = shouldParseAsToml(rawText, filePath);

  if (isToml) {
    try {
      raw = parseTomlConfig(rawText);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const parseError = new Error(`TOML 解析失败 (${filePath}): ${message}`);
      parseError.code = "INVALID_TOML";
      throw parseError;
    }
  } else {
    try {
      const normalized = stripJsonCommentsAndTrailingCommas(rawText);
      raw = JSON.parse(normalized);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const parseError = new Error(`JSON 解析失败 (${filePath}): ${message}`);
      parseError.code = "INVALID_JSON";
      throw parseError;
    }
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
