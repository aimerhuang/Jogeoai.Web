<script setup lang="ts">
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { LANGUAGE_OPTIONS } from '../../shared'

/** 导入文章语言未知（und）时，保存前必须选择 zh-CN / en-US；默认简体中文。 */
withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })
const language = defineModel<string>({ required: true })
</script>

<template>
  <div class="flex items-center gap-2 text-xs">
    <span v-if="!compact" class="whitespace-nowrap text-muted-foreground">
      文章语言<span class="text-rose-500">*</span>
    </span>
    <Select v-model="language">
      <SelectTrigger size="sm" class="h-7 w-[120px]" aria-label="文章语言（必选）">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem v-for="item in LANGUAGE_OPTIONS" :key="item.value" :value="item.value">
          {{ item.label }}
        </SelectItem>
      </SelectContent>
    </Select>
  </div>
</template>
