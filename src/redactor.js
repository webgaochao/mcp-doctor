import { getServerUrlField, isPlainObject } from "./parser.js";
import { isEnvPlaceholder, matchKnownSecret, SENSITIVE_KEY_PATTERN } from "./auditor.js";

const UNIX_HOME_REGEX = /\/(?:Users|home)\/[A-Za-z0-9._-]{1,64}(?=\/|$)/g;
const WIN_HOME_REGEX = /[A-Za-z]:\\Users\\[A-Za-z0-9._-]{1,64}(?=\\|$)/g;
const SENSITIVE_QUERY_KEYS = new Set(["api_key", "apikey", "key", "token", "access_token", "secret", "password", "auth"]);

/**
 * 将字段名归一化为标准环境变量名。
 * @param {string} key
 */
function toEnvVarName(key) {
  const cleaned = key
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "MCP_SECRET";
}

/**
 * 对字符串中的本机个人主目录路径进行脱敏。
 * @param {string} text
 */
function redactHomePath(text) {
  return text.replace(UNIX_HOME_REGEX, "<HOME>").replace(WIN_HOME_REGEX, "<HOME>");
}

/**
 * 对解析后的 MCP 配置进行安全脱敏，生成可提交 Git 的模板配置。
 * @param {ReturnType<import("./parser.js").parseConfigContent>} parsed
 * @param {{ redactPaths?: boolean }} [options]
 */
export function redactConfig(parsed, options = {}) {
  const shouldRedactPaths = options.redactPaths !== false;
  const cloned = structuredClone(parsed.raw);
  const changes = [];

  if (!parsed.containerPath) {
    return {
      command: "redact",
      filePath: parsed.filePath,
      changes,
      redactedObject: cloned,
      redactedJson: `${JSON.stringify(cloned, null, 2)}\n`
    };
  }

  let container = cloned;
  for (const segment of parsed.containerPath) {
    container = container?.[segment];
  }
  if (!isPlainObject(container)) {
    return {
      command: "redact",
      filePath: parsed.filePath,
      changes,
      redactedObject: cloned,
      redactedJson: `${JSON.stringify(cloned, null, 2)}\n`
    };
  }

  const basePrefix = parsed.containerPath.join(".");

  for (const [serverName, config] of Object.entries(container)) {
    if (!isPlainObject(config)) continue;
    const prefix = `${basePrefix}.${serverName}`;

    // 1. 脱敏 env / headers / Codex http_headers
    for (const mapKey of ["env", "headers", "http_headers"]) {
      const mapping = config[mapKey];
      if (!isPlainObject(mapping)) continue;

      for (const [k, rawVal] of Object.entries(mapping)) {
        if (typeof rawVal !== "string") continue;
        const val = rawVal.trim();
        if (!val || isEnvPlaceholder(val)) continue;

        const fieldPath = `${prefix}.${mapKey}.${k}`;
        const secretMatch = matchKnownSecret(val);

        if (/^authorization$/i.test(k) && /^(Bearer|Basic|Token)\s+\S+$/i.test(val)) {
          const scheme = val.split(/\s+/)[0];
          mapping[k] = `${scheme} \${${toEnvVarName(`${serverName}_${k}`)}}`;
          changes.push({ server: serverName, field: fieldPath, reason: "脱敏认证请求头" });
          continue;
        }

        if (secretMatch || (SENSITIVE_KEY_PATTERN.test(k) && val.length >= 8)) {
          mapping[k] = `\${${toEnvVarName(k)}}`;
          changes.push({
            server: serverName,
            field: fieldPath,
            reason: secretMatch ? `脱敏 ${secretMatch}` : "脱敏敏感字段值"
          });
          continue;
        }

        if (shouldRedactPaths) {
          const sanitized = redactHomePath(rawVal);
          if (sanitized !== rawVal) {
            mapping[k] = sanitized;
            changes.push({ server: serverName, field: fieldPath, reason: "脱敏本机主目录路径" });
          }
        }
      }
    }

    // 2. 脱敏 command 与 args
    if (shouldRedactPaths && typeof config.command === "string") {
      const sanitized = redactHomePath(config.command);
      if (sanitized !== config.command) {
        config.command = sanitized;
        changes.push({ server: serverName, field: `${prefix}.command`, reason: "脱敏本机主目录路径" });
      }
    }

    if (Array.isArray(config.args)) {
      for (let idx = 0; idx < config.args.length; idx += 1) {
        const arg = config.args[idx];
        if (typeof arg !== "string") continue;

        const secretMatch = matchKnownSecret(arg);
        if (secretMatch) {
          config.args[idx] = `\${${toEnvVarName(`${serverName}_ARG_${idx}`)}}`;
          changes.push({
            server: serverName,
            field: `${prefix}.args[${idx}]`,
            reason: `脱敏参数中的 ${secretMatch}`
          });
          continue;
        }

        if (shouldRedactPaths) {
          const sanitized = redactHomePath(arg);
          if (sanitized !== arg) {
            config.args[idx] = sanitized;
            changes.push({
              server: serverName,
              field: `${prefix}.args[${idx}]`,
              reason: "脱敏本机主目录路径"
            });
          }
        }
      }
    }

    // 3. 脱敏 URL 内凭据和敏感查询参数
    const urlField = getServerUrlField(config);
    if (urlField && typeof urlField.value === "string") {
      try {
        const parsedUrl = new URL(urlField.value);
        let urlChanged = false;
        if (parsedUrl.username || parsedUrl.password) {
          parsedUrl.username = "";
          parsedUrl.password = "";
          urlChanged = true;
        }
        for (const [paramKey, paramVal] of parsedUrl.searchParams.entries()) {
          if (SENSITIVE_QUERY_KEYS.has(paramKey.toLowerCase()) && paramVal && !isEnvPlaceholder(paramVal)) {
            parsedUrl.searchParams.set(paramKey, `\${${toEnvVarName(paramKey)}}`);
            urlChanged = true;
          }
        }
        if (urlChanged) {
          config[urlField.key] = parsedUrl
            .toString()
            .replace(/%24%7B([A-Z0-9_]+)%7D/g, "${$1}");
          changes.push({
            server: serverName,
            field: `${prefix}.${urlField.key}`,
            reason: "脱敏 URL 内的凭据或敏感查询参数"
          });
        }
      } catch {
        // 保持无效 URL 原样，不破坏结构
      }
    }
  }

  return {
    command: "redact",
    filePath: parsed.filePath,
    changes,
    redactedObject: cloned,
    redactedJson: `${JSON.stringify(cloned, null, 2)}\n`
  };
}
