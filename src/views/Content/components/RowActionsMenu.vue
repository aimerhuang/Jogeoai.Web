<script setup lang="ts">
import { computed, type Component } from 'vue'
import {
  Archive,
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  Link2,
  Pause,
  PencilLine,
  Play,
  RotateCcw,
  Tags,
  X,
} from 'lucide-vue-next'
import type { Article } from '@/api/content'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  groupRowMenu,
  READONLY_ROW_ACTIONS,
  rowMenuActions,
  rowMenuLabel,
  type RowMenuAction,
} from '../logic'

/**
 * 引用表格行的「···」菜单：菜单项由 logic.rowMenuActions 按是否有链接、阶段、版本、追踪状态与权限计算，
 * 选择后以 action 事件上抛，由列表页分派（弹框、接口调用、跳转都在页面）。
 * 菜单本身不含任何链接或网址文字；没有可用操作时按钮禁用并提示原因。
 */
const props = defineProps<{
  article: Article
  now: number
  canWrite: boolean
  canEdit: boolean
  /** 该行有写操作进行中（取消排队、追踪切换、归档、导出）：写操作项禁用，只读项可用。 */
  pending?: boolean
}>()
const emit = defineEmits<{ action: [key: RowMenuAction, article: Article] }>()

const groups = computed(() =>
  groupRowMenu(
    rowMenuActions(props.article, {
      canWrite: props.canWrite,
      canEdit: props.canEdit,
      now: props.now,
    }),
  ),
)
function icon(key: RowMenuAction): Component {
  switch (key) {
    case 'open':
      return ExternalLink
    case 'copy':
      return Copy
    case 'links':
      return Link2
    case 'monitor':
      return props.article.monitorStatus === 'active' ? Pause : Play
    case 'tags':
      return Tags
    case 'export':
      return Download
    case 'edit':
      return PencilLine
    case 'regenerate':
      return RotateCcw
    case 'cancel':
      return X
    case 'archive':
      return Archive
  }
}
</script>

<template>
  <DropdownMenu v-if="groups.length">
    <DropdownMenuTrigger as-child>
      <Button variant="ghost" size="icon-sm" aria-label="更多操作">
        <Ellipsis />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="w-40">
      <template v-for="(group, index) in groups" :key="group.join()">
        <DropdownMenuSeparator v-if="index" />
        <DropdownMenuItem
          v-for="key in group"
          :key="key"
          :variant="key === 'archive' ? 'destructive' : 'default'"
          :disabled="pending && !READONLY_ROW_ACTIONS.has(key)"
          :data-action="key"
          @select="emit('action', key, article)"
        >
          <component :is="icon(key)" />{{ rowMenuLabel(key, article) }}
        </DropdownMenuItem>
      </template>
    </DropdownMenuContent>
  </DropdownMenu>
  <!-- 禁用按钮 pointer-events-none：提示挂在外层可聚焦 span 上，悬停/聚焦可见原因。 -->
  <Tooltip v-else>
    <TooltipTrigger as-child>
      <span tabindex="0" class="inline-flex rounded-md">
        <Button variant="ghost" size="icon-sm" disabled aria-label="更多操作（暂无可用操作）">
          <Ellipsis />
        </Button>
      </span>
    </TooltipTrigger>
    <TooltipContent>暂无可用操作</TooltipContent>
  </Tooltip>
</template>
