/**
 * Kingdee Cloud ERP Inventory & Order Overlay Adapter
 *
 * Maps Kingdee K/3 Cloud inventory and work-order feeds into NexusClaw Business Objects:
 *   - OBJ-25 (FactoryWorkOrder)
 *   - OBJ-26 (MaterialShortageAlert)
 *   - OBJ-44 (MarginVarianceAlert)
 *
 * Automates alternate-supplier shortage resolution within strict cost/schedule tolerances
 * backed by pre-write rollback tokens, escalating margin erosion or critical-path slips.
 */

import { DECISION_TYPES } from '../src/hotl-pipeline.mjs';

export const ADAPTER_META = Object.freeze({
  id: 'kingdee-erp-overlay',
  name: 'Kingdee ERP Inventory & Order Overlay',
  sourceSystem: 'Kingdee Cloud ERP',
  category: 'Domestic Enterprise ERP',
  mutatesSorSchema: false,
  overlayPattern: 'ERP feed ingest -> Shortage & margin evaluation -> Pre-write rollback API action',
  mappedObjects: ['OBJ-25', 'OBJ-26', 'OBJ-44'],
  digitalRoles: ['DW-10', 'DW-12', 'DW-17'],
  sampleEvents: {
    greenLane: {
      eventId: 'kd_erp_20261230_301',
      eventType: 'kingdee.k3cloud.inventory_order_event',
      region: 'EAST-CN',
      actor: { actorId: 'dw-10-supply', role: 'DW-10', allowedRegions: ['EAST-CN'] },
      payload: {
        workOrderNo: 'MO-2026-8841',
        materialSku: 'MAT-HINGE-SOFT-304',
        shortageUnits: 420,
        alternateVendorApproved: true,
        unitCostVariancePct: 2.3,
        scheduleShiftHours: 12,
        projectedMarginImpactPct: -0.6
      }
    },
    hitlException: {
      eventId: 'kd_erp_20261230_302',
      eventType: 'kingdee.k3cloud.inventory_order_event',
      region: 'EAST-CN',
      actor: { actorId: 'dw-10-supply', role: 'DW-10', allowedRegions: ['EAST-CN'] },
      payload: {
        workOrderNo: 'MO-2026-8899',
        materialSku: 'MAT-SENSOR-MED-PRO',
        shortageUnits: 1200,
        alternateVendorApproved: false,
        unitCostVariancePct: 11.8,
        scheduleShiftHours: 96,
        projectedMarginImpactPct: -6.4
      }
    }
  }
});

export function transformWebhook(rawEvent) {
  const p = rawEvent.payload || {};
  const workOrderNo = String(p.workOrderNo || rawEvent.eventId);
  const materialSku = String(p.materialSku || 'MAT-GENERIC');

  return {
    eventId: rawEvent.eventId,
    region: rawEvent.region || 'EAST-CN',
    actor: rawEvent.actor,
    ownerRole: 'DW-10',
    workOrderNo,
    materialSku,
    shortageUnits: Number(p.shortageUnits ?? 0),
    alternateVendorApproved: Boolean(p.alternateVendorApproved),
    unitCostVariancePct: Number(p.unitCostVariancePct ?? 0),
    scheduleShiftHours: Number(p.scheduleShiftHours ?? 0),
    projectedMarginImpactPct: Number(p.projectedMarginImpactPct ?? 0),
    sensitiveFields: ['unitCostVariancePct', 'projectedMarginImpactPct'],
    businessObjects: [
      {
        objectInstanceId: `kingdee:OBJ-25:${workOrderNo}`,
        objectType: 'OBJ-25',
        sourceRecordId: workOrderNo,
        payload: {
          materialSku,
          scheduleShiftHours: Number(p.scheduleShiftHours ?? 0)
        }
      },
      {
        objectInstanceId: `kingdee:OBJ-26:${workOrderNo}:${materialSku}`,
        objectType: 'OBJ-26',
        sourceRecordId: `${workOrderNo}:${materialSku}`,
        payload: {
          shortageUnits: Number(p.shortageUnits ?? 0),
          alternateVendorApproved: Boolean(p.alternateVendorApproved),
          unitCostVariancePct: Number(p.unitCostVariancePct ?? 0)
        }
      },
      {
        objectInstanceId: `kingdee:OBJ-44:${workOrderNo}`,
        objectType: 'OBJ-44',
        sourceRecordId: workOrderNo,
        payload: {
          projectedMarginImpactPct: Number(p.projectedMarginImpactPct ?? 0),
          varianceThresholdPct: -3.0
        }
      }
    ]
  };
}

export function evaluateHotlPolicy(mapped) {
  const vendorQualified = mapped.alternateVendorApproved === true;
  const costWithinBand = mapped.unitCostVariancePct <= 4.0;
  const scheduleWithinBand = mapped.scheduleShiftHours <= 24;
  const marginWithinBand = mapped.projectedMarginImpactPct >= -3.0;

  if (vendorQualified && costWithinBand && scheduleWithinBand && marginWithinBand) {
    return {
      decision: DECISION_TYPES.GREEN_LANE,
      policyRule: 'HOTL-KINGDEE-SHORTAGE-V1',
      rationale: `Approved alternate stock covers ${mapped.shortageUnits} units of ${mapped.materialSku} within +${mapped.unitCostVariancePct}% cost variance (<= 4%) and ${mapped.scheduleShiftHours}h shift (<= 24h).`,
      escalationTarget: null,
      humanJudgmentBoundary: null,
      slaMinutes: 5
    };
  }

  return {
    decision: DECISION_TYPES.HITL_EXCEPTION,
    policyRule: 'HOTL-KINGDEE-SHORTAGE-V1',
    rationale: `Margin or delivery threshold breached: alternateApproved=${mapped.alternateVendorApproved}, costVariance=${mapped.unitCostVariancePct}%, shift=${mapped.scheduleShiftHours}h, marginImpact=${mapped.projectedMarginImpactPct}%.`,
    escalationTarget: 'Plant Operations Director & Finance Margin Controller',
    humanJudgmentBoundary: 'Unqualified vendor substitution or material gross-margin erosion requires cross-functional trade-off.',
    slaMinutes: 40
  };
}

export function buildOutboundAction(mapped, evaluation, rollbackToken) {
  const isGreen = evaluation.decision === DECISION_TYPES.GREEN_LANE;
  return {
    vendorSystem: ADAPTER_META.sourceSystem,
    endpoint: 'POST /K3Cloud/Kingdee.BOS.WebApi.ServicesStub.DynamicFormService.Save (mock)',
    mutatesSorSchema: false,
    formId: isGreen ? 'PRD_MO_ALLOCATE_ALT' : 'FIN_MARGIN_VARIANCE_HOLD',
    workOrderNo: mapped.workOrderNo,
    materialSku: mapped.materialSku,
    action: isGreen ? 'ALLOCATE_APPROVED_ALTERNATE_STOCK' : 'RAISE_MARGIN_VARIANCE_HOLD',
    preWriteRollbackToken: rollbackToken,
    rationale: evaluation.rationale,
    escalationTarget: evaluation.escalationTarget
  };
}
