<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { Textarea } from '@/components/ui/textarea'
import {
  IMPORT_ERROR_TEXT,
  contentKey,
  parseImportText,
  type GroupRef,
  type ImportFormat,
  type ImportRowDraft,
} from './logic'

/**
 * 粘贴导入：粘贴后自动识别并加入已选清单；手动输入时在失焦或 ⌘/Ctrl+Enter 时识别。
 * 识别出的有效行交给父组件，文本框随即清空，跳过的行只在下方简短列出。
 */
const props = defineProps<{
  locale: string
  /** 品牌已有提问（未归档）的去重键。 */
  existingKeys: ReadonlySet<string>
  /** 已选清单的去重键。 */
  selectedKeys: ReadonlySet<string>
  /** 品牌已有分组（保留给调用方，识别时不再单独预览分组归属）。 */
  groups: readonly GroupRef[]
  /** 引导内使用：只支持「每行一句」。 */
  simple?: boolean
}>()
const emit = defineEmits<{ add: [rows: ImportRowDraft[]] }>()

const format = ref<ImportFormat>('line')
const text = ref('')
const skipped = ref<{ line: number; reason: string }[]>([])

const placeholders: Record<ImportFormat, string> = {
  line: '粘贴提问，每行一句，自动识别',
  pair: '粘贴文本，两行一组：分组 / 提问句\n跑鞋选购\n2026 年跑鞋怎么选',
}

function recognize() {
  if (!text.value.trim()) return
  const parsed = parseImportText(text.value, format.value)
  const seen = new Set<string>()
  const valid: ImportRowDraft[] = []
  const issues = parsed.errors.map((error) => ({ line: error.line, reason: IMPORT_ERROR_TEXT[error.code] }))
  for (const row of parsed.rows) {
    const key = contentKey(row.content, props.locale)
    if (props.existingKeys.has(key)) issues.push({ line: row.line, reason: '品牌已有' })
    else if (props.selectedKeys.has(key) || seen.has(key)) issues.push({ line: row.line, reason: '重复' })
    else {
      seen.add(key)
      valid.push(row)
    }
  }
  skipped.value = issues.sort((a, b) => a.line - b.line)
  if (valid.length) emit('add', valid)
  text.value = ''
}
function onPaste() {
  // 等粘贴内容写入 v-model 后再识别。
  void nextTick(recognize)
}
function switchFormat(value: ImportFormat) {
  format.value = value
  skipped.value = []
}
defineExpose({ hasDraft: computed(() => !!text.value.trim()) })
</script>

<template>
  <div class="space-y-2">
    <div v-if="!simple" class="flex justify-end gap-1 text-xs" role="radiogroup" aria-label="文本格式">
      <button
        v-for="option in [
          { value: 'line' as const, label: '每行一句' },
          { value: 'pair' as const, label: '分组 + 提问' },
        ]"
        :key="option.value"
        type="button"
        role="radio"
        class="rounded-sm px-2 py-0.5 transition-colors"
        :class="format === option.value ? 'bg-primary-soft text-primary' : 'text-muted-foreground hover:bg-muted'"
        :aria-checked="format === option.value"
        @click="switchFormat(option.value)"
      >
        {{ option.label }}
      </button>
    </div>
    <Textarea
      v-model="text"
      :rows="format === 'pair' ? 3 : 2"
      class="min-h-0 resize-y"
      :placeholder="placeholders[format]"
      aria-label="粘贴提问文本"
      @paste="onPaste"
      @blur="recognize"
      @keydown.meta.enter.prevent="recognize"
      @keydown.ctrl.enter.prevent="recognize"
      @input="skipped = []"
    />
    <p v-if="simple" class="text-xs text-muted-foreground">按顺序加入已选，最多 5 条。</p>
    <p v-if="skipped.length" class="line-clamp-2 text-xs text-amber-700" aria-live="polite">
      已跳过：<span v-for="(item, index) in skipped" :key="`${item.line}-${index}`"
        >{{ index ? '；' : '' }}第 {{ item.line }} 行{{ item.reason }}</span
      >
    </p>
  </div>
</template>
