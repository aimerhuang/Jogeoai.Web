import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { toast } from 'vue-sonner'
import {
  collectorDevicesApi as api,
  type Device,
  type Binding,
  type RuntimeSettings,
  type Terminal,
} from '@/api/collectorDevices'
import { ApiError, errorMessage } from '@/utils/request'
import { bindingKinds, filterGroups, groupDevices, summarize, type DeviceFilter } from './logic'

export function useDevicesPage() {
  const nodes = shallowRef<Terminal[]>([])
  const devices = shallowRef<Device[]>([])
  // 当前的采集参数：用来标出终端自报间隔是否已生效、推算「近期未上报」的阈值。读不到时保持 null，页面按默认间隔处理。
  const runtimeSettings = shallowRef<RuntimeSettings | null>(null)
  // 全部绑定只用来推断终端类型（App 模拟器 / 网页节点）；读不到时保留上一次的结果，称呼退回「设备」。
  const allBindings = shallowRef<Binding[]>([])
  const kinds = computed(() => bindingKinds(allBindings.value))
  const filter = ref<DeviceFilter>('all')
  const groups = computed(() => groupDevices(nodes.value, devices.value))
  const filtered = computed(() => filterGroups(groups.value, filter.value))
  const totals = computed(() => summarize(groups.value))
  const selected = shallowRef<Device | null>(null)
  const bindings = shallowRef<Binding[]>([])
  const bindingError = ref('')
  const bindingLoading = ref(false)
  const hasBindings = ref(false)
  const pendingBinding = ref('')
  const loading = ref(true)
  const error = ref('')
  const notMigrated = ref(false)
  // 接口答复 403：当前账号已不是系统管理员。与未迁移一样停止自动刷新，只留手动重试。
  const forbidden = ref(false)
  const lastUpdatedAt = ref<string | null>(null)
  const now = ref(Date.now())
  const revision = ref(0)
  let mainRequest: AbortController | undefined
  let sheetRequest: AbortController | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let clock: ReturnType<typeof setInterval> | undefined
  let mounted = false

  async function refreshBindings() {
    sheetRequest?.abort()
    const device = selected.value
    if (!device || !mounted) return
    const request = (sheetRequest = new AbortController())
    bindingLoading.value = true
    try {
      const rows = await api.bindings(device.nodeId, request.signal)
      if (request.signal.aborted) return
      bindings.value = rows.filter(
        (b) =>
          b.deviceId.localeCompare(device.deviceId, undefined, { sensitivity: 'accent' }) === 0,
      )
      hasBindings.value = true
      bindingError.value = ''
    } catch (e) {
      if (!request.signal.aborted) bindingError.value = errorMessage(e)
    } finally {
      if (!request.signal.aborted) bindingLoading.value = false
    }
  }
  watch(
    selected,
    () => {
      bindings.value = []
      bindingError.value = ''
      hasBindings.value = false
      bindingLoading.value = false
      void refreshBindings()
    },
    { flush: 'sync' },
  )

  async function refresh() {
    if (!mounted) return
    mainRequest?.abort()
    const request = (mainRequest = new AbortController())
    loading.value = true
    now.value = Date.now()
    void refreshBindings()
    // 采集参数单独读取：它失败（例如后端未执行迁移 068）不影响终端和模拟器列表，保留上一次读到的值。
    api
      .runtimeSettings(request.signal)
      .then((value) => {
        if (!request.signal.aborted) runtimeSettings.value = value
      })
      .catch(() => {})
    api
      .bindings(undefined, request.signal)
      .then((rows) => {
        if (!request.signal.aborted) allBindings.value = rows
      })
      .catch(() => {})
    try {
      const [ns, ds] = await Promise.all([api.nodes(request.signal), api.devices(request.signal)])
      if (request.signal.aborted) return
      nodes.value = ns
      devices.value = ds
      error.value = ''
      notMigrated.value = false
      forbidden.value = false
      now.value = Date.now()
      lastUpdatedAt.value = new Date(now.value).toISOString()
    } catch (e) {
      if (request.signal.aborted) return
      notMigrated.value =
        e instanceof ApiError && e.status === 503 && e.code === 'APP_CHANNEL_SCHEMA_NOT_MIGRATED'
      forbidden.value = e instanceof ApiError && e.status === 403
      error.value = errorMessage(e)
    } finally {
      if (!request.signal.aborted) loading.value = false
    }
  }
  function changed() {
    revision.value++
    void refresh()
  }
  // 弹窗保存成功：先用保存结果更新当前设置，再刷新终端（同时丢弃保存前发出的读取）。
  function runtimeSettingsSaved(value: RuntimeSettings) {
    runtimeSettings.value = value
    void refresh()
  }
  async function setBindingEnabled(binding: Binding, enabled: boolean) {
    if (pendingBinding.value) return
    pendingBinding.value = binding.id
    try {
      await api.setBindingEnabled(binding.id, enabled)
      if (mounted) changed()
    } catch (e) {
      if (mounted) toast.error(errorMessage(e))
    } finally {
      pendingBinding.value = ''
    }
  }
  function refreshVisible() {
    if (document.visibilityState === 'visible' && !notMigrated.value && !forbidden.value)
      void refresh()
  }
  onMounted(() => {
    mounted = true
    refreshVisible()
    document.addEventListener('visibilitychange', refreshVisible)
    timer = setInterval(refreshVisible, 20_000)
    // 持续时长和授权码剩余时间每秒走一次，不等 20 秒一次的数据刷新；页面不可见时不走。
    clock = setInterval(() => {
      if (document.visibilityState === 'visible') now.value = Date.now()
    }, 1000)
  })
  onUnmounted(() => {
    mounted = false
    mainRequest?.abort()
    sheetRequest?.abort()
    clearInterval(timer)
    clearInterval(clock)
    document.removeEventListener('visibilitychange', refreshVisible)
  })
  return {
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
  }
}
