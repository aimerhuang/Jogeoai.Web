<script setup lang="ts">
import { Plus, Search } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import type { Brand } from '@/types'
import { brandInitial, type LimitState } from '../logic'

/** 左栏：品牌计数、添加入口、搜索与列表；只含 active 品牌。 */
defineProps<{
  brands: Brand[]
  filtered: Brand[]
  selectedId: string
  query: string
  loading: boolean
  error: string
  limit: LimitState
  canEdit: boolean
}>()
const emit = defineEmits<{
  'update:query': [value: string]
  select: [siteId: string]
  add: []
  retry: []
}>()
</script>

<template>
  <aside class="flex min-h-0 flex-col gap-3" aria-label="品牌列表">
    <div class="flex items-center justify-between gap-2">
      <h3 class="text-sm font-semibold">品牌 ({{ brands.length }})</h3>
      <Button
        variant="secondary"
        size="sm"
        :disabled="!canEdit || limit.reached"
        :title="
          !canEdit
            ? '当前角色不能添加品牌'
            : limit.reached
              ? `已达 ${limit.current}/${limit.limit} 个品牌上限，升级套餐`
              : '通过介绍文字或网址创建新品牌'
        "
        @click="emit('add')"
      >
        <Plus />
        添加品牌
      </Button>
    </div>
    <p v-if="limit.reached" class="text-xs text-muted-foreground">
      已达 {{ limit.current }}/{{ limit.limit }} 个品牌上限，<RouterLink
        to="/subscription"
        class="text-primary hover:underline"
        >升级套餐</RouterLink
      >
    </p>
    <div class="relative">
      <Search
        class="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        :model-value="query"
        class="pl-8"
        placeholder="搜索品牌"
        aria-label="搜索品牌"
        @update:model-value="emit('update:query', String($event))"
      />
    </div>
    <div v-if="loading" class="space-y-2">
      <Skeleton v-for="n in 3" :key="n" class="h-12 w-full rounded-lg" />
    </div>
    <div
      v-else-if="error"
      class="space-y-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
      role="alert"
    >
      <p>{{ error }}</p>
      <Button variant="outline" size="xs" @click="emit('retry')">重试</Button>
    </div>
    <p
      v-else-if="!brands.length"
      class="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground"
    >
      尚未添加品牌
    </p>
    <p v-else-if="!filtered.length" class="px-1 text-sm text-muted-foreground">没有匹配的品牌</p>
    <ul v-else class="space-y-1" role="listbox" aria-label="品牌">
      <li v-for="brand in filtered" :key="brand.siteId">
        <button
          type="button"
          role="option"
          :aria-selected="brand.siteId === selectedId"
          class="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors"
          :class="
            brand.siteId === selectedId
              ? 'bg-primary-soft font-medium text-primary'
              : 'hover:bg-muted text-foreground'
          "
          @click="emit('select', brand.siteId)"
        >
          <span
            class="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-white"
            aria-hidden="true"
          >
            {{ brandInitial(brand.name) }}
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate">{{ brand.name }}</span>
            <span class="block truncate text-xs font-normal text-muted-foreground">
              {{ brand.primaryDomain || '未填写官网' }}
            </span>
          </span>
        </button>
      </li>
    </ul>
  </aside>
</template>
