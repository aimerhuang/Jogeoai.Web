<script setup lang="ts">
import type { ArticlePublicationLink } from '@/api/content'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import PublicationLinkList from './PublicationLinkList.vue'

/** 发布记录：全部登记链接（有效在前），可停用；停用确认由页面处理。 */
defineProps<{
  links: ArticlePublicationLink[]
  canDisable: boolean
  busy: boolean
}>()
const emit = defineEmits<{ disable: [link: ArticlePublicationLink] }>()
const open = defineModel<boolean>('open', { required: true })
</script>

<template>
  <Sheet v-model:open="open">
    <SheetContent side="right" class="w-full gap-0 sm:max-w-md">
      <SheetHeader class="border-b">
        <SheetTitle>发布记录</SheetTitle>
        <SheetDescription>
          已登记的发布链接；首期不读取发布链接正文，官网/第三方由系统按品牌域名判断。
        </SheetDescription>
      </SheetHeader>
      <div class="min-h-0 flex-1 overflow-y-auto p-4">
        <PublicationLinkList
          :links="links"
          :can-disable="canDisable"
          :busy="busy"
          @disable="emit('disable', $event)"
        />
      </div>
    </SheetContent>
  </Sheet>
</template>
