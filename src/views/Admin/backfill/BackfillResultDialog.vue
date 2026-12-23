<script setup lang="ts">
import { computed } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import type { ModelBackfillChannelResult, ModelBackfillTodayItem } from '@/api/modelVisibility'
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
import { backfillCell, backfillSummary, type BackfillTotals } from './logic'

const NOT_APPLICABLE: ModelBackfillChannelResult = {
  status: 'notApplicable',
  reasonCode: null,
  message: '',
  pairCount: 0,
  estimatedCredits: 0,
  replayed: false,
}

/**
 * 管理员补采的结果弹窗（按模型「补采今日」与「全局补采」共用）：请求中不可关闭（服务端逐个品牌同步处理），
 * 失败可重试（沿用同一次点击的幂等键），结果按汇总 + 逐品牌三个渠道（API、App、网页）展示。
 */
const props = defineProps<{
  title: string
  description: string
  /** 没有品牌时的说明。 */
  emptyText: string
  loading: boolean
  error: string
  result: (BackfillTotals & { items: readonly ModelBackfillTodayItem[] }) | null
}>()
const emit = defineEmits<{ close: []; retry: [] }>()

const stats = computed(() => (props.result ? backfillSummary(props.result) : []))
const rows = computed(() =>
  (props.result?.items ?? []).map((item) => ({
    key: `${item.tenantId}:${item.siteId}`,
    site: item.siteName,
    tenant: item.tenantName,
    cells: (['api', 'app', 'web'] as const).map((channel) => ({
      channel,
      // 旧服务端没有 web 部分时按不适用显示「—」。
      ...backfillCell(item[channel] ?? NOT_APPLICABLE, channel),
    })),
  })),
)
const empty = computed(
  () => !!props.result && (Number(props.result.brandCount) === 0 || !props.result.items.length),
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
      class="max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-4xl"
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
        <dl class="grid grid-cols-2 gap-2 sm:grid-cols-4">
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
          v-if="empty"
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
                <TableHead>API 结果</TableHead>
                <TableHead>App 结果</TableHead>
                <TableHead>网页结果</TableHead>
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
                  v-for="cell in row.cells"
                  :key="cell.channel"
                  class="max-w-56 align-top whitespace-normal"
                  :title="cell.title || undefined"
                >
                  <span v-if="cell.tone" :class="tagClass(cell.tone)">{{ cell.label }}</span>
                  <span v-else class="text-muted-foreground">{{ cell.label }}</span>
                  <span
                    v-if="cell.detail"
                    class="mt-1 block text-xs text-muted-foreground tabular-nums"
                    >{{ cell.detail }}</span
                  >
                  <span v-if="cell.note" class="mt-1 block text-xs text-amber-800">{{
                    cell.note
                  }}</span>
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
