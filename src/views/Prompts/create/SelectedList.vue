<script setup lang="ts">
import { computed } from 'vue'
import { Trash2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { domesticNotice, domesticPromptIssue } from '../domesticEligibility'
import GroupPicker from './GroupPicker.vue'
import {
  SELECTED_ISSUE_TEXT,
  groupNameFrom,
  pendingGroupNames,
  selectedIssues,
  type BrandedStatus,
  type GroupRef,
  type SelectedPrompt,
} from './logic'
import type { ScopeTarget } from './types'

/**
 * 已选问题清单：平铺，每行可改文字、分组、类型或移除；不能采集国内平台的逐条提示原因，不阻止创建。
 * 分组从品牌已有分组（含空分组）与本批将新建的分组中选，也可输入新名；选「默认」即等于提问句，改提问句时默认分组跟着变。
 */
const props = defineProps<{
  locale: string
  groups: readonly GroupRef[]
  existingKeys: ReadonlySet<string>
  /** 当前所选的 AI 平台，决定国内平台提示的措辞。 */
  targets: readonly ScopeTarget[]
}>()
const items = defineModel<SelectedPrompt[]>({ required: true })

const issues = computed(() => selectedIssues(items.value, props.locale, props.existingKeys))
const pendingNames = computed(() => pendingGroupNames(items.value))

const domesticNotices = computed(
  () =>
    new Map(
      items.value
        .filter((item) => item.content.trim())
        .map((item) => [item.key, domesticNotice(domesticPromptIssue(item.content), props.targets)]),
    ),
)

const isDefaultGroup = (item: SelectedPrompt) => item.groupName === groupNameFrom(item.content)

function patch(key: string, change: Partial<SelectedPrompt>) {
  items.value = items.value.map((item) => (item.key === key ? { ...item, ...change } : item))
}
function setContent(item: SelectedPrompt, content: string) {
  patch(item.key, isDefaultGroup(item) ? { content, groupName: groupNameFrom(content) } : { content })
}
function setBranded(key: string, branded: BrandedStatus) {
  patch(key, { branded, brandedManual: true })
}
// 选「默认」('') 即回到默认分组（等于提问句）。
function setGroup(item: SelectedPrompt, name: string) {
  const value = groupNameFrom(name) || groupNameFrom(item.content)
  if (item.groupName !== value) patch(item.key, { groupName: value })
}
function remove(key: string) {
  items.value = items.value.filter((item) => item.key !== key)
}
</script>

<template>
  <section v-if="items.length" class="space-y-2" aria-label="已选问题">
    <div class="flex items-center justify-between gap-2">
      <p class="text-sm font-medium">
        已选 <span class="tabular-nums">{{ items.length }}</span> 条
      </p>
      <Button variant="ghost" size="sm" class="h-7 text-muted-foreground" @click="items = []">清空</Button>
    </div>
    <ul class="divide-y rounded-lg border">
      <li v-for="item in items" :key="item.key" class="px-3 py-2">
        <div class="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <Input
            :model-value="item.content"
            class="h-8 min-w-0 flex-1 basis-full sm:basis-auto"
            maxlength="10000"
            aria-label="提问内容"
            @update:model-value="setContent(item, String($event))"
          />
          <GroupPicker
            :model-value="isDefaultGroup(item) ? '' : item.groupName"
            :groups="groups"
            :pending-names="pendingNames"
            aria-label="分组（默认等于提问句）"
            trigger-class="w-32 shrink-0"
            @update:model-value="setGroup(item, $event)"
          />
          <div class="flex shrink-0 overflow-hidden rounded-lg border text-xs" role="radiogroup" aria-label="问题类型">
            <button
              v-for="option in [
                { value: 'unbranded' as const, label: '行业词' },
                { value: 'branded' as const, label: '品牌词' },
              ]"
              :key="option.value"
              type="button"
              role="radio"
              :aria-checked="item.branded === option.value"
              class="px-2 py-1.5"
              :class="item.branded === option.value ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'"
              @click="setBranded(item.key, option.value)"
            >
              {{ option.label }}
            </button>
          </div>
          <Button variant="ghost" size="icon" class="size-8 shrink-0" aria-label="移除" @click="remove(item.key)">
            <Trash2 />
          </Button>
        </div>
        <p v-if="issues.get(item.key)" class="mt-1 text-xs text-destructive">
          {{ SELECTED_ISSUE_TEXT[issues.get(item.key)!] }}
        </p>
        <p v-if="domesticNotices.get(item.key)" class="mt-1 text-xs text-amber-700">
          {{ domesticNotices.get(item.key) }}
        </p>
      </li>
    </ul>
  </section>
</template>
