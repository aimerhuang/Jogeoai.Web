import type { components } from './generated/api'
export type { components, paths } from './generated/api'
export type Schema<K extends keyof components['schemas']> = components['schemas'][K]
export type User = Schema<'AuthUserView'>
export type Brand = Schema<'BrandView'>
export type LoginRequest = Schema<'LoginRequest'>
export type RegisterRequest = Schema<'RegisterRequest'>
export interface CursorParams {
  cursor?: string
  limit?: number
}
export interface CursorPage<T> {
  items: T[]
  nextCursor: string | null
}
