import type { PlatformRoute, RouteChannel } from '@/api/platformRoutes'

/** 父 PRD 5.1 的初始主备设置：文心一言没有备用（App 入口停用），其余渠道都可用。每次返回新对象。 */
export function initialRoutes(): PlatformRoute[] {
  const rows: [string, string, RouteChannel, RouteChannel | null][] = [
    ['doubao', '豆包', 'app', 'web'],
    ['deepseek', 'DeepSeek', 'app', 'web'],
    ['qwen', '千问', 'web', 'app'],
    ['zhipu_qingyan', '智谱清言', 'app', 'web'],
    ['kimi', 'Kimi', 'web', 'app'],
    ['tencent_yuanbao', '腾讯元宝', 'app', 'web'],
    ['ernie', '文心一言', 'web', null],
  ]
  return rows.map(([platformKey, displayName, primaryChannel, backupChannel]) => ({
    platformKey,
    displayName,
    version: 1,
    trial: primaryChannel === 'app',
    primaryChannel,
    backupChannel,
    changedAt: '2026-12-23T08:00:00Z',
    changedBy: null,
    channels: (['app', 'web'] as const).map((channel) => {
      const closed = platformKey === 'ernie' && channel === 'app'
      return {
        channel,
        available: !closed,
        unavailableReason: closed ? ('entry_disabled' as const) : null,
        unavailableDetail: closed ? 'APP_CONTENT_UNREADABLE' : null,
        accounts: closed ? 0 : 2,
      }
    }),
  }))
}
