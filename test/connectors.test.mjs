import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ADAPTER_LIST, ADAPTERS } from '../adapters/index.mjs';
import {
  CANONICAL_OBJECTS,
  DECISION_TYPES,
  HotlConnectorPipeline
} from '../src/hotl-pipeline.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const CLI_PATH = path.join(REPO_ROOT, 'bin', 'nexusclaw-connectors.mjs');

const CJK_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF]/;
const PLACEHOLDER_GH_RE = new RegExp('github\\.com/n\\u0065xusclaw/');

const RED_TEAM_PATTERNS = [
  new RegExp('\\u68a6\\u5929'),
  new RegExp('\\u84dd\\u5929\\u533b\\u7597'),
  new RegExp('\\u6781\\u5fae'),
  new RegExp('m\\u0065ngtian', 'i'),
  new RegExp('l\\u0061ntian', 'i'),
  new RegExp('j\\u0069wei', 'i'),
  new RegExp('\\u653f\\u5e9c'),
  new RegExp('\\u653f\\u52a1'),
  new RegExp('\\u653f\\u4f01'),
  new RegExp('\\u592e\\u56fd\\u4f01'),
  new RegExp('\\u4fe1\\u521b'),
  new RegExp('g\\u006fvernment-cloud', 'i'),
  new RegExp('best in the w\\u006frld', 'i'),
  new RegExp('100% gu\\u0061ranteed', 'i')
];

function createTestPipeline(dbPath = ':memory:') {
  let tick = 0;
  return new HotlConnectorPipeline({
    dbPath,
    adapters: ADAPTER_LIST,
    clock: () => {
      tick += 1;
      return `2026-12-30T01:00:${String(tick).padStart(2, '0')}.000Z`;
    }
  });
}

function cleanupSqliteFiles(dbPath) {
  for (const suffix of ['', '-wal', '-shm']) {
    const candidate = `${dbPath}${suffix}`;
    if (fs.existsSync(candidate)) {
      fs.rmSync(candidate, { force: true });
    }
  }
}

function walkRepoTextFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkRepoTextFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. Registry & Non-Invasive Overlay Invariants (Tests 01-03)
// ---------------------------------------------------------------------------

test('T01: Exactly 8 overlay adapters are registered and all enforce mutatesSorSchema === false', () => {
  const expectedIds = [
    'feishu-overlay',
    'dingtalk-overlay',
    'weaver-oa-overlay',
    'kingdee-erp-overlay',
    'salesforce-crm-overlay',
    'sap-erp-overlay',
    'aliyun-dw-overlay',
    'slack-overlay'
  ];
  assert.equal(ADAPTER_LIST.length, 8);
  for (const id of expectedIds) {
    assert.ok(ADAPTERS[id], `Missing adapter ${id}`);
    assert.equal(ADAPTERS[id].ADAPTER_META.mutatesSorSchema, false);
    assert.ok(ADAPTERS[id].ADAPTER_META.mappedObjects.length >= 2);
    assert.ok(ADAPTERS[id].ADAPTER_META.digitalRoles.length >= 2);
  }
});

test('T02: Every mapped OBJ-xx across all 8 adapters resolves to a canonical NexusClaw ontology object', () => {
  for (const adapter of ADAPTER_LIST) {
    for (const objId of adapter.ADAPTER_META.mappedObjects) {
      assert.ok(CANONICAL_OBJECTS[objId], `Unrecognized object ID ${objId} on ${adapter.ADAPTER_META.id}`);
    }
  }
});

test('T03: Pipeline rejects registration of any adapter that claims to mutate incumbent SoR schemas', () => {
  const pipeline = createTestPipeline();
  try {
    assert.throws(
      () =>
        pipeline.registerAdapter({
          ADAPTER_META: { id: 'bad-invasive-adapter', mutatesSorSchema: true, mappedObjects: ['OBJ-01'] }
        }),
      /non-invasive overlay invariant/
    );
  } finally {
    pipeline.close();
  }
});

// ---------------------------------------------------------------------------
// 2. All 8 Adapters — Green-Lane Auto-Clear Tests (Tests 04-11)
// ---------------------------------------------------------------------------

test('T04: feishu-overlay green-lane archives OBJ-01/18/33 and emits Feishu interactive card with rollback token', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent('feishu-overlay', ADAPTERS['feishu-overlay'].ADAPTER_META.sampleEvents.greenLane);
    assert.equal(res.decision, DECISION_TYPES.GREEN_LANE);
    assert.deepEqual(res.objectIds, ['OBJ-01', 'OBJ-18', 'OBJ-33']);
    assert.match(res.rollbackToken, /^rbk_[a-f0-9]{20}$/);
    assert.equal(res.outboundAction.msgType, 'interactive');
    assert.equal(res.outboundAction.card.header.template, 'green');
    assert.equal(res.outboundAction.mutatesSorSchema, false);
    assert.equal(pipeline.verifyLedger().ok, true);
  } finally {
    pipeline.close();
  }
});

test('T05: dingtalk-overlay green-lane collapses 4-tier serial queue on OBJ-20/57 with writeback payload', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent('dingtalk-overlay', ADAPTERS['dingtalk-overlay'].ADAPTER_META.sampleEvents.greenLane);
    assert.equal(res.decision, DECISION_TYPES.GREEN_LANE);
    assert.deepEqual(res.objectIds, ['OBJ-20', 'OBJ-57']);
    assert.equal(res.outboundAction.action, 'AGREE_GREEN_LANE_BYPASS');
    assert.equal(res.outboundAction.collapsedTiersSaved, 3);
    assert.equal(res.outboundAction.rollbackToken, res.rollbackToken);
  } finally {
    pipeline.close();
  }
});

test('T06: weaver-oa-overlay green-lane bypasses serial BPM on minor Class-C ECN (OBJ-15/20) with audit sync', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent('weaver-oa-overlay', ADAPTERS['weaver-oa-overlay'].ADAPTER_META.sampleEvents.greenLane);
    assert.equal(res.decision, DECISION_TYPES.GREEN_LANE);
    assert.deepEqual(res.objectIds, ['OBJ-15', 'OBJ-20']);
    assert.equal(res.outboundAction.bpmDisposition, 'HOTL_AUTO_ADVANCE_WITH_AUDIT_SYNC');
    assert.equal(res.outboundAction.auditSyncEnvelope.rollbackToken, res.rollbackToken);
  } finally {
    pipeline.close();
  }
});

test('T07: kingdee-erp-overlay green-lane resolves material shortage on OBJ-25/26/44 with pre-write rollback token', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent('kingdee-erp-overlay', ADAPTERS['kingdee-erp-overlay'].ADAPTER_META.sampleEvents.greenLane);
    assert.equal(res.decision, DECISION_TYPES.GREEN_LANE);
    assert.deepEqual(res.objectIds, ['OBJ-25', 'OBJ-26', 'OBJ-44']);
    assert.equal(res.outboundAction.action, 'ALLOCATE_APPROVED_ALTERNATE_STOCK');
    assert.equal(res.outboundAction.preWriteRollbackToken, res.rollbackToken);
  } finally {
    pipeline.close();
  }
});

test('T08: salesforce-crm-overlay green-lane performs zero-manual-logging sync and approves quote on OBJ-17/18/22', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent(
      'salesforce-crm-overlay',
      ADAPTERS['salesforce-crm-overlay'].ADAPTER_META.sampleEvents.greenLane
    );
    assert.equal(res.decision, DECISION_TYPES.GREEN_LANE);
    assert.deepEqual(res.objectIds, ['OBJ-17', 'OBJ-18', 'OBJ-22']);
    assert.equal(res.outboundAction.patchBody.SBQQ__Status__c, 'Approved');
    assert.equal(res.outboundAction.zeroManualLoggingSync.manualFormsEliminated, true);
  } finally {
    pipeline.close();
  }
});

test('T09: sap-erp-overlay green-lane propagates ECN and releases urgent PR on OBJ-15/27/28', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent('sap-erp-overlay', ADAPTERS['sap-erp-overlay'].ADAPTER_META.sampleEvents.greenLane);
    assert.equal(res.decision, DECISION_TYPES.GREEN_LANE);
    assert.deepEqual(res.objectIds, ['OBJ-15', 'OBJ-27', 'OBJ-28']);
    assert.equal(res.outboundAction.odataDisposition, 'RELEASE_PR_AND_SYNC_MILESTONE');
    assert.equal(res.outboundAction.rollbackToken, res.rollbackToken);
  } finally {
    pipeline.close();
  }
});

test('T10: aliyun-dw-overlay green-lane dispatches region-scoped frontline action brief on OBJ-49/53', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent('aliyun-dw-overlay', ADAPTERS['aliyun-dw-overlay'].ADAPTER_META.sampleEvents.greenLane);
    assert.equal(res.decision, DECISION_TYPES.GREEN_LANE);
    assert.deepEqual(res.objectIds, ['OBJ-49', 'OBJ-53']);
    assert.equal(res.outboundAction.deliveryMode, 'PUSH_SCOPED_FRONTLINE_BRIEF');
    assert.equal(res.outboundAction.region, 'EAST-CN');
    assert.equal(res.outboundAction.dataLeaked, false);
  } finally {
    pipeline.close();
  }
});

test('T11: slack-overlay green-lane captures informal thread commitments into OBJ-03/33/62 preventing evaporation', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent('slack-overlay', ADAPTERS['slack-overlay'].ADAPTER_META.sampleEvents.greenLane);
    assert.equal(res.decision, DECISION_TYPES.GREEN_LANE);
    assert.deepEqual(res.objectIds, ['OBJ-03', 'OBJ-33', 'OBJ-62']);
    assert.equal(res.outboundAction.blocks[0].text, 'NexusClaw HOTL Capture Complete (Context Preserved)');
    const obj62 = pipeline.getObject('slack:OBJ-62:INQ-SG-3021');
    assert.equal(obj62.payload.contextEvaporationPrevented, true);
  } finally {
    pipeline.close();
  }
});

// ---------------------------------------------------------------------------
// 3. All 8 Adapters — Exception-Only HITL Escalation Tests (Tests 12-19)
// ---------------------------------------------------------------------------

test('T12: feishu-overlay escalates strategic 16.5% VIP concession to HITL with orange dossier card', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent('feishu-overlay', ADAPTERS['feishu-overlay'].ADAPTER_META.sampleEvents.hitlException);
    assert.equal(res.decision, DECISION_TYPES.HITL_EXCEPTION);
    assert.equal(res.outboundAction.card.header.template, 'orange');
    assert.ok(res.evaluation.humanJudgmentBoundary.includes('Strategic pricing'));
  } finally {
    pipeline.close();
  }
});

test('T13: dingtalk-overlay routes low-margin non-standard clause directly to VP Finance & Legal', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent(
      'dingtalk-overlay',
      ADAPTERS['dingtalk-overlay'].ADAPTER_META.sampleEvents.hitlException
    );
    assert.equal(res.decision, DECISION_TYPES.HITL_EXCEPTION);
    assert.equal(res.outboundAction.action, 'ROUTE_DIRECT_EXCEPTION_DOSSIER');
    assert.ok(res.evaluation.escalationTarget.includes('VP Finance'));
  } finally {
    pipeline.close();
  }
});

test('T14: weaver-oa-overlay escalates Class-A structural/regulatory ECN to Chief Engineer', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent(
      'weaver-oa-overlay',
      ADAPTERS['weaver-oa-overlay'].ADAPTER_META.sampleEvents.hitlException
    );
    assert.equal(res.decision, DECISION_TYPES.HITL_EXCEPTION);
    assert.equal(res.outboundAction.bpmDisposition, 'ESCALATE_TO_CHIEF_ENGINEER');
    assert.ok(res.evaluation.humanJudgmentBoundary.includes('regulatory'));
  } finally {
    pipeline.close();
  }
});

test('T15: kingdee-erp-overlay raises margin variance hold on unqualified vendor & -6.4% margin hit', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent(
      'kingdee-erp-overlay',
      ADAPTERS['kingdee-erp-overlay'].ADAPTER_META.sampleEvents.hitlException
    );
    assert.equal(res.decision, DECISION_TYPES.HITL_EXCEPTION);
    assert.equal(res.outboundAction.action, 'RAISE_MARGIN_VARIANCE_HOLD');
    assert.ok(res.evaluation.escalationTarget.includes('Finance Margin Controller'));
  } finally {
    pipeline.close();
  }
});

test('T16: salesforce-crm-overlay escalates $245k multi-year deal with custom liability cap to Deal Desk', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent(
      'salesforce-crm-overlay',
      ADAPTERS['salesforce-crm-overlay'].ADAPTER_META.sampleEvents.hitlException
    );
    assert.equal(res.decision, DECISION_TYPES.HITL_EXCEPTION);
    assert.equal(res.outboundAction.patchBody.SBQQ__Status__c, 'In Review - Deal Desk Dossier');
    assert.ok(res.evaluation.humanJudgmentBoundary.includes('custom liability'));
  } finally {
    pipeline.close();
  }
});

test('T17: sap-erp-overlay holds $78.5k unqualified supplier PR with expired certificate for Procurement Board', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent('sap-erp-overlay', ADAPTERS['sap-erp-overlay'].ADAPTER_META.sampleEvents.hitlException);
    assert.equal(res.decision, DECISION_TYPES.HITL_EXCEPTION);
    assert.equal(res.outboundAction.odataDisposition, 'HOLD_FOR_PROCUREMENT_BOARD');
    assert.ok(res.evaluation.escalationTarget.includes('Global Procurement Lead'));
  } finally {
    pipeline.close();
  }
});

test('T18: aliyun-dw-overlay escalates systemic -34.8% regional drop & channel cannibalization to Regional VP', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent(
      'aliyun-dw-overlay',
      ADAPTERS['aliyun-dw-overlay'].ADAPTER_META.sampleEvents.hitlException
    );
    assert.equal(res.decision, DECISION_TYPES.HITL_EXCEPTION);
    assert.equal(res.outboundAction.deliveryMode, 'ESCALATE_REGIONAL_VP_DOSSIER');
    assert.ok(res.evaluation.escalationTarget.includes('Regional Commercial VP'));
  } finally {
    pipeline.close();
  }
});

test('T19: slack-overlay escalates critical VIP hospital downtime thread immediately to leadership', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent('slack-overlay', ADAPTERS['slack-overlay'].ADAPTER_META.sampleEvents.hitlException);
    assert.equal(res.decision, DECISION_TYPES.HITL_EXCEPTION);
    assert.equal(res.outboundAction.blocks[0].text, 'NexusClaw HITL VIP Escalation Dossier');
    assert.ok(res.evaluation.humanJudgmentBoundary.includes('High-emotion VIP'));
  } finally {
    pipeline.close();
  }
});

// ---------------------------------------------------------------------------
// 4. Multi-Region RBAC, Idempotency, Rollback & Tamper Detection (Tests 20-27)
// ---------------------------------------------------------------------------

test('T20: aliyun-dw-overlay blocks EAST-CN actor probing SOUTH-CN sales anomalies with zero data leakage', () => {
  const pipeline = createTestPipeline();
  try {
    const probe = ADAPTERS['aliyun-dw-overlay'].ADAPTER_META.sampleEvents.rbacCrossRegionProbe;
    const res = pipeline.processEvent('aliyun-dw-overlay', probe);
    assert.equal(res.decision, DECISION_TYPES.RBAC_BLOCKED);
    assert.equal(res.outboundAction.actionType, 'RBAC_DENIED_AUDIT_NOTICE');
    assert.equal(res.outboundAction.dataLeaked, false);
    assert.equal(res.outboundAction.recommendedRepActions, undefined);
    assert.ok(res.outboundAction.redactedFields.includes('conversionDropPct'));
    assert.equal(pipeline.listObjects().length, 0, 'Blocked cross-region probe must not write objects');
    assert.equal(pipeline.verifyLedger().ok, true);
  } finally {
    pipeline.close();
  }
});

test('T21: Cross-region RBAC block enforces isolation across ERP adapters (kingdee-erp-overlay)', () => {
  const pipeline = createTestPipeline();
  try {
    const forged = {
      ...ADAPTERS['kingdee-erp-overlay'].ADAPTER_META.sampleEvents.greenLane,
      eventId: 'kd_forged_cross_region_01',
      region: 'EU-DE',
      actor: { actorId: 'dw-10-east-only', role: 'DW-10', allowedRegions: ['EAST-CN'] }
    };
    const res = pipeline.processEvent('kingdee-erp-overlay', forged);
    assert.equal(res.decision, DECISION_TYPES.RBAC_BLOCKED);
    assert.equal(res.outboundAction.dataLeaked, false);
    assert.equal(pipeline.listObjects().length, 0);
  } finally {
    pipeline.close();
  }
});

test('T22: Idempotent replay returns identical cached rollback token without duplicating SQLite ledger rows', () => {
  const pipeline = createTestPipeline();
  try {
    const evt = ADAPTERS['salesforce-crm-overlay'].ADAPTER_META.sampleEvents.greenLane;
    const first = pipeline.processEvent('salesforce-crm-overlay', evt);
    const second = pipeline.processEvent('salesforce-crm-overlay', evt);

    assert.equal(first.idempotentReplay, false);
    assert.equal(second.idempotentReplay, true);
    assert.equal(second.rollbackToken, first.rollbackToken);
    assert.equal(second.entryHash, first.entryHash);
    assert.equal(pipeline.verifyLedger().count, 1);
  } finally {
    pipeline.close();
  }
});

test('T23: Pre-write rollback restores newly created Business Objects to absent state cleanly', () => {
  const pipeline = createTestPipeline();
  try {
    const res = pipeline.processEvent('feishu-overlay', ADAPTERS['feishu-overlay'].ADAPTER_META.sampleEvents.greenLane);
    assert.equal(pipeline.listObjects().length, 3);

    const rb = pipeline.rollback(res.rollbackToken, 'Operator verified post-write revert');
    assert.equal(rb.ok, true);
    assert.equal(rb.restoredObjectCount, 3);
    assert.equal(pipeline.listObjects().length, 0);
    assert.equal(pipeline.verifyLedger().ok, true);
  } finally {
    pipeline.close();
  }
});

test('T24: Pre-write rollback restores mutated Business Object to exact prior version and payload', () => {
  const pipeline = createTestPipeline();
  try {
    const evt1 = ADAPTERS['kingdee-erp-overlay'].ADAPTER_META.sampleEvents.greenLane;
    pipeline.processEvent('kingdee-erp-overlay', evt1);
    const v1 = pipeline.getObject('kingdee:OBJ-25:MO-2026-8841');
    assert.equal(v1.version, 1);
    assert.equal(v1.payload.scheduleShiftHours, 12);

    const evt2 = {
      ...evt1,
      eventId: 'kd_erp_20261230_301_update',
      payload: { ...evt1.payload, scheduleShiftHours: 20 }
    };
    const res2 = pipeline.processEvent('kingdee-erp-overlay', evt2);
    const v2 = pipeline.getObject('kingdee:OBJ-25:MO-2026-8841');
    assert.equal(v2.version, 2);
    assert.equal(v2.payload.scheduleShiftHours, 20);

    pipeline.rollback(res2.rollbackToken, 'Revert schedule shift to prior snapshot');
    const restored = pipeline.getObject('kingdee:OBJ-25:MO-2026-8841');
    assert.equal(restored.version, 1);
    assert.equal(restored.payload.scheduleShiftHours, 12);
    assert.equal(pipeline.verifyLedger().ok, true);
  } finally {
    pipeline.close();
  }
});

test('T25: Persisted node:sqlite ledger verifies intact SHA-256 chain and detects direct SQL tampering', () => {
  const tmpDb = path.join(os.tmpdir(), `nexusclaw-conn-tamper-${process.pid}-${Date.now()}.sqlite`);
  try {
    const pipeline = createTestPipeline(tmpDb);
    try {
      for (const adapter of ADAPTER_LIST) {
        pipeline.processEvent(adapter.ADAPTER_META.id, adapter.ADAPTER_META.sampleEvents.greenLane);
      }
      const clean = pipeline.verifyLedger();
      assert.equal(clean.ok, true);
      assert.equal(clean.count, 8);
      assert.match(clean.rootHash, /^[a-f0-9]{64}$/);
    } finally {
      pipeline.close();
    }

    // Tamper directly with row seq=3 in persisted SQLite DB
    const rawDb = new DatabaseSync(tmpDb);
    try {
      rawDb.prepare("UPDATE rollback_ledger SET decision = 'TAMPERED_DECISION' WHERE seq = 3").run();
    } finally {
      rawDb.close();
    }

    const verifier = createTestPipeline(tmpDb);
    try {
      const check = verifier.verifyLedger();
      assert.equal(check.ok, false);
      assert.equal(check.brokenAt, 3);
      assert.match(check.reason, /SHA-256 tamper detected/);
    } finally {
      verifier.close();
    }
  } finally {
    cleanupSqliteFiles(tmpDb);
    assert.equal(fs.existsSync(tmpDb), false, 'Temp SQLite file must be removed cleanly');
  }
});

test('T26: Ledger detects prev_hash chain linkage tampering on persisted SQLite database', () => {
  const tmpDb = path.join(os.tmpdir(), `nexusclaw-conn-chain-${process.pid}-${Date.now()}.sqlite`);
  try {
    const pipeline = createTestPipeline(tmpDb);
    try {
      pipeline.processEvent('feishu-overlay', ADAPTERS['feishu-overlay'].ADAPTER_META.sampleEvents.greenLane);
      pipeline.processEvent('slack-overlay', ADAPTERS['slack-overlay'].ADAPTER_META.sampleEvents.greenLane);
    } finally {
      pipeline.close();
    }

    const rawDb = new DatabaseSync(tmpDb);
    try {
      rawDb.prepare("UPDATE rollback_ledger SET prev_hash = 'deadbeef' WHERE seq = 2").run();
    } finally {
      rawDb.close();
    }

    const verifier = createTestPipeline(tmpDb);
    try {
      const check = verifier.verifyLedger();
      assert.equal(check.ok, false);
      assert.equal(check.brokenAt, 2);
      assert.match(check.reason, /Chain break/);
    } finally {
      verifier.close();
    }
  } finally {
    cleanupSqliteFiles(tmpDb);
  }
});

test('T27: Rollback with unknown token throws deterministic error', () => {
  const pipeline = createTestPipeline();
  try {
    assert.throws(() => pipeline.rollback('rbk_00000000000000000000'), /not found in ledger/);
  } finally {
    pipeline.close();
  }
});

// ---------------------------------------------------------------------------
// 5. Executable CLI Verification (Tests 28-33)
// ---------------------------------------------------------------------------

test('T28: CLI `list --json` outputs all 8 adapters with mutatesSorSchema === false', () => {
  const out = execFileSync(process.execPath, [CLI_PATH, 'list', '--json'], { encoding: 'utf8' });
  const parsed = JSON.parse(out);
  assert.equal(parsed.totalAdapters, 8);
  assert.ok(parsed.adapters.every((a) => a.mutatesSorSchema === false));
});

test('T29: CLI `demo --all --json` executes all 17 sample events and passes SHA-256 ledger check', () => {
  const out = execFileSync(process.execPath, [CLI_PATH, 'demo', '--all', '--json'], { encoding: 'utf8' });
  const parsed = JSON.parse(out);
  assert.equal(parsed.totalEventsProcessed, 17);
  assert.equal(parsed.summary.ok, true);
  assert.equal(parsed.summary.byDecision[DECISION_TYPES.GREEN_LANE], 8);
  assert.equal(parsed.summary.byDecision[DECISION_TYPES.HITL_EXCEPTION], 8);
  assert.equal(parsed.summary.byDecision[DECISION_TYPES.RBAC_BLOCKED], 1);
});

test('T29b: demo --all --format markdown summarizes the current run and reports the ledger root', () => {
  const tmpDb = path.join(os.tmpdir(), `nexusclaw-cli-markdown-${process.pid}-${Date.now()}.sqlite`);
  const cli = (...args) => execFileSync(process.execPath, [CLI_PATH, ...args], { encoding: 'utf8' });
  try {
    const first = JSON.parse(cli('demo', '--all', '--db', tmpDb, '--json'));
    const out = cli('demo', '--all', '--db', tmpDb, '--format', 'markdown');
    const ledger = JSON.parse(cli('verify-ledger', '--db', tmpDb, '--json'));
    const rows = out.split('\n').filter((line) => line.startsWith('|'));
    assert.equal(rows[0], '| Adapter | Green lane | HITL exceptions | RBAC blocked |');
    assert.equal(rows.length, ADAPTER_LIST.length + 2);
    for (const { ADAPTER_META: meta } of ADAPTER_LIST) {
      const blocked = meta.sampleEvents.rbacCrossRegionProbe ? 1 : 0;
      assert.ok(rows.includes(`| ${meta.id} | 1 | 1 | ${blocked} |`));
    }
    assert.equal(ledger.count, first.totalEventsProcessed, 'replaying the samples must not add entries');
    assert.equal(ledger.rootHash, first.summary.rootHash);
    assert.ok(out.trimEnd().endsWith(`Root SHA-256: \`${ledger.rootHash}\``));
  } finally {
    cleanupSqliteFiles(tmpDb);
  }
});

test('T30: CLI `simulate --adapter feishu-overlay --scenario green --json` succeeds cleanly', () => {
  const out = execFileSync(
    process.execPath,
    [CLI_PATH, 'simulate', '--adapter', 'feishu-overlay', '--scenario', 'green', '--json'],
    { encoding: 'utf8' }
  );
  const parsed = JSON.parse(out);
  assert.equal(parsed.result.decision, DECISION_TYPES.GREEN_LANE);
  assert.equal(parsed.ledger.ok, true);
});

test('T31: CLI `simulate --adapter aliyun-dw-overlay --scenario rbac --json` blocks cross-region probe', () => {
  const out = execFileSync(
    process.execPath,
    [CLI_PATH, 'simulate', '--adapter', 'aliyun-dw-overlay', '--scenario', 'rbac', '--json'],
    { encoding: 'utf8' }
  );
  const parsed = JSON.parse(out);
  assert.equal(parsed.result.decision, DECISION_TYPES.RBAC_BLOCKED);
  assert.equal(parsed.result.outboundAction.dataLeaked, false);
  assert.equal(parsed.ledger.ok, true);
});

test('T32: CLI `verify-ledger --db <temp.sqlite>` returns exit 0 on intact DB and non-zero on tampered DB', () => {
  const tmpDb = path.join(os.tmpdir(), `nexusclaw-cli-verify-${process.pid}-${Date.now()}.sqlite`);
  try {
    execFileSync(process.execPath, [CLI_PATH, 'demo', '--all', '--db', tmpDb, '--json'], { encoding: 'utf8' });
    const okOut = execFileSync(process.execPath, [CLI_PATH, 'verify-ledger', '--db', tmpDb, '--json'], {
      encoding: 'utf8'
    });
    assert.equal(JSON.parse(okOut).ok, true);

    const rawDb = new DatabaseSync(tmpDb);
    try {
      rawDb.prepare("UPDATE rollback_ledger SET region = 'TAMPERED' WHERE seq = 1").run();
    } finally {
      rawDb.close();
    }

    assert.throws(() => {
      execFileSync(process.execPath, [CLI_PATH, 'verify-ledger', '--db', tmpDb, '--json'], {
        encoding: 'utf8',
        stdio: 'pipe'
      });
    });
  } finally {
    cleanupSqliteFiles(tmpDb);
  }
});

test('T33: CLI `verify-ledger` self-check runs cleanly without leaving any .sqlite files in repo root', () => {
  const out = execFileSync(process.execPath, [CLI_PATH, 'verify-ledger', '--json'], { encoding: 'utf8' });
  const parsed = JSON.parse(out);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.count, 8);
  const leftover = walkRepoTextFiles(REPO_ROOT).filter((f) => f.endsWith('.sqlite'));
  assert.deepEqual(leftover, []);
});

// ---------------------------------------------------------------------------
// 6. Governance, Good First Issues & Pure-EN Red-Team Hygiene (Tests 34-36)
// ---------------------------------------------------------------------------

test('T34: package.json declares zero external runtime dependencies and Apache-2.0 license', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.license, 'Apache-2.0');
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});

test('T35: issues/connectors-good-first-issues-10.json contains exact 10 issues GFI-CONN-01..GFI-CONN-10', () => {
  const gfiPath = path.join(REPO_ROOT, 'issues', 'connectors-good-first-issues-10.json');
  const gfi = JSON.parse(fs.readFileSync(gfiPath, 'utf8'));
  assert.equal(gfi.totalIssues, 10);
  assert.equal(gfi.issues.length, 10);
  const ids = gfi.issues.map((i) => i.id);
  const expected = Array.from({ length: 10 }, (_, idx) => `GFI-CONN-${String(idx + 1).padStart(2, '0')}`);
  assert.deepEqual(ids, expected);
  assert.ok(gfi.issues.every((i) => i.repository === 'NexusClawHQ/nexusclaw-hotl-connectors'));
});

test('T36: Strict 0 CJK, 0 placeholder URLs, and 0 red-team violations across all files in repository', () => {
  const files = walkRepoTextFiles(REPO_ROOT);
  assert.ok(files.length >= 18, `Expected >= 18 repo files, found ${files.length}`);
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(CJK_RE.test(content), false, `CJK character detected in ${file}`);
    assert.equal(PLACEHOLDER_GH_RE.test(content), false, `Placeholder owner URL detected in ${file}`);
    for (const pattern of RED_TEAM_PATTERNS) {
      assert.equal(pattern.test(content), false, `Red-team pattern ${pattern} matched in ${file}`);
    }
  }
});
