<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import { CircleCheck, CircleDashed, CircleMinus, CircleX, Loader2 } from 'lucide-vue-next'
import { tagClass, type TagTone } from '@/components/common/tag'
import { cn } from '@/lib/utils'
import {
  formatDuration,
  isExpectedSkip,
  orderedStages,
  overallStatus,
  stageStatusLabel,
  stageElapsedMs,
  stageReason,
  stageSummary,
  stageTitle,
  type StudioGeneration,
  type StudioStageStatus,
} from '../logic'

/** 左栏「写作流程」：六阶段按接口 stage key 显示文案、状态图标、耗时（进行中实时计时）与跳过/失败原因。 */
const props = defineProps<{
  generation: StudioGeneration | null
  engineCount?: number | string | null
  loading: boolean
}>()

const stages = computed(() => orderedStages(props.generation?.stages))
const overall = computed(() => overallStatus(props.generation?.status))
const running = computed(() => stages.value.some((stage) => stage.status === 'running'))

// 进行中阶段每秒刷新耗时；没有进行中阶段时停止计时器。
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
watch(
  running,
  (value) => {
    clearInterval(timer)
    timer = undefined
    if (value)
      timer = setInterval(() => {
        now.value = Date.now()
      }, 1000)
  },
  { immediate: true },
)
onScopeDispose(() => clearInterval(timer))

const ICONS: Record<StudioStageStatus, typeof CircleCheck> = {
  pending: CircleDashed,
  running: Loader2,
  succeeded: CircleCheck,
  skipped: CircleMinus,
  failed: CircleX,
}
const ICON_CLASS: Record<StudioStageStatus, string> = {
  pending: 'text-muted-foreground/60',
  running: 'animate-spin text-primary',
  succeeded: 'text-emerald-700',
  skipped: 'text-amber-800',
  failed: 'text-rose-700',
}
const OVERALL_TONE: Record<'running' | 'done' | 'failed', TagTone> = {
  running: 'primary',
  done: 'good',
  failed: 'bad',
}
</script>

<template>
  <section aria-label="写作流程">
    <header class="flex items-center justify-between gap-3 px-4 py-3">
      <h2 class="text-sm font-semibold">写作流程</h2>
      <p :class="tagClass(OVERALL_TONE[overall.tone])" role="status">
        <Loader2 v-if="overall.tone === 'running'" class="size-3 animate-spin" aria-hidden="true" />
        {{ loading && !generation ? '读取进度…' : overall.label }}
      </p>
    </header>
    <ol class="px-4 pb-3">
      <li
        v-for="stage in stages"
        :key="stage.key"
        class="flex items-start gap-2.5 py-2"
        :data-stage="stage.key"
        :data-status="stage.status"
      >
        <component
          :is="ICONS[stage.status]"
          :class="
            cn(
              'mt-0.5 size-4 shrink-0',
              isExpectedSkip(stage) ? 'text-muted-foreground' : ICON_CLASS[stage.status],
            )
          "
          aria-hidden="true"
        />
        <div class="min-w-0 flex-1">
          <p
            :class="cn('text-sm leading-5', stage.status === 'pending' && 'text-muted-foreground')"
          >
            {{ stageTitle(stage.key, engineCount) }}
            <span class="sr-only">（{{ stageStatusLabel(stage.status) }}）</span>
          </p>
          <p
            v-if="stageReason(stage)"
            :class="
              cn(
                'mt-0.5 text-xs',
                stage.status === 'failed'
                  ? 'text-rose-700'
                  : isExpectedSkip(stage)
                    ? 'text-muted-foreground'
                    : 'text-amber-800',
              )
            "
          >
            {{ stageReason(stage) }}
          </p>
          <p v-else-if="stageSummary(stage)" class="mt-0.5 text-xs text-muted-foreground">
            {{ stageSummary(stage) }}
          </p>
        </div>
        <span class="shrink-0 text-xs leading-5 text-muted-foreground tabular-nums">
          {{ formatDuration(stageElapsedMs(stage, now)) }}
        </span>
      </li>
    </ol>
  </section>
</template>
