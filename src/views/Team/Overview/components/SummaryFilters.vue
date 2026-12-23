<script setup lang="ts">
import { computed } from 'vue'
import { Building2, Calendar, Download, Share2 } from 'lucide-vue-next'
import ModelSelect from '@/components/common/ModelSelect.vue'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { RANGE_OPTIONS, type EngineOption, type OverviewState, type Range } from '../logic'

/** 筛选条：时间范围 / 模型 / 品牌三个单选；分享与导出为禁用占位（PRD D08）。 */
const props = defineProps<{
  state: OverviewState
  engines: { data: EngineOption[] | undefined; loading: boolean; error: string }
  brands: { value: string; label: string }[]
}>()
const emit = defineEmits<{ 'update:state': [value: OverviewState] }>()

// reka-ui 的 Select 不接受空字符串作为选项值，用哨兵表示「全部」。
const ALL = '__all__'
const rangeModel = computed({
  get: () => props.state.range,
  set: (value: Range) => emit('update:state', { ...props.state, range: value }),
})
const siteModel = computed({
  get: () => props.state.siteId || ALL,
  set: (value: string) =>
    emit('update:state', { ...props.state, siteId: value === ALL ? '' : value }),
})
const triggerClass = 'h-8 gap-1.5 bg-card text-xs [&>span]:gap-1.5'
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <Select v-model="rangeModel">
      <SelectTrigger :class="triggerClass" aria-label="时间范围">
        <Calendar class="size-3.5 text-primary" aria-hidden="true" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem v-for="item in RANGE_OPTIONS" :key="item.value" :value="item.value">
          {{ item.label }}
        </SelectItem>
      </SelectContent>
    </Select>

    <ModelSelect
      :source="engines"
      :model-value="state.engine"
      @update:model-value="emit('update:state', { ...state, engine: $event })"
    />

    <Select v-model="siteModel">
      <SelectTrigger :class="triggerClass" aria-label="品牌">
        <Building2 class="size-3.5 text-primary" aria-hidden="true" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem :value="ALL">全部品牌</SelectItem>
        <SelectItem v-for="item in brands" :key="item.value" :value="item.value">
          {{ item.label }}
        </SelectItem>
      </SelectContent>
    </Select>

    <Button variant="ghost" size="icon-sm" disabled title="即将上线" aria-label="分享（即将上线）">
      <Share2 />
    </Button>
    <Button variant="ghost" size="icon-sm" disabled title="即将上线" aria-label="导出（即将上线）">
      <Download />
    </Button>
  </div>
</template>
