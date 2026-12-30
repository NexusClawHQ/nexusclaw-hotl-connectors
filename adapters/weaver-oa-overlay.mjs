/**
 * Weaver E10 Serial BPM Non-Invasive Overlay Adapter
 *
 * Maps Weaver E10 OA serial BPM workflow webhooks into NexusClaw Business Objects:
 *   - OBJ-15 (EngineeringChangeNotice)
 *   - OBJ-20 (DealDeskApprovalTicket)
 *
 * Executes HOTL green-lane bypass for minor Class-C ECNs and within-band commercial
 * discounts while syncing signed audit evidence back into Weaver E10 without modifying
 * OA database tables.
 */

import { DECISION_TYPES } from '../src/hotl-pipeline.mjs';

export const ADAPTER_META = Object.freeze({
  id: 'weaver-oa-overlay',
  name: 'Weaver E10 Serial BPM Overlay',
  sourceSystem: 'Weaver E10 OA',
  category: 'Domestic Enterprise OA / BPM',
  mutatesSorSchema: false,
  overlayPattern: 'BPM node webhook -> HOTL bypass evaluation -> Audit sync-back callback',
  mappedObjects: ['OBJ-15', 'OBJ-20'],
  digitalRoles: ['DW-08', 'DW-09'],
  sampleEvents: {
    greenLane: {
      eventId: 'wv_e10_20261230_201',
      eventType: 'weaver.bpm.node.arrival',
      workflowRequestId: 'E10-REQ-55120',
      region: 'EAST-CN',
      actor: { actorId: 'dw-08-ecn', role: 'DW-08', allowedRegions: ['EAST-CN'] },
      payload: {
        ecnCode: 'ECN-2026-C088',
        ecnClass: 'CLASS_C_MINOR',
        bomCostDeltaUsd: 1850,
        regulatoryImpact: false,
        associatedDiscountPct: 4.5,
        affectedDepartments: ['R&D', 'Production', 'Procurement']
      }
    },
    hitlException: {
      eventId: 'wv_e10_20261230_202',
      eventType: 'weaver.bpm.node.arrival',
      workflowRequestId: 'E10-REQ-55198',
      region: 'EAST-CN',
      actor: { actorId: 'dw-08-ecn', role: 'DW-08', allowedRegions: ['EAST-CN'] },
      payload: {
        ecnCode: 'ECN-2026-A014',
        ecnClass: 'CLASS_A_STRUCTURAL',
        bomCostDeltaUsd: 29400,
        regulatoryImpact: true,
        associatedDiscountPct: 12.0,
        affectedDepartments: ['R&D', 'Quality-Regulatory', 'Production', 'Procurement', 'Finance']
      }
    }
  }
});

export function transformWebhook(rawEvent) {
  const p = rawEvent.payload || {};
  const ecnCode = String(p.ecnCode || rawEvent.workflowRequestId || rawEvent.eventId);

  return {
    eventId: rawEvent.eventId,
    region: rawEvent.region || 'EAST-CN',
    actor: rawEvent.actor,
    ownerRole: 'DW-08',
    workflowRequestId: rawEvent.workflowRequestId || ecnCode,
    ecnCode,
    ecnClass: String(p.ecnClass || 'CLASS_C_MINOR'),
    bomCostDeltaUsd: Number(p.bomCostDeltaUsd ?? 0),
    regulatoryImpact: Boolean(p.regulatoryImpact),
    associatedDiscountPct: Number(p.associatedDiscountPct ?? 0),
    affectedDepartments: Array.isArray(p.affectedDepartments) ? p.affectedDepartments : [],
    sensitiveFields: ['bomCostDeltaUsd', 'associatedDiscountPct'],
    businessObjects: [
      {
        objectInstanceId: `weaver:OBJ-15:${ecnCode}`,
        objectType: 'OBJ-15',
        sourceRecordId: ecnCode,
        payload: {
          workflowRequestId: rawEvent.workflowRequestId,
          ecnClass: String(p.ecnClass || 'CLASS_C_MINOR'),
          bomCostDeltaUsd: Number(p.bomCostDeltaUsd ?? 0),
          regulatoryImpact: Boolean(p.regulatoryImpact),
          affectedDepartments: Array.isArray(p.affectedDepartments) ? p.affectedDepartments : []
        }
      },
      {
        objectInstanceId: `weaver:OBJ-20:${rawEvent.workflowRequestId || ecnCode}`,
        objectType: 'OBJ-20',
        sourceRecordId: String(rawEvent.workflowRequestId || ecnCode),
        payload: {
          associatedDiscountPct: Number(p.associatedDiscountPct ?? 0),
          sourceBpm: 'Weaver E10'
        }
      }
    ]
  };
}

export function evaluateHotlPolicy(mapped) {
  const minorClass = mapped.ecnClass === 'CLASS_C_MINOR';
  const lowBomDelta = mapped.bomCostDeltaUsd <= 5000;
  const noRegulatoryChange = !mapped.regulatoryImpact;
  const discountOk = mapped.associatedDiscountPct <= 8.0;

  if (minorClass && lowBomDelta && noRegulatoryChange && discountOk) {
    return {
      decision: DECISION_TYPES.GREEN_LANE,
      policyRule: 'HOTL-WEAVER-ECN-BYPASS-V1',
      rationale: `Class-C ECN (${mapped.ecnCode}) with BOM delta $${mapped.bomCostDeltaUsd} <= $5,000, zero regulatory impact, and discount ${mapped.associatedDiscountPct}% <= 8% cleared in parallel across ${mapped.affectedDepartments.length} departments.`,
      escalationTarget: null,
      humanJudgmentBoundary: null,
      slaMinutes: 3
    };
  }

  return {
    decision: DECISION_TYPES.HITL_EXCEPTION,
    policyRule: 'HOTL-WEAVER-ECN-BYPASS-V1',
    rationale: `Structural or regulatory ECN escalation: class=${mapped.ecnClass}, bomDelta=$${mapped.bomCostDeltaUsd}, regulatoryImpact=${mapped.regulatoryImpact}, discount=${mapped.associatedDiscountPct}%.`,
    escalationTarget: 'Chief Engineer & Quality Regulatory Lead',
    humanJudgmentBoundary: 'Safety, structural compliance, or novel regulatory certification changes cannot be auto-bypassed.',
    slaMinutes: 60
  };
}

export function buildOutboundAction(mapped, evaluation, rollbackToken) {
  const isGreen = evaluation.decision === DECISION_TYPES.GREEN_LANE;
  return {
    vendorSystem: ADAPTER_META.sourceSystem,
    endpoint: 'POST /api/workflow/paService/submitRequest (mock)',
    mutatesSorSchema: false,
    workflowRequestId: mapped.workflowRequestId,
    bpmDisposition: isGreen ? 'HOTL_AUTO_ADVANCE_WITH_AUDIT_SYNC' : 'ESCALATE_TO_CHIEF_ENGINEER',
    parallelPropagationTargets: mapped.affectedDepartments,
    auditSyncEnvelope: {
      policyRule: evaluation.policyRule,
      rationale: evaluation.rationale,
      rollbackToken
    }
  };
}
