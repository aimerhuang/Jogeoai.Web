import { describe, expect, it } from 'vitest'
import { addQuestion } from '@/utils/onboarding'
import { canContinue, PROMPT_LIMIT, resumeStep, STEPS } from '@/views/Onboarding/logic'

const base = {
  teamConfigured: true,
  brand: { siteId: 's' } as never,
  progress: null,
  required: true,
}

describe('resumeStep', () => {
  it('团队未配置回到第 1 步', () => {
    expect(resumeStep({ ...base, teamConfigured: false }, 0)).toBe(1)
  })
  it('没有品牌回到第 2 步', () => {
    expect(resumeStep({ ...base, brand: null }, 0)).toBe(2)
  })
  it('已完成或不再要求引导直接到第 5 步', () => {
    expect(resumeStep({ ...base, progress: { completed: true } as never }, 0)).toBe(5)
    expect(resumeStep({ ...base, required: false }, 0)).toBe(5)
  })
  it('草稿在竞品步且已有提问时恢复到第 4 步，否则第 3 步', () => {
    const draft = { currentStep: 'select_competitors' } as never
    expect(resumeStep({ ...base, progress: { completed: false, draft } as never }, 2)).toBe(4)
    expect(resumeStep({ ...base, progress: { completed: false, draft } as never }, 0)).toBe(3)
    expect(resumeStep({ ...base, progress: { completed: false } as never }, 2)).toBe(3)
  })
})

describe('canContinue', () => {
  const input = {
    ready: true,
    teamName: ' 团队 ',
    brandName: '品牌',
    brandDescription: '品牌提供专业的管道检测设备。',
    website: 'https://a.com',
    selectedCount: 2,
  }
  it('未就绪时不可继续', () => {
    expect(canContinue(1, { ...input, ready: false })).toBe(false)
  })
  it('各步规则', () => {
    expect(canContinue(1, { ...input, teamName: '  ' })).toBe(false)
    expect(canContinue(1, input)).toBe(true)
    expect(canContinue(2, { ...input, website: '' })).toBe(true)
    expect(canContinue(2, { ...input, brandDescription: ' ' })).toBe(false)
    expect(canContinue(2, { ...input, brandDescription: 'a'.repeat(2001) })).toBe(false)
    expect(canContinue(3, { ...input, selectedCount: 0 })).toBe(false)
    expect(canContinue(3, { ...input, selectedCount: 6 })).toBe(false)
    expect(canContinue(3, { ...input, selectedCount: 5 })).toBe(true)
    expect(canContinue(4, { ...input, selectedCount: 0 })).toBe(true)
    expect(canContinue(5, input)).toBe(true)
  })
})

describe('step meta', () => {
  it('五步标签与截图一致', () => {
    expect(STEPS.map((s) => s.label)).toEqual([
      '创建团队',
      '创建品牌',
      '选择提问',
      '选择竞品',
      '完成',
    ])
  })
})

describe('自定义提问提示文案', () => {
  // 页面通过 errorMessage(failure) 直接展示 addQuestion 抛出的中文消息，这里固定文案契约。
  it('空白、超长、重复、超限分别给出中文提示', () => {
    expect(() => addQuestion([], '   ', PROMPT_LIMIT)).toThrow('提问内容长度必须为 1–10000 个字符')
    expect(() => addQuestion([], 'a'.repeat(10001), PROMPT_LIMIT)).toThrow(
      '提问内容长度必须为 1–10000 个字符',
    )
    expect(() => addQuestion(['品牌 哪家好？'], '品牌哪家好？ ', PROMPT_LIMIT)).not.toThrow()
    expect(() => addQuestion(['品牌 哪家好？'], ' 品牌 哪家好？', PROMPT_LIMIT)).toThrow(
      '这个提问已经选中',
    )
    expect(() => addQuestion(['1', '2', '3', '4', '5'], '6', PROMPT_LIMIT)).toThrow(
      '最多选择 5 个监控提问',
    )
  })
})
