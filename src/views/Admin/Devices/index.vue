<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { Monitor, Plus, RefreshCw, SlidersHorizontal } from 'lucide-vue-next'
import type { Terminal } from '@/api/collectorDevices'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useUserStore } from '@/stores/user'
import { formatDate } from '@/utils/format'
import { API_BASE_URL } from '@/utils/request'
import { defaultApiOrigin, deviceCategories } from './logic'
import DeviceSheet from './components/DeviceSheet.vue'
import EnrollmentCodesTable from './components/EnrollmentCodesTable.vue'
import EnrollmentDialog from './components/EnrollmentDialog.vue'
import RuntimeSettingsDialog from './components/RuntimeSettingsDialog.vue'
import TerminalGroup from './components/TerminalGroup.vue'
import { useDevicesPage } from './useDevicesPage'

const {
  filter,
  filtered,
  totals,
  kinds,
  runtimeSettings,
  selected,
  bindings,
  bindingError,
  bindingLoading,
  hasBindings,
  pendingBinding,
  loading,
  error,
  notMigrated,
  forbidden,
  lastUpdatedAt,
  now,
  revision,
  refresh,
  refreshBindings,
  changed,
  runtimeSettingsSaved,
  setBindingEnabled,
} = useDevicesPage()
// 采集参数入口只给系统管理员；接口答复 403（会话已不是管理员）后也收起。
const user = useUserStore()
const canEditRuntimeSettings = computed(
  () => user.userInfo?.isSystemAdmin === true && !forbidden.value,
)
const runtimeSettingsOpen = ref(false)
const apiOrigin = defaultApiOrigin(API_BASE_URL, window.location)
const tab = ref('devices')
const open = ref(false)
const terminal = shallowRef<Terminal | null>(null)
function enroll(node: Terminal | null) {
  terminal.value = node
  open.value = true
}
</script>
<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <header class="flex flex-wrap items-center gap-3">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold tracking-tight">设备管理</h2>
        <p class="break-all text-xs text-muted-foreground">控制面地址 {{ apiOrigin }}</p>
      </div>
      <div class="ml-auto flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          aria-label="刷新设备状态"
          :disabled="loading"
          @click="refresh"
          ><RefreshCw :class="{ 'animate-spin': loading }" /></Button
        ><Button
          v-if="canEditRuntimeSettings"
          variant="outline"
          :title="
            runtimeSettings ? `心跳间隔 ${runtimeSettings.heartbeatIntervalSeconds} 秒` : undefined
          "
          @click="runtimeSettingsOpen = true"
          ><SlidersHorizontal />采集参数</Button
        ><Button
          :disabled="notMigrated || forbidden || (!lastUpdatedAt && !!error)"
          @click="enroll(null)"
          ><Plus />生成授权码</Button
        >
      </div>
    </header>
    <div v-if="notMigrated" role="alert" class="rounded-xl border bg-card p-5">
      后端尚未完成升级。<Button variant="link" @click="refresh">重试</Button>
    </div>
    <div v-else-if="forbidden" role="alert" class="rounded-xl border bg-card p-5">
      当前账号没有系统管理员权限，已停止自动刷新。<Button variant="link" @click="refresh"
        >重试</Button
      >
    </div>
    <template v-else>
      <p v-if="error" role="alert" class="rounded-lg border bg-card px-4 py-2 text-sm">
        <template v-if="lastUpdatedAt"
          >上次更新于 {{ formatDate(lastUpdatedAt) }}，刷新失败。</template
        >{{ error }} <Button variant="link" size="sm" @click="refresh">重试</Button>
      </p>
      <Tabs v-model="tab" class="gap-4"
        ><TabsList
          ><TabsTrigger value="devices">终端与设备</TabsTrigger
          ><TabsTrigger value="codes">授权码记录</TabsTrigger></TabsList
        >
        <TabsContent value="devices" class="min-w-0 space-y-4">
          <template v-if="lastUpdatedAt"
            ><div class="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2 lg:grid-cols-5">
              <div
                v-for="metric in [
                  {
                    label: '采集终端（在线 / 总数）',
                    value: `${totals.onlineTerminals} / ${totals.terminals}`,
                  },
                  { label: '设备总数', value: totals.devices },
                  ...deviceCategories.map(({ label, value }) => ({ label, value: totals[value] })),
                ]"
                :key="metric.label"
                class="rounded-xl border bg-card px-4 py-3"
              >
                <div class="text-xs text-muted-foreground">{{ metric.label }}</div>
                <div class="mt-1 text-figure font-semibold leading-none tabular-nums">
                  {{ metric.value }}
                </div>
              </div>
            </div>
            <div
              v-if="totals.terminals || totals.devices"
              class="flex flex-wrap items-center justify-between gap-2"
            >
              <Select v-model="filter"
                ><SelectTrigger class="w-36" aria-label="筛选设备状态"
                  ><SelectValue /></SelectTrigger
                ><SelectContent
                  ><SelectItem value="all">全部状态</SelectItem
                  ><SelectItem
                    v-for="category in deviceCategories"
                    :key="category.value"
                    :value="category.value"
                    >{{ category.label }}</SelectItem
                  ></SelectContent
                ></Select
              ><span class="text-xs text-muted-foreground"
                >上次更新于 {{ formatDate(lastUpdatedAt) }}</span
              >
            </div>
            <TerminalGroup
              v-for="group in filtered"
              :key="group.terminal ? `node:${group.terminal.nodeId}` : 'unassigned'"
              :group="group"
              :received-at="lastUpdatedAt"
              :now="now"
              :settings="runtimeSettings"
              :kinds="kinds"
              @select="selected = $event"
              @changed="changed"
              @reauthorize="enroll"
            />
            <div
              v-if="!totals.terminals && !totals.devices"
              class="space-y-3 rounded-xl border bg-card px-5 py-10 text-center"
            >
              <Monitor class="mx-auto size-7 text-muted-foreground" />
              <h3 class="font-semibold">接入第一台采集终端</h3>
              <p class="text-sm text-muted-foreground">
                生成授权码，在采集电脑上执行激活命令，然后启动采集端。
              </p>
              <Button variant="outline" @click="enroll(null)">生成授权码</Button>
            </div>
            <p
              v-else-if="!filtered.length"
              class="rounded-xl border bg-card px-5 py-8 text-center text-sm text-muted-foreground"
            >
              没有符合筛选条件的设备。
            </p></template
          >
          <p
            v-else-if="loading"
            role="status"
            class="py-8 text-center text-sm text-muted-foreground"
          >
            正在加载终端和设备…
          </p>
        </TabsContent>
        <TabsContent value="codes"
          ><EnrollmentCodesTable v-if="tab === 'codes'" :revision="revision" @changed="changed"
        /></TabsContent>
      </Tabs>
    </template>
    <EnrollmentDialog
      v-model:open="open"
      :terminal="terminal"
      :terminal-kind="terminal ? kinds.node(terminal.nodeId) : null"
      @changed="changed"
    />
    <RuntimeSettingsDialog
      v-if="canEditRuntimeSettings"
      v-model:open="runtimeSettingsOpen"
      @saved="runtimeSettingsSaved"
    />
    <DeviceSheet
      :device="selected"
      :bindings="bindings"
      :error="bindingError"
      :loading="bindingLoading"
      :loaded="hasBindings"
      :pending="pendingBinding"
      :now="now"
      @close="selected = null"
      @retry="refreshBindings"
      @toggle="setBindingEnabled"
    />
  </div>
</template>
