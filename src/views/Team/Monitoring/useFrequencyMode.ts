import { computed, ref, watch, type Ref } from 'vue'
import {
  applyUniformFrequency,
  frequencyState,
  majorityFrequency,
  type FrequencyState,
} from '../monitoringCards'
import {
  DEFAULT_FREQUENCY,
  matrixSignature,
  type MonitoringFrequency,
  type MonitoringMatrix,
} from '../monitoringMatrix'

export interface FrequencyModeOptions {
  /** 已保存配置（加载 / 切换对象 / 保存后据此决定设置区显示的频率）。 */
  baseline: () => MonitoringMatrix
  /** 当前草稿（可写）。 */
  draft: Ref<MonitoringMatrix>
  /** 草稿从已保存配置重置时变化（配置对象 + 编辑器 generation）。 */
  resetKey: () => string
}

/**
 * 「② 监测设置」的统一频率：一个频率作用于全部已选单元格（官方接口与手机 App）。
 * - 加载 / 切换对象 / 保存后：设置区显示已保存配置中占多数的频率（并列取更高频的一档）；不改草稿，不会出现「有修改」。
 * - 已保存配置频率不一致时 mixed = true，页面提示「保存后统一为所选频率」。
 * - 设置区选择频率（setGlobalFrequency，含再次点击当前档）：全部已选单元格改为该频率。
 * - 编辑模型卡片（edit）：新勾选项使用设置区频率；编辑后草稿仍混合时，全部已选单元格统一为设置区频率。
 *   因此混合配置只能原样保持到用户第一次修改为止，任何修改后保存的都是统一频率。
 * - unify()：页面保存前调用。只有「未修改也能保存」的团队默认（取自主品牌）会在此时仍为混合，保存体随之统一。
 */
export function useFrequencyMode(options: FrequencyModeOptions) {
  const globalFrequency = ref<MonitoringFrequency>(DEFAULT_FREQUENCY)
  const state = computed<FrequencyState>(() => frequencyState(options.draft.value))
  const mixed = computed(() => state.value.kind === 'mixed')

  function resetFromBaseline() {
    globalFrequency.value = majorityFrequency(options.baseline()) ?? DEFAULT_FREQUENCY
  }
  watch(options.resetKey, resetFromBaseline, { immediate: true })

  /** 用户在设置区选择频率：全部已选单元格改为该频率。 */
  function setGlobalFrequency(frequency: MonitoringFrequency) {
    globalFrequency.value = frequency
    options.draft.value = applyUniformFrequency(options.draft.value, frequency)
  }
  /** 模型卡片的修改：与已保存配置不同且仍混合时统一为设置区频率。 */
  function edit(next: MonitoringMatrix) {
    const changed = matrixSignature(next) !== matrixSignature(options.baseline())
    options.draft.value =
      changed && frequencyState(next).kind === 'mixed'
        ? applyUniformFrequency(next, globalFrequency.value)
        : next
  }
  /** 保存前：仍混合的草稿统一为设置区频率。 */
  function unify() {
    if (mixed.value)
      options.draft.value = applyUniformFrequency(options.draft.value, globalFrequency.value)
  }

  return {
    globalFrequency,
    state,
    mixed,
    resetFromBaseline,
    setGlobalFrequency,
    edit,
    unify,
  }
}
