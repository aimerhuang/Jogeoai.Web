<script setup lang="ts">
import { computed } from 'vue'
import ModelMark from '@/components/common/ModelMark.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatNumber } from '@/utils/format'
import { resolveModelName } from '@/utils/modelName'
import { platformFooter, shareLabel, type PlatformRow } from '../domainDetail'

/**
 * 域名详情「平台分布」：每个平台一行，`我的 / 全部`、我的占比与进度条。
 * 条长按该平台全部次数相对最大平台缩放，靛蓝段为我的引用、灰色段为其他引用。
 * 始终展示全部平台，不随芯片切换变化。
 */
const props = defineProps<{
  rows: PlatformRow[]
  /** 全部平台合计（详情 citationEvents）；未加载为 null。 */
  total: number | null
  /** 我的引用合计（详情 myCitationEvents）；未加载为 null。 */
  mine: number | null
  loading: boolean
  error: string
  /** 快照需要整体刷新时不提供分区重试。 */
  needsRefresh?: boolean
}>()
const emit = defineEmits<{ retry: [] }>()

const max = computed(() => Math.max(0, ...props.rows.map((row) => row.total)))
const footer = computed(() => platformFooter(props.rows))
const width = (value: number, of: number) => (of > 0 ? `${(value / of) * 100}%` : '0%')
</script>

<template>
  <section class="flex min-w-0 flex-col rounded-xl border bg-card p-4" aria-label="平台分布">
    <header class="flex items-center gap-2">
      <h3 class="text-sm font-semibold">平台分布</h3>
      <span
        v-if="total !== null"
        class="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums"
        title="该域名全部平台的引用次数"
      >
        {{ formatNumber(total) }}
      </span>
    </header>
    <div class="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
      <span class="inline-flex items-center gap-1.5">
        <i class="size-2 rounded-sm bg-primary" aria-hidden="true" />
        我的引用<span class="tabular-nums">({{ mine === null ? '—' : formatNumber(mine) }})</span>
      </span>
      <span class="inline-flex items-center gap-1.5">
        <i class="size-2 rounded-sm bg-foreground/15" aria-hidden="true" />
        其他引用
      </span>
    </div>

    <div v-if="loading && total === null" class="mt-3 space-y-3" aria-busy="true">
      <Skeleton v-for="n in 4" :key="n" class="h-9 w-full" />
    </div>
    <div v-else-if="error && total === null" class="py-8 text-center text-xs text-rose-700">
      <p>{{ error }}</p>
      <Button v-if="!needsRefresh" variant="outline" size="sm" class="mt-2" @click="emit('retry')">
        重试
      </Button>
    </div>
    <p v-else-if="!rows.length" class="py-8 text-center text-xs text-muted-foreground">
      所选时间内没有平台引用该域名
    </p>
    <ol v-else class="mt-3 space-y-3">
      <li v-for="(row, index) in rows" :key="row.engine" class="space-y-1.5">
        <div class="flex items-center gap-2 text-sm">
          <span class="w-4 text-xs text-muted-foreground tabular-nums">{{ index + 1 }}</span>
          <ModelMark :engine="row.engine" size="sm" />
          <span class="min-w-0 flex-1 truncate">{{ resolveModelName(row.engine) }}</span>
          <span class="shrink-0 tabular-nums">
            <span class="font-medium text-primary">{{ formatNumber(row.mine) }}</span>
            <span class="text-muted-foreground"> / {{ formatNumber(row.total) }}</span>
          </span>
        </div>
        <div class="flex items-center gap-2 pl-6">
          <span class="h-1.5 flex-1 overflow-hidden rounded-full bg-muted/60">
            <span
              class="flex h-full overflow-hidden rounded-full bg-foreground/15"
              :style="{ width: width(row.total, max) }"
            >
              <span class="h-full bg-primary" :style="{ width: width(row.mine, row.total) }" />
            </span>
          </span>
          <span class="w-12 text-right text-xs text-muted-foreground tabular-nums">
            {{ shareLabel(row.share) }}
          </span>
        </div>
      </li>
    </ol>

    <div v-if="rows.length" class="mt-auto pt-4">
      <p class="border-t pt-3 text-xs text-muted-foreground">
        你的文章在
        <span class="font-medium text-foreground tabular-nums">{{ footer.platforms }}</span>
        个平台共被引用
        <span class="font-medium text-foreground tabular-nums">{{
          formatNumber(footer.mine)
        }}</span>
        次
      </p>
    </div>
  </section>
</template>
