<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { CircleAlert, DatabaseZap, RefreshCw } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import PlatformCompare from './components/PlatformCompare.vue'
import QuestionRanking from './components/QuestionRanking.vue'
import ReputationFilters from './components/ReputationFilters.vue'
import ReputationHeatmap from './components/ReputationHeatmap.vue'
import ReputationKpis from './components/ReputationKpis.vue'
import SentimentFactors from './components/SentimentFactors.vue'
import SentimentTrend from './components/SentimentTrend.vue'
import { modelGroupOf } from '@/utils/modelGroup'
import { resolveModelName } from '@/utils/modelName'
import {
  platformLabels,
  platformOptions,
  toAnswerQuery,
  toCount,
  type DrillSource,
} from './logic'
import { useReputation } from './useReputation'

// 顶部栏标题「品牌口碑」与说明由 AppShell 按路由 meta 渲染。
const router = useRouter()
const reputation = useReputation()
const { filters, data, loading, error, failure, prompts, targets } = reputation

const summary = computed(() => data.value?.summary ?? null)
const promptSource = computed(() => ({
  data: prompts.data.value,
  loading: prompts.loading.value,
  error: prompts.error.value,
}))

// 平台（卡片、热力图列、分线的单位）= 已启用目标 ∪ 响应中的平台；显示名同一模型多条时按采集方式加后缀。
const platforms = computed(() => {
  const observed = summary.value
    ? [...summary.value.platforms, ...summary.value.platformsWithoutData]
    : []
  return platformOptions(targets.data.value ?? [], observed)
})
const labels = computed(() => platformLabels(platforms.value))
// 模型筛选的选项：平台按模型合并，每个模型只出现一次；所选但不在其中的模型由模型控件补上。
const engineSource = computed(() => {
  const seen = new Map<
    string,
    { value: string; label: string; group: ReturnType<typeof modelGroupOf> }
  >()
  for (const item of platforms.value)
    if (!seen.has(item.engine))
      seen.set(item.engine, {
        value: item.engine,
        label: resolveModelName(item.engine, item.displayName),
        group: modelGroupOf(item.engine, item.provider),
      })
  return {
    data: targets.data.value || summary.value ? [...seen.values()] : undefined,
    loading: targets.loading.value && !targets.data.value,
    error: targets.error.value,
  }
})

const noEligible = computed(
  () => !!summary.value && toCount(summary.value.metrics.eligibleAnswers) === 0,
)

function formatTime(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: reputation.timeZone() || undefined,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}
const notices = computed(() => {
  const current = summary.value
  if (!current) return []
  const list: { tone: 'info' | 'warn'; text: string }[] = []
  const analysisPending = toCount(current.meta.analysisPendingChecks)
  const analysisFailed = toCount(current.meta.analysisFailedChecks)
  if (analysisPending || analysisFailed)
    list.push({
      tone: 'info',
      text: `另有 ${analysisPending} 条回答的提及分析尚未完成${analysisFailed ? `、${analysisFailed} 条分析失败` : ''}，不属于有效回答，未计入口碑。`,
    })
  return list
})

function drill(source: DrillSource) {
  const current = data.value
  if (!current) return
  void router.push({
    name: 'ModelAnswer',
    query: toAnswerQuery(source, {
      dates: current.dates,
      insight: filters.value.insight,
      timeZone: reputation.timeZone(),
      promptIds: filters.value.promptIds,
      engines: filters.value.engines,
      snapshotToken: current.summary.meta.snapshotToken,
      expiresAt: current.summary.meta.expiresAt,
    }),
  })
}
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <p v-if="filters.insight" class="text-xs text-muted-foreground">
      来自可见度分析<span v-if="filters.insight.engines.length">
        · 模型 {{ filters.insight.engines.join('、') }}</span
      ><span v-if="filters.insight.tags.length"> · 标签 {{ filters.insight.tags.join('、') }}</span
      >。修改筛选后按新的报表范围查询。
    </p>
    <ReputationFilters
      :filters="filters"
      @update:filters="filters = { ...$event, insight: undefined }"
      :prompts="promptSource"
      :engines="engineSource"
      :time-zone="reputation.timeZone()"
    >
      <template #actions>
        <!-- 截至时间在宽屏常驻；窄一些时筛选条放不下，改由刷新按钮的悬停提示承载，避免单独折成一行。 -->
        <span
          v-if="summary"
          class="hidden text-xs text-muted-foreground tabular-nums min-[1360px]:inline"
        >
          数据截至 {{ formatTime(summary.meta.dataCutoff) }}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="刷新"
          :title="summary ? `数据截至 ${formatTime(summary.meta.dataCutoff)}` : undefined"
          :disabled="loading"
          @click="reputation.reload"
        >
          <RefreshCw :class="{ 'animate-spin': loading }" />
        </Button>
      </template>
    </ReputationFilters>

    <!-- 口碑迁移 038 未部署：说明状态，不弹错误、不自动重试。 -->
    <section
      v-if="failure === 'not_migrated' || failure === 'unsupported'"
      class="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-card px-6 py-14 text-center"
    >
      <DatabaseZap class="size-8 text-muted-foreground" aria-hidden="true" />
      <h2 class="text-base font-semibold">口碑数据尚未启用</h2>
      <p class="max-w-lg text-sm text-muted-foreground">
        {{
          failure === 'not_migrated'
            ? '当前环境尚未部署口碑数据结构，情感判定与口碑统计暂不可用。部署完成后刷新即可查看。'
            : '当前连接的后端版本没有口碑接口，请升级 API 后再查看。'
        }}
      </p>
      <Button variant="outline" size="sm" @click="reputation.reload">重新检查</Button>
    </section>

    <div
      v-else-if="error"
      class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-6 text-center text-sm text-rose-700"
      role="alert"
    >
      <p>{{ error }}</p>
      <Button variant="outline" size="sm" class="mt-3" @click="reputation.reload">重试</Button>
    </div>

    <template v-else-if="loading && !summary">
      <Skeleton class="h-32 w-full rounded-xl" aria-busy="true" />
      <div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Skeleton class="h-88 rounded-xl lg:col-span-2" />
        <Skeleton class="h-88 rounded-xl" />
      </div>
      <Skeleton class="h-48 w-full rounded-xl" />
    </template>

    <template v-else-if="summary">
      <div
        v-if="notices.length"
        class="flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
        :class="
          notices.some((notice) => notice.tone === 'warn')
            ? 'border-amber-200 bg-amber-50 text-amber-800'
            : 'bg-muted/60 text-foreground/80'
        "
        role="status"
      >
        <CircleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <ul class="space-y-1">
          <li v-for="notice in notices" :key="notice.text">{{ notice.text }}</li>
        </ul>
      </div>

      <section
        v-if="noEligible"
        class="rounded-xl border border-dashed bg-card px-4 py-14 text-center text-sm text-muted-foreground"
      >
        所选范围与筛选下没有有效回答（采集成功、回答非空且提及分析已完成），暂无口碑数据。
      </section>

      <template v-else>
        <ReputationKpis :summary="summary" @drill="drill" />
        <!-- 与概览「品牌趋势 + 竞品排行」同构：趋势占两栏，问题排名占一栏并与趋势卡等高（列表在卡内滚动）。 -->
        <div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <SentimentTrend
            class="lg:col-span-2"
            :summary="summary"
            :labels="labels"
            @drill="drill"
          />
          <div class="relative min-w-0 lg:min-h-88">
            <QuestionRanking class="lg:absolute lg:inset-0" :summary="summary" @drill="drill" />
          </div>
        </div>

        <PlatformCompare :summary="summary" :labels="labels" @drill="drill" />

        <ReputationHeatmap :summary="summary" :labels="labels" @drill="drill" />
        <SentimentFactors :groups="summary.termGroups" @drill="drill" />
      </template>
    </template>
  </div>
</template>
