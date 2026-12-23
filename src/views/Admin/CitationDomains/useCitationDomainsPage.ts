import { computed, ref, shallowRef, watch } from 'vue'
import { toast } from 'vue-sonner'
import { useRoute, useRouter } from 'vue-router'
import {
  adminCitationDomainsApi,
  type CitationDomainCandidate,
  type CitationDomainOverview,
} from '@/api/adminCitationDomains'
import { useCursorList } from '@/composables/useCursorList'
import { useUserStore } from '@/stores/user'
import {
  approveChange,
  BATCH_MAX,
  count,
  errorCode,
  failureText,
  filtersFromQuery,
  filtersKey,
  filtersToQuery,
  formProblem,
  isHighConfidence,
  needsRefresh,
  PAGE_SIZE,
  type ApproveForm,
  type CandidateFilters,
} from './logic'

export type ReviewAction = 'approve' | 'reject' | 'requeue'

/**
 * 后台「来源域名审核」：筛选与 URL 同步、概览（各状态数量与最近一次运行）、游标分页、逐条与批量审核。
 * 会话变化或筛选变化即重置列表，迟到响应由 useCursorList 丢弃；写操作成功后用返回值替换行，并刷新概览。
 */
export function useCitationDomainsPage() {
  const user = useUserStore()
  const route = useRoute()
  const router = useRouter()
  const filters = ref<CandidateFilters>(filtersFromQuery(route.query))
  const loadedKey = ref('')
  const currentKey = () => `${user.contextKey}:${filtersKey(filters.value)}`

  watch(
    filters,
    (value) => {
      const query = filtersToQuery(value)
      const current = filtersToQuery(filtersFromQuery(route.query))
      if (JSON.stringify(query) !== JSON.stringify(current)) void router.replace({ query })
    },
    { deep: true },
  )

  const list = useCursorList<CitationDomainCandidate>(
    () => (user.userInfo?.userId ? currentKey() : ''),
    async (params, signal) => {
      const key = currentKey()
      const page = await adminCitationDomainsApi.list(
        {
          status: filters.value.status ?? undefined,
          q: filters.value.q || undefined,
          cursor: params.cursor,
          limit: PAGE_SIZE,
        },
        signal,
      )
      if (key === currentKey()) loadedKey.value = key
      return page
    },
  )
  const loaded = computed(
    () => !!user.userInfo?.userId && loadedKey.value === currentKey() && !list.error.value,
  )
  const errorText = computed(() => (list.failure.value ? failureText(list.failure.value) : ''))
  const schemaMissing = computed(
    () => errorCode(list.failure.value) === 'CITATION_DOMAIN_CANDIDATE_SCHEMA_NOT_MIGRATED',
  )
  watch(
    () => errorCode(list.failure.value),
    (code) => {
      if (code !== 'INVALID_CURSOR') return
      toast.info(failureText(list.failure.value))
      void list.reload()
    },
  )

  // ---------- 概览 ----------
  const overview = shallowRef<CitationDomainOverview | null>(null)
  const overviewError = ref('')
  let overviewController: AbortController | undefined
  async function loadOverview() {
    overviewController?.abort()
    const controller = (overviewController = new AbortController())
    const key = user.contextKey
    overviewError.value = ''
    try {
      const value = await adminCitationDomainsApi.overview(controller.signal)
      if (!controller.signal.aborted && key === user.contextKey) overview.value = value
    } catch (reason) {
      if (!controller.signal.aborted) overviewError.value = failureText(reason)
    }
  }
  watch(
    () => (user.userInfo?.userId ? user.contextKey : ''),
    (key) => {
      overview.value = null
      if (key) void loadOverview()
    },
    { immediate: true },
  )
  /** 某状态的数量；概览未加载时为空（不显示 0）。 */
  const statusCount = (status: string): number | null => {
    const row = overview.value?.counts.find((item) => item.status === status)
    return overview.value ? count(row?.count) : null
  }

  function refreshAll() {
    void loadOverview()
    void list.reload()
  }

  // ---------- 批量选择 ----------
  const selected = ref<Set<string>>(new Set())
  watch(
    () => list.items.value,
    (items) => {
      const visible = new Set(items.filter(isHighConfidence).map((item) => item.domain))
      const next = new Set([...selected.value].filter((domain) => visible.has(domain)))
      if (next.size !== selected.value.size) selected.value = next
    },
  )
  const selectable = computed(() =>
    list.items.value.filter((row) => row.status === 'pending_review' && !!row.suggestion),
  )
  function toggle(domain: string, value: boolean) {
    const next = new Set(selected.value)
    if (value && next.size < BATCH_MAX) next.add(domain)
    else next.delete(domain)
    selected.value = next
  }
  function selectHighConfidence() {
    selected.value = new Set(
      list.items.value
        .filter(isHighConfidence)
        .slice(0, BATCH_MAX)
        .map((row) => row.domain),
    )
  }
  function clearSelection() {
    selected.value = new Set()
  }

  // ---------- 写操作 ----------
  const busy = ref(false)
  const dialog = shallowRef<{ action: ReviewAction; row: CitationDomainCandidate } | null>(null)
  const actionError = ref('')

  function open(action: ReviewAction, row: CitationDomainCandidate) {
    actionError.value = ''
    dialog.value = { action, row }
  }
  function close() {
    if (busy.value) return
    dialog.value = null
    actionError.value = ''
  }
  function replaceRows(rows: CitationDomainCandidate[]) {
    const byDomain = new Map(rows.map((row) => [row.domain, row]))
    list.items.value = list.items.value.map((item) => byDomain.get(item.domain) ?? item)
  }

  async function run<T>(work: () => Promise<T>, done: (value: T) => void) {
    if (busy.value) return
    busy.value = true
    actionError.value = ''
    try {
      done(await work())
      void loadOverview()
    } catch (reason) {
      actionError.value = failureText(reason)
      if (needsRefresh(reason)) refreshAll()
    } finally {
      busy.value = false
    }
  }

  async function approve(form: ApproveForm) {
    const target = dialog.value
    if (!target) return
    const problem = formProblem(target.row, form)
    if (problem) {
      actionError.value = problem
      return
    }
    await run(
      () =>
        adminCitationDomainsApi.approve(
          target.row.domain,
          count(target.row.version),
          approveChange(target.row, form),
        ),
      (row) => {
        replaceRows([row])
        dialog.value = null
        toast.success(`已通过 ${row.domain}，规则已写入来源域名字典。`)
        // 上级规则可能覆盖了列表里的其他域名：重新加载以显示「已被覆盖」。
        void list.reload()
      },
    )
  }
  async function reject(reason: string) {
    const target = dialog.value
    if (!target) return
    await run(
      () =>
        adminCitationDomainsApi.reject(target.row.domain, count(target.row.version), reason.trim()),
      (row) => {
        replaceRows([row])
        dialog.value = null
        toast.success(`已驳回 ${row.domain}。`)
      },
    )
  }
  async function requeue() {
    const target = dialog.value
    if (!target) return
    await run(
      () => adminCitationDomainsApi.requeue(target.row.domain, count(target.row.version)),
      (row) => {
        replaceRows([row])
        dialog.value = null
        toast.success(`${row.domain} 已退回待识别，下一次每日运行重新识别。`)
      },
    )
  }
  async function batchApprove() {
    const rows = list.items.value.filter((row) => selected.value.has(row.domain))
    if (!rows.length) return
    await run(
      () =>
        adminCitationDomainsApi.batchApprove(
          rows.map((row) => ({ domain: row.domain, expectedVersion: count(row.version) })),
        ),
      (result) => {
        replaceRows(result.items)
        clearSelection()
        const approved = result.items.filter((row) => row.status === 'approved').length
        toast.success(`已批量通过 ${approved} 个域名。`)
        void list.reload()
      },
    )
    if (actionError.value) toast.error(actionError.value)
  }

  function update(next: CandidateFilters) {
    clearSelection()
    filters.value = { status: next.status, q: next.q.trim() }
  }

  return {
    filters,
    list,
    loaded,
    errorText,
    schemaMissing,
    overview,
    overviewError,
    statusCount,
    selected,
    selectable,
    toggle,
    selectHighConfidence,
    clearSelection,
    busy,
    dialog,
    actionError,
    open,
    close,
    approve,
    reject,
    requeue,
    batchApprove,
    update,
    refreshAll,
  }
}
