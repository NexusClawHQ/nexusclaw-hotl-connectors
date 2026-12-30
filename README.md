# NexusClaw HOTL Connectors (`v1.0.0`)

[![CI](https://github.com/NexusClawHQ/nexusclaw-hotl-connectors/actions/workflows/ci.yml/badge.svg)](https://github.com/NexusClawHQ/nexusclaw-hotl-connectors/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![Node.js 24](https://img.shields.io/badge/Node.js-24%20Built--ins%20Only-339933.svg)](package.json)
[![Dependencies: 0](https://img.shields.io/badge/Dependencies-0-brightgreen.svg)](package.json)

**Zero-Dependency Non-Invasive System-of-Action (SoA) Overlay Connectors & Mock System-of-Record Webhook Pipeline** for the **[NexusClaw](https://nexusclaw.cn)** **AI-Native Enterprise Organizational Operating System**.

This standalone repository demonstrates in runnable Node.js 24 code how an enterprise Organizational Operating System overlays existing ERP, CRM, OA, Cloud Data Warehouse, and IM platforms **without ripping out incumbent vendors, modifying System-of-Record (SoR) database schemas, or waiting on multi-quarter IT migrations**.

Explore the live **NexusClaw Pure Org-OS Portal** at **[https://nexusclawhq.github.io/](https://nexusclawhq.github.io/)** or visit **[https://nexusclaw.cn](https://nexusclaw.cn)**.

---

## Why Non-Invasive System-of-Action Overlays Matter

Mid-to-large enterprises rarely suffer from a shortage of Systems of Record — they already run Feishu, DingTalk, Weaver OA, Kingdee ERP, Salesforce CRM, SAP S/4HANA, Alibaba Cloud DW, and Slack. End-to-end throughput stalls because work moves across those silos via **human-relay queues**, **ephemeral chat threads**, **multi-tier serial approvals**, **cold BI dashboards**, and **manual CRM form entry**:

1. **HOTL Autonomous Green-Lane + Exception-Only HITL** *(Klarna / Ramp / Sierra pattern)*: Within-policy transitions execute autonomously 24x7 in seconds while only threshold breaches and irreducible human-judgment calls escalate to accountable leaders with verified one-page dossiers.
2. **Accessible Enterprise Ontology Overlay** *(Palantir System-of-Action pattern)*: External vendor webhooks map cleanly into canonical NexusClaw Business Objects (`OBJ-01`..`OBJ-72` nouns) governed by role-bound Digital Workforce contracts (`DW-01`..`DW-26` verbs) while preserving `mutatesSorSchema === false`.
3. **Breaking the Personal Copilot Coordination Paradox**: Instead of generating isolated chat drafts that clog unchanged approval queues, every connector writes durable versioned objects and emits structured callbacks back to the native enterprise tool.
4. **Controllable Trust Foundation (Enabling Autonomous Confidence)**: Multi-region RBAC scope checks, idempotent replay protection, and tamper-evident `node:sqlite` SHA-256 pre-write rollback snapshots give CEOs and CIOs reversible confidence to lift manual rubber-stamp gates.

---

## 8 Runnable Zero-Dependency Overlay Adapters

Every adapter in `adapters/` enforces `mutatesSorSchema: false`, maps vendor-native payloads into canonical `OBJ-xx` Business Objects from [`nexusclaw-enterprise-ontology`](https://github.com/NexusClawHQ/nexusclaw-enterprise-ontology), evaluates deterministic HOTL rules, commits SHA-256 rollback snapshots into `node:sqlite`, and builds vendor-native callback payloads.

| # | Adapter Module | Target System of Record | Mapped Business Objects (`OBJ-xx`) | Digital Workforce Roles | Non-Invasive Overlay Flow |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `adapters/feishu-overlay.mjs` | **Feishu IM / Approval** | `OBJ-01` StoreLead, `OBJ-18` NonStandardDiscountRequest, `OBJ-33` RemoteVideoTriageSession | `DW-01`, `DW-06`, `DW-09` | Archives non-standard order/after-sales threads into objects and replies with green-lane or dossier Feishu Interactive Cards |
| 2 | `adapters/dingtalk-overlay.mjs` | **DingTalk BPMS** | `OBJ-20` DealDeskApprovalTicket, `OBJ-57` HotlGreenLanePolicy | `DW-09`, `DW-25` | Collapses multi-tier serial approval queues for within-policy deals; routes margin/clause exceptions directly to VP approvers |
| 3 | `adapters/weaver-oa-overlay.mjs` | **Weaver E10 OA / BPM** | `OBJ-15` EngineeringChangeNotice, `OBJ-20` DealDeskApprovalTicket | `DW-08`, `DW-09` | Executes HOTL bypass on minor Class-C ECNs and routine discounts with signed audit sync back to Weaver E10 |
| 4 | `adapters/kingdee-erp-overlay.mjs` | **Kingdee Cloud ERP** | `OBJ-25` FactoryWorkOrder, `OBJ-26` MaterialShortageAlert, `OBJ-44` MarginVarianceAlert | `DW-10`, `DW-12`, `DW-17` | Resolves approved alternate-stock shortages with pre-write rollback tokens; raises margin-variance holds on erosion |
| 5 | `adapters/salesforce-crm-overlay.mjs` | **Salesforce CRM** | `OBJ-17` StandardSalesOrder, `OBJ-18` NonStandardDiscountRequest, `OBJ-22` SubscriptionRenewalOrder | `DW-09`, `DW-19` | Performs zero-manual-logging touchpoint sync and green-lane quote clearance; escalates multi-year/custom-liability deals |
| 6 | `adapters/sap-erp-overlay.mjs` | **SAP S/4HANA** | `OBJ-15` EngineeringChangeNotice, `OBJ-27` UrgentPurchaseRequisition, `OBJ-28` SupplierDeliveryMilestone | `DW-08`, `DW-10` | Propagates approved ECNs across supplier milestones and releases within-band urgent PRs via OData/IDoc mocks |
| 7 | `adapters/aliyun-dw-overlay.mjs` | **Alibaba Cloud DW** | `OBJ-49` RegionalSalesDiagnosis, `OBJ-53` FieldRepDailyActionBrief | `DW-04`, `DW-05` | Converts regional DW sales anomalies into scoped frontline rep action briefs while hard-blocking cross-region RBAC probes |
| 8 | `adapters/slack-overlay.mjs` | **Slack Events API** | `OBJ-03` OmnichannelInquiry, `OBJ-33` RemoteVideoTriageSession, `OBJ-62` RoleHandoverContinuityPack | `DW-06`, `DW-24` | Captures informal thread commitments and owner handovers into durable objects to prevent context evaporation |

---

## Quickstart CLI (Node.js 22+ / 24, Zero `npm install`)

```bash
# 1. List all 8 registered non-invasive overlay adapters
node bin/nexusclaw-connectors.mjs list

# 2. Run all 8 adapters across green-lane, HITL exception, and cross-region RBAC scenarios
node bin/nexusclaw-connectors.mjs demo --all

# For reviews: summarize this run by adapter, followed by the full ledger root
node bin/nexusclaw-connectors.mjs demo --all --format markdown

# 3. Simulate a single adapter (scenarios: green | exception | rbac)
node bin/nexusclaw-connectors.mjs simulate --adapter feishu-overlay --scenario green --json
node bin/nexusclaw-connectors.mjs simulate --adapter aliyun-dw-overlay --scenario rbac --json

# 4. Verify SHA-256 rollback ledger integrity (in-memory self-check or persisted SQLite file)
node bin/nexusclaw-connectors.mjs verify-ledger

# 5. Execute the full verification suite (demo + 37 deterministic node:test assertions)
npm run all
```

### Programmatic API Example

```js
import { ADAPTER_LIST } from './adapters/index.mjs';
import { HotlConnectorPipeline } from './src/hotl-pipeline.mjs';

const pipeline = new HotlConnectorPipeline({ dbPath: ':memory:', adapters: ADAPTER_LIST });
const result = pipeline.processEvent(
  'kingdee-erp-overlay',
  ADAPTER_LIST[3].ADAPTER_META.sampleEvents.greenLane
);

console.log(result.decision, result.rollbackToken, pipeline.verifyLedger().ok);
pipeline.rollback(result.rollbackToken, 'Operator rollback drill');
pipeline.close();
```

---

## Architecture & Repository Layout

```text
nexusclaw-hotl-connectors/
├── adapters/
│   ├── feishu-overlay.mjs          # OBJ-01 / OBJ-18 / OBJ-33
│   ├── dingtalk-overlay.mjs        # OBJ-20 / OBJ-57
│   ├── weaver-oa-overlay.mjs       # OBJ-15 / OBJ-20
│   ├── kingdee-erp-overlay.mjs     # OBJ-25 / OBJ-26 / OBJ-44
│   ├── salesforce-crm-overlay.mjs  # OBJ-17 / OBJ-18 / OBJ-22
│   ├── sap-erp-overlay.mjs         # OBJ-15 / OBJ-27 / OBJ-28
│   ├── aliyun-dw-overlay.mjs       # OBJ-49 / OBJ-53 (cross-region RBAC demo)
│   ├── slack-overlay.mjs           # OBJ-03 / OBJ-33 / OBJ-62
│   └── index.mjs                   # Canonical 8-adapter registry
├── src/
│   └── hotl-pipeline.mjs           # Core router + node:sqlite SHA-256 rollback ledger + RBAC + idempotency
├── bin/
│   └── nexusclaw-connectors.mjs    # Executable CLI (list, demo, simulate, verify-ledger)
├── test/
│   └── connectors.test.mjs         # 37 zero-dep unit, tamper-detection, RBAC, rollback & CLI tests
└── issues/
    └── connectors-good-first-issues-10.json
```

---

## Honest Applicability & Irreducible Human-Judgment Boundaries

- **Small-Team Boundary (`<25` Staff or `1-2` Week POC)**: If your organization has fewer than `25` people, minimal cross-department approval queues, or needs a `1-2` week automation prototype, lightweight workflow tools such as **Dify**, **Coze**, or **n8n** are simpler and faster than deploying an enterprise Org-OS overlay spine.
- **Irreducible Human-Judgment Boundaries**: These connectors intentionally stop short of blind 100% automation. **Strategic pricing or gross-margin concessions**, **novel legal liability or regulatory clauses**, **unqualified supplier onboarding**, **high-emotion VIP escalations**, and **tacit executive relationship trade-offs** always escalate via `HITL_EXCEPTION_ESCALATION` with a pre-assembled object dossier.
- **Mock SoR Endpoints**: Outbound callbacks in this repository emit deterministic vendor-native mock payloads so every test runs offline with zero external credentials or live production mutations.

---

## Related NexusClaw Open-Source Repositories

- **[`NexusClawHQ/nexusclaw-enterprise-ontology`](https://github.com/NexusClawHQ/nexusclaw-enterprise-ontology)** — Canonical 72 Business Objects x 26 Digital Workforce Roles x 161 Industry Workflow Playbooks.
- **[`NexusClawHQ/nexusclaw-org-flow-benchmark`](https://github.com/NexusClawHQ/nexusclaw-org-flow-benchmark)** — Reproducible synthetic Org-OS discrete-event simulations (`FLG-21`, `FLG-22`, `FLG-23`).
- **[`NexusClawHQ/awesome-ai-native-organization`](https://github.com/NexusClawHQ/awesome-ai-native-organization)** — Curated community index of AI-native organizational research, System-of-Action architectures, benchmarks, and lightweight builders.
- **[NexusClaw Pure Org-OS Portal](https://nexusclawhq.github.io/)** | **[NexusClaw Official Website](https://nexusclaw.cn)**

---

## License

Licensed under the [Apache License 2.0](LICENSE).
