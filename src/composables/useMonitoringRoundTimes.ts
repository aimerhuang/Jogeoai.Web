import { onMounted, readonly, ref, type Ref } from 'vue'
import {
  DEFAULT_ROUND_TIMES,
  monitoringRoundTimesApi,
  type MonitoringRoundTimes,
} from '@/api/monitoringRoundTimes'

/** 读取成功后复用的时长；后端本身最多缓存 30 秒，前端再多缓存 1 分钟足够显示文案用。 */
export const ROUND_TIMES_CACHE_MS = 60_000

/**
 * 每日监控时刻在模块内共享（系统级设置，与团队和品牌无关，切换团队不用清空）：初始为默认值，读取成功后替换；
 * 读取失败保留当前值（从未成功时即默认值 12:01），下一次挂载重试。
 */
const shared = ref<MonitoringRoundTimes>({ ...DEFAULT_ROUND_TIMES })
let loadedAt = 0
let pending: Promise<MonitoringRoundTimes> | null = null

/** 读取（会话内缓存 ROUND_TIMES_CACHE_MS）；永不抛错，失败时返回当前值。 */
export function loadMonitoringRoundTimes(force = false): Promise<MonitoringRoundTimes> {
  if (!force && loadedAt && Date.now() - loadedAt < ROUND_TIMES_CACHE_MS)
    return Promise.resolve(shared.value)
  if (pending) return pending
  pending = monitoringRoundTimesApi
    .get()
    .then(
      (times) => {
        shared.value = { mainLocalTime: times.mainLocalTime }
        loadedAt = Date.now()
        return shared.value
      },
      () => shared.value,
    )
    .finally(() => {
      pending = null
    })
  return pending
}

/** 后台保存成功后直接写入共享值（本标签页里的租户页面立即显示新时刻）。 */
export function setMonitoringRoundTimes(times: MonitoringRoundTimes) {
  shared.value = { mainLocalTime: times.mainLocalTime }
  loadedAt = Date.now()
}

/** 仅供测试：恢复为默认值并清空缓存。 */
export function resetMonitoringRoundTimes() {
  shared.value = { ...DEFAULT_ROUND_TIMES }
  loadedAt = 0
  pending = null
}

/** 组件内使用：挂载时读取（命中缓存不发请求），返回只读的共享值。 */
export function useMonitoringRoundTimes(): Readonly<Ref<MonitoringRoundTimes>> {
  onMounted(() => void loadMonitoringRoundTimes())
  return readonly(shared) as Readonly<Ref<MonitoringRoundTimes>>
}
