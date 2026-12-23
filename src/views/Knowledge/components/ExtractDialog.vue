<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { CircleAlert, CircleCheck, Link2, Loader2, RotateCw, Sparkles, X } from 'lucide-vue-next'
import type { BrandKnowledgeDimension } from '@/api/knowledgeItems'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { DIMENSIONS, DIMENSION_KEYS } from '../dimensions'
import {
  EXTRACT_STEPS,
  EXTRACT_URL_MAX_LENGTH,
  candidateDrafts,
  extractDimensionsPayload,
  extractFailureText,
  extractStepIndex,
  extractStepText,
  extractUrlError,
  reviewSummary,
  toExtractSaveRequest,
  type CandidateDraft,
} from '../extractLogic'
import { knowledgeItemErrorText, quotaHint } from '../logic'
import type { ExtractJobState } from '../useExtractJob'
import CandidateReview from './CandidateReview.vue'

/**
 * 从网址识别（批量）弹窗，视图由任务状态决定（extractView）：
 * - input：输入公开网址（http/https，≤ 2000 字符，即时校验）与可选的限定维度（默认全部）；
 * - running：按阶段显示进度，可取消；关闭弹窗不会中断任务，列表头部入口可回到这里；
 * - review：候选审阅（CandidateReview）；
 * - failed：显示原因，保留网址与维度，可直接重试。
 * 网址、维度与候选草稿保存在本组件（弹窗关闭时组件不卸载），关闭再打开不丢失。
 */
const props = defineProps<{
  open: boolean
  extract: ExtractJobState
  /** 剩余条数额度。 */
  remaining: number
  /** 每品牌条数上限（额度用尽时的提示）。 */
  limit: number
  /** 条目列表已加载（未加载时不知道额度，禁止发起）。 */
  boardReady: boolean
}>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const url = ref('')
const dimensions = ref<string[]>([...DIMENSION_KEYS])
const urlTouched = ref(false)
const actionError = ref('')
const drafts = ref<CandidateDraft[]>([])
const draftsJobId = ref('')
const confirmDiscard = ref(false)

const job = computed(() => props.extract.job.value)
const view = computed(() => props.extract.view.value)
const now = computed(() => props.extract.now.value)

const urlError = computed(() => extractUrlError(url.value))
const shownUrlError = computed(() =>
  urlTouched.value || url.value.length > EXTRACT_URL_MAX_LENGTH ? urlError.value : '',
)
const allDimensions = computed(() => dimensions.value.length === DIMENSION_KEYS.length)
const quotaFull = computed(() => props.boardReady && props.remaining <= 0)
const canStart = computed(
  () =>
    !urlError.value &&
    dimensions.value.length > 0 &&
    props.boardReady &&
    !quotaFull.value &&
    !props.extract.starting.value,
)
const failureText = computed(() =>
  view.value === 'failed' && job.value ? extractFailureText(job.value, now.value) : '',
)
const stepIndex = computed(() => (job.value ? extractStepIndex(job.value) : -1))

// 恢复的任务（刷新页面后）带回网址，便于失败后直接重试。
watch(
  job,
  (value) => {
    if (value?.url && !url.value) url.value = value.url
    if (value?.status === 'done' && value.jobId !== draftsJobId.value) {
      drafts.value = candidateDrafts(value.candidates)
      draftsJobId.value = value.jobId
    }
  },
  { immediate: true },
)
watch(view, () => (actionError.value = ''))
watch(
  () => props.open,
  (open) => {
    if (open) actionError.value = ''
  },
)

function toggleDimension(key: BrandKnowledgeDimension, checked: boolean) {
  const next = new Set(dimensions.value)
  if (checked) next.add(key)
  else next.delete(key)
  dimensions.value = DIMENSION_KEYS.filter((item) => next.has(item))
}
function toggleAllDimensions() {
  dimensions.value = allDimensions.value ? [] : [...DIMENSION_KEYS]
}

async function start() {
  urlTouched.value = true
  if (!canStart.value) return
  actionError.value = ''
  try {
    await props.extract.start({
      url: url.value.trim(),
      dimensions: extractDimensionsPayload(dimensions.value),
    })
  } catch (failure) {
    actionError.value = knowledgeItemErrorText(failure)
  }
}

async function cancel() {
  actionError.value = ''
  try {
    await props.extract.cancel()
    toast.info('已取消识别，网址已保留，可修改后重新识别。')
  } catch (failure) {
    actionError.value = knowledgeItemErrorText(failure)
  }
}

async function save() {
  if (!reviewSummary(drafts.value, props.remaining).canSave) return
  actionError.value = ''
  try {
    const items = await props.extract.save(toExtractSaveRequest(drafts.value))
    toast.success(`已保存 ${items.length} 条知识`)
    resetInput()
    emit('update:open', false)
  } catch (failure) {
    actionError.value = knowledgeItemErrorText(failure)
  }
}

async function discard() {
  actionError.value = ''
  try {
    await props.extract.discard()
    confirmDiscard.value = false
    drafts.value = []
    draftsJobId.value = ''
    toast.info('已放弃本次识别结果')
    emit('update:open', false)
  } catch (failure) {
    confirmDiscard.value = false
    actionError.value = knowledgeItemErrorText(failure)
  }
}

function resetInput() {
  url.value = ''
  urlTouched.value = false
  dimensions.value = [...DIMENSION_KEYS]
  drafts.value = []
  draftsJobId.value = ''
}

const title = computed(() =>
  view.value === 'review'
    ? '确认识别结果'
    : view.value === 'running'
      ? '正在识别网址'
      : '从网址识别',
)
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent
      :class="['flex max-h-[90vh] flex-col', view === 'review' ? 'sm:max-w-3xl' : 'sm:max-w-xl']"
    >
      <DialogHeader>
        <DialogTitle>{{ title }}</DialogTitle>
        <DialogDescription>
          <template v-if="view === 'review'">
            勾选要保存的候选，可直接修改维度、标题和内容；未勾选的不会保存。
          </template>
          <template v-else-if="view === 'running'">
            识别一般需要几十秒。关闭弹窗不会中断识别，可从列表顶部的入口回到结果。
          </template>
          <template v-else>
            贴一个公开网页（官网、产品页、介绍页），AI 会按维度拆成多条候选，确认后才会保存。
          </template>
        </DialogDescription>
      </DialogHeader>

      <p
        v-if="actionError"
        class="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700"
        role="alert"
      >
        {{ actionError }}
      </p>

      <!-- 识别中 -->
      <div v-if="view === 'running' && job" class="space-y-4">
        <p class="truncate text-xs text-muted-foreground" :title="job.url">
          <Link2 class="mr-1 inline size-3.5 align-[-2px]" aria-hidden="true" />{{ job.url }}
        </p>
        <ol class="grid grid-cols-3 gap-2" aria-label="识别进度">
          <li
            v-for="(step, index) in EXTRACT_STEPS"
            :key="step.key"
            :class="[
              'flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs',
              index < stepIndex
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : index === stepIndex
                  ? 'border-primary/40 bg-primary-soft/60 text-primary'
                  : 'text-muted-foreground',
            ]"
          >
            <CircleCheck v-if="index < stepIndex" class="size-3.5 shrink-0" aria-hidden="true" />
            <Loader2
              v-else-if="index === stepIndex"
              class="size-3.5 shrink-0 animate-spin"
              aria-hidden="true"
            />
            <span v-else class="size-3.5 shrink-0 rounded-full border" aria-hidden="true" />
            {{ step.label }}
          </li>
        </ol>
        <p class="text-sm" role="status" aria-live="polite">{{ extractStepText(job) }}</p>
        <p v-if="extract.pollError.value" class="text-xs text-muted-foreground">
          暂时无法获取进度（{{ extract.pollError.value }}），将自动重试。
        </p>
        <DialogFooter>
          <Button variant="outline" @click="emit('update:open', false)">关闭</Button>
          <Button
            variant="outline"
            class="text-destructive"
            :disabled="extract.cancelling.value"
            @click="cancel"
          >
            <Loader2 v-if="extract.cancelling.value" class="animate-spin" />
            <X v-else />
            取消识别
          </Button>
        </DialogFooter>
      </div>

      <!-- 候选审阅 -->
      <CandidateReview
        v-else-if="view === 'review' && job"
        v-model:drafts="drafts"
        :url="job.url"
        :page-title="job.pageTitle"
        :truncated="job.truncated"
        :expires-at="job.expiresAt"
        :now="now"
        :remaining="remaining"
        :saving="extract.saving.value"
        :discarding="extract.discarding.value"
        @save="save"
        @discard="confirmDiscard = true"
      />

      <!-- 输入 / 失败后重试 -->
      <form v-else class="space-y-4" @submit.prevent="start">
        <div
          v-if="failureText"
          class="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800"
          role="alert"
        >
          <CircleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>识别失败：{{ failureText }}</span>
        </div>
        <p
          v-else-if="job?.status === 'cancelled'"
          class="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground"
        >
          上一次识别已取消，可修改网址后重新识别。
        </p>

        <div class="space-y-1.5">
          <label for="knowledge-extract-url" class="text-sm">
            网址 <span class="text-destructive">*</span>
          </label>
          <Input
            id="knowledge-extract-url"
            v-model="url"
            type="url"
            inputmode="url"
            placeholder="https://www.example.com/about"
            autocomplete="off"
            :aria-invalid="!!shownUrlError"
            aria-required="true"
            @blur="urlTouched = true"
          />
          <p v-if="shownUrlError" class="text-xs text-destructive">{{ shownUrlError }}</p>
        </div>

        <fieldset class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <legend class="text-sm">只识别这些维度</legend>
            <Button type="button" variant="ghost" size="sm" @click="toggleAllDimensions">
              {{ allDimensions ? '全不选' : '全选' }}
            </Button>
          </div>
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <label
              v-for="item in DIMENSIONS"
              :key="item.key"
              class="flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-sm"
            >
              <Checkbox
                :model-value="dimensions.includes(item.key)"
                @update:model-value="(checked) => toggleDimension(item.key, checked === true)"
              />
              {{ item.label }}
            </label>
          </div>
          <p v-if="!dimensions.length" class="text-xs text-destructive">请至少选择一个维度</p>
        </fieldset>

        <p class="text-xs text-muted-foreground">
          识别不扣积分，每个团队每天最多 50
          次（与产品识别共用）。网页正文只用于本次识别，不会存入知识库。
        </p>
        <p v-if="quotaFull" class="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {{ quotaHint(limit) }}
        </p>

        <DialogFooter>
          <Button type="button" variant="outline" @click="emit('update:open', false)">
            取消
          </Button>
          <Button type="submit" :disabled="!canStart">
            <Loader2 v-if="extract.starting.value" class="animate-spin" />
            <RotateCw v-else-if="failureText" />
            <Sparkles v-else />
            {{ failureText ? '重试' : '开始识别' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>

  <ConfirmDialog
    v-model:open="confirmDiscard"
    title="放弃本次识别结果？"
    description="放弃后候选不会保存，需要时可重新识别（会再占用一次当日识别次数）。"
    confirm-text="放弃"
    destructive
    :busy="extract.discarding.value"
    @confirm="discard"
  />
</template>
