#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  auditConfig,
  checkConfig,
  diffConfigs,
  formatDiagnostics,
  formatDiff,
  loadConfigFile,
  redactConfig
} from "../src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * 读取 package.json 中的当前版本号。
 */
async function readVersion() {
  const pkgPath = path.resolve(__dirname, "../package.json");
  const pkg = JSON.parse(await readFile(pkgPath, "utf8"));
  return pkg.version || "0.0.0";
}

function getHelpText() {
  return `mcp-doctor — 零依赖 MCP 配置诊断、安全审计、脱敏导出与差异比对工具

用法:
  mcp-doctor check <config.json> [--format text|json|github|sarif] [--strict] [--no-path-check] [--ignore-rule <id1,id2>]
  mcp-doctor audit <config.json> [--format text|json|github|sarif] [--strict] [--ignore-rule <id1,id2>]
  mcp-doctor redact <config.json> [--out <output.json>] [--keep-paths] [--format text|json]
  mcp-doctor diff <left.json> <right.json> [--format text|json]

选项:
  --format <fmt>        输出格式：text（默认）、json、github、sarif（github/sarif 仅 check/audit）
  --strict              将 warning 也视为失败（返回退出码 1）
  --no-path-check       check 时跳过本机 PATH 与脚本路径存在性检查
  --ignore-rule <ids>   跳过指定规则编号（逗号分隔或重复传参，如 SEC007,SEC006）
  --out <file>          redact 时将脱敏结果写入目标文件
  --keep-paths          redact 时保留本机主目录路径（默认脱敏为 <HOME>）
  -h, --help            显示帮助信息
  -v, --version         显示版本号

退出码:
  0  通过 / 执行成功
  1  发现 error（或 --strict 模式下发现 warn）
  2  参数错误、文件不可读或 JSON 解析失败
`;
}

/**
 * 解析命令行参数。
 * @param {string[]} argv
 */
function parseArgs(argv) {
  const positionals = [];
  const flags = {
    format: "text",
    strict: false,
    noPathCheck: false,
    keepPaths: false,
    ignoreRules: [],
    out: null,
    help: false,
    version: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "-h" || token === "--help") {
      flags.help = true;
    } else if (token === "-v" || token === "--version") {
      flags.version = true;
    } else if (token === "--strict") {
      flags.strict = true;
    } else if (token === "--no-path-check") {
      flags.noPathCheck = true;
    } else if (token === "--keep-paths") {
      flags.keepPaths = true;
    } else if (token === "--format") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw Object.assign(new Error("参数 `--format` 缺少取值（text|json|github|sarif）。"), {
          code: "INVALID_ARGS"
        });
      }
      flags.format = next;
      i += 1;
    } else if (token.startsWith("--format=")) {
      flags.format = token.slice("--format=".length);
    } else if (token === "--ignore-rule") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw Object.assign(new Error("参数 `--ignore-rule` 缺少规则编号（例如 SEC007,SEC006）。"), {
          code: "INVALID_ARGS"
        });
      }
      flags.ignoreRules.push(...next.split(",").map((s) => s.trim()).filter(Boolean));
      i += 1;
    } else if (token.startsWith("--ignore-rule=")) {
      const val = token.slice("--ignore-rule=".length);
      if (!val.trim()) {
        throw Object.assign(new Error("参数 `--ignore-rule` 缺少规则编号（例如 SEC007,SEC006）。"), {
          code: "INVALID_ARGS"
        });
      }
      flags.ignoreRules.push(...val.split(",").map((s) => s.trim()).filter(Boolean));
    } else if (token === "--out") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw Object.assign(new Error("参数 `--out` 缺少目标文件路径。"), {
          code: "INVALID_ARGS"
        });
      }
      flags.out = next;
      i += 1;
    } else if (token.startsWith("--out=")) {
      flags.out = token.slice("--out=".length);
    } else if (token.startsWith("-")) {
      throw Object.assign(new Error(`不支持的选项：${token}`), { code: "INVALID_ARGS" });
    } else {
      positionals.push(token);
    }
  }

  return { command: positionals[0] ?? null, args: positionals.slice(1), flags };
}

/**
 * CLI 主入口。
 * @param {string[]} argv
 */
async function main(argv) {
  let parsedArgs;
  try {
    parsedArgs = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`参数错误: ${err.message}\n\n${getHelpText()}`);
    process.exitCode = 2;
    return;
  }

  const { command, args, flags } = parsedArgs;

  if (flags.version) {
    process.stdout.write(`${await readVersion()}\n`);
    return;
  }

  if (flags.help || !command) {
    process.stdout.write(getHelpText());
    return;
  }

  if (command === "check" || command === "audit") {
    if (!["text", "json", "github", "sarif"].includes(flags.format)) {
      process.stderr.write(`参数错误: 不支持的输出格式 "${flags.format}"，期望 text|json|github|sarif。\n`);
      process.exitCode = 2;
      return;
    }
    if (args.length !== 1) {
      process.stderr.write(`参数错误: \`mcp-doctor ${command}\` 需要且仅需要 1 个配置文件路径。\n`);
      process.exitCode = 2;
      return;
    }

    try {
      const config = await loadConfigFile(args[0]);
      const report =
        command === "check"
          ? checkConfig(config, {
              checkPath: !flags.noPathCheck,
              ignoreRules: flags.ignoreRules
            })
          : auditConfig(config, { ignoreRules: flags.ignoreRules });

      process.stdout.write(formatDiagnostics(report, flags.format));
      const failed = report.summary.errors > 0 || (flags.strict && report.summary.warnings > 0);
      process.exitCode = failed ? 1 : 0;
    } catch (err) {
      process.stderr.write(`${err.message}\n`);
      process.exitCode = 2;
    }
    return;
  }

  if (command === "redact") {
    if (!["text", "json"].includes(flags.format)) {
      process.stderr.write(`参数错误: \`redact\` 仅支持 text 或 json 输出格式。\n`);
      process.exitCode = 2;
      return;
    }
    if (args.length !== 1) {
      process.stderr.write("参数错误: `mcp-doctor redact` 需要 1 个配置文件路径。\n");
      process.exitCode = 2;
      return;
    }

    try {
      const config = await loadConfigFile(args[0]);
      const result = redactConfig(config, { redactPaths: !flags.keepPaths });
      if (flags.out) {
        await writeFile(flags.out, result.redactedJson, "utf8");
        if (flags.format === "json") {
          process.stdout.write(
            `${JSON.stringify({ out: flags.out, changesCount: result.changes.length, changes: result.changes }, null, 2)}\n`
          );
        } else {
          process.stdout.write(
            `已生成脱敏配置：${flags.out}（共处理 ${result.changes.length} 处敏感项或本机路径）。\n`
          );
        }
      } else {
        process.stdout.write(result.redactedJson);
      }
    } catch (err) {
      process.stderr.write(`${err.message}\n`);
      process.exitCode = 2;
    }
    return;
  }

  if (command === "diff") {
    if (!["text", "json"].includes(flags.format)) {
      process.stderr.write(`参数错误: \`diff\` 仅支持 text 或 json 输出格式。\n`);
      process.exitCode = 2;
      return;
    }
    if (args.length !== 2) {
      process.stderr.write("参数错误: `mcp-doctor diff` 需要 2 个配置文件路径（左侧与右侧）。\n");
      process.exitCode = 2;
      return;
    }

    try {
      const left = await loadConfigFile(args[0]);
      const right = await loadConfigFile(args[1]);
      const report = diffConfigs(left, right);
      process.stdout.write(formatDiff(report, flags.format));
    } catch (err) {
      process.stderr.write(`${err.message}\n`);
      process.exitCode = 2;
    }
    return;
  }

  process.stderr.write(`参数错误: 未知子命令 "${command}"。\n\n${getHelpText()}`);
  process.exitCode = 2;
}

await main(process.argv.slice(2));
