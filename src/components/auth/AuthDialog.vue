<script setup lang="ts">
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import BrandLogo from '@/components/common/BrandLogo.vue'
import AuthForm from './AuthForm.vue'

const open = defineModel<boolean>('open', { default: false })
const mode = defineModel<'login' | 'register'>('mode', { default: 'login' })

defineProps<{ redirect?: unknown }>()
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[90vh] overflow-y-auto rounded-2xl p-6 sm:max-w-md sm:p-7">
      <DialogHeader class="sr-only">
        <DialogTitle>{{ mode === 'register' ? '创建账号' : '登录 Jogeo AI' }}</DialogTitle>
        <DialogDescription>
          {{
            mode === 'register' ? '使用邮箱验证码注册 Jogeo AI 账号' : '使用邮箱和密码登录 Jogeo AI'
          }}
        </DialogDescription>
      </DialogHeader>
      <div class="mb-4">
        <BrandLogo size="sm" />
      </div>
      <AuthForm
        :mode="mode"
        :redirect="redirect"
        in-dialog
        @switch-mode="mode = $event"
        @success="open = false"
        @navigate="open = false"
      />
    </DialogContent>
  </Dialog>
</template>
