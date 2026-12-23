<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Loader2, Sparkles } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import CandidateList from './CandidateList.vue'
import { KEYWORD_MAX, capExclusions, groupNameFrom, keywordError, normalizeKeyword } from './logic'
import type { Candidate, CandidatePick, KeywordExpansion } from './types'

/** 从核心词拓展：核心词即问题分组；每次生成 5 个行业词 + 5 个品牌口碑问题，结果按核心词累计。 */
const props = defineProps<{
  groupNames: readonly string[]
  /** 预填核心词（从分组行入口打开时）。 */
  initialKeyword?: string | null
  /** 当前已展示与已选、已有提问，用于换一批时排除。 */
  excluded: () => string[]
  /** 已在已选清单中的提问（规范化键）判定。 */
  isAdded: (content: string) => boolean
  expand: (keyword: string, excluded: string[], signal: AbortSignal) => Promise<KeywordExpansion>
  /** 引导内使用：不创建分组，隐藏分组相关说明。 */
  simple?: boolean
}>()
const emit = defineEmits<{ add: [items: CandidatePick[]] }>()

const keyword = ref('')
// 已有分组名超过核心词上限时：用前 20 字生成，结果仍归入原分组（不新建截短名的分组）。
const pinned = ref<{ keyword: string; group: string } | null>(null)
function applyKeyword(value: string) {
  const normalized = normalizeKeyword(value)
  const existing = props.groupNames.find((name) => normalizeKeyword(name) === normalized)
  if (existing && normalized.length > KEYWORD_MAX) {
    const short = normalized.slice(0, KEYWORD_MAX).trim()
    pinned.value = { keyword: short, group: existing }
    keyword.value = short
  } else {
    pinned.value = null
    keyword.value = value
  }
}
applyKeyword(props.initialKeyword ?? '')
const busy = ref(false)
const error = ref('')
const notice = ref('')
const candidates = ref<Candidate[]>([])
const checked = ref<string[]>([])
let controller: AbortController | undefined

watch(
  () => props.initialKeyword,
  (value) => {
    if (value) applyKeyword(value)
  },
)
// 从下拉选中超长的已有分组名时同样处理；手动改动核心词后解除固定分组。
watch(keyword, (value) => {
  if (pinned.value && normalizeKeyword(value) === pinned.value.keyword) return
  const normalized = normalizeKeyword(value)
  if (
    normalized.length > KEYWORD_MAX &&
    props.groupNames.some((name) => normalizeKeyword(name) === normalized)
  )
    applyKeyword(value)
  else pinned.value = null
})

const trimmed = computed(() => keyword.value.trim())
// 计数与后端同口径（NFKC + 空白折叠）。
const length = computed(() => normalizeKeyword(keyword.value).length)
const validation = computed(() => (trimmed.value ? keywordError(keyword.value) : ''))
const suggestions = computed(() => {
  const text = trimmed.value.toLowerCase()
  return props.groupNames.filter((name) => !text || name.toLowerCase().includes(text)).slice(0, 8)
})
const listed = computed(() =>
  candidates.value.map((candidate) => ({ ...candidate, added: props.isAdded(candidate.content) })),
)

async function run() {
  const message = keywordError(keyword.value)
  if (message) {
    error.value = message
    return
  }
  controller?.abort()
  const current = new AbortController()
  controller = current
  busy.value = true
  error.value = ''
  notice.value = ''
  const group = pinned.value?.group ?? groupNameFrom(trimmed.value)
  try {
    const shown = candidates.value.map((candidate) => candidate.content)
    const result = await props.expand(
      group,
      capExclusions([...props.excluded(), ...shown]),
      current.signal,
    )
    if (current.signal.aborted) return
    const fresh = [...result.industry, ...result.branded].map((item, index) => ({
      key: `${group}-${Date.now().toString(36)}-${index}`,
      content: item.prompt,
      groupName: group,
      branded: item.branded,
      note: item.intent ?? null,
    }))
    candidates.value = [...candidates.value, ...fresh]
    checked.value = [
      ...checked.value,
      ...fresh.filter((item) => !props.isAdded(item.content)).map((item) => item.key),
    ]
    const count = fresh.length
    if (result.partial) notice.value = `仅生成 ${count} 条，可稍后再试换一批`
  } catch (exception) {
    // 只看本次请求自己的 controller：取消后再次拓展时，旧请求的 CanceledError 不能清掉新请求的状态。
    if (current.signal.aborted) return
    error.value = exception instanceof Error ? exception.message : '拓展失败，请稍后重试'
  } finally {
    if (controller === current) busy.value = false
  }
}
function cancel() {
  controller?.abort()
  busy.value = false
}
function addChecked() {
  const picked = listed.value.filter(
    (candidate) => checked.value.includes(candidate.key) && !candidate.added,
  )
  if (!picked.length) return
  emit(
    'add',
    picked.map((candidate) => ({
      content: candidate.content,
      groupName: candidate.groupName,
      branded: candidate.branded,
    })),
  )
  checked.value = []
}
onBeforeUnmount(() => controller?.abort())
defineExpose({ cancel, hasCandidates: computed(() => candidates.value.length > 0) })
</script>

<template>
  <div class="space-y-3">
    <div v-if="simple" class="flex flex-wrap items-baseline justify-between gap-2">
      <p class="text-sm">
        <span class="font-medium">核心词</span>
        <span class="ml-2 text-muted-foreground">输入品类、产品或业务词</span>
      </p>
      <span
        class="text-xs tabular-nums"
        :class="length > KEYWORD_MAX ? 'text-destructive' : 'text-muted-foreground'"
      >
        {{ length }}/{{ KEYWORD_MAX }}
      </span>
    </div>
    <form class="flex flex-col gap-3 sm:flex-row" @submit.prevent="run">
      <div class="flex-1">
        <Input
          v-model="keyword"
          list="prompt-create-keyword-groups"
          :placeholder="simple ? '如：AI 写作工具' : '核心词或已有分组，如：AI 写作工具'"
          aria-label="核心词"
          :class="simple ? 'h-11' : ''"
          :aria-invalid="!!validation"
        />
        <datalist id="prompt-create-keyword-groups">
          <option v-for="name in suggestions" :key="name" :value="name" />
        </datalist>
      </div>
      <Button v-if="!busy" type="submit" :class="simple ? 'h-11 sm:w-48' : 'sm:w-36'" :disabled="!trimmed || !!validation">
        <Sparkles aria-hidden="true" /> {{ candidates.length ? '继续拓展' : simple ? '开始拓展核心词' : '拓展 10 个问题' }}
      </Button>
      <Button v-else type="button" variant="outline" :class="simple ? 'h-11 sm:w-48' : 'sm:w-36'" @click="cancel">
        <Loader2 class="animate-spin" aria-hidden="true" /> 生成中，点击取消
      </Button>
    </form>
    <p v-if="simple" class="text-xs text-muted-foreground">
      系统会围绕核心词生成 5 个行业词问题和 5 个结合当前品牌的口碑问题。
    </p>
    <p v-if="pinned" class="text-xs text-primary">
      分组名超过 {{ KEYWORD_MAX }} 字，已用前 {{ KEYWORD_MAX }} 字作为核心词生成；结果仍归入分组「{{
        pinned.group
      }}」。
    </p>
    <p v-if="validation || error" class="text-sm text-destructive" role="alert">
      {{ validation || error }}
    </p>
    <p v-if="notice" class="text-sm text-amber-700">{{ notice }}</p>
    <template v-if="listed.length">
      <CandidateList v-model="checked" :candidates="listed" />
      <div class="flex justify-end">
        <Button size="sm" :disabled="!checked.length" @click="addChecked"
          >加入已选清单（{{ checked.length }}）</Button
        >
      </div>
    </template>
  </div>
</template>
