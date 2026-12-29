/**
 * Who made a model, apart from who serves it: OpenCode Go or OpenRouter serve models from many. From
 * what the gateway says (`labNames`), else the ID's vendor folder (`x-ai/grok-5`), else a family
 * whose maker is known. One that none of these place is listed as Other.
 */
import { matchesSearch } from '@/features/settings/settingsIndex'
import { modelName } from '@/model/chat/modelName'

export interface ModelAuthor {
  id: string
  name: string
}

/** The parts of a provider this needs, so a chat's and a Bot's both do. */
export interface ModelSource {
  slug: string
  name: string
  models: string[]
  labNames?: Record<string, string>
}

export interface AuthorGroup {
  author: ModelAuthor
  models: string[]
}

export const otherAuthor: ModelAuthor = { id: 'other', name: 'Other' }

/** `also`: its other IDs, letters and digits only. `families`: how its models' names start. `words`: what else finds it. */
const authors: Record<string, { name: string; also?: string[]; families?: RegExp; words?: string }> = {
  openai: { name: 'OpenAI', also: ['openaicodex', 'openaiapi', 'codex'], families: /^(gpt|chatgpt|codex|o[1-9])(?![a-z])/, words: 'gpt chatgpt أوبن شات' },
  anthropic: { name: 'Anthropic', also: ['claude', 'claudecode'], families: /^claude/, words: 'claude كلود أنثروبيك' },
  google: { name: 'Google', also: ['gemini', 'googlegemini', 'googleaistudio', 'googledeepmind', 'deepmind', 'vertex', 'googlevertex'], families: /^(gemini|gemma)/, words: 'gemini جيميني جوجل' },
  xai: { name: 'xAI', also: ['grok', 'xaioauth'], families: /^grok/, words: 'grok جروك' },
  deepseek: { name: 'DeepSeek', also: ['deepseekai'], families: /^deepseek/, words: 'ديب سيك ديبسيك' },
  qwen: { name: 'Qwen', also: ['alibaba', 'alibabacloud', 'dashscope', 'qwenoauth', 'alibabacodingplan'], families: /^(qwen|qwq|qvq)/, words: 'alibaba كوين علي بابا' },
  moonshot: { name: 'Kimi', also: ['moonshotai', 'kimi', 'kimicoding', 'kimiforcoding', 'kimicodingcn'], families: /^(kimi|moonshot)/, words: 'moonshot كيمي' },
  zai: { name: 'Z.ai', also: ['zhipu', 'zhipuai', 'glm', 'zaiorg', 'thudm', 'zaicodingplan'], families: /^(glm|chatglm)/, words: 'glm zhipu' },
  minimax: { name: 'MiniMax', also: ['minimaxai', 'minimaxcn', 'minimaxoauth'], families: /^minimax/, words: 'ميني ماكس' },
  meta: { name: 'Meta', also: ['metallama', 'llama'], families: /^llama/, words: 'llama لاما ميتا' },
  mistral: { name: 'Mistral', also: ['mistralai'], families: /^(mistral|ministral|mixtral|codestral|devstral|magistral|pixtral)/, words: 'ميسترال' },
  nous: { name: 'Nous Research', also: ['nousresearch', 'nousportal', 'nousapi'], families: /^(hermes|deephermes)/, words: 'hermes هيرميس نوس' },
  nvidia: { name: 'NVIDIA', also: ['nim', 'nvidianim'], families: /^nemotron/, words: 'nemotron إنفيديا' },
  microsoft: { name: 'Microsoft', also: ['azure', 'azurefoundry', 'azureopenai'], families: /^phi-/, words: 'مايكروسوفت' },
  cohere: { name: 'Cohere', also: ['cohereai'], families: /^command-/ },
  xiaomi: { name: 'Xiaomi', also: ['xiaomimimo'], families: /^mimo/, words: 'mimo شاومي' },
  stepfun: { name: 'StepFun', also: ['stepfunai'], families: /^step-/ },
  arcee: { name: 'Arcee', also: ['arceeai'], families: /^trinity/ },
  amazon: { name: 'Amazon', also: ['bedrock', 'amazonbedrock', 'aws'], families: /^nova-/ },
  bytedance: { name: 'ByteDance', also: ['bytedanceseed', 'volcengine'], families: /^(doubao|seed-)/ },
  tencent: { name: 'Tencent', families: /^hunyuan/ },
  ibm: { name: 'IBM', also: ['ibmgranite'], families: /^granite/ }
}

/** Services that make no models, with their other IDs. */
const services: Record<string, string> = {
  opencodego: 'opencode',
  opencodezen: 'opencode',
  zen: 'opencode',
  copilot: 'github',
  githubcopilot: 'github',
  copilotacp: 'github',
  githubmodels: 'github',
  aigateway: 'vercel',
  vercelaigateway: 'vercel',
  hf: 'huggingface'
}

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')
const byAlias = new Map(Object.entries(authors).flatMap(([id, { also = [] }]) => [id, ...also].map((name) => [name, id] as const)))

function known(id: string): ModelAuthor {
  return { id, name: authors[id]!.name }
}

/** A provider's ID as its mark goes by. */
export function providerAuthor(slug: string): string {
  const id = plain(slug)
  return byAlias.get(id) ?? services[id] ?? id
}

export function authorOf(provider: ModelSource, model: string): ModelAuthor {
  const labs = provider.labNames ?? {}
  const own = `${provider.slug}/`
  const key = [model, model.startsWith(own) ? model.slice(own.length) : `${own}${model}`].find((name) => Object.hasOwn(labs, name))
  const lab = key === undefined ? undefined : labs[key]
  if (lab) return named(lab)
  const parts = model.split('/').filter(Boolean)
  const folder = parts.length > 1 ? parts[0]! : null
  const folderAuthor = folder && byAlias.get(plain(folder))
  if (folderAuthor) return known(folderAuthor)
  const name = (parts.at(-1) ?? model).toLowerCase()
  const family = Object.keys(authors).find((id) => authors[id]!.families?.test(name))
  if (family) return known(family)
  // `accounts/fireworks/models/…` is a path, not a maker.
  return folder && parts.length === 2 && plain(folder) !== plain(provider.slug) ? named(folder) : otherAuthor
}

/** Someone the gateway or the ID names, known or not. */
function named(lab: string): ModelAuthor {
  const id = plain(lab)
  const author = byAlias.get(id)
  if (author) return known(author)
  const name = lab === lab.toLowerCase() ? lab.split(/[_\s-]+/).filter(Boolean).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ') : lab
  return { id: id || lab, name }
}

/** `models` by who made them, A to Z: `first`'s maker leads, and Other comes last. Each keeps the provider's order. */
export function authorGroups(provider: ModelSource, models: readonly string[], first?: string): AuthorGroup[] {
  const groups = new Map<string, AuthorGroup>()
  for (const model of models) {
    const author = authorOf(provider, model)
    const group = groups.get(author.id)
    if (group) group.models.push(model)
    else groups.set(author.id, { author, models: [model] })
  }
  const lead = first === undefined ? null : authorOf(provider, first).id
  const rank = ({ author }: AuthorGroup) => (author.id === lead ? 0 : author.id === otherAuthor.id ? 2 : 1)
  return [...groups.values()].sort((a, b) => rank(a) - rank(b) || a.author.name.localeCompare(b.author.name))
}

/** By its name, ID, maker or provider, in English or Arabic. */
export function matchesModel(query: string, provider: ModelSource, model: string): boolean {
  const author = authorOf(provider, model)
  return matchesSearch(query, model, modelName(model), author.name, authors[author.id]?.words, provider.name, provider.slug)
}

/** The models whose name reads the same as another's here, such as two dated versions: they show their ID too. */
export function sameNamed(models: readonly string[]): ReadonlySet<string> {
  const count = new Map<string, number>()
  for (const model of models) count.set(modelName(model), (count.get(modelName(model)) ?? 0) + 1)
  return new Set(models.filter((model) => count.get(modelName(model))! > 1))
}
