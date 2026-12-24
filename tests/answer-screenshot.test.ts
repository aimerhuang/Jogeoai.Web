import axios, { AxiosError, AxiosHeaders } from 'axios'
import type { InternalAxiosRequestConfig } from 'axios'
import { createSSRApp, effectScope, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { monitoringApi, SCREENSHOT_TIMEOUT_MS } from '@/api/answer'
import { ApiError, createApiClient } from '@/utils/request'
import AnswerScreenshot from '@/views/ModelAnswer/components/AnswerScreenshot.vue'
import {
  createScreenshotLoader,
  screenshotDimensions,
  screenshotDisplay,
  screenshotErrorText,
  screenshotImageClass,
  SCREENSHOT_NOT_IMAGE_MESSAGE,
  type ScreenshotView,
} from '@/views/ModelAnswer/screenshot'
import { ANSWER_SNAPSHOT, answerDetail, answerScreenshot } from './answer-records-fixture.mjs'
import { deferred } from './fixtures'

// 回答详情的长截图存证：三种状态的渲染、Blob URL 回收与在途请求取消、读图失败文案，
// 以及请求库对 Blob 错误体的解析和预览夹具的截图数据。

const mocks = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/utils/request', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/request')>()
  return { ...actual, default: { ...actual.default, get: mocks.get } }
})

beforeEach(() => {
  mocks.get.mockReset()
})

const stored = (patch: Partial<ScreenshotView> = {}): ScreenshotView => ({
  status: 'stored',
  contentType: 'image/png',
  byteSize: 3_565_158,
  width: 1080,
  height: 29800,
  storedAt: '2026-12-16T02:00:00Z',
  url: '/api/v1/sites/s/monitoring/records/c/screenshot',
  ...patch,
})
const empty = (status: ScreenshotView['status']): ScreenshotView => ({
  status,
  contentType: null,
  byteSize: null,
  width: null,
  height: null,
  storedAt: null,
  url: null,
})

describe('截图状态与尺寸', () => {
  it('只在采集成功时显示：stored 与 pending 各自显示，none / null / 缺失 / 未知值不显示', () => {
    expect(screenshotDisplay({ status: 'succeeded', screenshot: stored() })).toBe('stored')
    expect(screenshotDisplay({ status: 'succeeded', screenshot: empty('pending') })).toBe('pending')
    expect(screenshotDisplay({ status: 'succeeded', screenshot: empty('none') })).toBeNull()
    expect(screenshotDisplay({ status: 'succeeded', screenshot: null })).toBeNull()
    expect(screenshotDisplay({ status: 'succeeded' })).toBeNull()
    expect(
      screenshotDisplay({
        status: 'succeeded',
        screenshot: { ...stored(), status: 'archived' as ScreenshotView['status'] },
      }),
    ).toBeNull()
    for (const status of ['failed', 'running', 'queued'])
      expect(screenshotDisplay({ status, screenshot: stored() }), status).toBeNull()
  })

  it('尺寸只取正整数，缺失或非法为 null', () => {
    expect(screenshotDimensions(stored({ width: '1080', height: '29800' }))).toEqual({
      width: 1080,
      height: 29800,
    })
    expect(screenshotDimensions(stored({ width: null }))).toBeNull()
    expect(screenshotDimensions(stored({ height: 0 }))).toBeNull()
    expect(screenshotDimensions(null)).toBeNull()
  })

  it('适应宽度只缩小不放大（窄长图不被拉宽），原始尺寸不受容器宽度限制', () => {
    const fit = screenshotImageClass(false).split(' ')
    expect(fit).toContain('max-w-full')
    expect(fit).not.toContain('w-full')
    expect(screenshotImageClass(true).split(' ')).toEqual(['max-w-none'])
  })

  it('读图失败：404、503 用固定文案，其余用请求库文案', () => {
    expect(screenshotErrorText(new ApiError('截图不存在。', 404, 'RESOURCE_NOT_FOUND'))).toBe(
      '截图不存在或无权访问',
    )
    expect(screenshotErrorText(new ApiError('x', 503, 'APP_SCREENSHOT_SCHEMA_NOT_MIGRATED'))).toBe(
      '截图服务暂不可用',
    )
    expect(screenshotErrorText(new ApiError('当前账号没有访问权限。', 403, 'FORBIDDEN'))).toBe(
      '当前账号没有访问权限。',
    )
    expect(
      screenshotErrorText(
        new ApiError('只读视角已到期，请续期后继续。', 403, 'ADMIN_VIEW_SESSION_REQUIRED'),
      ),
    ).toBe('只读视角已到期，请续期后继续。')
    expect(screenshotErrorText('boom')).toBe('操作失败，请重试。')
  })
})

describe('加载原图', () => {
  const image = () => new Blob(['png'], { type: 'image/png' })
  function setup(fetch: (signal: AbortSignal) => Promise<Blob>) {
    const created: string[] = []
    const revoked: string[] = []
    let next = 0
    const scope = effectScope()
    const loader = scope.run(() =>
      createScreenshotLoader({
        fetch,
        createUrl: () => {
          const url = `blob:fixture-${++next}`
          created.push(url)
          return url
        },
        revokeUrl: (url) => revoked.push(url),
      }),
    )!
    return { loader, created, revoked, scope }
  }

  it('创建时不请求；load() 后显示 Blob URL，重复 load() 不再请求', async () => {
    const fetch = vi.fn(async () => image())
    const { loader, created } = setup(fetch)
    expect(fetch).not.toHaveBeenCalled()
    expect(loader.state.value).toEqual({ phase: 'idle' })
    const pending = loader.load()
    expect(loader.state.value).toEqual({ phase: 'loading' })
    await pending
    expect(loader.state.value).toEqual({ phase: 'loaded', url: 'blob:fixture-1' })
    await loader.load()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(created).toEqual(['blob:fixture-1'])
  })

  it('reset() 回收 Blob URL；作用域销毁（组件卸载）同样回收', async () => {
    const { loader, revoked, scope } = setup(async () => image())
    await loader.load()
    loader.reset()
    expect(revoked).toEqual(['blob:fixture-1'])
    expect(loader.state.value).toEqual({ phase: 'idle' })
    await loader.load()
    scope.stop()
    expect(revoked).toEqual(['blob:fixture-1', 'blob:fixture-2'])
  })

  it('在途时 reset()（换回答）取消请求，迟到的响应不生成 Blob URL、不改状态', async () => {
    const gate = deferred<Blob>()
    let signal: AbortSignal | undefined
    const { loader, created } = setup((received) => {
      signal = received
      return gate.promise
    })
    const pending = loader.load()
    loader.reset()
    expect(signal?.aborted).toBe(true)
    gate.resolve(image())
    await pending
    expect(created).toEqual([])
    expect(loader.state.value).toEqual({ phase: 'idle' })
  })

  it('卸载时取消在途请求；取消导致的失败不显示错误', async () => {
    let signal: AbortSignal | undefined
    const { loader, scope } = setup(
      (received) =>
        new Promise<Blob>((_, reject) => {
          signal = received
          received.addEventListener('abort', () => reject(new axios.CanceledError()))
        }),
    )
    const pending = loader.load()
    scope.stop()
    await pending
    expect(signal?.aborted).toBe(true)
    expect(loader.state.value).toEqual({ phase: 'idle' })
  })

  it('失败显示文案，重试再次请求', async () => {
    const fetch = vi
      .fn<(signal: AbortSignal) => Promise<Blob>>()
      .mockRejectedValueOnce(new ApiError('x', 503, 'APP_SCREENSHOT_SCHEMA_NOT_MIGRATED'))
      .mockResolvedValueOnce(image())
    const { loader } = setup(fetch)
    await loader.load()
    expect(loader.state.value).toEqual({ phase: 'error', message: '截图服务暂不可用' })
    await loader.load()
    expect(loader.state.value).toEqual({ phase: 'loaded', url: 'blob:fixture-1' })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('响应不是图片（如网关错页）时不显示', async () => {
    const { loader, created } = setup(async () => new Blob(['<html>'], { type: 'text/html' }))
    await loader.load()
    expect(loader.state.value).toEqual({ phase: 'error', message: SCREENSHOT_NOT_IMAGE_MESSAGE })
    expect(created).toEqual([])
  })
})

describe('读图接口', () => {
  it('经请求库以 Blob 读取，路径由 siteId + checkId 拼出并编码，带取消信号与放宽的超时', async () => {
    const blob = new Blob(['png'], { type: 'image/png' })
    mocks.get.mockResolvedValue(blob)
    const signal = new AbortController().signal
    expect(await monitoringApi.recordScreenshot('site/1', 'chk 1', signal)).toBe(blob)
    expect(mocks.get).toHaveBeenCalledWith(
      '/sites/site%2F1/monitoring/records/chk%201/screenshot',
      { responseType: 'blob', signal, timeout: SCREENSHOT_TIMEOUT_MS },
    )
  })

  it('Blob 形式的 JSON 错误体按业务错误解析；只读视角的码照常识别', async () => {
    let status = 404
    let data: Blob = new Blob(
      [JSON.stringify({ error: { code: 'RESOURCE_NOT_FOUND', message: '截图不存在。' } })],
      {
        type: 'application/json; charset=utf-8',
      },
    )
    const sessionRequired = vi.fn()
    const client = createApiClient(
      axios.create({
        adapter: async (config: InternalAxiosRequestConfig) => {
          throw new AxiosError('failed', '', config, undefined, {
            config,
            status,
            data,
            statusText: '',
            headers: new AxiosHeaders(),
          })
        },
      }),
      {
        tenantId: () => '',
        adminViewTenantId: () => 'tenant-x',
        key: () => 'k',
        unauthorized: vi.fn(),
        adminViewSessionRequired: sessionRequired,
      },
    )
    await expect(client.get('/x', { responseType: 'blob' })).rejects.toMatchObject({
      status: 404,
      code: 'RESOURCE_NOT_FOUND',
      message: '截图不存在。',
    })
    status = 403
    data = new Blob([JSON.stringify({ error: { code: 'ADMIN_VIEW_SESSION_REQUIRED' } })], {
      type: 'application/json',
    })
    await expect(client.get('/x', { responseType: 'blob' })).rejects.toMatchObject({
      code: 'ADMIN_VIEW_SESSION_REQUIRED',
      message: '只读视角已到期，请续期后继续。',
    })
    expect(sessionRequired).toHaveBeenCalledWith('tenant-x')
    // 不是 JSON 的错误体按状态码给通用文案。
    status = 503
    data = new Blob(['<html>bad gateway</html>'], { type: 'text/html' })
    await expect(client.get('/x', { responseType: 'blob' })).rejects.toMatchObject({
      status: 503,
      code: 'HTTP_503',
    })
  })
})

describe('详情区渲染', () => {
  async function render(props: { status: string; screenshot?: ScreenshotView | null }) {
    const app = createSSRApp({
      render: () => h(AnswerScreenshot, { siteId: 'site-a', checkId: 'chk-1', ...props }),
    })
    return renderToString(app)
  }

  it('stored：不用点击就显示截图区块与加载状态（挂载后读取原图）', async () => {
    const html = await render({ status: 'succeeded', screenshot: stored() })
    expect(html).toContain('回答截图')
    expect(html).toContain('正在加载截图…')
    expect(html).not.toContain('查看长截图')
    expect(html).not.toContain('截图上传中或未上传')
  })

  it('pending：只显示一行说明', async () => {
    const html = await render({ status: 'succeeded', screenshot: empty('pending') })
    expect(html).toContain('截图上传中或未上传')
    expect(html).not.toContain('回答截图')
  })

  it('none、null、缺失或采集未成功：不渲染任何内容', async () => {
    for (const props of [
      { status: 'succeeded', screenshot: empty('none') },
      { status: 'succeeded', screenshot: null },
      { status: 'succeeded' },
      { status: 'failed', screenshot: stored() },
      { status: 'failed', screenshot: empty('pending') },
    ]) {
      const html = await render(props)
      expect(html.replace(/<!--[\s\S]*?-->/g, ''), JSON.stringify(props)).toBe('')
    }
    expect(mocks.get).not.toHaveBeenCalled()
  })
})

describe('预览夹具', () => {
  type Detail = { checkId: string; screenshot: ScreenshotView | null }
  const detail = (checkId: string) =>
    answerDetail<Detail>(checkId, new URLSearchParams({ snapshotToken: ANSWER_SNAPSHOT })).body
  const pngSize = (bytes: Buffer) => ({
    signature: bytes.subarray(0, 8).toString('hex'),
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  })

  it('依次为 stored、stored（窄长图）、pending、none、stored（读图 404），没有存证能力的回答为 null', () => {
    expect(
      ['chk-app-01', 'chk-app-02', 'chk-app-03', 'chk-app-04', 'chk-app-05', 'chk-app-06'].map(
        (id) => detail(id).screenshot?.status,
      ),
    ).toEqual(['stored', 'stored', 'pending', 'none', 'stored', 'none'])
    expect(detail('chk-app-03').screenshot).toEqual(empty('pending'))
    expect(detail('chk-app-04').screenshot).toEqual(empty('none'))
    const first = detail('chk-app-01')
    expect(first.screenshot).toMatchObject({
      contentType: 'image/png',
      width: 1080,
      height: 2400,
      url: '/api/v1/sites/brand-a/monitoring/records/chk-app-01/screenshot',
    })
    expect(detail('chk-app-02').screenshot).toMatchObject({ width: 360, height: 29800 })
    const none = detail('chk-doubao-first').screenshot
    expect(none).toBeNull()
    expect(screenshotDisplay({ status: 'succeeded', screenshot: none })).toBeNull()
  })

  it('读图返回程序生成的 PNG：尺寸、字节数与详情一致，带 ETag，If-None-Match 相同时 304', () => {
    for (const id of ['chk-app-01', 'chk-app-02']) {
      const view = detail(id).screenshot!
      const result = answerScreenshot(id)
      expect(result.status).toBe(200)
      const bytes = result.body as Buffer
      expect(pngSize(bytes)).toEqual({
        signature: '89504e470d0a1a0a',
        width: view.width,
        height: view.height,
      })
      expect(bytes.length).toBe(view.byteSize)
      expect(result.headers).toMatchObject({
        'Content-Type': 'image/png',
        'X-Content-Type-Options': 'nosniff',
      })
      expect(answerScreenshot(id, result.headers!.ETag).status).toBe(304)
    }
    // 窄长图在后端高度上限（30000）以内。
    expect(Number(detail('chk-app-02').screenshot!.height)).toBeLessThanOrEqual(30000)
  })

  it('pending、none、存证文件读不到、没有存证能力与不存在的回答读图 404', () => {
    for (const id of ['chk-app-03', 'chk-app-04', 'chk-app-05', 'chk-doubao-first', 'missing'])
      expect(answerScreenshot(id), id).toMatchObject({
        status: 404,
        body: { error: { code: 'RESOURCE_NOT_FOUND' } },
      })
  })
})
