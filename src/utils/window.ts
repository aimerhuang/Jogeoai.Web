export interface CitationWindow {
  from: string
  to: string
  days: number
  timeZone?: string
}

export function createCitationWindow(
  days: number,
  timeZone?: string,
  now = new Date(),
): CitationWindow {
  return {
    from: new Date(now.getTime() - days * 86400000).toISOString(),
    to: now.toISOString(),
    days,
    timeZone,
  }
}
