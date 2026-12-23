import type { Schema } from '@/types'
import request from '@/utils/request'

const path = '/public/visibility-checks'
const options = { skipTenant: true, handleUnauthorized: false }
const reportPath = (token: string) => `${path}/${encodeURIComponent(token)}`

export const freeCheckApi = {
  availability: (signal?: AbortSignal) =>
    request.get<Schema<'FreeCheckAvailability'>>(`${path}/availability`, { ...options, signal }),
  create: (input: Schema<'FreeCheckRequest'>) =>
    request.post<Schema<'FreeCheckCreated'>>(path, input, options),
  get: (token: string, signal?: AbortSignal) =>
    request.get<Schema<'FreeCheckResult'>>(reportPath(token), { ...options, signal }),
  claim: (token: string, signal?: AbortSignal) =>
    request.post<void>(`${reportPath(token)}/claim`, undefined, { ...options, signal }),
}
