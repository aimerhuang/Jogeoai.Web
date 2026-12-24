<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { Loader2, Plus, X } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  checkLinkRows,
  LINK_ACTIVE_MAX,
  publicationPlatform,
  splitPastedLinks,
  type LinkFailure,
} from '../logic'

/**
 * 关联已发布链接的表单：一次可填多条，平台按域名识别。详情页放在 LinkAssociateDialog 里，列表「管理发布链接」
 * 弹框内嵌。提交交给 addLinks（useArticleDetail().addLinks）；没有登记成功的链接留在表单里并显示原因。
 * 登记与追踪都不消耗积分。每次挂载都是空表单。
 */
const props = withDefaults(
  defineProps<{
    /** 已有的有效链接数，用于限制还能添加几行。 */
    activeLinks: number
    addLinks: (urls: string[]) => Promise<LinkFailure[]>
    submitting: boolean
    /** 同一页面出现多个表单时区分 id。 */
    idPrefix?: string
  }>(),
  { idPrefix: 'publication' },
)
const emit = defineEmits<{ cancel: []; done: [] }>()

interface Row {
  id: number
  url: string
  error: string
}
let nextId = 0
const newRow = (url = '', error = ''): Row => ({ id: nextId++, url, error })
const rows = ref<Row[]>([newRow()])
const list = ref<HTMLElement>()

const maxRows = computed(() => Math.max(1, LINK_ACTIVE_MAX - props.activeLinks))
const filled = computed(() => rows.value.filter((row) => row.url.trim()).length)

async function addRow() {
  if (rows.value.length >= maxRows.value) return
  rows.value.push(newRow())
  await nextTick()
  const inputs = list.value?.querySelectorAll('input')
  inputs?.[inputs.length - 1]?.focus()
}
function removeRow(index: number) {
  rows.value.splice(index, 1)
}
function onPaste(event: ClipboardEvent, index: number) {
  const links = splitPastedLinks(event.clipboardData?.getData('text') ?? '')
  // 放不下时不拆分，避免悄悄丢掉一部分链接。
  if (!links.length || rows.value[index]?.url.trim()) return
  if (rows.value.length - 1 + links.length > maxRows.value) return
  event.preventDefault()
  rows.value.splice(index, 1, ...links.map((url) => newRow(url)))
}

async function submit() {
  if (props.submitting || !filled.value) return
  const { urls, errors } = checkLinkRows(rows.value.map((row) => row.url))
  rows.value.forEach((row, index) => (row.error = errors[index] ?? ''))
  if (errors.some(Boolean)) return
  const failures = await props.addLinks(urls)
  if (failures.length) rows.value = failures.map(({ url, message }) => newRow(url, message))
  else emit('done')
}
</script>

<template>
  <form class="space-y-3" novalidate @submit.prevent="submit">
    <ul ref="list" class="-m-1 max-h-72 space-y-2 overflow-y-auto p-1">
      <li v-for="(row, index) in rows" :key="row.id" class="space-y-1">
        <div class="flex items-center gap-1">
          <Input
            :id="`${idPrefix}-url-${row.id}`"
            v-model="row.url"
            type="url"
            inputmode="url"
            placeholder="粘贴已发布文章的链接"
            autocomplete="off"
            class="h-9 text-sm"
            :aria-label="`文章链接 ${index + 1}`"
            :aria-invalid="!!row.error"
            :aria-describedby="`${idPrefix}-hint-${row.id}`"
            :disabled="submitting"
            @paste="onPaste($event, index)"
            @update:model-value="row.error = ''"
          />
          <Button
            v-if="rows.length > 1"
            type="button"
            variant="ghost"
            size="icon-sm"
            class="shrink-0 text-muted-foreground"
            :aria-label="`移除链接 ${index + 1}`"
            :disabled="submitting"
            @click="removeRow(index)"
          >
            <X />
          </Button>
        </div>
        <p :id="`${idPrefix}-hint-${row.id}`" class="text-xs empty:hidden">
          <span v-if="row.error" class="text-destructive" role="alert">{{ row.error }}</span>
          <span v-else-if="publicationPlatform(row.url)" class="text-muted-foreground">
            已识别平台：{{ publicationPlatform(row.url) }}
          </span>
        </p>
      </li>
    </ul>

    <Button
      type="button"
      variant="ghost"
      size="sm"
      class="text-primary hover:text-primary"
      :disabled="submitting || rows.length >= maxRows"
      @click="addRow"
    >
      <Plus />添加链接
    </Button>

    <div class="flex justify-end gap-2 pt-1">
      <Button type="button" variant="outline" :disabled="submitting" @click="emit('cancel')">
        取消
      </Button>
      <Button type="submit" :disabled="submitting || !filled">
        <Loader2 v-if="submitting" class="animate-spin" />确认关联
      </Button>
    </div>
  </form>
</template>
