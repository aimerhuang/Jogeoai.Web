<script setup lang="ts">
import { buildWindows } from '@/views/Insights/logic'
import { computed, ref, shallowRef, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { ArrowLeft, Copy, Inbox } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import ModelMark from '@/components/common/ModelMark.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { loadEngineOptions, loadTagOptions, type Option } from '@/composables/analyticsOptions'
import { useResource } from '@/composables/useResource'
import { useBrandStore } from '@/stores/brand'
import { copyText } from '@/utils/answer'
import { resolveModelName } from '@/utils/modelName'
import { errorMessage } from '@/utils/request'
import AnswerBody from './components/AnswerBody.vue'
import AnswerFilters from './components/AnswerFilters.vue'
import AnswerHeader from './components/AnswerHeader.vue'
import AnswerScreenshot from './components/AnswerScreenshot.vue'
import AnswerListItem from './components/AnswerListItem.vue'
import AnswerPager from './components/AnswerPager.vue'
import BrandMetricsRow from './components/BrandMetricsRow.vue'
import SearchSources from './components/SearchSources.vue'
import TaskStatusBar from './components/TaskStatusBar.vue'
import {
  answerDisplayText,
  type AnswerFilters as Filters,
} from './logic'
import { useAnswerDetail } from './useAnswerDetail'
import { useAnswerList } from './useAnswerList'
import { usePromptGroupLabels } from './usePromptGroupLabels'
import {
  buildTaskStatusParams,
  newAnswerCount,
  taskStatusScopeKey,
  useTaskStatus,
} from './useTaskStatus'
import { useTodayCollection } from './useTodayCollection'

// 顶部栏标题与说明由 AppShell 按路由 meta 渲染；本页是一张卡片：顶部筛选栏（右上角为采集状态）+ 左列表 / 右详情。
const brand = useBrandStore()
const list = useAnswerList()
const { filters, selectedCheckId, items } = list
const detail = useAnswerDetail({
  contextKey: list.contextKey,
  checkId: selectedCheckId,
  snapshotToken: list.snapshotToken,
  filters,
  onExpired: list.recover,
})
const groups = usePromptGroupLabels(list.contextKey)
// 今日采集结论（collection-coverage）：任务透视空闲时才复查，空闲时决定状态条显示哪一枚结论标签；未返回时保留实时三项。
const todayCollection = useTodayCollection({
  contextKey: list.contextKey,
  siteId: () => brand.currentBrandId,
})
// 采集状态：与列表同一组来源筛选；预设窗口在每次请求时按当时时刻计算，已完成数随新回答增长（只用于「新回答」条数）。
const taskStatus = useTaskStatus({
  contextKey: list.contextKey,
  siteId: () => brand.currentBrandId,
  scopeKey: () => taskStatusScopeKey(filters.value, brand.currentBrand?.timeZone),
  params: () =>
    buildTaskStatusParams(
      filters.value,
      buildWindows(filters.value.range, brand.currentBrand?.timeZone).current,
    ),
  onData: (counts, requestedAt) => {
    list.observeCompleted(counts.completed, requestedAt)
    todayCollection.observe(counts.active)
  },
})
// 列表首页按新快照加载后建立「新回答」基线：筛选或品牌切换时任务透视已与列表同时请求，直接用那一份（或等它返回）；
// 点击刷新、快照重建或仅列表筛选变化时没有这样的结果，才补请求一次。
watch(list.freshLoads, () =>
  taskStatus.settleBaseline(list.baselineSince(), (sample) =>
    list.observeCompleted(sample.counts.completed, sample.requestedAt),
  ),
)
const newAnswers = computed(() =>
  newAnswerCount(taskStatus.data.value?.completed, list.completedBaseline.value),
)
// 状态条的刷新按钮：重新加载列表，并立即复查当天主时隙是否因积分不足被跳过（补充积分后用）。
function refreshAll() {
  list.reloadFresh()
  todayCollection.recheck()
}
// 模型与标签选项按品牌加载；失败只影响对应控件。
const engines = useResource(() => list.contextKey() ? `${list.contextKey()}:${JSON.stringify(filters.value.range)}` : '', (signal) =>
  loadEngineOptions(brand.currentBrandId, signal, buildWindows(filters.value.range, brand.currentBrand?.timeZone).current),
)
const tags = useResource(list.contextKey, (signal) => loadTagOptions(brand.currentBrandId, signal))
// 改日期会重新加载模型选项：加载期间沿用上一份，模型控件不因重新加载而禁用（换品牌时整页重建，不会串品牌）。
const engineOptions = shallowRef<Option[]>()
watch(engines.data, (options) => {
  if (options) engineOptions.value = options
})
const engineSource = computed(() => ({
  data: engineOptions.value,
  loading: engines.loading.value && !engineOptions.value,
  error: engines.error.value,
}))
const tagSource = computed(() => ({
  data: tags.data.value,
  loading: tags.loading.value,
  error: tags.error.value,
}))

const timeZone = computed(() => brand.currentBrand?.timeZone)
const brandName = computed(() => brand.currentBrand?.name ?? '本品牌')
const record = computed(() => detail.data.value ?? null)
const answerText = computed(() => answerDisplayText(record.value?.answer))
const groupName = computed(() => groups.groupName(record.value?.promptId))
const modelName = computed(() => (record.value ? resolveModelName(record.value.engine) : ''))

// 用户改任何筛选都丢弃口碑页带来的快照令牌（新筛选建立新快照）；改所选模型同时清掉报表带来的模型范围与平台的 provider / captureMode。
function setFilters(next: Filters) {
  const rangeChanged = JSON.stringify(next.range) !== JSON.stringify(filters.value.range)
  filters.value = {
    ...next, snapshotToken: '', parentSnapshotToken: undefined,
    ...(rangeChanged && { windowStart: undefined, windowEnd: undefined }),
  }
}
function setEngines(engines: string[]) {
  setFilters({ ...filters.value, engines, reportEngines: undefined, provider: '', captureMode: '' })
}

// 窄屏：列表与详情二选一；点选记录进入详情，「返回列表」或改筛选回到列表。
const narrow = useMediaQuery('(max-width: 1099px)')
const showingDetail = ref(selectedCheckId.value !== '')
function select(checkId: string) {
  list.select(checkId)
  showingDetail.value = true
}
watch(
  () => JSON.stringify(filters.value),
  () => {
    showingDetail.value = false
  },
)

async function copyAnswer() {
  const text = answerText.value
  if (!text) return
  try {
    await copyText(text)
    toast('回答已复制')
  } catch (failure) {
    toast.error(errorMessage(failure))
  }
}
</script>

<template>
  <p
    v-if="!brand.currentBrandId"
    class="mx-auto max-w-[1400px] rounded-xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground"
  >
    请先在左侧选择一个品牌。
  </p>

  <!-- 整页固定为视口高度的一张卡片：筛选栏换行时由下方的列表 / 详情让出高度，不把页面撑出滚动条。 -->
  <div
    v-else
    class="mx-auto flex h-[calc(100vh-6rem)] min-h-[560px] max-w-[1400px] flex-col overflow-hidden rounded-xl border bg-card"
  >
    <!-- 顶部：全部筛选；采集状态固定在右上角（窄屏排在筛选上方靠右）。窄屏查看详情时收起。 -->
    <header
      v-if="!narrow || !showingDetail"
      class="flex shrink-0 flex-col-reverse gap-2 border-b px-3 py-2.5 xl:flex-row xl:items-start xl:gap-3"
    >
      <AnswerFilters
        class="min-w-0 flex-1"
        :filters="filters"
        :engines="engineSource"
        :tags="tagSource"
        :time-zone="timeZone"
        @update:filters="setFilters"
        @update:engines="setEngines"
      />
      <TaskStatusBar
        class="self-end xl:self-auto"
        :status="taskStatus.data.value"
        :error="taskStatus.error.value"
        :conclusion="todayCollection.conclusion.value"
        :new-answers="newAnswers"
        :refreshing="list.loading.value"
        @refresh="refreshAll"
      />
    </header>

    <div class="flex min-h-0 flex-1">
      <!-- 左栏：列表 + 分页 -->
      <aside
        v-if="!narrow || !showingDetail"
        class="flex min-h-0 shrink-0 flex-col"
        :class="narrow ? 'w-full' : 'w-[340px] border-r'"
        aria-label="回答列表"
      >
        <div class="min-h-0 flex-1 overflow-y-auto">
          <div v-if="list.loading.value && !items.length" class="space-y-3 p-3" aria-busy="true">
            <Skeleton v-for="n in 6" :key="n" class="h-16 w-full rounded-lg" />
          </div>
          <div
            v-else-if="list.error.value"
            class="m-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-4 text-center text-sm text-rose-700"
          >
            <p>{{ list.error.value }}</p>
            <Button variant="outline" size="sm" class="mt-2" @click="list.retry">重试</Button>
          </div>
          <p
            v-else-if="list.empty.value"
            class="px-4 py-10 text-center text-sm text-muted-foreground"
          >
            当前筛选下没有回答记录
          </p>
          <ul v-else class="divide-y" :aria-busy="list.loading.value">
            <li v-for="item in items" :key="item.checkId">
              <AnswerListItem
                :item="item"
                :selected="item.checkId === selectedCheckId"
                :time-zone="timeZone"
                @select="select"
              />
            </li>
          </ul>
        </div>
        <AnswerPager
          :page-index="list.pageIndex.value"
          :total-count="list.totalCount.value"
          :has-next="list.hasNext.value"
          :loading="list.loading.value"
          @prev="list.prev"
          @next="list.next"
        />
      </aside>

      <!-- 右栏：详情 -->
      <section
        v-if="!narrow || showingDetail"
        class="min-w-0 flex-1 overflow-y-auto"
        aria-label="回答详情"
      >
        <div v-if="narrow" class="sticky top-0 z-10 border-b bg-card/95 px-3 py-2 backdrop-blur">
          <Button variant="ghost" size="sm" @click="showingDetail = false">
            <ArrowLeft />
            返回列表
          </Button>
        </div>
        <div class="mx-auto max-w-3xl space-y-4 px-5 py-5">
          <div
            v-if="!selectedCheckId"
            class="flex flex-col items-center justify-center gap-2 py-24 text-sm text-muted-foreground"
          >
            <Inbox class="size-8 opacity-50" aria-hidden="true" />
            <p>{{ list.empty.value ? '当前筛选下没有回答记录' : '选择左侧记录查看回答详情' }}</p>
          </div>

          <div
            v-else-if="detail.error.value"
            class="rounded-xl border px-4 py-8 text-center text-sm"
            :class="
              detail.notFound.value
                ? 'text-muted-foreground'
                : 'border-rose-200 bg-rose-50 text-rose-700'
            "
          >
            <p>{{ detail.notFound.value ? '记录不存在或无权访问' : detail.error.value }}</p>
            <Button
              v-if="!detail.notFound.value"
              variant="outline"
              size="sm"
              class="mt-3"
              @click="detail.reload"
            >
              重试
            </Button>
          </div>

          <div v-else-if="!record" class="space-y-4" aria-busy="true">
            <Skeleton class="h-7 w-3/4 rounded-md" />
            <Skeleton class="h-4 w-1/3 rounded-md" />
            <Skeleton class="h-12 w-full rounded-lg" />
            <div class="flex justify-end"><Skeleton class="h-16 w-2/3 rounded-xl" /></div>
            <Skeleton class="h-72 w-full rounded-xl" />
          </div>

          <template v-else>
            <p
              v-if="record.matchesListFilters === false"
              class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
              role="status"
            >
              此记录不在当前筛选结果中
            </p>
            <AnswerHeader :detail="record" :group-name="groupName" :time-zone="timeZone" />
            <!-- 采集失败：不显示指标与正文，只显示失败说明（AnswerBody）。 -->
            <BrandMetricsRow
              v-if="record.status !== 'failed'"
              :brand-name="brandName"
              :detail="record"
              :mentions="detail.mentions.value"
            />
            <!-- 用户提问气泡 -->
            <div class="flex justify-end">
              <div
                class="max-w-[85%] rounded-xl bg-primary px-4 py-2.5 text-sm leading-6 break-words whitespace-pre-wrap text-primary-foreground"
              >
                {{ record.promptSnapshot }}
              </div>
            </div>
            <!-- 模型回答 -->
            <div>
              <div class="mb-2 flex items-center gap-2">
                <ModelMark :engine="record.engine" size="md" />
                <span class="text-sm font-medium">{{ modelName }}</span>
                <Button
                  v-if="answerText"
                  variant="ghost"
                  size="sm"
                  class="ml-auto"
                  @click="copyAnswer"
                >
                  <Copy />
                  复制
                </Button>
              </div>
              <div class="rounded-xl border bg-muted/30">
                <SearchSources
                  v-if="record.status === 'succeeded'"
                  :queries="record.webQueries"
                  :query-availability="record.queryAvailability"
                  :citations="record.citations"
                  :app="record.app"
                  :unlinked="record.sourcesWithoutUrl"
                  :web-total="record.webCitationsTotal"
                  :citation-availability="record.resultQuality?.citations?.availability"
                />
                <AnswerBody :detail="record" :highlights="detail.highlights.value" />
              </div>
            </div>
            <!-- 回答长截图：在模型回答下方直接显示缩略图，点击查看完整大图；只在采集成功且有截图时出现。 -->
            <AnswerScreenshot
              :site-id="brand.currentBrandId"
              :check-id="record.checkId"
              :status="record.status"
              :screenshot="record.screenshot"
            />
          </template>
        </div>
      </section>
    </div>
  </div>
</template>
