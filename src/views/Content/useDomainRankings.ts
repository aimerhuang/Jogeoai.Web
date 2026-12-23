import { snapshotScope } from '@/api/citationDomains'
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { toast } from 'vue-sonner'
import { contentApi, type ArticleDomainRankingPage } from '@/api/content'
import { citationFailure, citationNeedsRefresh } from '@/utils/citationDomains'
import { normalizeSearch, toCount } from './logic'

export const CARD_LIMIT = 6
export const SHEET_LIMIT = 20
const RECOVER_INTERVAL_MS = 10_000

export interface DomainRankingsOptions {
  contextKey: () => string
  siteId: () => string
  timeZone: () => string | undefined
  /** 列表「模型」筛选映射的引擎；空数组表示全部模型。变化时重建快照。按全渠道口径统计。 */
  engines?: () => string[]
  api?: Pick<typeof contentApi, 'domainRankings'>
  now?: () => number
  notify?: (message: string) => void
}

/**
 * 右栏「文章引用域名排行」：首屏（limit 6，不带 token）冻结 snapshotToken；
 * 「查看全部」抽屉与域名详情抽屉（DomainDetailSheet，传 { meta }）沿用同一快照（游标栈前后翻页，搜索重置游标）。
 * 快照失效（citationNeedsRefresh）时丢弃 token 从头重建卡片并提示「数据已刷新」，10 秒内只重建一次。
 */
export function useDomainRankings(options: DomainRankingsOptions) {
  const api = options.api ?? contentApi
  const now = options.now ?? Date.now
  const notify = options.notify ?? ((message: string) => toast(message))
  const engines = () => options.engines?.() ?? []

  // ---------- 卡片 ----------
  const card = shallowRef<ArticleDomainRankingPage>()
  const cardLoading = ref(false)
  const cardError = ref('')
  let cardGeneration = 0
  let cardController: AbortController | undefined
  const snapshotToken = computed(() => card.value?.meta?.snapshotToken ?? '')
  const totalDomainCount = computed(() => toCount(card.value?.totalDomainCount))
  const cardEmpty = computed(() => !!card.value && card.value.items.length === 0)

  // ---------- 抽屉（完整榜单） ----------
  const sheetOpen = ref(false)
  const sheetQuery = ref('')
  const sheetPage = shallowRef<ArticleDomainRankingPage>()
  const sheetIndex = ref(0)
  const sheetLoading = ref(false)
  const sheetError = ref('')
  let sheetCursors: (string | undefined)[] = [undefined]
  let sheetGeneration = 0
  let sheetController: AbortController | undefined

  let disposed = false
  let lastRecoverAt = 0
  let recovering = false

  function clearSheet() {
    sheetGeneration++
    sheetController?.abort()
    sheetPage.value = undefined
    sheetIndex.value = 0
    sheetCursors = [undefined]
    sheetLoading.value = false
    sheetError.value = ''
  }

  /** 快照失效：重建卡片后恢复已打开的抽屉；10 秒内重复失效时返回 false，调用方显示错误。 */
  function recover(): boolean {
    const time = now()
    if (recovering || time - lastRecoverAt < RECOVER_INTERVAL_MS) return false
    lastRecoverAt = time
    recovering = true
    void reloadCard().then((ok) => {
      recovering = false
      if (!ok || disposed) return
      notify('数据已刷新')
      if (sheetOpen.value) void loadSheet(0, true)
    })
    return true
  }

  async function reloadCard(): Promise<boolean> {
    cardController?.abort()
    const id = ++cardGeneration
    card.value = undefined
    cardError.value = ''
    cardLoading.value = false
    clearSheet()
    if (!options.contextKey() || disposed) return false
    const controller = new AbortController()
    cardController = controller
    cardLoading.value = true
    try {
      const page = await api.domainRankings(
        options.siteId(),
        {
          collectionScope: 'all',
          limit: CARD_LIMIT,
          timeZone: options.timeZone() || undefined,
          engine: engines().length ? engines() : undefined,
        },
        controller.signal,
      )
      if (id !== cardGeneration || disposed) return false
      card.value = { ...page, items: Array.isArray(page.items) ? page.items : [] }
      return true
    } catch (failure) {
      if (id === cardGeneration && !controller.signal.aborted)
        cardError.value = citationFailure(failure)
      return false
    } finally {
      if (id === cardGeneration) cardLoading.value = false
    }
  }

  async function loadSheet(index: number, reset = false): Promise<void> {
    const token = snapshotToken.value
    if (!token || disposed) return
    if (reset) sheetCursors = [undefined]
    sheetController?.abort()
    const id = ++sheetGeneration
    const controller = new AbortController()
    sheetController = controller
    sheetLoading.value = true
    sheetError.value = ''
    try {
      const page = await api.domainRankings(
        options.siteId(),
        {
          collectionScope: snapshotScope(card.value?.meta),
          snapshotToken: token,
          limit: SHEET_LIMIT,
          q: sheetQuery.value || undefined,
          cursor: sheetCursors[index],
        },
        controller.signal,
      )
      if (id !== sheetGeneration || disposed) return
      sheetPage.value = { ...page, items: Array.isArray(page.items) ? page.items : [] }
      sheetIndex.value = index
    } catch (failure) {
      if (id !== sheetGeneration || controller.signal.aborted) return
      if (citationNeedsRefresh(failure) && recover()) return
      sheetError.value = citationFailure(failure)
    } finally {
      if (id === sheetGeneration) sheetLoading.value = false
    }
  }

  function openAll() {
    sheetOpen.value = true
    sheetQuery.value = ''
    clearSheet()
    void loadSheet(0, true)
  }
  function setSheetQuery(value: string) {
    const q = normalizeSearch(value)
    if (q === sheetQuery.value && sheetPage.value) return
    sheetQuery.value = q
    clearSheet()
    void loadSheet(0, true)
  }
  const sheetHasNext = computed(() => !!sheetPage.value?.nextCursor)
  const sheetHasPrev = computed(() => sheetIndex.value > 0)
  function sheetNext() {
    const cursor = sheetPage.value?.nextCursor
    if (!cursor || sheetLoading.value) return
    sheetCursors[sheetIndex.value + 1] = cursor
    void loadSheet(sheetIndex.value + 1)
  }
  function sheetPrev() {
    if (sheetIndex.value === 0 || sheetLoading.value) return
    void loadSheet(sheetIndex.value - 1)
  }
  function retrySheet() {
    void loadSheet(sheetIndex.value)
  }
  function closeSheet() {
    sheetOpen.value = false
    clearSheet()
  }

  /**
   * 域名详情抽屉请求整体刷新（快照过期）：重新冻结卡片快照；「查看全部」抽屉开着时按新快照重取第一页。
   * 限频由抽屉负责（自动刷新 10 秒一次），这里不再限制，手动「刷新」总能生效。
   */
  async function refreshSnapshot(): Promise<boolean> {
    const ok = await reloadCard()
    if (ok && !disposed && sheetOpen.value) void loadSheet(0, true)
    return ok
  }

  // 上下文或平台范围变化都要重新冻结快照；抽屉沿用的旧 token 一并作废（reloadCard 内清理）。
  watch(
    () => `${options.contextKey()}|${engines().join(',')}`,
    () => void reloadCard(),
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => {
    disposed = true
    cardGeneration++
    cardController?.abort()
    clearSheet()
  })

  return {
    card,
    cardLoading,
    cardError,
    cardEmpty,
    snapshotToken,
    totalDomainCount,
    reloadCard,
    refreshSnapshot,
    sheetOpen,
    sheetQuery,
    sheetPage,
    sheetIndex,
    sheetLoading,
    sheetError,
    sheetHasNext,
    sheetHasPrev,
    openAll,
    closeSheet,
    setSheetQuery,
    sheetNext,
    sheetPrev,
    retrySheet,
    recover,
  }
}

export type DomainRankingsState = ReturnType<typeof useDomainRankings>
