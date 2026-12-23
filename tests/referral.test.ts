import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref } from 'vue'
import { referralsApi, type ReferralSummary, type ReferralInvitationPage } from '@/api/referrals'
import { ApiError } from '@/utils/request'
import { buildInviteLink, normalizeInviteCode, referralReasonLabel } from '@/utils/referral'
import { useReferralCard } from '@/views/Subscription/useReferralCard'
import { deferred } from './fixtures'

vi.mock('@/api/referrals', () => ({ referralsApi: { summary: vi.fn(), invitations: vi.fn() } }))
const fakeUser = reactive({ tenantId: 'tenant-a', contextKey: 'user:tenant-a' })
vi.mock('@/stores/user', () => ({ useUserStore: () => fakeUser }))

const summary = (code = 'ABCD2345', over: Partial<ReferralSummary> = {}): ReferralSummary => ({
  code,
  eligible: true,
  ineligibleReason: null,
  rewardCredits: 500,
  rewardedCount: 0,
  rewardedCredits: 0,
  invitedCount: 0,
  ...over,
})
const page = (ids: string[], nextCursor: string | null = null): ReferralInvitationPage => ({
  items: ids.map((id) => ({
    id,
    inviteeEmail: 'a***@example.com',
    registeredAt: '2026-12-14T08:00:00Z',
    status: 'rewarded',
    reason: null,
    credits: 500,
  })),
  nextCursor,
})

const scopes: ReturnType<typeof effectScope>[] = []
function setup(initiallyVisible = true) {
  const scope = effectScope()
  scopes.push(scope)
  const visible = ref(initiallyVisible)
  const card = scope.run(() => useReferralCard(visible, () => 'https://app.example'))!
  return { visible, ...card }
}
const flush = async () => {
  for (let i = 0; i < 5; i++) await nextTick()
}

beforeEach(() => {
  vi.resetAllMocks()
  fakeUser.tenantId = 'tenant-a'
  fakeUser.contextKey = 'user:tenant-a'
})
afterEach(() => scopes.splice(0).forEach((scope) => scope.stop()))

describe('邀请码与链接', () => {
  it('规范化与后端一致，不合法时不提交', () => {
    expect(normalizeInviteCode(' abcd-2345 ')).toBe('ABCD2345')
    expect(normalizeInviteCode(['k7mx3qpa', 'other'])).toBe('K7MX3QPA')
    expect(normalizeInviteCode('abc')).toBeUndefined()
    expect(normalizeInviteCode('ABCD234!')).toBeUndefined()
    expect(normalizeInviteCode(undefined)).toBeUndefined()
    expect(normalizeInviteCode(42)).toBeUndefined()
  })
  it('链接指向注册页并带邀请码', () => {
    expect(buildInviteLink('https://app.example/', 'ABCD2345')).toBe(
      'https://app.example/register?invite=ABCD2345',
    )
  })
  it('每个未发放原因都有中文说明', () => {
    for (const reason of ['ip_not_new', 'ip_unknown', 'reward_disabled'] as const)
      expect(referralReasonLabel(reason)).toMatch(/[一-龥]/)
    expect(referralReasonLabel(null)).toBe('')
  })
})

describe('邀请好友卡片状态', () => {
  it('不可见时（无管理权限）不发请求', async () => {
    setup(false)
    await flush()
    expect(referralsApi.summary).not.toHaveBeenCalled()
  })

  it('加载概况与首页记录，拼出邀请链接，并能加载更多', async () => {
    vi.mocked(referralsApi.summary).mockResolvedValue(summary())
    vi.mocked(referralsApi.invitations)
      .mockResolvedValueOnce(page(['1'], 'next-1'))
      .mockResolvedValueOnce(page(['2']))
    const card = setup()
    await flush()
    expect(card.link.value).toBe('https://app.example/register?invite=ABCD2345')
    expect(card.invitations.value.map((item) => item.id)).toEqual(['1'])
    await card.loadMore()
    expect(card.invitations.value.map((item) => item.id)).toEqual(['1', '2'])
    expect(card.nextCursor.value).toBeNull()
    expect(vi.mocked(referralsApi.invitations).mock.calls[1]![0]).toEqual({ cursor: 'next-1', limit: 10 })
  })

  it('迁移未执行（503）显示「即将上线」而不是错误，其他失败显示错误', async () => {
    vi.mocked(referralsApi.summary).mockRejectedValueOnce(
      new ApiError('未迁移', 503, 'REFERRAL_SCHEMA_NOT_MIGRATED'),
    )
    vi.mocked(referralsApi.invitations).mockResolvedValue(page([]))
    const card = setup()
    await flush()
    expect(card.unavailable.value).toBe(true)
    expect(card.error.value).toBe('')

    vi.mocked(referralsApi.summary).mockRejectedValueOnce(new ApiError('服务异常', 500, 'INTERNAL'))
    await card.reload()
    expect(card.unavailable.value).toBe(false)
    expect(card.error.value).toBeTruthy()
    expect(card.summary.value).toBeNull()
  })

  it('切换团队清空旧数据、取消请求并丢弃迟到响应', async () => {
    const slow = deferred<ReferralSummary>()
    vi.mocked(referralsApi.summary)
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(summary('TEAMB234'))
    vi.mocked(referralsApi.invitations).mockResolvedValue(page([]))
    const card = setup()
    await flush()
    const firstSignal = vi.mocked(referralsApi.summary).mock.calls[0]![0] as AbortSignal

    fakeUser.tenantId = 'tenant-b'
    fakeUser.contextKey = 'user:tenant-b'
    await flush()
    expect(firstSignal.aborted).toBe(true)
    expect(card.summary.value?.code).toBe('TEAMB234')

    slow.resolve(summary('OLDTEAM1'))
    await flush()
    expect(card.summary.value?.code).toBe('TEAMB234')
  })

  it('变为不可见时清空数据', async () => {
    vi.mocked(referralsApi.summary).mockResolvedValue(summary())
    vi.mocked(referralsApi.invitations).mockResolvedValue(page(['1']))
    const card = setup()
    await flush()
    expect(card.summary.value).not.toBeNull()
    card.visible.value = false
    await flush()
    expect(card.summary.value).toBeNull()
    expect(card.invitations.value).toEqual([])
  })
})
