import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import { toast } from 'vue-sonner'
import { collectorDevicesApi as api, type RuntimeSettings } from '@/api/collectorDevices'
import { ApiError, errorMessage } from '@/utils/request'
import { type RuntimeSettingsForm, validateRuntimeSettingsForm } from './logic'

const schemaMissing = (error: unknown) =>
  error instanceof ApiError &&
  error.status === 503 &&
  error.code === 'COLLECTOR_RUNTIME_SCHEMA_NOT_MIGRATED'

/**
 * 「采集参数」弹窗：每次打开都重新读取，保存时带上读取到的最后修改时间。
 * 409 说明别人先改了：提示后重新读取，表单换成最新值；503 是后端未执行迁移 068。
 */
export function useRuntimeSettingsDialog(options: {
  open: () => boolean
  close: () => void
  saved: (settings: RuntimeSettings) => void
}) {
  const settings = shallowRef<RuntimeSettings | null>(null)
  const form = ref<RuntimeSettingsForm>({ heartbeat: '' })
  const errors = ref<Partial<Record<keyof RuntimeSettingsForm, string>>>({})
  const loading = ref(false)
  const loadError = ref('')
  const notMigrated = ref(false)
  const notice = ref('')
  const saving = ref(false)
  let generation = 0
  let controller: AbortController | undefined

  async function load() {
    controller?.abort()
    const request = (controller = new AbortController())
    const id = ++generation
    loading.value = true
    loadError.value = ''
    notMigrated.value = false
    try {
      const value = await api.runtimeSettings(request.signal)
      if (id !== generation) return
      settings.value = value
      form.value = { heartbeat: String(value.heartbeatIntervalSeconds) }
      errors.value = {}
    } catch (failure) {
      if (id !== generation) return
      if (schemaMissing(failure)) notMigrated.value = true
      else loadError.value = errorMessage(failure)
    } finally {
      if (id === generation) loading.value = false
    }
  }
  function reset() {
    generation++
    controller?.abort()
    controller = undefined
    settings.value = null
    form.value = { heartbeat: '' }
    errors.value = {}
    loading.value = false
    loadError.value = ''
    notMigrated.value = false
    notice.value = ''
    saving.value = false
  }
  watch(
    options.open,
    (open) => {
      reset()
      if (open) void load()
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(reset)

  function close() {
    if (!saving.value) options.close()
  }
  async function save() {
    const current = settings.value
    if (!current || saving.value || loading.value) return
    const check = validateRuntimeSettingsForm(form.value, current)
    errors.value = check.errors
    if (!check.values) return
    const id = generation
    saving.value = true
    notice.value = ''
    try {
      const saved = await api.saveRuntimeSettings({
        ...check.values,
        expectedUpdatedAt: current.updatedAt,
      })
      if (id !== generation) return
      saving.value = false
      toast.success('采集参数已保存。')
      options.saved(saved)
      options.close()
    } catch (failure) {
      if (id !== generation) return
      saving.value = false
      if (failure instanceof ApiError && failure.status === 409) {
        notice.value = '设置已被其他人修改，已重新读取最新设置，请确认后再保存。'
        void load()
      } else if (schemaMissing(failure)) notMigrated.value = true
      else toast.error(errorMessage(failure))
    }
  }
  return {
    settings,
    form,
    errors,
    loading,
    loadError,
    notMigrated,
    notice,
    saving,
    load,
    close,
    save,
  }
}
