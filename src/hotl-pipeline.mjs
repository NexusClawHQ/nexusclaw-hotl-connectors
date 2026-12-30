/**
 * NexusClaw HOTL Non-Invasive Overlay Pipeline
 *
 * Zero-dependency System-of-Action (SoA) execution router backed by Node.js 24 built-in
 * `node:sqlite`. Maps external System-of-Record (ERP, CRM, OA, DW, IM) webhooks into
 * canonical NexusClaw Business Objects (OBJ-xx), enforces multi-region RBAC boundaries,
 * protects against duplicate event replay, evaluates deterministic HOTL Green-Lane vs
 * Exception-Only HITL rules, records tamper-evident SHA-256 pre-write rollback snapshots,
 * and emits non-invasive callback payloads without modifying incumbent SoR schemas.
 */

import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const CANONICAL_OBJECTS = Object.freeze({
  'OBJ-01': { id: 'OBJ-01', name: 'StoreLead', domain: 'customer_lead' },
  'OBJ-03': { id: 'OBJ-03', name: 'OmnichannelInquiry', domain: 'customer_lead' },
  'OBJ-15': { id: 'OBJ-15', name: 'EngineeringChangeNotice', domain: 'design_solution' },
  'OBJ-17': { id: 'OBJ-17', name: 'StandardSalesOrder', domain: 'commercial_order' },
  'OBJ-18': { id: 'OBJ-18', name: 'NonStandardDiscountRequest', domain: 'commercial_order' },
  'OBJ-20': { id: 'OBJ-20', name: 'DealDeskApprovalTicket', domain: 'commercial_order' },
  'OBJ-22': { id: 'OBJ-22', name: 'SubscriptionRenewalOrder', domain: 'commercial_order' },
  'OBJ-25': { id: 'OBJ-25', name: 'FactoryWorkOrder', domain: 'fulfillment_supply' },
  'OBJ-26': { id: 'OBJ-26', name: 'MaterialShortageAlert', domain: 'fulfillment_supply' },
  'OBJ-27': { id: 'OBJ-27', name: 'UrgentPurchaseRequisition', domain: 'fulfillment_supply' },
  'OBJ-28': { id: 'OBJ-28', name: 'SupplierDeliveryMilestone', domain: 'fulfillment_supply' },
  'OBJ-33': { id: 'OBJ-33', name: 'RemoteVideoTriageSession', domain: 'field_aftersales' },
  'OBJ-44': { id: 'OBJ-44', name: 'MarginVarianceAlert', domain: 'finance_dealdesk' },
  'OBJ-49': { id: 'OBJ-49', name: 'RegionalSalesDiagnosis', domain: 'regional_bi_action' },
  'OBJ-53': { id: 'OBJ-53', name: 'FieldRepDailyActionBrief', domain: 'regional_bi_action' },
  'OBJ-57': { id: 'OBJ-57', name: 'HotlGreenLanePolicy', domain: 'org_rules_governance' },
  'OBJ-62': { id: 'OBJ-62', name: 'RoleHandoverContinuityPack', domain: 'org_rules_governance' }
});

export const DECISION_TYPES = Object.freeze({
  GREEN_LANE: 'GREEN_LANE_AUTO_CLEAR',
  HITL_EXCEPTION: 'HITL_EXCEPTION_ESCALATION',
  RBAC_BLOCKED: 'RBAC_REGION_BLOCKED'
});

const GENESIS_HASH = '0'.repeat(64);

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function computeEntryHash(fields) {
  const material = [
    fields.ledgerId,
    fields.idempotencyKey,
    fields.adapterId,
    fields.sourceSystem,
    fields.eventId,
    fields.objectIdsJson,
    fields.ownerRole,
    fields.region,
    fields.decision,
    fields.beforeSnapshotJson,
    fields.afterSnapshotJson,
    fields.actionPayloadJson,
    fields.rollbackToken,
    fields.prevHash,
    fields.createdAt
  ].join('|');
  return sha256Hex(material);
}

function computeRollbackToken(idempotencyKey, beforeSnapshotJson, afterSnapshotJson, prevHash) {
  return `rbk_${sha256Hex(`${idempotencyKey}|${beforeSnapshotJson}|${afterSnapshotJson}|${prevHash}`).slice(0, 20)}`;
}

export function verifyRegionRbac(actor, targetRegion) {
  const normalizedTarget = String(targetRegion || '').trim().toUpperCase();
  if (!normalizedTarget) {
    return {
      allowed: false,
      actorId: actor?.actorId || 'unknown',
      actorRole: actor?.role || 'UNASSIGNED',
      allowedRegions: [],
      targetRegion: 'UNSPECIFIED',
      reason: 'Missing target region scope on incoming System-of-Record event.'
    };
  }

  const allowedRegions = Array.isArray(actor?.allowedRegions)
    ? actor.allowedRegions.map((r) => String(r).trim().toUpperCase())
    : [];

  const allowed = allowedRegions.includes('GLOBAL') || allowedRegions.includes(normalizedTarget);

  return {
    allowed,
    actorId: actor?.actorId || 'anonymous-service',
    actorRole: actor?.role || 'UNASSIGNED',
    allowedRegions,
    targetRegion: normalizedTarget,
    reason: allowed
      ? `Actor '${actor?.actorId || 'service'}' authorized for region '${normalizedTarget}'.`
      : `Cross-region RBAC block: actor '${actor?.actorId || 'unknown'}' scoped to [${allowedRegions.join(', ') || 'NONE'}] cannot access or mutate region '${normalizedTarget}'.`
  };
}

export class HotlConnectorPipeline {
  constructor(options = {}) {
    this.dbPath = options.dbPath || ':memory:';
    this.clock = typeof options.clock === 'function' ? options.clock : () => new Date().toISOString();
    this.adapters = new Map();
    this.db = new DatabaseSync(this.dbPath);
    this.#initSchema();

    if (Array.isArray(options.adapters)) {
      for (const adapter of options.adapters) {
        this.registerAdapter(adapter);
      }
    }
  }

  #initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS rollback_ledger (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        ledger_id TEXT UNIQUE NOT NULL,
        idempotency_key TEXT UNIQUE NOT NULL,
        adapter_id TEXT NOT NULL,
        source_system TEXT NOT NULL,
        event_id TEXT NOT NULL,
        object_ids_json TEXT NOT NULL,
        owner_role TEXT NOT NULL,
        region TEXT NOT NULL,
        decision TEXT NOT NULL,
        before_snapshot_json TEXT NOT NULL,
        after_snapshot_json TEXT NOT NULL,
        action_payload_json TEXT NOT NULL,
        rollback_token TEXT NOT NULL,
        prev_hash TEXT NOT NULL,
        entry_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS object_spine (
        object_instance_id TEXT PRIMARY KEY,
        object_type TEXT NOT NULL,
        object_name TEXT NOT NULL,
        source_system TEXT NOT NULL,
        source_record_id TEXT NOT NULL,
        region TEXT NOT NULL,
        state TEXT NOT NULL,
        version INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS rollback_executions (
        exec_seq INTEGER PRIMARY KEY AUTOINCREMENT,
        rollback_token TEXT NOT NULL,
        restored_object_count INTEGER NOT NULL,
        reason TEXT NOT NULL,
        executed_at TEXT NOT NULL,
        receipt_hash TEXT NOT NULL
      );
    `);
  }

  registerAdapter(adapter) {
    if (!adapter || !adapter.ADAPTER_META || !adapter.ADAPTER_META.id) {
      throw new Error('Adapter must export ADAPTER_META with a unique id.');
    }
    if (adapter.ADAPTER_META.mutatesSorSchema !== false) {
      throw new Error(
        `Adapter '${adapter.ADAPTER_META.id}' violated non-invasive overlay invariant (mutatesSorSchema must be false).`
      );
    }
    for (const objId of adapter.ADAPTER_META.mappedObjects || []) {
      if (!CANONICAL_OBJECTS[objId]) {
        throw new Error(`Adapter '${adapter.ADAPTER_META.id}' references unknown Business Object '${objId}'.`);
      }
    }
    this.adapters.set(adapter.ADAPTER_META.id, adapter);
    return this;
  }

  listAdapters() {
    return Array.from(this.adapters.values()).map((a) => a.ADAPTER_META);
  }

  getAdapter(adapterId) {
    const adapter = this.adapters.get(adapterId);
    if (!adapter) {
      throw new Error(`Unknown adapter '${adapterId}'. Registered: ${Array.from(this.adapters.keys()).join(', ')}`);
    }
    return adapter;
  }

  #getPrevHash() {
    const row = this.db
      .prepare('SELECT entry_hash FROM rollback_ledger ORDER BY seq DESC LIMIT 1')
      .get();
    return row ? row.entry_hash : GENESIS_HASH;
  }

  #readBeforeSnapshots(businessObjects) {
    const stmt = this.db.prepare('SELECT * FROM object_spine WHERE object_instance_id = ?');
    const before = {};
    for (const obj of businessObjects) {
      const existing = stmt.get(obj.objectInstanceId);
      before[obj.objectInstanceId] = existing
        ? {
            objectInstanceId: existing.object_instance_id,
            objectType: existing.object_type,
            objectName: existing.object_name,
            sourceSystem: existing.source_system,
            sourceRecordId: existing.source_record_id,
            region: existing.region,
            state: existing.state,
            version: existing.version,
            payload: JSON.parse(existing.payload_json),
            updatedAt: existing.updated_at
          }
        : null;
    }
    return before;
  }

  #upsertObjectSpine(businessObjects, timestamp) {
    const readVersion = this.db.prepare('SELECT version FROM object_spine WHERE object_instance_id = ?');
    const upsert = this.db.prepare(`
      INSERT INTO object_spine (
        object_instance_id, object_type, object_name, source_system, source_record_id,
        region, state, version, payload_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(object_instance_id) DO UPDATE SET
        state = excluded.state,
        version = excluded.version,
        payload_json = excluded.payload_json,
        updated_at = excluded.updated_at
    `);

    const after = {};
    for (const obj of businessObjects) {
      const canonical = CANONICAL_OBJECTS[obj.objectType];
      if (!canonical) {
        throw new Error(`Invalid canonical Business Object type '${obj.objectType}'.`);
      }
      const prev = readVersion.get(obj.objectInstanceId);
      const nextVersion = prev ? prev.version + 1 : 1;
      const payloadJson = canonicalJson(obj.payload);
      upsert.run(
        obj.objectInstanceId,
        obj.objectType,
        canonical.name,
        obj.sourceSystem,
        obj.sourceRecordId,
        obj.region,
        obj.state,
        nextVersion,
        payloadJson,
        timestamp
      );
      after[obj.objectInstanceId] = {
        objectInstanceId: obj.objectInstanceId,
        objectType: obj.objectType,
        objectName: canonical.name,
        sourceSystem: obj.sourceSystem,
        sourceRecordId: obj.sourceRecordId,
        region: obj.region,
        state: obj.state,
        version: nextVersion,
        payload: obj.payload,
        updatedAt: timestamp
      };
    }
    return after;
  }

  processEvent(adapterId, rawEvent) {
    const adapter = this.getAdapter(adapterId);
    const meta = adapter.ADAPTER_META;
    const mapped = adapter.transformWebhook(rawEvent);

    const eventId = String(mapped.eventId || rawEvent?.eventId || '').trim();
    if (!eventId) {
      throw new Error(`Adapter '${adapterId}' returned mapped payload without eventId.`);
    }

    const idempotencyKey = rawEvent?.idempotencyKey
      ? String(rawEvent.idempotencyKey)
      : `${adapterId}:${eventId}`;

    // Idempotent replay protection
    const existingRow = this.db
      .prepare('SELECT * FROM rollback_ledger WHERE idempotency_key = ?')
      .get(idempotencyKey);

    if (existingRow) {
      return {
        idempotentReplay: true,
        adapterId: existingRow.adapter_id,
        sourceSystem: existingRow.source_system,
        mutatesSorSchema: false,
        eventId: existingRow.event_id,
        idempotencyKey: existingRow.idempotency_key,
        ledgerId: existingRow.ledger_id,
        seq: existingRow.seq,
        region: existingRow.region,
        ownerRole: existingRow.owner_role,
        objectIds: JSON.parse(existingRow.object_ids_json),
        decision: existingRow.decision,
        rollbackToken: existingRow.rollback_token,
        entryHash: existingRow.entry_hash,
        prevHash: existingRow.prev_hash,
        beforeSnapshot: JSON.parse(existingRow.before_snapshot_json),
        afterSnapshot: JSON.parse(existingRow.after_snapshot_json),
        outboundAction: JSON.parse(existingRow.action_payload_json),
        createdAt: existingRow.created_at
      };
    }

    const timestamp = this.clock();
    const prevHash = this.#getPrevHash();
    const rbacCheck = verifyRegionRbac(mapped.actor, mapped.region);
    const objectIds = Array.from(new Set(mapped.businessObjects.map((o) => o.objectType))).sort();
    const beforeSnapshot = this.#readBeforeSnapshots(mapped.businessObjects);
    const beforeSnapshotJson = canonicalJson(beforeSnapshot);

    let decision;
    let evaluation;
    let afterSnapshot;
    let outboundAction;

    if (!rbacCheck.allowed) {
      decision = DECISION_TYPES.RBAC_BLOCKED;
      evaluation = {
        decision,
        policyRule: 'RBAC-REGION-ISOLATION-01',
        rationale: rbacCheck.reason,
        escalationTarget: 'Regional Governance Steward (DW-25)',
        humanJudgmentBoundary: 'Cross-region data access requires explicit executive grant.',
        slaMinutes: 0
      };
      // Zero state mutation and zero data disclosure when RBAC blocks cross-region probe
      afterSnapshot = beforeSnapshot;
      outboundAction = {
        vendorSystem: meta.sourceSystem,
        actionType: 'RBAC_DENIED_AUDIT_NOTICE',
        mutatesSorSchema: false,
        region: rbacCheck.targetRegion,
        actorId: rbacCheck.actorId,
        dataLeaked: false,
        redactedFields: mapped.sensitiveFields || ['regionalRevenue', 'storeMetrics', 'customerPii'],
        message: rbacCheck.reason
      };
    } else {
      evaluation = adapter.evaluateHotlPolicy(mapped);
      decision = evaluation.decision;

      const nextState =
        decision === DECISION_TYPES.GREEN_LANE ? 'HOTL_GREEN_LANE_CLEARED' : 'HITL_EXCEPTION_QUEUED';

      const objectsToWrite = mapped.businessObjects.map((obj) => ({
        ...obj,
        sourceSystem: meta.sourceSystem,
        region: mapped.region,
        state: obj.stateOverride || nextState
      }));

      afterSnapshot = this.#upsertObjectSpine(objectsToWrite, timestamp);
      const previewToken = computeRollbackToken(
        idempotencyKey,
        beforeSnapshotJson,
        canonicalJson(afterSnapshot),
        prevHash
      );
      outboundAction = adapter.buildOutboundAction(mapped, evaluation, previewToken);
    }

    const afterSnapshotJson = canonicalJson(afterSnapshot);
    const actionPayloadJson = canonicalJson(outboundAction);
    const rollbackToken = computeRollbackToken(
      idempotencyKey,
      beforeSnapshotJson,
      afterSnapshotJson,
      prevHash
    );
    const ledgerId = `ldg_${sha256Hex(`${idempotencyKey}|${prevHash}|${timestamp}`).slice(0, 16)}`;

    const entryHash = computeEntryHash({
      ledgerId,
      idempotencyKey,
      adapterId,
      sourceSystem: meta.sourceSystem,
      eventId,
      objectIdsJson: canonicalJson(objectIds),
      ownerRole: mapped.ownerRole,
      region: mapped.region,
      decision,
      beforeSnapshotJson,
      afterSnapshotJson,
      actionPayloadJson,
      rollbackToken,
      prevHash,
      createdAt: timestamp
    });

    const insertResult = this.db
      .prepare(`
        INSERT INTO rollback_ledger (
          ledger_id, idempotency_key, adapter_id, source_system, event_id,
          object_ids_json, owner_role, region, decision,
          before_snapshot_json, after_snapshot_json, action_payload_json,
          rollback_token, prev_hash, entry_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        ledgerId,
        idempotencyKey,
        adapterId,
        meta.sourceSystem,
        eventId,
        canonicalJson(objectIds),
        mapped.ownerRole,
        mapped.region,
        decision,
        beforeSnapshotJson,
        afterSnapshotJson,
        actionPayloadJson,
        rollbackToken,
        prevHash,
        entryHash,
        timestamp
      );

    return {
      idempotentReplay: false,
      adapterId,
      sourceSystem: meta.sourceSystem,
      mutatesSorSchema: false,
      eventId,
      idempotencyKey,
      ledgerId,
      seq: Number(insertResult.lastInsertRowid),
      region: mapped.region,
      ownerRole: mapped.ownerRole,
      objectIds,
      decision,
      evaluation,
      rbacCheck,
      rollbackToken,
      entryHash,
      prevHash,
      beforeSnapshot,
      afterSnapshot,
      outboundAction,
      createdAt: timestamp
    };
  }

  rollback(rollbackToken, reason = 'Operator-initiated pre-write snapshot restore') {
    const row = this.db
      .prepare('SELECT * FROM rollback_ledger WHERE rollback_token = ?')
      .get(rollbackToken);

    if (!row) {
      throw new Error(`Rollback token '${rollbackToken}' not found in ledger.`);
    }

    const beforeSnapshot = JSON.parse(row.before_snapshot_json);
    const deleteStmt = this.db.prepare('DELETE FROM object_spine WHERE object_instance_id = ?');
    const restoreStmt = this.db.prepare(`
      INSERT INTO object_spine (
        object_instance_id, object_type, object_name, source_system, source_record_id,
        region, state, version, payload_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(object_instance_id) DO UPDATE SET
        state = excluded.state,
        version = excluded.version,
        payload_json = excluded.payload_json,
        updated_at = excluded.updated_at
    `);

    let restoredCount = 0;
    for (const [instanceId, priorObj] of Object.entries(beforeSnapshot)) {
      if (priorObj === null) {
        deleteStmt.run(instanceId);
      } else {
        restoreStmt.run(
          priorObj.objectInstanceId,
          priorObj.objectType,
          priorObj.objectName,
          priorObj.sourceSystem,
          priorObj.sourceRecordId,
          priorObj.region,
          priorObj.state,
          priorObj.version,
          canonicalJson(priorObj.payload),
          priorObj.updatedAt
        );
      }
      restoredCount += 1;
    }

    const executedAt = this.clock();
    const receiptHash = sha256Hex(`${rollbackToken}|${restoredCount}|${reason}|${executedAt}`);
    this.db
      .prepare(`
        INSERT INTO rollback_executions (
          rollback_token, restored_object_count, reason, executed_at, receipt_hash
        ) VALUES (?, ?, ?, ?, ?)
      `)
      .run(rollbackToken, restoredCount, reason, executedAt, receiptHash);

    return {
      ok: true,
      rollbackToken,
      adapterId: row.adapter_id,
      restoredObjectCount: restoredCount,
      executedAt,
      receiptHash
    };
  }

  getObject(objectInstanceId) {
    const row = this.db
      .prepare('SELECT * FROM object_spine WHERE object_instance_id = ?')
      .get(objectInstanceId);
    if (!row) return null;
    return {
      objectInstanceId: row.object_instance_id,
      objectType: row.object_type,
      objectName: row.object_name,
      sourceSystem: row.source_system,
      sourceRecordId: row.source_record_id,
      region: row.region,
      state: row.state,
      version: row.version,
      payload: JSON.parse(row.payload_json),
      updatedAt: row.updated_at
    };
  }

  listObjects() {
    return this.db
      .prepare('SELECT * FROM object_spine ORDER BY object_instance_id ASC')
      .all()
      .map((row) => ({
        objectInstanceId: row.object_instance_id,
        objectType: row.object_type,
        objectName: row.object_name,
        sourceSystem: row.source_system,
        sourceRecordId: row.source_record_id,
        region: row.region,
        state: row.state,
        version: row.version,
        payload: JSON.parse(row.payload_json),
        updatedAt: row.updated_at
      }));
  }

  verifyLedger() {
    const rows = this.db.prepare('SELECT * FROM rollback_ledger ORDER BY seq ASC').all();
    let expectedPrev = GENESIS_HASH;

    for (const row of rows) {
      if (row.prev_hash !== expectedPrev) {
        return {
          ok: false,
          count: rows.length,
          rootHash: null,
          brokenAt: row.seq,
          reason: `Chain break at seq=${row.seq}: expected prev_hash=${expectedPrev}, found=${row.prev_hash}`
        };
      }
      const recomputed = computeEntryHash({
        ledgerId: row.ledger_id,
        idempotencyKey: row.idempotency_key,
        adapterId: row.adapter_id,
        sourceSystem: row.source_system,
        eventId: row.event_id,
        objectIdsJson: row.object_ids_json,
        ownerRole: row.owner_role,
        region: row.region,
        decision: row.decision,
        beforeSnapshotJson: row.before_snapshot_json,
        afterSnapshotJson: row.after_snapshot_json,
        actionPayloadJson: row.action_payload_json,
        rollbackToken: row.rollback_token,
        prevHash: row.prev_hash,
        createdAt: row.created_at
      });
      if (recomputed !== row.entry_hash) {
        return {
          ok: false,
          count: rows.length,
          rootHash: null,
          brokenAt: row.seq,
          reason: `SHA-256 tamper detected at seq=${row.seq} (ledger_id=${row.ledger_id}): recomputed=${recomputed}, stored=${row.entry_hash}`
        };
      }
      expectedPrev = row.entry_hash;
    }

    return {
      ok: true,
      count: rows.length,
      rootHash: expectedPrev,
      brokenAt: null,
      reason: 'All rollback ledger entries verified cleanly from GENESIS to head.'
    };
  }

  getLedgerSummary() {
    const verification = this.verifyLedger();
    const breakdownRows = this.db
      .prepare('SELECT decision, COUNT(*) AS cnt FROM rollback_ledger GROUP BY decision')
      .all();
    const byDecision = {};
    for (const r of breakdownRows) {
      byDecision[r.decision] = Number(r.cnt);
    }
    const objectCountRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM object_spine').get();
    const rollbackCountRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM rollback_executions').get();
    return {
      ...verification,
      byDecision,
      activeObjectCount: Number(objectCountRow.cnt),
      rollbackExecutions: Number(rollbackCountRow.cnt)
    };
  }

  close() {
    this.db.close();
  }
}
