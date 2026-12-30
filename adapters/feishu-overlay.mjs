/**
 * Feishu IM & Approval Non-Invasive Overlay Adapter
 *
 * Maps Feishu IM chat messages and approval card webhooks into NexusClaw Business Objects:
 *   - OBJ-01 (StoreLead)
 *   - OBJ-18 (NonStandardDiscountRequest)
 *   - OBJ-33 (RemoteVideoTriageSession)
 *
 * Captures ephemeral store/after-sales group threads into durable objects and emits
 * interactive Feishu green-lane reply cards or pre-assembled HITL exception dossiers
 * without altering Feishu approval schemas.
 */

import { DECISION_TYPES } from '../src/hotl-pipeline.mjs';

export const ADAPTER_META = Object.freeze({
  id: 'feishu-overlay',
  name: 'Feishu IM & Approval Overlay',
  sourceSystem: 'Feishu IM/Approval',
  category: 'Domestic IM & Collaboration',
  mutatesSorSchema: false,
  overlayPattern: 'Webhook ingest -> Object archival -> Interactive Card callback',
  mappedObjects: ['OBJ-01', 'OBJ-18', 'OBJ-33'],
  digitalRoles: ['DW-01', 'DW-06', 'DW-09'],
  sampleEvents: {
    greenLane: {
      eventId: 'fs_evt_20261230_001',
      eventType: 'im.message.receive_v1',
      chatId: 'oc_store_east_hangzhou_09',
      region: 'EAST-CN',
      actor: { actorId: 'dw-09-dealdesk', role: 'DW-09', allowedRegions: ['EAST-CN', 'SOUTH-CN'] },
      payload: {
        storeCode: 'ST-HZ-09',
        leadId: 'LD-99412',
        orderId: 'ORD-77810',
        requestKind: 'non_standard_custom_order_and_video_triage',
        requestedDiscountPct: 6.5,
        orderValueUsd: 11800,
        videoTriageConfidencePct: 94,
        warrantyCovered: true,
        summary: 'Custom wardrobe sliding door track alignment + 6.5% repeat-store loyalty concession'
      }
    },
    hitlException: {
      eventId: 'fs_evt_20261230_002',
      eventType: 'approval_instance',
      chatId: 'oc_vip_key_accounts_east',
      region: 'EAST-CN',
      actor: { actorId: 'dw-09-dealdesk', role: 'DW-09', allowedRegions: ['EAST-CN'] },
      payload: {
        storeCode: 'ST-SH-01',
        leadId: 'LD-99488',
        orderId: 'ORD-77895',
        requestKind: 'vip_strategic_discount_and_escalation',
        requestedDiscountPct: 16.5,
        orderValueUsd: 48500,
        videoTriageConfidencePct: 72,
        warrantyCovered: false,
        summary: 'Flagship showroom custom order requesting 16.5% strategic concession and out-of-warranty replacement'
      }
    }
  }
});

export function transformWebhook(rawEvent) {
  const p = rawEvent.payload || {};
  const region = rawEvent.region || 'EAST-CN';
  const orderId = p.orderId || rawEvent.eventId;

  return {
    eventId: rawEvent.eventId,
    region,
    actor: rawEvent.actor,
    ownerRole: 'DW-09',
    chatId: rawEvent.chatId || 'oc_default_channel',
    requestedDiscountPct: Number(p.requestedDiscountPct ?? 0),
    orderValueUsd: Number(p.orderValueUsd ?? 0),
    videoTriageConfidencePct: Number(p.videoTriageConfidencePct ?? 100),
    warrantyCovered: Boolean(p.warrantyCovered),
    summary: String(p.summary || 'Feishu custom order and after-sales request'),
    sensitiveFields: ['storeCode', 'leadId', 'orderValueUsd'],
    businessObjects: [
      {
        objectInstanceId: `feishu:OBJ-01:${p.leadId || orderId}`,
        objectType: 'OBJ-01',
        sourceRecordId: String(p.leadId || orderId),
        payload: {
          storeCode: p.storeCode || 'ST-UNKNOWN',
          chatId: rawEvent.chatId,
          archivedFromIm: true
        }
      },
      {
        objectInstanceId: `feishu:OBJ-18:${orderId}`,
        objectType: 'OBJ-18',
        sourceRecordId: String(orderId),
        payload: {
          requestedDiscountPct: Number(p.requestedDiscountPct ?? 0),
          orderValueUsd: Number(p.orderValueUsd ?? 0),
          requestKind: p.requestKind || 'custom_discount'
        }
      },
      {
        objectInstanceId: `feishu:OBJ-33:${orderId}`,
        objectType: 'OBJ-33',
        sourceRecordId: String(orderId),
        payload: {
          videoTriageConfidencePct: Number(p.videoTriageConfidencePct ?? 100),
          warrantyCovered: Boolean(p.warrantyCovered),
          summary: String(p.summary || '')
        }
      }
    ]
  };
}

export function evaluateHotlPolicy(mapped) {
  const withinDiscountBand = mapped.requestedDiscountPct <= 8.0;
  const withinValueCap = mapped.orderValueUsd <= 15000;
  const confidentTriage = mapped.videoTriageConfidencePct >= 85 && mapped.warrantyCovered;

  if (withinDiscountBand && withinValueCap && confidentTriage) {
    return {
      decision: DECISION_TYPES.GREEN_LANE,
      policyRule: 'HOTL-FEISHU-ORDER-TRIAGE-V1',
      rationale: `Discount (${mapped.requestedDiscountPct}% <= 8%), order value ($${mapped.orderValueUsd} <= $15,000), and warranty video triage (${mapped.videoTriageConfidencePct}% >= 85%) satisfy autonomous green-lane criteria.`,
      escalationTarget: null,
      humanJudgmentBoundary: null,
      slaMinutes: 2
    };
  }

  return {
    decision: DECISION_TYPES.HITL_EXCEPTION,
    policyRule: 'HOTL-FEISHU-ORDER-TRIAGE-V1',
    rationale: `Policy threshold exceeded: discount=${mapped.requestedDiscountPct}%, value=$${mapped.orderValueUsd}, triageConfidence=${mapped.videoTriageConfidencePct}%, warrantyCovered=${mapped.warrantyCovered}.`,
    escalationTarget: 'Regional Commercial Director & After-Sales Lead',
    humanJudgmentBoundary: 'Strategic pricing exception or out-of-warranty VIP concession requires human judgment.',
    slaMinutes: 30
  };
}

export function buildOutboundAction(mapped, evaluation, rollbackToken) {
  const isGreen = evaluation.decision === DECISION_TYPES.GREEN_LANE;
  return {
    vendorSystem: ADAPTER_META.sourceSystem,
    endpoint: 'POST /open-apis/im/v1/messages (mock)',
    mutatesSorSchema: false,
    receiveId: mapped.chatId,
    msgType: 'interactive',
    card: {
      header: {
        template: isGreen ? 'green' : 'orange',
        title: isGreen
          ? '[HOTL Green-Lane Cleared] Order & Video Triage Archived'
          : '[HITL Exception Dossier] Escalated for Director Decision'
      },
      elements: [
        { tag: 'summary', text: mapped.summary },
        { tag: 'objects', ids: mapped.businessObjects.map((o) => o.objectInstanceId) },
        { tag: 'policy', rule: evaluation.policyRule, rationale: evaluation.rationale },
        { tag: 'rollback', rollbackToken, reversible: true },
        ...(isGreen ? [] : [{ tag: 'escalation', target: evaluation.escalationTarget, boundary: evaluation.humanJudgmentBoundary }])
      ]
    }
  };
}
