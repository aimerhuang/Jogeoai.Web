<script setup lang="ts">
import { computed, ref } from 'vue'
import { toast } from 'vue-sonner'
import { Link2, Loader2, Pause, Play, RotateCcw } from 'lucide-vue-next'
import type { Article, ArticleMonitorStatus, ArticlePublicationLink } from '@/api/content'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import PublicationLinkForm from '../detail/components/PublicationLinkForm.vue'
import PublicationLinkList from '../detail/components/PublicationLinkList.vue'
import { activeLinkCount, linkDialogTrackingHint, type LinkFailure } from '../detail/logic'
import { defaultArticleDetailApi, useArticleDetail } from '../detail/useArticleDetail'
import { articleDisplayTitle } from '../logic'

/**
 * 列表行「管理发布链接 / 关联发布链接」弹框：包装详情页的 useArticleDetail（不读引用结果与监控计划），
 * 复用其登记链接（未追踪时自动开启追踪）、停用链接与追踪开关，以及详情页的链接表单与链接列表组件。
 * 网址只在本弹框内显示。由页面以 v-if + key 每次打开重新挂载；写操作成功后发出 changed，由页面刷新该行。
 */
const props = defineProps<{
  article: Article
  siteId: string
  contextKey: string
  role: string | null | undefined
  userId: string | null | undefined
}>()
const emit = defineEmits<{ changed: []; missing: [] }>()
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
  // 只用链接与追踪能力：不读引用结果，也不查询每日监控计划。
  api: { ...defaultArticleDetailApi, monitoringPlan: undefined },
  withCitation: false,
})
const {
  detail,
  loading,
  error,
  archived,
  canEdit,
  canManageLinks,
  tracking,
  busyAction,
  monitorEnableFailed,
} = state

const hadLink = !!props.article.primaryLink
const title = computed(() => articleDisplayTitle(props.article))
const links = computed(() => detail.value?.publicationLinks ?? [])
const activeLinks = computed(() => activeLinkCount(links.value))
const linkBlockedReason = computed(() => {
  if (!detail.value || canManageLinks.value) return ''
  if (!canEdit.value) return '当前账号不能修改这篇文章的发布链接'
  if (archived.value) return '文章已归档，不能登记链接'
  return '文章生成完成后才能登记发布链接'
})

// 弹框不显示引用结果：「已追踪」提示不说「引用结果见下方」。
const trackingHint = computed(() => linkDialogTrackingHint(tracking.value))

// 写操作进行中不允许关闭（Esc、遮罩、关闭按钮），避免表单卸载后结果无处显示。
function onOpenChange(value: boolean) {
  if (value || !busyAction.value) open.value = value
}

// 还没有任何登记链接时直接展开表单。
const formOpen = ref(!hadLink)
const showForm = computed(() => formOpen.value || (!!detail.value && !links.value.length))
/** 登记成功（含「已登记但开启追踪失败」）由这里通知页面刷新该行，不依赖表单是否仍挂载。 */
async function addLinks(urls: string[]): Promise<LinkFailure[]> {
  // 部分失败时表单要留着显示原因，不随已登记的链接收起。
  formOpen.value = true
  const failures = await state.addLinks(urls)
  if (!failures.length) formOpen.value = false
  if (failures.length < urls.length) emit('changed')
  return failures
}

async function setMonitor(status: ArticleMonitorStatus) {
  if (await state.setMonitor(status)) emit('changed')
}

const disableTarget = ref<ArticlePublicationLink | null>(null)
const disableOpen = computed({
  get: () => !!disableTarget.value,
  set: (value) => {
    if (!value) disableTarget.value = null
  },
})
async function confirmDisable() {
  const link = disableTarget.value
  if (link && (await state.disableLink(link.linkId))) {
    disableTarget.value = null
    emit('changed')
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="onOpenChange">
    <DialogContent class="max-h-[85vh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{ hadLink ? '管理发布链接' : '关联发布链接' }}</DialogTitle>
        <DialogDescription class="line-clamp-2 break-words">{{ title }}</DialogDescription>
      </DialogHeader>

      <div v-if="!detail && (loading || !error)" class="space-y-2" aria-busy="true">
        <Skeleton class="h-10 w-full rounded-lg" />
        <Skeleton class="h-20 w-full rounded-lg" />
      </div>
      <div
        v-else-if="!detail"
        class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-4 text-center text-sm text-rose-700"
        role="alert"
      >
        <p>{{ error }}</p>
        <Button variant="outline" size="sm" class="mt-2" @click="state.reload">重试</Button>
      </div>

      <div v-else class="space-y-4">
        <!-- 追踪状态（与详情「发布与追踪」同口径） -->
        <div class="rounded-lg border px-3 py-2.5">
          <div class="flex items-center justify-between gap-2">
            <span class="truncate text-sm font-medium">{{ tracking.label }}</span>
            <Button
              v-if="tracking.action && canEdit && !archived"
              :variant="tracking.action.status === 'paused' ? 'ghost' : 'outline'"
              size="sm"
              :disabled="!!busyAction"
              @click="setMonitor(tracking.action.status)"
            >
              <Loader2 v-if="busyAction === 'monitor'" class="animate-spin" />
              <Pause v-else-if="tracking.action.status === 'paused'" />
              <RotateCcw v-else-if="tracking.kind === 'paused'" />
              <Play v-else />
              {{ tracking.action.label }}
            </Button>
          </div>
          <p v-if="trackingHint" class="mt-1 text-xs text-muted-foreground">{{ trackingHint }}</p>
          <p
            v-if="monitorEnableFailed && tracking.kind === 'not_started'"
            class="mt-1 text-xs text-amber-700"
            role="status"
          >
            链接已登记，但开启追踪失败，请点击「开启追踪」重试。
          </p>
        </div>

        <!-- 添加链接 -->
        <template v-if="canManageLinks">
          <PublicationLinkForm
            v-if="showForm"
            id-prefix="row-publication"
            class="rounded-lg border bg-muted/30 p-3"
            :active-links="activeLinks"
            :add-links="addLinks"
            :submitting="busyAction === 'link'"
            @cancel="formOpen = false"
          />
          <Button v-else variant="outline" class="w-full rounded-full" @click="formOpen = true">
            <Link2 />添加发布链接
          </Button>
        </template>
        <p v-else-if="linkBlockedReason" class="text-xs text-muted-foreground">
          {{ linkBlockedReason }}
        </p>

        <!-- 已登记链接 -->
        <section v-if="links.length" class="space-y-2" aria-label="已登记的发布链接">
          <h3 class="text-xs font-medium text-muted-foreground">
            已登记链接（<span class="tabular-nums">{{ activeLinks }}/{{ links.length }}</span
            >）
          </h3>
          <PublicationLinkList
            :links="links"
            :can-disable="canEdit && !archived"
            :busy="!!busyAction"
            @disable="disableTarget = $event"
          />
        </section>
      </div>

      <DialogFooter>
        <Button variant="outline" :disabled="!!busyAction" @click="open = false">关闭</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <ConfirmDialog
    v-model:open="disableOpen"
    title="停用该发布链接？"
    :description="`停用后不再用该链接追踪引用，已有证据保留；重新登记同一链接可恢复。\n${disableTarget?.urlOriginal ?? ''}`"
    confirm-text="停用"
    destructive
    :busy="busyAction === 'disable'"
    @confirm="confirmDisable"
  />
</template>
