const SARIF_SCHEMA_URL = "https://json.schemastore.org/sarif-2.1.0.json";
const SARIF_INFO_URI = "https://github.com/webgaochao/mcp-doctor";

const RULE_SUMMARIES = {
  MCP001: "缺失受支持的 MCP 配置根节点",
  MCP002: "MCP 服务映射为空",
  MCP003: "单个 server 条目不是对象",
  MCP004: "server 既缺少 command 也缺少远端 url",
  MCP005: "server 同时定义了 command 与远端 url",
  MCP006: "args 不是字符串数组",
  MCP007: "env、headers 或 http_headers 类型非法",
  MCP008: "远端 url 格式非法或协议不受支持",
  MCP009: "找不到指定可执行命令或本地可执行文件",
  MCP010: "args 引用的本地脚本或目录路径不存在",
  MCP011: "env、headers 或 http_headers 存在空值或未替换占位符",
  SEC001: "命中已知高危云/平台凭据格式",
  SEC002: "Authorization 请求头包含疑似硬编码明文凭证",
  SEC003: "敏感字段疑似写入明文凭证",
  SEC004: "远端非本地 MCP 端点使用未加密 http:// 或 ws://",
  SEC005: "URL 中嵌入认证信息或敏感查询参数",
  SEC006: "命令或参数包含本机个人主目录绝对路径",
  SEC007: "通过 npx 或 uvx 启动的包未固定版本号"
};

/**
 * 将内部 severity 映射为 SARIF 2.1.0 level。
 * @param {string} severity
 * @returns {"error" | "warning" | "note"}
 */
function mapSarifLevel(severity) {
  if (severity === "error") return "error";
  if (severity === "warn") return "warning";
  return "note";
}

/**
 * 规范化 SARIF artifactLocation URI（统一正斜杠）。
 * @param {string} filePath
 */
function normalizeArtifactUri(filePath) {
  return String(filePath || "<memory>").replace(/\\/g, "/");
}

/**
 * 将 check / audit 诊断报告格式化为 SARIF 2.1.0 JSON 字符串。
 * @param {object} report
 */
function formatSarif(report) {
  const rules = [];
  const ruleIndexMap = new Map();
  const artifactUri = normalizeArtifactUri(report.filePath);

  const results = report.issues.map((item) => {
    const level = mapSarifLevel(item.severity);
    let ruleIndex = ruleIndexMap.get(item.ruleId);
    if (ruleIndex === undefined) {
      ruleIndex = rules.length;
      ruleIndexMap.set(item.ruleId, ruleIndex);
      const summary = RULE_SUMMARIES[item.ruleId] || item.ruleId;
      rules.push({
        id: item.ruleId,
        name: item.ruleId,
        shortDescription: { text: summary },
        defaultConfiguration: { level }
      });
    }

    return {
      ruleId: item.ruleId,
      ruleIndex,
      level,
      message: {
        text: `[${item.field}] ${item.message} 建议：${item.suggestion}`
      },
      locations: [
        {
          physicalLocation: {
            artifactLocation: {
              uri: artifactUri
            }
          },
          logicalLocations: [
            {
              name: item.field,
              fullyQualifiedName: item.field,
              kind: "member"
            }
          ]
        }
      ]
    };
  });

  const sarif = {
    $schema: SARIF_SCHEMA_URL,
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "mcp-doctor",
            informationUri: SARIF_INFO_URI,
            rules
          }
        },
        results
      }
    ]
  };

  return `${JSON.stringify(sarif, null, 2)}\n`;
}

/**
 * 转义 GitHub Actions 注解指令中的特殊字符。
 * @param {string} value
 */
function escapeGithubAnnotation(value) {
  return String(value).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

/**
 * 将 check / audit 结果格式化为 text、json、github 或 sarif 输出。
 * @param {object} report
 * @param {"text" | "json" | "github" | "sarif"} [format="text"]
 */
export function formatDiagnostics(report, format = "text") {
  if (format === "json") {
    return `${JSON.stringify(report, null, 2)}\n`;
  }

  if (format === "sarif") {
    return formatSarif(report);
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
