<script setup lang="ts">
import { computed, type Component } from 'vue'
import { ChartColumn, Copy, Ellipsis, ExternalLink, FileText, Link2, Trash2 } from 'lucide-vue-next'
import type { SourceItem } from '@/api/sources'
import ModelMark from '@/components/common/ModelMark.vue'
import SiteIcon from '@/components/common/SiteIcon.vue'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { TableCell, TableRow } from '@/components/ui/table'
import { formatDay, formatNumber } from '@/utils/format'
import { resolveModelName } from '@/utils/modelName'
import {
  canRemove,
  engineBadges,
  publishedText,
  sourceHost,
  sourceHref,
  sourceKindLabel,
  sourceMenuActions,
  sourceTitle,
  type SourceMenuAction,
} from '../logic'

/**
 * 信源清单的一行（一条有效发布链接）：勾选 / 来源（图标、标题、自有域名与平台生成标记、链接）/ 引用次数 /
 * 引用平台 / 发布日期 / 最早被引 / 最近被引 / 数据详情与「···」菜单。链接只经 http(s) 校验后作为外链新开页。
 */
const props = defineProps<{
  item: SourceItem
  canWrite: boolean
  /** 显示勾选列（写入角色）。 */
  selectable: boolean
  selected: boolean
  /** 该行有写操作进行中：移除禁用。 */
  pending?: boolean
}>()
const emit = defineEmits<{
  select: [value: boolean]
  detail: [item: SourceItem]
  action: [key: SourceMenuAction, item: SourceItem]
}>()

const href = computed(() => sourceHref(props.item))
const host = computed(() => sourceHost(props.item))
const title = computed(() => sourceTitle(props.item))
const engines = computed(() => engineBadges(props.item))
const published = computed(() => publishedText(props.item.publishedAt))
const actions = computed(() => sourceMenuActions(props.item, props.canWrite))
const removableRow = computed(() => canRemove(props.item, props.canWrite))
const readActions = computed(() => actions.value.filter((key) => key !== 'remove'))
const count = computed(() => Number(props.item.citationCount) || 0)
const engineTitle = computed(() =>
  (props.item.engines ?? [])
    .map((entry) => `${resolveModelName(entry.engine)} ${formatNumber(entry.count)} 次`)
    .join('、'),
)
const trackingText = computed(() =>
  props.item.monitorStatus === 'paused'
    ? '追踪已暂停'
    : props.item.monitorStatus === 'inactive'
      ? '未开启追踪'
      : '',
)

const MENU: Record<SourceMenuAction, { label: string; icon: Component }> = {
  open: { label: '打开链接', icon: ExternalLink },
  copy: { label: '复制链接', icon: Copy },
  article: { label: '查看文章', icon: FileText },
  remove: { label: '移除信源', icon: Trash2 },
}
</script>

<template>
  <TableRow class="group align-middle" :data-state="selected ? 'selected' : undefined">
    <TableCell v-if="selectable" class="w-10 py-3 pl-4">
      <Checkbox
        :model-value="selected"
        :disabled="!removableRow"
        :aria-label="`选择 ${title}`"
        @update:model-value="emit('select', $event === true)"
      />
    </TableCell>

    <!-- 来源 -->
    <TableCell class="min-w-[300px] py-3 whitespace-normal" :class="selectable ? '' : 'pl-4'">
      <div class="flex gap-3">
        <SiteIcon v-if="host" :domain="host" class="mt-0.5 size-8 rounded-lg text-xs" />
        <span
          v-else
          class="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
          aria-hidden="true"
        >
          <FileText class="size-4" />
        </span>
        <div class="min-w-0 flex-1 space-y-1">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p class="line-clamp-2 text-sm leading-6 font-medium break-words" :title="title">
              {{ title }}
            </p>
            <span
              v-if="item.ownershipMatch"
              :class="tagClass('primary')"
              :title="item.matchedDomain ? `命中自有域名 ${item.matchedDomain}` : undefined"
              data-testid="owned-badge"
            >
              自有域名
            </span>
            <span
              v-if="item.sourceKind === 'ai_generated'"
              :class="tagClass('neutral')"
              data-testid="generated-badge"
            >
              平台生成
            </span>
            <span v-if="trackingText" :class="tagClass('neutral', 'text-muted-foreground')">
              {{ trackingText }}
            </span>
          </div>
          <div class="flex min-w-0 items-start gap-1 text-xs text-muted-foreground">
            <Link2 class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <a
              v-if="href"
              :href="href"
              target="_blank"
              rel="noopener noreferrer"
              class="min-w-0 break-all hover:text-primary hover:underline focus-visible:text-primary focus-visible:outline-none"
              data-testid="source-link"
            >
              {{ item.url }}
              <ExternalLink class="ml-0.5 inline size-3 align-[-1px]" aria-hidden="true" />
            </a>
            <span v-else class="min-w-0 break-all">{{ item.url }}</span>
          </div>
          <p v-if="item.sourceKind !== 'ai_generated'" class="text-xs text-muted-foreground">
            {{ sourceKindLabel(item.sourceKind) }}
          </p>
        </div>
      </div>
    </TableCell>

    <!-- 引用次数 -->
    <TableCell
      class="py-3 text-sm font-medium whitespace-nowrap tabular-nums"
      :class="count ? 'text-foreground' : 'text-muted-foreground'"
    >
      {{ formatNumber(count) }} 次
    </TableCell>

    <!-- 引用平台 -->
    <TableCell class="py-3">
      <div
        v-if="engines.visible.length"
        class="flex max-w-[240px] flex-wrap items-center gap-1"
        :title="engineTitle"
      >
        <span v-for="entry in engines.visible" :key="entry.engine" :class="tagClass('neutral')">
          <ModelMark :engine="entry.engine" size="sm" />
          {{ resolveModelName(entry.engine) }}
        </span>
        <span v-if="engines.hidden" class="text-xs text-muted-foreground tabular-nums">
          +{{ engines.hidden }}
        </span>
      </div>
      <span v-else class="text-sm text-muted-foreground">—</span>
    </TableCell>

    <!-- 发布日期 / 最早被引 / 最近被引 -->
    <TableCell
      class="py-3 text-sm whitespace-nowrap tabular-nums"
      :class="item.publishedAt ? '' : 'text-muted-foreground'"
    >
      {{ published }}
    </TableCell>
    <TableCell
      class="py-3 text-sm whitespace-nowrap tabular-nums"
      :class="item.firstCitedAt ? '' : 'text-muted-foreground'"
    >
      {{ formatDay(item.firstCitedAt) }}
    </TableCell>
    <TableCell
      class="py-3 text-sm whitespace-nowrap tabular-nums"
      :class="item.lastCitedAt ? '' : 'text-muted-foreground'"
    >
      {{ formatDay(item.lastCitedAt) }}
    </TableCell>

    <!-- 操作：固定在右侧，底色不透明并跟随悬停 / 菜单展开态。 -->
    <TableCell
      class="sticky right-0 bg-card py-2.5 pr-4 text-right whitespace-nowrap transition-colors group-hover:bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))] group-has-aria-expanded:bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))]"
    >
      <div class="inline-flex items-center gap-1">
        <Button variant="ghost" size="sm" class="text-primary" @click="emit('detail', item)">
          <ChartColumn />
          数据详情
        </Button>
        <DropdownMenu v-if="actions.length">
          <DropdownMenuTrigger as-child>
            <Button variant="ghost" size="icon-sm" aria-label="更多操作">
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-36">
            <DropdownMenuItem
              v-for="key in readActions"
              :key="key"
              :data-action="key"
              @select="emit('action', key, item)"
            >
              <component :is="MENU[key].icon" />{{ MENU[key].label }}
            </DropdownMenuItem>
            <template v-if="actions.includes('remove')">
              <DropdownMenuSeparator v-if="readActions.length" />
              <DropdownMenuItem
                variant="destructive"
                data-action="remove"
                :disabled="pending"
                @select="emit('action', 'remove', item)"
              >
                <Trash2 />{{ MENU.remove.label }}
              </DropdownMenuItem>
            </template>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </TableCell>
  </TableRow>
</template>
