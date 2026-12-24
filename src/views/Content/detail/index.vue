<script setup lang="ts">
import { withoutLegacyQuery } from '@/utils/legacyQuery'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { AlertTriangle, ArchiveRestore, Check, ChevronDown, Loader2 } from 'lucide-vue-next'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { contentApi, type ArticlePublicationLink } from '@/api/content'
import { brandChangedSinceLastPage } from '@/composables/brandScope'
import { usePageScope } from '@/composables/usePageScope'
import { useUserStore } from '@/stores/user'
import { copyText } from '@/utils/answer'
import { formatDate } from '@/utils/format'
import { errorMessage } from '@/utils/request'
import ArticleEditor from './components/ArticleEditor.vue'
import ArticleInfoPanel from './components/ArticleInfoPanel.vue'
import CitationEvidenceSheet from './components/CitationEvidenceSheet.vue'
import ConflictDialog from './components/ConflictDialog.vue'
import DetailHeader from './components/DetailHeader.vue'
import GenerationStatusPanel from './components/GenerationStatusPanel.vue'
import PublicationHistorySheet from './components/PublicationHistorySheet.vue'
import PublishPanel from './components/PublishPanel.vue'
import RecommendedChannels from './components/RecommendedChannels.vue'
import { citationWindowLabel, draftClipboardText, toNumber, versionOptionLabel } from './logic'
import { useArticleDetail } from './useArticleDetail'

// 顶部栏标题「内容管理」由路由 meta 提供；本页：头部（返回、标题、操作）+ 内容卡片（左正文/右发布与追踪）。
const route = useRoute()
const router = useRouter()
const user = useUserStore()
const scope = usePageScope()

// 切换品牌后页面按 key 重建，但 URL 里的文章 ID 属于原品牌：直接回列表，不发请求。
const switched = brandChangedSinceLastPage(scope.siteId)
if (switched) void router.replace({ name: 'Content' })
else {
  // 旧链接里的采集渠道参数被忽略：首次进入时从地址栏移除。
  const cleaned = withoutLegacyQuery(route.query)
  if (cleaned) void router.replace({ query: cleaned })
}

// 只在本路由内跟随参数；离开时保留最后的 ID，避免卸载前清空页面。
const articleId = ref('')
watch(
  () => [route.name, route.params.articleId] as const,
  ([name, id]) => {
    if (!switched && name === 'ContentDetail' && typeof id === 'string') articleId.value = id
  },
  { immediate: true, flush: 'sync' },
)

const state = useArticleDetail({
  siteId: scope.siteId,
  contextKey: scope.key,
  articleId: () => articleId.value,
  role: () => user.currentTenant?.role,
  userId: () => user.userInfo?.userId,
  notify: {
    success: (message) => toast.success(message),
    error: (message) => toast.error(message),
    info: (message) => toast(message),
  },
  onNotFound: () => {
    toast.error('文章不存在或无权访问')
    void router.replace({ name: 'Content' })
  },
})
const {
  detail,
  loading,
  error,
  article,
  stage,
  legacyStage,
  currentVersion,
  archived,
  canEdit,
  canManageLinks,
  editBlockedReason,
  tracking,
  versions,
  currentVersionNo,
  displayedVersion,
  viewingHistory,
  tagCatalog,
  tagsLoading,
  tagsError,
  tagMapping,
  editing,
  draft,
  dirty,
  saving,
  needsLanguage,
  languageChoice,
  conflict,
  busyAction,
  monitorEnableFailed,
  exporting,
  citation,
  citationLoading,
  citationError,
  evidence,
  evidenceCursor,
  evidenceLoading,
  evidenceLoaded,
  evidenceError,
  monitoringPlanActive,
} = state

// 创作页「发布」带 edit=1 进入：读到文章后直接打开编辑，再从地址栏移除参数，刷新不会重复进入。
// 不能提前移除：整页加载时本页会随团队 / 品牌就绪重建，重建后的实例仍要读到它。
watch(
  detail,
  (loaded) => {
    if (!loaded || route.name !== 'ContentDetail' || route.query.edit !== '1') return
    state.startEdit()
    void router.replace({ query: { ...route.query, edit: undefined } })
  },
  { immediate: true },
)
const uploadImage = async (file: File) => (await contentApi.uploadImage(scope.siteId, file)).url
/** 没有改动时直接退出编辑，不为相同内容新建版本；语言未知的文章仍需保存所选语言。 */
function saveDraft() {
  if (dirty.value || needsLanguage.value) void state.saveDraft()
  else state.exitEdit()
}

const contentPanel = computed<'generating' | 'failed' | 'editor'>(() => {
  if (currentVersion.value) return 'editor'
  if (stage.value === 'generating') return 'generating'
  if (stage.value === 'generation_failed') return 'failed'
  return 'editor'
})
const versionMenuLabel = computed(() => {
  const no = toNumber(displayedVersion.value?.versionNo)
  return no == null ? '版本' : `v${no}`
})
// 推荐渠道只对有正文、尚未归档的文章有意义（导入 / AI 引用发现的文章已在别处发布）。
const showChannels = computed(() => !!currentVersion.value && !archived.value)

// ---- 归档 / 恢复 ----
const archiveOpen = ref(false)
async function confirmArchive() {
  if (await state.archive()) archiveOpen.value = false
}

// ---- 退出编辑：有未保存修改时二次确认 ----
const exitOpen = ref(false)
function requestExit() {
  if (dirty.value) exitOpen.value = true
  else state.exitEdit()
}
function confirmExit() {
  exitOpen.value = false
  state.exitEdit()
}

// ---- 版本冲突 ----
async function copyDraft() {
  if (!conflict.value) return
  try {
    await copyText(draftClipboardText(conflict.value))
    toast.success('草稿已复制')
  } catch (failure) {
    toast.error(errorMessage(failure))
  }
}

// ---- 发布记录 / 停用链接 ----
const historyOpen = ref(false)
const disableTarget = ref<ArticlePublicationLink | null>(null)
const disableOpen = computed({
  get: () => !!disableTarget.value,
  set: (value) => {
    if (!value) disableTarget.value = null
  },
})
async function confirmDisable() {
  const link = disableTarget.value
  if (link && (await state.disableLink(link.linkId))) disableTarget.value = null
}

// ---- 引用证据 ----
const evidenceOpen = ref(false)
function openEvidence() {
  evidenceOpen.value = true
  void state.loadEvidence(true)
}

// 未保存的修改：站内跳转与刷新/关闭都提示。
onBeforeRouteLeave(() => {
  if (dirty.value && !window.confirm('有未保存的修改，确定离开吗？')) return false
  return true
})
function beforeUnload(event: BeforeUnloadEvent) {
  if (!dirty.value) return
  event.preventDefault()
  event.returnValue = ''
}
window.addEventListener('beforeunload', beforeUnload)
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))
</script>

<template>
  <div class="mx-auto flex max-w-[1400px] flex-col gap-4">
    <div v-if="!detail && (loading || !error)" class="space-y-4" aria-busy="true">
      <div class="space-y-3 rounded-xl border bg-card px-5 py-4">
        <Skeleton class="h-3 w-40" />
        <Skeleton class="h-7 w-2/3" />
        <Skeleton class="h-4 w-1/2" />
      </div>
      <div class="flex flex-col gap-5 rounded-xl border bg-card p-5 min-[1180px]:flex-row">
        <div class="flex-1 space-y-3">
          <Skeleton class="h-32 w-full rounded-lg" />
          <Skeleton class="h-80 w-full rounded-lg" />
        </div>
        <Skeleton class="h-72 w-full rounded-xl min-[1180px]:w-[360px]" />
      </div>
    </div>

    <div
      v-else-if="!detail"
      class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-10 text-center text-sm text-rose-700"
    >
      <p>{{ error }}</p>
      <div class="mt-3 flex justify-center gap-2">
        <Button variant="outline" size="sm" @click="state.reload">重试</Button>
        <Button variant="ghost" size="sm" as-child>
          <RouterLink :to="{ name: 'Content' }">返回文章列表</RouterLink>
        </Button>
      </div>
    </div>

    <template v-else-if="article">
      <p
        v-if="legacyStage"
        class="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
        role="status"
      >
        <AlertTriangle class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        API 未更新：当前 API 进程未返回文章阶段，页面显示的是估算阶段，重启 API 后刷新即可。
      </p>

      <div
        v-if="archived"
        class="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/60 px-4 py-2.5 text-sm"
        role="status"
      >
        <span class="text-muted-foreground">
          文章已归档，当前为只读；历史版本与发布链接均已保留。
        </span>
        <Button
          v-if="canEdit"
          variant="outline"
          size="sm"
          :disabled="!!busyAction"
          @click="state.restore"
        >
          <Loader2 v-if="busyAction === 'restore'" class="animate-spin" />
          <ArchiveRestore v-else />恢复
        </Button>
      </div>

      <DetailHeader
        v-model:language="languageChoice"
        :article="article"
        :stage="stage"
        :can-edit="canEdit"
        :blocked-reason="editBlockedReason"
        :saving="saving"
        :needs-language="needsLanguage"
        :can-export="!!currentVersion"
        :exporting="exporting"
        :busy="!!busyAction"
        :tag-catalog="tagCatalog"
        :tag-mapping="tagMapping"
        :tags-loading="tagsLoading"
        :tags-error="tagsError"
        :save-title="state.saveTitle"
        :save-tags="state.saveTags"
        :create-tag="state.createTag"
        @export="state.exportArticle"
        @archive="archiveOpen = true"
        @restore="state.restore"
        @load-tags="state.ensureTags()"
        @retry-tags="state.ensureTags(true)"
      />

      <section class="rounded-xl border bg-card">
        <div class="flex flex-col gap-5 p-5 min-[1180px]:flex-row min-[1180px]:items-start">
          <div class="min-w-0 flex-1 space-y-4">
            <ArticleInfoPanel :detail="detail" />
            <GenerationStatusPanel
              v-if="contentPanel === 'generating'"
              :detail="detail"
              kind="generating"
            />
            <GenerationStatusPanel
              v-else-if="contentPanel === 'failed'"
              :detail="detail"
              kind="failed"
            />
            <ArticleEditor
              v-else
              v-model:draft="draft"
              v-model:language="languageChoice"
              :version="displayedVersion"
              :viewing-history="viewingHistory"
              :editing="editing"
              :saving="saving"
              :can-edit="canEdit"
              :blocked-reason="editBlockedReason"
              :needs-language="needsLanguage"
              :upload-image="uploadImage"
              @start-edit="state.startEdit"
              @request-exit="requestExit"
              @save="saveDraft"
              @back-to-latest="state.viewVersion(null)"
            >
              <template #version>
                <DropdownMenu>
                  <DropdownMenuTrigger as-child>
                    <button
                      type="button"
                      class="inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 font-medium text-foreground/80 tabular-nums hover:bg-muted disabled:opacity-50"
                      :disabled="editing || versions.length < 2"
                      aria-label="切换版本"
                    >
                      {{ versionMenuLabel }}
                      <ChevronDown v-if="versions.length > 1" class="size-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" class="max-h-80 w-72 overflow-y-auto">
                    <DropdownMenuLabel class="text-xs text-muted-foreground">
                      版本记录（共 {{ versions.length }} 个）
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      v-for="version in versions"
                      :key="version.versionId"
                      class="text-xs"
                      @select="state.viewVersion(toNumber(version.versionNo))"
                    >
                      <Check
                        class="size-3.5"
                        :class="
                          version.versionId === displayedVersion?.versionId
                            ? 'opacity-100'
                            : 'opacity-0'
                        "
                      />
                      <span class="flex-1 truncate tabular-nums">
                        {{ versionOptionLabel(version, formatDate(version.createdAt)) }}
                      </span>
                      <span
                        v-if="toNumber(version.versionNo) === currentVersionNo"
                        class="rounded-sm bg-primary-soft px-1.5 text-xs text-primary"
                      >
                        最新
                      </span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </template>
            </ArticleEditor>
          </div>
          <aside class="w-full shrink-0 space-y-4 min-[1180px]:w-[360px]" aria-label="发布与追踪">
            <PublishPanel
              :detail="detail"
              :stage="stage"
              :tracking="tracking"
              :can-edit="canEdit"
              :can-manage-links="canManageLinks"
              :busy-action="busyAction"
              :monitor-enable-failed="monitorEnableFailed"
              :monitoring-plan-active="monitoringPlanActive"
              :citation="citation"
              :citation-loading="citationLoading"
              :citation-error="citationError"
              :add-links="state.addLinks"
              @open-history="historyOpen = true"
              @open-evidence="openEvidence"
              @set-monitor="state.setMonitor"
              @retry-citation="state.loadCitation"
            />
            <RecommendedChannels
              v-if="showChannels"
              :site-id="scope.siteId"
              :context-key="scope.key"
            />
          </aside>
        </div>
      </section>

      <PublicationHistorySheet
        v-model:open="historyOpen"
        :links="detail.publicationLinks"
        :can-disable="canEdit && !archived"
        :busy="!!busyAction"
        @disable="disableTarget = $event"
      />
      <CitationEvidenceSheet
        v-model:open="evidenceOpen"
        :items="evidence"
        :loading="evidenceLoading"
        :loaded="evidenceLoaded"
        :error="evidenceError"
        :has-more="!!evidenceCursor"
        :window-label="citationWindowLabel(citation)"
        @more="state.loadEvidence()"
        @retry="state.loadEvidence(true)"
      />
    </template>

    <ConfirmDialog
      v-model:open="archiveOpen"
      title="归档这篇文章？"
      description="归档后文章不再出现在默认列表，历史版本与发布链接都会保留，可随时恢复。"
      confirm-text="归档"
      destructive
      :busy="busyAction === 'archive'"
      @confirm="confirmArchive"
    />
    <ConfirmDialog
      v-model:open="exitOpen"
      title="放弃未保存的修改？"
      description="退出编辑后，本次修改不会保存。"
      confirm-text="放弃修改"
      destructive
      @confirm="confirmExit"
    />
    <ConfirmDialog
      v-model:open="disableOpen"
      title="停用该发布链接？"
      :description="`停用后不再用该链接追踪引用，已有证据保留；重新登记同一链接可恢复。\n${disableTarget?.urlOriginal ?? ''}`"
      confirm-text="停用"
      destructive
      :busy="busyAction === 'disable'"
      @confirm="confirmDisable"
    />
    <ConflictDialog
      :open="!!conflict"
      @dismiss="state.dismissConflict"
      @copy="copyDraft"
      @reload="state.reloadAfterConflict"
    />
  </div>
</template>
