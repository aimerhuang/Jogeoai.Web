<script setup lang="ts">
import { computed, ref } from 'vue'
import { Copy, Download, TriangleAlert } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import type { PlanCodeBatchResult } from '@/api/planCodes'
import { formatDate } from '@/utils/format'
import { codesCsv, csvFileName } from '../logic'

/** 明文只在 props.result 的内存里；组件不做任何持久化或日志输出。 */
const props = defineProps<{ result: PlanCodeBatchResult | null; planName?: string }>()
const emit = defineEmits<{ close: [] }>()
const copied = ref(false)
const open = computed(() => props.result !== null)
const text = computed(() => props.result?.codes.join('\n') ?? '')

async function copyAll() {
  if (!props.result) return
  try {
    await navigator.clipboard.writeText(text.value)
    copied.value = true
    setTimeout(() => {
      copied.value = false
    }, 2000)
  } catch {
    copied.value = false
  }
}
function download() {
  if (!props.result) return
  const blob = new Blob([codesCsv(props.result.codes, props.result.batch)], {
    type: 'text/csv;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = csvFileName(props.result.batch.batchId)
  link.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <Dialog :open="open" @update:open="(value) => !value && emit('close')">
    <DialogContent class="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>卡密已生成</DialogTitle>
        <DialogDescription v-if="result">
          {{ planName || result.batch.planCode }} · {{ Number(result.batch.months) }} 个月 ·
          {{ result.codes.length }} 张 · 有效期
          {{ result.batch.expiresAt ? formatDate(result.batch.expiresAt) : '不限' }}
          <span class="block text-xs">批次 {{ result.batch.batchId }}</span>
        </DialogDescription>
      </DialogHeader>
      <div
        class="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800"
        role="alert"
      >
        <TriangleAlert class="mt-0.5 size-4 shrink-0" />
        <span>明文卡密仅此一次展示，关闭后无法再次查看，请立即复制或下载 CSV 妥善保存。</span>
      </div>
      <Textarea
        v-if="result"
        class="h-56 resize-none bg-muted/30 font-mono text-sm tabular-nums"
        readonly
        spellcheck="false"
        aria-label="卡密列表"
        :model-value="text"
      />
      <DialogFooter class="gap-2">
        <Button variant="outline" @click="copyAll">
          <Copy />
          {{ copied ? '已复制' : '复制全部' }}
        </Button>
        <Button variant="outline" @click="download">
          <Download />
          下载 CSV
        </Button>
        <Button @click="emit('close')">我已保存，关闭</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
