<script setup lang="ts">
import { watch } from 'vue'
import { ExternalLink, Eye, Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import AdminViewReasonField from './AdminViewReasonField.vue'
import { useAdminViewEntry, type AdminViewTarget } from '@/composables/useAdminViewEntry'
import { ADMIN_VIEW_SESSION_MINUTES } from '@/utils/adminView'

/**
 * 后台「只读查看」的原因对话框（租户详情抽屉、品牌目录行共用）。target 非空即打开；
 * 成功后在新标签页进入只读视角，本标签页停在后台并关闭对话框。
 */
const props = defineProps<{ target: AdminViewTarget | null }>()
const emit = defineEmits<{ close: [] }>()
const entry = useAdminViewEntry()
const { reason } = entry
watch(
  () => props.target,
  (value) => {
    if (value) entry.open(value)
    else entry.target.value = null
  },
  { immediate: true },
)
// 进入成功（流程里把 target 清空）时通知父组件关闭。
watch(entry.target, (value) => {
  if (!value && props.target) emit('close')
})
function close() {
  if (entry.submitting.value) return
  entry.close()
}
function submit() {
  void entry.submit()
}
</script>

<template>
  <Dialog :open="!!entry.target.value" @update:open="(value) => !value && close()">
    <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <template v-if="entry.target.value">
        <DialogHeader>
          <DialogTitle class="flex items-center gap-2"><Eye class="size-4" />只读查看</DialogTitle>
          <DialogDescription class="break-words">
            查看团队「{{ entry.target.value.tenantName }}」<template
              v-if="entry.target.value.siteName"
              >的品牌「{{ entry.target.value.siteName }}」</template
            >。将在新标签页打开，会话
            {{ ADMIN_VIEW_SESSION_MINUTES }} 分钟，全程只读；进入和退出会写入审计日志。
          </DialogDescription>
        </DialogHeader>

        <template v-if="entry.blockedUrl.value">
          <p class="text-sm" role="status">
            浏览器拦截了新标签页。视图会话已创建，点下面的链接在新标签页打开。
          </p>
          <DialogFooter>
            <Button variant="outline" @click="close">关闭</Button>
            <Button as-child>
              <a
                :href="entry.blockedUrl.value"
                target="_blank"
                rel="noopener noreferrer"
                @click="close"
                ><ExternalLink />在新标签页打开</a
              >
            </Button>
          </DialogFooter>
        </template>
        <template v-else>
          <AdminViewReasonField
            id="admin-view-enter-reason"
            v-model="reason"
            :error="entry.reasonError.value"
            :disabled="entry.submitting.value"
          />
          <p v-if="entry.error.value" class="text-sm text-rose-700" role="alert">
            {{ entry.error.value }}
          </p>
          <DialogFooter>
            <Button variant="outline" :disabled="entry.submitting.value" @click="close"
              >取消</Button
            >
            <Button :disabled="entry.submitting.value" @click="submit">
              <Loader2 v-if="entry.submitting.value" class="animate-spin" />
              进入
            </Button>
          </DialogFooter>
        </template>
      </template>
    </DialogContent>
  </Dialog>
</template>
