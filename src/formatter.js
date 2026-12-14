/**
 * 转义 GitHub Actions 注解指令中的特殊字符。
 * @param {string} value
 */
function escapeGithubAnnotation(value) {
  return String(value).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

/**
 * 将 check / audit 结果格式化为 text、json 或 github 输出。
 * @param {object} report
 * @param {"text" | "json" | "github"} [format="text"]
 */
export function formatDiagnostics(report, format = "text") {
  if (format === "json") {
    return `${JSON.stringify(report, null, 2)}\n`;
  }

  if (format === "github") {
    if (report.issues.length === 0) {
      return `::notice file=${escapeGithubAnnotation(report.filePath)},title=mcp-doctor::未发现任何问题（共检查 ${report.serverCount} 个 server）。\n`;
    }
    return `${report.issues
      .map((item) => {
        const level =
          item.severity === "error" ? "error" : item.severity === "warn" ? "warning" : "notice";
        const body = `[${item.field}] ${item.message} 建议：${item.suggestion}`;
        return `::${level} file=${escapeGithubAnnotation(report.filePath)},title=${item.ruleId}::${escapeGithubAnnotation(body)}`;
      })
      .join("\n")}\n`;
  }

  const lines = [];
  const title = report.command === "audit" ? "MCP 安全审计报告" : "MCP 配置诊断报告";
  lines.push(`${title} — ${report.filePath}`);
  lines.push(
    `格式: ${report.format} | Servers: ${report.serverCount} | Errors: ${report.summary.errors} | Warnings: ${report.summary.warnings} | Info: ${report.summary.infos}`
  );
  lines.push("");

  if (report.issues.length === 0) {
    lines.push("PASS: 未发现问题。");
    return `${lines.join("\n")}\n`;
  }

  for (const item of report.issues) {
    const tag = item.severity.toUpperCase().padEnd(5, " ");
    lines.push(`[${tag}] ${item.ruleId} (${item.field})`);
    lines.push(`  问题: ${item.message}`);
    lines.push(`  建议: ${item.suggestion}`);
  }

  return `${lines.join("\n")}\n`;
}

/**
 * 将 diff 结果格式化为 text 或 json 输出。
 * @param {ReturnType<import("./differ.js").diffConfigs>} report
 * @param {"text" | "json"} [format="text"]
 */
export function formatDiff(report, format = "text") {
  if (format === "json") {
    return `${JSON.stringify(report, null, 2)}\n`;
  }

  const lines = [];
  lines.push(`MCP 配置差异对比`);
  lines.push(`左侧: ${report.leftPath}`);
  lines.push(`右侧: ${report.rightPath}`);
  lines.push(
    `汇总: 新增 ${report.summary.added} | 删除 ${report.summary.removed} | 变更 ${report.summary.changed} | 一致 ${report.summary.unchanged}`
  );
  lines.push("");

  if (!report.hasDifferences) {
    lines.push("两份配置的 MCP server 定义完全一致。");
    return `${lines.join("\n")}\n`;
  }

  for (const item of report.added) {
    lines.push(`+ [新增] ${item.name} (${item.transport})`);
  }
  for (const item of report.removed) {
    lines.push(`- [删除] ${item.name} (${item.transport})`);
  }
  for (const item of report.changed) {
    lines.push(`~ [变更] ${item.name}`);
    for (const c of item.changes) {
      lines.push(`    ${c.field}: ${JSON.stringify(c.left)} -> ${JSON.stringify(c.right)}`);
    }
  }

  return `${lines.join("\n")}\n`;
}
