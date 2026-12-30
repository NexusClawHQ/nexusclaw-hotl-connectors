/**
 * Salesforce CRM Opportunity & Deal Desk Overlay Adapter
 *
 * Maps Salesforce Platform Events (Opportunity/Quote) into NexusClaw Business Objects:
 *   - OBJ-17 (StandardSalesOrder)
 *   - OBJ-18 (NonStandardDiscountRequest)
 *   - OBJ-22 (SubscriptionRenewalOrder)
 *
 * Eliminates manual CRM form-logging overhead through zero-manual-logging object sync
 * and autonomous green-lane quote clearance, escalating bespoke legal/pricing exceptions.
 */

import { DECISION_TYPES } from '../src/hotl-pipeline.mjs';

export const ADAPTER_META = Object.freeze({
  id: 'salesforce-crm-overlay',
  name: 'Salesforce CRM Opportunity & Deal Desk Overlay',
  sourceSystem: 'Salesforce CRM',
  category: 'Global Enterprise CRM',
  mutatesSorSchema: false,
  overlayPattern: 'Platform Event ingest -> Zero-manual-logging sync -> REST Quote callback',
  mappedObjects: ['OBJ-17', 'OBJ-18', 'OBJ-22'],
  digitalRoles: ['DW-09', 'DW-19'],
  sampleEvents: {
    greenLane: {
      eventId: 'sf_evt_20261230_401',
      eventType: 'SBQQ__Quote__e',
      region: 'NA-WEST',
      actor: { actorId: 'dw-09-dealdesk', role: 'DW-09', allowedRegions: ['NA-WEST', 'NA-EAST'] },
      payload: {
        opportunityId: '006Nx000004A1B2',
        quoteNumber: 'Q-2026-4410',
        dealType: 'RENEWAL_EXPANSION',
        arrUsd: 64000,
        discountPct: 7.5,
        customLiabilityCap: false,
        autoCapturedTouchpoints: 14
      }
    },
    hitlException: {
      eventId: 'sf_evt_20261230_402',
      eventType: 'SBQQ__Quote__e',
      region: 'NA-WEST',
      actor: { actorId: 'dw-09-dealdesk', role: 'DW-09', allowedRegions: ['NA-WEST'] },
      payload: {
        opportunityId: '006Nx000009Z9Y8',
        quoteNumber: 'Q-2026-4499',
        dealType: 'ENTERPRISE_MULTIYEAR',
        arrUsd: 245000,
        discountPct: 22.0,
        customLiabilityCap: true,
        autoCapturedTouchpoints: 29
      }
    }
  }
});

export function transformWebhook(rawEvent) {
  const p = rawEvent.payload || {};
  const oppId = String(p.opportunityId || rawEvent.eventId);
  const quoteNumber = String(p.quoteNumber || oppId);

  return {
    eventId: rawEvent.eventId,
    region: rawEvent.region || 'NA-WEST',
    actor: rawEvent.actor,
    ownerRole: 'DW-09',
    opportunityId: oppId,
    quoteNumber,
    dealType: String(p.dealType || 'STANDARD'),
    arrUsd: Number(p.arrUsd ?? 0),
    discountPct: Number(p.discountPct ?? 0),
    customLiabilityCap: Boolean(p.customLiabilityCap),
    autoCapturedTouchpoints: Number(p.autoCapturedTouchpoints ?? 0),
    sensitiveFields: ['arrUsd', 'discountPct'],
    businessObjects: [
      {
        objectInstanceId: `salesforce:OBJ-17:${oppId}`,
        objectType: 'OBJ-17',
        sourceRecordId: oppId,
        payload: {
          quoteNumber,
          arrUsd: Number(p.arrUsd ?? 0),
          zeroManualLoggingTouchpoints: Number(p.autoCapturedTouchpoints ?? 0)
        }
      },
      {
        objectInstanceId: `salesforce:OBJ-18:${quoteNumber}`,
        objectType: 'OBJ-18',
        sourceRecordId: quoteNumber,
        payload: {
          discountPct: Number(p.discountPct ?? 0),
          customLiabilityCap: Boolean(p.customLiabilityCap)
        }
      },
      {
        objectInstanceId: `salesforce:OBJ-22:${oppId}`,
        objectType: 'OBJ-22',
        sourceRecordId: oppId,
        payload: {
          dealType: String(p.dealType || 'STANDARD'),
          arrUsd: Number(p.arrUsd ?? 0)
        }
      }
    ]
  };
}

export function evaluateHotlPolicy(mapped) {
  const discountOk = mapped.discountPct <= 10.0;
  const arrOk = mapped.arrUsd <= 100000;
  const standardLegal = !mapped.customLiabilityCap;

  if (discountOk && arrOk && standardLegal) {
    return {
      decision: DECISION_TYPES.GREEN_LANE,
      policyRule: 'HOTL-SFDC-DEALDESK-V1',
      rationale: `Auto-synced ${mapped.autoCapturedTouchpoints} customer touchpoints and cleared quote ${mapped.quoteNumber}: ARR $${mapped.arrUsd} <= $100,000, discount ${mapped.discountPct}% <= 10%, standard MSA terms.`,
      escalationTarget: null,
      humanJudgmentBoundary: null,
      slaMinutes: 2
    };
  }

  return {
    decision: DECISION_TYPES.HITL_EXCEPTION,
    policyRule: 'HOTL-SFDC-DEALDESK-V1',
    rationale: `Enterprise Deal Desk review triggered: ARR=$${mapped.arrUsd}, discount=${mapped.discountPct}%, customLiabilityCap=${mapped.customLiabilityCap}.`,
    escalationTarget: 'VP Sales Operations & Commercial Legal',
    humanJudgmentBoundary: 'High-value multi-year pricing concessions and custom liability clauses require executive sign-off.',
    slaMinutes: 35
  };
}

export function buildOutboundAction(mapped, evaluation, rollbackToken) {
  const isGreen = evaluation.decision === DECISION_TYPES.GREEN_LANE;
  return {
    vendorSystem: ADAPTER_META.sourceSystem,
    endpoint: `PATCH /services/data/v61.0/sobjects/SBQQ__Quote__c/${mapped.quoteNumber} (mock)`,
    mutatesSorSchema: false,
    opportunityId: mapped.opportunityId,
    quoteNumber: mapped.quoteNumber,
    patchBody: {
      SBQQ__Status__c: isGreen ? 'Approved' : 'In Review - Deal Desk Dossier',
      NexusClaw_Audit_Summary__c: evaluation.rationale,
      NexusClaw_Rollback_Ref__c: rollbackToken
    },
    zeroManualLoggingSync: {
      capturedTouchpoints: mapped.autoCapturedTouchpoints,
      manualFormsEliminated: true
    }
  };
}
