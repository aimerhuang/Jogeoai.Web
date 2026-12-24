<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { toast } from 'vue-sonner'
import { ArrowLeft, CircleAlert, SlidersHorizontal } from 'lucide-vue-next'
import { contentApi } from '@/api/content'
import { Button } from '@/components/ui/button'
import { brandChangedSinceLastPage } from '@/composables/brandScope'
import { usePageScope } from '@/composables/usePageScope'
import { useUserStore } from '@/stores/user'
import { errorMessage } from '@/utils/request'
import { exportFileName, isNotFound, requireDocx } from '../detail/logic'
import { downloadBlob } from '../detail/useArticleDetail'
import { canWriteContent } from '../shared'
import ArticleTypeRow from './components/ArticleTypeRow.vue'
import CompetitorToggle from './components/CompetitorToggle.vue'
import KnowledgeRow from './components/KnowledgeRow.vue'
import PromptSelectCard from './components/PromptSelectCard.vue'
import RequirementsBox from './components/RequirementsBox.vue'
import SourceList from './components/SourceList.vue'
import StudioPreviewPane from './components/StudioPreviewPane.vue'
import StudioSection from './components/StudioSection.vue'
import StudioStepper from './components/StudioStepper.vue'
import StudioSubmitBar from './components/StudioSubmitBar.vue'
import WorkflowPanel from './components/WorkflowPanel.vue'
import { parseStudioQuery, sameStudioQuery, studioQuery } from './logic'
import { useArticleStudio } from './useArticleStudio'

// 顶部标题「文章创作」由 AppShell 按路由 meta 渲染。切换团队/品牌时 AppShell 重建本页，
// 旧实例作用域销毁会取消 prepare、轮询与文章请求；URL 中的问题/文章/任务 ID 属于原品牌，在此丢弃。
const route = useRoute(),
  router = useRouter()
const scope = usePageScope()
const user = useUserStore()
const canWrite = computed(() => canWriteContent(user.currentTenant?.role))

const parsed = parseStudioQuery(route.query)
const switched = brandChangedSinceLastPage(scope.siteId)
const initial = switched ? { promptId: '', articleId: '', taskId: '' } : parsed
if (switched && (parsed.promptId || parsed.articleId || parsed.taskId))
  void router.replace({ name: 'ContentStudio', query: {} })

const studio = useArticleStudio({
  contextKey: scope.contextKey,
  siteId: () => scope.siteId,
  canWrite: () => canWrite.value,
  initial,
  syncQuery: (state) => {
    const query = studioQuery(state)
    if (route.name === 'ContentStudio' && !sameStudioQuery(route.query, query))
      void router.replace({ name: 'ContentStudio', query })
  },
  isVisible: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
})
if (scope.siteId) studio.start()

function onVisibility() {
  if (document.visibilityState === 'visible') studio.pollNow()
}
onMounted(() => document.addEventListener('visibilitychange', onVisibility))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisibility))

// ---- 导出当前版本为 Word 文档 ----
const exporting = ref(false)
let disposed = false
onBeforeUnmount(() => {
  disposed = true
})
async function exportDocx() {
  const version = studio.article.value?.currentVersion
  const articleId = studio.article.value?.article.articleId
  if (!version || !articleId || exporting.value) return
  exporting.value = true
  try {
    const blob = requireDocx(await contentApi.exportDocx(scope.siteId, articleId))
    if (!disposed) downloadBlob(blob, exportFileName(version.title, 'docx'))
  } catch (failure) {
    if (!disposed) toast.error(isNotFound(failure) ? '当前没有可导出的版本' : errorMessage(failure))
  } finally {
    exporting.value = false
  }
}

const step = computed(() => studio.step.value)
const engineCount = computed(() => {
  const selected = studio.selected.value
  return selected && selected.promptId === studio.generation.value?.promptId
    ? selected.engineCount
    : null
})
function selectStep(target: 1 | 2) {
  if (target === 1) studio.adjustConfig()
  else studio.openStep2()
}
</script>

<template>
  <div class="mx-auto flex max-w-[1400px] flex-col gap-4">
    <div class="flex flex-wrap items-center gap-2">
      <Button variant="ghost" size="icon-sm" class="shrink-0 text-muted-foreground" as-child>
        <RouterLink :to="{ name: 'Content' }" aria-label="返回内容管理" title="返回内容管理">
          <ArrowLeft />
        </RouterLink>
      </Button>
      <template v-if="scope.siteId">
        <StudioStepper
          :step="step"
          :can-open-step2="studio.canOpenStep2.value"
          @select="selectStep"
        />
        <Button
          v-if="step === 2"
          variant="outline"
          size="sm"
          class="ml-auto"
          @click="studio.adjustConfig()"
        >
          <SlidersHorizontal />
          调整配置
        </Button>
      </template>
    </div>

    <p
      v-if="!scope.siteId"
      class="rounded-xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground"
    >
      请先在左侧选择一个品牌。
    </p>

    <template v-else>
      <!-- 第 1 步：创作准备。创作方式本期只有「智能学习」，作为表单标题，不做只有一项的 Tab。 -->
      <div v-if="step === 1" class="divide-y rounded-xl border bg-card">
        <header class="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-4 sm:px-6">
          <h2 class="text-base font-semibold">智能学习</h2>
          <p class="text-xs text-muted-foreground">
            按问题确定文章类型，参考该问题的高频引用源和品牌知识库生成文章。
          </p>
        </header>
        <StudioSection title="目标监测问题" required>
          <PromptSelectCard :studio="studio" />
        </StudioSection>
        <StudioSection
          v-if="!studio.selectedReady.value || studio.articleTypes.value"
          title="文章类型"
          hint="按问题自动判定，可手动调整"
        >
          <ArticleTypeRow :studio="studio" :can-write="canWrite" />
        </StudioSection>
        <StudioSection title="品牌知识库" hint="生成前请确认资料准确完整">
          <KnowledgeRow :studio="studio" />
        </StudioSection>
        <StudioSection title="加入竞品" hint="推荐开启，文章视角更中立">
          <CompetitorToggle :studio="studio" :site-id="scope.siteId" />
        </StudioSection>
        <StudioSection title="写作要求" hint="写作角度、目标读者、语气或需要覆盖的内容">
          <RequirementsBox :studio="studio" />
        </StudioSection>
        <StudioSection title="">
          <StudioSubmitBar :studio="studio" @submit="studio.submit()" />
        </StudioSection>
      </div>

      <!-- 第 2 步：写作与编辑 -->
      <div v-else class="grid grid-cols-1 items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div
          class="divide-y overflow-hidden rounded-xl border bg-card lg:sticky lg:top-4 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto"
        >
          <WorkflowPanel
            :generation="studio.generation.value"
            :engine-count="engineCount"
            :loading="studio.generationLoading.value"
          />
          <SourceList :generation="studio.generation.value" />
        </div>
        <div class="overflow-hidden rounded-xl border bg-card">
          <div
            v-if="studio.generationError.value"
            class="flex flex-wrap items-center gap-2 border-b bg-rose-50/60 px-4 py-2 text-xs text-rose-700"
            role="alert"
          >
            <CircleAlert class="size-3.5" aria-hidden="true" />
            {{ studio.generationError.value }}
            <button
              v-if="!studio.generationMissing.value"
              type="button"
              class="underline"
              @click="studio.pollNow()"
            >
              立即重试
            </button>
            <button v-else type="button" class="underline" @click="studio.adjustConfig()">
              返回创作准备
            </button>
          </div>
          <StudioPreviewPane
            :generation="studio.generation.value"
            :article="studio.article.value"
            :article-loading="studio.articleLoading.value"
            :article-error="studio.articleError.value"
            :exporting="exporting"
            @regenerate="studio.adjustConfig()"
            @export="exportDocx"
            @reload-article="studio.reloadArticle()"
          />
        </div>
      </div>
    </template>
  </div>
</template>
