<script setup lang="ts">
import { computed, ref } from 'vue'
import { Loader2, Pencil } from 'lucide-vue-next'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { LIMITS, parseTerms, validateExclusions } from '../logic'

const props = defineProps<{
  exclusions: string[]
  busy: boolean
  save: (exclusions: string[]) => Promise<string | null>
}>()

const editing = ref(false)
const text = ref('')
const error = ref('')
const terms = computed(() => parseTerms(text.value))

function start() {
  text.value = props.exclusions.join('\n')
  error.value = ''
  editing.value = true
}
async function submit() {
  const invalid = validateExclusions(terms.value)
  if (invalid) {
    error.value = invalid
    return
  }
  if (terms.value.join('\n') === props.exclusions.join('\n')) {
    editing.value = false
    return
  }
  const failure = await props.save(terms.value)
  if (failure) error.value = failure
  else editing.value = false
}
</script>

<template>
  <section class="rounded-xl border bg-card" aria-labelledby="ranking-exclusions-title">
    <div class="flex flex-wrap items-center gap-3 border-b px-4 py-3">
      <h3 id="ranking-exclusions-title" class="text-base font-semibold">排除词</h3>
      <span class="text-xs text-muted-foreground tabular-nums">
        {{ exclusions.length }} / {{ LIMITS.exclusions }} 个
      </span>
      <Button
        v-if="!editing"
        class="ml-auto"
        variant="outline"
        size="sm"
        :disabled="busy"
        @click="start"
      >
        <Pencil />
        编辑
      </Button>
    </div>
    <div class="space-y-3 px-4 py-3">
      <p class="text-xs text-muted-foreground">
        包含品牌名但不是在说该品牌的词（例如「王者荣耀」之于「荣耀」）。命中排除词的文字不算提及；不能与任何品牌的名称或别名相同。保存时整体替换，从下一次计算起生效。
      </p>
      <template v-if="editing">
        <Textarea
          v-model="text"
          rows="6"
          aria-label="排除词，每行一个"
          placeholder="每行一个，也可用逗号或顿号分隔"
          :disabled="busy"
        />
        <p
          class="text-xs tabular-nums"
          :class="terms.length > LIMITS.exclusions ? 'text-rose-700' : 'text-muted-foreground'"
        >
          保存后共 {{ terms.length }} / {{ LIMITS.exclusions }} 个；每个最多
          {{ LIMITS.exclusion }} 字，重复的行会自动去掉，清空后保存表示不使用排除词。
        </p>
        <p
          v-if="error"
          class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
          role="alert"
        >
          {{ error }}
        </p>
        <div class="flex justify-end gap-2">
          <Button variant="outline" size="sm" :disabled="busy" @click="editing = false">
            取消
          </Button>
          <Button size="sm" :disabled="busy" @click="submit">
            <Loader2 v-if="busy" class="animate-spin" />
            保存排除词
          </Button>
        </div>
      </template>
      <div v-else-if="exclusions.length" class="flex flex-wrap gap-1">
        <span v-for="term in exclusions" :key="term" :class="tagClass()">{{ term }}</span>
      </div>
      <p v-else class="text-sm text-muted-foreground">没有排除词。</p>
    </div>
  </section>
</template>
