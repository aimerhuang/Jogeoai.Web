<script setup lang="ts">
import { computed, ref } from 'vue'
import { History, Loader2, PlugZap } from 'lucide-vue-next'
import { CLORO_TEST_SECONDS, type CloroModel } from '@/api/modelConfig'
import ModelMark from '@/components/common/ModelMark.vue'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { formatDate } from '@/utils/format'
import CloroKeyPool from '../components/CloroKeyPool.vue'
import ConnectionForm from '../components/ConnectionForm.vue'
import TestResult from '../components/TestResult.vue'
import { useModelConfig } from '../context'
import { canBackfill, cloroDraft, isCloroModel } from '../logic'

const { page, international, cloroState, toggleVisibility, requestBackfill } = useModelConfig()
const { cloro, visibility, busy, feedback, cloroTests, backfill } = page

const draft = computed(() => (cloro.data ? cloroDraft(cloro.data) : null))
const dirty = ref(false)
// Cloro 一次只能跑一个测试（与密钥写入共用占用状态），按模型记录正在测的那一个。
const testingEngine = ref<CloroModel | null>(null)
async function test(engine: string) {
  if (!isCloroModel(engine) || testingEngine.value) return
  testingEngine.value = engine
  try {
    await page.testModel('cloro', engine)
  } finally {
    testingEngine.value = null
  }
}
const testBlocked = computed(
  () => dirty.value || !!testingEngine.value || busy('cloro') || cloro.loading || !cloro.data,
)
</script>

<template>
  <div class="space-y-5">
    <p v-if="cloro.error" role="alert" class="rounded-xl border bg-card p-4 text-sm">
      Cloro 设置读取失败：{{ cloro.error }}
      <Button variant="link" size="sm" @click="cloro.reload()">重试</Button>
    </p>
    <p
      v-else-if="!draft"
      role="status"
      class="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm text-muted-foreground"
    >
      <Loader2 class="size-4 animate-spin" />正在读取 Cloro 设置…
    </p>
    <ConnectionForm
      v-else
      id="cloro"
      v-model:dirty="dirty"
      :draft="draft"
      :busy="busy('cloro') || cloro.loading"
      :feedback="feedback('cloro')"
      :save="page.saveCloro"
      title="共享接入"
      :description="`${international.length} 个国外大模型共用此接口地址和下方密钥池。`"
      enabled-hint="关闭后所有国外大模型都不再经 Cloro 采集；单个模型的启停请用下方「全局启用」。"
    >
      <template #meta>
        <p v-if="cloroState" class="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span :class="tagClass(cloroState.tone)">{{ cloroState.label }}</span>
          <span v-if="cloroState.reason" class="text-muted-foreground">{{
            cloroState.reason
          }}</span>
          <span class="text-muted-foreground tabular-nums">{{
            cloro.data?.updatedAt ? `更新于 ${formatDate(cloro.data.updatedAt)}` : '尚无更新'
          }}</span>
        </p>
      </template>
    </ConnectionForm>

    <CloroKeyPool :page="page" />

    <section aria-labelledby="international-heading" class="rounded-xl border bg-card">
      <header class="border-b px-4 py-3.5 sm:px-5">
        <h3 id="international-heading" class="text-base font-semibold">国外大模型</h3>
        <p class="mt-0.5 text-xs text-muted-foreground">
          {{
            dirty
              ? '请先保存共享接入的修改，测试使用已保存的配置。'
              : `测试会用已保存的配置向该模型发送一次真实请求，产生少量费用；${CLORO_TEST_SECONDS} 秒内未返回即判定不可用。`
          }}
        </p>
      </header>
      <p
        v-if="visibility.data && !visibility.data.migrated"
        role="status"
        class="border-b px-4 py-3 text-sm text-muted-foreground sm:px-5"
      >
        全局启用开关需要先执行数据库迁移 057；在此之前全部模型视同启用。
      </p>
      <p
        v-if="feedback('visibility')"
        role="alert"
        class="border-b px-4 py-3 text-sm text-destructive sm:px-5"
      >
        {{ feedback('visibility') }}
      </p>
      <ul class="divide-y">
        <li
          v-for="row in international"
          :key="row.engine"
          :aria-label="row.name"
          class="space-y-2.5 px-4 py-3 sm:px-5"
          :class="{ 'bg-muted/30': row.state.key === 'off' }"
        >
          <div class="flex flex-wrap items-center gap-3">
            <span
              class="flex min-w-0 flex-1 items-center gap-2.5"
              :class="{ 'opacity-60': row.state.key === 'off' }"
            >
              <ModelMark :engine="row.engine" size="lg" />
              <span class="truncate text-sm font-medium">{{ row.name }}</span>
            </span>
            <span :class="tagClass(row.state.tone)">{{ row.state.label }}</span>
            <Button
              v-if="isCloroModel(row.engine)"
              variant="ghost"
              size="sm"
              :disabled="testBlocked"
              :aria-label="`测试${row.name}`"
              @click="test(row.engine)"
              ><Loader2 v-if="testingEngine === row.engine" class="animate-spin" /><PlugZap
                v-else
              />{{ testingEngine === row.engine ? '测试中…' : '测试' }}</Button
            >
            <Button
              v-if="canBackfill(row)"
              variant="ghost"
              size="sm"
              :disabled="busy('backfill') || visibility.loading"
              :aria-label="`补采今日：${row.name}`"
              @click="requestBackfill(row)"
              ><Loader2
                v-if="busy('backfill') && backfill.engine === row.engine"
                class="animate-spin"
              /><History v-else />{{
                busy('backfill') && backfill.engine === row.engine ? '补采中…' : '补采今日'
              }}</Button
            >
            <span class="flex items-center gap-2">
              <span class="hidden text-xs text-muted-foreground sm:inline">全局启用</span>
              <Switch
                v-if="row.visibility"
                :model-value="row.visibility.enabled"
                :disabled="busy('visibility') || visibility.loading"
                :aria-label="`在全系统启用${row.name}`"
                @update:model-value="(value) => toggleVisibility(row, value)"
              />
              <span v-else class="w-8 text-center text-xs text-muted-foreground">—</span>
            </span>
          </div>
          <TestResult
            v-if="isCloroModel(row.engine) && cloroTests[row.engine]"
            :result="cloroTests[row.engine]!"
          />
        </li>
      </ul>
    </section>
  </div>
</template>
