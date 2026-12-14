import test from "node:test";
import assert from "node:assert/strict";
import { auditConfig, formatDiagnostics, parseConfigContent } from "../src/index.js";

test("formatDiagnostics sarif 输出符合 SARIF 2.1.0 结构并正确映射严重级别", () => {
  const report = {
    command: "audit",
    filePath: "configs\\demo\\mcp.json",
    format: "mcpServers",
    serverCount: 2,
    ok: false,
    summary: { total: 4, errors: 1, warnings: 2, infos: 1 },
    issues: [
      {
        ruleId: "SEC004",
        severity: "error",
        server: "remote",
        field: "mcpServers.remote.url",
        message: "远端使用了明文 http:// 协议。",
        suggestion: "升级为 https://。"
      },
      {
        ruleId: "SEC006",
        severity: "warn",
        server: "local",
        field: "mcpServers.local.command",
        message: "命令包含个人主目录绝对路径。",
        suggestion: "改用相对路径。"
      },
      {
        ruleId: "SEC006",
        severity: "warn",
        server: "local",
        field: "mcpServers.local.args[0]",
        message: "参数包含个人主目录绝对路径。",
        suggestion: "改用相对路径。"
      },
      {
        ruleId: "SEC007",
        severity: "info",
        server: "local",
        field: "mcpServers.local.args",
        message: "包未固定版本号。",
        suggestion: "锁定版本。"
      }
    ]
  };

  const sarif = JSON.parse(formatDiagnostics(report, "sarif"));
  assert.equal(sarif.version, "2.1.0");
  assert.equal(typeof sarif.$schema, "string");
  assert.ok(sarif.$schema.includes("sarif-2.1.0"));
  assert.equal(sarif.runs.length, 1);

  const run = sarif.runs[0];
  assert.equal(run.tool.driver.name, "mcp-doctor");
  assert.equal(run.tool.driver.rules.length, 3);
  assert.deepEqual(
    run.tool.driver.rules.map((r) => r.id),
    ["SEC004", "SEC006", "SEC007"]
  );

  assert.equal(run.results.length, 4);
  assert.equal(run.results[0].level, "error");
  assert.equal(run.results[0].ruleIndex, 0);
  assert.equal(run.results[1].level, "warning");
  assert.equal(run.results[1].ruleIndex, 1);
  assert.equal(run.results[2].level, "warning");
  assert.equal(run.results[2].ruleIndex, 1);
  assert.equal(run.results[3].level, "note");
  assert.equal(run.results[3].ruleIndex, 2);

  for (const result of run.results) {
    assert.equal(result.locations.length, 1);
    assert.equal(
      result.locations[0].physicalLocation.artifactLocation.uri,
      "configs/demo/mcp.json"
    );
    assert.equal(result.locations[0].logicalLocations.length, 1);
    assert.ok(result.message.text.includes(result.locations[0].logicalLocations[0].name));
  }
});

test("formatDiagnostics sarif 在无问题时返回空 results 数组且有效", () => {
  const sarif = JSON.parse(
    formatDiagnostics(
      {
        command: "check",
        filePath: "examples/mcp.valid.json",
        format: "mcpServers",
        serverCount: 2,
        ok: true,
        summary: { total: 0, errors: 0, warnings: 0, infos: 0 },
        issues: []
      },
      "sarif"
    )
  );

  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs.length, 1);
  assert.deepEqual(sarif.runs[0].tool.driver.rules, []);
  assert.deepEqual(sarif.runs[0].results, []);
});

test("formatDiagnostics sarif 严禁输出任何明文密钥", () => {
  const fakeOpenAiKey = ["sk", "proj", "UnitTestSarifSecretKey00000000000"].join("-");
  const fakeGithubToken = ["ghp", "UnitTestSarifSecretToken1234567890"].join("_");
  const fakeBearerToken = ["Bearer", "demo-sarif-hardcoded-bearer-999999"].join(" ");

  const parsed = parseConfigContent(
    JSON.stringify({
      mcpServers: {
        leaky: {
          url: "https://mcp.example.com/sse",
          headers: { Authorization: fakeBearerToken },
          env: {
            OPENAI_API_KEY: fakeOpenAiKey,
            GITHUB_TOKEN: fakeGithubToken
          }
        }
      }
    }),
    "leaky.json"
  );

  const report = auditConfig(parsed);
  const output = formatDiagnostics(report, "sarif");
  const sarif = JSON.parse(output);

  assert.equal(sarif.runs[0].results.length, 3);
  assert.equal(output.includes(fakeOpenAiKey), false);
  assert.equal(output.includes(fakeGithubToken), false);
  assert.equal(output.includes("demo-sarif-hardcoded-bearer-999999"), false);
});
