import { ref, type Ref } from 'vue'
import { onboardingApi } from '@/api/onboarding'
import { errorMessage } from '@/utils/request'
import { selectionKey } from '@/utils/onboarding'
import type { Brand, Schema } from '@/types'

export type SuggestionState = 'idle' | 'working' | 'done' | 'failed'
export type QuickPrompt = Schema<'KeywordSuggestion'>
export type SuggestedCompetitor = Schema<'CompetitorSuggestion'>

/** 后端排除列表上限：问题 300 条、竞品 50 个；超出时保留最新的。 */
const MAX_EXCLUDED_QUESTIONS = 300
const MAX_EXCLUDED_NAMES = 50

interface Options {
  brand: Ref<Brand | null>
  /** 当前已选（提问或竞品名称），换一批时一并排除。 */
  selected: () => string[]
  /** 账号或租户切换后丢弃过期结果。 */
  isCurrent: () => boolean
}

/**
 * 一次同步请求的通用状态：取消上一次请求、版本号防止旧响应覆盖新结果；结果按规范化键去重累积，「换一批」追加。
 */
function useSuggestionRequest<T>(
  options: Options,
  keyOf: (item: T) => string,
  fetch: (brand: Brand, excluded: string[], signal: AbortSignal) => Promise<T[]>,
  emptyNotice: string,
) {
  const state = ref<SuggestionState>('idle')
  const notice = ref('')
  const items = ref<T[]>([]) as Ref<T[]>
  let controller: AbortController | undefined
  let version = 0

  async function start() {
    const brand = options.brand.value
    if (!brand) return
    controller?.abort()
    const current = new AbortController()
    controller = current
    const expected = ++version
    state.value = 'working'
    notice.value = ''
    const excluded = [...items.value.map(keyOf), ...options.selected()]
    try {
      const fresh = await fetch(brand, excluded, current.signal)
      if (expected !== version || !options.isCurrent()) return
      const seen = new Set(items.value.map((item) => selectionKey(keyOf(item))))
      const added = fresh.filter((item) => {
        const key = selectionKey(keyOf(item))
        return key && !seen.has(key) && !!seen.add(key)
      })
      items.value = [...items.value, ...added]
      state.value = 'done'
      notice.value = added.length ? '' : emptyNotice
    } catch (failure) {
      if (expected !== version || current.signal.aborted || !options.isCurrent()) return
      state.value = 'failed'
      notice.value = errorMessage(failure)
    }
  }
  function reset() {
    version++
    controller?.abort()
    items.value = []
    state.value = 'idle'
    notice.value = ''
  }
  function stop() {
    version++
    controller?.abort()
    if (state.value === 'working') state.value = items.value.length ? 'done' : 'idle'
  }
  return { state, notice, items, start, reset, stop }
}

/** 第 3 步「AI 推荐」：快速接口一次返回约 8 个行业词 + 2 个品牌词问题。 */
export function useQuickPrompts(options: Options) {
  return useSuggestionRequest<QuickPrompt>(
    options,
    (item) => item.prompt,
    async (brand, excluded, signal) => {
      const result = await onboardingApi.quickPrompts(
        brand.siteId,
        {
          excludedQuestions: excluded.slice(-MAX_EXCLUDED_QUESTIONS),
          locale: brand.defaultLocale || 'zh-CN',
          count: 10,
        },
        signal,
      )
      return [...result.industry, ...result.branded]
    },
    '本次没有生成新的问题，可以换一批，或用核心词拓展、手动添加。',
  )
}

/** 第 4 步竞品推荐：快速接口一次返回最多 10 个竞品。 */
export function useCompetitorSuggestions(options: Options) {
  return useSuggestionRequest<SuggestedCompetitor>(
    options,
    (item) => item.name,
    async (brand, excluded, signal) => {
      const result = await onboardingApi.suggestCompetitors(
        brand.siteId,
        {
          excludedNames: excluded.slice(-MAX_EXCLUDED_NAMES),
          locale: brand.defaultLocale || 'zh-CN',
          market: brand.defaultCountry || 'CN',
        },
        signal,
      )
      return result.competitors
    },
    '没有找到新的竞品，可以在下方手动添加，或直接完成创建。',
  )
}
