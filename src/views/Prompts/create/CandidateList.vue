<script setup lang="ts">
import { computed } from 'vue'
import { Checkbox } from '@/components/ui/checkbox'
import type { Candidate } from './types'

/** 候选问题勾选列表（AI 推荐与核心词拓展共用），按分组展示。 */
const props = defineProps<{ candidates: readonly Candidate[] }>()
const checked = defineModel<string[]>({ required: true })

const groups = computed(() => {
  const map = new Map<string, Candidate[]>()
  for (const candidate of props.candidates) {
    const list = map.get(candidate.groupName) ?? []
    list.push(candidate)
    map.set(candidate.groupName, list)
  }
  return [...map.entries()].map(([name, items]) => ({ name, items }))
})
const selectable = computed(() => props.candidates.filter((candidate) => !candidate.added))
const allChecked = computed(
  () => selectable.value.length > 0 && selectable.value.every((candidate) => checked.value.includes(candidate.key)),
)

function toggle(key: string, value: boolean | 'indeterminate') {
  checked.value = value === true ? [...new Set([...checked.value, key])] : checked.value.filter((item) => item !== key)
}
function toggleAll(value: boolean | 'indeterminate') {
  checked.value = value === true ? selectable.value.map((candidate) => candidate.key) : []
}
</script>

<template>
  <div class="space-y-3">
    <label class="flex items-center gap-2 text-sm">
      <Checkbox :model-value="allChecked" :disabled="!selectable.length" @update:model-value="toggleAll" />
      全选（{{ checked.length }}/{{ selectable.length }}）
    </label>
    <div v-for="group in groups" :key="group.name" class="rounded-lg border">
      <p class="border-b bg-muted/30 px-3 py-2 text-sm font-medium">{{ group.name }}</p>
      <ul class="divide-y">
        <li v-for="candidate in group.items" :key="candidate.key">
          <label
            class="flex items-start gap-2.5 px-3 py-2.5 text-sm"
            :class="candidate.added ? 'opacity-60' : 'cursor-pointer hover:bg-muted/30'"
          >
            <Checkbox
              class="mt-0.5"
              :model-value="candidate.added || checked.includes(candidate.key)"
              :disabled="candidate.added"
              @update:model-value="toggle(candidate.key, $event)"
            />
            <span class="flex-1 space-y-0.5">
              <span class="block">{{ candidate.content }}</span>
              <span v-if="candidate.note" class="block text-xs text-muted-foreground">{{ candidate.note }}</span>
            </span>
            <span
              class="shrink-0 rounded px-1.5 py-0.5 text-xs"
              :class="candidate.branded ? 'bg-primary-soft text-primary' : 'bg-muted text-foreground/80'"
            >
              {{ candidate.branded ? '品牌词' : '行业词' }}
            </span>
            <span v-if="candidate.added" class="shrink-0 text-xs text-muted-foreground">已加入</span>
          </label>
        </li>
      </ul>
    </div>
  </div>
</template>
