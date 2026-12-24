import { afterEach, describe, expect, it, vi } from 'vitest'
afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})
async function fixture(onboarding = false, role = 'owner') {
  vi.stubEnv('SUBSCRIPTION_FIXTURE_PLAN', 'pro')
  vi.stubEnv('TEAM_FIXTURE_EMPTY', onboarding ? '1' : '0')
  vi.stubEnv('SUBSCRIPTION_FIXTURE_ONBOARDING', onboarding ? '1' : '0')
  vi.stubEnv('SUBSCRIPTION_FIXTURE_ROLE', role)
  vi.stubEnv('TEAM_FIXTURE_ROLE', role === 'viewer' ? 'viewer' : 'admin')
  vi.resetModules()
  const team = await import('./team-fixture.mjs')
  const subscription = await import('./subscription-fixture.mjs')
  const call = (method: string, path: string, body = {}) =>
    team.handleTeam(method, path, new URL(`http://fixture.test${path}`), body)
  return { team, subscription, call }
}
const body = (name: string) => ({
  name,
  description: `${name}提供照明设计服务。`,
  primaryDomain: null,
  creationRequestId: crypto.randomUUID(),
})
describe('品牌创建页面夹具合同', () => {
  it('两个空域名共存，数量更新；相同请求重放和不同内容冲突', async () => {
    const { call, subscription } = await fixture()
    // 夹具初始有 2 个启用品牌，专业版上限 3（迁移 081）：先归档一个，腾出两个名额。
    const existing = call('GET', '/sites').body.items[0]
    const archived = call('PATCH', `/sites/${existing.siteId}`, {
      status: 'archived',
      expectedVersion: existing.subjectConfigVersion,
    })
    expect(archived.body.status).toBe('archived')
    expect(subscription.subscriptionView().usage.brands.current).toBe(1)
    const request = body('第一品牌')
    const first = call('POST', '/sites', request)
    const second = call('POST', '/sites', body('第二品牌'))
    expect(first.status).toBe(201)
    expect(first.body.primaryDomain).toBeNull()
    expect(second.body.siteId).not.toBe(first.body.siteId)
    expect(subscription.subscriptionView().usage.brands.current).toBe(3)
    expect(call('POST', '/sites', request).body.siteId).toBe(first.body.siteId)
    expect(subscription.subscriptionView().usage.brands.current).toBe(3)
    expect(call('POST', '/sites', { ...request, name: '不同名称' }).body.error.code).toBe(
      'BRAND_CREATE_IDEMPOTENCY_CONFLICT',
    )
    expect(call('GET', `/sites/${second.body.siteId}`).body.primaryDomain).toBeNull()
    const targets = call('GET', `/sites/${second.body.siteId}/targets`).body
    expect(targets.platforms.some((item: { enabled: boolean }) => item.enabled)).toBe(false)
  })
  it('官网清空后返回null；第三方来源不自动作为官网', async () => {
    const { call } = await fixture()
    const brand = call('POST', '/sites', { ...body('品牌'), primaryDomain: 'lighting.test' }).body
    expect(
      call('PATCH', `/sites/${brand.siteId}`, { expectedVersion: 1, primaryDomain: '' }).body
        .primaryDomain,
    ).toBeNull()
    expect(
      call('POST', '/brands/recognize', { url: 'https://directory.test/lighting' }).body
        .primaryDomain,
    ).toBeNull()
    expect(call('POST', '/brands/recognize', { url: 'http://127.0.0.1' }).body.error.code).toBe(
      'BRAND_SOURCE_UNAVAILABLE',
    )
  })
  it('viewer识别和写入被服务端夹具拒绝，失败识别不占额', async () => {
    const { call, subscription } = await fixture(false, 'viewer')
    const usage = subscription.subscriptionView().usage.brands.current
    expect(call('POST', '/brands/recognize', { description: '介绍' }).status).toBe(403)
    expect(call('POST', '/sites', body('不应创建')).status).toBe(403)
    expect(call('PATCH', '/sites/brand-a', { expectedVersion: 3, primaryDomain: '' }).status).toBe(
      403,
    )
    expect(subscription.subscriptionView().usage.brands.current).toBe(usage)
  })
  it('首次无官网创建绑定原引导，后续新增不改第一个品牌', async () => {
    const { call } = await fixture(true)
    expect(call('GET', '/onboarding').body.brand).toBeNull()
    const first = call('POST', '/sites', body('首次品牌')).body
    expect(call('GET', '/onboarding').body.brand.siteId).toBe(first.siteId)
    expect(call('GET', '/onboarding').body.brand.primaryDomain).toBeNull()
    call('PUT', `/onboarding/${first.siteId}/draft`, {
      currentStep: 'select_prompts',
      prompts: [],
      competitors: [],
    })
    expect(call('GET', '/onboarding').body.progress.currentStep).toBe('select_prompts')
    call('POST', `/onboarding/brands/${first.siteId}/complete`, {
      prompts: [{ content: '行业提问' }],
      competitors: [],
    })
    call('POST', '/sites', body('后续品牌'))
    expect(call('GET', '/onboarding').body).toMatchObject({
      required: false,
      brand: { siteId: first.siteId },
    })
  })
})
