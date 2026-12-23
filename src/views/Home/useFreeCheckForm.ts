import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { freeCheckApi } from '@/api/freeCheck'
import { lastFreeCheck, recentFreeChecks, rememberFreeCheck } from '@/utils/freeCheckStorage'
import { ApiError, errorMessage } from '@/utils/request'
import {
  EXAMPLE_CHECK_INPUT,
  fields,
  isQuotaCode,
  isUnavailableCode,
  unavailableMessage,
  validateInput,
  type Field,
  type FieldErrors,
} from './form'

export function useFreeCheckForm(openReport: (token: string) => void) {
  const input = reactive({ brandName: '', category: '', competitorName: '' })
  const errors = ref<FieldErrors>({})
  const availability = ref<Awaited<ReturnType<typeof freeCheckApi.availability>> | null>(null)
  const checking = ref(true)
  const submitting = ref(false)
  const readError = ref('')
  const createError = ref('')
  const blockedCode = ref<string | null>(null)
  const previous = ref(lastFreeCheck())
  const recent = ref(recentFreeChecks())
  const abort = new AbortController()
  const canSubmit = computed(
    () =>
      !!availability.value?.available && !checking.value && !blockedCode.value && !submitting.value,
  )
  const statusText = computed(() => {
    if (checking.value) return '正在检查体检名额…'
    if (readError.value) return readError.value
    if (!availability.value?.available || blockedCode.value)
      return unavailableMessage(blockedCode.value ?? availability.value?.reasonCode)
    const platforms = availability.value.platforms ?? []
    if (platforms.length < 6)
      return `本次可采集 ${platforms.map((p) => p.displayName).join('、')}。`
    return ''
  })
  const quotaReached = computed(() =>
    isQuotaCode(blockedCode.value ?? availability.value?.reasonCode),
  )

  async function loadAvailability() {
    if (submitting.value || abort.signal.aborted) return
    checking.value = true
    readError.value = ''
    availability.value = null
    blockedCode.value = null
    try {
      const result = await freeCheckApi.availability(abort.signal)
      if (!abort.signal.aborted) availability.value = result
    } catch (error) {
      if (!abort.signal.aborted) readError.value = errorMessage(error)
    } finally {
      if (!abort.signal.aborted) checking.value = false
    }
  }

  function validateField(key: Field) {
    const validated = validateInput(input)
    if (validated.errors[key]) errors.value[key] = validated.errors[key]
    else delete errors.value[key]
  }

  function update(key: Field, value: string | number) {
    input[key] = String(value)
    if (errors.value[key]) validateField(key)
    createError.value = ''
  }

  function touch(key: Field) {
    if (!input[key] && !errors.value[key]) return
    validateField(key)
  }

  function fillExample() {
    Object.assign(input, EXAMPLE_CHECK_INPUT)
    errors.value = {}
    createError.value = ''
  }

  function paste(event: ClipboardEvent, key: Field) {
    const value = event.clipboardData?.getData('text/plain')
    // 单行 input 会自行丢弃粘贴的换行，先保留原值以给出与 API 相同的字段提示。
    if (value && /[\r\n]/u.test(value)) {
      event.preventDefault()
      update(key, value)
      errors.value[key] = validateInput(input).errors[key]
    }
  }

  async function submit() {
    if (!canSubmit.value) return
    const validated = validateInput(input)
    errors.value = validated.errors
    createError.value = ''
    if (Object.keys(errors.value).length) return
    submitting.value = true
    try {
      const result = await freeCheckApi.create(validated.input)
      rememberFreeCheck(result.token, validated.input)
      if (!abort.signal.aborted) {
        previous.value = lastFreeCheck()
        recent.value = recentFreeChecks()
        openReport(result.token)
      }
    } catch (error) {
      if (abort.signal.aborted) return
      if (error instanceof ApiError && isUnavailableCode(error.code)) blockedCode.value = error.code
      else if (
        error instanceof ApiError &&
        error.code === 'INVALID_FREE_CHECK_REQUEST' &&
        fields.some((field) => field.key === error.details.field)
      )
        errors.value[error.details.field as Field] = error.message
      else createError.value = errorMessage(error)
    } finally {
      if (!abort.signal.aborted) submitting.value = false
    }
  }

  onMounted(loadAvailability)
  onBeforeUnmount(() => abort.abort())
  return {
    input,
    errors,
    previous,
    recent,
    checking,
    submitting,
    canSubmit,
    statusText,
    quotaReached,
    createError,
    loadAvailability,
    update,
    touch,
    fillExample,
    paste,
    submit,
  }
}
