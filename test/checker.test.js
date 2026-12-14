import test from "node:test";
import assert from "node:assert/strict";
import { checkConfig, parseConfigContent } from "../src/index.js";

test("支持 mcpServers 与 VS Code servers 两种配置格式并通过校验", () => {
  const claudeStyle = parseConfigContent(
    JSON.stringify({
      mcpServers: {
        memory: {
          command: "npx",
          args: ["-y", "@modelcontextprotocol/server-memory@0.6.2"],
          env: { LOG_LEVEL: "info" }
        }
      }
    })
  );
  const r1 = checkConfig(claudeStyle, { checkPath: false });
  assert.equal(r1.ok, true);
  assert.equal(r1.format, "mcpServers");
  assert.equal(r1.summary.errors, 0);
  assert.equal(r1.summary.warnings, 0);

  const vscodeStyle = parseConfigContent(
    JSON.stringify({
      servers: {
        docs: {
          url: "https://mcp.example.com/sse",
          headers: { Authorization: "Bearer ${DOCS_TOKEN}" }
        }
      }
    })
  );
  const r2 = checkConfig(vscodeStyle, { checkPath: false });
  assert.equal(r2.ok, true);
  assert.equal(r2.format, "vscode-servers");
  assert.equal(r2.summary.errors, 0);
});

test("缺少受支持根节点时报告 MCP001 错误", () => {
  const parsed = parseConfigContent(JSON.stringify({ foo: "bar" }));
  const report = checkConfig(parsed, { checkPath: false });
  assert.equal(report.ok, false);
  assert.equal(report.issues[0].ruleId, "MCP001");
});

test("捕获缺失传输配置、非法 args/url 以及未替换占位符", () => {
  const parsed = parseConfigContent(
    JSON.stringify({
      mcpServers: {
        broken: {
          args: "not-an-array",
          env: { API_KEY: "<YOUR_API_KEY>" }
        },
        badUrl: {
          url: "ftp://example.com/mcp"
        },
        both: {
          command: "node",
          url: "https://example.com/mcp"
        }
      }
    })
  );
  const report = checkConfig(parsed, { checkPath: false });
  const ruleIds = new Set(report.issues.map((item) => item.ruleId));

  assert.equal(report.ok, false);
  assert.ok(ruleIds.has("MCP004"));
  assert.ok(ruleIds.has("MCP005"));
  assert.ok(ruleIds.has("MCP006"));
  assert.ok(ruleIds.has("MCP008"));
  assert.ok(ruleIds.has("MCP011"));
});

test("PATH 检查能够发现不存在的命令和绝对脚本路径", () => {
  const parsed = parseConfigContent(
    JSON.stringify({
      mcpServers: {
        missingCmd: {
          command: "definitely-not-installed-mcp-bin-xyz",
          args: ["/path/that/does/not/exist/server.js"]
        }
      }
    })
  );
  const report = checkConfig(parsed, { checkPath: true, pathDirs: [] });
  const ruleIds = new Set(report.issues.map((item) => item.ruleId));
  assert.ok(ruleIds.has("MCP009"));
  assert.ok(ruleIds.has("MCP010"));
});
