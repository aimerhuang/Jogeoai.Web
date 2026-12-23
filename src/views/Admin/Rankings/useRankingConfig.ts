import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { toast } from 'vue-sonner'
import {
  adminRankingsApi,
  type RankingBrandChange,
  type RankingConfiguration,
  type RankingEdition,
  type RankingEditionListItem,
  type RankingQuestionChange,
} from '@/api/adminRankings'
import { useUserStore } from '@/stores/user'
import { count } from '@/views/Admin/Users/logic'
import {
  brandStats,
  EDITION_DETAIL_PREFETCH,
  isNotMigrated,
  questionStats,
  RELOAD_ON_ERROR,
  rankingErrorCode,
  rankingErrorMessage,
} from './logic'

/**
 * 一张榜单的配置与各期列表。写操作都在调用时读取当前的版本号（榜单的或该行的），成功后用返回的完整配置替换本地数据；
 * 版本冲突、状态已变化或对象不存在时提示并重新读取。返回 null 表示成功，否则返回中文错误供对话框显示。
 * 各期列表接口不带各平台合格回答数与发布人，这里为最近 EDITION_DETAIL_PREFETCH 期逐个读取详情补上（并发 3）。
 */
export function useRankingConfig(rankingId: Ref<string>) {
  const session = useUserStore()
  const key = () => (session.userInfo?.userId ? `${session.contextKey}:${rankingId.value}` : '')

  const config = shallowRef<RankingConfiguration | null>(null)
  const loading = ref(false)
  const failure = shallowRef<unknown>()
  const busy = ref(false)
  let generation = 0
  let controller: AbortController | undefined

  async function load(keep = false) {
    controller?.abort()
    const id = ++generation
    if (!keep) config.value = null
    failure.value = undefined
    if (!key()) return
    controller = new AbortController()
    const signal = controller.signal
    loading.value = true
    try {
      const result = await adminRankingsApi.get(rankingId.value, signal)
      if (id === generation) config.value = result
    } catch (error) {
      if (id === generation && !signal.aborted) failure.value = error
    } finally {
      if (id === generation) loading.value = false
    }
  }

  // ---------- 各期 ----------
  const editions = shallowRef<RankingEditionListItem[] | null>(null)
  const editionsLoading = ref(false)
  const editionsFailure = shallowRef<unknown>()
  const details = shallowRef<ReadonlyMap<string, RankingEdition>>(new Map())
  const detailsPending = ref<ReadonlySet<string>>(new Set())
  let editionsGeneration = 0
  let editionsController: AbortController | undefined

  async function loadEditions(keep = false) {
    editionsController?.abort()
    const id = ++editionsGeneration
    if (!keep) {
      editions.value = null
      details.value = new Map()
    }
    detailsPending.value = new Set()
    editionsFailure.value = undefined
    if (!key()) return
    editionsController = new AbortController()
    const signal = editionsController.signal
    editionsLoading.value = true
    try {
      const result = await adminRankingsApi.editions(rankingId.value, signal)
      if (id !== editionsGeneration) return
      editions.value = result.items
      void prefetch(result.items.slice(0, EDITION_DETAIL_PREFETCH), id, signal)
    } catch (error) {
      if (id === editionsGeneration && !signal.aborted) editionsFailure.value = error
    } finally {
      if (id === editionsGeneration) editionsLoading.value = false
    }
  }

  async function prefetch(items: RankingEditionListItem[], id: number, signal: AbortSignal) {
    // 只取还没计算或版本变了的期；已有的保留。
    const queue = items.filter(
      (item) => count(details.value.get(item.id)?.rowVersion) !== count(item.rowVersion),
    )
    detailsPending.value = new Set(queue.map((item) => item.id))
    const worker = async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        try {
          const detail = await adminRankingsApi.edition(item.id, signal)
          if (id !== editionsGeneration) return
          details.value = new Map(details.value).set(item.id, detail)
        } catch {
          // 预取失败只影响这一行的补充列，显示「—」；详情页会给出完整错误。
        } finally {
          if (id === editionsGeneration) {
            const pending = new Set(detailsPending.value)
            pending.delete(item.id)
            detailsPending.value = pending
          }
        }
      }
    }
    await Promise.all([worker(), worker(), worker()])
  }

  watch(
    key,
    () => {
      void load()
      void loadEditions()
    },
    { immediate: true },
  )
  onScopeDispose(() => {
    generation++
    editionsGeneration++
    controller?.abort()
    editionsController?.abort()
  })

  // ---------- 写操作 ----------
  async function write(
    run: (current: RankingConfiguration) => Promise<RankingConfiguration>,
    success: string,
  ): Promise<string | null> {
    const current = config.value
    if (!current) return '配置尚未加载，请稍后再试。'
    if (busy.value) return '上一个操作还在进行，请稍候。'
    busy.value = true
    try {
      const result = await run(current)
      config.value = result
      toast.success(success)
      return null
    } catch (error) {
      const message = rankingErrorMessage(error)
      const code = rankingErrorCode(error)
      if (isNotMigrated(error)) failure.value = error
      else if (code && RELOAD_ON_ERROR.has(code)) {
        toast.error(message)
        void load(true)
      }
      return message
    } finally {
      busy.value = false
    }
  }
  const rankingVersion = (current: RankingConfiguration) => count(current.ranking.rowVersion)
  function rowVersion(rows: readonly { id: string; rowVersion: number | string }[], id: string) {
    const row = rows.find((item) => item.id === id)
    if (!row) throw new Error('这一行已不存在，请刷新后重试。')
    return count(row.rowVersion)
  }

  const setStatus = (status: 'active' | 'paused') =>
    write(
      (current) => adminRankingsApi.setStatus(current.ranking.id, status, rankingVersion(current)),
      status === 'active' ? '榜单已启用，到点后自动建新一期并采集' : '榜单已暂停',
    )
  const createBrand = (displayName: string, aliases: string[]) =>
    write(
      (current) =>
        adminRankingsApi.createBrand(
          current.ranking.id,
          displayName,
          aliases,
          rankingVersion(current),
        ),
      `已新增品牌「${displayName}」，从下一次计算起参与排名`,
    )
  const updateBrand = (brandId: string, change: RankingBrandChange, success: string) =>
    write(
      (current) =>
        adminRankingsApi.updateBrand(
          current.ranking.id,
          brandId,
          change,
          rowVersion(current.brands, brandId),
        ),
      success,
    )
  const setExclusions = (exclusions: string[]) =>
    write(
      (current) =>
        adminRankingsApi.setExclusions(current.ranking.id, exclusions, rankingVersion(current)),
      '排除词已保存，从下一次计算起生效',
    )
  const createQuestion = (content: string, category: string, isExample: boolean) =>
    write(
      (current) =>
        adminRankingsApi.createQuestion(
          current.ranking.id,
          content,
          category,
          isExample,
          rankingVersion(current),
        ),
      '已新增问题，从下一期采集起使用',
    )
  const updateQuestion = (questionId: string, change: RankingQuestionChange, success: string) =>
    write(
      (current) =>
        adminRankingsApi.updateQuestion(
          current.ranking.id,
          questionId,
          change,
          rowVersion(current.questions, questionId),
        ),
      success,
    )

  const brands = computed(() => brandStats(config.value?.brands ?? []))
  const questions = computed(() => questionStats(config.value?.questions ?? []))
  const notMigrated = computed(
    () => isNotMigrated(failure.value) || isNotMigrated(editionsFailure.value),
  )

  return {
    config,
    loading,
    failure,
    busy,
    load,
    editions,
    editionsLoading,
    editionsFailure,
    details,
    detailsPending,
    loadEditions,
    brands,
    questions,
    notMigrated,
    setStatus,
    createBrand,
    updateBrand,
    setExclusions,
    createQuestion,
    updateQuestion,
  }
}
