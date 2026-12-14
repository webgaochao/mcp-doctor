import { getServerUrlField, isPlainObject } from "./parser.js";
import { filterIgnoredIssues, summarizeIssues } from "./checker.js";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"]);

/**
 * 判断字符串是否采用环境变量引用或安全模板占位符。
 * @param {string} value
 */
export function isEnvPlaceholder(value) {
  const trimmed = value.trim();
  if (trimmed === "") return true;
  if (/^\$\{[A-Za-z_][A-Za-z0-9_:-]{0,120}\}$/.test(trimmed)) return true;
  if (/^\$[A-Za-z_][A-Za-z0-9_]{1,80}$/.test(trimmed)) return true;
  if (/^%[A-Za-z_][A-Za-z0-9_]{1,80}%$/.test(trimmed)) return true;
  if (/^<[^>]{2,60}>$/.test(trimmed)) return true;
  if (/^Bearer\s+(\$\{[A-Za-z_][A-Za-z0-9_:-]{0,120}\}|\$[A-Za-z_][A-Za-z0-9_]{1,80}|<[^>]{2,60}>)$/i.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * 敏感字段名匹配（有界、无嵌套量词）。
 */
export const SENSITIVE_KEY_PATTERN =
  /(?:api[_-]?key|token|secret|password|passwd|auth|credential|private[_-]?key|dsn|cookie|access[_-]?key|client[_-]?secret)/i;

/**
 * 已知高危凭据特征模式（使用有界量词避免 ReDoS）。
 */
const SECRET_PATTERNS = [
  { name: "OpenAI API Key", pattern: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,200}\b/ },
  { name: "Anthropic API Key", pattern: /\bsk-ant-[A-Za-z0-9_-]{20,200}\b/ },
  { name: "GitHub Token", pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,100}\b/ },
  { name: "GitHub Fine-Grained PAT", pattern: /\bgithub_pat_[A-Za-z0-9_]{20,150}\b/ },
  { name: "AWS Access Key ID", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "Slack Token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{16,120}\b/ },
  { name: "Private Key PEM", pattern: /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----/ }
];

const PERSONAL_HOME_PATH_PATTERN = /(?:^|[\s=])(?:\/Users\/[A-Za-z0-9._-]{1,64}\/|\/home\/[A-Za-z0-9._-]{1,64}\/|[A-Za-z]:\\Users\\[A-Za-z0-9._-]{1,64}\\)/;
const SENSITIVE_QUERY_KEYS = new Set(["api_key", "apikey", "key", "token", "access_token", "secret", "password", "auth"]);

/**
 * 检测字符串是否命中高危凭据模式。
 * @param {string} value
 * @returns {string | null}
 */
export function matchKnownSecret(value) {
  if (typeof value !== "string" || value.length < 16 || isEnvPlaceholder(value)) {
    return null;
  }
  for (const rule of SECRET_PATTERNS) {
    if (rule.pattern.test(value)) {
      return rule.name;
    }
  }
  return null;
}

/**
 * 生成安全的脱敏预览，避免审计日志二次泄漏明文密钥。
 * @param {string} value
 */
export function maskPreview(value) {
  if (typeof value !== "string" || value.length <= 8) {
    return "[REDACTED]";
  }
  return `${value.slice(0, 4)}...****`;
}

/**
 * 判断 npx / uvx 启动的包参数是否未固定版本。
 * @param {string} command
 * @param {string[]} args
 */
function findUnpinnedPackageArg(command, args) {
  const baseCmd = command.split(/[\\/]/).pop();
  if (baseCmd !== "npx" && baseCmd !== "uvx") {
    return null;
  }
  for (const arg of args) {
    if (!arg || arg.startsWith("-")) continue;
    if (arg.startsWith(".") || arg.startsWith("/") || arg.includes("://")) return null;
    if (baseCmd === "npx") {
      // @scope/pkg@1.2.3 或 pkg@1.2.3
      const atIndex = arg.startsWith("@") ? arg.indexOf("@", 1) : arg.indexOf("@");
      return atIndex === -1 ? arg : null;
    }
    if (baseCmd === "uvx") {
      return /[=<>!~@]/.test(arg) ? null : arg;
    }
  }
  return null;
}

/**
 * 对解析后的 MCP 配置执行安全审计。
 * @param {ReturnType<import("./parser.js").parseConfigContent>} parsed
 * @param {{ ignoreRules?: string[] }} [options]
 */
export function auditConfig(parsed, options = {}) {
  const ignoreRules = options.ignoreRules;
  const issues = [];

  if (!parsed.containerPath) {
    issues.push({
      ruleId: "MCP001",
      severity: "error",
      server: null,
      field: "$",
      message: "未找到受支持的 MCP 配置根节点，无法执行安全审计。",
      suggestion: "请先运行 `mcp-doctor check` 修正配置文件结构。"
    });
    const filtered = filterIgnoredIssues(issues, ignoreRules);
    const summary = summarizeIssues(filtered);
    return {
      command: "audit",
      filePath: parsed.filePath,
      format: parsed.format,
      serverCount: 0,
      ok: summary.errors === 0,
      summary,
      issues: filtered
    };
  }

  for (const entry of parsed.servers) {
    const { name, config } = entry;
    if (!isPlainObject(config)) {
      continue;
    }
    const prefix = `${parsed.containerPath.join(".")}.${name}`;

    // 1. 审计 env、headers 与 Codex http_headers 中的密钥泄漏风险
    for (const mapKey of ["env", "headers", "http_headers"]) {
      const mapping = config[mapKey];
      if (!isPlainObject(mapping)) continue;

      for (const [k, rawVal] of Object.entries(mapping)) {
        if (typeof rawVal !== "string") continue;
        const val = rawVal.trim();
        if (!val || isEnvPlaceholder(val)) continue;

        const fieldPath = `${prefix}.${mapKey}.${k}`;
        const secretMatch = matchKnownSecret(val);
        if (secretMatch) {
          issues.push({
            ruleId: "SEC001",
            severity: "error",
            server: name,
            field: fieldPath,
            message: `检测到疑似硬编码的 ${secretMatch}（已脱敏：${maskPreview(val)}）。`,
            suggestion: `请立即轮换可能暴露的密钥，并改用 \`\${${k.toUpperCase().replace(/[^A-Z0-9_]/g, "_")}}\` 注入。`
          });
          continue;
        }

        if (/^authorization$/i.test(k) && /^(?:Bearer|Basic|Token)\s+\S{8,}$/i.test(val)) {
          issues.push({
            ruleId: "SEC002",
            severity: "error",
            server: name,
            field: fieldPath,
            message: `认证请求头 \`${k}\` 包含疑似硬编码明文凭证（已脱敏）。`,
            suggestion: "请改用 `Bearer ${API_TOKEN}` 等环境变量占位符，或运行 `mcp-doctor redact` 脱敏。"
          });
          continue;
        }

        if (SENSITIVE_KEY_PATTERN.test(k) && val.length >= 12 && !/^(?:true|false|null|none|undefined)$/i.test(val)) {
          issues.push({
            ruleId: "SEC003",
            severity: "warn",
            server: name,
            field: fieldPath,
            message: `敏感字段 \`${k}\` 疑似包含硬编码凭证（长度 ${val.length}，已脱敏）。`,
            suggestion: `建议将值替换为 \`\${${k.toUpperCase().replace(/[^A-Z0-9_]/g, "_")}}\` 并通过系统环境变量提供。`
          });
        }
      }
    }

    // 2. 审计 command 与 args 中的硬编码凭证、本机个人路径与未锁版本包
    if (typeof config.command === "string" && PERSONAL_HOME_PATH_PATTERN.test(config.command)) {
      issues.push({
        ruleId: "SEC006",
        severity: "warn",
        server: name,
        field: `${prefix}.command`,
        message: "命令路径包含个人主目录绝对路径，可能暴露本机用户名并导致团队共享失败。",
        suggestion: "建议改用 PATH 命令或相对路径，或使用 `mcp-doctor redact` 生成模板。"
      });
    }

    if (Array.isArray(config.args)) {
      for (let idx = 0; idx < config.args.length; idx += 1) {
        const arg = config.args[idx];
        if (typeof arg !== "string") continue;

        const secretMatch = matchKnownSecret(arg);
        if (secretMatch) {
          issues.push({
            ruleId: "SEC001",
            severity: "error",
            server: name,
            field: `${prefix}.args[${idx}]`,
            message: `启动参数中检测到疑似硬编码的 ${secretMatch}（已脱敏：${maskPreview(arg)}）。`,
            suggestion: "不要通过命令行参数传递明文密钥（进程列表 `ps` 可见），请改用环境变量。"
          });
        } else if (PERSONAL_HOME_PATH_PATTERN.test(arg)) {
          issues.push({
            ruleId: "SEC006",
            severity: "warn",
            server: name,
            field: `${prefix}.args[${idx}]`,
            message: `参数 args[${idx}] 包含本机用户主目录绝对路径。`,
            suggestion: "提交到仓库前请替换为占位符或项目相对路径。"
          });
        }
      }

      if (typeof config.command === "string") {
        const unpinned = findUnpinnedPackageArg(config.command.trim(), config.args);
        if (unpinned) {
          issues.push({
            ruleId: "SEC007",
            severity: "info",
            server: name,
            field: `${prefix}.args`,
            message: `通过 \`${config.command.trim()}\` 启动的包 "${unpinned}" 未固定版本号。`,
            suggestion: `建议锁定明确版本（如 \`${unpinned}@x.y.z\`）以降低上游更新引入破坏性变更或供应链风险。`
          });
        }
      }
    }

    // 3. 审计远端 URL 传输加密与 URL 凭据泄漏
    const urlField = getServerUrlField(config);
    if (urlField && typeof urlField.value === "string") {
      try {
        const parsedUrl = new URL(urlField.value);
        const isLocal = LOCAL_HOSTS.has(parsedUrl.hostname.toLowerCase());
        if ((parsedUrl.protocol === "http:" || parsedUrl.protocol === "ws:") && !isLocal) {
          issues.push({
            ruleId: "SEC004",
            severity: "error",
            server: name,
            field: `${prefix}.${urlField.key}`,
            message: `远端 MCP 端点使用了未加密协议 "${parsedUrl.protocol}"（主机：${parsedUrl.hostname}）。`,
            suggestion: "请升级为 `https://` 或 `wss://`，避免工具调用与认证信息明文传输。"
          });
        }

        if (parsedUrl.username || parsedUrl.password) {
          issues.push({
            ruleId: "SEC005",
            severity: "warn",
            server: name,
            field: `${prefix}.${urlField.key}`,
            message: "URL 中嵌入了用户名或密码凭据。",
            suggestion: "请移除 URL 中的基本认证凭据，改由请求头配合环境变量传递。"
          });
        }

        for (const [paramKey, paramVal] of parsedUrl.searchParams.entries()) {
          if (SENSITIVE_QUERY_KEYS.has(paramKey.toLowerCase()) && paramVal && !isEnvPlaceholder(paramVal)) {
            issues.push({
              ruleId: "SEC005",
              severity: "warn",
              server: name,
              field: `${prefix}.${urlField.key}`,
              message: `URL 查询参数 \`${paramKey}\` 中包含疑似明文敏感凭据。`,
              suggestion: "查询参数容易被代理与访问日志记录，请改用安全请求头传递凭据。"
            });
            break;
          }
        }
      } catch {
        // 非法 URL 由 checker 报告，此处不重复报错
      }
    }
  }

  const filtered = filterIgnoredIssues(issues, ignoreRules);
  const summary = summarizeIssues(filtered);
  return {
    command: "audit",
    filePath: parsed.filePath,
    format: parsed.format,
    serverCount: parsed.servers.length,
    ok: summary.errors === 0,
    summary,
    issues: filtered
  };
}
