<script setup lang="ts">
import { computed } from 'vue'
import { Copy } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import type { AuditLog } from '@/api/auditLogs'
import { copyText } from '@/utils/answer'
import { tagClass } from '@/components/common/tag'
import {
  actionLabel,
  actorDisplay,
  diffFields,
  formatAuditTime,
  formatValue,
  isStructured,
  targetTypeLabel,
  tenantDisplay,
  type DiffKind,
} from '../logic'

const props = defineProps<{ row: AuditLog | null }>()
const emit = defineEmits<{ close: [] }>()
const diff = computed(() => (props.row ? diffFields(props.row.before, props.row.after) : null))
const KIND_LABEL: Record<DiffKind, string> = {
  changed: '变更',
  unchanged: '未变',
  added: '新增',
  removed: '移除',
  afterOnly: '仅变更后记录',
  beforeOnly: '仅变更前记录',
}
// 只有真正的变化才高亮；只记录在一侧的字段按中性展示。
const HIGHLIGHT: ReadonlySet<DiffKind> = new Set(['changed', 'added', 'removed'])

async function copy(label: string, value: string) {
  try {
    await copyText(value)
    toast.success(`已复制${label}`)
  } catch {
    toast.error('复制失败，请手动选择文本')
  }
}
</script>

<template>
  <Sheet :open="!!row" @update:open="(value) => !value && emit('close')">
    <SheetContent class="w-full gap-0 overflow-y-auto data-[side=right]:sm:max-w-2xl">
      <template v-if="row && diff">
        <SheetHeader>
          <SheetTitle>{{ actionLabel(row.action) }}</SheetTitle>
          <SheetDescription class="font-mono text-xs">{{ row.action }}</SheetDescription>
        </SheetHeader>
        <div class="space-y-5 px-4 pb-6">
          <dl class="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-2 text-sm">
            <dt class="text-muted-foreground">时间</dt>
            <dd class="tabular-nums">{{ formatAuditTime(row.occurredAt) }}（北京时间）</dd>
            <dt class="text-muted-foreground">操作人</dt>
            <dd>
              {{ actorDisplay(row.actor).label }}
              <span v-if="row.actor.email && row.actor.displayName" class="text-muted-foreground">
                · {{ row.actor.email }}
              </span>
            </dd>
            <dt class="text-muted-foreground">操作人 ID</dt>
            <dd class="flex items-center gap-1 font-mono text-xs break-all">
              {{ row.actor.userId }}
              <Button
                variant="ghost"
                size="icon"
                class="size-6"
                aria-label="复制操作人 ID"
                @click="copy('操作人 ID', row.actor.userId)"
              >
                <Copy class="size-3.5" />
              </Button>
            </dd>
            <dt class="text-muted-foreground">事件 ID</dt>
            <dd class="flex items-center gap-1 font-mono text-xs break-all">
              {{ row.id }}
              <Button
                variant="ghost"
                size="icon"
                class="size-6"
                aria-label="复制事件 ID"
                @click="copy('事件 ID', row.id)"
              >
                <Copy class="size-3.5" />
              </Button>
            </dd>
            <dt class="text-muted-foreground">目标</dt>
            <dd>{{ targetTypeLabel(row.targetType) }}</dd>
            <dt class="text-muted-foreground">目标 ID</dt>
            <dd class="flex items-center gap-1 font-mono text-xs break-all">
              {{ row.targetId }}
              <Button
                variant="ghost"
                size="icon"
                class="size-6"
                aria-label="复制目标 ID"
                @click="copy('目标 ID', row.targetId)"
              >
                <Copy class="size-3.5" />
              </Button>
            </dd>
            <template v-if="row.tenantId">
              <dt class="text-muted-foreground">团队</dt>
              <dd>
                {{ tenantDisplay(row) }}
                <span class="font-mono text-xs text-muted-foreground">{{ row.tenantId }}</span>
              </dd>
            </template>
            <dt class="text-muted-foreground">原因</dt>
            <dd class="break-words whitespace-pre-wrap">{{ row.reason || '—' }}</dd>
            <dt class="text-muted-foreground">客户端 IP</dt>
            <dd class="font-mono text-xs tabular-nums">{{ row.clientIp || '—' }}</dd>
            <dt class="text-muted-foreground">User-Agent</dt>
            <dd class="font-mono text-xs break-all">{{ row.userAgent || '—' }}</dd>
          </dl>

          <section aria-label="变更内容">
            <h3 class="mb-2 text-sm font-medium">变更内容</h3>
            <p v-if="diff.mode === 'empty'" class="text-sm text-muted-foreground">
              该记录没有 before / after 摘要。
            </p>
            <div v-else-if="diff.mode === 'raw'" class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <p class="mb-1 text-xs text-muted-foreground">before</p>
                <pre class="overflow-x-auto rounded-lg border bg-muted/30 p-2 font-mono text-xs">{{
                  formatValue(diff.before)
                }}</pre>
              </div>
              <div>
                <p class="mb-1 text-xs text-muted-foreground">after</p>
                <pre class="overflow-x-auto rounded-lg border bg-muted/30 p-2 font-mono text-xs">{{
                  formatValue(diff.after)
                }}</pre>
              </div>
            </div>
            <div v-else class="overflow-x-auto rounded-lg border">
              <table class="w-full text-sm">
                <thead class="bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" class="px-3 py-2 text-left font-medium">字段</th>
                    <th scope="col" class="px-3 py-2 text-left font-medium">before</th>
                    <th scope="col" class="px-3 py-2 text-left font-medium">after</th>
                    <th scope="col" class="px-3 py-2 text-left font-medium">状态</th>
                  </tr>
                </thead>
                <tbody class="divide-y">
                  <tr
                    v-for="item in diff.rows"
                    :key="item.key"
                    class="align-top"
                    :class="HIGHLIGHT.has(item.kind) && 'bg-primary-soft'"
                    :data-kind="item.kind"
                  >
                    <td class="px-3 py-2 font-mono text-xs">{{ item.key }}</td>
                    <td class="px-3 py-2">
                      <pre
                        v-if="isStructured(item.before)"
                        class="font-mono text-xs whitespace-pre-wrap"
                        >{{ formatValue(item.before) }}</pre>
                      <span
                        v-else-if="item.kind === 'added' || item.kind === 'afterOnly'"
                        class="text-muted-foreground"
                        >—</span
                      >
                      <span v-else class="font-mono text-xs break-all">{{
                        formatValue(item.before)
                      }}</span>
                    </td>
                    <td class="px-3 py-2">
                      <pre
                        v-if="isStructured(item.after)"
                        class="font-mono text-xs whitespace-pre-wrap"
                        >{{ formatValue(item.after) }}</pre>
                      <span
                        v-else-if="item.kind === 'removed' || item.kind === 'beforeOnly'"
                        class="text-muted-foreground"
                        >—</span
                      >
                      <span v-else class="font-mono text-xs break-all">{{
                        formatValue(item.after)
                      }}</span>
                    </td>
                    <td class="px-3 py-2">
                      <span :class="tagClass(HIGHLIGHT.has(item.kind) ? 'primary' : 'neutral')">
                        {{ KIND_LABEL[item.kind] }}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </template>
    </SheetContent>
  </Sheet>
</template>
