/**
 * DingTalk Multi-Tier Approval Queue Overlay Adapter
 *
 * Maps DingTalk BPMS approval queue webhooks into NexusClaw Business Objects:
 *   - OBJ-20 (DealDeskApprovalTicket)
 *   - OBJ-57 (HotlGreenLanePolicy)
 *
 * Collapses multi-tier serial approval queues for routine within-policy tickets while
 * routing margin/clause breaches directly to the accountable executive approver.
 */

import { DECISION_TYPES } from '../src/hotl-pipeline.mjs';

export const ADAPTER_META = Object.freeze({
  id: 'dingtalk-overlay',
  name: 'DingTalk Approval Queue Overlay',
  sourceSystem: 'DingTalk BPMS',
  category: 'Domestic IM & Approval Queue',
  mutatesSorSchema: false,
  overlayPattern: 'BPMS webhook -> Multi-tier collapse -> Approval writeback API',
  mappedObjects: ['OBJ-20', 'OBJ-57'],
  digitalRoles: ['DW-09', 'DW-25'],
  sampleEvents: {
    greenLane: {
      eventId: 'dt_bpms_20261230_101',
      eventType: 'bpms_instance_change',
      processInstanceId: 'PROC-DT-88210',
      region: 'SOUTH-CN',
      actor: { actorId: 'dw-09-dealdesk', role: 'DW-09', allowedRegions: ['SOUTH-CN', 'EAST-CN'] },
      payload: {
        ticketId: 'DD-44102',
        serialTiersOriginallyRequired: 4,
        grossMarginPct: 33.4,
        budgetVariancePct: 2.1,
        standardClausesOnly: true,
        amountUsd: 18400
      }
    },
    hitlException: {
      eventId: 'dt_bpms_20261230_102',
      eventType: 'bpms_instance_change',
      processInstanceId: 'PROC-DT-88299',
      region: 'SOUTH-CN',
      actor: { actorId: 'dw-09-dealdesk', role: 'DW-09', allowedRegions: ['SOUTH-CN'] },
      payload: {
        ticketId: 'DD-44199',
        serialTiersOriginallyRequired: 5,
        grossMarginPct: 21.5,
        budgetVariancePct: 9.4,
        standardClausesOnly: false,
        amountUsd: 92000
      }
    }
  }
});

export function transformWebhook(rawEvent) {
  const p = rawEvent.payload || {};
  const ticketId = String(p.ticketId || rawEvent.processInstanceId || rawEvent.eventId);

  return {
    eventId: rawEvent.eventId,
    region: rawEvent.region || 'SOUTH-CN',
    actor: rawEvent.actor,
    ownerRole: 'DW-09',
    processInstanceId: rawEvent.processInstanceId || ticketId,
    ticketId,
    serialTiersOriginallyRequired: Number(p.serialTiersOriginallyRequired ?? 4),
    grossMarginPct: Number(p.grossMarginPct ?? 0),
    budgetVariancePct: Number(p.budgetVariancePct ?? 0),
    standardClausesOnly: Boolean(p.standardClausesOnly),
    amountUsd: Number(p.amountUsd ?? 0),
    sensitiveFields: ['grossMarginPct', 'amountUsd'],
    businessObjects: [
      {
        objectInstanceId: `dingtalk:OBJ-20:${ticketId}`,
        objectType: 'OBJ-20',
        sourceRecordId: ticketId,
        payload: {
          processInstanceId: rawEvent.processInstanceId,
          grossMarginPct: Number(p.grossMarginPct ?? 0),
          budgetVariancePct: Number(p.budgetVariancePct ?? 0),
          standardClausesOnly: Boolean(p.standardClausesOnly),
          amountUsd: Number(p.amountUsd ?? 0)
        }
      },
      {
        objectInstanceId: `dingtalk:OBJ-57:POLICY-DT-APPROVAL`,
        objectType: 'OBJ-57',
        sourceRecordId: 'POLICY-DT-APPROVAL',
        payload: {
          minGrossMarginPct: 28.0,
          maxBudgetVariancePct: 5.0,
          requireStandardClauses: true,
          collapsedSerialTiers: Number(p.serialTiersOriginallyRequired ?? 4)
        }
      }
    ]
  };
}

export function evaluateHotlPolicy(mapped) {
  const marginOk = mapped.grossMarginPct >= 28.0;
  const varianceOk = mapped.budgetVariancePct <= 5.0;
  const clausesOk = mapped.standardClausesOnly === true;

  if (marginOk && varianceOk && clausesOk) {
    return {
      decision: DECISION_TYPES.GREEN_LANE,
      policyRule: 'HOTL-DINGTALK-COLLAPSE-V1',
      rationale: `Collapsed ${mapped.serialTiersOriginallyRequired}-tier serial queue: margin ${mapped.grossMarginPct}% >= 28%, budget variance ${mapped.budgetVariancePct}% <= 5%, standard legal clauses verified.`,
      escalationTarget: null,
      humanJudgmentBoundary: null,
      slaMinutes: 1
    };
  }

  return {
    decision: DECISION_TYPES.HITL_EXCEPTION,
    policyRule: 'HOTL-DINGTALK-COLLAPSE-V1',
    rationale: `Direct exception escalation bypassing intermediate rubber-stamp tiers: margin=${mapped.grossMarginPct}%, variance=${mapped.budgetVariancePct}%, standardClauses=${mapped.standardClausesOnly}.`,
    escalationTarget: 'VP Finance & Commercial Legal Counsel',
    humanJudgmentBoundary: 'Below-floor gross margin or bespoke legal indemnity clause requires accountable human sign-off.',
    slaMinutes: 45
  };
}

export function buildOutboundAction(mapped, evaluation, rollbackToken) {
  const isGreen = evaluation.decision === DECISION_TYPES.GREEN_LANE;
  return {
    vendorSystem: ADAPTER_META.sourceSystem,
    endpoint: 'POST /v1.0/workflow/processInstances/execute (mock)',
    mutatesSorSchema: false,
    processInstanceId: mapped.processInstanceId,
    action: isGreen ? 'AGREE_GREEN_LANE_BYPASS' : 'ROUTE_DIRECT_EXCEPTION_DOSSIER',
    collapsedTiersSaved: isGreen ? Math.max(0, mapped.serialTiersOriginallyRequired - 1) : Math.max(0, mapped.serialTiersOriginallyRequired - 2),
    comment: evaluation.rationale,
    escalationTarget: evaluation.escalationTarget,
    rollbackToken
  };
}
