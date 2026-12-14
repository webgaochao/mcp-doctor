import { accessSync, constants, existsSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { getServerUrlField, isPlainObject } from "./parser.js";

const ALLOWED_URL_PROTOCOLS = new Set(["http:", "https:", "ws:", "wss:"]);
const PLACEHOLDER_VALUE_PATTERN = /^(<[^>]{2,60}>|YOUR_[A-Z0-9_]+|REPLACE_ME|CHANGE_ME|TODO)$/i;
const SCRIPT_EXT_PATTERN = /\.(?:js|mjs|cjs|ts|mts|py|sh|rb|php|jar)$/i;

/**
 * 判断路径是否存在且可执行（在 Windows 上存在即可）。
 * @param {string} targetPath
 */
function isExecutableFile(targetPath) {
  try {
    const stat = statSync(targetPath);
    if (!stat.isFile()) {
      return false;
    }
    if (process.platform === "win32") {
      return true;
    }
    accessSync(targetPath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * 解析命令在本地路径或 PATH 中的存在性。
 * @param {string} command
 * @param {string} baseDir
 * @param {string[]} pathDirs
 */
function commandExists(command, baseDir, pathDirs) {
  const expanded = expandHome(command);
  const looksLikePath =
    path.isAbsolute(expanded) ||
    expanded.startsWith("./") ||
    expanded.startsWith("../") ||
    expanded.includes("/") ||
    expanded.includes("\\");

  if (looksLikePath) {
    const resolved = path.isAbsolute(expanded) ? expanded : path.resolve(baseDir, expanded);
    return isExecutableFile(resolved);
  }

  const extensions =
    process.platform === "win32"
      ? (process.env.PATHEXT || ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean)
      : [""];

  for (const dir of pathDirs) {
    for (const ext of extensions) {
      const candidate = path.join(dir, `${expanded}${ext}`);
      if (isExecutableFile(candidate)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 展开 ~ 开头的家目录路径。
 * @param {string} inputPath
 */
function expandHome(inputPath) {
  if (inputPath === "~") {
    return os.homedir();
  }
  if (inputPath.startsWith("~/") || inputPath.startsWith("~\\")) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

/**
 * 判断 CLI 参数是否像指向本地脚本文件的路径。
 * @param {string} arg
 */
function looksLikeLocalFileArg(arg) {
  if (!arg || arg.startsWith("-") || arg.includes("://")) {
    return false;
  }
  if (arg.startsWith("/") || arg.startsWith("./") || arg.startsWith("../") || arg.startsWith("~/")) {
    return true;
  }
  if (/^[A-Za-z]:\\/.test(arg)) {
    return true;
  }
  return SCRIPT_EXT_PATTERN.test(arg) && (arg.includes("/") || arg.includes("\\"));
}

/**
 * 按规则编号列表（大小写不敏感）过滤被忽略的诊断条目。
 * @param {Array<{ ruleId: string }>} issues
 * @param {Iterable<string> | undefined} ignoreRules
 */
export function filterIgnoredIssues(issues, ignoreRules) {
  if (!ignoreRules) {
    return issues;
  }
  const ignored = new Set();
  for (const rawRule of ignoreRules) {
    if (typeof rawRule !== "string") continue;
    const normalized = rawRule.trim().toUpperCase();
    if (normalized) {
      ignored.add(normalized);
    }
  }
  if (ignored.size === 0) {
    return issues;
  }
  return issues.filter((item) => !ignored.has(String(item.ruleId).toUpperCase()));
}

/**
 * 统计检查结果摘要。
 * @param {Array<{ severity: string }>} issues
 */
export function summarizeIssues(issues) {
  let errors = 0;
  let warnings = 0;
  let infos = 0;
  for (const item of issues) {
    if (item.severity === "error") errors += 1;
    else if (item.severity === "warn") warnings += 1;
    else infos += 1;
  }
  return { total: issues.length, errors, warnings, infos };
}

/**
 * 校验解析后的 MCP 配置结构、命令路径与基础参数有效性。
 * @param {ReturnType<import("./parser.js").parseConfigContent>} parsed
 * @param {{ checkPath?: boolean, pathDirs?: string[], baseDir?: string, ignoreRules?: string[] }} [options]
 */
export function checkConfig(parsed, options = {}) {
  const checkPath = options.checkPath !== false;
  const ignoreRules = options.ignoreRules;
  const pathDirs =
    options.pathDirs ?? (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  const baseDir =
    options.baseDir ??
    (parsed.filePath && parsed.filePath !== "<memory>"
      ? path.dirname(path.resolve(parsed.filePath))
      : process.cwd());

  const issues = [];

  if (!parsed.containerPath) {
    issues.push({
      ruleId: "MCP001",
      severity: "error",
      server: null,
      field: "$",
      message: "未找到受支持的 MCP 配置根节点（期望 `mcpServers`、`servers`、`mcp.servers` 或 Codex `mcp_servers` 对象）。",
      suggestion: "请将 MCP 服务定义放在顶层 `mcpServers` / `servers`（JSON）或 `[mcp_servers.<name>]`（Codex TOML）下。"
    });
    const filtered = filterIgnoredIssues(issues, ignoreRules);
    const summary = summarizeIssues(filtered);
    return {
      command: "check",
      filePath: parsed.filePath,
      format: parsed.format,
      serverCount: 0,
      ok: summary.errors === 0,
      summary,
      issues: filtered
    };
  }

  if (parsed.servers.length === 0) {
    issues.push({
      ruleId: "MCP002",
      severity: "warn",
      server: null,
      field: parsed.containerPath.join("."),
      message: "配置中未定义任何 MCP server。",
      suggestion: "至少添加一个 MCP server 条目后再进行配置检查。"
    });
  }

  for (const entry of parsed.servers) {
    const { name, config } = entry;
    const prefix = `${parsed.containerPath.join(".")}.${name}`;

    if (!isPlainObject(config)) {
      issues.push({
        ruleId: "MCP003",
        severity: "error",
        server: name,
        field: prefix,
        message: `Server "${name}" 的配置必须是 JSON 对象。`,
        suggestion: "请将该条目修改为包含 `command` 或 `url` 的对象。"
      });
      continue;
    }

    const hasCommand = typeof config.command === "string" && config.command.trim().length > 0;
    const urlField = getServerUrlField(config);
    const hasUrl =
      urlField !== null && typeof urlField.value === "string" && urlField.value.trim().length > 0;

    if (!hasCommand && !hasUrl) {
      issues.push({
        ruleId: "MCP004",
        severity: "error",
        server: name,
        field: prefix,
        message: `Server "${name}" 既缺少非空 \`command\`，也缺少远端 \`url\`。`,
        suggestion: "本地 stdio 服务请配置 `command`，远端服务请配置 `url`。"
      });
    }

    if (hasCommand && hasUrl) {
      issues.push({
        ruleId: "MCP005",
        severity: "warn",
        server: name,
        field: prefix,
        message: `Server "${name}" 同时定义了 \`command\` 与 \`${urlField.key}\`，不同客户端可能选择不一致的传输模式。`,
        suggestion: "建议按实际传输方式仅保留 `command` 或远端 URL 其中之一。"
      });
    }

    if (Object.prototype.hasOwnProperty.call(config, "args")) {
      if (!Array.isArray(config.args) || config.args.some((item) => typeof item !== "string")) {
        issues.push({
          ruleId: "MCP006",
          severity: "error",
          server: name,
          field: `${prefix}.args`,
          message: `Server "${name}" 的 \`args\` 必须是字符串数组。`,
          suggestion: "例如：\"args\": [\"-y\", \"@modelcontextprotocol/server-memory\"]。"
        });
      }
    }

    for (const mapKey of ["env", "headers", "http_headers"]) {
      if (Object.prototype.hasOwnProperty.call(config, mapKey)) {
        const value = config[mapKey];
        if (!isPlainObject(value)) {
          issues.push({
            ruleId: "MCP007",
            severity: "error",
            server: name,
            field: `${prefix}.${mapKey}`,
            message: `Server "${name}" 的 \`${mapKey}\` 必须是键值对象。`,
            suggestion: `请将 \`${mapKey}\` 改为字符串键值对映射。`
          });
        } else {
          for (const [k, v] of Object.entries(value)) {
            if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") {
              issues.push({
                ruleId: "MCP007",
                severity: "error",
                server: name,
                field: `${prefix}.${mapKey}.${k}`,
                message: `\`${mapKey}.${k}\` 的值类型无效，期望字符串或基本类型。`,
                suggestion: "请将其调整为字符串值或环境变量占位符。"
              });
            } else if (typeof v === "string") {
              const trimmed = v.trim();
              if (trimmed === "" || PLACEHOLDER_VALUE_PATTERN.test(trimmed)) {
                issues.push({
                  ruleId: "MCP011",
                  severity: "warn",
                  server: name,
                  field: `${prefix}.${mapKey}.${k}`,
                  message: `\`${mapKey}.${k}\` 当前为空或未替换的模板占位符。`,
                  suggestion: "启动服务前请确认该值已配置或改用受支持的 `${ENV_VAR}` 注入方式。"
                });
              }
            }
          }
        }
      }
    }

    if (urlField !== null) {
      if (typeof urlField.value !== "string" || urlField.value.trim() === "") {
        issues.push({
          ruleId: "MCP008",
          severity: "error",
          server: name,
          field: `${prefix}.${urlField.key}`,
          message: `Server "${name}" 的 \`${urlField.key}\` 必须是非空字符串。`,
          suggestion: "请填入完整的 `https://...` MCP 端点地址。"
        });
      } else {
        try {
          const parsedUrl = new URL(urlField.value);
          if (!ALLOWED_URL_PROTOCOLS.has(parsedUrl.protocol)) {
            issues.push({
              ruleId: "MCP008",
              severity: "error",
              server: name,
              field: `${prefix}.${urlField.key}`,
              message: `不支持的协议 "${parsedUrl.protocol}"，仅允许 http/https/ws/wss。`,
              suggestion: "请使用 `https://` 或 `wss://` 协议端点。"
            });
          }
        } catch {
          issues.push({
            ruleId: "MCP008",
            severity: "error",
            server: name,
            field: `${prefix}.${urlField.key}`,
            message: `Server "${name}" 的 \`${urlField.key}\` 不是合法 URL。`,
            suggestion: "请检查协议头、主机名与端口拼写是否正确。"
          });
        }
      }
    }

    if (checkPath && hasCommand) {
      const cmd = config.command.trim();
      if (!commandExists(cmd, baseDir, pathDirs)) {
        const isExplicitPath =
          path.isAbsolute(expandHome(cmd)) || cmd.startsWith("./") || cmd.startsWith("../");
        issues.push({
          ruleId: "MCP009",
          severity: isExplicitPath ? "error" : "warn",
          server: name,
          field: `${prefix}.command`,
          message: `未在本机 PATH 或指定位置找到可执行命令 "${cmd}"。`,
          suggestion: "请确认对应运行时已安装并加入 PATH，或修正本地可执行文件路径。"
        });
      }
    }

    if (checkPath && Array.isArray(config.args)) {
      for (let idx = 0; idx < config.args.length; idx += 1) {
        const arg = config.args[idx];
        if (typeof arg !== "string" || !looksLikeLocalFileArg(arg)) {
          continue;
        }
        const expanded = expandHome(arg);
        const resolved = path.isAbsolute(expanded) ? expanded : path.resolve(baseDir, expanded);
        if (!existsSync(resolved)) {
          issues.push({
            ruleId: "MCP010",
            severity: "warn",
            server: name,
            field: `${prefix}.args[${idx}]`,
            message: `参数引用的本地路径不存在："${arg}"。`,
            suggestion: "请检查脚本或目录路径是否与当前机器一致。"
          });
        }
      }
    }
  }

  const filtered = filterIgnoredIssues(issues, ignoreRules);
  const summary = summarizeIssues(filtered);
  return {
    command: "check",
    filePath: parsed.filePath,
    format: parsed.format,
    serverCount: parsed.servers.length,
    ok: summary.errors === 0,
    summary,
    issues: filtered
  };
}
