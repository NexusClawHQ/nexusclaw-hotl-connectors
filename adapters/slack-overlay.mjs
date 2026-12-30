/**
 * Slack Thread & Channel Non-Invasive Overlay Adapter
 *
 * Maps Slack Events API channel/thread messages into NexusClaw Business Objects:
 *   - OBJ-03 (OmnichannelInquiry)
 *   - OBJ-33 (RemoteVideoTriageSession)
 *   - OBJ-62 (RoleHandoverContinuityPack)
 *
 * Prevents chat context evaporation and turnover memory decay by capturing informal
 * Slack commitments and troubleshooting threads into durable objects, posting structured
 * Block Kit green-lane confirmations or VIP HITL exception cards back to the thread.
 */

import { DECISION_TYPES } from '../src/hotl-pipeline.mjs';

export const ADAPTER_META = Object.freeze({
  id: 'slack-overlay',
  name: 'Slack Thread-to-Object Overlay',
  sourceSystem: 'Slack Events API',
  category: 'Global IM & Collaboration',
  mutatesSorSchema: false,
  overlayPattern: 'Thread event ingest -> Durable object capture -> Block Kit card reply',
  mappedObjects: ['OBJ-03', 'OBJ-33', 'OBJ-62'],
  digitalRoles: ['DW-06', 'DW-24'],
  sampleEvents: {
    greenLane: {
      eventId: 'slk_evt_20261230_701',
      eventType: 'message.channels',
      channelId: 'C08AFTERSALES',
      threadTs: '1767054120.000200',
      region: 'APAC-SG',
      actor: { actorId: 'dw-24-memory', role: 'DW-24', allowedRegions: ['APAC-SG', 'GLOBAL'] },
      payload: {
        inquiryId: 'INQ-SG-3021',
        customerTier: 'STANDARD',
        sentiment: 'neutral',
        slaBreachImminent: false,
        handoverFromOwner: 'rep-alice',
        handoverToOwner: 'rep-ben',
        capturedCommitments: [
          'Replacement power harness ships Thursday 10:00 SGT',
          'Remote video calibration scheduled via OBJ-33 link'
        ]
      }
    },
    hitlException: {
      eventId: 'slk_evt_20261230_702',
      eventType: 'app_mention',
      channelId: 'C01VIPESCALATIONS',
      threadTs: '1767055900.000900',
      region: 'APAC-SG',
      actor: { actorId: 'dw-24-memory', role: 'DW-24', allowedRegions: ['APAC-SG'] },
      payload: {
        inquiryId: 'INQ-SG-9991',
        customerTier: 'ENTERPRISE_VIP',
        sentiment: 'critical',
        slaBreachImminent: true,
        handoverFromOwner: 'rep-carol-departing',
        handoverToOwner: 'unassigned',
        capturedCommitments: [
          'Hospital imaging unit offline during peak clinical window; legal penalty clause invoked'
        ]
      }
    }
  }
});

export function transformWebhook(rawEvent) {
  const p = rawEvent.payload || {};
  const inquiryId = String(p.inquiryId || rawEvent.eventId);

  return {
    eventId: rawEvent.eventId,
    region: rawEvent.region || 'APAC-SG',
    actor: rawEvent.actor,
    ownerRole: 'DW-24',
    channelId: String(rawEvent.channelId || 'C_DEFAULT'),
    threadTs: String(rawEvent.threadTs || '0'),
    inquiryId,
    customerTier: String(p.customerTier || 'STANDARD'),
    sentiment: String(p.sentiment || 'neutral'),
    slaBreachImminent: Boolean(p.slaBreachImminent),
    handoverFromOwner: String(p.handoverFromOwner || 'unassigned'),
    handoverToOwner: String(p.handoverToOwner || 'unassigned'),
    capturedCommitments: Array.isArray(p.capturedCommitments) ? p.capturedCommitments : [],
    sensitiveFields: ['customerTier', 'capturedCommitments'],
    businessObjects: [
      {
        objectInstanceId: `slack:OBJ-03:${inquiryId}`,
        objectType: 'OBJ-03',
        sourceRecordId: inquiryId,
        payload: {
          channelId: rawEvent.channelId,
          threadTs: rawEvent.threadTs,
          customerTier: String(p.customerTier || 'STANDARD'),
          sentiment: String(p.sentiment || 'neutral')
        }
      },
      {
        objectInstanceId: `slack:OBJ-33:${inquiryId}`,
        objectType: 'OBJ-33',
        sourceRecordId: inquiryId,
        payload: {
          slaBreachImminent: Boolean(p.slaBreachImminent),
          capturedCommitments: Array.isArray(p.capturedCommitments) ? p.capturedCommitments : []
        }
      },
      {
        objectInstanceId: `slack:OBJ-62:${inquiryId}`,
        objectType: 'OBJ-62',
        sourceRecordId: inquiryId,
        payload: {
          handoverFromOwner: String(p.handoverFromOwner || 'unassigned'),
          handoverToOwner: String(p.handoverToOwner || 'unassigned'),
          contextEvaporationPrevented: true
        }
      }
    ]
  };
}

export function evaluateHotlPolicy(mapped) {
  const calmSentiment = mapped.sentiment !== 'critical';
  const noSlaBreach = !mapped.slaBreachImminent;
  const assignedHandover = mapped.handoverToOwner !== 'unassigned';

  if (calmSentiment && noSlaBreach && assignedHandover) {
    return {
      decision: DECISION_TYPES.GREEN_LANE,
      policyRule: 'HOTL-SLACK-MEMORY-CAPTURE-V1',
      rationale: `Captured ${mapped.capturedCommitments.length} thread commitments into OBJ-03/33/62 with verified owner handover (${mapped.handoverFromOwner} -> ${mapped.handoverToOwner}) and zero SLA risk.`,
      escalationTarget: null,
      humanJudgmentBoundary: null,
      slaMinutes: 1
    };
  }

  return {
    decision: DECISION_TYPES.HITL_EXCEPTION,
    policyRule: 'HOTL-SLACK-MEMORY-CAPTURE-V1',
    rationale: `High-emotion VIP or SLA escalation detected: tier=${mapped.customerTier}, sentiment=${mapped.sentiment}, slaBreachImminent=${mapped.slaBreachImminent}, handoverTo=${mapped.handoverToOwner}.`,
    escalationTarget: 'Account Executive & Customer Success Director',
    humanJudgmentBoundary: 'High-emotion VIP escalations, clinical downtime crises, and tacit relationship repair require immediate human leadership.',
    slaMinutes: 15
  };
}

export function buildOutboundAction(mapped, evaluation, rollbackToken) {
  const isGreen = evaluation.decision === DECISION_TYPES.GREEN_LANE;
  return {
    vendorSystem: ADAPTER_META.sourceSystem,
    endpoint: 'POST https://slack.com/api/chat.postMessage (mock)',
    mutatesSorSchema: false,
    channel: mapped.channelId,
    thread_ts: mapped.threadTs,
    blocks: [
      {
        type: 'header',
        text: isGreen
          ? 'NexusClaw HOTL Capture Complete (Context Preserved)'
          : 'NexusClaw HITL VIP Escalation Dossier'
      },
      {
        type: 'context',
        objects: mapped.businessObjects.map((o) => o.objectInstanceId),
        rollbackToken
      },
      {
        type: 'section',
        text: evaluation.rationale,
        escalationTarget: evaluation.escalationTarget
      }
    ]
  };
}
