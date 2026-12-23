<script setup lang="ts">
import { Copy, RotateCcw } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/** 保存时版本冲突（409 ARTICLE_VERSION_CONFLICT）：可先复制本地草稿，再重新加载最新版本。 */
defineProps<{ open: boolean }>()
const emit = defineEmits<{ dismiss: []; copy: []; reload: [] }>()
</script>

<template>
  <Dialog :open="open" @update:open="(value) => !value && emit('dismiss')">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>文章已被其他人更新</DialogTitle>
        <DialogDescription>
          你的修改尚未保存。重新加载会载入最新版本并丢弃本地草稿，建议先复制草稿。
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline" @click="emit('copy')"><Copy />复制我的草稿</Button>
        <Button @click="emit('reload')"><RotateCcw />重新加载</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
