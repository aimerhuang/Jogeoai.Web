<script setup lang="ts">
import { computed, ref } from 'vue'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import AppChannelBadge from '@/components/common/AppChannelBadge.vue'
import WebChannelBadge from '@/components/common/WebChannelBadge.vue'
import ModelMark from '@/components/common/ModelMark.vue'
import type { PromptViewWithGroup } from '@/api/prompts'
import type { ScopeTarget } from '../create/types'
import {
  formatCredits,
  groupScopeTargets,
  selectScopeTarget,
  scopeTargetLabel,
} from '../create/logic'
import {
  addedTargetKeys,
  emptyScopeText,
  scopeDraft,
  scopeHasNoVisiblePlatform,
  scopePatch,
  type ScopePatch,
} from '../logic'
import type { EngineOption } from '../usePromptsPage'
import EngineAvatars from './EngineAvatars.vue'

/**
 * 列表行内选择模型（PRD R1）：点击头像打开勾选弹层，选项为品牌已启用的「模型 × 回答模式」单元格，
 * 按「国内大模型」「国外大模型」两组列出。
 * 关闭弹层时有变化才保存（全选 = 全部平台），按 Esc 放弃；至少保留 1 个。新增的模型由服务端立即补采，
 * 底部按当前采样数与单价显示「预计最多」的补采量（当天已采过的由服务端去重）。
 */
const props = defineProps<{
  prompt: PromptViewWithGroup
  targets: readonly ScopeTarget[]
  engines: EngineOption[]
  /** 每日监控采样数与单价（来自监控视图的 billing）；缺失时采样按 1 计、不显示积分。 */
  sampleCount?: number | string | null
  unitPrice?: number | string | null
}>()
const emit = defineEmits<{ save: [patch: ScopePatch] }>()

const open = ref(false)
const draft = ref<string[]>([])
const lastWarning = ref(false)
let discard = false

const sections = computed(() => groupScopeTargets(props.targets))
const added = computed(() => addedTargetKeys(props.prompt, draft.value, props.targets))
const empty = computed(() => emptyScopeText(props.prompt))
/** 自定义范围的已选平台全部在全系统停用（targetKeys 为空）：显示「自定义（当前无可用平台）」，不当作全部平台。 */
const noVisible = computed(() => scopeHasNoVisiblePlatform(props.prompt))
const addedChecks = computed(() => added.value.length * Math.max(1, Number(props.sampleCount) || 1))
const addedCredits = computed(() =>
  props.unitPrice == null ? null : addedChecks.value * Number(props.unitPrice),
)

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
        <EngineAvatars v-if="engines.length" :engines="engines" />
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
          <li v-for="target in section.targets" :key="target.targetKey">
            <label
              class="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm"
              :class="
                target.availability !== 'available'
                  ? 'cursor-not-allowed opacity-60'
                  : draft.includes(target.targetKey)
                    ? 'cursor-pointer bg-muted/70'
                    : 'cursor-pointer hover:bg-muted/50'
              "
            >
              <Checkbox
                :model-value="draft.includes(target.targetKey)"
                :disabled="target.availability !== 'available'"
                :aria-label="scopeTargetLabel(target)"
                @update:model-value="toggle(target.targetKey, $event)"
              />
              <ModelMark :engine="target.engine" size="sm" />
              <!-- 可见顺序与 scopeTargetLabel 一致：「{模型} App」「{模型} 网页」。 -->
              <span class="min-w-0 flex-1 truncate">{{ target.displayName }}</span>
              <AppChannelBadge v-if="target.channel === 'app'" />
              <WebChannelBadge v-else-if="target.channel === 'web'" />
              <span
                v-if="target.modeTag"
                class="shrink-0 rounded-sm bg-muted px-1.5 py-px text-xs leading-4 text-foreground/80"
                >{{ target.modeTag }}</span
              >
              <span
                v-if="target.availability !== 'available'"
                class="shrink-0 text-xs text-muted-foreground"
                >暂不可用</span
              >
            </label>
          </li>
        </ul>
      </div>
      <p v-if="lastWarning" class="px-2 pt-1.5 text-xs text-destructive" role="alert">
        至少选择一个 AI 平台
      </p>
      <p v-else-if="added.length" class="px-2 pt-1.5 text-xs text-muted-foreground">
        关闭后保存，新增{{
          targets.some((target) => target.channel === 'app' || target.channel === 'web')
            ? ' API '
            : ''
        }}平台预计最多补采 <span class="tabular-nums">{{ addedChecks }}</span> 次检测<template
          v-if="addedCredits !== null"
          >，约 <span class="tabular-nums">{{ formatCredits(addedCredits) }}</span> 积分</template
        >
      </p>
      <p v-else class="px-2 pt-1.5 text-xs text-muted-foreground">关闭后自动保存，按 Esc 取消</p>
    </PopoverContent>
  </Popover>
</template>
