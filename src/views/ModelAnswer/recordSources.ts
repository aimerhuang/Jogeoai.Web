import { MODEL_GROUP_LABEL, modelGroupOf } from '@/utils/modelGroup'

const APP_PROVIDER = 'app_collector'
const APP_CAPTURE_MODE = 'app'
/** 网页渠道的 Provider：网页端采集（网页节点）与旧桌面网页采集，与后端 MonitoringProviders.Channel 一致。 */
const WEB_PROVIDERS = new Set(['web_collector', 'domestic_collector'])

type RecordSource = {
  engine?: string | null
  channel?: string | null
  provider?: string | null
  captureMode?: string | null
}

/** 渠道与后端同一规则，由 Provider 推导；旧接口没有 channel 字段时按 provider / captureMode 判断。 */
export function isAppRecord(record: RecordSource | null | undefined): boolean {
  if (!record) return false
  if (record.channel) return record.channel === 'app'
  return record.provider === APP_PROVIDER || record.captureMode === APP_CAPTURE_MODE
}

/**
 * 网页渠道判断：优先 channel；旧接口没有 channel 字段时按 provider（采集模式是 scraped，与 Cloro 相同，不能用来判断）。
 */
export function isWebRecord(record: RecordSource | null | undefined): boolean {
  if (!record) return false
  if (record.channel) return record.channel === 'web'
  return WEB_PROVIDERS.has(record.provider ?? '')
}

/** 「采集详情」的模型类别：国内大模型 / 国外大模型（集中由 modelGroupOf 判定）。 */
export function modelCategory(record: RecordSource | null | undefined): string {
  return MODEL_GROUP_LABEL[modelGroupOf(record?.engine, record?.provider)]
}

/**
 * 「采集详情」的采集方式：只对国内大模型给出「App」「网页端」或「官方接口」；国外大模型或无法判定时为 null（不显示这一行）。
 * 网页渠道（网页端采集与旧桌面网页采集）统称「网页端」；不出现设备与接入方代码。
 */
export function collectionMethod(record: RecordSource | null | undefined): string | null {
  if (!record || modelGroupOf(record.engine, record.provider) !== 'domestic') return null
  if (isAppRecord(record)) return 'App'
  if (isWebRecord(record)) return '网页端'
  const channel = record.channel ?? (record.captureMode === 'api' ? 'api' : null)
  return channel === 'api' ? '官方接口' : null
}
