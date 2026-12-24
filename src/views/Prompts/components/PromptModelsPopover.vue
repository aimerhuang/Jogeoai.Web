<script setup lang="ts">
import { computed, ref } from 'vue'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import ModelMark from '@/components/common/ModelMark.vue'
import type { PromptViewWithGroup } from '@/api/prompts'
import { PLATFORM_UNAVAILABLE_TEXT } from '@/views/Team/monitoringCards'
import type { ScopeTarget } from '../create/types'
import { formatCredits, groupScopeTargets, scopeCost, selectScopeTarget } from '../create/logic'
import { domesticNotice, domesticReason } from '../domesticEligibility'
import {
  addedPlatforms,
  emptyScopeText,
  promptPlatforms,
  scopeDraft,
  scopeHasNoVisiblePlatform,
  scopePatch,
  type ScopePatch,
} from '../logic'
import EngineAvatars from './EngineAvatars.vue'

/**
 * 列表行内选择平台（PRD R1）：点击头像打开勾选弹层，选项为品牌已启用的平台，每个平台一项，
 * 按「国内大模型」「国外大模型」两组列出；暂不可用的也可以选择，恢复后自动采集。
 * 关闭弹层时有变化才保存（全选 = 全部平台），按 Esc 放弃；至少保留 1 个。新增的平台由服务端立即补采，
 * 底部显示「预计最多」的补采量（当天已采过的由服务端去重；不可用的平台与不采国内的提问不计入）。
 */
const props = defineProps<{
  prompt: PromptViewWithGroup
  targets: readonly ScopeTarget[]
}>()
const emit = defineEmits<{ save: [patch: ScopePatch] }>()

const open = ref(false)
const draft = ref<string[]>([])
const lastWarning = ref(false)
let discard = false

const sections = computed(() => groupScopeTargets(props.targets))
const current = computed(() => promptPlatforms(props.prompt, props.targets))
const reason = computed(() => domesticReason(props.prompt.domesticEligibility))
const cost = computed(() =>
  scopeCost(addedPlatforms(props.prompt, draft.value, props.targets), reason.value !== null),
)
const notice = computed(() =>
  domesticNotice(
    reason.value,
    props.targets.filter((target) => draft.value.includes(target.platformKey)),
  ),
)
const empty = computed(() => emptyScopeText(props.prompt))
/** 自定义范围的已选平台全部在全系统停用（platformKeys 为空）：显示「自定义（当前无可用平台）」，不当作全部平台。 */
const noVisible = computed(() => scopeHasNoVisiblePlatform(props.prompt))

function onOpenChange(value: boolean) {
  // 一次关闭可能连续收到多次 update:open(false)（点击外部 + 焦点移出），只在状态真正变化时处理，避免重复保存。
  if (value === open.value) return
  if (value) {
    draft.value = scopeDraft(props.prompt, props.targets)
    lastWarning.value = false
    discard = false
  } else if (!discard) {
    const patch = scopePatch(props.prompt, draft.value, props.targets)
    if (patch) emit('save', patch)
  }
  open.value = value
}
function toggle(key: string, value: boolean | 'indeterminate') {
  if (value === true) {
    draft.value = selectScopeTarget(draft.value, key)
    lastWarning.value = false
    return
  }
  if (draft.value.length <= 1 && draft.value.includes(key)) {
    lastWarning.value = true
    return
  }
  draft.value = draft.value.filter((item) => item !== key)
}
</script>

<template>
  <Popover :open="open" @update:open="onOpenChange">
    <PopoverTrigger as-child>
      <button
        type="button"
        class="inline-flex min-h-7 items-center justify-center rounded-md px-1.5 py-1 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
        :aria-label="`调整监测平台：${prompt.content}`"
      >
        <EngineAvatars v-if="current.length" :platforms="current" />
        <span v-else class="text-xs text-amber-700" :title="empty.title">{{ empty.label }}</span>
      </button>
    </PopoverTrigger>
    <PopoverContent align="center" class="w-60 p-1.5" @escape-key-down="discard = true">
      <p class="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">选择这条提问监测的 AI 平台</p>
      <p v-if="noVisible && !draft.length" class="px-2 pb-1.5 text-xs text-amber-700">
        {{ empty.label }}：所选平台已在全系统停用，重新启用后自动恢复
      </p>
      <div class="max-h-72 space-y-1.5 overflow-y-auto" role="group" aria-label="监测平台">
        <ul
          v-for="section in sections"
          :key="section.group"
          class="space-y-0.5"
          :aria-label="section.label"
        >
          <li class="px-2 pt-1 text-xs font-medium text-muted-foreground" aria-hidden="true">
            {{ section.label }}
          </li>
          <li v-for="target in section.targets" :key="target.platformKey">
            <label
              class="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm"
              :class="draft.includes(target.platformKey) ? 'bg-muted/70' : 'hover:bg-muted/50'"
            >
              <Checkbox
                :model-value="draft.includes(target.platformKey)"
                :aria-label="target.displayName"
                @update:model-value="toggle(target.platformKey, $event)"
              />
              <ModelMark :engine="target.platformKey" size="sm" />
              <span class="min-w-0 flex-1">
                <span class="block truncate">{{ target.displayName }}</span>
                <span v-if="!target.available" class="block text-xs text-amber-700">
                  {{ PLATFORM_UNAVAILABLE_TEXT }}
                </span>
              </span>
            </label>
          </li>
        </ul>
      </div>
      <p v-if="notice" class="px-2 pt-1.5 text-xs text-amber-700">{{ notice }}</p>
      <p v-if="lastWarning" class="px-2 pt-1.5 text-xs text-destructive" role="alert">
        至少选择一个 AI 平台
      </p>
      <p v-else-if="cost.checks" class="px-2 pt-1.5 text-xs text-muted-foreground">
        关闭后保存，新增平台预计最多补采
        <span class="tabular-nums">{{ cost.checks }}</span> 次检测，约
        <span class="tabular-nums">{{ formatCredits(cost.credits) }}</span> 积分
      </p>
      <p v-else class="px-2 pt-1.5 text-xs text-muted-foreground">关闭后自动保存，按 Esc 取消</p>
    </PopoverContent>
  </Popover>
</template>
