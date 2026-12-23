<script setup lang="ts">
import { computed, onScopeDispose, ref } from 'vue'
import { toast } from 'vue-sonner'
import {
  ArrowLeft,
  CircleAlert,
  Download,
  Eye,
  FileSpreadsheet,
  Link2,
  Loader2,
  Upload,
} from 'lucide-vue-next'
import { sourcesApi, type SourceImportPreview, type SourceImportRow } from '@/api/sources'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { formatNumber } from '@/utils/format'
import { errorMessage } from '@/utils/request'
import {
  excelErrorText,
  excelFileError,
  IMPORT_ROW_LIMIT,
  importDoneText,
  importErrorText,
  importRowNumber,
  importRowUrl,
  importStatusMeta,
  isIdempotencyKeyRejected,
  lineErrorsText,
  parseImportText,
  previewCounts,
} from '../logic'

/**
 * 导入信源面板（信源清单内可展开）：文本 / Excel 两种输入 → 查看导入预览（不写库，逐行状态）→ 确认导入。
 * 幂等键在首次确认时生成，失败重试沿用；返回修改或重新预览后作废。确认成功后通知页面刷新并收起。
 */
const props = defineProps<{ siteId: string }>()
const emit = defineEmits<{ imported: [] }>()

type Mode = 'text' | 'excel'
const mode = ref<Mode>('text')

// ---------- 文本 ----------
const text = ref('')
const PLACEHOLDER = [
  'https://example.com/article | 文章标题 | 2026-09-29',
  'https://example.com/another || 2026-09-29',
  'https://example.com/link-only',
].join('\n')

// ---------- Excel ----------
const fileInput = ref<HTMLInputElement | null>(null)
const fileName = ref('')
const excelRows = ref<SourceImportRow[] | null>(null)
/** 解析时跳过的空行（三列都为空）。 */
const parsing = ref(false)
let parseGeneration = 0

async function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  input.value = ''
  if (!file) return
  const id = ++parseGeneration
  inputError.value = ''
  excelRows.value = null
  fileName.value = file.name
  const local = excelFileError(file)
  if (local) {
    inputError.value = local
    return
  }
  parsing.value = true
  try {
    const result = await sourcesApi.parseExcel(props.siteId, file)
    if (id !== parseGeneration || disposed) return
    const rows = Array.isArray(result.rows) ? result.rows : []
    excelRows.value = rows
    if (!rows.length) inputError.value = 'Excel 中没有可导入的数据行'
    else if (rows.length > IMPORT_ROW_LIMIT)
      inputError.value = `一次最多导入 ${IMPORT_ROW_LIMIT} 条，当前 ${rows.length} 条`
  } catch (failure) {
    if (id !== parseGeneration || disposed) return
    inputError.value = excelErrorText(failure)
  } finally {
    if (id === parseGeneration) parsing.value = false
  }
}

// ---------- 模板 ----------
const downloading = ref(false)
async function downloadTemplate() {
  if (downloading.value) return
  downloading.value = true
  try {
    const blob = await sourcesApi.template(props.siteId)
    if (disposed) return
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = '信源导入模板.xlsx'
    anchor.rel = 'noopener'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (failure) {
    if (!disposed) toast.error(`模板下载失败：${errorMessage(failure)}`)
  } finally {
    downloading.value = false
  }
}

// ---------- 预览与确认 ----------
const inputError = ref('')
const preview = ref<SourceImportPreview | null>(null)
const previewRows = ref<SourceImportRow[]>([])
const previewing = ref(false)
const confirming = ref(false)
const confirmError = ref('')
let idempotencyKey: string | null = null
let previewGeneration = 0
let disposed = false
onScopeDispose(() => {
  disposed = true
  previewGeneration++
  parseGeneration++
})

const parsedText = computed(() => parseImportText(text.value))
const canPreview = computed(() => {
  if (previewing.value || parsing.value) return false
  if (mode.value === 'text') return !!text.value.trim()
  return !!excelRows.value?.length && excelRows.value.length <= IMPORT_ROW_LIMIT
})

function rowsToPreview(): SourceImportRow[] | null {
  if (mode.value === 'excel') {
    const rows = excelRows.value ?? []
    if (!rows.length) {
      inputError.value = '请先选择 Excel 文件'
      return null
    }
    if (rows.length > IMPORT_ROW_LIMIT) {
      inputError.value = `一次最多导入 ${IMPORT_ROW_LIMIT} 条，当前 ${rows.length} 条`
      return null
    }
    return rows
  }
  const parsed = parsedText.value
  if (parsed.error) {
    inputError.value = parsed.error
    return null
  }
  if (parsed.errors.length) {
    inputError.value = lineErrorsText(parsed.errors)
    return null
  }
  return parsed.rows
}

async function runPreview() {
  inputError.value = ''
  const rows = rowsToPreview()
  if (!rows || previewing.value) return
  const id = ++previewGeneration
  previewing.value = true
  confirmError.value = ''
  try {
    const result = await sourcesApi.importPreview(props.siteId, rows)
    if (id !== previewGeneration) return
    preview.value = result
    previewRows.value = rows
    idempotencyKey = null
  } catch (failure) {
    if (id !== previewGeneration) return
    const message = importErrorText(failure).message
    if (preview.value) confirmError.value = message
    else inputError.value = message
  } finally {
    if (id === previewGeneration) previewing.value = false
  }
}

function backToInput() {
  previewGeneration++
  preview.value = null
  previewRows.value = []
  idempotencyKey = null
  confirmError.value = ''
  previewing.value = false
}

const items = computed(() => preview.value?.items ?? [])
const counts = computed(() => previewCounts(preview.value))
const canConfirm = computed(
  () => !!preview.value && counts.value.importable > 0 && !confirming.value && !previewing.value,
)

async function confirm() {
  const current = preview.value
  if (!current || !canConfirm.value) return
  idempotencyKey ??= crypto.randomUUID()
  confirming.value = true
  confirmError.value = ''
  try {
    const result = await sourcesApi.importConfirm(
      props.siteId,
      { rows: previewRows.value, requestHash: current.requestHash },
      idempotencyKey,
    )
    // 已写入：即使面板已卸载（切换页签或品牌）也提示结果。
    toast.success(importDoneText(result ?? {}))
    if (disposed) return
    text.value = ''
    excelRows.value = null
    fileName.value = ''
    backToInput()
    emit('imported')
  } catch (failure) {
    if (disposed) return
    const { message, action } = importErrorText(failure)
    confirmError.value = message
    if (isIdempotencyKeyRejected(failure)) idempotencyKey = null
    // 409 IMPORT_PREVIEW_STALE / IDEMPOTENCY_CONFLICT：作废幂等键，按当前行重新预览，请用户核对后再确认。
    if (action === 'repreview') {
      idempotencyKey = null
      const before = preview.value
      await runPreview()
      if (disposed) return
      confirmError.value =
        preview.value && preview.value !== before
          ? '导入内容与预览不一致，已重新预览，请核对后再确认导入。'
          : message
    }
  } finally {
    confirming.value = false
  }
}

function switchMode(value: Mode) {
  if (value === mode.value) return
  mode.value = value
  inputError.value = ''
}

function modeClass(active: boolean) {
  return cn(
    'inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
    active
      ? 'bg-card font-medium text-primary ring-1 ring-border'
      : 'text-muted-foreground hover:text-foreground',
  )
}
</script>

<template>
  <section class="space-y-3 border-b px-4 py-4" aria-label="导入信源">
    <!-- 输入 -->
    <template v-if="!preview">
      <div class="flex flex-wrap items-center gap-2">
        <div
          class="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5"
          role="radiogroup"
          aria-label="导入方式"
        >
          <button
            type="button"
            role="radio"
            :aria-checked="mode === 'text'"
            :class="modeClass(mode === 'text')"
            @click="switchMode('text')"
          >
            <Link2 class="size-3.5" aria-hidden="true" />
            文本导入
          </button>
          <button
            type="button"
            role="radio"
            :aria-checked="mode === 'excel'"
            :class="modeClass(mode === 'excel')"
            @click="switchMode('excel')"
          >
            <FileSpreadsheet class="size-3.5" aria-hidden="true" />
            Excel 导入
          </button>
        </div>
        <Button
          variant="ghost"
          size="sm"
          class="ml-auto text-primary"
          :disabled="downloading"
          @click="downloadTemplate"
        >
          <Loader2 v-if="downloading" class="animate-spin" />
          <Download v-else />
          下载 Excel 模板
        </Button>
      </div>

      <div v-if="mode === 'text'" class="space-y-2">
        <Textarea
          v-model="text"
          :placeholder="PLACEHOLDER"
          rows="5"
          class="min-h-32 font-mono text-sm"
          aria-label="信源链接，每行一条"
          @input="inputError = ''"
        />
        <div class="space-y-0.5 text-xs leading-5 text-muted-foreground">
          <p>每行一条信源：</p>
          <p>仅链接：https://example.com/article</p>
          <p>链接和标题：https://example.com/article | 文章标题</p>
          <p>链接、标题和日期：https://example.com/article | 文章标题 | 2026-09-29</p>
          <p>链接必填；标题和日期可留空。仅填写日期时使用「链接 || 2026-09-29」。</p>
        </div>
      </div>

      <div v-else class="space-y-2">
        <div
          class="flex flex-wrap items-center gap-3 rounded-xl border border-dashed px-4 py-5 text-sm"
        >
          <span
            class="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
            aria-hidden="true"
          >
            <FileSpreadsheet class="size-5" />
          </span>
          <div class="min-w-0 flex-1 space-y-0.5">
            <p v-if="fileName" class="truncate font-medium" :title="fileName">{{ fileName }}</p>
            <p v-else class="font-medium">选择按模板填写的 Excel 文件</p>
            <p class="text-xs text-muted-foreground">
              <template v-if="parsing">正在读取…</template>
              <template v-else-if="excelRows?.length">
                <!-- 不展示 skippedEmptyRows：后端把只有格式的空行也计入，数字可能很大。 -->
                已读取 <span class="tabular-nums">{{ formatNumber(excelRows.length) }}</span> 行
              </template>
              <template v-else>
                只读第一个工作表；三列依次为链接（必填）、标题、发布日期，最多
                {{ IMPORT_ROW_LIMIT }} 行，文件不超过 2 MB。
              </template>
            </p>
          </div>
          <input
            ref="fileInput"
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            class="hidden"
            @change="onFile"
          />
          <Button variant="outline" size="sm" :disabled="parsing" @click="fileInput?.click()">
            <Loader2 v-if="parsing" class="animate-spin" />
            <Upload v-else />
            {{ fileName ? '重新选择' : '选择文件' }}
          </Button>
        </div>
      </div>

      <p v-if="inputError" class="flex items-start gap-1.5 text-xs text-rose-700" role="alert">
        <CircleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        {{ inputError }}
      </p>

      <div class="flex flex-wrap items-center gap-3">
        <p class="text-xs text-muted-foreground">
          确认导入前不会写入；链接必填，日期格式为 YYYY-MM-DD，有效性在预览中逐行检查。
        </p>
        <Button class="ml-auto rounded-full px-4" :disabled="!canPreview" @click="runPreview">
          <Loader2 v-if="previewing" class="animate-spin" />
          <Eye v-else />
          查看导入预览
        </Button>
      </div>
    </template>

    <!-- 预览 -->
    <template v-else>
      <div class="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" :disabled="confirming" @click="backToInput">
          <ArrowLeft />
          返回修改
        </Button>
        <p class="text-sm" role="status">
          共 <span class="tabular-nums">{{ formatNumber(counts.total) }}</span> 行：可导入
          <span class="font-medium text-primary tabular-nums">{{
            formatNumber(counts.importable)
          }}</span>
          条，跳过 <span class="tabular-nums">{{ formatNumber(counts.skipped) }}</span> 条，无效
          <span class="tabular-nums" :class="counts.invalid ? 'text-rose-700' : ''">
            {{ formatNumber(counts.invalid) }}
          </span>
          条
        </p>
      </div>

      <div class="max-h-80 overflow-auto rounded-xl border">
        <table class="w-full text-left text-sm">
          <thead class="sticky top-0 bg-muted text-xs text-muted-foreground">
            <tr>
              <th class="w-12 px-3 py-2 font-medium">行</th>
              <th class="px-3 py-2 font-medium">链接</th>
              <th class="px-3 py-2 font-medium">标题</th>
              <th class="w-28 px-3 py-2 font-medium">发布日期</th>
              <th class="w-40 px-3 py-2 font-medium">状态</th>
            </tr>
          </thead>
          <tbody class="divide-y">
            <tr v-for="item in items" :key="String(item.index)" class="align-top">
              <td class="px-3 py-2 text-muted-foreground tabular-nums">
                {{ importRowNumber(item) }}
              </td>
              <td class="max-w-[320px] px-3 py-2 text-xs break-all">
                {{ importRowUrl(item) }}
              </td>
              <td class="max-w-[240px] px-3 py-2 break-words">
                <span v-if="item.title">{{ item.title }}</span>
                <span v-else class="text-muted-foreground">读取页面标题</span>
              </td>
              <td class="px-3 py-2 whitespace-nowrap tabular-nums">
                <span v-if="item.publishedDate">{{ item.publishedDate }}</span>
                <span v-else class="text-muted-foreground">未设置</span>
              </td>
              <td class="px-3 py-2">
                <span :class="tagClass(importStatusMeta(item.status).tone)">
                  {{ importStatusMeta(item.status).label }}
                </span>
                <p v-if="item.message" class="mt-1 text-xs text-muted-foreground">
                  {{ item.message }}
                </p>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <p v-if="confirmError" class="flex items-start gap-1.5 text-xs text-rose-700" role="alert">
        <CircleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        {{ confirmError }}
      </p>

      <div class="flex flex-wrap items-center gap-3">
        <p class="text-xs text-muted-foreground">
          只导入「可导入」与「恢复追踪」的行，导入后自动开启引用追踪。导入本身免费；追踪中的链接从次日起每条每天消耗
          10 积分。
        </p>
        <Button class="ml-auto rounded-full px-4" :disabled="!canConfirm" @click="confirm">
          <Loader2 v-if="confirming || previewing" class="animate-spin" />
          确认导入 {{ formatNumber(counts.importable) }} 条
        </Button>
      </div>
    </template>
  </section>
</template>
