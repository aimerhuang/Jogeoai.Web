<script setup lang="ts">
import { Columns3 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { PRESET_OPTIONS, type Preset } from '../logic'

/** 列预设分段按钮；「列设置」（自定义列显隐与顺序）为 P1，禁用占位。 */
defineProps<{ preset: Preset }>()
const emit = defineEmits<{ 'update:preset': [value: Preset] }>()
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <div
      class="inline-flex items-center gap-0.5 rounded-lg border bg-card p-0.5"
      role="tablist"
      aria-label="列预设"
    >
      <button
        v-for="item in PRESET_OPTIONS"
        :key="item.value"
        type="button"
        role="tab"
        class="rounded-md px-3 py-1 text-xs font-medium transition-colors"
        :class="
          item.value === preset
            ? 'bg-primary text-primary-foreground'
            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
        "
        :aria-selected="item.value === preset"
        @click="emit('update:preset', item.value)"
      >
        {{ item.label }}
      </button>
    </div>
    <Button variant="outline" size="sm" disabled title="即将上线">
      <Columns3 />
      列设置
    </Button>
  </div>
</template>
