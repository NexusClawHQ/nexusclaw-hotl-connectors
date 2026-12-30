/**
 * Registry of all 8 NexusClaw Non-Invasive System-of-Action (SoA) Overlay Adapters.
 */

import * as aliyunDwOverlay from './aliyun-dw-overlay.mjs';
import * as dingtalkOverlay from './dingtalk-overlay.mjs';
import * as feishuOverlay from './feishu-overlay.mjs';
import * as kingdeeErpOverlay from './kingdee-erp-overlay.mjs';
import * as salesforceCrmOverlay from './salesforce-crm-overlay.mjs';
import * as sapErpOverlay from './sap-erp-overlay.mjs';
import * as slackOverlay from './slack-overlay.mjs';
import * as weaverOaOverlay from './weaver-oa-overlay.mjs';

export const ADAPTER_LIST = Object.freeze([
  feishuOverlay,
  dingtalkOverlay,
  weaverOaOverlay,
  kingdeeErpOverlay,
  salesforceCrmOverlay,
  sapErpOverlay,
  aliyunDwOverlay,
  slackOverlay
]);

export const ADAPTERS = Object.freeze(
  Object.fromEntries(ADAPTER_LIST.map((adapter) => [adapter.ADAPTER_META.id, adapter]))
);

export function getAdapter(adapterId) {
  return ADAPTERS[adapterId] || null;
}

export {
  aliyunDwOverlay,
  dingtalkOverlay,
  feishuOverlay,
  kingdeeErpOverlay,
  salesforceCrmOverlay,
  sapErpOverlay,
  slackOverlay,
  weaverOaOverlay
};
