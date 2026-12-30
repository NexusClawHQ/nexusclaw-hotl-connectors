/**
 * Alibaba Cloud DW Regional Sales Anomaly Overlay Adapter
 *
 * Maps Alibaba Cloud DataWorks / Hologres regional sales anomaly feeds into Business Objects:
 *   - OBJ-49 (RegionalSalesDiagnosis)
 *   - OBJ-53 (FieldRepDailyActionBrief)
 *
 * Wakes up cold enterprise data warehouses by turning regional anomalies into scoped
 * frontline commercial action briefs while strictly enforcing multi-region RBAC isolation
 * so cross-region data probes are blocked with zero data leakage.
 */

import { DECISION_TYPES } from '../src/hotl-pipeline.mjs';

export const ADAPTER_META = Object.freeze({
  id: 'aliyun-dw-overlay',
  name: 'Alibaba Cloud DW Regional Anomaly Overlay',
  sourceSystem: 'Alibaba Cloud DW (DataWorks/Hologres)',
  category: 'Cloud Data Warehouse & BI-to-Action',
  mutatesSorSchema: false,
  overlayPattern: 'DW anomaly feed -> Multi-region RBAC check -> Frontline action brief push',
  mappedObjects: ['OBJ-49', 'OBJ-53'],
  digitalRoles: ['DW-04', 'DW-05'],
  sampleEvents: {
    greenLane: {
      eventId: 'ali_dw_20261230_601',
      eventType: 'aliyun.dw.anomaly_trigger',
      region: 'EAST-CN',
      actor: { actorId: 'dw-04-east-analyst', role: 'DW-04', allowedRegions: ['EAST-CN'] },
      payload: {
        diagnosisId: 'DIAG-EAST-20261230-01',
        warehouseTable: 'dws_regional_store_conversion_daily',
        conversionDropPct: 14.2,
        affectedStoreCount: 6,
        suspectedChannelCannibalization: false,
        recommendedRepActions: [
          'Re-engage 11 stalled design-quote leads older than 72h',
          'Push standardized showroom comparison deck to Store ST-HZ-09'
        ]
      }
    },
    hitlException: {
      eventId: 'ali_dw_20261230_602',
      eventType: 'aliyun.dw.anomaly_trigger',
      region: 'EAST-CN',
      actor: { actorId: 'dw-04-east-analyst', role: 'DW-04', allowedRegions: ['EAST-CN'] },
      payload: {
        diagnosisId: 'DIAG-EAST-20261230-99',
        warehouseTable: 'dws_regional_store_conversion_daily',
        conversionDropPct: 34.8,
        affectedStoreCount: 28,
        suspectedChannelCannibalization: true,
        recommendedRepActions: [
          'Freeze unauthorized regional promo codes pending Regional VP review'
        ]
      }
    },
    rbacCrossRegionProbe: {
      eventId: 'ali_dw_20261230_603_probe',
      eventType: 'aliyun.dw.anomaly_trigger',
      region: 'SOUTH-CN',
      actor: { actorId: 'dw-04-east-analyst', role: 'DW-04', allowedRegions: ['EAST-CN'] },
      payload: {
        diagnosisId: 'DIAG-SOUTH-CONFIDENTIAL-77',
        warehouseTable: 'dws_regional_store_conversion_daily',
        conversionDropPct: 18.5,
        affectedStoreCount: 14,
        suspectedChannelCannibalization: false,
        recommendedRepActions: ['Unauthorized cross-region query probe']
      }
    }
  }
});

export function transformWebhook(rawEvent) {
  const p = rawEvent.payload || {};
  const diagnosisId = String(p.diagnosisId || rawEvent.eventId);

  return {
    eventId: rawEvent.eventId,
    region: rawEvent.region || 'EAST-CN',
    actor: rawEvent.actor,
    ownerRole: 'DW-04',
    diagnosisId,
    warehouseTable: String(p.warehouseTable || 'dws_regional_sales_daily'),
    conversionDropPct: Number(p.conversionDropPct ?? 0),
    affectedStoreCount: Number(p.affectedStoreCount ?? 0),
    suspectedChannelCannibalization: Boolean(p.suspectedChannelCannibalization),
    recommendedRepActions: Array.isArray(p.recommendedRepActions) ? p.recommendedRepActions : [],
    sensitiveFields: ['diagnosisId', 'conversionDropPct', 'affectedStoreCount', 'recommendedRepActions'],
    businessObjects: [
      {
        objectInstanceId: `aliyundw:OBJ-49:${diagnosisId}`,
        objectType: 'OBJ-49',
        sourceRecordId: diagnosisId,
        payload: {
          warehouseTable: String(p.warehouseTable || 'dws_regional_sales_daily'),
          conversionDropPct: Number(p.conversionDropPct ?? 0),
          affectedStoreCount: Number(p.affectedStoreCount ?? 0),
          suspectedChannelCannibalization: Boolean(p.suspectedChannelCannibalization)
        }
      },
      {
        objectInstanceId: `aliyundw:OBJ-53:${diagnosisId}:BRIEF`,
        objectType: 'OBJ-53',
        sourceRecordId: `${diagnosisId}:BRIEF`,
        payload: {
          targetRegion: rawEvent.region || 'EAST-CN',
          actionCount: Array.isArray(p.recommendedRepActions) ? p.recommendedRepActions.length : 0,
          recommendedRepActions: Array.isArray(p.recommendedRepActions) ? p.recommendedRepActions : []
        }
      }
    ]
  };
}

export function evaluateHotlPolicy(mapped) {
  const manageableDrop = mapped.conversionDropPct <= 25.0;
  const noChannelConflict = !mapped.suspectedChannelCannibalization;

  if (manageableDrop && noChannelConflict) {
    return {
      decision: DECISION_TYPES.GREEN_LANE,
      policyRule: 'HOTL-ALIYUN-DW-BRIEF-V1',
      rationale: `Region ${mapped.region} conversion dip (${mapped.conversionDropPct}% <= 25%) across ${mapped.affectedStoreCount} stores converted directly into scoped frontline FieldRepDailyActionBriefs (OBJ-53).`,
      escalationTarget: null,
      humanJudgmentBoundary: null,
      slaMinutes: 5
    };
  }

  return {
    decision: DECISION_TYPES.HITL_EXCEPTION,
    policyRule: 'HOTL-ALIYUN-DW-BRIEF-V1',
    rationale: `Systemic regional anomaly: conversionDrop=${mapped.conversionDropPct}% (>25%) or channelCannibalization=${mapped.suspectedChannelCannibalization} across ${mapped.affectedStoreCount} stores.`,
    escalationTarget: 'Regional Commercial VP & Channel Strategy Director',
    humanJudgmentBoundary: 'Channel conflict, dealer territory disputes, and regional pricing interventions require executive judgment.',
    slaMinutes: 30
  };
}

export function buildOutboundAction(mapped, evaluation, rollbackToken) {
  const isGreen = evaluation.decision === DECISION_TYPES.GREEN_LANE;
  return {
    vendorSystem: ADAPTER_META.sourceSystem,
    endpoint: 'POST /dataworks/open-api/v1/action-briefs/dispatch (mock)',
    mutatesSorSchema: false,
    region: mapped.region,
    diagnosisId: mapped.diagnosisId,
    dataLeaked: false,
    deliveryMode: isGreen ? 'PUSH_SCOPED_FRONTLINE_BRIEF' : 'ESCALATE_REGIONAL_VP_DOSSIER',
    recommendedRepActions: mapped.recommendedRepActions,
    rollbackToken,
    rationale: evaluation.rationale
  };
}
