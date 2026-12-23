<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Clock, CopyCheck, Loader2, Pencil, Quote, Trash2, X } from 'lucide-vue-next'
import type { AcceptableValue } from 'reka-ui'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { safeHttpUrl } from '@/utils/answer'
import { DIMENSIONS, dimensionMeta, isDimension } from '../dimensions'
import {
  candidateErrors,
  extractExpiryHint,
  groupCandidates,
  hasCandidateError,
  reviewFooterText,
  reviewSummary,
  type CandidateDraft,
} from '../extractLogic'
import { CONTENT_MAX_LENGTH, characterCount, normalizeContent } from '../logic'

/**
 * 网址识别的候选审阅：按维度分组（与列表同序），每条可勾选、就地编辑维度 / 标题 / 内容（与添加知识相同的校验）、
 * 移出列表；原文依据以引用样式展示；「可能重复」的候选默认不勾选。
 * 底部「将保存 n 条，剩余额度 m 条」；未勾选、超出额度或勾选的候选未通过校验时保存禁用。
 * 草稿由父组件持有（关闭弹窗再打开时保留编辑）。
 */
const drafts = defineModel<CandidateDraft[]>('drafts', { required: true })
const props = defineProps<{
  url: string
  pageTitle: string | null
  truncated: boolean
  expiresAt: string | null
  /** 过期提示用的当前时间。 */
  now: number
  remaining: number
  saving: boolean
  discarding: boolean
}>()
const emit = defineEmits<{ save: []; discard: [] }>()

const editing = ref<string | null>(null)

const groups = computed(() => groupCandidates(drafts.value))
const errors = computed(() => candidateErrors(drafts.value))
const summary = computed(() => reviewSummary(drafts.value, props.remaining))
const expiry = computed(() => extractExpiryHint(props.expiresAt, props.now))
const safeUrl = computed(() => safeHttpUrl(props.url))
const allSelected = computed(
  () => drafts.value.length > 0 && drafts.value.every((draft) => draft.selected),
)
const busy = computed(() => props.saving || props.discarding)

function patch(candidateId: string, changes: Partial<CandidateDraft>) {
  drafts.value = drafts.value.map((draft) =>
    draft.candidateId === candidateId ? { ...draft, ...changes } : draft,
  )
}
function selectAll(selected: boolean) {
  drafts.value = drafts.value.map((draft) => ({ ...draft, selected }))
}
function removeDraft(candidateId: string) {
  if (editing.value === candidateId) editing.value = null
  drafts.value = drafts.value.filter((draft) => draft.candidateId !== candidateId)
}
function onDimension(candidateId: string, value: AcceptableValue) {
  if (isDimension(value)) patch(candidateId, { dimension: value })
}
function contentCount(draft: CandidateDraft) {
  return characterCount(normalizeContent(draft.content))
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-3">
    <div class="space-y-1 text-xs text-muted-foreground">
      <p class="truncate">
        来源：<a
          v-if="safeUrl"
          :href="safeUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="text-primary underline-offset-4 hover:underline"
          :title="url"
          >{{ pageTitle || url }}</a
        ><span v-else>{{ pageTitle || url }}</span>
      </p>
      <p v-if="expiry" class="flex items-center gap-1">
        <Clock class="size-3.5 shrink-0" aria-hidden="true" />
        {{ expiry }}
      </p>
      <p v-if="truncated" class="text-amber-700">
        网页内容较长，只识别了前面部分；如有遗漏可手动补充。
      </p>
    </div>

    <div
      v-if="!drafts.length"
      class="rounded-lg border border-dashed px-4 py-10 text-center text-sm text-muted-foreground"
    >
      没有可保存的候选。可以放弃本次结果后换一个内容更完整的页面重新识别，或手动添加知识。
    </div>

    <template v-else>
      <div class="flex items-center justify-between gap-2 text-xs">
        <span class="text-muted-foreground">共 {{ drafts.length }} 条候选，勾选后保存</span>
        <Button variant="ghost" size="sm" :disabled="busy" @click="selectAll(!allSelected)">
          {{ allSelected ? '全不选' : '全选' }}
        </Button>
      </div>

      <div class="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1">
        <section v-for="group in groups" :key="group.dimension || 'none'" class="space-y-2">
          <h4 class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <component
              :is="dimensionMeta(group.dimension).icon"
              v-if="group.dimension"
              class="size-3.5"
              aria-hidden="true"
            />
            {{ group.label }}
            <span class="tabular-nums">· {{ group.drafts.length }}</span>
          </h4>

          <article
            v-for="draft in group.drafts"
            :key="draft.candidateId"
            :class="[
              'rounded-lg border px-3 py-2.5 transition-colors',
              draft.selected ? 'border-primary/40 bg-primary/[0.03]' : 'bg-card',
              hasCandidateError(errors.get(draft.candidateId)) && draft.selected
                ? 'border-destructive/50'
                : '',
            ]"
          >
            <div class="flex items-start gap-3">
              <Checkbox
                :id="`candidate-${draft.candidateId}`"
                class="mt-0.5"
                :model-value="draft.selected"
                :disabled="busy"
                :aria-label="`勾选候选：${draft.title}`"
                @update:model-value="
                  (checked) => patch(draft.candidateId, { selected: checked === true })
                "
              />
              <div class="min-w-0 flex-1">
                <template v-if="editing !== draft.candidateId">
                  <div class="flex min-w-0 flex-wrap items-center gap-2">
                    <label
                      :for="`candidate-${draft.candidateId}`"
                      class="min-w-0 cursor-pointer text-sm font-medium break-words"
                    >
                      {{ draft.title || '（未填写标题）' }}
                    </label>
                    <Tooltip v-if="draft.duplicateOfItemId">
                      <TooltipTrigger as-child>
                        <span
                          tabindex="0"
                          class="inline-flex h-5 shrink-0 items-center gap-1 rounded-md bg-amber-50 px-1.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200"
                        >
                          <CopyCheck class="size-3" aria-hidden="true" />
                          可能重复
                        </span>
                      </TooltipTrigger>
                      <TooltipContent class="max-w-72">
                        与已有知识标题相同或内容高度相似，默认不勾选；确认不重复再勾选保存。
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  <p
                    class="mt-1 text-sm leading-6 break-words whitespace-pre-line text-muted-foreground"
                  >
                    {{ draft.content }}
                  </p>
                </template>

                <div v-else class="space-y-2.5">
                  <div class="space-y-1">
                    <Select
                      :model-value="draft.dimension || undefined"
                      @update:model-value="(value) => onDimension(draft.candidateId, value)"
                    >
                      <SelectTrigger class="w-full sm:w-56" aria-label="维度">
                        <SelectValue placeholder="请选择维度" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem v-for="item in DIMENSIONS" :key="item.key" :value="item.key">
                          {{ item.label }}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <p
                      v-if="errors.get(draft.candidateId)?.dimension"
                      class="text-xs text-destructive"
                    >
                      {{ errors.get(draft.candidateId)?.dimension }}
                    </p>
                  </div>
                  <div class="space-y-1">
                    <Input
                      :model-value="draft.title"
                      aria-label="标题"
                      :aria-invalid="!!errors.get(draft.candidateId)?.title"
                      autocomplete="off"
                      @update:model-value="
                        (value) => patch(draft.candidateId, { title: String(value) })
                      "
                    />
                    <p v-if="errors.get(draft.candidateId)?.title" class="text-xs text-destructive">
                      {{ errors.get(draft.candidateId)?.title }}
                    </p>
                  </div>
                  <div class="space-y-1">
                    <Textarea
                      :model-value="draft.content"
                      class="max-h-64 min-h-24 resize-y"
                      aria-label="内容"
                      :aria-invalid="!!errors.get(draft.candidateId)?.content"
                      @update:model-value="
                        (value) => patch(draft.candidateId, { content: String(value) })
                      "
                    />
                    <div class="flex items-start justify-between gap-3 text-xs">
                      <p v-if="errors.get(draft.candidateId)?.content" class="text-destructive">
                        {{ errors.get(draft.candidateId)?.content }}
                      </p>
                      <span v-else />
                      <span
                        :class="[
                          'shrink-0 tabular-nums',
                          contentCount(draft) > CONTENT_MAX_LENGTH
                            ? 'text-destructive'
                            : 'text-muted-foreground',
                        ]"
                        >{{ contentCount(draft) }}/{{ CONTENT_MAX_LENGTH }}</span
                      >
                    </div>
                  </div>
                </div>

                <p
                  v-if="errors.get(draft.candidateId)?.batch"
                  class="mt-1 text-xs text-destructive"
                >
                  {{ errors.get(draft.candidateId)?.batch }}
                </p>
                <p
                  v-else-if="
                    editing !== draft.candidateId &&
                    draft.selected &&
                    hasCandidateError(errors.get(draft.candidateId))
                  "
                  class="mt-1 text-xs text-destructive"
                >
                  {{
                    errors.get(draft.candidateId)?.dimension ||
                    errors.get(draft.candidateId)?.title ||
                    errors.get(draft.candidateId)?.content
                  }}，请编辑后再保存
                </p>

                <blockquote
                  v-if="draft.evidence"
                  class="mt-2 flex gap-1.5 border-l-2 border-muted-foreground/20 pl-2.5 text-xs leading-5 text-muted-foreground/80"
                >
                  <Quote class="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                  <span class="break-words">原文：{{ draft.evidence }}</span>
                </blockquote>
              </div>

              <div class="flex shrink-0 items-center gap-0.5">
                <Button
                  v-if="editing === draft.candidateId"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="完成编辑"
                  @click="editing = null"
                >
                  <Check />
                </Button>
                <Button
                  v-else
                  variant="ghost"
                  size="icon-sm"
                  :disabled="busy"
                  aria-label="编辑候选"
                  @click="editing = draft.candidateId"
                >
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  class="text-muted-foreground"
                  :disabled="busy"
                  aria-label="移除候选"
                  @click="removeDraft(draft.candidateId)"
                >
                  <Trash2 />
                </Button>
              </div>
            </div>
          </article>
        </section>
      </div>
    </template>

    <div class="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
      <div class="min-w-0 text-xs">
        <p class="font-medium tabular-nums" aria-live="polite">{{ reviewFooterText(summary) }}</p>
        <p
          v-if="summary.blocker && drafts.length"
          :class="summary.overQuota ? 'text-destructive' : 'text-muted-foreground'"
        >
          {{ summary.blocker }}
        </p>
      </div>
      <div class="flex shrink-0 justify-end gap-2">
        <Button variant="outline" :disabled="busy" @click="emit('discard')">
          <Loader2 v-if="discarding" class="animate-spin" />
          <X v-else />
          放弃
        </Button>
        <Button :disabled="!summary.canSave || busy" @click="emit('save')">
          <Loader2 v-if="saving" class="animate-spin" />
          <Check v-else />
          保存{{ summary.selected ? ` ${summary.selected} 条` : '' }}
        </Button>
      </div>
    </div>
  </div>
</template>
