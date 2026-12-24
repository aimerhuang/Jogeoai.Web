<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch, watchEffect } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute } from 'vue-router'
import { useEventListener } from '@vueuse/core'
import { RefreshCw } from 'lucide-vue-next'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import PageTabs from '@/components/layout/PageTabs.vue'
import { pageTabBadges } from '@/components/layout/pageTabs'
import { Button } from '@/components/ui/button'
import BackfillResultDialog from '@/views/Admin/backfill/BackfillResultDialog.vue'
import {
  MODEL_BACKFILL_RESULT_DESCRIPTION,
  modelBackfillDescription,
} from '@/views/Admin/backfill/logic'
import { createModelConfigContext } from './context'
import { channelDisableDescription, disableDescription, issueCounts, type ModelTab } from './logic'

const context = createModelConfigContext()
const {
  page,
  pendingDisable,
  pendingChannel,
  pendingBackfill,
  backfillRow,
  hasUnsaved,
  issues,
  closableRoutes,
} = context
const { forbidden, working } = page
const route = useRoute()

const intro: Record<ModelTab, { title: string; description: string }> = {
  AdminModelConfig: {
    title: '总控',
    description: '采集健康度一览；采集方式紧急开关和每个模型的全局启用都在这里。',
  },
  AdminModelDomestic: {
    title: '国内大模型',
    description: '逐个查看和修改国内大模型的主备采集渠道；官方接口只供公开行业榜单使用。',
  },
  AdminModelCloro: {
    title: '国外大模型',
    description: 'ChatGPT、Gemini 等国外大模型统一接入，共用接口地址与密钥池。',
  },
  AdminModelArticle: {
    title: '文章写作',
    description: '文章写作、结构提取与智能微调使用的模型；按顺序调用，失败自动改用下一个。',
  },
  AdminModelFunctions: {
    title: '功能模型',
    description: '品牌研究、推荐问题、知识库抽取等后台能力，以及文章联网搜索使用的模型。',
  },
}
const current = computed(() => intro[route.name as ModelTab] ?? intro.AdminModelConfig)
const loading = computed(() =>
  [
    page.cloro,
    page.research,
    page.keys,
    page.pool,
    page.visibility,
    page.channels,
    page.routes,
    page.routeMetrics,
    page.articleModels,
    ...Object.values(page.answers),
  ].some((source) => source.loading),
)

// 顶栏 Tab 徽标：各 Tab 的待处理条数（总控本身是汇总，不显示）。
watchEffect(() => {
  const counts = issueCounts(issues.value)
  pageTabBadges.clear()
  for (const [tab, count] of counts) if (tab !== 'AdminModelConfig') pageTabBadges.set(tab, count)
})
onBeforeUnmount(() => pageTabBadges.clear())

// 未保存保护：切换 Tab、切换模型、离开页面前询问；关闭或刷新浏览器用原生提示。
const leaving = shallowRef<((leave: boolean) => void) | null>(null)
function confirmLeave() {
  if (!hasUnsaved.value) return true
  return new Promise<boolean>((resolve) => {
    leaving.value = resolve
  })
}
function answerLeave(leave: boolean) {
  leaving.value?.(leave)
  leaving.value = null
}
onBeforeRouteUpdate((to, from) =>
  to.name === from.name && to.params.engine === from.params.engine ? true : confirmLeave(),
)
onBeforeRouteLeave(() => confirmLeave())
useEventListener(window, 'beforeunload', (event) => {
  if (hasUnsaved.value) event.preventDefault()
})

const disabling = ref(false)
async function confirmDisable() {
  const row = pendingDisable.value
  if (!row || disabling.value) return
  disabling.value = true
  try {
    await page.setVisibility(row.engine, false)
  } finally {
    disabling.value = false
    pendingDisable.value = null
  }
}
const closingChannel = ref(false)
async function confirmCloseChannel() {
  const row = pendingChannel.value
  if (!row || closingChannel.value) return
  closingChannel.value = true
  try {
    await page.setChannel(row.channel, false)
  } finally {
    closingChannel.value = false
    pendingChannel.value = null
  }
}
// 补采今日：确认后打开结果弹窗并发起请求；请求期间弹窗不可关闭，失败可在弹窗内重试。
const backfilling = ref(false)
// 确认框里的「开始补采」是一次新的点击（新的幂等键）；结果弹窗里的「重试」沿用这次点击的键。
async function startBackfill(row = pendingBackfill.value ?? backfillRow.value, retry = false) {
  if (!row || backfilling.value) return
  pendingBackfill.value = null
  backfillRow.value = row
  backfilling.value = true
  try {
    await page.backfillToday(row.engine, retry)
  } finally {
    backfilling.value = false
  }
}
function closeBackfill() {
  if (backfilling.value) return
  backfillRow.value = null
  page.clearBackfill()
}
watch(forbidden, (denied) => {
  if (!denied) return
  pendingDisable.value = null
  pendingChannel.value = null
  pendingBackfill.value = null
  backfillRow.value = null
  answerLeave(true)
})
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <PageTabs variant="block" class="-mt-1 md:hidden" />
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold tracking-tight">{{ current.title }}</h2>
        <p class="mt-1 text-sm text-muted-foreground">{{ current.description }}</p>
      </div>
      <Button
        variant="outline"
        size="sm"
        :disabled="working || loading || forbidden"
        @click="page.refresh"
        ><RefreshCw :class="{ 'animate-spin': loading }" />刷新配置</Button
      >
    </header>
    <div
      v-if="forbidden"
      role="alert"
      class="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-5 text-sm"
    >
      当前账号没有系统管理员权限。<Button variant="outline" @click="page.refresh">重试</Button>
    </div>
    <RouterView v-else />

    <ConfirmDialog
      v-if="pendingDisable?.visibility"
      open
      destructive
      :busy="disabling"
      :title="`在全系统关闭${pendingDisable.name}？`"
      :description="
        disableDescription(pendingDisable.name, pendingDisable.visibility.affectedBrands)
      "
      confirm-text="关闭"
      @update:open="(open) => !open && !disabling && (pendingDisable = null)"
      @confirm="confirmDisable"
    />
    <ConfirmDialog
      v-if="pendingBackfill"
      open
      :title="`补采今日：${pendingBackfill.name}？`"
      :description="modelBackfillDescription(pendingBackfill.name)"
      confirm-text="开始补采"
      @update:open="(open) => !open && (pendingBackfill = null)"
      @confirm="startBackfill()"
    />
    <BackfillResultDialog
      v-if="backfillRow"
      :title="`补采今日：${backfillRow.name}`"
      :description="MODEL_BACKFILL_RESULT_DESCRIPTION"
      empty-text="没有用到该模型的品牌。"
      :loading="backfilling"
      :error="page.feedback('backfill')"
      :result="page.backfill.engine === backfillRow.engine ? page.backfill.result : null"
      @close="closeBackfill"
      @retry="startBackfill(backfillRow, true)"
    />
    <ConfirmDialog
      v-if="pendingChannel"
      open
      destructive
      :busy="closingChannel"
      :title="`关闭「${pendingChannel.name}」？`"
      :description="
        channelDisableDescription(
          pendingChannel.channel,
          pendingChannel.view.affectedBrands,
          closableRoutes,
        )
      "
      confirm-text="关闭"
      @update:open="(open) => !open && !closingChannel && (pendingChannel = null)"
      @confirm="confirmCloseChannel"
    />
    <ConfirmDialog
      v-if="leaving"
      open
      title="放弃未保存的修改？"
      description="当前表单有尚未保存的修改，离开后这些修改会丢失。"
      confirm-text="放弃修改"
      destructive
      @update:open="(open) => !open && answerLeave(false)"
      @confirm="answerLeave(true)"
    />
  </div>
</template>
