const verifiedModelNames: Readonly<Record<string, string>> = {
  doubao: '豆包',
  ernie: '文心',
  zhipu_qingyan: '智谱清言',
  qwen: '通义千问',
  tencent_yuanbao: '腾讯元宝',
  kimi: 'Kimi',
  deepseek: 'DeepSeek',
  // International model catalog and records return the lowercase engine code as displayName.
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  copilot: 'Copilot',
  gemini: 'Gemini',
  'google-ai-mode': 'Google AI Mode',
  'google-ai-overview': 'Google AI Overview',
}

/** Repair only verified catalog labels, never re-decode arbitrary response text. */
export function resolveModelName(
  engine: string | null | undefined,
  displayName?: string | null,
): string {
  const code = engine?.trim()
  if (!code) return '未知模型'
  const verified = verifiedModelNames[code.toLowerCase()]
  if (verified) return verified
  // Preserve readable ASCII catalog labels; unverified or damaged non-ASCII
  // names fall back to the stable engine identifier.
  const label = displayName?.trim()
  return label && /^[A-Za-z0-9][A-Za-z0-9 ._+:/()-]*$/.test(label) ? label : code
}
