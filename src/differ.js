import { getServerUrlField, isPlainObject } from "./parser.js";
import { matchKnownSecret, SENSITIVE_KEY_PATTERN } from "./auditor.js";

/**
 * 格式化展示映射表中的值，对敏感键或疑似密钥自动脱敏。
 * @param {string} key
 * @param {unknown} value
 */
function safeDisplayValue(key, value) {
  if (typeof value === "string") {
    if (SENSITIVE_KEY_PATTERN.test(key) || matchKnownSecret(value)) {
      return "[REDACTED]";
    }
  }
  return value;
}

/**
 * 对比 env / headers 键值映射的差异（敏感字段只提示变化，不输出明文）。
 * @param {unknown} leftMap
 * @param {unknown} rightMap
 */
function diffStringMap(leftMap, rightMap) {
  const leftObj = isPlainObject(leftMap) ? leftMap : {};
  const rightObj = isPlainObject(rightMap) ? rightMap : {};
  const allKeys = new Set([...Object.keys(leftObj), ...Object.keys(rightObj)]);
  const diffs = [];

  for (const key of [...allKeys].sort()) {
    const hasLeft = Object.prototype.hasOwnProperty.call(leftObj, key);
    const hasRight = Object.prototype.hasOwnProperty.call(rightObj, key);

    if (!hasLeft && hasRight) {
      diffs.push({ key, type: "added", right: safeDisplayValue(key, rightObj[key]) });
    } else if (hasLeft && !hasRight) {
      diffs.push({ key, type: "removed", left: safeDisplayValue(key, leftObj[key]) });
    } else if (JSON.stringify(leftObj[key]) !== JSON.stringify(rightObj[key])) {
      diffs.push({
        key,
        type: "changed",
        left: safeDisplayValue(key, leftObj[key]),
        right: safeDisplayValue(key, rightObj[key])
      });
    }
  }
  return diffs;
}

/**
 * 对比两份已解析的 MCP 配置，输出 server 级和字段级差异。
 * @param {ReturnType<import("./parser.js").parseConfigContent>} leftParsed
 * @param {ReturnType<import("./parser.js").parseConfigContent>} rightParsed
 */
export function diffConfigs(leftParsed, rightParsed) {
  const leftMap = new Map(leftParsed.servers.map((s) => [s.name, s]));
  const rightMap = new Map(rightParsed.servers.map((s) => [s.name, s]));
  const allNames = [...new Set([...leftMap.keys(), ...rightMap.keys()])].sort();

  const added = [];
  const removed = [];
  const changed = [];
  const unchanged = [];

  for (const name of allNames) {
    const leftEntry = leftMap.get(name);
    const rightEntry = rightMap.get(name);

    if (!leftEntry && rightEntry) {
      added.push({ name, transport: rightEntry.transport });
      continue;
    }
    if (leftEntry && !rightEntry) {
      removed.push({ name, transport: leftEntry.transport });
      continue;
    }

    const leftCfg = isPlainObject(leftEntry.config) ? leftEntry.config : {};
    const rightCfg = isPlainObject(rightEntry.config) ? rightEntry.config : {};
    const changes = [];

    if (leftEntry.transport !== rightEntry.transport) {
      changes.push({ field: "transport", left: leftEntry.transport, right: rightEntry.transport });
    }

    if (leftCfg.command !== rightCfg.command) {
      changes.push({ field: "command", left: leftCfg.command ?? null, right: rightCfg.command ?? null });
    }

    const leftArgs = Array.isArray(leftCfg.args) ? leftCfg.args : null;
    const rightArgs = Array.isArray(rightCfg.args) ? rightCfg.args : null;
    if (JSON.stringify(leftArgs) !== JSON.stringify(rightArgs)) {
      changes.push({ field: "args", left: leftArgs, right: rightArgs });
    }

    const leftUrl = getServerUrlField(leftCfg)?.value ?? null;
    const rightUrl = getServerUrlField(rightCfg)?.value ?? null;
    if (leftUrl !== rightUrl) {
      changes.push({ field: "url", left: leftUrl, right: rightUrl });
    }

    for (const mapKey of ["env", "headers", "http_headers"]) {
      const mapDiffs = diffStringMap(leftCfg[mapKey], rightCfg[mapKey]);
      for (const item of mapDiffs) {
        changes.push({
          field: `${mapKey}.${item.key}`,
          type: item.type,
          left: item.left ?? null,
          right: item.right ?? null
        });
      }
    }

    if (changes.length > 0) {
      changed.push({ name, changes });
    } else {
      unchanged.push(name);
    }
  }

  return {
    command: "diff",
    leftPath: leftParsed.filePath,
    rightPath: rightParsed.filePath,
    hasDifferences: added.length > 0 || removed.length > 0 || changed.length > 0,
    summary: {
      added: added.length,
      removed: removed.length,
      changed: changed.length,
      unchanged: unchanged.length
    },
    added,
    removed,
    changed,
    unchanged
  };
}
