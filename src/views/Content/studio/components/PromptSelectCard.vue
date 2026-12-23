<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, ChevronDown, Loader2, Search } from 'lucide-vue-next'
import { RouterLink } from 'vue-router'
import { tagClass } from '@/components/common/tag'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { brandedLabel, goalBasisText, goalLabel, groupStudioPrompts } from '../logic'
import type { ArticleStudio } from '../useArticleStudio'

/** 选择目标监测问题：下拉选择框（分组、搜索），选中后在下方显示分组和本次优化目标。 */
const props = defineProps<{ studio: ArticleStudio }>()

const open = ref(false)
const query = ref('')
watch(open, (value) => {
  if (!value) query.value = ''
})
const groups = computed(() => groupStudioPrompts(props.studio.prompts.value, query.value))
const current = computed(() => props.studio.currentPrompt.value)
const selected = computed(() =>
  props.studio.selectedReady.value ? props.studio.selected.value : null,
)
const brandedStatus = computed(
  () => selected.value?.brandedStatus ?? current.value?.brandedStatus ?? '',
)
const empty = computed(() => !props.studio.listLoading.value && !props.studio.prompts.value.length)
const placeholder = computed(() => {
  if (props.studio.listLoading.value) return '正在读取监测问题…'
  return empty.value ? '暂无可选的监测问题' : '请选择一个要优化的监测问题'
})

function choose(id: string) {
  open.value = false
  props.studio.selectPrompt(id)
}
</script>

<template>
  <div>
    <Popover v-model:open="open">
      <PopoverTrigger as-child>
        <button
          type="button"
          class="flex min-h-9 w-full items-center gap-2 rounded-lg border bg-card px-3 py-1.5 text-left text-sm transition-colors outline-none hover:bg-muted/60 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60 aria-expanded:border-primary/40"
          aria-label="目标监测问题"
          :disabled="!studio.prompts.value.length"
        >
          <span
            :class="
              cn('min-w-0 flex-1 break-words', !studio.promptText.value && 'text-muted-foreground')
            "
          >
            {{ studio.promptText.value || placeholder }}
          </span>
          <span v-if="studio.promptText.value && brandedStatus" :class="tagClass()">
            {{ brandedLabel(brandedStatus) }}
          </span>
          <ChevronDown class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        class="w-(--reka-popover-trigger-width) min-w-[min(92vw,320px)] gap-0 p-0"
      >
        <label class="flex items-center gap-2 border-b px-3 py-2 text-sm">
          <Search class="size-4 text-muted-foreground" aria-hidden="true" />
          <input
            v-model="query"
            type="search"
            class="h-7 min-w-0 flex-1 bg-transparent outline-none"
            placeholder="搜索监测问题"
            aria-label="搜索监测问题"
          />
        </label>
        <div class="max-h-80 overflow-y-auto py-1" role="listbox" aria-label="监测问题">
          <p v-if="!groups.length" class="px-3 py-6 text-center text-xs text-muted-foreground">
            没有匹配的监测问题
          </p>
          <div v-for="group in groups" :key="group.key" class="py-1">
            <p class="flex items-center gap-1.5 px-3 py-1 text-xs text-muted-foreground">
              {{ group.name }}
              <span class="tabular-nums">{{ group.prompts.length }}</span>
            </p>
            <button
              v-for="prompt in group.prompts"
              :key="prompt.promptId"
              type="button"
              role="option"
              :aria-selected="prompt.promptId === studio.promptId.value"
              class="flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-muted/60"
              @click="choose(prompt.promptId)"
            >
              <Check
                :class="
                  cn(
                    'mt-0.5 size-4 shrink-0 text-primary',
                    prompt.promptId === studio.promptId.value ? 'opacity-100' : 'opacity-0',
                  )
                "
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 break-words">{{ prompt.text }}</span>
              <span class="shrink-0 text-xs text-muted-foreground">
                {{ brandedLabel(prompt.brandedStatus) }}
              </span>
            </button>
          </div>
        </div>
      </PopoverContent>
    </Popover>

    <p v-if="empty && !studio.listError.value" class="mt-2 text-xs text-muted-foreground">
      当前品牌没有启用中的监测问题，
      <RouterLink :to="{ name: 'Prompts' }" class="text-primary underline">去添加</RouterLink>
    </p>

    <p
      v-if="studio.listError.value"
      class="mt-2 flex flex-wrap items-center gap-2 text-xs text-rose-700"
      role="alert"
    >
      读取监测问题失败：{{ studio.listError.value }}
      <button type="button" class="underline" @click="studio.refreshSelected()">重试</button>
    </p>
    <p
      v-if="studio.selectedError.value"
      class="mt-2 flex flex-wrap items-center gap-2 text-xs text-rose-700"
      role="alert"
    >
      读取创作资料失败：{{ studio.selectedError.value }}
      <button type="button" class="underline" @click="studio.refreshSelected()">重试</button>
    </p>

    <dl
      v-if="studio.promptId.value"
      class="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground"
    >
      <div v-if="current?.groupName">
        <dt class="mr-1.5 inline">分组</dt>
        <dd class="inline text-foreground">{{ current.groupName }}</dd>
      </div>
      <div class="min-w-0">
        <dt class="mr-1.5 inline">优化目标</dt>
        <dd class="inline">
          <Loader2
            v-if="studio.selectedLoading.value"
            class="inline size-3.5 animate-spin"
            aria-label="读取中"
          />
          <template v-else-if="selected">
            <span class="mr-1.5 font-medium text-foreground">
              {{ goalLabel(selected.optimizationGoal) }}
            </span>
            <span>{{ goalBasisText(selected) }}</span>
          </template>
          <span v-else>—</span>
        </dd>
      </div>
    </dl>
  </div>
</template>
