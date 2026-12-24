<script setup lang="ts">
import { computed } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import type { BackfillView } from '@/api/modelVisibility'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { backfillCell, backfillSummary } from './logic'

/**
 * 管理员补采的结果弹窗（按模型「补采今日」与「全局补采」共用）：请求中不可关闭（服务端逐个品牌同步处理），
 * 失败可重试（沿用同一次点击的幂等键），结果按汇总 + 逐品牌一行展示，行内列出各平台明细。
 */
const props = defineProps<{
  title: string
  description: string
  /** 没有品牌时的说明。 */
  emptyText: string
  loading: boolean
  error: string
  result: BackfillView | null
}>()
const emit = defineEmits<{ close: []; retry: [] }>()

const stats = computed(() => (props.result ? backfillSummary(props.result) : []))
const rows = computed(() =>
  (props.result?.items ?? []).map((item) => ({
    key: `${item.tenantId}:${item.siteId}`,
    site: item.siteName,
    tenant: item.tenantName,
    cell: backfillCell(item.result),
  })),
)
function close(open: boolean) {
  if (!open && !props.loading) emit('close')
}
function hold(event: Event) {
  if (props.loading) event.preventDefault()
}
</script>

<template>
  <Dialog open @update:open="close">
    <DialogContent
      class="max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-3xl"
      :show-close-button="!loading"
      @escape-key-down="hold"
      @pointer-down-outside="hold"
      @interact-outside="hold"
    >
      <DialogHeader>
        <DialogTitle>{{ title }}</DialogTitle>
        <DialogDescription>{{ description }}</DialogDescription>
      </DialogHeader>

      <p
        v-if="loading"
        role="status"
        class="flex items-start gap-2 rounded-lg border bg-muted/30 px-4 py-6 text-sm text-muted-foreground"
      >
        <Loader2
          class="mt-0.5 size-4 shrink-0 animate-spin"
        />正在逐个品牌检查并补采，品牌较多时可能需要几分钟，请不要关闭页面。
      </p>
      <div
        v-else-if="error"
        role="alert"
        class="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm"
      >
        <span class="text-destructive">补采失败：{{ error }}</span>
        <Button variant="outline" size="sm" @click="emit('retry')">重试</Button>
      </div>
      <template v-else-if="result">
        <dl class="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <div v-for="stat in stats" :key="stat.key" class="rounded-lg border px-3 py-2">
            <dt class="text-xs text-muted-foreground">
              {{ stat.label
              }}<span v-if="stat.unit" class="ml-1 text-muted-foreground/70"
                >（{{ stat.unit }}）</span
              >
            </dt>
            <dd
              class="mt-0.5 text-xl font-semibold tabular-nums"
              :class="{
                'text-emerald-700': stat.tone === 'good',
                'text-amber-800': stat.tone === 'warn',
              }"
            >
              {{ stat.value }}
            </dd>
          </div>
        </dl>
        <p
          v-if="!result.items.length"
          role="status"
          class="rounded-lg border px-4 py-6 text-center text-sm text-muted-foreground"
        >
          {{ emptyText }}
        </p>
        <div v-else class="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>品牌</TableHead>
                <TableHead>团队</TableHead>
                <TableHead>结果</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow v-for="row in rows" :key="row.key">
                <TableCell class="max-w-40 truncate align-top font-medium" :title="row.site">{{
                  row.site
                }}</TableCell>
                <TableCell
                  class="max-w-40 truncate align-top text-muted-foreground"
                  :title="row.tenant"
                  >{{ row.tenant }}</TableCell
                >
                <TableCell
                  class="min-w-64 align-top whitespace-normal"
                  :title="row.cell.title || undefined"
                >
                  <span
                    :class="row.cell.tone ? tagClass(row.cell.tone) : 'text-muted-foreground'"
                    >{{ row.cell.label }}</span
                  >
                  <span v-if="row.cell.platforms" class="mt-1 block tabular-nums">{{
                    row.cell.platforms
                  }}</span>
                  <span
                    v-if="row.cell.detail"
                    class="mt-1 block text-xs text-muted-foreground tabular-nums"
                    >{{ row.cell.detail }}</span
                  >
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </template>

      <DialogFooter>
        <Button variant="outline" :disabled="loading" @click="emit('close')">关闭</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
