<script setup lang="ts">
import { computed } from 'vue'
import { Info } from 'lucide-vue-next'
import ModelMark from '@/components/common/ModelMark.vue'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  healthPrecise,
  healthText,
  LEVEL_META,
  LEVEL_ORDER,
  levelMeta,
  parsePlatformKey,
  platformLabel,
  toCount,
  type CellState,
  type DrillSource,
  type ReputationSummary,
} from '../logic'

/**
 * 监测问题 × 模型口碑热力：列与平台对比卡片同一集合同一顺序（后端 heatmap.columns = platforms）。
 * 单元格为该组合范围内合并计算的健康度；实心格是样本充足的结果，样本不足用浅底 + 等级色数字（不填充），
 * 让可信的格子在视觉上更重；无数据「—」，判定中虚线框。
 * 窄屏横向滚动，问题列固定。
 */
const props = defineProps<{ summary: ReputationSummary; labels: Map<string, string> }>()
const emit = defineEmits<{ drill: [source: DrillSource] }>()

const columns = computed(() =>
  props.summary.heatmap.columns.map((key) => ({
    key,
    label: platformLabel(props.labels, key),
    engine: parsePlatformKey(key)?.engine ?? key,
  })),
)
const gridStyle = computed(() => ({
  gridTemplateColumns: `minmax(8rem, min(16rem, 40vw)) repeat(${columns.value.length}, minmax(4.5rem, 1fr))`,
}))

const STATE_TEXT: Readonly<Record<CellState, string>> = {
  ok: '',
  low_sample: '样本不足',
  no_data: '无数据（没有已提及本品牌的有效回答）',
  pending: '已提及，尚未完成情感判定',
}
const rows = computed(() =>
  props.summary.heatmap.rows.map((row) => ({
    row,
    cells: row.cells.map((cell) => {
      const label = platformLabel(props.labels, cell.platformKey)
      const score = cell.score
      const counts = `正 ${toCount(score.positive)} / 中 ${toCount(score.neutral)} / 负 ${toCount(score.negative)}（共 ${toCount(score.classified)} 条）`
      const undetermined = toCount(score.unknown) + toCount(score.pending) + toCount(score.failed)
      const lines = [`${label} · ${row.promptText}`]
      if (cell.state === 'ok' || cell.state === 'low_sample')
        lines.push(`健康度 ${healthPrecise(score)} · ${counts}`)
      if (STATE_TEXT[cell.state]) lines.push(STATE_TEXT[cell.state])
      if (undetermined) lines.push(`另有 ${undetermined} 条未判定`)
      return {
        cell,
        label,
        level: levelMeta(score.level),
        lines,
        clickable: cell.state !== 'no_data',
      }
    }),
  })),
)
function drill(promptId: string, promptText: string, platformKey: string, label: string) {
  emit('drill', {
    origin: `热力图 · ${label} · ${promptText.slice(0, 16)}`,
    promptId,
    platform: platformKey,
  })
}
</script>

<template>
  <section aria-labelledby="reputation-heatmap-title" class="space-y-3">
    <header class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h2 id="reputation-heatmap-title" class="text-sm font-semibold whitespace-nowrap">
        监测问题 × 模型口碑热力
      </h2>
      <Tooltip>
        <TooltipTrigger as-child>
          <Info class="size-3.5 shrink-0 self-center text-muted-foreground" aria-hidden="true" />
        </TooltipTrigger>
        <span class="sr-only"
          >单元格为该问题在该平台范围内合并计算的健康度（按回答数加权，0–100），角标为已判定回答数。</span
        >
        <TooltipContent class="max-w-72">
          单元格为该问题在该平台范围内合并计算的健康度（按回答数加权，0–100），角标为已判定回答数。
        </TooltipContent>
      </Tooltip>
    </header>
    <div class="rounded-xl border bg-card p-4">
      <div class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        <span v-for="level in LEVEL_ORDER" :key="level" class="inline-flex items-center gap-1.5">
          <span class="size-3 rounded-sm" :class="LEVEL_META[level].swatch" />
          {{ LEVEL_META[level].range }} {{ LEVEL_META[level].label }}
        </span>
        <span class="inline-flex items-center gap-1.5">
          <span class="size-3 rounded-sm bg-muted ring-1 ring-border ring-inset" />
          样本不足（不填充）
        </span>
        <span class="inline-flex items-center gap-1.5">
          <span class="size-3 rounded-sm border border-dashed border-foreground/30" />
          判定中
        </span>
      </div>

      <p
        v-if="!rows.length || !columns.length"
        class="py-10 text-center text-sm text-muted-foreground"
      >
        当前筛选下没有可展示的问题 × 平台组合
      </p>
      <div v-else class="overflow-x-auto">
        <div
          class="grid min-w-max gap-1"
          :style="gridStyle"
          role="table"
          aria-label="监测问题 × 模型口碑热力"
        >
          <div role="row" class="contents">
            <div
              role="columnheader"
              class="sticky left-0 z-10 bg-card py-1.5 pr-2 text-xs font-medium text-muted-foreground"
            >
              监测问题
            </div>
            <div
              v-for="column in columns"
              :key="column.key"
              role="columnheader"
              class="flex flex-col items-center gap-1 px-1 py-1.5 text-center text-xs text-muted-foreground"
            >
              <ModelMark :engine="column.engine" size="sm" />
              <span class="line-clamp-2 break-all">{{ column.label }}</span>
            </div>
          </div>
          <div v-for="item in rows" :key="item.row.promptId" role="row" class="contents">
            <div role="rowheader" class="sticky left-0 z-10 flex items-center bg-card pr-2">
              <Tooltip>
                <TooltipTrigger as-child>
                  <span tabindex="0" class="truncate text-xs leading-5">{{
                    item.row.promptText
                  }}</span>
                </TooltipTrigger>
                <TooltipContent class="max-w-96">{{ item.row.promptText }}</TooltipContent>
              </Tooltip>
            </div>
            <Tooltip v-for="entry in item.cells" :key="entry.cell.platformKey">
              <TooltipTrigger as-child>
                <component
                  :is="entry.clickable ? 'button' : 'div'"
                  :type="entry.clickable ? 'button' : undefined"
                  role="cell"
                  :tabindex="entry.clickable ? undefined : 0"
                  class="relative flex h-10 items-center justify-center rounded-md text-sm font-semibold tabular-nums transition-[filter]"
                  :class="[
                    entry.cell.state === 'ok' ? entry.level?.cell : '',
                    entry.cell.state === 'low_sample'
                      ? ['bg-muted/60 ring-1 ring-border ring-inset', entry.level?.text]
                      : '',
                    entry.cell.state === 'no_data'
                      ? 'bg-muted/60 font-normal text-muted-foreground'
                      : '',
                    entry.cell.state === 'pending'
                      ? 'border border-dashed border-foreground/30 text-xs font-normal text-muted-foreground'
                      : '',
                    entry.clickable ? 'hover:brightness-95' : '',
                  ]"
                  @click="
                    entry.clickable &&
                    drill(
                      item.row.promptId,
                      item.row.promptText,
                      entry.cell.platformKey,
                      entry.label,
                    )
                  "
                >
                  <template v-if="entry.cell.state === 'ok' || entry.cell.state === 'low_sample'">
                    {{ healthText(entry.cell.score) }}
                    <span
                      class="absolute top-0.5 right-1 text-xs leading-none font-normal opacity-70"
                    >
                      {{ toCount(entry.cell.score.classified) }}
                    </span>
                  </template>
                  <template v-else-if="entry.cell.state === 'pending'">判定中</template>
                  <template v-else>—</template>
                </component>
              </TooltipTrigger>
              <TooltipContent class="max-w-80">
                <p v-for="line in entry.lines" :key="line" class="leading-5">{{ line }}</p>
              </TooltipContent>
            </Tooltip>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
