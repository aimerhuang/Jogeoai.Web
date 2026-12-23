<script setup lang="ts">
import { computed, watch } from 'vue'
import { toast } from 'vue-sonner'
import type { Article } from '@/api/content'
import type { Tag } from '@/api/tags'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import LanguageSelect from '../detail/components/LanguageSelect.vue'
import TagEditor from '../detail/components/TagEditor.vue'
import { defaultArticleDetailApi, useArticleDetail } from '../detail/useArticleDetail'
import { articleDisplayTitle } from '../logic'

/**
 * 列表行「编辑标签」弹框：原样复用详情页的 TagEditor，状态来自包装的 useArticleDetail（不读引用结果与
 * 监控计划）。保存与详情页相同：整篇 PATCH（完整正文 + 全部标签 ID，生成新版本）；导入文章语言未知时
 * 同样要求选择语言。由页面以 v-if + key 每次打开重新挂载。
 */
const props = defineProps<{
  article: Article
  siteId: string
  contextKey: string
  role: string | null | undefined
  userId: string | null | undefined
}>()
const emit = defineEmits<{ saved: []; 'tag-created': [tag: Tag]; missing: [] }>()
const open = defineModel<boolean>('open', { required: true })

const state = useArticleDetail({
  siteId: props.siteId,
  contextKey: props.contextKey,
  articleId: () => props.article.articleId,
  role: () => props.role,
  userId: () => props.userId,
  notify: {
    success: (message) => toast.success(message),
    error: (message) => toast.error(message),
    info: (message) => toast(message),
  },
  onNotFound: () => {
    open.value = false
    emit('missing')
  },
  api: { ...defaultArticleDetailApi, monitoringPlan: undefined },
  withCitation: false,
})
const {
  detail,
  loading,
  error,
  canEdit,
  editBlockedReason,
  tagCatalog,
  tagsLoading,
  tagsError,
  tagMapping,
  saving,
  needsLanguage,
  languageChoice,
  conflict,
} = state
void state.ensureTags()

// 保存时文章已被其他操作更新（409 ARTICLE_VERSION_CONFLICT）：详情页由 ConflictDialog 处理，
// 这里没有正文草稿可保留，提示后载入最新版本；已选标签保留，确认后可再次保存。
watch(conflict, (value) => {
  if (!value) return
  toast.error('文章已被其他操作更新，已载入最新版本，请确认标签后重新保存')
  void state.reloadAfterConflict()
})

// 保存进行中不允许关闭（Esc、遮罩）。
function onOpenChange(value: boolean) {
  if (value || !saving.value) open.value = value
}

const title = computed(() => articleDisplayTitle(props.article))
const blocked = computed(() => {
  if (!detail.value) return ''
  if (!canEdit.value) return '当前账号不能修改这篇文章的标签'
  return editBlockedReason.value
})

async function createTag(name: string): Promise<Tag | null> {
  const tag = await state.createTag(name)
  if (tag) emit('tag-created', tag)
  return tag
}
async function saveTags(tagIds: string[]): Promise<boolean> {
  const saved = await state.saveTags(tagIds)
  if (saved) emit('saved')
  return saved
}
</script>

<template>
  <Dialog :open="open" @update:open="onOpenChange">
    <DialogContent class="w-auto sm:max-w-none" :show-close-button="false">
      <DialogHeader>
        <DialogTitle>编辑标签</DialogTitle>
        <DialogDescription class="line-clamp-2 max-w-[300px] break-words">
          {{ title }}
        </DialogDescription>
      </DialogHeader>

      <div v-if="!detail && (loading || !error)" class="w-[300px] space-y-2" aria-busy="true">
        <Skeleton class="h-7 w-full rounded-lg" />
        <Skeleton class="h-24 w-full rounded-lg" />
      </div>
      <div
        v-else-if="!detail"
        class="w-[300px] rounded-lg border border-rose-200 bg-rose-50 px-3 py-4 text-center text-sm text-rose-700"
        role="alert"
      >
        <p>{{ error }}</p>
        <div class="mt-2 flex justify-center gap-2">
          <Button variant="outline" size="sm" @click="state.reload">重试</Button>
          <Button variant="ghost" size="sm" @click="open = false">关闭</Button>
        </div>
      </div>
      <div v-else-if="blocked" class="w-[300px] space-y-3">
        <p class="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">{{ blocked }}</p>
        <div class="flex justify-end">
          <Button variant="outline" size="sm" @click="open = false">关闭</Button>
        </div>
      </div>
      <template v-else>
        <TagEditor
          :catalog="tagCatalog"
          :mapping="tagMapping"
          :loading="tagsLoading"
          :error="tagsError"
          :saving="saving"
          :create-tag="createTag"
          :save-tags="saveTags"
          @close="open = false"
          @retry="state.ensureTags(true)"
        />
        <div v-if="needsLanguage" class="border-t pt-3">
          <LanguageSelect v-model="languageChoice" />
        </div>
      </template>
    </DialogContent>
  </Dialog>
</template>
