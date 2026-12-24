<script setup lang="ts">
import { computed, ref, toRef, watch } from 'vue'
import { useLocalStorage } from '@vueuse/core'
import { ChevronDown, Coins, Lightbulb, Loader2 } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import type { Tag } from '@/api/tags'
import type { Brand } from '@/types'
import { LOCALES, instantCollectionMessage } from '../logic'
import AiRecommendPane from './AiRecommendPane.vue'
import BatchImportPane from './BatchImportPane.vue'
import EstimateBar from './EstimateBar.vue'
import GroupPicker from './GroupPicker.vue'
import KeywordExpandPane from './KeywordExpandPane.vue'
import MethodCards from './MethodCards.vue'
import SelectedList from './SelectedList.vue'
import TargetScopePicker from './TargetScopePicker.vue'
import TipsPanel from './TipsPanel.vue'
import {
  TAG_MAX,
  formatCredits,
  groupKey,
  groupNameFrom,
  pendingGroupNames,
  type CreationMethod,
  type GroupRef,
} from './logic'
import type { CandidatePick } from './types'
import { usePromptCreation } from './usePromptCreation'
import { promptsApi } from '@/api/prompts'

/** 新增监测问题：选方式（AI 推荐 / 核心词 / 粘贴导入）→ 已选清单 → AI 平台（默认全选，折叠）→ 底部预估并创建。 */
const props = defineProps<{
  open: boolean
  brand: Brand | null
  groups: readonly GroupRef[]
  tags: readonly Tag[]
  /** 从分组行入口打开时预填的核心词。 */
  initialKeyword?: string | null
}>()
const emit = defineEmits<{ 'update:open': [value: boolean]; created: [count: number] }>()

// 写法技巧默认收起，首屏先露出操作区。换了存储键：旧键里已写入「展开」，沿用它新默认值不会生效。
const tipsOpen = useLocalStorage('jogeoai.promptCreate.tipsExpanded', false)
// 记住上次使用的添加方式，下次打开直接进入（核心词入口仍优先）。
const lastMethod = useLocalStorage<CreationMethod>('jogeoai.promptCreate.method', 'import')
const targetsExpanded = ref(false)
const confirmClose = ref(false)
const keywordPane = ref<InstanceType<typeof KeywordExpandPane> | null>(null)
const aiPane = ref<InstanceType<typeof AiRecommendPane> | null>(null)
const importPane = ref<InstanceType<typeof BatchImportPane> | null>(null)

const creation = usePromptCreation({
  open: toRef(props, 'open'),
  brand: toRef(props, 'brand'),
  groups: computed(() => props.groups),
  onCreated: (count, instant) => {
    toast.success(count ? `已创建 ${count} 条监测问题` : '提问均已存在，未新建')
    const notice = instantCollectionMessage(instant)
    if (notice) toast[notice.kind](notice.text)
    emit('created', count)
    emit('update:open', false)
  },
})
const {
  method,
  selected,
  tagIds,
  locale,
  platformKeys,
  targets,
  targetsError,
  existingKeys,
  selectedKeys,
  domesticIneligibleCount,
  availableCredits,
  quota,
  loading,
  loadError,
  estimate,
  estimateLoading,
  estimateError,
  localBlockers,
  canSubmit,
  submitting,
  submitError,
} = creation

function applyMethod() {
  method.value = props.initialKeyword ? 'keyword' : lastMethod.value
}
watch(
  () => props.initialKeyword,
  (keyword) => {
    if (keyword && props.open) method.value = 'keyword'
  },
)
watch(
  () => props.open,
  (open) => {
    if (open) applyMethod()
    else targetsExpanded.value = false
  },
  { immediate: true },
)

const groupNames = computed(() => props.groups.map((group) => group.name))
// 统一分组：全部为默认时显示「默认」，全部同组时显示组名，否则显示占位；选择后整批改到该分组。
const pendingNames = computed(() => pendingGroupNames(selected.value))
const commonGroup = computed<string | null>(() => {
  const names = new Set(
    selected.value.map((item) =>
      item.groupName === groupNameFrom(item.content) ? '' : groupKey(item.groupName),
    ),
  )
  if (names.size !== 1) return null
  const only = selected.value[0]!
  return only.groupName === groupNameFrom(only.content) ? '' : only.groupName
})
function setAllGroups(name: string) {
  const value = groupNameFrom(name)
  selected.value = selected.value.map((item) => ({
    ...item,
    groupName: value || groupNameFrom(item.content),
  }))
}
const selectedTargets = computed(() =>
  targets.value.filter((target) => platformKeys.value.includes(target.platformKey)),
)
const selectedTargetSummary = computed(() =>
  selectedTargets.value.map((target) => target.displayName).join('、'),
)
/** 所选平台里含可用的国内平台：不采国内的条数说明与「先采一部分」只在此时有意义。 */
const includesDomestic = computed(() =>
  selectedTargets.value.some((target) => target.group === 'domestic' && target.available),
)
/** 首轮有国内平台的检测：至少一条提问可以采集国内平台。 */
const hasDomesticChecks = computed(
  () => includesDomestic.value && domesticIneligibleCount.value < selected.value.length,
)
const unavailableNames = computed(() =>
  selectedTargets.value.filter((target) => !target.available).map((target) => target.displayName),
)
// 平台默认全选并折叠；读取失败、没有可用平台或一个都没选时直接展开。
const showTargetPicker = computed(
  () =>
    targetsExpanded.value ||
    !!targetsError.value ||
    !targets.value.length ||
    !platformKeys.value.length,
)
// 「请先添加」由禁用的创建按钮表达，不再在底部重复。
const visibleBlockers = computed(() =>
  selected.value.length
    ? localBlockers.value
    : localBlockers.value.filter((text) => !text.startsWith('请先添加')),
)
function addPicks(items: CandidatePick[]) {
  const skipped = creation.addPicks(items)
  const added = items.length - skipped
  if (added) toast.success(`已加入 ${added} 条${skipped ? `，跳过重复 ${skipped} 条` : ''}`)
  else if (skipped) toast.info('所选问题已在清单中或品牌已有')
}
function addImport(rows: Parameters<typeof creation.addImportRows>[0]) {
  const skipped = creation.addImportRows(rows)
  toast.success(`已加入 ${rows.length - skipped} 条`)
}
async function expand(keyword: string, excluded: string[], signal: AbortSignal) {
  return promptsApi.expandKeyword(
    props.brand!.siteId,
    { keyword, excludedQuestions: excluded, locale: locale.value },
    signal,
  )
}
function toggleTag(tagId: string) {
  if (tagIds.value.includes(tagId)) tagIds.value = tagIds.value.filter((id) => id !== tagId)
  else if (tagIds.value.length < TAG_MAX) tagIds.value = [...tagIds.value, tagId]
}

function requestClose(open: boolean) {
  if (open) return emit('update:open', true)
  if (submitting.value) return
  // PRD R1.5：已生成候选、已勾选或已粘贴待解析的文本，关闭前都先确认。
  const unsaved =
    creation.dirty.value ||
    !!aiPane.value?.hasCandidates ||
    !!keywordPane.value?.hasCandidates ||
    !!importPane.value?.hasDraft
  if (unsaved) confirmClose.value = true
  else close()
}
function close() {
  keywordPane.value?.cancel()
  aiPane.value?.cancel()
  creation.reset()
  confirmClose.value = false
  emit('update:open', false)
}
</script>

<template>
  <Dialog :open="open" @update:open="requestClose">
    <DialogContent class="flex max-h-[92vh] flex-col gap-0 p-0 sm:max-w-4xl">
      <DialogHeader
        class="flex-row flex-wrap items-center gap-x-4 gap-y-2 space-y-0 border-b py-4 pr-12 pl-6"
      >
        <DialogTitle class="text-xl">新增监测问题</DialogTitle>
        <DialogDescription class="sr-only">
          填入或生成需要监测的问题，确认 AI 平台与预估积分后创建监测问题。
        </DialogDescription>
        <div class="ml-auto flex flex-wrap items-center gap-2 text-xs">
          <span
            class="flex items-center gap-1 rounded-sm bg-muted px-2 py-0.5 text-foreground/80"
            title="当前积分余额"
          >
            <Coins class="size-3.5 text-amber-500" aria-hidden="true" />
            <span class="tabular-nums">{{
              availableCredits === null ? '—' : formatCredits(availableCredits)
            }}</span>
          </span>
          <span
            class="rounded-sm px-2 py-0.5 tabular-nums"
            :class="
              quota?.over ? 'bg-destructive/10 text-destructive' : 'bg-muted text-foreground/80'
            "
          >
            {{ quota?.label ?? '额度 —' }}
          </span>
          <button
            type="button"
            class="flex items-center gap-1 rounded-sm px-2 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            :class="tipsOpen ? 'bg-muted text-foreground' : ''"
            :aria-expanded="tipsOpen"
            @click="tipsOpen = !tipsOpen"
          >
            <Lightbulb class="size-3.5" aria-hidden="true" /> 写法技巧
          </button>
        </div>
      </DialogHeader>

      <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
        <p
          v-if="loadError"
          class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
          role="alert"
        >
          {{ loadError }}
        </p>
        <TipsPanel v-if="tipsOpen" />

        <section class="space-y-3" aria-label="选择监测问题">
          <MethodCards v-model="method" compact @update:model-value="lastMethod = $event" />
          <AiRecommendPane
            v-show="method === 'ai'"
            ref="aiPane"
            :brand="brand"
            :locale="locale"
            :excluded="creation.excludedQuestions"
            :is-added="creation.isAdded"
            @add="addPicks"
          />
          <KeywordExpandPane
            v-show="method === 'keyword'"
            ref="keywordPane"
            :group-names="groupNames"
            :initial-keyword="initialKeyword"
            :excluded="creation.excludedQuestions"
            :is-added="creation.isAdded"
            :expand="expand"
            @add="addPicks"
          />
          <BatchImportPane
            v-show="method === 'import'"
            ref="importPane"
            :locale="locale"
            :existing-keys="existingKeys"
            :selected-keys="selectedKeys"
            :groups="groups"
            @add="addImport"
          />
          <SelectedList
            v-model="selected"
            :locale="locale"
            :groups="groups"
            :existing-keys="existingKeys"
            :targets="selectedTargets"
          />
          <div v-if="selected.length" class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <div class="flex items-center gap-2">
              <span class="text-muted-foreground">统一分组</span>
              <GroupPicker
                :model-value="commonGroup"
                :groups="groups"
                :pending-names="pendingNames"
                placeholder="多个分组"
                default-label="默认（各自同提问句）"
                aria-label="把已选问题统一放入分组"
                trigger-class="w-40"
                @update:model-value="setAllGroups"
              />
            </div>
            <label class="flex items-center gap-2">
              <span class="text-muted-foreground">语言</span>
              <Select v-model="locale">
                <SelectTrigger size="sm" class="w-32"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem v-for="item in LOCALES" :key="item.value" :value="item.value">{{
                    item.label
                  }}</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <div v-if="tags.length" class="flex min-w-0 flex-wrap items-center gap-1.5">
              <span class="text-muted-foreground">标签</span>
              <button
                v-for="tag in tags"
                :key="tag.tagId"
                type="button"
                class="rounded-sm border px-2 py-0.5 text-xs transition-colors"
                :class="
                  tagIds.includes(tag.tagId)
                    ? 'border-primary/40 bg-primary-soft text-primary'
                    : 'bg-card text-foreground/80 hover:bg-muted'
                "
                :aria-pressed="tagIds.includes(tag.tagId)"
                @click="toggleTag(tag.tagId)"
              >
                {{ tag.name }}
              </button>
            </div>
          </div>
        </section>

        <section class="space-y-2 border-t pt-4" aria-label="AI 平台">
          <div v-if="loading" class="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 class="size-4 animate-spin" aria-hidden="true" /> 正在读取 AI 平台…
          </div>
          <template v-else>
            <button
              v-if="!showTargetPicker"
              type="button"
              class="flex w-full items-center gap-2 text-left text-sm"
              :aria-expanded="false"
              @click="targetsExpanded = true"
            >
              <span class="shrink-0 font-medium">AI 平台</span>
              <span class="shrink-0 tabular-nums text-muted-foreground"
                >{{ platformKeys.length }}/{{ targets.length }}</span
              >
              <span class="min-w-0 flex-1 truncate text-muted-foreground">{{
                selectedTargetSummary
              }}</span>
              <span class="flex shrink-0 items-center gap-0.5 text-primary"
                >调整 <ChevronDown class="size-4" aria-hidden="true"
              /></span>
            </button>
            <TargetScopePicker
              v-else
              v-model="platformKeys"
              :targets="targets"
              :error="targetsError"
              hint=""
            />
          </template>
        </section>
      </div>

      <div class="space-y-3 border-t bg-card px-6 py-3">
        <EstimateBar
          v-if="selected.length || visibleBlockers.length"
          :estimate="estimate"
          :loading="estimateLoading"
          :error="estimateError"
          :selected-count="selected.length"
          :target-count="platformKeys.length"
          :ineligible-count="includesDomestic ? domesticIneligibleCount : 0"
          :has-domestic-checks="hasDomesticChecks"
          :unavailable-names="unavailableNames"
          :local-blockers="visibleBlockers"
          :quota-over="quota?.over ?? 0"
        />
        <p v-if="submitError" class="text-sm text-destructive" role="alert">{{ submitError }}</p>
        <div class="flex justify-end gap-2">
          <Button variant="outline" :disabled="submitting" @click="requestClose(false)"
            >取消</Button
          >
          <Button :disabled="!canSubmit" @click="creation.submit()">
            <Loader2 v-if="submitting" class="animate-spin" aria-hidden="true" />
            创建监测问题{{ selected.length ? `（${selected.length}）` : '' }}
          </Button>
        </div>
      </div>
    </DialogContent>
  </Dialog>
  <ConfirmDialog
    v-model:open="confirmClose"
    title="放弃本次新增？"
    description="已生成和勾选的问题不会保存。"
    confirm-text="放弃"
    destructive
    @confirm="close"
  />
</template>
