import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import type { KnowledgeExtractCandidate, KnowledgeExtractJob } from '@/api/knowledgeItems'
import type { PageScope } from '@/composables/usePageScope'
import { ApiError } from '@/utils/request'
import {
  EXTRACT_POLL_MAX_MS,
  EXTRACT_POLL_START_MS,
  candidateDrafts,
  candidateErrors,
  extractDimensionsPayload,
  extractEntryChip,
  extractExpiryHint,
  extractFailureAction,
  extractFailureText,
  extractStepIndex,
  extractStepText,
  extractUrlError,
  extractView,
  groupCandidates,
  hasCandidateError,
  nextExtractPollDelay,
  reviewFooterText,
  reviewSummary,
  toExtractSaveRequest,
  type CandidateDraft,
} from '@/views/Knowledge/extractLogic'
import { useExtractJob, type ExtractJobApi } from '@/views/Knowledge/useExtractJob'

const NOW = Date.parse('2026-11-03T08:00:00Z')

function candidate(overrides: Partial<KnowledgeExtractCandidate> = {}): KnowledgeExtractCandidate {
  return {
    candidateId: '1',
    dimension: 'selling_point',
    title: '标题',
    content: '内容',
    evidence: '原文依据片段',
    duplicateOfItemId: null,
    ...overrides,
  }
}

function job(overrides: Partial<KnowledgeExtractJob> = {}): KnowledgeExtractJob {
  return {
    jobId: 'job-1',
    status: 'running',
    step: 'fetch',
    url: 'https://www.example.com/about',
    pageTitle: null,
    candidates: [],
    truncated: false,
    errorCode: null,
    errorMessage: null,
    createdAt: '2026-11-03T07:59:00Z',
    completedAt: null,
    expiresAt: null,
    ...overrides,
  }
}

function draft(overrides: Partial<CandidateDraft> = {}): CandidateDraft {
  return { ...candidateDrafts([candidate()])[0]!, ...overrides }
}

describe('url and dimensions', () => {
  it('validates http(s), length, private hosts and full domains', () => {
    expect(extractUrlError('')).toBe('请输入网址')
    expect(extractUrlError('   ')).toBe('请输入网址')
    expect(extractUrlError('ftp://example.com')).toContain('http://')
    expect(extractUrlError('www.example.com')).toContain('http://')
    expect(extractUrlError('https://user:pw@example.com')).toContain('http://')
    expect(extractUrlError('http://localhost:8080')).toBe('不接受本机或内网地址')
    expect(extractUrlError('http://192.168.1.2/a')).toBe('不接受本机或内网地址')
    expect(extractUrlError('http://10.0.0.1')).toBe('不接受本机或内网地址')
    expect(extractUrlError('http://172.20.1.1')).toBe('不接受本机或内网地址')
    expect(extractUrlError('http://intranet')).toBe('请输入完整的域名')
    expect(extractUrlError('https://www.example.com/products/1')).toBe('')
    expect(extractUrlError(' https://example.com ')).toBe('')
    const long = `https://example.com/${'a'.repeat(2000)}`
    expect(extractUrlError(long)).toBe('网址不能超过 2000 个字符')
    expect(extractUrlError(`https://example.com/${'a'.repeat(1980)}`)).toBe('')
  })
  it('omits dimensions when all or none are selected, otherwise keeps fixed order', () => {
    expect(
      extractDimensionsPayload([
        'faq',
        'brand_intro',
        'selling_point',
        'audience',
        'differentiator',
        'product_service',
      ]),
    ).toBeUndefined()
    expect(extractDimensionsPayload([])).toBeUndefined()
    expect(extractDimensionsPayload(['faq', 'brand_intro', 'unknown'])).toEqual([
      'brand_intro',
      'faq',
    ])
  })
})

describe('polling backoff schedule', () => {
  it('starts at 2 s, doubles, caps at 10 s', () => {
    const schedule: number[] = []
    let delay = 0
    for (let index = 0; index < 6; index++) schedule.push((delay = nextExtractPollDelay(delay)))
    expect(schedule).toEqual([2000, 4000, 8000, 10000, 10000, 10000])
    expect(EXTRACT_POLL_START_MS).toBe(2000)
    expect(EXTRACT_POLL_MAX_MS).toBe(10000)
    expect(nextExtractPollDelay(Number.NaN)).toBe(2000)
    expect(nextExtractPollDelay(-1)).toBe(2000)
  })
})

describe('status to UI state', () => {
  const expires = new Date(NOW + 3600000).toISOString()
  const expired = new Date(NOW - 1).toISOString()
  it.each([
    [null, 'input', null],
    [job({ status: 'pending' }), 'running', '网址识别进行中'],
    [job({ status: 'running' }), 'running', '网址识别进行中'],
    [job({ status: 'done', expiresAt: expires }), 'review', '识别结果待确认'],
    [job({ status: 'done', expiresAt: expired }), 'failed', null],
    [job({ status: 'failed', errorCode: 'KNOWLEDGE_LINK_UNREADABLE' }), 'failed', null],
    [job({ status: 'cancelled' }), 'input', null],
    [job({ status: 'saved' }), 'input', null],
    [job({ status: 'discarded' }), 'input', null],
  ] as const)('%# → %s', (value, view, chip) => {
    expect(extractView(value, NOW)).toBe(view)
    expect(extractEntryChip(value, NOW)?.label ?? null).toBe(chip)
  })
  it('step text and index follow fetch / model / finalize', () => {
    expect(extractStepText(job({ status: 'pending' }))).toContain('排队')
    expect(extractStepText(job({ step: 'fetch' }))).toContain('读取网页')
    expect(extractStepText(job({ step: 'model' }))).toContain('拆分')
    expect(extractStepText(job({ step: 'finalize' }))).toContain('查重')
    expect(extractStepIndex(job({ status: 'pending' }))).toBe(-1)
    expect(extractStepIndex(job({ step: 'fetch' }))).toBe(0)
    expect(extractStepIndex(job({ step: 'model' }))).toBe(1)
    expect(extractStepIndex(job({ step: 'finalize' }))).toBe(2)
  })
  it('failure text prefers mapped codes, then server message, and covers expiry', () => {
    expect(
      extractFailureText(job({ status: 'failed', errorCode: 'KNOWLEDGE_LINK_UNREADABLE' })),
    ).toContain('网址无法读取')
    // 网页读取失败时优先展示后端给出的具体原因；空白说明回退到通用文案。
    expect(
      extractFailureText(
        job({
          status: 'failed',
          errorCode: 'KNOWLEDGE_LINK_UNREADABLE',
          errorMessage: ' 网页拒绝了读取请求。 ',
        }),
      ),
    ).toBe('网页拒绝了读取请求。')
    expect(
      extractFailureText(
        job({ status: 'failed', errorCode: 'KNOWLEDGE_LINK_UNREADABLE', errorMessage: '   ' }),
      ),
    ).toContain('网址无法读取')
    // 其他已知码仍用中文文案，不被后端说明覆盖。
    expect(
      extractFailureText(
        job({
          status: 'failed',
          errorCode: 'KNOWLEDGE_EXTRACT_SOURCE_TOO_SHORT',
          errorMessage: 'body too short',
        }),
      ),
    ).toContain('正文过少')
    expect(
      extractFailureText(
        job({ status: 'failed', errorCode: 'KNOWLEDGE_EXTRACT_SOURCE_TOO_SHORT' }),
      ),
    ).toContain('正文过少')
    expect(
      extractFailureText(job({ status: 'failed', errorCode: 'X_NEW', errorMessage: '服务端说明' })),
    ).toBe('服务端说明')
    expect(extractFailureText(job({ status: 'failed' }))).toContain('识别失败')
    expect(extractFailureText(job({ status: 'done', expiresAt: expired }), NOW)).toContain(
      '24 小时',
    )
  })
  it('expiry hint counts down and reports expired', () => {
    expect(extractExpiryHint(null, NOW)).toBe('')
    expect(extractExpiryHint(new Date(NOW + 23 * 3600000 + 30 * 60000).toISOString(), NOW)).toBe(
      '候选将在 23 小时 30 分钟后失效，请在此之前保存或放弃。',
    )
    expect(extractExpiryHint(new Date(NOW + 2 * 3600000).toISOString(), NOW)).toContain('2 小时后')
    expect(extractExpiryHint(new Date(NOW + 20000).toISOString(), NOW)).toContain('1 分钟')
    expect(extractExpiryHint(expired, NOW)).toContain('已失效')
  })
  it('maps action failures to reset / reload / board refresh', () => {
    expect(extractFailureAction('KNOWLEDGE_EXTRACT_EXPIRED')).toBe('reset')
    expect(extractFailureAction('KNOWLEDGE_EXTRACT_NOT_FOUND')).toBe('reset')
    expect(extractFailureAction('KNOWLEDGE_EXTRACT_NOT_READY')).toBe('reload')
    expect(extractFailureAction('KNOWLEDGE_EXTRACT_STATE_CONFLICT')).toBe('reload')
    expect(extractFailureAction('KNOWLEDGE_ITEM_LIMIT')).toBe('refresh-board')
    expect(extractFailureAction('KNOWLEDGE_ITEM_TITLE_CONFLICT')).toBe('none')
  })
})

describe('candidate selection defaults', () => {
  it('selects everything except possible duplicates', () => {
    const drafts = candidateDrafts([
      candidate({ candidateId: '1' }),
      candidate({ candidateId: '2', duplicateOfItemId: 'item-9', title: '重复' }),
      candidate({ candidateId: '3', dimension: 'faq', title: '问题？' }),
    ])
    expect(drafts.map((item) => [item.candidateId, item.selected])).toEqual([
      ['1', true],
      ['2', false],
      ['3', true],
    ])
    expect(drafts[1]!.duplicateOfItemId).toBe('item-9')
    expect(candidateDrafts(null)).toEqual([])
  })
  it('groups by fixed dimension order, keeping candidate order inside a group', () => {
    const groups = groupCandidates(
      candidateDrafts([
        candidate({ candidateId: '1', dimension: 'faq' }),
        candidate({ candidateId: '2', dimension: 'brand_intro' }),
        candidate({ candidateId: '3', dimension: 'faq', title: '另一个' }),
        candidate({ candidateId: '4', dimension: 'product_service' }),
      ]),
    )
    expect(
      groups.map((group) => [group.label, group.drafts.map((item) => item.candidateId)]),
    ).toEqual([
      ['品牌介绍', ['2']],
      ['产品/服务', ['4']],
      ['常见问题', ['1', '3']],
    ])
  })
})

describe('edit validation', () => {
  it('uses the same rules as the item dialog', () => {
    const drafts = [
      draft({ candidateId: 'a', title: '  ' }),
      draft({ candidateId: 'b', title: 'x'.repeat(101) }),
      draft({ candidateId: 'c', title: '丙', content: '字'.repeat(2001) }),
      draft({ candidateId: 'd', title: '丁', dimension: '' }),
      draft({ candidateId: 'e', title: '戊', content: '字'.repeat(2000) }),
    ]
    const errors = candidateErrors(drafts)
    expect(errors.get('a')!.title).toBe('请填写标题')
    expect(errors.get('b')!.title).toBe('标题最多 100 字')
    expect(errors.get('c')!.content).toBe('内容最多 2000 字')
    expect(errors.get('d')!.dimension).toBe('请选择维度')
    expect(hasCandidateError(errors.get('e'))).toBe(false)
  })
  it('flags selected candidates with the same dimension and title', () => {
    const drafts = [
      draft({ candidateId: 'a', title: 'IP68 防水' }),
      draft({ candidateId: 'b', title: ' ip68  防水 ' }),
      draft({ candidateId: 'c', title: 'IP68 防水', dimension: 'faq' }),
      draft({ candidateId: 'd', title: 'IP68 防水', selected: false }),
    ]
    const errors = candidateErrors(drafts)
    expect(errors.get('a')!.batch).not.toBe('')
    expect(errors.get('b')!.batch).not.toBe('')
    expect(errors.get('c')!.batch).toBe('')
    expect(errors.get('d')!.batch).toBe('')
  })
})

describe('quota gating', () => {
  const three = [
    draft({ candidateId: '1', title: '一' }),
    draft({ candidateId: '2', title: '二' }),
    draft({ candidateId: '3', title: '三', selected: false }),
  ]
  it('allows saving within the remaining quota and shows the footer text', () => {
    const summary = reviewSummary(three, 5)
    expect(summary).toMatchObject({ selected: 2, remaining: 5, canSave: true, blocker: '' })
    expect(reviewFooterText(summary)).toBe('将保存 2 条，剩余额度 5 条')
    expect(reviewSummary(three, 2).canSave).toBe(true)
  })
  it('blocks when nothing is selected, over quota, or a selected edit is invalid', () => {
    expect(
      reviewSummary(
        three.map((item) => ({ ...item, selected: false })),
        5,
      ),
    ).toMatchObject({
      canSave: false,
      blocker: '请至少勾选一条候选',
    })
    expect(reviewSummary(three, 1)).toMatchObject({
      canSave: false,
      overQuota: true,
      blocker: '超出剩余额度 1 条，请减少勾选',
    })
    expect(reviewSummary(three, 0).blocker).toContain('已达上限')
    const invalid = [...three.slice(0, 2), { ...three[2]!, selected: true, title: '' }]
    expect(reviewSummary(invalid, 10)).toMatchObject({ canSave: false, invalid: 1 })
    // 未勾选的无效候选不阻止保存（不会提交）。
    const ignored = [...three.slice(0, 2), { ...three[2]!, title: '' }]
    expect(reviewSummary(ignored, 10).canSave).toBe(true)
  })
  it('builds the save request from selected, normalized drafts only', () => {
    expect(
      toExtractSaveRequest([
        draft({ candidateId: '1', title: '  A  B ', content: ' x\r\ny ' }),
        draft({ candidateId: '2', selected: false }),
      ]),
    ).toEqual({
      items: [{ candidateId: '1', dimension: 'selling_point', title: 'A B', content: 'x\ny' }],
    })
  })
})

describe('useExtractJob', () => {
  const scope: PageScope = { siteId: 'site-1', key: 'ctx:site-1', contextKey: () => 'ctx:site-1' }
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  function setup(api: Partial<ExtractJobApi>, extra: Parameters<typeof useExtractJob>[1] = {}) {
    const effect = effectScope()
    const state = effect.run(() =>
      useExtractJob(scope, { api: { currentExtract: vi.fn(async () => null), ...api }, ...extra }),
    )!
    return { state, effect }
  }

  it('resumes the current job and polls 2 → 4 → 8 → 10 → 10 s until a terminal state', async () => {
    vi.useFakeTimers()
    const calls: number[] = []
    let status = 'running'
    const getExtract = vi.fn(async () => {
      calls.push(Date.now())
      return job({ status, step: 'model' })
    })
    const start = Date.now()
    const { state, effect } = setup({
      currentExtract: vi.fn(async () => job()),
      getExtract,
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(state.view.value).toBe('running')
    expect(state.polling.value).toBe(true)
    for (const expected of [2000, 6000, 14000, 24000, 34000]) {
      await vi.advanceTimersByTimeAsync(expected - (Date.now() - start))
      expect(calls.at(-1)! - start).toBe(expected)
    }
    status = 'done'
    await vi.advanceTimersByTimeAsync(10000)
    expect(getExtract).toHaveBeenCalledTimes(6)
    expect(state.polling.value).toBe(false)
    await vi.advanceTimersByTimeAsync(60000)
    expect(getExtract).toHaveBeenCalledTimes(6)
    effect.stop()
  })

  it('pauses while the document is hidden and polls immediately when visible again', async () => {
    vi.useFakeTimers()
    const listeners: Array<() => void> = []
    const doc = {
      hidden: false,
      addEventListener: (_: string, listener: () => void) => listeners.push(listener),
      removeEventListener: vi.fn(),
    }
    vi.stubGlobal('document', doc)
    const getExtract = vi.fn(async () => job())
    const { state, effect } = setup({ currentExtract: vi.fn(async () => job()), getExtract })
    await vi.advanceTimersByTimeAsync(2000)
    expect(getExtract).toHaveBeenCalledTimes(1)
    doc.hidden = true
    await vi.advanceTimersByTimeAsync(60000)
    expect(getExtract).toHaveBeenCalledTimes(1)
    expect(state.polling.value).toBe(true)
    doc.hidden = false
    listeners.forEach((listener) => listener())
    await vi.advanceTimersByTimeAsync(0)
    expect(getExtract).toHaveBeenCalledTimes(2)
    effect.stop()
    expect(doc.removeEventListener).toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(60000)
    expect(getExtract).toHaveBeenCalledTimes(2)
  })

  it('does not resume for read-only users and ignores results after dispose', async () => {
    const currentExtract = vi.fn(async () => job())
    const { effect } = setup({ currentExtract }, { resume: false })
    expect(currentExtract).not.toHaveBeenCalled()
    effect.stop()
    let resolve!: (value: KnowledgeExtractJob) => void
    const pending = new Promise<KnowledgeExtractJob>((done) => (resolve = done))
    const late = setup({ currentExtract: vi.fn(() => pending) })
    late.effect.stop()
    resolve(job())
    await pending
    expect(late.state.job.value).toBeNull()
  })

  it('start, cancel, save and discard update the local job', async () => {
    vi.useFakeTimers()
    const onSaved = vi.fn()
    const api: Partial<ExtractJobApi> = {
      startExtract: vi.fn(async () => job({ status: 'pending' })),
      getExtract: vi.fn(async () => job()),
      cancelExtract: vi.fn(async () => job({ status: 'cancelled' })),
      saveExtract: vi.fn(async () => []),
      discardExtract: vi.fn(async () => job({ status: 'discarded' })),
    }
    const { state, effect } = setup(api, { onSaved })
    await vi.advanceTimersByTimeAsync(0)
    await state.start({ url: 'https://www.example.com' })
    expect(state.view.value).toBe('running')
    await state.cancel()
    expect(state.view.value).toBe('input')
    expect(state.polling.value).toBe(false)
    expect(state.job.value?.status).toBe('cancelled')

    state.job.value = job({
      status: 'done',
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
    })
    await state.save({ items: [] })
    expect(api.saveExtract).toHaveBeenCalledWith('site-1', 'job-1', { items: [] })
    expect(onSaved).toHaveBeenCalledWith([])
    expect(state.job.value).toBeNull()

    state.job.value = job({ status: 'failed' })
    await state.discard()
    expect(state.job.value).toBeNull()
    effect.stop()
  })

  it('handles KNOWLEDGE_EXTRACT_* failures: in-progress resumes, expired resets, limit refreshes the board', async () => {
    const onBoardStale = vi.fn()
    const currentExtract = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(job({ jobId: 'job-other' }))
    const saveExtract = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('上限', 409, 'KNOWLEDGE_ITEM_LIMIT'))
      .mockRejectedValueOnce(new ApiError('过期', 410, 'KNOWLEDGE_EXTRACT_EXPIRED'))
    const { state, effect } = setup(
      {
        currentExtract,
        startExtract: vi.fn(async () => {
          throw new ApiError('进行中', 409, 'KNOWLEDGE_EXTRACT_IN_PROGRESS')
        }),
        saveExtract,
        getExtract: vi.fn(async () => job({ jobId: 'job-other' })),
      },
      { onBoardStale },
    )
    await Promise.resolve()
    await expect(state.start({ url: 'https://www.example.com' })).rejects.toMatchObject({
      code: 'KNOWLEDGE_EXTRACT_IN_PROGRESS',
    })
    await vi.waitFor(() => expect(state.job.value?.jobId).toBe('job-other'))

    state.job.value = job({
      status: 'done',
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
    })
    await expect(state.save({ items: [] })).rejects.toMatchObject({ code: 'KNOWLEDGE_ITEM_LIMIT' })
    expect(onBoardStale).toHaveBeenCalledTimes(1)
    expect(state.job.value?.status).toBe('done')
    await expect(state.save({ items: [] })).rejects.toMatchObject({
      code: 'KNOWLEDGE_EXTRACT_EXPIRED',
    })
    expect(state.job.value).toBeNull()
    effect.stop()
  })
})
