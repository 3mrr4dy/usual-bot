/**
 * The tools behind a finished reply, for the Simple view: friendly names and how often each was used.
 * It reads a step's name and state only. What a tool was given and what came of it can hold paths,
 * commands and secrets, so those stay in the Advanced view.
 */
import type { ToolStep, TranscriptItem } from '@/model/chat/transcriptItem'
import { beginsTurn } from '@/features/thread/transcriptRows'

export interface UsedTool {
  /** What it did, as a line of its own: "Searched the web", or "Couldn’t search the web" when no call worked. */
  label: string
  count: number
  failed: number
}

/** What a tool did, and the same when none of its calls worked. */
type Words = readonly [did: string, couldNot: string]

const files: Words = ['Worked on files', 'Couldn’t edit files']
const memory: Words = ['Used memory', 'Couldn’t use memory']
const todos: Words = ['Kept a to-do list', 'Couldn’t update its to-do list']
const audio: Words = ['Worked on audio', 'Couldn’t make audio']
const browser: Words = ['Used the browser', 'Couldn’t use the browser']
const discovery: Words = ['Looked for tools', 'Couldn’t look for tools']
const unknown: Words = ['Used another tool', 'Couldn’t use another tool']

/**
 * The first words say what was tried, not that it came off: "Worked on files", not "Edited files".
 * Hermes's history leaves out which calls failed, so in a chat loaded afresh a failed one looks done.
 */
const known: Record<string, Words> = {
  read_file: ['Looked at files', 'Couldn’t read files'],
  read_terminal: ['Looked at the terminal', 'Couldn’t read the terminal'],
  skill_view: ['Used a skill', 'Couldn’t use a skill'],
  skills_list: ['Checked skills', 'Couldn’t check skills'],
  skill_manage: ['Worked on a skill', 'Couldn’t update a skill'],
  write_file: files,
  patch: files,
  terminal: ['Ran commands', 'Couldn’t run commands'],
  execute_code: ['Ran code', 'Couldn’t run code'],
  process_manage: ['Managed a running command', 'Couldn’t manage a running command'],
  close_terminal: ['Used the terminal', 'Couldn’t close the terminal'],
  search_files: ['Searched files', 'Couldn’t search files'],
  session_search: ['Searched earlier chats', 'Couldn’t search earlier chats'],
  web_search: ['Searched the web', 'Couldn’t search the web'],
  web_extract: ['Looked at web pages', 'Couldn’t read web pages'],
  x_search: ['Searched X', 'Couldn’t search X'],
  delegate_task: ['Asked a helper', 'Couldn’t ask a helper'],
  memory,
  hindsight_retain: memory,
  hindsight_recall: memory,
  todo: todos,
  todo_list: todos,
  cronjob: ['Worked on routines', 'Couldn’t change routines'],
  text_to_speech: audio,
  fish_speak: audio,
  vision_analyze: ['Looked at an image', 'Couldn’t look at an image'],
  image_generate: ['Worked on an image', 'Couldn’t make an image'],
  tool_search: discovery,
  tool_describe: discovery,
  // Runs a tool that `tool_search` found. Which one is in what it was given, which isn't shown.
  tool_call: ['Used a connected tool', 'Couldn’t use a connected tool']
}

/** Reasoning that comes as a tool call isn't a tool someone would know, and stays private. */
const reasoning = /^(?:think|thinking|reason|reasoning|sequential_?thinking)$/i
/** What a tool's name is made of. Anything else in its place isn't shown. */
const plainName = /^[a-z_][\w-]{0,95}$/i
/** An MCP server's tool, as Hermes names it: the server, then what the tool does. */
const serverTool = /^mcp__(.+?)__(.+)$/i

/** A part of a name that's an account's or a connection's ID, or a key, rather than a word. */
function looksLikeId(part: string): boolean {
  return part.length > 24 || /^\d{6,}$/.test(part) || (part.length >= 8 && /\d/.test(part) && /[a-z]/i.test(part))
}

/** `search_siteCatalog` as words: "search site catalog". */
function wordsOf(name: string): string[] {
  return name
    .split(/[_-]+/)
    .filter((part) => part !== '' && !looksLikeId(part))
    .flatMap((part) => part.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(' '))
}

/** What to call a tool this app doesn't know: "Harkbook (search site catalog)" for a server's. */
function nameOf(tool: string): string {
  if (!plainName.test(tool)) return ''
  const [, server, action] = serverTool.exec(tool) ?? []
  if (server === undefined || action === undefined) return wordsOf(tool.replace(/^mcp_+/i, '')).join(' ')
  const service = wordsOf(server)
  let does = wordsOf(action)
  // Many servers say their own name again in each tool's.
  if (service.length > 0 && does.length > service.length && service.every((word, at) => word === does[at])) does = does.slice(service.length)
  const title = service.map((word) => word[0].toUpperCase() + word.slice(1)).join(' ')
  return title && does.length > 0 ? `${title} (${does.join(' ')})` : title || does.join(' ')
}

function wordsFor(tool: string): Words {
  if (Object.hasOwn(known, tool)) return known[tool]
  if (tool.startsWith('browser_')) return browser
  const name = nameOf(tool)
  return name ? [`Used ${name}`, `Couldn’t use ${name}`] : unknown
}

/** The steps worth telling: without reasoning, and without the search for a tool once one was used. */
export function toldSteps(steps: readonly ToolStep[]): readonly ToolStep[] {
  const tools = steps.filter(({ name }) => !reasoning.test(name))
  const used = tools.filter(({ name }) => wordsFor(name) !== discovery)
  return used.length > 0 ? used : tools
}

/** Each kind of tool in `steps` once, in the order they were first used. */
export function usedTools(steps: readonly ToolStep[]): UsedTool[] {
  const tools = new Map<string, { words: Words; count: number; failed: number }>()
  for (const { name, state } of toldSteps(steps)) {
    const words = wordsFor(name)
    const tool = tools.get(words[0]) ?? { words, count: 0, failed: 0 }
    tool.count += 1
    if (state === 'failed') tool.failed += 1
    tools.set(words[0], tool)
  }
  return [...tools.values()].map(({ words, count, failed }) => {
    // Looking for tools is one thing, however many looks it took.
    if (words === discovery) return { label: words[failed === count ? 1 : 0], count: 1, failed: failed === count ? 1 : 0 }
    return { label: words[failed === count ? 1 : 0], count, failed }
  })
}

const noSteps: readonly ToolStep[] = []

/**
 * Every tool call of the turn that the reply at `index` finishes: the first reply after the turn's
 * last tool. Empty for any other message, so a turn has one receipt and it never moves.
 */
export function receiptSteps(items: readonly TranscriptItem[], index: number): readonly ToolStep[] {
  if (items[index]?.content.kind !== 'assistant') return noSteps
  const runs: (readonly ToolStep[])[] = []
  for (let at = index - 1; at >= 0 && !beginsTurn(items[at]); at--) {
    const { content } = items[at]
    if (content.kind === 'activity') runs.unshift(content.steps)
    else if (content.kind === 'assistant' && runs.length === 0) return noSteps
  }
  if (runs.length === 0) return noSteps
  for (let at = index + 1; at < items.length && !beginsTurn(items[at]); at++) if (items[at].content.kind === 'activity') return noSteps
  return runs.flat()
}

/** Named in a session's line before the rest are counted. */
const namedFirst = 2

/**
 * The line itself. One kind of tool says what it did. For more, a Bot keeps to a count, as a
 * messenger would; a session names the work first. Calls that failed are always said, once.
 */
export function receiptLine(tools: readonly UsedTool[], session: boolean): string {
  if (tools.length === 1) return onlyLine(tools[0])
  const failed = tools.reduce((sum, tool) => sum + tool.failed, 0)
  if (tools.every((tool) => tool.failed === tool.count)) return `Tried ${tools.length} tools · none worked`
  if (!session) return `Used ${tools.length} tools${failedCalls(failed)}`
  const first = tools.slice(0, namedFirst)
  const rest = tools.length - first.length
  const named = first.map(({ label }, at) => (at === 0 ? label : label[0].toLowerCase() + label.slice(1)))
  // "Couldn’t …" has said its own already.
  const told = first.reduce((sum, tool) => sum + (tool.failed === tool.count ? tool.failed : 0), 0)
  return (rest > 0 ? `${named.join(', ')} and ${rest} more` : named.join(' and ')) + failedCalls(failed - told)
}

function onlyLine({ label, count, failed }: UsedTool): string {
  if (count === 1) return label
  if (failed === count) return `${label} · tried ${count} times`
  return failed > 0 ? `${label} · ${failed} of ${count} didn’t work` : `${label} · ${count} times`
}

function failedCalls(count: number): string {
  if (count === 0) return ''
  return count === 1 ? ' · 1 call didn’t work' : ` · ${count} calls didn’t work`
}
