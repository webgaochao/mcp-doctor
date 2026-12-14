import test from "node:test";
import assert from "node:assert/strict";
import { auditConfig, parseConfigContent } from "../src/index.js";

test("合规配置（占位符 + HTTPS + 锁版本）应无任何安全告警", () => {
  const parsed = parseConfigContent(
    JSON.stringify({
      mcpServers: {
        fs: {
          command: "npx",
          args: ["-y", "@modelcontextprotocol/server-filesystem@0.6.2", "."],
          env: { API_TOKEN: "${MY_API_TOKEN}" }
        },
        remote: {
          url: "https://mcp.example.com/sse",
          headers: { Authorization: "Bearer ${REMOTE_TOKEN}" }
        },
        localDev: {
          url: "http://127.0.0.1:8787/mcp"
        }
      }
    })
  );

  const report = auditConfig(parsed);
  assert.equal(report.ok, true);
  assert.equal(report.summary.total, 0);
});

test("准确检测高危硬编码凭据且不在输出消息中回显完整明文", () => {
  // 动态拼接测试用假凭据，避免源码出现静态敏感字面量
  const fakeOpenAiKey = ["sk", "proj", "UnitTestFakeKey000000000000000000"].join("-");
  const fakeGithubToken = ["ghp", "UnitTestFakeGitHubToken1234567890"].join("_");
  const fakeAwsKey = ["AKIA", "IOSFODNN7EXAMPLE"].join("");

  const parsed = parseConfigContent(
    JSON.stringify({
      mcpServers: {
        secrets: {
          command: "node",
          args: ["server.js", fakeAwsKey],
          env: {
            OPENAI_API_KEY: fakeOpenAiKey,
            GITHUB_TOKEN: fakeGithubToken
          }
        }
      }
    })
  );

  const report = auditConfig(parsed);
  assert.equal(report.ok, false);
  const sec001 = report.issues.filter((item) => item.ruleId === "SEC001");
  assert.equal(sec001.length, 3);

  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes(fakeOpenAiKey), false);
  assert.equal(serialized.includes(fakeGithubToken), false);
  assert.equal(serialized.includes(fakeAwsKey), false);
});

test("检测未加密远端协议、URL 敏感参数、硬编码认证头、本机路径与未锁版本包", () => {
  const parsed = parseConfigContent(
    JSON.stringify({
      mcpServers: {
        insecureRemote: {
          url: "http://api.example.com/mcp?api_key=demo-secret-123456",
          headers: {
            Authorization: "Bearer demo-hardcoded-bearer-token-987654"
          },
          env: {
            CUSTOM_SECRET: "hardcoded-custom-secret-value-001"
          }
        },
        localPath: {
          command: "npx",
          args: ["-y", "@modelcontextprotocol/server-memory", "/Users/alice/work/data"]
        }
      }
    })
  );

  const report = auditConfig(parsed);
  const ruleIds = new Set(report.issues.map((item) => item.ruleId));

  assert.equal(report.ok, false);
  assert.ok(ruleIds.has("SEC002"));
  assert.ok(ruleIds.has("SEC003"));
  assert.ok(ruleIds.has("SEC004"));
  assert.ok(ruleIds.has("SEC005"));
  assert.ok(ruleIds.has("SEC006"));
  assert.ok(ruleIds.has("SEC007"));
});

test("ignoreRules 支持大小写不敏感地跳过指定审计规则并同步更新 summary 与 ok 状态", () => {
  const parsed = parseConfigContent(
    JSON.stringify({
      mcpServers: {
        remote: {
          url: "http://api.example.com/mcp",
          args: ["/Users/alice/work/data"]
        }
      }
    })
  );

  const rawReport = auditConfig(parsed);
  assert.equal(rawReport.ok, false);
  assert.equal(rawReport.summary.errors, 1);
  assert.equal(rawReport.summary.warnings, 1);

  const filtered = auditConfig(parsed, { ignoreRules: ["sec004", "SEC006"] });
  assert.equal(filtered.ok, true);
  assert.equal(filtered.summary.total, 0);
});

test("能够审计 Codex config.toml 的 http_headers 硬编码凭据与不安全远端协议，且不误报 env_http_headers", () => {
  const fakeOpenAiKey = ["sk", "proj", "UnitTestTomlFakeKey00000000000000"].join("-");
  const toml = `
[mcp_servers.risky]
url = "http://mcp.example.com/sse"
env_http_headers = { "X-Api-Key" = "SAFE_ENV_VAR_NAME_ONLY" }

[mcp_servers.risky.http_headers]
Authorization = "Bearer demo-hardcoded-codex-token-999"

[mcp_servers.risky.env]
OPENAI_API_KEY = "${fakeOpenAiKey}"
`;

  const parsed = parseConfigContent(toml, "codex.toml");
  const report = auditConfig(parsed);
  const ruleIds = new Set(report.issues.map((item) => item.ruleId));

  assert.equal(report.ok, false);
  assert.ok(ruleIds.has("SEC001"));
  assert.ok(ruleIds.has("SEC002"));
  assert.ok(ruleIds.has("SEC004"));
  assert.equal(JSON.stringify(report).includes(fakeOpenAiKey), false);
});
