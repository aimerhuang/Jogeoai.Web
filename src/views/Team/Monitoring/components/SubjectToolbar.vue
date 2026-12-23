<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, ChevronsUpDown, Loader2, Search } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { tagClass } from '@/components/common/tag'
import { brandSubjectTag, type TeamMonitoringBrand } from '../logic'

/**
 * 顶栏：配置对象选择器（全部品牌，可搜索；只有未开启监控的品牌带标签）、未保存提示与取消 / 保存。
 * 每个品牌单独配置，没有团队默认配置选项。切换只发出 select（siteId），未保存确认由页面路由守卫负责。
 */
const props = defineProps<{
  /** 当前品牌；尚未选定时为 null。 */
  brand: TeamMonitoringBrand | null
  brands: TeamMonitoringBrand[]
  dirty: boolean
  canEdit: boolean
  canSave: boolean
  saving: boolean
  /** 保存不可用的原因（有修改时）。 */
  saveHint: string
}>()
const emit = defineEmits<{ select: [siteId: string]; save: []; cancel: [] }>()

const open = ref(false)
const search = ref('')
watch(open, (value) => {
  if (!value) search.value = ''
})
const currentTag = computed(() => (props.brand ? brandSubjectTag(props.brand) : ''))
const matched = computed(() => {
  const needle = search.value.trim().toLowerCase()
  return props.brands.filter((brand) => !needle || brand.displayName.toLowerCase().includes(needle))
})
function choose(siteId: string) {
  open.value = false
  emit('select', siteId)
}
const isCurrent = (siteId: string) => props.brand?.siteId === siteId
</script>

<template>
  <div class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card px-4 py-3">
    <span class="text-sm text-muted-foreground">配置对象</span>
    <Popover v-model:open="open">
      <PopoverTrigger as-child>
        <Button
          variant="outline"
          class="max-w-full min-w-0 justify-between gap-2 sm:min-w-56"
          aria-label="选择配置对象"
          aria-haspopup="listbox"
        >
          <span class="min-w-0 truncate">{{ brand?.displayName ?? '选择品牌' }}</span>
          <span v-if="currentTag" :class="tagClass()">{{ currentTag }}</span>
          <ChevronsUpDown class="ml-auto size-4 text-muted-foreground" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" class="w-80 gap-2 p-2">
        <div class="relative">
          <Search
            class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input v-model="search" class="pl-8" placeholder="搜索品牌" aria-label="搜索品牌" />
        </div>
        <ul class="max-h-72 space-y-0.5 overflow-y-auto" role="listbox" aria-label="配置对象">
          <li v-for="item in matched" :key="item.siteId" role="none">
            <button
              type="button"
              role="option"
              :aria-selected="isCurrent(item.siteId)"
              class="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted"
              :class="isCurrent(item.siteId) ? 'bg-primary-soft text-primary' : ''"
              @click="choose(item.siteId)"
            >
              <span class="min-w-0 flex-1 truncate" :title="item.displayName">{{
                item.displayName
              }}</span>
              <span v-if="brandSubjectTag(item)" :class="tagClass()">{{
                brandSubjectTag(item)
              }}</span>
              <Check v-if="isCurrent(item.siteId)" class="size-4 shrink-0" aria-hidden="true" />
            </button>
          </li>
          <li
            v-if="search.trim() && !matched.length"
            role="none"
            class="px-2 py-3 text-center text-xs text-muted-foreground"
          >
            没有匹配「{{ search.trim() }}」的品牌
          </li>
        </ul>
      </PopoverContent>
    </Popover>

    <div class="ml-auto flex flex-wrap items-center justify-end gap-2">
      <span v-if="dirty" class="text-xs text-amber-700" role="status">有未保存的修改</span>
      <span v-if="saveHint" class="text-xs text-rose-700">{{ saveHint }}</span>
      <template v-if="canEdit">
        <Button variant="outline" :disabled="!dirty || saving" @click="emit('cancel')">取消</Button>
        <Button :disabled="!canSave" @click="emit('save')">
          <Loader2 v-if="saving" class="animate-spin" />
          保存
        </Button>
      </template>
    </div>
  </div>
</template>
