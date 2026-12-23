<script setup lang="ts">
import { computed } from 'vue'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { reasonLength } from '@/views/Admin/Users/logic'
import { ADMIN_VIEW_QUICK_REASONS, REASON_MAX } from '@/utils/adminView'

/** 只读查看的原因输入：快捷选项（点选即把文本框换成该项，之后仍可修改）、必填文本框、字数与错误。进入与续期对话框共用。 */
const props = defineProps<{ id: string; error?: string; disabled?: boolean }>()
const reason = defineModel<string>({ required: true })
const length = computed(() => reasonLength(reason.value))
</script>

<template>
  <div class="space-y-1.5">
    <Label :for="props.id">查看原因（必填，最多 {{ REASON_MAX }} 字）</Label>
    <div class="flex flex-wrap gap-1.5" role="group" aria-label="快捷原因">
      <button
        v-for="item in ADMIN_VIEW_QUICK_REASONS"
        :key="item"
        type="button"
        class="rounded-lg border px-2 py-1 text-xs transition-colors hover:bg-muted disabled:opacity-50"
        :class="reason.trim() === item ? 'border-primary bg-primary-soft text-primary' : ''"
        :disabled="props.disabled"
        @click="reason = item"
      >
        {{ item }}
      </button>
    </div>
    <Textarea
      :id="props.id"
      v-model="reason"
      rows="3"
      placeholder="写明为什么要查看这个团队，例如对应的工单或客户问题"
      :aria-invalid="!!props.error"
      :disabled="props.disabled"
    />
    <div class="flex items-start justify-between gap-3 text-xs">
      <p v-if="props.error" class="text-rose-700" role="alert">{{ props.error }}</p>
      <p v-else class="text-muted-foreground">写入后台审计日志，不向团队成员展示。</p>
      <span
        class="shrink-0 tabular-nums"
        :class="length > REASON_MAX ? 'text-rose-700' : 'text-muted-foreground'"
        >{{ length }} / {{ REASON_MAX }}</span
      >
    </div>
  </div>
</template>
