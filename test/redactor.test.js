import test from "node:test";
import assert from "node:assert/strict";
import { parseConfigContent, redactConfig } from "../src/index.js";

test("redactConfig 自动脱敏密钥、认证头、URL 查询参数与本机主目录路径", () => {
  const fakeToken = ["ghp", "UnitTestRedactToken12345678901234"].join("_");
  const parsed = parseConfigContent(
    JSON.stringify({
      mcpServers: {
        dev: {
          command: "/Users/alice/.local/bin/my-mcp",
          args: ["/Users/alice/projects/demo/index.js"],
          env: {
            GITHUB_TOKEN: fakeToken,
            PUBLIC_MODE: "readonly"
          }
        },
        api: {
          url: "https://user:pass@mcp.example.com/sse?token=demo-query-token-12345",
          headers: {
            Authorization: "Bearer demo-header-secret-value-999"
          }
        }
      }
    })
  );

  const result = redactConfig(parsed);
  const servers = result.redactedObject.mcpServers;

  assert.equal(servers.dev.command, "<HOME>/.local/bin/my-mcp");
  assert.equal(servers.dev.args[0], "<HOME>/projects/demo/index.js");
  assert.equal(servers.dev.env.GITHUB_TOKEN, "${GITHUB_TOKEN}");
  assert.equal(servers.dev.env.PUBLIC_MODE, "readonly");
  assert.equal(servers.api.headers.Authorization, "Bearer ${API_AUTHORIZATION}");
  assert.equal(servers.api.url.includes("user:pass"), false);
  assert.equal(servers.api.url.includes("demo-query-token-12345"), false);
  assert.ok(servers.api.url.includes("token=${TOKEN}"));
  assert.equal(result.redactedJson.includes(fakeToken), false);
  assert.ok(result.changes.length >= 5);
});

test("开启 redactPaths: false 时保留本机路径但仍脱敏密钥", () => {
  const parsed = parseConfigContent(
    JSON.stringify({
      mcpServers: {
        dev: {
          command: "node",
          args: ["/Users/alice/projects/demo/index.js"],
          env: {
            API_SECRET: "demo-secret-keep-paths-123456"
          }
        }
      }
    })
  );

  const result = redactConfig(parsed, { redactPaths: false });
  assert.equal(result.redactedObject.mcpServers.dev.args[0], "/Users/alice/projects/demo/index.js");
  assert.equal(result.redactedObject.mcpServers.dev.env.API_SECRET, "${API_SECRET}");
});
