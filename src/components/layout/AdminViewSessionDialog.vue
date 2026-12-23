<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import AdminViewReasonField from '@/components/adminView/AdminViewReasonField.vue'
import { useUserStore } from '@/stores/user'
import { useAdminViewStore } from '@/stores/adminView'
import { ADMIN_VIEW_SESSION_MINUTES, adminViewUnavailableReason } from '@/utils/adminView'

/**
 * 只读视角的两个阻断对话框（design.md 9.2）：
 * - 到期：「续期 / 退出」，原因预填上次的内容；
 * - 无法继续（身份被撤销、租户被删除、视图会话表被回滚）：只有「退出」。
 * 两者都不能用遮罩、Esc 或关闭按钮关掉。
 */
const user = useUserStore()
const adminView = useAdminViewStore()
const open = computed(() => !!user.adminView && adminView.blocked !== null)
const expired = computed(() => adminView.blocked === 'expired')
const reason = ref('')
watch(
  () => adminView.blocked,
  (value, previous) => {
    if (value === 'expired' && previous !== 'expired') reason.value = user.adminView?.reason ?? ''
  },
  { immediate: true },
)
const busy = computed(() => adminView.renewing || adminView.exiting)
function renew() {
  void adminView.renew(reason.value)
}
function exit() {
  void adminView.exit()
}
</script>

<template>
  <Dialog :open="open">
    <DialogContent
      class="max-h-[90dvh] overflow-y-auto sm:max-w-lg"
      :show-close-button="false"
      @escape-key-down.prevent
      @pointer-down-outside.prevent
      @interact-outside.prevent
    >
      <template v-if="expired">
        <DialogHeader>
          <DialogTitle>只读视角已到期</DialogTitle>
          <DialogDescription>
            视图会话固定
            {{ ADMIN_VIEW_SESSION_MINUTES }} 分钟，不随使用延长。续期会新开一条会话并记一条审计；
            也可以退出，回到后台。
          </DialogDescription>
        </DialogHeader>
        <AdminViewReasonField
          id="admin-view-renew-reason"
          v-model="reason"
          :error="adminView.reasonError"
          :disabled="busy"
        />
        <p v-if="adminView.renewError" class="text-sm text-rose-700" role="alert">
          {{ adminView.renewError }}
        </p>
        <DialogFooter>
          <Button variant="outline" :disabled="busy" @click="exit">
            <Loader2 v-if="adminView.exiting" class="animate-spin" />
            退出
          </Button>
          <Button :disabled="busy" @click="renew">
            <Loader2 v-if="adminView.renewing" class="animate-spin" />
            续期
          </Button>
        </DialogFooter>
      </template>
      <template v-else>
        <DialogHeader>
          <DialogTitle>无法继续查看</DialogTitle>
          <DialogDescription>{{
            adminViewUnavailableReason(adminView.unavailableCode)
          }}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button :disabled="adminView.exiting" @click="exit">
            <Loader2 v-if="adminView.exiting" class="animate-spin" />
            退出
          </Button>
        </DialogFooter>
      </template>
    </DialogContent>
  </Dialog>
</template>
