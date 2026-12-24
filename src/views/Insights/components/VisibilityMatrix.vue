<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ChevronRight } from 'lucide-vue-next'
import ModelMark from '@/components/common/ModelMark.vue'
import { TAG_TONE } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import {
  answerLink,
  cellDisplay,
  cellInFocus,
  dayValue,
  pageSlice,
  platformLabel,
  RANK_BANDS,
  SCORE_BANDS,
  type CellKind,
  type MatrixCell,
  type MatrixFocus,
  type MatrixMode,
  type MatrixPlatform,
  type MatrixRow,
} from '../matrix'

/**
 * 监测问题 × 平台矩阵：本地分页；有回答的格子可跳到回答记录中某一天的回答（多天时先选日期）。
 * focus 由上方汇总卡联动：突出范围内的格子保持原样，其余格子淡化。
 */
const props = defineProps<{
  platforms: MatrixPlatform[]
  rows: MatrixRow[]
  mode: MatrixMode
  focus?: MatrixFocus | null
}>()

const PAGE_SIZES = [20, 50, 100]
const pageSize = ref(20)
const page = ref(0)
// 筛选结果变化（新数据）回到第一页；切换指标不翻页。
watch(
  () => props.rows,
  () => (page.value = 0),
)
watch(pageSize, () => (page.value = 0))
const slice = computed(() => pageSlice(props.rows, page.value, pageSize.value))
const pageSizeModel = computed({
  get: () => String(pageSize.value),
  set: (value: string) => (pageSize.value = Number(value)),
})

const KIND_CLASS: Record<Exclude<CellKind, 'value'>, string> = {
  unscored: 'bg-primary-soft text-primary',
  not_mentioned: 'bg-muted text-muted-foreground',
  pending: 'border border-dashed text-muted-foreground',
  running: 'border border-dashed border-primary/40 text-primary',
  no_data: 'text-muted-foreground/70',
  not_configured: 'text-muted-foreground/50',
}
function cellClass(cell: MatrixCell) {
  const display = cellDisplay(cell, props.mode)
  return cn(
    'relative flex h-10 w-full items-center justify-center rounded-lg text-xs tabular-nums transition-[opacity,box-shadow] duration-300',
    display.kind === 'value' && display.tone
      ? cn(TAG_TONE[display.tone], 'text-sm font-semibold')
      : KIND_CLASS[display.kind as Exclude<CellKind, 'value'>],
    display.clickable &&
      'cursor-pointer outline-none hover:ring-2 hover:ring-ring/40 focus-visible:ring-2 focus-visible:ring-ring',
    props.focus && !cellInFocus(cell, props.focus) && 'opacity-25 hover:opacity-100 focus-visible:opacity-100',
  )
}
function cellTitle(cell: MatrixCell) {
  const answers = Number(cell.answerCount)
  if (!answers) return undefined
  const mentioned = Number(cell.mentionedCount)
  return `范围内 ${answers} 条回答，提及 ${mentioned} 条${cell.running ? '；当前有采集进行中' : ''}`
}

const legend = computed(() => [
  ...(props.mode === 'score' ? SCORE_BANDS : RANK_BANDS).map((band) => ({
    label: band.label,
    class: cn(TAG_TONE[band.tone], 'w-6'),
  })),
  { label: '未提及', class: cn(KIND_CLASS.not_mentioned, 'w-6') },
  { label: '分析中', class: cn(KIND_CLASS.pending, 'w-6') },
  { label: '采集中', class: cn(KIND_CLASS.running, 'w-6') },
])
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 pb-3 text-xs text-muted-foreground">
      <span>点击有回答的格子，可跳到回答记录中当天的回答</span>
      <ul class="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1.5" aria-label="图例">
        <li v-for="item in legend" :key="item.label" class="flex items-center gap-1.5">
          <span :class="cn('inline-block h-3.5 rounded-sm', item.class)" aria-hidden="true" />
          {{ item.label }}
        </li>
      </ul>
    </div>

    <div class="overflow-x-auto border-y">
      <table class="w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th
              scope="col"
              class="sticky left-0 z-10 w-72 min-w-72 border-b bg-muted/40 px-5 py-3 text-left text-xs font-medium text-muted-foreground backdrop-blur"
            >
              监测问题 / 问题分组
            </th>
            <th
              v-for="platform in platforms"
              :key="platform.platformKey"
              scope="col"
              class="min-w-24 border-b bg-muted/40 px-1.5 py-2 text-center text-xs font-medium"
              :title="platform.configured ? undefined : '当前未启用监控，仅有历史回答'"
            >
              <div class="flex flex-col items-center gap-1">
                <ModelMark :engine="platform.engine" size="sm" />
                <span class="leading-tight" :class="{ 'text-muted-foreground': !platform.configured }">
                  {{ platformLabel(platform) }}
                </span>
              </div>
            </th>
          </tr>
        </thead>
        <!-- 切换曝光分 / 排名时整表淡入，提示数值已换成另一项指标。 -->
        <tbody :key="mode" class="motion-safe:animate-in motion-safe:animation-duration-300 motion-safe:fade-in">
          <tr v-for="row in slice.items" :key="row.promptId" class="group">
            <th
              scope="row"
              class="sticky left-0 z-10 border-b bg-card px-5 py-2.5 text-left align-middle font-normal group-hover:bg-muted/30"
            >
              <p class="line-clamp-2 text-sm font-medium" :title="row.promptText">
                {{ row.promptText || '（问题正文缺失）' }}
              </p>
              <p class="mt-0.5 truncate text-xs text-muted-foreground">
                {{ row.groupName ?? '未分组' }}
              </p>
            </th>
            <td
              v-for="(cell, index) in row.cells"
              :key="cell.platformKey"
              class="border-b px-1.5 py-2.5 align-middle group-hover:bg-muted/30"
            >
              <template v-if="cellDisplay(cell, mode).clickable && cell.days.length === 1">
                <RouterLink
                  :to="answerLink(platforms[index]!, row.promptId, cell.days[0]!)"
                  :class="cellClass(cell)"
                  :title="cellTitle(cell)"
                  :aria-label="`${row.promptText} · ${platformLabel(platforms[index]!)}：${cellDisplay(cell, mode).text}，查看 ${cell.days[0]!.date} 的回答`"
                >
                  {{ cellDisplay(cell, mode).text }}
                  <span
                    v-if="cell.running"
                    class="absolute top-1 right-1 size-1.5 rounded-full bg-primary"
                    aria-hidden="true"
                  />
                </RouterLink>
              </template>
              <Popover v-else-if="cellDisplay(cell, mode).clickable">
                <PopoverTrigger as-child>
                  <button
                    type="button"
                    :class="cellClass(cell)"
                    :title="cellTitle(cell)"
                    :aria-label="`${row.promptText} · ${platformLabel(platforms[index]!)}：${cellDisplay(cell, mode).text}，选择日期查看回答`"
                  >
                    {{ cellDisplay(cell, mode).text }}
                    <span
                      v-if="cell.running"
                      class="absolute top-1 right-1 size-1.5 rounded-full bg-primary"
                      aria-hidden="true"
                    />
                  </button>
                </PopoverTrigger>
                <PopoverContent class="w-64 p-0" align="center">
                  <div class="border-b px-3 py-2">
                    <p class="text-xs font-medium">{{ platformLabel(platforms[index]!) }}</p>
                    <p class="line-clamp-2 text-xs text-muted-foreground">{{ row.promptText }}</p>
                  </div>
                  <ul class="max-h-64 overflow-y-auto py-1">
                    <li v-for="day in cell.days" :key="day.date">
                      <RouterLink
                        :to="answerLink(platforms[index]!, row.promptId, day)"
                        class="flex items-center gap-2 px-3 py-1.5 text-xs hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                      >
                        <span class="tabular-nums">{{ day.date }}</span>
                        <span v-if="Number(day.answerCount) > 1" class="text-muted-foreground tabular-nums">
                          {{ day.answerCount }} 条
                        </span>
                        <span class="ml-auto font-medium tabular-nums">{{ dayValue(day, mode) }}</span>
                        <ChevronRight class="size-3.5 text-muted-foreground" aria-hidden="true" />
                      </RouterLink>
                    </li>
                  </ul>
                </PopoverContent>
              </Popover>
              <div v-else :class="cellClass(cell)">
                {{ cellDisplay(cell, mode).text }}
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <footer class="flex flex-wrap items-center gap-3 px-5 py-3 text-xs text-muted-foreground">
      <span class="tabular-nums">显示 {{ slice.from }}–{{ slice.to }} / {{ rows.length }}</span>
      <div class="ml-auto flex items-center gap-2">
        <Select v-model="pageSizeModel">
          <SelectTrigger size="sm" class="w-24" aria-label="每页条数"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem v-for="size in PAGE_SIZES" :key="size" :value="String(size)">
              {{ size }} / 页
            </SelectItem>
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" :disabled="slice.page === 0" @click="page = slice.page - 1">
          上一页
        </Button>
        <span class="tabular-nums">{{ slice.page + 1 }} / {{ slice.pages }}</span>
        <Button
          variant="outline"
          size="sm"
          :disabled="slice.page >= slice.pages - 1"
          @click="page = slice.page + 1"
        >
          下一页
        </Button>
      </div>
    </footer>
  </div>
</template>
