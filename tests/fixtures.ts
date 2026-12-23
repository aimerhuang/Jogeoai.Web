import type { User, Brand } from '../src/types'
export const userFixture: User = {
  userId: 'user-a',
  email: 'qa@example.test',
  displayName: '框架测试',
  status: 'active',
  memberships: [
    { tenantId: 'tenant-a', tenantName: '测试团队 A', role: 'owner', status: 'active' },
    { tenantId: 'tenant-b', tenantName: '测试团队 B', role: 'member', status: 'active' },
  ],
}
export const brandFixture = (siteId: string, name = siteId): Brand => ({
  siteId,
  name,
  primaryDomain: `${siteId}.example.test`,
  aliases: [],
  additionalDomains: [],
  defaultCountry: 'CN',
  defaultLocale: 'zh-CN',
  timeZone: 'Asia/Shanghai',
  status: 'active',
  subjectConfigVersion: 1,
  targetConfigVersion: 1,
  createdAt: '2026-09-29T00:00:00Z',
  updatedAt: '2026-09-29T00:00:00Z',
})
export function storageFixture() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value)
    },
    removeItem: (key: string) => {
      values.delete(key)
    },
    clear: () => values.clear(),
  }
}
export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
