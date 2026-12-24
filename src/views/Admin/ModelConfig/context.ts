import { computed, inject, provide, reactive, shallowRef, type InjectionKey } from 'vue'
import {
  answerStatus,
  canBackfill,
  channelRows,
  cloroStatus,
  domesticState,
  maskedHint,
  modelGroups,
  modelState,
  overviewIssues,
  researchIds,
  researchStatus,
  type ChannelRow,
  type ModelRow,
} from './logic'
import { useModelConfigPage } from './useModelConfigPage'

export type ModelConfigPage = ReturnType<typeof useModelConfigPage>

/**
 * 布局（index.vue）创建一次页面状态并下发给各 Tab：切换 Tab 不重复请求，开关在各 Tab 间天然同步。
 * 同时集中跨 Tab 的事：未保存保护、全局启用 / 渠道关闭前的确认、「补采今日」的确认与结果弹窗。
 */
export function createModelConfigContext() {
  const page = useModelConfigPage()

  const derived = deriveRows(page)

  // 页内表单登记自己的“是否有改动”；路由切换（含切模型）前由布局统一询问。
  const dirtyForms = reactive(new Map<symbol, () => boolean>())
  const hasUnsaved = computed(() => [...dirtyForms.values()].some((dirty) => dirty()))
  function trackDirty(dirty: () => boolean) {
    const id = Symbol('form')
    dirtyForms.set(id, dirty)
    return () => dirtyForms.delete(id)
  }

  // 关闭全局启用 / 渠道需要确认，开启直接写入。确认框由布局渲染。
  const pendingDisable = shallowRef<ModelRow | null>(null)
  function toggleVisibility(row: ModelRow, enabled: boolean) {
    if (!row.visibility) return
    page.clearFeedback('visibility')
    if (enabled) void page.setVisibility(row.engine, true)
    else pendingDisable.value = row
  }
  const pendingChannel = shallowRef<ChannelRow | null>(null)
  function toggleChannel(row: ChannelRow, enabled: boolean) {
    page.clearFeedback('channels')
    if (enabled) void page.setChannel(row.channel, true)
    else pendingChannel.value = row
  }

  // 补采今日：先确认（pendingBackfill），确认后由布局打开结果弹窗（backfillRow）并发起请求。
  const pendingBackfill = shallowRef<ModelRow | null>(null)
  const backfillRow = shallowRef<ModelRow | null>(null)
  function requestBackfill(row: ModelRow) {
    if (!canBackfill(row) || page.busy('backfill')) return
    pendingBackfill.value = row
  }

  const context = {
    page,
    ...derived,
    hasUnsaved,
    trackDirty,
    pendingDisable,
    toggleVisibility,
    pendingBackfill,
    backfillRow,
    requestBackfill,
    pendingChannel,
    toggleChannel,
  }
  provide(key, context)
  return context
}

/** 各 Tab 共用的派生数据：分组、综合状态、待处理清单。 */
function deriveRows(page: ModelConfigPage) {
  const { answers, cloro, pool, visibility, channels, research, articleModels, routes } = page
  // 分组、顺序与名称来自可见性接口；接口不可用时按后端目录兜底，只为继续展示连接配置。
  const groups = computed(() =>
    modelGroups(visibility.data?.migrated ? visibility.data.items : null),
  )
  const visibleOf = (row: ModelRow) => (row.visibility ? row.visibility.enabled : null)
  /** 主备设置；没有读到（加载中、失败、未迁移）时为 null。 */
  const routeList = computed(() => (routes.data?.migrated ? routes.data.platforms : null))
  const routesUnread = computed(() =>
    routes.error ? '读取失败' : routes.data?.migrated === false ? '待迁移' : '读取中',
  )
  const domestic = computed(() =>
    groups.value.domestic.map((row) => {
      const route = routeList.value?.find((item) => item.platformKey === row.engine) ?? null
      const source = row.answerId ? answers[row.answerId] : null
      const settings = source?.data ?? null
      return {
        ...row,
        source,
        settings,
        official: source
          ? { status: settings ? answerStatus(settings) : null, error: source.error }
          : null,
        hint: maskedHint(settings?.credentialHint),
        route,
        state: domesticState({
          visible: visibleOf(row),
          route,
          unread: routeList.value ? '未设置' : routesUnread.value,
        }),
      }
    }),
  )
  const cloroState = computed(() => (cloro.data ? cloroStatus(cloro.data, pool.data) : null))
  const international = computed(() =>
    groups.value.international.map((row) => ({
      ...row,
      state: modelState({ visible: visibleOf(row), connection: cloroState.value }),
    })),
  )
  const channelList = computed(() =>
    channels.data?.migrated ? channelRows(channels.data.items) : [],
  )
  const functions = computed(() =>
    researchIds.map((id) => {
      const settings = research.data?.find((row) => row.provider === id) ?? null
      return { id, settings, status: researchStatus(settings) }
    }),
  )
  const issues = computed(() =>
    overviewIssues({
      domestic: domestic.value,
      routesError: routes.error,
      // 未执行 060 时没有开关，后端视同开启。
      apiChannelOpen:
        channels.data?.migrated === false ||
        channelList.value.some((row) => row.channel === 'api' && row.view.enabled),
      internationalVisible: international.value.some((row) => row.state.key !== 'off'),
      cloro: { status: cloroState.value, error: cloro.error },
      article: { data: articleModels.data, error: articleModels.error },
      research: { rows: research.data ? functions.value : null, error: research.error },
      channelsError: channels.error,
      visibilityError: visibility.error,
    }),
  )
  /** 关闭紧急开关的影响范围：没有在全系统关闭的平台。 */
  const closableRoutes = computed(
    () =>
      routeList.value?.filter((route) =>
        domestic.value.some((row) => row.route === route && row.state.key !== 'off'),
      ) ?? null,
  )
  return {
    domestic,
    international,
    cloroState,
    channelList,
    functions,
    issues,
    routeList,
    closableRoutes,
  }
}

const key: InjectionKey<ReturnType<typeof createModelConfigContext>> = Symbol('model-config')

export function useModelConfig() {
  const context = inject(key)
  if (!context) throw new Error('useModelConfig() 只能在模型配置布局内使用')
  return context
}
