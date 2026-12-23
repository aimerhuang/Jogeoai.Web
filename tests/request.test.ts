import axios, { AxiosError, AxiosHeaders, CanceledError } from 'axios'
import type { InternalAxiosRequestConfig } from 'axios'
import { describe, it, expect, vi } from 'vitest'
import {
  createApiClient,
  ApiError,
  TENANT_FROZEN_CODE,
  TENANT_FROZEN_MESSAGE,
  ADMIN_VIEW_MESSAGES,
  ADMIN_VIEW_NOT_AVAILABLE_CODE,
  ADMIN_VIEW_READ_ONLY_CODE,
  ADMIN_VIEW_SESSION_REQUIRED_CODE,
} from '../src/utils/request'

const response = (config: InternalAxiosRequestConfig, status: number, data: unknown) => ({
  config,
  status,
  data,
  statusText: '',
  headers: new AxiosHeaders(),
})
describe('真实 HTTP 契约', () => {
  it('前端同源服务断开时提示检查前端与 API，不误报为登录失效', async () => {
    const unauthorized = vi.fn()
    const client = createApiClient(
      axios.create({
        adapter: async () => {
          throw new AxiosError('Network Error', 'ERR_NETWORK')
        },
      }),
      { tenantId: () => 'a', key: () => 'a', unauthorized },
    )
    await expect(client.get('/sites')).rejects.toMatchObject({
      status: 0,
      message: '无法连接当前站点的 API，请确认前端服务与后端 API 均在运行后重试。',
    })
    expect(unauthorized).not.toHaveBeenCalled()
  })
  it.each([200, 201, 202, 204])('直接返回 %s 响应，无重复 data 解包', async (status) => {
    const data = status === 204 ? undefined : { siteId: 'site-a' }
    const client = createApiClient(
      axios.create({ adapter: async (config) => response(config, status, data) }),
    )
    expect(await client.post('/sites', { name: '品牌' })).toEqual(data)
  })
  it('按当前租户注入请求头，认证请求不带租户', async () => {
    const seen: InternalAxiosRequestConfig[] = []
    let tenant = 'a'
    const client = createApiClient(
      axios.create({
        adapter: async (config) => {
          seen.push(config)
          return response(config, 200, {})
        },
      }),
      { tenantId: () => tenant, key: () => tenant, unauthorized: vi.fn() },
    )
    await client.get('/sites')
    tenant = 'b'
    await client.get('/sites')
    await client.get('/auth/me', { skipTenant: true })
    expect(seen.map((config) => config.headers.get('X-Tenant-Id'))).toEqual(['a', 'b', undefined])
  })
  it('delete 发送 DELETE、注入租户头，204 解包为 undefined', async () => {
    const seen: InternalAxiosRequestConfig[] = []
    const client = createApiClient(
      axios.create({
        adapter: async (config) => {
          seen.push(config)
          return response(config, 204, undefined)
        },
      }),
      { tenantId: () => 'a', key: () => 'a', unauthorized: vi.fn() },
    )
    expect(await client.delete<void>('/sites/s/knowledge/items/i')).toBeUndefined()
    expect(
      seen.map((config) => [config.method, config.url, config.headers.get('X-Tenant-Id')]),
    ).toEqual([['delete', '/sites/s/knowledge/items/i', 'a']])
  })
  it('提取业务错误和 ASP.NET 字段校验错误', async () => {
    let data: unknown = { error: { code: 'VERSION_CONFLICT', message: '配置已更新' } }
    const client = createApiClient(
      axios.create({
        adapter: async (config) => {
          throw new AxiosError('bad request', '', config, undefined, response(config, 409, data))
        },
      }),
    )
    await expect(client.get('/sites')).rejects.toMatchObject({
      status: 409,
      code: 'VERSION_CONFLICT',
      message: '配置已更新',
    })
    data = { title: 'Validation', errors: { Email: ['邮箱不正确'] } }
    await expect(client.get('/sites')).rejects.toMatchObject({
      message: '邮箱不正确',
      fields: { Email: ['邮箱不正确'] },
    })
  })
  it('透传业务错误体的 details（PLAN_LIMIT_EXCEEDED），缺省为空对象', async () => {
    let data: unknown = {
      error: {
        code: 'PLAN_LIMIT_EXCEEDED',
        message: '当前套餐品牌数量已达上限。',
        details: { planCode: 'free_trial', limit: 'brands', limitValue: 1, currentValue: 1 },
      },
    }
    const client = createApiClient(
      axios.create({
        adapter: async (config) => {
          throw new AxiosError('conflict', '', config, undefined, response(config, 409, data))
        },
      }),
    )
    await expect(client.post('/onboarding/brands', {})).rejects.toMatchObject({
      status: 409,
      code: 'PLAN_LIMIT_EXCEEDED',
      details: { planCode: 'free_trial', limit: 'brands', limitValue: 1, currentValue: 1 },
    })
    data = { error: { code: 'VERSION_CONFLICT', message: '配置已更新' } }
    const failure = await client.post('/onboarding/brands', {}).catch((reason: unknown) => reason)
    expect(failure).toBeInstanceOf(ApiError)
    expect((failure as ApiError).details).toEqual({})
  })
  it('429 的 Retry-After 响应头换算成 retryAfterSeconds；没有该头时为 null', async () => {
    let headers: Record<string, string> = { 'Retry-After': '90' }
    const client = createApiClient(
      axios.create({
        adapter: async (config) => {
          throw new AxiosError('limited', '', config, undefined, {
            ...response(config, 429, { error: { code: 'RATE_LIMITED', message: '请求过于频繁' } }),
            headers: new AxiosHeaders(headers),
          })
        },
      }),
      { tenantId: () => '', key: () => '', unauthorized: vi.fn() },
    )
    await expect(client.post('/auth/password-reset/request', {})).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
      retryAfterSeconds: 90,
    })
    headers = {}
    await expect(client.post('/auth/password-reset/request', {})).rejects.toMatchObject({
      retryAfterSeconds: null,
    })
  })
  it('401 触发会话失效，错误密码不触发全局退出', async () => {
    const unauthorized = vi.fn()
    const client = createApiClient(
      axios.create({
        adapter: async (config) => {
          throw new AxiosError('unauthorized', '', config, undefined, response(config, 401, {}))
        },
      }),
      { tenantId: () => 'a', key: () => 'a', unauthorized },
    )
    await expect(client.get('/sites')).rejects.toBeInstanceOf(ApiError)
    expect(unauthorized).toHaveBeenCalledTimes(1)
    await expect(
      client.post('/auth/login', {}, { handleUnauthorized: false }),
    ).rejects.toBeInstanceOf(ApiError)
    expect(unauthorized).toHaveBeenCalledTimes(1)
  })
  it('旧上下文的 401 和取消请求不清理当前会话', async () => {
    let key = 'old'
    const unauthorized = vi.fn()
    const client = createApiClient(
      axios.create({
        adapter: async (config) => {
          key = 'new'
          throw new AxiosError('unauthorized', '', config, undefined, response(config, 401, {}))
        },
      }),
      { tenantId: () => '', key: () => key, unauthorized },
    )
    await expect(client.get('/sites')).rejects.toBeInstanceOf(ApiError)
    expect(unauthorized).not.toHaveBeenCalled()
    const cancelled = createApiClient(
      axios.create({
        adapter: async () => {
          throw new CanceledError()
        },
      }),
    )
    await expect(cancelled.get('/sites')).rejects.toBeInstanceOf(CanceledError)
  })
  it('403 TENANT_FROZEN 调用冻结钩子并带请求发出时的租户 ID，错误照常抛出且带固定文案', async () => {
    expect(TENANT_FROZEN_MESSAGE).toBe('团队已被冻结，暂时无法进行修改，请联系客服')
    let tenant = 'a'
    let data: unknown = { error: { code: 'TENANT_FROZEN', message: TENANT_FROZEN_MESSAGE } }
    const tenantFrozen = vi.fn()
    const unauthorized = vi.fn()
    const client = createApiClient(
      axios.create({
        adapter: async (config) => {
          // 请求途中用户切到了另一个团队：被标记的仍是发出请求时的团队。
          tenant = 'b'
          throw new AxiosError('forbidden', '', config, undefined, response(config, 403, data))
        },
      }),
      { tenantId: () => tenant, key: () => tenant, unauthorized, tenantFrozen },
    )
    await expect(client.post('/sites/s/prompts', {})).rejects.toMatchObject({
      status: 403,
      code: TENANT_FROZEN_CODE,
      message: TENANT_FROZEN_MESSAGE,
    })
    expect(tenantFrozen.mock.calls).toEqual([['a']])
    // 响应体没有文案时补上同一句，不落到通用的「当前账号没有访问权限。」。
    data = { error: { code: 'TENANT_FROZEN' } }
    const failure = await client.patch('/sites/s', {}).catch((reason: unknown) => reason)
    expect(failure).toBeInstanceOf(ApiError)
    expect(failure).toMatchObject({
      status: 403,
      code: 'TENANT_FROZEN',
      message: TENANT_FROZEN_MESSAGE,
    })
    expect(tenantFrozen.mock.calls).toEqual([['a'], ['b']])
    expect(unauthorized).not.toHaveBeenCalled()
  })
  it('没有冻结钩子时不报错；其他 403 和没有租户的请求不调用钩子', async () => {
    let data: unknown = { error: { code: 'TENANT_FROZEN', message: TENANT_FROZEN_MESSAGE } }
    const transport = axios.create({
      adapter: async (config) => {
        throw new AxiosError('forbidden', '', config, undefined, response(config, 403, data))
      },
    })
    // 手工构造的上下文可以不带钩子（钩子是可选的）。
    const bare = createApiClient(transport, {
      tenantId: () => 'a',
      key: () => 'a',
      unauthorized: vi.fn(),
    })
    await expect(bare.post('/sites/s/prompts', {})).rejects.toMatchObject({
      status: 403,
      code: 'TENANT_FROZEN',
      message: TENANT_FROZEN_MESSAGE,
    })
    const tenantFrozen = vi.fn()
    let tenant = ''
    const client = createApiClient(transport, {
      tenantId: () => tenant,
      key: () => 'a',
      unauthorized: vi.fn(),
      tenantFrozen,
    })
    // 发出请求时没有团队：没有可标记的对象。
    await expect(client.post('/sites/s/prompts', {})).rejects.toMatchObject({
      code: 'TENANT_FROZEN',
    })
    tenant = 'a'
    data = { error: { code: 'ADMIN_REQUIRED', message: '需要系统管理员权限。' } }
    await expect(client.get('/admin/tenants')).rejects.toMatchObject({
      status: 403,
      code: 'ADMIN_REQUIRED',
      message: '需要系统管理员权限。',
    })
    data = {}
    await expect(client.get('/sites')).rejects.toMatchObject({
      status: 403,
      code: 'HTTP_403',
      message: '当前账号没有访问权限。',
    })
    expect(tenantFrozen).not.toHaveBeenCalled()
  })
})

describe('系统管理员只读视角', () => {
  const failing = (status: number, data: () => unknown, seen?: InternalAxiosRequestConfig[]) =>
    axios.create({
      adapter: async (config) => {
        seen?.push(config)
        throw new AxiosError('failed', '', config, undefined, response(config, status, data()))
      },
    })
  it('只读视角只发 X-Admin-View-Tenant-Id，不发 X-Tenant-Id；skipTenant 时两个都不发', async () => {
    const seen: InternalAxiosRequestConfig[] = []
    let view = 'tenant-x'
    const client = createApiClient(
      axios.create({
        adapter: async (config) => {
          seen.push(config)
          return response(config, 200, {})
        },
      }),
      {
        tenantId: () => 'own',
        adminViewTenantId: () => view,
        key: () => view,
        unauthorized: vi.fn(),
      },
    )
    await client.get('/sites')
    await client.get('/auth/me', { skipTenant: true })
    await client.post('/admin/view-sessions', {}, { skipTenant: true })
    view = ''
    await client.get('/sites')
    expect(
      seen.map((config) => [
        config.headers.get('X-Admin-View-Tenant-Id'),
        config.headers.get('X-Tenant-Id'),
      ]),
    ).toEqual([
      ['tenant-x', undefined],
      [undefined, undefined],
      [undefined, undefined],
      [undefined, 'own'],
    ])
  })
  it('三个只读码换成固定文案（不采用响应文案），错误照常抛出', async () => {
    expect(ADMIN_VIEW_MESSAGES).toEqual({
      ADMIN_VIEW_SESSION_REQUIRED: '只读视角已到期，请续期后继续。',
      ADMIN_VIEW_READ_ONLY: '当前是只读管理员视角，不能进行修改。',
      ADMIN_VIEW_NOT_AVAILABLE: '只读管理员视角暂不提供这项内容。',
    })
    let data: unknown
    const client = createApiClient(
      failing(403, () => data),
      { tenantId: () => '', adminViewTenantId: () => 't', key: () => 'k', unauthorized: vi.fn() },
    )
    for (const code of [
      ADMIN_VIEW_SESSION_REQUIRED_CODE,
      ADMIN_VIEW_READ_ONLY_CODE,
      ADMIN_VIEW_NOT_AVAILABLE_CODE,
    ]) {
      data = { error: { code, message: '后端文案' } }
      await expect(client.post('/sites/s/prompts', {})).rejects.toMatchObject({
        status: 403,
        code,
        message: ADMIN_VIEW_MESSAGES[code],
      })
      // 响应体没有文案时同样是这句。
      data = { error: { code } }
      const failure = await client.get('/credits').catch((reason: unknown) => reason)
      expect(failure).toBeInstanceOf(ApiError)
      expect((failure as ApiError).message).toBe(ADMIN_VIEW_MESSAGES[code])
    }
  })
  it('ADMIN_VIEW_SESSION_REQUIRED 调用到期回调并带发出时的目标租户；上下文变了不调', async () => {
    let view = 'tenant-x'
    let key = 'k1'
    let changeKey = false
    const adminViewSessionRequired = vi.fn()
    const client = createApiClient(
      axios.create({
        adapter: async (config) => {
          // 请求途中切换了目标（或续期）：用的是发出时的租户。
          view = 'tenant-y'
          if (changeKey) key = 'k2'
          throw new AxiosError(
            'forbidden',
            '',
            config,
            undefined,
            response(config, 403, { error: { code: ADMIN_VIEW_SESSION_REQUIRED_CODE } }),
          )
        },
      }),
      {
        tenantId: () => '',
        adminViewTenantId: () => view,
        key: () => key,
        unauthorized: vi.fn(),
        adminViewSessionRequired,
      },
    )
    await expect(client.get('/sites')).rejects.toMatchObject({
      code: ADMIN_VIEW_SESSION_REQUIRED_CODE,
    })
    expect(adminViewSessionRequired.mock.calls).toEqual([['tenant-x']])
    // 续期前发出的请求迟到的 403：key 已变，不再弹出对话框。
    changeKey = true
    await expect(client.get('/sites')).rejects.toMatchObject({
      code: ADMIN_VIEW_SESSION_REQUIRED_CODE,
    })
    expect(adminViewSessionRequired).toHaveBeenCalledTimes(1)
  })
  it('ADMIN_REQUIRED、TENANT_NOT_FOUND、ADMIN_VIEW_SCHEMA_NOT_MIGRATED 只在带只读头时调用「无法继续」回调', async () => {
    let code = 'ADMIN_REQUIRED'
    let view = 'tenant-x'
    const adminViewUnavailable = vi.fn()
    const adminViewSessionRequired = vi.fn()
    const client = createApiClient(
      failing(403, () => ({ error: { code: 'ADMIN_REQUIRED', message: '原文案' } })),
      {
        tenantId: () => 'own',
        adminViewTenantId: () => view,
        key: () => 'k',
        unauthorized: vi.fn(),
        adminViewUnavailable,
        adminViewSessionRequired,
      },
    )
    const cases: [number, string][] = [
      [403, 'ADMIN_REQUIRED'],
      [404, 'TENANT_NOT_FOUND'],
      [503, 'ADMIN_VIEW_SCHEMA_NOT_MIGRATED'],
    ]
    for (const [nextStatus, nextCode] of cases) {
      code = nextCode
      const transport = failing(nextStatus, () => ({ error: { code, message: '原文案' } }))
      const each = createApiClient(transport, {
        tenantId: () => 'own',
        adminViewTenantId: () => view,
        key: () => 'k',
        unauthorized: vi.fn(),
        adminViewUnavailable,
        adminViewSessionRequired,
      })
      // 文案不改。
      await expect(each.get('/sites')).rejects.toMatchObject({
        status: nextStatus,
        code: nextCode,
        message: '原文案',
      })
      // skipTenant 的请求（没带只读头）不调用。
      await expect(each.get('/auth/me', { skipTenant: true })).rejects.toMatchObject({
        code: nextCode,
      })
    }
    expect(adminViewUnavailable.mock.calls).toEqual([
      ['tenant-x', 'ADMIN_REQUIRED'],
      ['tenant-x', 'TENANT_NOT_FOUND'],
      ['tenant-x', 'ADMIN_VIEW_SCHEMA_NOT_MIGRATED'],
    ])
    // 不在只读视角：同样的错误不调用。
    view = ''
    await expect(client.get('/admin/tenants')).rejects.toMatchObject({ code: 'ADMIN_REQUIRED' })
    expect(adminViewUnavailable).toHaveBeenCalledTimes(3)
    // 状态码与错误码要同时匹配：404 ADMIN_REQUIRED 之类的组合不算。
    view = 'tenant-x'
    const mismatch = createApiClient(
      failing(404, () => ({ error: { code: 'ADMIN_REQUIRED' } })),
      {
        tenantId: () => '',
        adminViewTenantId: () => view,
        key: () => 'k',
        unauthorized: vi.fn(),
        adminViewUnavailable,
      },
    )
    await expect(mismatch.get('/sites')).rejects.toMatchObject({ status: 404 })
    expect(adminViewUnavailable).toHaveBeenCalledTimes(3)
    expect(adminViewSessionRequired).not.toHaveBeenCalled()
  })
  it('只读视角下不调用冻结回调；没有配置新回调时不报错', async () => {
    const tenantFrozen = vi.fn()
    const client = createApiClient(
      failing(403, () => ({ error: { code: TENANT_FROZEN_CODE } })),
      {
        tenantId: () => 'own',
        adminViewTenantId: () => 'tenant-x',
        key: () => 'k',
        unauthorized: vi.fn(),
        tenantFrozen,
      },
    )
    await expect(client.post('/sites/s/prompts', {})).rejects.toMatchObject({
      code: TENANT_FROZEN_CODE,
      message: TENANT_FROZEN_MESSAGE,
    })
    expect(tenantFrozen).not.toHaveBeenCalled()
    for (const code of [ADMIN_VIEW_SESSION_REQUIRED_CODE, 'ADMIN_REQUIRED']) {
      const bare = createApiClient(
        failing(403, () => ({ error: { code } })),
        {
          tenantId: () => '',
          adminViewTenantId: () => 'tenant-x',
          key: () => 'k',
          unauthorized: vi.fn(),
        },
      )
      await expect(bare.get('/sites')).rejects.toMatchObject({ code })
    }
  })
})
