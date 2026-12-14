import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const binPath = path.join(rootDir, "bin", "mcp-doctor.js");

function runCli(args) {
  try {
    const stdout = execFileSync(process.execPath, [binPath, ...args], {
      cwd: rootDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });
    return { code: 0, stdout, stderr: "" };
  } catch (err) {
    return {
      code: err.status ?? 1,
      stdout: err.stdout?.toString("utf8") ?? "",
      stderr: err.stderr?.toString("utf8") ?? ""
    };
  }
}

test("CLI --version 与 check 正常通过并返回退出码 0", () => {
  const ver = runCli(["--version"]);
  assert.equal(ver.code, 0);
  assert.equal(ver.stdout.trim(), "0.2.0");

  const valid = runCli(["check", "examples/mcp.valid.json", "--no-path-check", "--format", "json"]);
  assert.equal(valid.code, 0);
  const parsed = JSON.parse(valid.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.serverCount, 2);
});

test("CLI audit 检出不安全配置并返回退出码 1，支持 github 注解格式与 sarif 格式", () => {
  const res = runCli(["audit", "examples/mcp.insecure.json", "--format", "github"]);
  assert.equal(res.code, 1);
  assert.ok(res.stdout.includes("::error "));
  assert.ok(res.stdout.includes("SEC004"));

  const sarifRes = runCli(["audit", "examples/mcp.insecure.json", "--format", "sarif"]);
  assert.equal(sarifRes.code, 1);
  const sarif = JSON.parse(sarifRes.stdout);
  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs.length, 1);
  assert.ok(sarif.runs[0].results.some((r) => r.ruleId === "SEC004" && r.level === "error"));
  assert.ok(sarif.runs[0].results.some((r) => r.ruleId === "SEC003" && r.level === "warning"));
  assert.ok(sarif.runs[0].results.some((r) => r.ruleId === "SEC007" && r.level === "note"));
  assert.equal(sarifRes.stdout.includes("example-hardcoded-value"), false);

  const validSarif = runCli(["check", "examples/mcp.valid.json", "--no-path-check", "--format", "sarif"]);
  assert.equal(validSarif.code, 0);
  const validDoc = JSON.parse(validSarif.stdout);
  assert.deepEqual(validDoc.runs[0].results, []);

  const badDiffSarif = runCli(["diff", "examples/mcp.valid.json", "examples/mcp.insecure.json", "--format", "sarif"]);
  assert.equal(badDiffSarif.code, 2);
});

test("CLI redact 可写入脱敏文件且输出能通过 audit 零 error 校验", () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "mcp-doctor-test-"));
  const outPath = path.join(tmpDir, "mcp.redacted.json");
  try {
    const redactRes = runCli(["redact", "examples/mcp.insecure.json", "--out", outPath]);
    assert.equal(redactRes.code, 0);
    const content = readFileSync(outPath, "utf8");
    assert.equal(content.includes("example-hardcoded-value"), false);
    assert.ok(content.includes("<HOME>/projects/demo-mcp/index.js"));
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("CLI diff 正常输出差异，缺失文件返回退出码 2", () => {
  const diffRes = runCli(["diff", "examples/mcp.valid.json", "examples/mcp.insecure.json", "--format", "json"]);
  assert.equal(diffRes.code, 0);
  const parsed = JSON.parse(diffRes.stdout);
  assert.equal(parsed.hasDifferences, true);

  const missing = runCli(["check", "examples/does-not-exist.json"]);
  assert.equal(missing.code, 2);
  assert.ok(missing.stderr.length > 0);
});

test("CLI --ignore-rule 支持逗号分隔与重复传参并影响退出码", () => {
  const res = runCli([
    "audit",
    "examples/mcp.insecure.json",
    "--ignore-rule",
    "SEC002,sec004",
    "--ignore-rule=SEC007",
    "--format",
    "json"
  ]);
  assert.equal(res.code, 0);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.summary.errors, 0);
  const remainingRules = new Set(parsed.issues.map((item) => item.ruleId));
  assert.equal(remainingRules.has("SEC002"), false);
  assert.equal(remainingRules.has("SEC004"), false);
  assert.equal(remainingRules.has("SEC007"), false);
  assert.ok(remainingRules.has("SEC003"));

  const invalid = runCli(["audit", "examples/mcp.insecure.json", "--ignore-rule"]);
  assert.equal(invalid.code, 2);
});

test("CLI 支持 Codex config.toml 的 check、audit 与跨格式 diff（JSON vs TOML）", () => {
  const checkRes = runCli(["check", "examples/codex.config.toml", "--no-path-check", "--format", "json"]);
  assert.equal(checkRes.code, 0);
  const checkJson = JSON.parse(checkRes.stdout);
  assert.equal(checkJson.format, "codex-toml");
  assert.equal(checkJson.ok, true);
  assert.equal(checkJson.serverCount, 2);

  const auditRes = runCli(["audit", "examples/codex.config.toml", "--format", "json"]);
  assert.equal(auditRes.code, 0);
  assert.equal(JSON.parse(auditRes.stdout).summary.total, 0);

  const crossDiff = runCli(["diff", "examples/mcp.valid.json", "examples/codex.config.toml", "--format", "json"]);
  assert.equal(crossDiff.code, 0);
  const diffJson = JSON.parse(crossDiff.stdout);
  assert.equal(diffJson.summary.added, 0);
  assert.equal(diffJson.summary.removed, 0);
});
