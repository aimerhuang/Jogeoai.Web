<script setup lang="ts">
import { computed } from 'vue'
import { Checkbox } from '@/components/ui/checkbox'
import AppChannelBadge from '@/components/common/AppChannelBadge.vue'
import WebChannelBadge from '@/components/common/WebChannelBadge.vue'
import { groupScopeTargets, selectScopeTarget, scopeTargetLabel } from './logic'
import ModelMark from '@/components/common/ModelMark.vue'
import type { ScopeTarget } from './types'

/**
 * 选择 AI 平台范围：品牌已启用的「模型 × 回答模式」按「国内大模型」「国外大模型」两组列出；
 * 国内模型的 App 项带「App」标签；同一模型两种模式都启用时带「快速」/「深度」标签；不可用的置灰说明；至少选 1 个。
 * emptyNotice：未选任何平台时代替「请至少选择一个 AI 平台」的提示（编辑提问时，已选平台全部在全系统停用的
 * 「自定义（当前无可用平台）」范围不要求重新选择）。
 */
const props = withDefaults(
  defineProps<{
    targets: readonly ScopeTarget[]
    error?: string
    hint?: string
    emptyNotice?: string
  }>(),
  {
    error: '',
    hint: '本次新增的所有问题只在所选平台上监测；创建后可在「编辑提问」里单独修改。',
    emptyNotice: '',
  },
)
const selected = defineModel<string[]>({ required: true })

const sections = computed(() => groupScopeTargets(props.targets))
const usable = computed(() => props.targets.filter((target) => target.availability === 'available'))
const allChecked = computed(
  () =>
    usable.value.length > 0 &&
    usable.value.every((target) => selected.value.includes(target.targetKey)),
)

function toggle(key: string, value: boolean | 'indeterminate') {
  selected.value =
    value === true
      ? selectScopeTarget(selected.value, key)
      : selected.value.filter((item) => item !== key)
}
function toggleAll(value: boolean | 'indeterminate') {
  selected.value = value === true ? usable.value.map((target) => target.targetKey) : []
}
</script>

<template>
  <div class="space-y-3">
    <p
      v-if="error"
      class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-else-if="!targets.length"
      class="rounded-lg border border-dashed p-4 text-sm text-muted-foreground"
    >
      品牌还没有启用可用于每日监控的 AI 平台，请先在「团队管理 → 品牌」中配置监控目标。
    </p>
    <template v-else>
      <label class="flex items-center gap-2 text-sm">
        <Checkbox
          :model-value="allChecked"
          :disabled="!usable.length"
          @update:model-value="toggleAll"
        />
        全部平台（已选 {{ selected.length }}/{{ usable.length }}）
      </label>
      <div
        v-for="section in sections"
        :key="section.group"
        class="space-y-2"
        role="group"
        :aria-label="section.label"
      >
        <p class="text-xs font-medium text-muted-foreground">{{ section.label }}</p>
        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <label
            v-for="target in section.targets"
            :key="target.targetKey"
            class="flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm"
            :class="
              target.availability !== 'available'
                ? 'cursor-not-allowed opacity-60'
                : selected.includes(target.targetKey)
                  ? 'cursor-pointer border-primary/50 bg-primary-soft/60'
                  : 'cursor-pointer hover:bg-muted/40'
            "
          >
            <Checkbox
              :model-value="selected.includes(target.targetKey)"
              :disabled="target.availability !== 'available'"
              :aria-label="scopeTargetLabel(target)"
              @update:model-value="toggle(target.targetKey, $event)"
            />
            <ModelMark :engine="target.engine" size="sm" />
            <span class="min-w-0 flex-1">
              <span class="flex min-w-0 items-center gap-1.5">
                <!-- 可见顺序与 scopeTargetLabel 一致：「{模型} App」「{模型} 网页」。 -->
                <span class="truncate">{{ target.displayName }}</span>
                <AppChannelBadge v-if="target.channel === 'app'" />
                <WebChannelBadge v-else-if="target.channel === 'web'" />
                <span
                  v-if="target.modeTag"
                  class="shrink-0 rounded-sm bg-muted px-1.5 py-px text-xs leading-4 text-foreground/80"
                  >{{ target.modeTag }}</span
                >
              </span>
              <span
                v-if="target.availability !== 'available'"
                class="block text-xs text-muted-foreground"
              >
                暂不可用
              </span>
            </span>
          </label>
        </div>
      </div>
      <p v-if="!selected.length && emptyNotice" class="text-sm text-amber-700">{{ emptyNotice }}</p>
      <p v-else-if="!selected.length" class="text-sm text-destructive">请至少选择一个 AI 平台</p>
      <p v-if="hint" class="text-xs text-muted-foreground">{{ hint }}</p>
    </template>
  </div>
</template>
