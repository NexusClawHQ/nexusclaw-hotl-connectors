# Contributing to `nexusclaw-hotl-connectors`

Thank you for contributing to the NexusClaw Non-Invasive System-of-Action Overlay Connectors ecosystem!

## Architectural Guardrails

All contributions must preserve these four invariants:
1. **Zero External Runtime Dependencies**: Use Node.js 22+/24 built-ins only (`node:sqlite`, `node:crypto`, `node:test`, `node:assert/strict`, `node:fs`, `node:path`).
2. **Strict Non-Invasive Overlay (`mutatesSorSchema: false`)**: Adapters must never require custom ERP/CRM/OA database migrations or invasive vendor schema modifications.
3. **Canonical Ontology Alignment**: Every mapped object must reference a valid `OBJ-xx` Business Object and `DW-xx` Digital Workforce role from `NexusClawHQ/nexusclaw-enterprise-ontology`.
4. **Pure-EN Repository Hygiene**: Keep source code, tests, and documentation strictly in clear English with zero real customer PII or confidential names.

## Local Verification

```bash
npm run all
```

Browse `issues/connectors-good-first-issues-10.json` or open GitHub issues tagged `good first issue` to pick up scoped starter tasks.
