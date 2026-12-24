<script setup lang="ts">
import { Link2 } from 'lucide-vue-next'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { LinkFailure } from '../logic'
import PublicationLinkForm from './PublicationLinkForm.vue'

/** 详情页「关联已有文章链接」弹窗；关闭后内容卸载，再次打开是空表单。 */
const props = defineProps<{
  title: string
  activeLinks: number
  addLinks: (urls: string[]) => Promise<LinkFailure[]>
  submitting: boolean
}>()
const open = defineModel<boolean>('open', { required: true })

// 登记进行中不允许关闭（Esc、遮罩、关闭按钮），避免失败原因无处显示。
function onOpenChange(value: boolean) {
  if (value || !props.submitting) open.value = value
}
</script>

<template>
  <Dialog :open="open" @update:open="onOpenChange">
    <DialogContent class="max-h-[85vh] overflow-y-auto p-6 sm:max-w-xl">
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2 text-base font-semibold">
          <Link2 class="size-4 text-primary" aria-hidden="true" />关联已有文章链接
        </DialogTitle>
        <DialogDescription>
          系统将自动识别平台，无需手动选择。粘贴已发布文章链接即可。
        </DialogDescription>
        <p class="line-clamp-2 text-sm break-words text-muted-foreground">当前文章：{{ title }}</p>
      </DialogHeader>
      <PublicationLinkForm
        :active-links="activeLinks"
        :add-links="addLinks"
        :submitting="submitting"
        @cancel="open = false"
        @done="open = false"
      />
    </DialogContent>
  </Dialog>
</template>
