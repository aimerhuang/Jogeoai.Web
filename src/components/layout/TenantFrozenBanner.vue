<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { RefreshCw, TriangleAlert } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { TAG_TONE } from '@/components/common/tag'
import { useUserStore } from '@/stores/user'
import { errorMessage } from '@/utils/request'

// 「团队已冻结」横幅：当前团队的 tenantStatus 为 frozen 时显示在租户侧所有页面的顶部，不可关闭。
// 状态来自会话（GET /auth/me），或请求层收到 403 TENANT_FROZEN 后的原位标记（user.markTenantFrozen）。
const user = useUserStore()
const route = useRoute()
// 后台接口不受冻结影响，后台页面不显示。只读管理员视角下也不显示：冻结提示并入只读横幅（「重新检查」读的是管理员自己的成员关系）。
const visible = computed(
  () =>
    !user.adminView &&
    user.currentTenant?.tenantStatus === 'frozen' &&
    route.meta.sidebar !== 'admin',
)
const checking = ref(false)

/** 重新读取会话里的团队状态；只更新状态，不重置页面。 */
async function recheck() {
  if (checking.value) return
  checking.value = true
  const tenantId = user.tenantId
  try {
    const frozen = await user.refreshTenantStatuses()
    // 可用团队变了（例如被移出团队）时当前团队已经换了，不对原来的团队下结论。
    if (user.tenantId !== tenantId) return
    if (frozen) toast.info('团队仍处于冻结状态')
    else toast.success('团队已恢复，可以继续修改')
  } catch (error) {
    toast.error(errorMessage(error))
  } finally {
    checking.value = false
  }
}
</script>

<template>
  <div
    v-if="visible"
    role="status"
    :class="[
      'flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-amber-200 px-4 py-2 text-sm lg:px-6',
      TAG_TONE.warn,
    ]"
  >
    <TriangleAlert class="size-4 shrink-0" aria-hidden="true" />
    <p class="min-w-0 flex-1">当前团队已被冻结，暂时只能查看，无法进行修改。如需恢复请联系客服。</p>
    <Button variant="outline" size="xs" :disabled="checking" @click="recheck">
      <RefreshCw :class="{ 'animate-spin': checking }" />
      重新检查
    </Button>
  </div>
</template>
