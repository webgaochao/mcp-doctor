# 贡献指南（Contributing to mcp-doctor）

感谢你对 `mcp-doctor` 的关注！本项目坚持**零第三方运行时依赖、规则高信噪比、输出绝不回显明文密钥**三项核心原则。

## 本地开发环境

- Node.js `>= 20.0.0`（无需安装任何 npm 依赖）

```bash
git clone https://github.com/webgaochao/mcp-doctor.git
cd mcp-doctor
npm test
npm run smoke
```

## 新增或修改检查/审计规则的规范

1. **避免正则回溯风险（ReDoS）**：新增检测规则时禁止使用嵌套量词或无界回溯正则，优先采用有界长度匹配。
2. **输出严禁回显明文凭据**：所有安全告警消息中不得原样打印疑似密钥，必须经过 `maskPreview()` 或标注为已脱敏。
3. **测试绝不包含真实密钥**：单元测试中涉及凭据模式验证时，请通过动态拼接的明显假值构造用例，避免触发 Secret Scanning。
4. **补充正反测试用例**：每条新增规则须在 `test/` 中同时覆盖命中用例与不误报用例（例如 `${ENV_VAR}` 占位符与 `localhost` 豁免）。
5. **同步更新文档与类型**：若调整导出 API 或新增规则 ID，请同步更新 `types/index.d.ts` 与 `README.md`。

## Pull Request 流程

1. 从 `main` 切出清晰命名的功能分支（如 `feat/toml-config-support` 或 `fix/windows-path-check`）。
2. 确保 `npm test` 与 `npm run smoke` 全部通过。
3. 在 PR 描述中写明变更动机、规则编号/影响范围以及本地验证命令结果。
4. 保持单次 PR 聚焦于一个问题或一项特性，便于快速审阅合并。
