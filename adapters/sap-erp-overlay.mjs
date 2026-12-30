/**
 * SAP S/4HANA ECN & Procurement Overlay Adapter
 *
 * Maps SAP S/4HANA IDoc/JSON mock events (ECNMAT01 / ORDERS05) into NexusClaw Business Objects:
 *   - OBJ-15 (EngineeringChangeNotice)
 *   - OBJ-27 (UrgentPurchaseRequisition)
 *   - OBJ-28 (SupplierDeliveryMilestone)
 *
 * Propagates approved engineering changes across supplier delivery milestones and clears
 * within-band urgent requisitions via non-invasive OData/IDoc responses without customizing SAP ABAP schemas.
 */

import { DECISION_TYPES } from '../src/hotl-pipeline.mjs';

export const ADAPTER_META = Object.freeze({
  id: 'sap-erp-overlay',
  name: 'SAP S/4HANA ECN & Procurement Overlay',
  sourceSystem: 'SAP S/4HANA',
  category: 'Global Enterprise ERP',
  mutatesSorSchema: false,
  overlayPattern: 'IDoc/JSON ingest -> Cross-plant ECN propagation -> OData confirmation callback',
  mappedObjects: ['OBJ-15', 'OBJ-27', 'OBJ-28'],
  digitalRoles: ['DW-08', 'DW-10'],
  sampleEvents: {
    greenLane: {
      eventId: 'sap_idoc_20261230_501',
      idocType: 'ECNMAT01',
      region: 'EU-DE',
      actor: { actorId: 'dw-08-ecn', role: 'DW-08', allowedRegions: ['EU-DE', 'EU-FR'] },
      payload: {
        changeNumber: 'SAP-ECN-90041',
        purchaseReqId: 'PR-450019201',
        supplierId: 'SUP-DE-8812',
        supplierPreQualified: true,
        certificateValid: true,
        requisitionAmountUsd: 16200,
        milestoneDelayHours: 18
      }
    },
    hitlException: {
      eventId: 'sap_idoc_20261230_502',
      idocType: 'ORDERS05',
      region: 'EU-DE',
      actor: { actorId: 'dw-08-ecn', role: 'DW-08', allowedRegions: ['EU-DE'] },
      payload: {
        changeNumber: 'SAP-ECN-90099',
        purchaseReqId: 'PR-450019999',
        supplierId: 'SUP-NEW-0041',
        supplierPreQualified: false,
        certificateValid: false,
        requisitionAmountUsd: 78500,
        milestoneDelayHours: 120
      }
    }
  }
});

export function transformWebhook(rawEvent) {
  const p = rawEvent.payload || {};
  const changeNumber = String(p.changeNumber || rawEvent.eventId);
  const purchaseReqId = String(p.purchaseReqId || `PR-${rawEvent.eventId}`);
  const supplierId = String(p.supplierId || 'SUP-UNKNOWN');

  return {
    eventId: rawEvent.eventId,
    region: rawEvent.region || 'EU-DE',
    actor: rawEvent.actor,
    ownerRole: 'DW-08',
    idocType: String(rawEvent.idocType || 'ECNMAT01'),
    changeNumber,
    purchaseReqId,
    supplierId,
    supplierPreQualified: Boolean(p.supplierPreQualified),
    certificateValid: Boolean(p.certificateValid),
    requisitionAmountUsd: Number(p.requisitionAmountUsd ?? 0),
    milestoneDelayHours: Number(p.milestoneDelayHours ?? 0),
    sensitiveFields: ['requisitionAmountUsd', 'supplierId'],
    businessObjects: [
      {
        objectInstanceId: `sap:OBJ-15:${changeNumber}`,
        objectType: 'OBJ-15',
        sourceRecordId: changeNumber,
        payload: {
          idocType: String(rawEvent.idocType || 'ECNMAT01'),
          certificateValid: Boolean(p.certificateValid)
        }
      },
      {
        objectInstanceId: `sap:OBJ-27:${purchaseReqId}`,
        objectType: 'OBJ-27',
        sourceRecordId: purchaseReqId,
        payload: {
          supplierId,
          requisitionAmountUsd: Number(p.requisitionAmountUsd ?? 0),
          supplierPreQualified: Boolean(p.supplierPreQualified)
        }
      },
      {
        objectInstanceId: `sap:OBJ-28:${purchaseReqId}:${supplierId}`,
        objectType: 'OBJ-28',
        sourceRecordId: `${purchaseReqId}:${supplierId}`,
        payload: {
          supplierId,
          milestoneDelayHours: Number(p.milestoneDelayHours ?? 0)
        }
      }
    ]
  };
}

export function evaluateHotlPolicy(mapped) {
  const qualified = mapped.supplierPreQualified && mapped.certificateValid;
  const amountOk = mapped.requisitionAmountUsd <= 25000;
  const delayOk = mapped.milestoneDelayHours <= 48;

  if (qualified && amountOk && delayOk) {
    return {
      decision: DECISION_TYPES.GREEN_LANE,
      policyRule: 'HOTL-SAP-ECN-PROCURE-V1',
      rationale: `Pre-qualified supplier ${mapped.supplierId} with valid certificate cleared for ECN ${mapped.changeNumber}: PR $${mapped.requisitionAmountUsd} <= $25,000 and milestone delta ${mapped.milestoneDelayHours}h <= 48h.`,
      escalationTarget: null,
      humanJudgmentBoundary: null,
      slaMinutes: 4
    };
  }

  return {
    decision: DECISION_TYPES.HITL_EXCEPTION,
    policyRule: 'HOTL-SAP-ECN-PROCURE-V1',
    rationale: `Procurement & quality exception: preQualified=${mapped.supplierPreQualified}, certificateValid=${mapped.certificateValid}, PR=$${mapped.requisitionAmountUsd}, delay=${mapped.milestoneDelayHours}h.`,
    escalationTarget: 'Global Procurement Lead & Supplier Quality Manager',
    humanJudgmentBoundary: 'Unqualified vendor onboarding, expired quality certificates, or >$25,000 urgent spend requires human sign-off.',
    slaMinutes: 50
  };
}

export function buildOutboundAction(mapped, evaluation, rollbackToken) {
  const isGreen = evaluation.decision === DECISION_TYPES.GREEN_LANE;
  return {
    vendorSystem: ADAPTER_META.sourceSystem,
    endpoint: 'POST /sap/opu/odata/sap/API_PURCHASEREQ_PROCESS_SRV/A_PurchaseRequisitionHeader (mock)',
    mutatesSorSchema: false,
    idocType: mapped.idocType,
    changeNumber: mapped.changeNumber,
    purchaseReqId: mapped.purchaseReqId,
    odataDisposition: isGreen ? 'RELEASE_PR_AND_SYNC_MILESTONE' : 'HOLD_FOR_PROCUREMENT_BOARD',
    rollbackToken,
    rationale: evaluation.rationale,
    escalationTarget: evaluation.escalationTarget
  };
}
