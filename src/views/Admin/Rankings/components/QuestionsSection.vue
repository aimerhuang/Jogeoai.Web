<script setup lang="ts">
import { computed, ref } from 'vue'
import { Pencil, Plus, Search } from 'lucide-vue-next'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { filterChipClass } from '@/components/common/filterChip'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { RankingQuestion, RankingQuestionChange } from '@/api/adminRankings'
import { LIMITS, questionChange, questionStatusLabel, type QuestionStats } from '../logic'
import QuestionDialog from './QuestionDialog.vue'

const props = defineProps<{
  questions: RankingQuestion[]
  stats: QuestionStats
  busy: boolean
  create: (content: string, category: string, isExample: boolean) => Promise<string | null>
  update: (
    questionId: string,
    change: RankingQuestionChange,
    success: string,
  ) => Promise<string | null>
}>()

type StatusFilter = 'all' | 'active' | 'disabled'
const statusFilter = ref<StatusFilter>('active')
const search = ref('')
const category = ref<string | null>(null)
const visible = computed(() => {
  const q = search.value.trim().toLowerCase()
  return props.questions.filter(
    (item) =>
      (statusFilter.value === 'all' || item.status === statusFilter.value) &&
      (!category.value || item.category === category.value) &&
      (!q || item.content.toLowerCase().includes(q)),
  )
})
const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'active', label: '启用' },
  { value: 'disabled', label: '已停用' },
  { value: 'all', label: '全部' },
]

const editing = ref<RankingQuestion | null>(null)
const creating = ref(false)
const dialogOpen = computed(() => creating.value || !!editing.value)
const examplesExcludingCurrent = computed(
  () =>
    props.stats.examples - (editing.value?.isExample && editing.value.status === 'active' ? 1 : 0),
)
function closeDialog() {
  creating.value = false
  editing.value = null
}
function save(content: string, nextCategory: string, isExample: boolean) {
  const question = editing.value
  if (!question) return props.create(content, nextCategory, isExample)
  return props.update(
    question.id,
    questionChange(question, content, nextCategory, isExample) ?? {},
    '问题已保存，从下一期采集起生效',
  )
}

// 停用 / 恢复需要确认；示例标记直接切换。
const toggling = ref<RankingQuestion | null>(null)
const toggleError = ref('')
const toggleDisable = computed(() => toggling.value?.status === 'active')
async function confirmToggle() {
  const question = toggling.value
  if (!question) return
  const disable = question.status === 'active'
  const failure = await props.update(
    question.id,
    { status: disable ? 'disabled' : 'active' },
    disable ? '问题已停用' : '问题已恢复',
  )
  if (failure) toggleError.value = failure
  else toggling.value = null
}
function openToggle(question: RankingQuestion) {
  toggleError.value = ''
  toggling.value = question
}
async function toggleExample(question: RankingQuestion) {
  await props.update(
    question.id,
    { isExample: !question.isExample },
    question.isExample ? '已取消示例标记' : '已设为公开示例',
  )
}
const exampleFull = computed(() => props.stats.examples >= LIMITS.examples)
const questionFull = computed(() => props.stats.active >= LIMITS.activeQuestions)
</script>

<template>
  <section class="rounded-xl border bg-card" aria-labelledby="ranking-questions-title">
    <div class="flex flex-wrap items-center gap-3 border-b px-4 py-3">
      <h3 id="ranking-questions-title" class="text-base font-semibold">问题集</h3>
      <span
        class="text-xs tabular-nums"
        :class="questionFull ? 'font-medium text-amber-700' : 'text-muted-foreground'"
      >
        启用 {{ stats.active }} / {{ LIMITS.activeQuestions }}
      </span>
      <span
        class="text-xs tabular-nums"
        :class="exampleFull ? 'font-medium text-amber-700' : 'text-muted-foreground'"
      >
        示例 {{ stats.examples }} / {{ LIMITS.examples }}
      </span>
      <span v-if="stats.disabled" class="text-xs text-muted-foreground tabular-nums">
        已停用 {{ stats.disabled }}
      </span>
      <Button
        class="ml-auto"
        size="sm"
        :disabled="busy || questionFull"
        :title="questionFull ? `启用的问题已达 ${LIMITS.activeQuestions} 个上限` : undefined"
        @click="creating = true"
      >
        <Plus />
        新增问题
      </Button>
    </div>
    <div class="flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
      <button
        v-for="item in STATUS_FILTERS"
        :key="item.value"
        type="button"
        :class="filterChipClass(statusFilter === item.value)"
        :aria-pressed="statusFilter === item.value"
        @click="statusFilter = item.value"
      >
        {{ item.label }}
      </button>
      <span class="mx-1 h-5 w-px bg-border" aria-hidden="true" />
      <button
        type="button"
        :class="filterChipClass(category === null)"
        :aria-pressed="category === null"
        @click="category = null"
      >
        全部分类
      </button>
      <button
        v-for="item in stats.categories"
        :key="item"
        type="button"
        :class="filterChipClass(category === item)"
        :aria-pressed="category === item"
        @click="category = item"
      >
        {{ item }}
      </button>
      <div class="relative ml-auto w-60">
        <Search
          class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          v-model="search"
          class="h-8 pl-8"
          placeholder="搜索问题文本"
          aria-label="搜索问题文本"
        />
      </div>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full min-w-[820px] text-sm">
        <thead class="bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th scope="col" class="px-4 py-2.5 text-left font-medium">问题</th>
            <th scope="col" class="px-3 py-2.5 text-left font-medium">分类</th>
            <th scope="col" class="px-3 py-2.5 text-left font-medium">示例</th>
            <th scope="col" class="px-3 py-2.5 text-left font-medium">状态</th>
            <th scope="col" class="px-4 py-2.5"><span class="sr-only">操作</span></th>
          </tr>
        </thead>
        <tbody v-if="!visible.length">
          <tr>
            <td colspan="5" class="px-4 py-10 text-center text-sm text-muted-foreground">
              {{
                questions.length
                  ? '没有符合条件的问题。'
                  : '还没有问题。启用榜单至少需要 1 个启用的问题。'
              }}
            </td>
          </tr>
        </tbody>
        <tbody v-else class="divide-y">
          <tr
            v-for="question in visible"
            :key="question.id"
            class="align-top"
            :class="question.status !== 'active' && 'text-muted-foreground'"
          >
            <td class="max-w-[560px] px-4 py-2.5 break-words">{{ question.content }}</td>
            <td class="px-3 py-2.5 whitespace-nowrap">
              <span :class="tagClass()">{{ question.category }}</span>
            </td>
            <td class="px-3 py-2.5 whitespace-nowrap">
              <span v-if="question.isExample" :class="tagClass('primary')">公开示例</span>
              <span v-else class="text-muted-foreground">—</span>
            </td>
            <td class="px-3 py-2.5 whitespace-nowrap">
              <span :class="tagClass(question.status === 'active' ? 'good' : 'neutral')">
                {{ questionStatusLabel(question.status) }}
              </span>
            </td>
            <td class="px-4 py-2.5 text-right whitespace-nowrap">
              <Button
                variant="ghost"
                size="sm"
                :disabled="busy"
                :aria-label="`编辑问题：${question.content}`"
                @click="editing = question"
              >
                <Pencil />
                编辑
              </Button>
              <Button
                v-if="question.status === 'active'"
                variant="ghost"
                size="sm"
                :disabled="busy || (!question.isExample && exampleFull)"
                :title="
                  !question.isExample && exampleFull
                    ? `示例问题最多 ${LIMITS.examples} 个`
                    : undefined
                "
                @click="toggleExample(question)"
              >
                {{ question.isExample ? '取消示例' : '设为示例' }}
              </Button>
              <Button variant="ghost" size="sm" :disabled="busy" @click="openToggle(question)">
                {{ question.status === 'active' ? '停用' : '恢复' }}
              </Button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p
      v-if="visible.length"
      class="border-t px-4 py-2.5 text-xs text-muted-foreground tabular-nums"
    >
      显示 {{ visible.length }} 个，共 {{ questions.length }} 个问题
    </p>

    <QuestionDialog
      :open="dialogOpen"
      :question="editing"
      :categories="stats.categories"
      :examples="examplesExcludingCurrent"
      :busy="busy"
      :save="save"
      @close="closeDialog"
    />
    <ConfirmDialog
      :open="!!toggling"
      :title="toggleDisable ? '停用这个问题' : '恢复这个问题'"
      :description="
        (toggleDisable
          ? '停用后从下一期采集起不再使用；已经开始采集的各期不受影响。'
          : `恢复后从下一期采集起使用；启用的问题最多 ${LIMITS.activeQuestions} 个。`) +
        `\n\n${toggling?.content ?? ''}`
      "
      :confirm-text="toggleDisable ? '确认停用' : '确认恢复'"
      :destructive="toggleDisable"
      :busy="busy"
      @update:open="(value) => !value && (toggling = null)"
      @confirm="confirmToggle"
    >
      <p
        v-if="toggleError"
        class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
        role="alert"
      >
        {{ toggleError }}
      </p>
    </ConfirmDialog>
  </section>
</template>
