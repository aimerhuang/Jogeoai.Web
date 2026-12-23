<script setup lang="ts">
import { computed } from 'vue'
import { onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { Loader2, RotateCcw } from 'lucide-vue-next'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import PageTabs from '@/components/layout/PageTabs.vue'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import BackfillResultDialog from '@/views/Admin/backfill/BackfillResultDialog.vue'
import {
  GLOBAL_BACKFILL_DESCRIPTION,
  GLOBAL_BACKFILL_RESULT_DESCRIPTION,
} from '@/views/Admin/backfill/logic'
import StatusBar from './components/StatusBar.vue'
import { systemFromQuery } from './logic'
import { useGlobalBackfill } from './useGlobalBackfill'
import { useMonitoringStatus } from './useMonitoringStatus'

const route = useRoute()
const router = useRouter()
const status = useMonitoringStatus()
// 全局补采（整个后台只对系统管理员开放，页面本身已限定）：确认 → 结果弹窗，失败可用同一请求重试。
const backfill = useGlobalBackfill()

/** 「包含系统租户」三个页签共用，放在 URL 的 system=1。 */
const includeSystem = computed(() => systemFromQuery(route.query))
function setSystem(value: boolean) {
  const query = { ...route.query }
  if (value) query.system = '1'
  else delete query.system
  void router.replace({ query })
}
// 切换页签（PageTabs 只带路由名）时把开关带过去。
onBeforeRouteUpdate((to, from) => {
  if (to.name === from.name || from.query.system !== '1' || to.query.system === '1') return true
  return { name: to.name ?? undefined, params: to.params, query: { ...to.query, system: '1' } }
})
</script>

<template>
  <div class="mx-auto max-w-[1600px] space-y-5">
    <PageTabs variant="block" class="-mt-1 md:hidden" />
    <header class="flex flex-wrap items-center justify-end gap-x-5 gap-y-2">
      <label class="flex items-center gap-2 text-sm text-muted-foreground">
        <Switch
          :model-value="includeSystem"
          aria-label="包含系统租户"
          @update:model-value="(value) => setSystem(value === true)"
        />
        包含系统租户
      </label>
      <Button
        variant="outline"
        size="sm"
        :disabled="backfill.loading.value"
        title="检查全部品牌的全部启用平台，补采当前周期还没有结果的组合"
        @click="backfill.request"
      >
        <Loader2 v-if="backfill.loading.value" class="animate-spin" />
        <RotateCcw v-else />
        {{ backfill.loading.value ? '补采中…' : '全局补采' }}
      </Button>
    </header>
    <StatusBar
      :pool="status.pool.value"
      :capacity="status.capacity.value"
      @refresh="status.refresh"
    />
    <RouterView />

    <ConfirmDialog
      v-if="backfill.confirming.value"
      open
      title="全局补采？"
      :description="GLOBAL_BACKFILL_DESCRIPTION"
      confirm-text="开始补采"
      @update:open="(open) => !open && backfill.cancel()"
      @confirm="backfill.start"
    />
    <BackfillResultDialog
      v-if="backfill.open.value"
      title="全局补采"
      :description="GLOBAL_BACKFILL_RESULT_DESCRIPTION"
      empty-text="没有需要检查的品牌。"
      :loading="backfill.loading.value"
      :error="backfill.error.value"
      :result="backfill.result.value"
      @close="backfill.close"
      @retry="backfill.retry"
    />
  </div>
</template>
