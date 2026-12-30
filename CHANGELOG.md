# Changelog

All notable changes to `nexusclaw-hotl-connectors` are documented in this file.

## [1.0.0] - 2026-12-30

### Added
- Core zero-dependency `HotlConnectorPipeline` (`src/hotl-pipeline.mjs`) backed by Node.js 24 built-in `node:sqlite`.
- Tamper-evident SHA-256 pre-write rollback snapshot ledger (`rollback_ledger`, `object_spine`, `rollback_executions`), multi-region RBAC isolation, and idempotent replay protection.
- Eight non-invasive System-of-Action overlay adapters (`mutatesSorSchema: false`):
  - `feishu-overlay.mjs` (`OBJ-01`, `OBJ-18`, `OBJ-33`)
  - `dingtalk-overlay.mjs` (`OBJ-20`, `OBJ-57`)
  - `weaver-oa-overlay.mjs` (`OBJ-15`, `OBJ-20`)
  - `kingdee-erp-overlay.mjs` (`OBJ-25`, `OBJ-26`, `OBJ-44`)
  - `salesforce-crm-overlay.mjs` (`OBJ-17`, `OBJ-18`, `OBJ-22`)
  - `sap-erp-overlay.mjs` (`OBJ-15`, `OBJ-27`, `OBJ-28`)
  - `aliyun-dw-overlay.mjs` (`OBJ-49`, `OBJ-53`, with cross-region RBAC enforcement)
  - `slack-overlay.mjs` (`OBJ-03`, `OBJ-33`, `OBJ-62`)
- Executable zero-dep CLI (`bin/nexusclaw-connectors.mjs`) supporting `list`, `demo --all`, `simulate --adapter <name>`, and `verify-ledger`.
- 36 deterministic `node:test` verification cases covering all 8 adapters, cross-region RBAC blocks, rollback restoration, SHA-256 SQLite tamper detection, CLI commands, and repository hygiene.
- 10 curated Good First Issues (`issues/connectors-good-first-issues-10.json`).
