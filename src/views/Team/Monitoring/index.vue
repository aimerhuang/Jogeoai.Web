<script setup lang="ts">
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { matrixSummary } from '../monitoringMatrix'
import EstimateBar from './components/EstimateBar.vue'
import ModelCardGrid from './components/ModelCardGrid.vue'
import ScheduleSettings from './components/ScheduleSettings.vue'
import SubjectToolbar from './components/SubjectToolbar.vue'
import { TEAM_MONITORING_TEXT } from './logic'
import { useMonitoringConfigPage } from './useMonitoringConfigPage'

/**
 * 大模型监控配置：每个品牌单独配置。顶栏选择品牌（?siteId=，没有时打开当前品牌）→ ① 模型卡片 → ② 监测设置（三档统一频率）
 * → ③ 吸底预计消耗；团队没有品牌时显示空状态。草稿是 MonitoringMatrix。
 */
const page = useMonitoringConfigPage()
const {
  config,
  catalog,
  view,
  subjectPending,
  noBrands,
  currentBrand,
  brandTimeZone,
  brandTargets,
  brandEditor,
  baseline,
  draft,
  canEdit,
  dirty,
  canSave,
  saving,
  saveHint,
  editorLoading,
  editorError,
  frequency,
  discardOpen,
} = page
const { globalFrequency, mixed: frequencyMixed } = frequency

const summary = computed(() => matrixSummary(draft.value, null))
const mixedNote = computed(() =>
  frequencyMixed.value
    ? canEdit.value
      ? TEAM_MONITORING_TEXT.frequencyMixed
      : TEAM_MONITORING_TEXT.frequencyMixedReadonly
    : '',
)
const hasApp = computed(() => draft.value.some((row) => row.channel === 'app'))
const hasWeb = computed(() => draft.value.some((row) => row.channel === 'web'))
/** 手机 App 与网页端行的「基础 X 积分/次」：取最近一次预估的单价（与草稿无关）；还没有预估（只读、未选任何项）时不显示。 */
const unitPrice = computed(() => {
  const value = Number(brandEditor.estimate.value?.unitPrice)
  return Number.isFinite(value) && value > 0 ? value : null
})
const zone = computed(() => brandTimeZone.value ?? '品牌时区')
function retryEditor() {
  if (catalog.error.value) void catalog.reload()
  if (brandTargets.error.value) void brandTargets.reload()
}
</script>

<template>
  <div class="mx-auto max-w-[1200px] space-y-5">
    <!-- 加载中 -->
    <div v-if="config.loading.value && !view" class="space-y-4" aria-busy="true">
      <Skeleton class="h-14 w-full rounded-xl" />
      <Skeleton class="h-56 w-full rounded-xl" />
      <Skeleton class="h-40 w-full rounded-xl" />
    </div>

    <!-- 加载失败：只显示错误，不显示假数据 -->
    <div
      v-else-if="!view"
      class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
      role="alert"
    >
      <span>大模型监控配置加载失败：{{ config.error.value || '未知错误' }}</span>
      <Button variant="outline" size="sm" @click="config.reload">重试</Button>
    </div>

    <!-- 团队还没有品牌 -->
    <section
      v-else-if="noBrands"
      class="rounded-xl border border-dashed bg-card px-6 py-10 text-center"
    >
      <h3 class="text-sm font-semibold">团队还没有品牌</h3>
      <Button as-child variant="outline" size="sm" class="mt-3">
        <RouterLink to="/team/brands">前往品牌管理</RouterLink>
      </Button>
    </section>

    <template v-else>
      <SubjectToolbar
        :brand="currentBrand"
        :brands="view.brands"
        :dirty="dirty"
        :can-edit="canEdit && !subjectPending"
        :can-save="canSave"
        :saving="saving"
        :save-hint="saveHint"
        @select="page.selectSubject"
        @save="page.save"
        @cancel="page.cancel"
      />

      <!-- 目录或品牌目标加载失败：不能编辑 -->
      <div
        v-if="editorError"
        class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
        role="alert"
      >
        <span>监控配置加载失败：{{ editorError }}，暂时无法编辑。</span>
        <Button variant="outline" size="sm" @click="retryEditor">重试</Button>
      </div>
      <div v-else-if="editorLoading || subjectPending" class="space-y-4" aria-busy="true">
        <Skeleton class="h-64 w-full rounded-xl" />
        <Skeleton class="h-40 w-full rounded-xl" />
      </div>
      <template v-else>
        <ModelCardGrid
          :model-value="draft"
          :baseline="baseline"
          :frequency="globalFrequency"
          :readonly="!canEdit"
          :unit-price="unitPrice"
          @update:model-value="frequency.edit"
        />
        <ScheduleSettings
          :frequency="globalFrequency"
          :readonly="!canEdit || saving"
          :zone="zone"
          :has-app="hasApp"
          :has-web="hasWeb"
          :mixed-note="mixedNote"
          @update:frequency="frequency.setGlobalFrequency"
        />

        <!-- ③ 预计消耗（吸底） -->
        <EstimateBar
          :readonly="!canEdit"
          :summary="summary"
          :frequency="globalFrequency"
          :estimate="brandEditor.currentEstimate.value"
          :loading="brandEditor.estimateLoading.value"
          :failed="brandEditor.estimateFailed.value"
          @retry="brandEditor.retryEstimate"
        />
      </template>
    </template>

    <!-- 未保存修改确认（切换品牌 / 离开页面） -->
    <ConfirmDialog
      :open="discardOpen"
      :title="TEAM_MONITORING_TEXT.discardTitle"
      :description="TEAM_MONITORING_TEXT.discardDescription"
      confirm-text="放弃修改"
      destructive
      @update:open="!$event && page.answerDiscard(false)"
      @confirm="page.answerDiscard(true)"
    />
  </div>
</template>
