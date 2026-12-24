<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Check,
  Download,
  Ellipsis,
  Loader2,
  Pencil,
  Tag as TagIcon,
  X,
} from 'lucide-vue-next'
import type { Article, ArticleStage } from '@/api/content'
import type { Tag } from '@/api/tags'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatDate } from '@/utils/format'
import { STAGE_META } from '../../shared'
import { TITLE_MAX, type TagMapping } from '../logic'
import HintTooltip from './HintTooltip.vue'
import LanguageSelect from './LanguageSelect.vue'
import TagEditor from './TagEditor.vue'

/** 详情头部：返回列表、标题内联编辑、精简徽标行（阶段/创建时间/标签）、右上角「导出」（docx）与「···」操作（导出 Markdown、归档/恢复）。 */
const props = defineProps<{
  article: Article
  stage: ArticleStage | null
  /** 当前用户可编辑这篇文章（owner/admin 或本人创建的 member）。 */
  canEdit: boolean
  /** 有值时标题/标签不可修改（无当前版本或已归档）。 */
  blockedReason: string
  saving: boolean
  needsLanguage: boolean
  canExport: boolean
  exporting: boolean
  busy: boolean
  tagCatalog: Tag[] | undefined
  tagMapping: TagMapping | null
  tagsLoading: boolean
  tagsError: string
  saveTitle: (title: string) => Promise<boolean>
  saveTags: (tagIds: string[]) => Promise<boolean>
  createTag: (name: string) => Promise<Tag | null>
}>()
const emit = defineEmits<{
  export: [format: 'docx' | 'markdown']
  archive: []
  restore: []
  'load-tags': []
  'retry-tags': []
}>()
const language = defineModel<string>('language', { required: true })

const archived = computed(() => props.article.status === 'archived')
const stageMeta = computed(() => (props.stage ? STAGE_META[props.stage] : null))

// ---- 标题内联编辑：Enter 保存，Esc 取消 ----
const titleEditing = ref(false)
const titleDraft = ref('')
const titleError = ref('')
const titleBox = ref<HTMLElement>()
async function beginTitle() {
  if (props.blockedReason || !props.canEdit) return
  titleDraft.value = props.article.title
  titleError.value = ''
  titleEditing.value = true
  emit('load-tags')
  await nextTick()
  const input = titleBox.value?.querySelector('input')
  input?.focus()
  input?.select()
}
function cancelTitle() {
  titleEditing.value = false
  titleError.value = ''
}
async function commitTitle() {
  if (props.saving) return
  const title = titleDraft.value.trim()
  if (!title) {
    titleError.value = '标题不能为空'
    return
  }
  if (title.length > TITLE_MAX) {
    titleError.value = `标题不能超过 ${TITLE_MAX} 字`
    return
  }
  if (title === props.article.title.trim()) {
    cancelTitle()
    return
  }
  if (await props.saveTitle(title)) cancelTitle()
}

// ---- 标签弹层 ----
const tagsOpen = ref(false)
function onTagsOpen(open: boolean) {
  tagsOpen.value = open
  if (open) emit('load-tags')
}
</script>

<template>
  <section class="flex items-start gap-2">
    <Button variant="ghost" size="icon-sm" class="mt-0.5 shrink-0 text-muted-foreground" as-child>
      <RouterLink :to="{ name: 'Content' }" aria-label="返回内容管理" title="返回内容管理">
        <ArrowLeft />
      </RouterLink>
    </Button>

    <div class="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-3">
      <div class="min-w-60 flex-1">
        <!-- 标题 -->
        <div v-if="titleEditing" ref="titleBox" class="space-y-1.5">
          <div class="flex flex-wrap items-center gap-2">
            <input
              v-model="titleDraft"
              class="h-9 min-w-0 flex-1 rounded-lg border border-input bg-transparent px-2.5 text-base font-semibold outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              :maxlength="TITLE_MAX + 20"
              aria-label="文章标题"
              @keydown.enter.prevent="commitTitle"
              @keydown.esc.prevent="cancelTitle"
            />
            <LanguageSelect v-if="needsLanguage" v-model="language" />
            <Button size="icon-sm" :disabled="saving" aria-label="保存标题" @click="commitTitle">
              <Loader2 v-if="saving" class="animate-spin" />
              <Check v-else />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              :disabled="saving"
              aria-label="取消编辑标题"
              @click="cancelTitle"
            >
              <X />
            </Button>
          </div>
          <p v-if="titleError" class="text-xs text-destructive">{{ titleError }}</p>
          <p v-else class="text-xs text-muted-foreground">
            回车保存为新版本，Esc 取消
            <span class="tabular-nums">· {{ titleDraft.trim().length }}/{{ TITLE_MAX }}</span>
          </p>
        </div>
        <div v-else class="flex min-w-0 items-start gap-1.5">
          <h1 class="min-w-0 text-xl leading-8 font-bold break-words text-foreground">
            {{ article.title }}
          </h1>
          <HintTooltip v-if="canEdit && !archived" :text="blockedReason">
            <Button
              variant="ghost"
              size="icon-sm"
              class="mt-0.5 text-muted-foreground"
              :disabled="!!blockedReason"
              aria-label="编辑标题"
              @click="beginTitle"
            >
              <Pencil />
            </Button>
          </HintTooltip>
        </div>

        <!-- 徽标行 -->
        <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
          <span v-if="stageMeta" class="rounded-sm px-2 py-0.5" :class="stageMeta.badgeClass">
            {{ stageMeta.label }}
          </span>
          <time class="tabular-nums" :datetime="article.createdAt">
            创建于 {{ formatDate(article.createdAt) }}
          </time>
          <span
            v-for="tag in article.tags"
            :key="tag"
            class="rounded-sm bg-muted px-2 py-0.5 text-foreground/80"
          >
            #{{ tag }}
          </span>
          <template v-if="canEdit && !archived && !blockedReason">
            <Popover :open="tagsOpen" @update:open="onTagsOpen">
              <PopoverTrigger as-child>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-md px-1 py-0.5 hover:bg-muted hover:text-foreground"
                >
                  <TagIcon class="size-3.5" />{{ article.tags.length ? '编辑标签' : '添加标签' }}
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" class="w-auto p-3">
                <TagEditor
                  :catalog="tagCatalog"
                  :mapping="tagMapping"
                  :loading="tagsLoading"
                  :error="tagsError"
                  :saving="saving"
                  :create-tag="createTag"
                  :save-tags="saveTags"
                  @close="tagsOpen = false"
                  @retry="emit('retry-tags')"
                />
                <div v-if="needsLanguage" class="mt-3 border-t pt-3">
                  <LanguageSelect v-model="language" />
                </div>
              </PopoverContent>
            </Popover>
          </template>
        </div>
      </div>

      <!-- 右侧操作：导出 Word；Markdown 导出与归档/恢复收在「···」中 -->
      <div v-if="canExport || canEdit" class="flex shrink-0 items-center gap-2">
        <Button
          v-if="canExport"
          variant="outline"
          size="sm"
          title="导出为 Word 文档（.docx）"
          :disabled="exporting"
          @click="emit('export', 'docx')"
        >
          <Loader2 v-if="exporting" class="animate-spin" />
          <Download v-else />导出
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button variant="outline" size="icon-sm" aria-label="更多操作" :disabled="busy">
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              v-if="canExport"
              :disabled="exporting"
              @select="emit('export', 'markdown')"
            >
              <Download />导出 Markdown
            </DropdownMenuItem>
            <template v-if="canEdit">
              <DropdownMenuItem v-if="archived" @select="emit('restore')">
                <ArchiveRestore />恢复文章
              </DropdownMenuItem>
              <DropdownMenuItem v-else variant="destructive" @select="emit('archive')">
                <Archive />归档文章
              </DropdownMenuItem>
            </template>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  </section>
</template>
