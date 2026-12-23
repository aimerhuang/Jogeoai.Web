import { computed, ref, type Ref } from 'vue'
import { monitoringApi } from '@/api/answer'
import { useResource } from '@/composables/useResource'
import { useBrandStore } from '@/stores/brand'
import { citationNeedsRefresh } from '@/utils/citationDomains'
import { ApiError } from '@/utils/request'
import { brandMentions, buildDetailParams, highlightTerms, type AnswerFilters } from './logic'

/**
 * 回答详情：key = 上下文 + checkId + 快照；任一变化都会取消在途请求并清空旧数据。
 * 搜索/提及筛选不进 key：筛选变化必然由列表重建快照（snapshotToken 先清空再换新），
 * 请求时再读取当前筛选即可，也避免 key 先于列表清空选中而用旧 checkId 多发请求。
 * 只传 snapshotToken / search / mention（后端对其他键返回 400 INVALID_FILTER）。
 */
export function useAnswerDetail(options: {
  contextKey: () => string
  checkId: Ref<string>
  snapshotToken: Ref<string | null>
  filters: Ref<AnswerFilters>
  /** 快照过期：交给列表重建快照（F17），详情随新快照自动重载；列表拒绝重建时返回 false。 */
  onExpired: () => boolean
}) {
  const brand = useBrandStore()
  const notFound = ref(false)

  const key = () => {
    const context = options.contextKey()
    const checkId = options.checkId.value
    const token = options.snapshotToken.value
    if (!context || !checkId || !token) return ''
    return `${context}:${checkId}:${token}`
  }

  const resource = useResource(key, async (signal) => {
    notFound.value = false
    try {
      return await monitoringApi.recordDetail(
        brand.currentBrandId,
        options.checkId.value,
        buildDetailParams(options.filters.value, options.snapshotToken.value ?? ''),
        signal,
      )
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 404) {
        notFound.value = true
        throw new Error('记录不存在或无权访问')
      }
      if (citationNeedsRefresh(failure)) {
        if (options.onExpired()) throw new Error('数据快照已过期，正在重新加载。')
        throw failure
      }
      throw failure
    }
  })

  const mentions = computed(() => brandMentions(resource.data.value?.analysis ?? null))
  const highlights = computed(() => highlightTerms(mentions.value))

  return { ...resource, notFound, mentions, highlights }
}
