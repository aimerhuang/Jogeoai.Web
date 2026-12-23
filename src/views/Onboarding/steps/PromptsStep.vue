<script setup lang="ts">
import { computed, ref } from 'vue'
import { useLocalStorage } from '@vueuse/core'
import { Lightbulb, Plus, X } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import TipsPanel from '@/views/Prompts/create/TipsPanel.vue'
import MethodCards from '@/views/Prompts/create/MethodCards.vue'
import KeywordExpandPane from '@/views/Prompts/create/KeywordExpandPane.vue'
import BatchImportPane from '@/views/Prompts/create/BatchImportPane.vue'
import { contentKey, type CreationMethod, type ImportRowDraft } from '@/views/Prompts/create/logic'
import type { CandidatePick } from '@/views/Prompts/create/types'
import { promptsApi } from '@/api/prompts'
import { selectionKey } from '@/utils/onboarding'
import QuickPromptsPane from '../parts/QuickPromptsPane.vue'
import { PROMPT_LIMIT } from '../logic'
import { useOnboardingFlow } from '../useOnboardingFlow'

/** 第 3 步：写法技巧 + 三种方式（AI 推荐 / 核心词拓展 / 批量导入）+ 已选与自定义输入。 */
const flow = useOnboardingFlow()
// 与「新增监测问题」弹窗共用收起状态。
const tipsOpen = useLocalStorage('jogeoai.promptCreate.tipsOpen', true)
const method = ref<CreationMethod>('ai')
const locale = computed(() => flow.brand.value?.defaultLocale || 'zh-CN')
const selectedKeys = computed(
  () => new Set(flow.selectedQuestions.value.map((question) => contentKey(question, locale.value))),
)
const noExisting: ReadonlySet<string> = new Set()

function isAdded(content: string) {
  return flow.selectedQuestions.value.some((q) => selectionKey(q) === selectionKey(content))
}
function excluded() {
  return [
    ...flow.selectedQuestions.value,
    ...flow.quickPrompts.items.value.map((item) => item.prompt),
  ]
}
function expand(keyword: string, excludedQuestions: string[], signal: AbortSignal) {
  return promptsApi.expandKeyword(
    flow.brand.value!.siteId,
    { keyword, excludedQuestions, locale: locale.value },
    signal,
  )
}
function addPicks(items: CandidatePick[]) {
  flow.addQuestions(items.map((item) => item.content))
}
function addImport(rows: ImportRowDraft[]) {
  flow.addQuestions(rows.map((row) => row.content))
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-4">
    <div class="flex items-center gap-3">
      <span
        class="rounded-md bg-primary-soft px-2 py-1 text-xs font-medium text-primary tabular-nums"
      >
        已选 {{ flow.selectedQuestions.value.length }}/{{ PROMPT_LIMIT }} 条
      </span>
      <span class="text-xs text-muted-foreground">创建完成后可在控制台继续添加</span>
      <Button
        variant="ghost"
        size="sm"
        class="ml-auto h-8"
        :aria-expanded="tipsOpen"
        @click="tipsOpen = !tipsOpen"
      >
        <Lightbulb aria-hidden="true" /> {{ tipsOpen ? '收起写法技巧' : '写法技巧' }}
      </Button>
    </div>

    <TipsPanel v-if="tipsOpen" />

    <section class="space-y-3" aria-labelledby="onboarding-method-title">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 id="onboarding-method-title" class="flex items-center gap-2 text-base font-semibold">
          <span
            class="flex size-6 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground"
            aria-hidden="true"
            >1</span
          >
          选择监测问题
        </h3>
        <span class="text-xs text-muted-foreground">选一种开始 · 随时可切换</span>
      </div>
      <MethodCards v-model="method" />
      <!-- 切换方式时保留各自的结果：用 v-show 而非 v-if。 -->
      <div v-show="method === 'ai'"><QuickPromptsPane /></div>
      <div v-show="method === 'keyword'">
        <KeywordExpandPane
          simple
          :group-names="[]"
          :excluded="excluded"
          :is-added="isAdded"
          :expand="expand"
          @add="addPicks"
        />
      </div>
      <div v-show="method === 'import'">
        <BatchImportPane
          simple
          :locale="locale"
          :existing-keys="noExisting"
          :selected-keys="selectedKeys"
          :groups="[]"
          @add="addImport"
        />
      </div>
    </section>

    <section class="space-y-2" aria-labelledby="onboarding-selected-title">
      <h3 id="onboarding-selected-title" class="text-sm font-semibold">
        已选提问（{{ flow.selectedQuestions.value.length }}/{{ PROMPT_LIMIT }}）
      </h3>
      <ul v-if="flow.selectedQuestions.value.length" class="space-y-2">
        <li
          v-for="question in flow.selectedQuestions.value"
          :key="question"
          class="flex items-center gap-3 rounded-xl border border-primary bg-primary-soft/60 px-4 py-3 text-sm"
        >
          <span class="flex-1 leading-snug">{{ question }}</span>
          <button
            type="button"
            class="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
            :aria-label="`移除提问：${question}`"
            :disabled="flow.busy.value"
            @click="flow.toggleQuestion(question)"
          >
            <X class="size-4" aria-hidden="true" />
          </button>
        </li>
      </ul>
      <p
        v-else
        class="rounded-xl border border-dashed px-4 py-4 text-center text-sm text-muted-foreground"
      >
        还没有选择提问：从上方候选中勾选，或在下方输入自定义提问。
      </p>
    </section>

    <form class="flex gap-2" @submit.prevent="flow.addCustomQuestion">
      <Input
        v-model="flow.customQuestion.value"
        class="h-11 flex-1 rounded-xl"
        placeholder="输入自定义提问"
        aria-label="自定义提问"
        maxlength="10000"
        :disabled="flow.busy.value || flow.selectedQuestions.value.length >= PROMPT_LIMIT"
      />
      <Button
        type="submit"
        variant="outline"
        size="icon-lg"
        class="size-11 rounded-xl"
        aria-label="添加自定义提问"
        :disabled="
          flow.busy.value ||
          !flow.customQuestion.value.trim() ||
          flow.selectedQuestions.value.length >= PROMPT_LIMIT
        "
      >
        <Plus />
      </Button>
    </form>
  </div>
</template>
