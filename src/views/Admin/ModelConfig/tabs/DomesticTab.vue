<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { History, Info, Loader2, PlugZap } from 'lucide-vue-next'
import type { RouteChannel } from '@/api/platformRoutes'
import ModelMark from '@/components/common/ModelMark.vue'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { formatDate } from '@/utils/format'
import CitationChecksSheet from '../components/CitationChecksSheet.vue'
import ConnectionForm from '../components/ConnectionForm.vue'
import RouteCard from '../components/RouteCard.vue'
import RouteDialog from '../components/RouteDialog.vue'
import StatusDot from '../components/StatusDot.vue'
import SwitchHoursDialog from '../components/SwitchHoursDialog.vue'
import TestResult from '../components/TestResult.vue'
import { useModelConfig } from '../context'
import { answerDraft, canBackfill } from '../logic'
import { routeSummary } from '../routes'

const { page, domestic, channelList, routeList, toggleVisibility, requestBackfill } =
  useModelConfig()
const { visibility, routes, routeMetrics, busy, feedback, testResults, backfill } = page
const route = useRoute()
const router = useRouter()

// 选中模型写在路由参数里：可直接打开深链；无参数或参数无效时选第一个。
const selected = computed(
  () => domestic.value.find((row) => row.engine === route.params.engine) ?? null,
)
watch(
  [() => route.params.engine, () => domestic.value.map((row) => row.engine).join()],
  () => {
    if (route.name !== 'AdminModelDomestic' || selected.value || !domestic.value.length) return
    void router.replace({
      name: 'AdminModelDomestic',
      params: { engine: domestic.value[0]!.engine },
    })
  },
  { immediate: true },
)
function select(engine: unknown) {
  if (typeof engine === 'string' && engine !== route.params.engine)
    void router.push({ name: 'AdminModelDomestic', params: { engine } })
}

// 采集方式的弹窗与明细侧栏：切换模型时关闭。
const editing = ref(false)
const adjusting = ref(false)
const checks = shallowRef<{ channel: RouteChannel } | null>(null)
watch(
  () => route.params.engine,
  () => {
    editing.value = adjusting.value = false
    checks.value = null
  },
)
// 设置读不回来或平台不存在时弹窗随之消失，这里同步关闭，避免重试成功后又自动弹出。
watch(
  () => !!selected.value?.route,
  (present) => {
    if (!present) editing.value = adjusting.value = false
  },
)
function openRoute() {
  page.clearFeedback('routes')
  editing.value = true
}
function openSwitchHours() {
  page.clearFeedback('routes')
  adjusting.value = true
}

const apiChannelClosed = computed(
  () => channelList.value.find((row) => row.channel === 'api')?.view.enabled === false,
)
const draft = computed(() =>
  selected.value?.settings ? answerDraft(selected.value.settings) : null,
)
const dirty = ref(false)
// 测试按模型记录：测试中切换到别的模型，不会把“测试中”带过去。
const testingIds = ref(new Set<string>())
const testing = computed(
  () => !!selected.value?.answerId && testingIds.value.has(selected.value.answerId),
)
async function test() {
  const id = selected.value?.answerId
  if (!id || testingIds.value.has(id)) return
  testingIds.value.add(id)
  try {
    await page.testModel(id)
  } finally {
    testingIds.value.delete(id)
  }
}
</script>

<template>
  <div class="grid grid-cols-1 gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
    <!-- 模型列表：宽屏左栏，窄屏下拉 -->
    <nav aria-label="国内模型" class="hidden lg:block">
      <ul class="space-y-0.5 rounded-xl border bg-card p-1.5">
        <li v-for="row in domestic" :key="row.engine">
          <RouterLink
            :to="{ name: 'AdminModelDomestic', params: { engine: row.engine } }"
            :aria-current="selected?.engine === row.engine ? 'page' : undefined"
            class="relative flex h-10 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            :class="
              selected?.engine === row.engine
                ? 'bg-primary-soft font-medium text-foreground before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-primary'
                : 'text-foreground/80'
            "
          >
            <ModelMark :engine="row.engine" />
            <span
              class="min-w-0 flex-1 truncate"
              :class="{ 'opacity-60': row.state.key === 'off' }"
              >{{ row.name }}</span
            >
            <StatusDot :tone="row.state.tone" :label="row.state.label" />
          </RouterLink>
        </li>
      </ul>
    </nav>
    <div class="space-y-1.5 lg:hidden">
      <Label for="domestic-model-select">模型</Label>
      <Select :model-value="selected?.engine" @update:model-value="select">
        <SelectTrigger id="domestic-model-select" class="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem v-for="row in domestic" :key="row.engine" :value="row.engine">{{
            row.name
          }}</SelectItem>
        </SelectContent>
      </Select>
    </div>

    <div v-if="selected" class="min-w-0 space-y-4">
      <!-- 详情头 -->
      <section
        :aria-label="selected.name"
        class="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border bg-card px-4 py-4 sm:px-5"
      >
        <ModelMark :engine="selected.engine" size="lg" />
        <!-- 窄屏时名称与说明占满图标右侧，按钮和开关换到下一行。 -->
        <div class="min-w-0 flex-1 basis-[calc(100%-4rem)] sm:basis-0">
          <h3 class="flex flex-wrap items-center gap-2 text-base font-semibold">
            {{ selected.name
            }}<span :class="tagClass(selected.state.tone)">{{ selected.state.label }}</span>
          </h3>
          <p class="mt-0.5 text-xs text-muted-foreground tabular-nums">
            {{
              [selected.route && routeSummary(selected.route), selected.state.reason]
                .filter(Boolean)
                .join(' · ') || '采集方式未读到'
            }}
          </p>
        </div>
        <Button
          v-if="canBackfill(selected)"
          variant="outline"
          size="sm"
          :disabled="busy('backfill') || visibility.loading"
          :aria-label="`补采今日：${selected.name}`"
          @click="requestBackfill(selected)"
          ><Loader2
            v-if="busy('backfill') && backfill.engine === selected.engine"
            class="animate-spin"
          /><History v-else />{{
            busy('backfill') && backfill.engine === selected.engine ? '补采中…' : '补采今日'
          }}</Button
        >
        <div v-if="selected.visibility" class="flex items-center gap-2">
          <Label :for="`visible-${selected.engine}`" class="font-normal text-muted-foreground"
            >全局启用</Label
          >
          <Switch
            :id="`visible-${selected.engine}`"
            :model-value="selected.visibility.enabled"
            :disabled="busy('visibility') || visibility.loading"
            @update:model-value="(value) => toggleVisibility(selected!, value)"
          />
        </div>
        <p v-if="feedback('visibility')" role="alert" class="basis-full text-sm text-destructive">
          {{ feedback('visibility') }}
        </p>
      </section>

      <RouteCard
        :platform-key="selected.engine"
        :routes="routes"
        :metrics="routeMetrics"
        @retry="routes.reload()"
        @retry-metrics="routeMetrics.reload()"
        @edit="openRoute"
        @adjust="openSwitchHours"
        @checks="(channel) => (checks = { channel })"
      />

      <!-- 官方接口只供公开行业榜单使用；没有该接口的模型不显示。 -->
      <p
        v-if="apiChannelClosed && selected.answerId"
        role="status"
        class="flex items-start gap-2 rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground sm:px-5"
      >
        <Info class="mt-0.5 size-4 shrink-0" />「国内 API
        提问」已在总控关闭，公开行业榜单当前不会调用此接口。
      </p>

      <p v-if="selected.source?.error" role="alert" class="rounded-xl border bg-card p-4 text-sm">
        官方接口配置读取失败：{{ selected.source.error }}
        <Button variant="link" size="sm" @click="selected.source.reload()">重试</Button>
      </p>
      <p
        v-else-if="selected.answerId && !draft"
        role="status"
        class="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm text-muted-foreground"
      >
        <Loader2 class="size-4 animate-spin" />正在读取官方接口配置…
      </p>
      <template v-else-if="selected.answerId && selected.settings && draft">
        <ConnectionForm
          :key="selected.answerId"
          title="官方接口（仅公开行业榜单使用）"
          :description="
            selected.settings.updatedAt
              ? `更新于 ${formatDate(selected.settings.updatedAt)}`
              : '尚无更新'
          "
          v-model:dirty="dirty"
          :id="selected.answerId"
          :draft="draft"
          :hint="selected.hint"
          :options="selected.settings.options"
          :busy="busy(selected.answerId) || selected.source!.loading"
          :feedback="feedback(selected.answerId)"
          :save="(form) => page.saveAnswer(selected!.answerId!, form)"
          enabled-hint="关闭后公开行业榜单不再调用此接口；不影响品牌监控。"
        />
        <section
          aria-labelledby="domestic-test-heading"
          class="space-y-3 rounded-xl border bg-card px-4 py-4 sm:px-5"
        >
          <header class="flex flex-wrap items-center justify-between gap-3">
            <div class="min-w-0">
              <h3 id="domestic-test-heading" class="text-base font-semibold">连通测试</h3>
              <p class="mt-0.5 text-xs text-muted-foreground">
                {{
                  dirty
                    ? '请先保存修改，测试使用已保存的配置。'
                    : '用已保存的配置发送一次真实请求，会产生少量费用。'
                }}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              :disabled="dirty || testing || busy(selected.answerId) || selected.source!.loading"
              @click="test"
              ><Loader2 v-if="testing" class="animate-spin" /><PlugZap v-else />{{
                testing ? '测试中…' : '测试连接'
              }}</Button
            >
          </header>
          <TestResult
            v-if="testResults[selected.answerId]"
            :result="testResults[selected.answerId]!"
          />
        </section>
      </template>

      <RouteDialog
        v-if="editing && selected.route"
        :route="selected.route"
        :name="selected.name"
        :busy="busy('routes')"
        :feedback="feedback('routes')"
        :save="(form) => page.saveRoute(selected!.engine, form)"
        @close="editing = false"
      />
      <SwitchHoursDialog
        v-if="adjusting && routes.data?.settings"
        :settings="routes.data.settings"
        :routes="routeList ?? []"
        :metrics="routeMetrics.data"
        :busy="busy('routes')"
        :feedback="feedback('routes')"
        :save="page.saveSwitchHours"
        @close="adjusting = false"
      />
      <CitationChecksSheet
        v-if="checks"
        :platform-key="selected.engine"
        :name="selected.name"
        :channel="checks.channel"
        @close="checks = null"
      />
    </div>
  </div>
</template>
