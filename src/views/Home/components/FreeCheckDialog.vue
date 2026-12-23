<script setup lang="ts">
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import CheckForm from '../CheckForm.vue'

const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[90vh] overflow-y-auto rounded-2xl p-6 sm:max-w-lg sm:p-7">
      <DialogHeader class="sr-only">
        <DialogTitle>免费品牌体检</DialogTitle>
        <DialogDescription
          >填写品牌名称、核心品类词和竞品名称生成 AI 可见度体检简报</DialogDescription
        >
      </DialogHeader>
      <CheckForm embedded @submitted="open = false" />
    </DialogContent>
  </Dialog>
</template>
