import test from "node:test";
import assert from "node:assert/strict";
import { diffConfigs, parseConfigContent } from "../src/index.js";

test("diffConfigs 准确识别新增、删除、变更、一致的 server 并脱敏敏感 env 差异", () => {
  const left = parseConfigContent(
    JSON.stringify({
      mcpServers: {
        same: { command: "npx", args: ["-y", "pkg-a@1.0.0"] },
        removedOne: { command: "node", args: ["old.js"] },
        updated: {
          command: "npx",
          args: ["-y", "pkg-b@1.0.0"],
          env: {
            API_TOKEN: "old-secret-value-12345",
            LOG_LEVEL: "info"
          }
        }
      }
    }),
    "left.json"
  );

  const right = parseConfigContent(
    JSON.stringify({
      mcpServers: {
        same: { command: "npx", args: ["-y", "pkg-a@1.0.0"] },
        addedOne: { url: "https://mcp.example.com/sse" },
        updated: {
          command: "npx",
          args: ["-y", "pkg-b@2.0.0"],
          env: {
            API_TOKEN: "new-secret-value-67890",
            LOG_LEVEL: "debug"
          }
        }
      }
    }),
    "right.json"
  );

  const report = diffConfigs(left, right);
  assert.equal(report.hasDifferences, true);
  assert.deepEqual(report.summary, { added: 1, removed: 1, changed: 1, unchanged: 1 });
  assert.equal(report.added[0].name, "addedOne");
  assert.equal(report.removed[0].name, "removedOne");
  assert.equal(report.unchanged[0], "same");

  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes("old-secret-value-12345"), false);
  assert.equal(serialized.includes("new-secret-value-67890"), false);
  assert.ok(serialized.includes("[REDACTED]"));
});
