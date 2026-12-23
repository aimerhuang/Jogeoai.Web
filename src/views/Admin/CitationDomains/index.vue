<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import { CheckCheck, Loader2, RefreshCw, Search, X } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatDate } from '@/utils/format'
import CandidatesTable from './components/CandidatesTable.vue'
import ReviewDialog from './components/ReviewDialog.vue'
import { HIGH_CONFIDENCE, QUERY_MAX, runSummary, STATUS_OPTIONS } from './logic'
import { useCitationDomainsPage } from './useCitationDomainsPage'

const page = useCitationDomainsPage()
const { filters, list } = page

// 搜索框输入 300ms 后生效；回车立即生效。
const search = ref(filters.value.q)
let timer: ReturnType<typeof setTimeout> | undefined
function applySearch() {
  clearTimeout(timer)
  if (search.value.trim() !== filters.value.q) page.update({ ...filters.value, q: search.value })
}
watch(search, () => {
  clearTimeout(timer)
  timer = setTimeout(applySearch, 300)
})
watch(
  () => filters.value.q,
  (value) => {
    if (search.value.trim() !== value) search.value = value
  },
)
onScopeDispose(() => clearTimeout(timer))

const tabs = computed(() => [
  ...STATUS_OPTIONS.map((item) => ({
    value: item.value,
    label: item.label,
    count: page.statusCount(item.value),
  })),
  { value: null, label: '全部', count: null },
])
const highConfidenceCount = computed(
  () =>
    list.items.value.filter(
      (row) =>
        row.status === 'pending_review' &&
        row.suggestion &&
        Number(row.suggestion.confidence) >= HIGH_CONFIDENCE,
    ).length,
)
const lastRun = computed(() => page.overview.value?.lastRun ?? null)
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <div class="flex flex-wrap items-start gap-4">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold tracking-tight">来源域名审核</h2>
        <p class="mt-1 text-sm text-muted-foreground">
          每天北京时间 03:00 识别一次「引用来源」里的未分类域名（近 30 天被 2 个及以上回答引用），
          模型给出建议类别；审核通过后才写入全局来源域名字典，对所有团队生效。每个操作都会写入审计日志。
        </p>
      </div>
      <Button
        class="ml-auto"
        variant="ghost"
        size="icon"
        aria-label="刷新"
        :disabled="list.loading.value"
        @click="page.refreshAll"
      >
        <RefreshCw :class="{ 'animate-spin': list.loading.value }" />
      </Button>
    </div>

    <p
      v-if="page.schemaMissing.value"
      role="alert"
      class="rounded-xl border bg-card px-4 py-3 text-sm"
    >
      来源域名审核尚未启用：后端还没有执行迁移 078。
    </p>
    <section v-else class="rounded-xl border bg-card px-4 py-3 text-sm">
      <p v-if="page.overviewError.value" class="text-rose-700" role="alert">
        概览加载失败：{{ page.overviewError.value }}
      </p>
      <p v-else-if="!page.overview.value" class="flex items-center gap-2 text-muted-foreground">
        <Loader2 class="size-4 animate-spin" />正在读取最近一次识别…
      </p>
      <template v-else>
        <p>{{ runSummary(lastRun) }}</p>
        <p v-if="lastRun?.finishedAt" class="mt-0.5 text-xs text-muted-foreground tabular-nums">
          结束于 {{ formatDate(lastRun.finishedAt) }}
        </p>
      </template>
    </section>

    <section class="space-y-3 rounded-xl border bg-card px-4 py-3">
      <div class="flex flex-wrap items-center gap-2" role="tablist" aria-label="候选状态">
        <button
          v-for="tab in tabs"
          :key="tab.value ?? 'all'"
          type="button"
          role="tab"
          :aria-selected="filters.status === tab.value"
          class="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm transition-colors"
          :class="
            filters.status === tab.value
              ? 'bg-primary-soft font-medium text-primary'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground'
          "
          @click="page.update({ ...filters, status: tab.value })"
        >
          {{ tab.label }}
          <span v-if="tab.count !== null" class="tabular-nums">{{ tab.count }}</span>
        </button>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <div class="relative w-72">
          <Search
            class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            v-model="search"
            class="pr-8 pl-8"
            placeholder="搜索域名"
            aria-label="搜索域名"
            :maxlength="QUERY_MAX"
            @keydown.enter="applySearch"
          />
          <button
            v-if="search"
            type="button"
            class="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm text-muted-foreground hover:text-foreground"
            aria-label="清除搜索"
            @click="search = ''"
          >
            <X class="size-4" />
          </button>
        </div>
        <template v-if="page.selectable.value.length">
          <Button
            variant="outline"
            size="sm"
            :disabled="page.busy.value || !highConfidenceCount"
            @click="page.selectHighConfidence"
          >
            勾选置信度 ≥ {{ Math.round(HIGH_CONFIDENCE * 100) }}% 的建议
          </Button>
          <Button
            v-if="page.selected.value.size"
            variant="ghost"
            size="sm"
            :disabled="page.busy.value"
            @click="page.clearSelection"
          >
            取消勾选
          </Button>
          <Button
            size="sm"
            class="ml-auto"
            :disabled="page.busy.value || !page.selected.value.size"
            @click="page.batchApprove"
          >
            <Loader2 v-if="page.busy.value" class="animate-spin" />
            <CheckCheck v-else />
            按建议通过 <span class="tabular-nums">{{ page.selected.value.size }}</span> 个
          </Button>
        </template>
      </div>
    </section>

    <CandidatesTable
      :items="list.items.value"
      :loading="list.loading.value"
      :loaded="page.loaded.value"
      :error="page.errorText.value"
      :has-more="!!list.nextCursor.value"
      :filtered="!!filters.q || filters.status !== null"
      :selected="page.selected.value"
      :busy="page.busy.value"
      @action="page.open"
      @toggle="page.toggle"
      @load-more="list.loadMore"
      @reload="list.reload"
      @clear="page.update({ status: null, q: '' })"
    />
    <ReviewDialog
      :target="page.dialog.value"
      :busy="page.busy.value"
      :error="page.actionError.value"
      @close="page.close"
      @approve="page.approve"
      @reject="page.reject"
      @requeue="page.requeue"
    />
  </div>
</template>
