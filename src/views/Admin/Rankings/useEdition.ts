import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { toast } from 'vue-sonner'
import { adminRankingsApi, type RankingEdition, type RankingMentionPage } from '@/api/adminRankings'
import { useUserStore } from '@/stores/user'
import { count } from '@/views/Admin/Users/logic'
import {
  actionToast,
  allowedActions,
  isNotMigrated,
  MENTION_PAGE_SIZE,
  RELOAD_ON_ERROR,
  rankingErrorCode,
  rankingErrorMessage,
  type EditionActionKind,
} from './logic'

/**
 * 一期详情：读取这一期（结果快照与质量提示），执行发布 / 下线 / 重新计算 / 重新采集 / 放弃，按品牌分页抽查命中片段。
 * 操作在调用时读取这一期当前的版本号，成功后用返回值替换；版本冲突、状态已变化时提示并重新读取。
 * 命中片段的键是「这一期 + 计算时间 + 品牌 + 起始位置」：重新计算后自动重新读取，切换品牌回到第一页，迟到响应丢弃。
 */
export function useEdition(editionId: Ref<string>) {
  const session = useUserStore()
  const key = () => (session.userInfo?.userId ? `${session.contextKey}:${editionId.value}` : '')

  const edition = shallowRef<RankingEdition | null>(null)
  const loading = ref(false)
  const failure = shallowRef<unknown>()
  const busy = ref(false)
  let generation = 0
  let controller: AbortController | undefined

  async function load(keep = false) {
    controller?.abort()
    const id = ++generation
    if (!keep) edition.value = null
    failure.value = undefined
    if (!key()) return
    controller = new AbortController()
    const signal = controller.signal
    loading.value = true
    try {
      const result = await adminRankingsApi.edition(editionId.value, signal)
      if (id === generation) edition.value = result
    } catch (error) {
      if (id === generation && !signal.aborted) failure.value = error
    } finally {
      if (id === generation) loading.value = false
    }
  }

  const actions = computed(() => allowedActions(edition.value))

  async function act(kind: EditionActionKind, reason = ''): Promise<string | null> {
    const current = edition.value
    if (!current) return '这一期尚未加载，请稍后再试。'
    if (busy.value) return '上一个操作还在进行，请稍候。'
    busy.value = true
    try {
      const version = count(current.rowVersion)
      const result =
        kind === 'withdraw'
          ? await adminRankingsApi.withdraw(current.id, reason.trim(), version)
          : await adminRankingsApi.act(current.id, kind, version)
      edition.value = result
      if (kind === 'recollect' && result.status === 'failed')
        toast.error(actionToast(kind, result.status))
      else toast.success(actionToast(kind, result.status))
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

  // ---------- 命中片段 ----------
  const mentionBrand = ref<string | null>(null)
  const mentionOffset = ref(0)
  const mentions = shallowRef<RankingMentionPage | null>(null)
  const mentionsLoading = ref(false)
  const mentionsFailure = shallowRef<unknown>()
  let mentionsGeneration = 0
  let mentionsController: AbortController | undefined

  const mentionKey = computed(() => {
    const current = edition.value
    if (!key() || !current?.result || !mentionBrand.value) return ''
    return [current.id, current.computedAt ?? '', mentionBrand.value, mentionOffset.value].join(':')
  })
  async function loadMentions() {
    mentionsController?.abort()
    const id = ++mentionsGeneration
    mentions.value = null
    mentionsFailure.value = undefined
    mentionsLoading.value = false
    const current = edition.value
    const brandId = mentionBrand.value
    if (!mentionKey.value || !current || !brandId) return
    mentionsController = new AbortController()
    const signal = mentionsController.signal
    mentionsLoading.value = true
    try {
      const page = await adminRankingsApi.mentions(
        current.id,
        brandId,
        { offset: mentionOffset.value, limit: MENTION_PAGE_SIZE },
        signal,
      )
      if (id === mentionsGeneration) mentions.value = page
    } catch (error) {
      if (id === mentionsGeneration && !signal.aborted) mentionsFailure.value = error
    } finally {
      if (id === mentionsGeneration) mentionsLoading.value = false
    }
  }
  watch(mentionKey, () => void loadMentions())

  /** 选择要抽查的品牌：换品牌时回到第一页。 */
  function inspect(brandId: string | null) {
    if (brandId !== mentionBrand.value) mentionOffset.value = 0
    mentionBrand.value = brandId
  }
  function pageMentions(direction: 1 | -1) {
    const total = count(mentions.value?.total)
    const next = mentionOffset.value + direction * MENTION_PAGE_SIZE
    if (next < 0 || (direction > 0 && next >= total)) return
    mentionOffset.value = next
  }

  watch(
    key,
    () => {
      mentionBrand.value = null
      mentionOffset.value = 0
      void load()
    },
    { immediate: true },
  )
  onScopeDispose(() => {
    generation++
    mentionsGeneration++
    controller?.abort()
    mentionsController?.abort()
  })

  return {
    edition,
    loading,
    failure,
    busy,
    load,
    actions,
    act,
    notMigrated: computed(() => isNotMigrated(failure.value)),
    mentionBrand,
    mentionOffset,
    mentions,
    mentionsLoading,
    mentionsFailure,
    inspect,
    pageMentions,
    reloadMentions: loadMentions,
  }
}
