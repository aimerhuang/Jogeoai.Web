<script setup lang="ts">
import { computed } from 'vue'
import { CircleAlert, Clock, ExternalLink, FileText, Loader2 } from 'lucide-vue-next'
import type { Article } from '@/api/content'
import ModelMark from '@/components/common/ModelMark.vue'
import SiteIcon from '@/components/common/SiteIcon.vue'
import { TableCell, TableRow } from '@/components/ui/table'
import { resolveModelName } from '@/utils/modelName'
import {
  citationCells,
  creditsReleased,
  failureReason,
  articleDisplayTitle,
  hasCurrentVersion,
  primaryLinkHost,
  primaryLinkHref,
  trackingBadgeText,
  type RowMenuAction,
} from '../logic'
import {
  ARTICLE_UNIT_CREDITS,
  articleStage,
  isPlaceholderTitle,
  isQueuedTooLong,
  STAGE_META,
} from '../shared'
import RowActionsMenu from './RowActionsMenu.vue'

/**
 * 引用表格的一行（按文章）：来源（站点图标 + 标题 + 状态徽标 + 标签）/ 引用次数 / 引用平台 /
 * 最近被引 / 「···」操作（RowActionsMenu）。
 * 标题点击：有正文版本的文章（平台生成、已编辑）进入详情页，另附外链图标打开发布页；
 * 只有发布链接、没有正文的文章（导入、AI 引用发现）直接新开发布页。
 */
const props = defineProps<{
  article: Article
  now: number
  canWrite: boolean
  /** 可修改这篇文章（owner/admin 全部，member 仅自己创建的）。 */
  canEdit: boolean
  cancelling?: boolean
  /** 该行有写操作进行中（含取消排队）。 */
  pending?: boolean
  /** 当前标签筛选的名称，用于高亮行内标签。 */
  activeTag?: string | null
}>()
const emit = defineEmits<{ action: [key: RowMenuAction, article: Article] }>()

const stage = computed(() => articleStage(props.article).stage)
const generating = computed(() => stage.value === 'generating')
const failed = computed(() => stage.value === 'generation_failed')
const queuedTooLong = computed(() => generating.value && isQueuedTooLong(props.article, props.now))
const href = computed(() => primaryLinkHref(props.article))
const host = computed(() => primaryLinkHost(props.article))
const cells = computed(() => citationCells(props.article))
const detailTo = computed(() =>
  hasCurrentVersion(props.article)
    ? { name: 'ContentDetail', params: { articleId: props.article.articleId } }
    : null,
)
// 无发布链接的行（待发布 / 生成中 / 生成失败）显示阶段徽标。
const stageBadge = computed(() => (cells.value.hasLink ? null : STAGE_META[stage.value]))
const placeholderTitle = computed(() => isPlaceholderTitle(props.article))
// 未读到页面标题时以网页地址作标题：去掉协议头，读起来更干净。
const titleText = computed(() => {
  const text = articleDisplayTitle(props.article)
  return placeholderTitle.value ? text.replace(/^https?:\/\//i, '').replace(/\/$/, '') : text
})
const visibleTags = computed(() => props.article.tags.slice(0, 3))
const hiddenTagCount = computed(() => Math.max(0, props.article.tags.length - 3))
// 有链接但未在追踪：「暂停/开启追踪」切换的就是这个状态。
const trackingBadge = computed(() => trackingBadgeText(props.article))
const engineTitle = computed(() =>
  (props.article.citationSummary?.engines ?? [])
    .map((engine) => resolveModelName(engine))
    .join('、'),
)
const titleClass =
  'line-clamp-2 text-sm leading-6 font-medium break-words hover:text-primary hover:underline focus-visible:text-primary focus-visible:outline-none'
</script>

<template>
  <TableRow class="group align-top" :aria-busy="generating">
    <!-- 来源 -->
    <TableCell class="min-w-[260px] py-3 pl-4 whitespace-normal">
      <div class="flex gap-2.5">
        <SiteIcon v-if="host" :domain="host" class="mt-0.5 size-6 rounded-md" />
        <span
          v-else
          class="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
          aria-hidden="true"
        >
          <FileText class="size-3.5" />
        </span>
        <div class="min-w-0 flex-1 space-y-1">
          <p v-if="generating" class="text-sm leading-6 font-medium text-muted-foreground">
            文章生成中…
          </p>
          <div v-else class="flex min-w-0 items-start gap-1">
            <RouterLink
              v-if="detailTo"
              :to="detailTo"
              :class="titleClass"
              data-testid="article-detail-link"
            >
              {{ titleText }}
            </RouterLink>
            <a
              v-else-if="href"
              :href="href"
              target="_blank"
              rel="noopener noreferrer"
              :class="[titleClass, { 'break-all': placeholderTitle }]"
              data-testid="article-title-link"
            >
              {{ titleText }}
            </a>
            <p
              v-else
              class="line-clamp-2 text-sm leading-6 font-medium break-words"
              :class="{ 'break-all': placeholderTitle }"
            >
              {{ titleText }}
            </p>
            <a
              v-if="detailTo && href"
              :href="href"
              target="_blank"
              rel="noopener noreferrer"
              class="mt-1 shrink-0 rounded text-muted-foreground hover:text-primary focus-visible:text-primary focus-visible:outline-none"
              aria-label="打开发布页"
              title="打开发布页"
              data-testid="article-title-link"
            >
              <ExternalLink class="size-3.5" />
            </a>
          </div>

          <div
            v-if="stageBadge || trackingBadge || visibleTags.length"
            class="flex flex-wrap items-center gap-1.5 text-xs"
          >
            <span
              v-if="stageBadge"
              class="inline-flex h-5 items-center gap-1 rounded-sm px-2 font-medium"
              :class="stageBadge.badgeClass"
            >
              <Loader2 v-if="generating" class="size-3 animate-spin" aria-hidden="true" />
              {{ stageBadge.label }}
            </span>
            <span
              v-if="trackingBadge"
              class="inline-flex h-5 items-center rounded-sm bg-muted px-2 text-muted-foreground"
              data-testid="tracking-badge"
            >
              {{ trackingBadge }}
            </span>
            <span
              v-for="tag in visibleTags"
              :key="tag"
              class="max-w-28 truncate rounded-sm px-1.5 leading-5"
              :class="
                tag === activeTag
                  ? 'bg-primary-soft text-primary'
                  : 'bg-muted text-muted-foreground'
              "
            >
              #{{ tag }}
            </span>
            <span v-if="hiddenTagCount" class="text-muted-foreground">+{{ hiddenTagCount }}</span>
          </div>

          <!-- 生成失败：原因与积分释放状态；重新生成在「···」菜单中。 -->
          <div
            v-if="failed"
            class="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700"
          >
            <CircleAlert class="size-3.5 shrink-0" aria-hidden="true" />
            <span class="min-w-0 break-words">{{ failureReason(article) }}</span>
            <span v-if="creditsReleased(article)" class="text-emerald-700">
              · {{ ARTICLE_UNIT_CREDITS }} 积分已释放
            </span>
          </div>

          <!-- 排队过久：通常是 Worker 未运行；取消在「···」菜单中，释放预占积分。 -->
          <div
            v-if="queuedTooLong"
            class="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800"
            role="status"
          >
            <Loader2 v-if="cancelling" class="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
            <Clock v-else class="size-3.5 shrink-0" aria-hidden="true" />
            <span>排队超过 15 分钟仍未开始，可在「···」中取消</span>
          </div>
        </div>
      </div>
    </TableCell>

    <!-- 引用次数 -->
    <TableCell
      class="py-3 text-sm tabular-nums"
      :class="cells.hasLink ? '' : 'text-muted-foreground'"
    >
      {{ cells.count }}
    </TableCell>

    <!-- 引用平台 -->
    <TableCell class="py-3">
      <div
        v-if="cells.engines.length"
        class="flex max-w-[260px] flex-wrap items-center gap-1"
        :title="engineTitle"
      >
        <span
          v-for="engine in cells.engines"
          :key="engine"
          class="inline-flex h-5 items-center gap-1 rounded-sm bg-muted px-1.5 text-xs text-foreground/80"
        >
          <ModelMark :engine="engine" size="sm" />
          {{ resolveModelName(engine) }}
        </span>
        <span v-if="cells.hiddenEngines" class="text-xs text-muted-foreground tabular-nums">
          +{{ cells.hiddenEngines }}
        </span>
      </div>
      <span v-else class="text-sm text-muted-foreground">—</span>
    </TableCell>

    <!-- 最近被引 -->
    <TableCell
      class="py-3 text-sm tabular-nums"
      :class="cells.lastCited === '—' ? 'text-muted-foreground' : ''"
    >
      {{ cells.lastCited }}
    </TableCell>

    <!-- 操作：固定在右侧。底色不透明并跟随行的悬停 / 菜单展开态，避免滚到下面的内容透出来。 -->
    <TableCell
      class="sticky right-0 bg-card py-2.5 pr-4 text-right transition-colors group-hover:bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))] group-has-aria-expanded:bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))]"
    >
      <RowActionsMenu
        :article="article"
        :now="now"
        :can-write="canWrite"
        :can-edit="canEdit"
        :pending="pending || cancelling"
        @action="(key, row) => emit('action', key, row)"
      />
    </TableCell>
  </TableRow>
</template>
