/**
 * Curated OpenAI-compatible provider presets — hosted API-key services and
 * keyless local runtimes. Presets carry only the display name, service root,
 * docs link, and headers the endpoint requires: no model catalogs — model ids
 * come from the endpoint's `/models` probe at connection time.
 *
 * `kind` decides whether the connection form shows an editable base URL:
 * cloud presets own their URL, local servers and Custom expose it. Provider
 * variants with a different service root get their own row, so choosing a
 * region or service never starts with an endpoint edit.
 */
/**
 * A request header a preset's endpoint requires. `literal` is fixed text;
 * `run-session` materializes the per-run session id main generates, so the
 * endpoint can pin routing and prompt caching to one conversation (OpenCode
 * Go's `x-opencode-session`).
 */
export type PresetHeaderValue = { kind: 'literal'; text: string } | { kind: 'run-session' }

export interface PresetRequestHeader {
  /** HTTP header names are case-insensitive; matching follows that rule. */
  name: string
  value: PresetHeaderValue
}

export interface ProviderPreset {
  id: string
  name: string
  baseUrl: string
  docsUrl: string
  kind: 'cloud' | 'local' | 'custom'
  /**
   * Headers the endpoint requires on inference calls. Main adds these to each
   * request unless the connection already sets the same header itself.
   */
  requestHeaders?: readonly PresetRequestHeader[]
}

/** Majors first, gateways after, local runtimes last, Custom at the end. */
export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    docsUrl: 'https://platform.openai.com/docs/api-reference',
    kind: 'cloud'
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    docsUrl: 'https://platform.claude.com/docs/en/cli-sdks-libraries/libraries/openai-sdk',
    kind: 'cloud'
  },
  {
    id: 'google',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    docsUrl: 'https://ai.google.dev/gemini-api/docs/openai',
    kind: 'cloud'
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    docsUrl: 'https://api-docs.deepseek.com/',
    kind: 'cloud'
  },
  {
    id: 'glm',
    name: 'GLM (Zhipu)',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    docsUrl: 'https://docs.bigmodel.cn/',
    kind: 'cloud'
  },
  {
    id: 'zai',
    name: 'GLM (Z.AI)',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    docsUrl: 'https://docs.z.ai/',
    kind: 'cloud'
  },
  {
    id: 'qwen',
    name: 'Qwen (China)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    docsUrl:
      'https://help.aliyun.com/zh/model-studio/developer-reference/compatibility-of-openai-with-dashscope',
    kind: 'cloud'
  },
  {
    id: 'qwen-intl',
    name: 'Qwen (International)',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    docsUrl:
      'https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope',
    kind: 'cloud'
  },
  {
    id: 'kimi',
    name: 'Kimi (China)',
    baseUrl: 'https://api.moonshot.cn/v1',
    docsUrl: 'https://platform.moonshot.cn/docs/',
    kind: 'cloud'
  },
  {
    id: 'kimi-intl',
    name: 'Kimi (International)',
    baseUrl: 'https://api.moonshot.ai/v1',
    docsUrl: 'https://platform.moonshot.ai/docs/',
    kind: 'cloud'
  },
  {
    id: 'mistral',
    name: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    docsUrl: 'https://docs.mistral.ai/api/',
    kind: 'cloud'
  },
  {
    id: 'xai',
    name: 'xAI',
    baseUrl: 'https://api.x.ai/v1',
    docsUrl: 'https://docs.x.ai/docs/overview',
    kind: 'cloud'
  },
  {
    id: 'cohere',
    name: 'Cohere',
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    docsUrl: 'https://docs.cohere.com/docs/compatibility-api',
    kind: 'cloud'
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    docsUrl: 'https://openrouter.ai/docs',
    kind: 'cloud'
  },
  {
    id: 'opencode-go',
    name: 'opencode Go',
    baseUrl: 'https://opencode.ai/inference/go/openai/v1',
    docsUrl: 'https://opencode.ai/docs/console/go',
    kind: 'cloud',
    // Go rejects inference without this header ("MissingSessionID"), so every
    // run sends its own stable id; no connection setup is needed.
    requestHeaders: [{ name: 'x-opencode-session', value: { kind: 'run-session' } }]
  },
  {
    id: 'opencode',
    name: 'opencode Console',
    baseUrl: 'https://opencode.ai/inference/openai/v1',
    docsUrl: 'https://opencode.ai/docs/console/models',
    kind: 'cloud'
  },
  {
    id: 'siliconflow',
    name: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    docsUrl: 'https://docs.siliconflow.cn/',
    kind: 'cloud'
  },
  {
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    docsUrl: 'https://console.groq.com/docs/openai',
    kind: 'cloud'
  },
  {
    id: 'fireworks',
    name: 'Fireworks',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    docsUrl: 'https://docs.fireworks.ai/tools-sdks/openai-compatibility',
    kind: 'cloud'
  },
  {
    id: 'deepinfra',
    name: 'DeepInfra',
    baseUrl: 'https://api.deepinfra.com/v1/openai',
    docsUrl: 'https://deepinfra.com/docs/openai_api',
    kind: 'cloud'
  },
  {
    id: 'together',
    name: 'Together',
    baseUrl: 'https://api.together.xyz/v1',
    docsUrl: 'https://docs.together.ai/docs/openai-api-compatibility',
    kind: 'cloud'
  },
  {
    id: 'cerebras',
    name: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    docsUrl: 'https://inference-docs.cerebras.ai/api-reference',
    kind: 'cloud'
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    docsUrl: 'https://docs.api.nvidia.com/',
    kind: 'cloud'
  },
  {
    id: 'novita',
    name: 'Novita',
    baseUrl: 'https://api.novita.ai/openai/v1',
    docsUrl: 'https://novita.ai/docs/api-reference/model-apis-llm',
    kind: 'cloud'
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    baseUrl: 'https://api.minimax.io/v1',
    docsUrl: 'https://platform.minimax.io/docs',
    kind: 'cloud'
  },
  {
    id: 'sambanova',
    name: 'SambaNova',
    baseUrl: 'https://api.sambanova.ai/v1',
    docsUrl: 'https://docs.sambanova.ai/cloud/docs/get-started/overview',
    kind: 'cloud'
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    baseUrl: 'https://router.huggingface.co/v1',
    docsUrl: 'https://huggingface.co/docs/inference-providers/index',
    kind: 'cloud'
  },
  {
    id: 'upstage',
    name: 'Upstage',
    baseUrl: 'https://api.upstage.ai/v1',
    docsUrl: 'https://developers.upstage.ai/docs/apis/chat',
    kind: 'cloud'
  },
  {
    id: 'ollama',
    name: 'Ollama',
    baseUrl: 'http://localhost:11434/v1',
    docsUrl: 'https://docs.ollama.com/api/openai-compatibility',
    kind: 'local'
  },
  {
    id: 'lmstudio',
    name: 'LM Studio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    docsUrl: 'https://lmstudio.ai/docs/app/api/endpoints/openai',
    kind: 'local'
  },
  {
    id: 'llama-cpp',
    name: 'llama.cpp',
    baseUrl: 'http://localhost:8080/v1',
    docsUrl: 'https://ai-sdk.dev/providers/community-providers/llama-cpp',
    kind: 'local'
  },
  {
    id: 'vllm',
    name: 'vLLM',
    baseUrl: 'http://localhost:8000/v1',
    docsUrl: 'https://docs.vllm.ai/en/latest/serving/openai_compatible_server.html',
    kind: 'local'
  },
  {
    id: 'custom',
    name: 'Custom',
    baseUrl: '',
    docsUrl: '',
    kind: 'custom'
  }
]

export function presetById(id: string): ProviderPreset | undefined {
  return PROVIDER_PRESETS.find((preset) => preset.id === id)
}

/**
 * The form and the summaries ask one question of a row: does it own its URL?
 * Cloud presets hide the base URL; Custom, local, and unknown rows expose it.
 */
export function presetExposesBaseUrl(preset: ProviderPreset | null | undefined): boolean {
  return preset === null || preset === undefined || preset.kind !== 'cloud'
}

/** Comparison key for deriving a preset row from a stored base URL. */
export function presetUrlKey(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '').toLowerCase()
}

/**
 * `/models` may live at the service root or under `/v1`, and the probe resolves
 * either direction. Preset identity follows the same pair: an exact URL wins,
 * then a terminal `/v1` is treated as the versioned form of the same root.
 */
function presetServiceKey(baseUrl: string): string {
  return presetUrlKey(baseUrl).replace(/\/v1$/u, '')
}

/** The preset is derived from the base URL, never stored in the record. */
export function findPresetByBaseUrl(baseUrl: string): ProviderPreset | null {
  const key = presetUrlKey(baseUrl)
  if (!key) return null
  const exact = PROVIDER_PRESETS.find(
    (preset) => preset.baseUrl.length > 0 && presetUrlKey(preset.baseUrl) === key
  )
  if (exact) return exact

  const serviceKey = presetServiceKey(key)
  return (
    PROVIDER_PRESETS.find(
      (preset) => preset.baseUrl.length > 0 && presetServiceKey(preset.baseUrl) === serviceKey
    ) ?? null
  )
}

/**
 * The typed URL owns preset identity. `resolvedBaseUrl` only records which
 * `/v1` form answered on the same origin, and preset lookup already treats
 * both forms as the same service. A proxy host therefore stays Custom.
 */
export function findPresetForConnection(
  connection: { baseUrl: string; resolvedBaseUrl?: string | null } | null | undefined
): ProviderPreset | null {
  return connection ? findPresetByBaseUrl(connection.baseUrl) : null
}

/**
 * The preset's required headers for one run, minus the ones the user already
 * set. Names match case-insensitively; the connection's own spelling and value
 * always win. A `run-session` rule is skipped when the caller has no id.
 *
 * Derivation is by URL, so a Custom connection pointed at the same endpoint
 * gets the same out-of-the-box behavior as the preset row.
 */
export function presetRequiredHeaders(
  baseUrl: string,
  values: { runSessionId?: string },
  existing?: Readonly<Record<string, string>>
): Record<string, string> {
  const rules = findPresetByBaseUrl(baseUrl)?.requestHeaders ?? []
  if (rules.length === 0) return {}

  const taken = new Set(Object.keys(existing ?? {}).map((name) => name.toLowerCase()))
  const headers: Record<string, string> = {}
  for (const rule of rules) {
    if (taken.has(rule.name.toLowerCase())) continue
    if (rule.value.kind === 'literal') {
      headers[rule.name] = rule.value.text
    } else if (values.runSessionId !== undefined && values.runSessionId.length > 0) {
      headers[rule.name] = values.runSessionId
    }
  }
  return headers
}
