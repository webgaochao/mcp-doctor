export type Severity = "error" | "warn" | "info";
export type OutputFormat = "text" | "json" | "github" | "sarif";
export type TransportKind = "stdio" | "http" | "ambiguous" | "unknown";

export interface ParsedServer {
  name: string;
  config: unknown;
  transport: TransportKind;
}

export interface ParsedConfig {
  filePath: string;
  raw: unknown;
  format: "mcpServers" | "vscode-servers" | "nested-mcp-servers" | "codex-toml" | "unknown";
  containerPath: string[] | null;
  servers: ParsedServer[];
}

export interface DiagnosticIssue {
  ruleId: string;
  severity: Severity;
  server: string | null;
  field: string;
  message: string;
  suggestion: string;
}

export interface DiagnosticSummary {
  total: number;
  errors: number;
  warnings: number;
  infos: number;
}

export interface DiagnosticReport {
  command: "check" | "audit";
  filePath: string;
  format: ParsedConfig["format"];
  serverCount: number;
  ok: boolean;
  summary: DiagnosticSummary;
  issues: DiagnosticIssue[];
}

export interface CheckOptions {
  checkPath?: boolean;
  pathDirs?: string[];
  baseDir?: string;
  ignoreRules?: string[];
}

export interface AuditOptions {
  ignoreRules?: string[];
}

export interface RedactChange {
  server: string;
  field: string;
  reason: string;
}

export interface RedactReport {
  command: "redact";
  filePath: string;
  changes: RedactChange[];
  redactedObject: unknown;
  redactedJson: string;
}

export interface RedactOptions {
  redactPaths?: boolean;
}

export interface DiffReport {
  command: "diff";
  leftPath: string;
  rightPath: string;
  hasDifferences: boolean;
  summary: {
    added: number;
    removed: number;
    changed: number;
    unchanged: number;
  };
  added: Array<{ name: string; transport: TransportKind }>;
  removed: Array<{ name: string; transport: TransportKind }>;
  changed: Array<{
    name: string;
    changes: Array<{ field: string; type?: string; left: unknown; right: unknown }>;
  }>;
  unchanged: string[];
}

export function parseConfigContent(rawText: string, filePath?: string): ParsedConfig;
export function parseTomlConfig(rawText: string): Record<string, unknown>;
export function stripJsonCommentsAndTrailingCommas(rawText: string): string;
export function loadConfigFile(filePath: string): Promise<ParsedConfig>;
export function detectTransport(serverConfig: unknown): TransportKind;
export function checkConfig(parsed: ParsedConfig, options?: CheckOptions): DiagnosticReport;
export function summarizeIssues(issues: Array<{ severity: string }>): DiagnosticSummary;
export function auditConfig(parsed: ParsedConfig, options?: AuditOptions): DiagnosticReport;
export function matchKnownSecret(value: string): string | null;
export function isEnvPlaceholder(value: string): boolean;
export function maskPreview(value: string): string;
export function redactConfig(parsed: ParsedConfig, options?: RedactOptions): RedactReport;
export function diffConfigs(leftParsed: ParsedConfig, rightParsed: ParsedConfig): DiffReport;
export function formatDiagnostics(report: DiagnosticReport, format?: OutputFormat): string;
export function formatDiff(report: DiffReport, format?: "text" | "json"): string;
