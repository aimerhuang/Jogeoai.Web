import {
  computed,
  inject,
  onMounted,
  onUnmounted,
  provide,
  ref,
  watch,
  type InjectionKey,
} from 'vue'
import { useRouter } from 'vue-router'
import { useUserStore } from '@/stores/user'
import { useBrandStore } from '@/stores/brand'
import { useOnboardingStore } from '@/stores/onboarding'
import { onboardingApi } from '@/api/onboarding'
import { freeCheckApi } from '@/api/freeCheck'
import { clearLastFreeCheck, lastFreeCheck } from '@/utils/freeCheckStorage'
import { brandApi } from '@/api/brand'
import { ApiError, errorMessage } from '@/utils/request'
import { addQuestion, selectionKey, websiteDomain } from '@/utils/onboarding'
import { brandCreateBody, createBrandRequestIdentity, emptyBrandDraft } from '@/utils/brandCreation'
import { patchHasChanges, toForm, toPatch } from '@/views/Team/Brands/logic'
import { useCompetitorSuggestions, useQuickPrompts } from '@/composables/useOnboardingSuggestions'
import { usePlanLimit } from '@/composables/usePlanLimit'
import { useSubscriptionStore } from '@/stores/subscription'
import type { Brand, Schema } from '@/types'
import {
  canContinue as canContinueRule,
  competitorLimit,
  competitorLimitMessage,
  PROMPT_LIMIT,
  resumeStep,
} from './logic'

export type Competitor = Schema<'CompetitorWrite'>
export type OnboardingFlow = ReturnType<typeof createOnboardingFlow>
const FLOW_KEY: InjectionKey<OnboardingFlow> = Symbol('onboarding-flow')

/** 五步引导的业务逻辑；与旧工程 Onboarding.vue 的 script 保持同一语义。 */
export function createOnboardingFlow() {
  const user = useUserStore(),
    brands = useBrandStore(),
    onboarding = useOnboardingStore(),
    router = useRouter()
  const planLimit = usePlanLimit()
  const subscription = useSubscriptionStore()
  // 引导第 4 步按套餐的每品牌竞品上限限制可选数量，避免提交后才被 409 拦截。
  const competitorMax = computed(() =>
    competitorLimit(subscription.currentPlan?.limits.maxCompetitorsPerBrand),
  )
  const competitorMaxMessage = () =>
    competitorLimitMessage(competitorMax.value, subscription.currentPlan?.name)
  const step = ref<1 | 2 | 3 | 4 | 5>(1),
    ready = ref(false),
    busy = ref(false),
    error = ref('')
  const teamName = ref(''),
    brand = ref<Brand | null>(null)
  const brandDraft = ref(emptyBrandDraft())
  const brandName = computed({
    get: () => brandDraft.value.name,
    set: (name) => {
      brandDraft.value.name = name
    },
  })
  const website = computed({
    get: () => brandDraft.value.primaryDomain,
    set: (primaryDomain) => {
      brandDraft.value.primaryDomain = primaryDomain
    },
  })
  const canEdit = computed(() =>
    ['owner', 'admin', 'member'].includes(user.currentTenant?.role ?? ''),
  )
  const creationIdentity = createBrandRequestIdentity()
  let createController: AbortController | undefined
  let prefillController: AbortController | undefined
  const initialFreeCheck = lastFreeCheck()
  const selectedQuestions = ref<string[]>([]),
    customQuestion = ref('')
  const selectedCompetitors = ref<Competitor[]>([]),
    customCompetitorName = ref(''),
    customCompetitorWebsite = ref('')
  const draftSaving = ref(false)
  const contextKey = user.contextKey
  let alive = true
  let draftTimer: ReturnType<typeof setTimeout> | undefined
  let draftQueue: Promise<unknown> = Promise.resolve()
  const current = () => alive && user.contextKey === contextKey

  // 第 3/4 步推荐：同步快速接口（30 秒内），不再依赖后台品牌研究任务；结果只在内存中，刷新后按需重新请求。
  const quickPrompts = useQuickPrompts({
    brand,
    selected: () => selectedQuestions.value,
    isCurrent: current,
  })
  const competitorSuggestions = useCompetitorSuggestions({
    brand,
    selected: () => selectedCompetitors.value.map((c) => c.name),
    isCurrent: current,
  })
  function resetSuggestions() {
    quickPrompts.reset()
    competitorSuggestions.reset()
  }
  /** 进入第 3 步：尚无推荐时自动请求一次。 */
  function ensureQuickPrompts() {
    if (quickPrompts.state.value === 'idle' && !quickPrompts.items.value.length)
      void quickPrompts.start()
  }
  /** 进入第 4 步：尚无推荐时自动请求一次。 */
  function ensureCompetitors() {
    if (competitorSuggestions.state.value === 'idle' && !competitorSuggestions.items.value.length)
      void competitorSuggestions.start()
  }

  watch(
    () => user.contextKey,
    () => {
      createController?.abort()
      prefillController?.abort()
      brandDraft.value = emptyBrandDraft()
      resetSuggestions()
      clearTimeout(draftTimer)
      selectedQuestions.value = []
      selectedCompetitors.value = []
      brand.value = null
      ready.value = false
    },
    { flush: 'sync' },
  )

  const canContinue = computed(
    () =>
      canEdit.value &&
      canContinueRule(step.value, {
        ready: ready.value,
        teamName: teamName.value,
        brandName: brandName.value,
        brandDescription: brandDraft.value.description,
        website: website.value,
        selectedCount: selectedQuestions.value.length,
      }),
  )
  const questionSelected = (question: string) =>
    selectedQuestions.value.some((q) => selectionKey(q) === selectionKey(question))
  const competitorOptions = computed<Competitor[]>(() => [
    ...new Map(
      [
        ...competitorSuggestions.items.value.map((c) => ({
          name: c.name,
          domains: c.domain ? [c.domain] : [],
        })),
        ...selectedCompetitors.value,
      ].map((c) => [selectionKey(c.name), c]),
    ).values(),
  ])
  const competitorSelected = (item: Competitor) =>
    selectedCompetitors.value.some((c) => selectionKey(c.name) === selectionKey(item.name))

  async function initialize() {
    prefillController?.abort()
    ready.value = false
    error.value = ''
    try {
      // 套餐信息只用于限制竞品可选数；加载失败时退回引导上限 10，不阻塞引导。
      void subscription.ensure().catch(() => undefined)
      await onboarding.load(true)
      if (!current()) return
      const summary = onboarding.summary
      if (!summary) throw new Error('当前账号没有可用团队，请联系管理员。')
      brand.value = summary.brand
      teamName.value = summary.tenant?.tenantName || user.currentTenant?.tenantName || ''
      brandDraft.value = {
        name: brand.value?.name ?? '',
        description: brand.value?.description ?? '',
        primaryDomain: brand.value?.primaryDomain ? `https://${brand.value.primaryDomain}` : '',
        aliases: brand.value?.aliases.join(', ') ?? '',
      }
      const draft = summary.progress?.draft
      selectedQuestions.value = draft?.prompts.map((p) => p.content) ?? []
      selectedCompetitors.value = draft?.competitors ?? []
      // A persisted draft (even intentionally empty) or an existing brand belongs to this workspace.
      const last = summary.required && !summary.brand && !draft ? initialFreeCheck : null
      if (last) {
        const controller = new AbortController()
        prefillController = controller
        // An expired link or an unavailable report must still allow a fresh, manual onboarding.
        const result = await freeCheckApi
          .get(last.token, controller.signal)
          .catch((error: unknown) => {
            if (error instanceof ApiError && (error.status === 404 || error.status === 410))
              clearLastFreeCheck(last.token)
            return null
          })
        if (!current() || controller.signal.aborted) return
        if (result) {
          brandName.value = result.brandName
          selectedCompetitors.value = [{ name: result.competitorName, domains: [] }]
          selectedQuestions.value = [...result.prompts]
        }
      }
      step.value = resumeStep(summary, selectedQuestions.value.length)
      ready.value = true
      if (step.value === 3) ensureQuickPrompts()
      else if (step.value === 4) ensureCompetitors()
    } catch (failure) {
      if (current()) error.value = errorMessage(failure)
    }
  }

  function draftBody(targetStep: number = step.value): Schema<'OnboardingDraftWrite'> {
    return {
      currentStep: targetStep === 4 ? 'select_competitors' : 'select_prompts',
      prompts: selectedQuestions.value.map((content) => ({
        content,
        locale: brand.value?.defaultLocale || 'zh-CN',
      })),
      competitors: structuredClone(
        selectedCompetitors.value.map((c) => ({
          name: c.name,
          domains: [...(c.domains ?? [])],
          aliases: [...(c.aliases ?? [])],
        })),
      ),
      // 引导不再创建品牌研究任务；旧草稿中的任务 ID 随下一次保存清空。
      researchJobId: null,
    }
  }
  function persist(targetStep: number = step.value) {
    clearTimeout(draftTimer)
    if (!brand.value || !current()) return Promise.resolve()
    const siteId = brand.value.siteId,
      body = draftBody(targetStep)
    draftSaving.value = true
    const task = draftQueue
      .catch(() => {})
      .then(async () => {
        if (current()) await onboardingApi.saveDraft(siteId, body)
      })
    draftQueue = task
    void task
      .finally(() => {
        if (current() && draftQueue === task) draftSaving.value = false
      })
      .catch(() => {})
    return task
  }
  watch(
    [selectedQuestions, selectedCompetitors],
    () => {
      if (!ready.value || !current() || step.value < 3 || step.value > 4) return
      clearTimeout(draftTimer)
      draftTimer = setTimeout(() => {
        void persist().catch((failure) => {
          if (current()) error.value = `保存失败：${errorMessage(failure)}`
        })
      }, 400)
    },
    { deep: true, flush: 'sync' },
  )

  function toggleQuestion(question: string) {
    error.value = ''
    if (questionSelected(question))
      selectedQuestions.value = selectedQuestions.value.filter(
        (p) => selectionKey(p) !== selectionKey(question),
      )
    else {
      try {
        selectedQuestions.value = addQuestion(selectedQuestions.value, question, PROMPT_LIMIT)
      } catch (failure) {
        error.value = errorMessage(failure)
      }
    }
  }
  function addCustomQuestion() {
    try {
      selectedQuestions.value = addQuestion(
        selectedQuestions.value,
        customQuestion.value,
        PROMPT_LIMIT,
      )
      customQuestion.value = ''
      error.value = ''
    } catch (failure) {
      error.value = errorMessage(failure)
    }
  }
  /** 批量加入（核心词拓展、批量导入）：按顺序加入，跳过已选，满 5 条后停止；返回实际加入条数。 */
  function addQuestions(questions: string[]) {
    error.value = ''
    let next = selectedQuestions.value
    let added = 0
    let full = false
    for (const question of questions) {
      if (next.some((q) => selectionKey(q) === selectionKey(question)) || !question.trim()) continue
      if (next.length >= PROMPT_LIMIT) {
        full = true
        break
      }
      next = [...next, question.trim()]
      added++
    }
    selectedQuestions.value = next
    if (full) error.value = `最多选择 ${PROMPT_LIMIT} 个监控提问，已加入 ${added} 条`
    return added
  }
  function toggleCompetitor(item: Competitor) {
    if (competitorSelected(item))
      selectedCompetitors.value = selectedCompetitors.value.filter(
        (c) => selectionKey(c.name) !== selectionKey(item.name),
      )
    else if (selectedCompetitors.value.length < competitorMax.value)
      selectedCompetitors.value = [...selectedCompetitors.value, item]
    else error.value = competitorMaxMessage()
  }
  function addCustomCompetitor() {
    try {
      const name = customCompetitorName.value.trim()
      if (!name) return
      if (selectedCompetitors.value.length >= competitorMax.value)
        throw new Error(competitorMaxMessage())
      if (selectedCompetitors.value.some((c) => selectionKey(c.name) === selectionKey(name)))
        throw new Error('这个竞品已经选中')
      const domains = customCompetitorWebsite.value.trim()
        ? [websiteDomain(customCompetitorWebsite.value)]
        : []
      selectedCompetitors.value = [...selectedCompetitors.value, { name, domains }]
      customCompetitorName.value = ''
      customCompetitorWebsite.value = ''
      error.value = ''
    } catch (failure) {
      error.value = errorMessage(failure)
    }
  }

  async function previous() {
    if (busy.value || step.value <= 1) return
    error.value = ''
    busy.value = true
    try {
      if (step.value >= 3) await persist(step.value - 1)
      if (current()) step.value = (step.value - 1) as typeof step.value
    } catch (failure) {
      if (current()) error.value = errorMessage(failure)
    } finally {
      if (current()) busy.value = false
    }
  }
  /** 左栏步骤导航：只允许回到已到达的步骤；第 5 步已完成创建，不再允许回退（与旧工程一致，旧工程第 5 步没有「上一步」）。 */
  function goTo(target: number) {
    if (busy.value || step.value >= 5 || target >= step.value || target < 1) return
    void (async () => {
      error.value = ''
      busy.value = true
      try {
        if (step.value >= 3) await persist(target)
        if (current()) step.value = target as typeof step.value
      } catch (failure) {
        if (current()) error.value = errorMessage(failure)
      } finally {
        if (current()) busy.value = false
      }
    })()
  }
  async function next() {
    if (busy.value || !canContinue.value || !canEdit.value) return
    busy.value = true
    error.value = ''
    try {
      if (step.value === 1) {
        await onboardingApi.team(teamName.value.trim())
        if (!current()) return
        user.renameCurrentTenant(teamName.value.trim())
        step.value = 2
      } else if (step.value === 2) {
        const body = brandCreateBody(brandDraft.value)
        const patch = brand.value
          ? toPatch({ ...toForm(brand.value), ...brandDraft.value }, brand.value)
          : null
        const changed = !!patch && patchHasChanges(patch)
        let saved = brand.value
        if (!saved) {
          createController = new AbortController()
          saved = await brandApi.create(
            { ...body, creationRequestId: creationIdentity(body) },
            createController.signal,
          )
        } else if (changed && patch) saved = await brandApi.update(saved.siteId, patch)
        if (!current()) return
        brand.value = saved
        brands.addBrand(brand.value)
        void subscription.refresh()
        if (changed) {
          resetSuggestions()
          selectedQuestions.value = []
          selectedCompetitors.value = []
        }
        step.value = 3
        // 先发推荐请求，再保存草稿，缩短用户等待。
        ensureQuickPrompts()
        await persist()
      } else if (step.value === 3) {
        await persist(4)
        if (current()) {
          step.value = 4
          ensureCompetitors()
        }
      } else if (step.value === 4 && brand.value) {
        clearTimeout(draftTimer)
        await draftQueue.catch(() => {})
        if (!current()) return
        const result = await onboardingApi.complete(brand.value.siteId, draftBody())
        if (!current()) return
        if (initialFreeCheck) clearLastFreeCheck(initialFreeCheck.token)
        resetSuggestions()
        brand.value = result.brand
        brands.addBrand(result.brand)
        await onboarding.load(true)
        if (current()) step.value = 5
      } else if (step.value === 5) {
        await onboarding.load(true)
        await router.replace('/overview')
      }
    } catch (failure) {
      if (!current()) return
      // 品牌创建（第 2 步）与引导完成写入竞品 / 提问（第 4 步）受套餐上限校验。
      // 引导未完成时路由守卫会把其他页面拉回引导，「升级套餐」跳转不可用，所以只做内联提示。
      const limited = planLimit.message(failure)
      error.value = limited ?? errorMessage(failure)
    } finally {
      if (current()) busy.value = false
    }
  }
  async function logout() {
    if (busy.value) return
    busy.value = true
    try {
      await user.logout()
      await router.replace('/login')
    } catch (failure) {
      if (current()) error.value = errorMessage(failure)
    } finally {
      if (current()) busy.value = false
    }
  }
  onMounted(initialize)
  onUnmounted(() => {
    alive = false
    createController?.abort()
    prefillController?.abort()
    quickPrompts.stop()
    competitorSuggestions.stop()
    clearTimeout(draftTimer)
  })

  const flow = {
    user,
    step,
    ready,
    busy,
    error,
    teamName,
    brandName,
    brandDraft,
    canEdit,
    website,
    brand,
    selectedQuestions,
    customQuestion,
    selectedCompetitors,
    competitorMax,
    customCompetitorName,
    customCompetitorWebsite,
    draftSaving,
    quickPrompts,
    competitorSuggestions,
    canContinue,
    questionSelected,
    addQuestions,
    competitorOptions,
    competitorSelected,
    toggleQuestion,
    addCustomQuestion,
    toggleCompetitor,
    addCustomCompetitor,
    previous,
    goTo,
    next,
    logout,
    initialize,
  }
  provide(FLOW_KEY, flow)
  return flow
}

export function useOnboardingFlow(): OnboardingFlow {
  const flow = inject(FLOW_KEY)
  if (!flow) throw new Error('useOnboardingFlow 必须在引导页内使用')
  return flow
}
