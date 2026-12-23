<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Ellipsis,
  Loader2,
  Plus,
  TriangleAlert,
} from 'lucide-vue-next'
import type { ArticleModel } from '@/api/modelConfig'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Switch } from '@/components/ui/switch'
import { formatNumber } from '@/utils/format'
import ArticleModelSheet from '../components/ArticleModelSheet.vue'
import { useModelConfig } from '../context'
import {
  ARTICLE_MODEL_LIMIT,
  articleModelDraft,
  articleModelStatus,
  maskedHint,
  usableArticleModels,
  type ArticleModelDraft,
} from '../logic'

const { page } = useModelConfig()
const { articleModels, busy, feedback, forbidden } = page

const rows = computed(() =>
  (articleModels.data?.items ?? []).map((model) => ({
    model,
    status: articleModelStatus(model),
    hint: maskedHint(model.credentialHint),
  })),
)
/** 实际会被依次调用的模型（启用且有 Key），用于顶部的回退链示意。 */
const chain = computed(() => rows.value.filter((row) => row.status.label === '可用'))
const limitReached = computed(() => rows.value.length >= ARTICLE_MODEL_LIMIT)
const locked = computed(() => busy('article-models') || articleModels.loading)

type Editor = { model: ArticleModel | null; draft: ArticleModelDraft }
const editor = shallowRef<Editor | null>(null)
function edit(model: ArticleModel | null) {
  const list = articleModels.data
  if (!list?.migrated || (!model && limitReached.value)) return
  page.clearFeedback('article-models')
  editor.value = { model, draft: articleModelDraft(model, list.items) }
}
const save = (form: ArticleModelDraft) =>
  page.saveArticleModel(editor.value?.model?.id ?? null, form)
/** 行内启停：整行写入当前值，Key 留空即保留原 Key。 */
function setEnabled(model: ArticleModel, enabled: boolean) {
  page.clearFeedback('article-models')
  void page.saveArticleModel(model.id, { ...articleModelDraft(model), enabled })
}
function move(model: ArticleModel, direction: -1 | 1) {
  page.clearFeedback('article-models')
  void page.moveArticleModel(model.id, direction)
}

const pendingDelete = shallowRef<ArticleModel | null>(null)
function askDelete(model: ArticleModel) {
  page.clearFeedback('article-models')
  pendingDelete.value = model
}
const deleteDescription = computed(() => {
  const target = pendingDelete.value
  if (!target) return ''
  const rest = (articleModels.data?.items ?? []).filter((model) => model.id !== target.id)
  const lines = ['删除后不可恢复；已生成文章的版本记录不受影响。']
  if (usableArticleModels(rest) === 0)
    lines.push('删除后没有可用的文章写作模型，文章生成与智能微调将不可用。')
  return lines.join('\n')
})
function closeDialogs() {
  editor.value = null
  pendingDelete.value = null
  page.clearFeedback('article-models')
}
async function confirmDelete() {
  const target = pendingDelete.value
  if (!target || busy('article-models')) return
  if (await page.deleteArticleModel(target.id)) pendingDelete.value = null
}
watch(forbidden, (denied) => denied && closeDialogs())
</script>

<template>
  <div class="space-y-5">
    <p v-if="articleModels.error" role="alert" class="rounded-xl border bg-card p-4 text-sm">
      {{ articleModels.error }}
      <Button variant="link" size="sm" @click="articleModels.reload()">重试</Button>
    </p>
    <p
      v-else-if="!articleModels.data"
      role="status"
      class="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm text-muted-foreground"
    >
      <Loader2 class="size-4 animate-spin" />正在读取文章写作模型…
    </p>
    <p
      v-else-if="!articleModels.data.migrated"
      role="status"
      class="rounded-xl border bg-card p-4 text-sm text-muted-foreground"
    >
      需先执行迁移 058 才能管理文章写作模型；在此之前，文章写作、结构提取与智能微调沿用「功能模型 ›
      文章联网搜索」的 DeepSeek 配置。
    </p>
    <template v-else>
      <!-- 回退链 -->
      <section
        aria-labelledby="article-chain-heading"
        class="rounded-xl border bg-card px-4 py-4 sm:px-5"
      >
        <h3 id="article-chain-heading" class="text-xs font-medium text-muted-foreground">
          实际调用顺序
        </h3>
        <ol v-if="chain.length" class="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-2">
          <li v-for="(row, index) in chain" :key="row.model.id" class="flex items-center gap-1.5">
            <ChevronRight v-if="index" class="size-4 text-muted-foreground" aria-hidden="true" />
            <span
              class="inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-sm"
              :class="index === 0 && 'border-primary/30 bg-primary-soft'"
            >
              <span class="text-xs text-muted-foreground tabular-nums">{{ index + 1 }}</span>
              <span class="font-medium">{{ row.model.name }}</span>
            </span>
          </li>
        </ol>
        <p v-else role="status" class="mt-2.5 flex items-center gap-2 text-sm">
          <TriangleAlert class="size-4 shrink-0 text-amber-600" />
          {{
            rows.length
              ? '没有已启用且配置了 Key 的文章写作模型，文章生成与智能微调不可用。'
              : '未配置文章写作模型，文章生成与智能微调不可用。'
          }}
        </p>
        <p v-if="chain.length" class="mt-2 text-xs text-muted-foreground">
          第一个失败时自动改用下一个；已停用或缺少 Key 的模型不参与。
        </p>
      </section>

      <section aria-labelledby="article-list-heading" class="rounded-xl border bg-card">
        <header
          class="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5"
        >
          <div>
            <h3 id="article-list-heading" class="text-base font-semibold">全部模型</h3>
            <p class="mt-0.5 text-xs text-muted-foreground tabular-nums">
              按优先级从小到大排列 · {{ formatNumber(rows.length) }} / {{ ARTICLE_MODEL_LIMIT }}
              <template v-if="limitReached"> · 已达上限，删除后才能新增</template>
            </p>
          </div>
          <Button size="sm" :disabled="limitReached || locked" @click="edit(null)"
            ><Plus />新增模型</Button
          >
        </header>
        <p
          v-if="feedback('article-models') && !editor && !pendingDelete"
          role="alert"
          class="border-b px-4 py-3 text-sm text-destructive sm:px-5"
        >
          {{ feedback('article-models') }}
        </p>
        <ol v-if="rows.length" aria-label="文章写作模型（按调用顺序）" class="divide-y">
          <li
            v-for="(row, index) in rows"
            :key="row.model.id"
            :aria-label="row.model.name"
            class="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-5"
            :class="{ 'bg-muted/30': !row.model.enabled }"
          >
            <span
              class="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-muted/40 text-sm font-semibold tabular-nums"
              :title="`优先级 ${row.model.priority}`"
              >{{ index + 1 }}</span
            >
            <div class="min-w-0 flex-1 basis-56" :class="{ 'opacity-60': !row.model.enabled }">
              <p class="flex flex-wrap items-center gap-2 text-sm font-medium">
                <span class="break-all">{{ row.model.name }}</span
                ><span :class="tagClass(row.status.tone)">{{ row.status.label }}</span>
                <span v-if="row.status.reason" class="text-xs font-normal text-muted-foreground">{{
                  row.status.reason
                }}</span>
              </p>
              <p
                class="mt-0.5 truncate text-xs text-muted-foreground tabular-nums"
                :title="row.model.apiUrl"
              >
                {{ row.model.model }} · Key <span class="font-mono">{{ row.hint }}</span> · 超时
                {{ row.model.timeoutSeconds }} 秒<template v-if="row.model.disableThinking">
                  · 关闭思考</template
                >
              </p>
            </div>
            <div class="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon-sm"
                :disabled="locked || index === 0"
                :aria-label="`上移${row.model.name}`"
                @click="move(row.model, -1)"
                ><ArrowUp
              /></Button>
              <Button
                variant="ghost"
                size="icon-sm"
                :disabled="locked || index === rows.length - 1"
                :aria-label="`下移${row.model.name}`"
                @click="move(row.model, 1)"
                ><ArrowDown
              /></Button>
              <Switch
                class="mx-2"
                :model-value="row.model.enabled"
                :disabled="locked"
                :aria-label="`启用${row.model.name}`"
                @update:model-value="(value) => setEnabled(row.model, value)"
              />
              <Button
                variant="outline"
                size="sm"
                :disabled="locked"
                :aria-label="`编辑${row.model.name}`"
                @click="edit(row.model)"
                >编辑</Button
              >
              <DropdownMenu>
                <DropdownMenuTrigger as-child
                  ><Button
                    variant="ghost"
                    size="icon-sm"
                    :disabled="locked"
                    :aria-label="`更多操作：${row.model.name}`"
                    ><Ellipsis /></Button
                ></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    class="text-destructive focus:text-destructive"
                    @select="askDelete(row.model)"
                    >删除</DropdownMenuItem
                  >
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </li>
        </ol>
        <p v-else class="px-4 py-8 text-center text-sm text-muted-foreground sm:px-5">
          还没有文章写作模型，点击「新增模型」添加第一个。
        </p>
      </section>
    </template>

    <ArticleModelSheet
      v-if="editor"
      :key="editor.model?.id ?? 'new'"
      v-bind="editor"
      :busy="busy('article-models')"
      :feedback="feedback('article-models')"
      :save="save"
      @close="closeDialogs"
    />
    <ConfirmDialog
      v-if="pendingDelete"
      open
      destructive
      :busy="busy('article-models')"
      :title="`删除文章写作模型「${pendingDelete.name}」？`"
      :description="deleteDescription"
      confirm-text="删除"
      @update:open="(open) => !open && !busy('article-models') && closeDialogs()"
      @confirm="confirmDelete"
    >
      <p v-if="feedback('article-models')" role="alert" class="text-sm text-destructive">
        {{ feedback('article-models') }}
      </p>
    </ConfirmDialog>
  </div>
</template>
