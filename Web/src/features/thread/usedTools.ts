/**
 * The tools behind a finished reply, for the Simple view: friendly names and how often each was used.
 * It reads a step's name and state only. What a tool was given and what came of it can hold paths,
 * commands and secrets, so those stay in the Advanced view.
 */
import type { ToolStep, TranscriptItem } from '@/model/chat/transcriptItem'
import { beginsTurn } from '@/features/thread/transcriptRows'

interface Calls {
  count: number
  failed: number
}

/** One thing a service was asked to do: "Search site catalog". */
export interface ServiceAction extends Calls {
  label: string
}

export interface UsedTool extends Calls {
  /** What it did, as a line of its own: "Searched the web", or "Couldn’t search the web" when no call worked. */
  label: string
  /** The first of its calls by Hermes's name, for the icon. Never shown. */
  tool: string
  /** The service whose tools these are, with what it was asked to do: all of a server's tools are one. */
  service: string | null
  actions: ServiceAction[]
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

const sentence = (words: readonly string[]) => words.join(' ').replace(/^./, (first) => first.toUpperCase())

/** A tool in words: what its line says, and for a server's the service and what it does there. */
interface Named {
  words: Words
  service: string | null
  action: string | null
}

const plain = (words: Words): Named => ({ words, service: null, action: null })
const using = (name: string): Words => [`Used ${name}`, `Couldn’t use ${name}`]

function named(tool: string): Named {
  if (Object.hasOwn(known, tool)) return plain(known[tool])
  if (tool.startsWith('browser_')) return plain(browser)
  if (!plainName.test(tool)) return plain(unknown)
  const [, server, action] = serverTool.exec(tool) ?? []
  const does = wordsOf(action ?? tool.replace(/^mcp_+/i, ''))
  const service = server === undefined ? [] : wordsOf(server)
  if (service.length === 0) return plain(does.length > 0 ? using(does.join(' ')) : unknown)
  // Many servers say their own name again in each tool's.
  const repeats = does.length > service.length && service.every((word, at) => word === does[at])
  const title = service.map((word) => word[0].toUpperCase() + word.slice(1)).join(' ')
  return { words: using(title), service: title, action: sentence(repeats ? does.slice(service.length) : does) || null }
}

/** The steps worth telling: without reasoning, and without the search for a tool once one was used. */
export function toldSteps(steps: readonly ToolStep[]): readonly ToolStep[] {
  const tools = steps.filter(({ name }) => !reasoning.test(name))
  const used = tools.filter(({ name }) => named(name).words !== discovery)
  return used.length > 0 ? used : tools
}

/** Each kind of tool in `steps` once, in the order they were first used; a service's tools are one kind. */
export function usedTools(steps: readonly ToolStep[]): UsedTool[] {
  const tools = new Map<string, Calls & { words: Words; tool: string; service: string | null; actions: Map<string, ServiceAction> }>()
  for (const { name, state } of toldSteps(steps)) {
    const { words, service, action } = named(name)
    const tool = tools.get(words[0]) ?? { words, tool: name, service, actions: new Map(), count: 0, failed: 0 }
    tools.set(words[0], tool)
    const counted: Calls[] = [tool]
    if (action !== null) {
      const asked = tool.actions.get(action) ?? { label: action, count: 0, failed: 0 }
      tool.actions.set(action, asked)
      counted.push(asked)
    }
    for (const calls of counted) {
      calls.count += 1
      if (state === 'failed') calls.failed += 1
    }
  }
  return [...tools.values()].map(({ words, tool, service, actions, count, failed }) => {
    const none = failed === count
    // Looking for tools is one thing, however many looks it took.
    const calls = words === discovery ? { count: 1, failed: none ? 1 : 0 } : { count, failed }
    return { label: words[none ? 1 : 0], tool, service, actions: [...actions.values()], ...calls }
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

/** The closed line: what it says, and after it, quieter, how often or what didn't work. */
export interface ReceiptLine {
  title: string
  note: string | null
}

/**
 * One kind of tool says what it did, and two do in a session. For more, and in a Bot's chat, a count
 * keeps the line short: what they were is a click away. Calls that failed are always said, once.
 */
export function receiptLine(tools: readonly UsedTool[], session: boolean): ReceiptLine {
  if (tools.length === 1) return { title: tools[0].label, note: callsNote(tools[0]) }
  if (tools.every((tool) => tool.failed === tool.count)) return { title: `Tried ${tools.length} tools`, note: 'none worked' }
  const failed = tools.reduce((sum, tool) => sum + tool.failed, 0)
  if (!session || tools.length > 2) return { title: `Used ${tools.length} tools`, note: failedNote(failed) }
  // "Couldn’t …" has said its own already.
  const told = tools.reduce((sum, tool) => sum + (tool.failed === tool.count ? tool.failed : 0), 0)
  return { title: joined(tools[0].label, tools[1].label), note: failedNote(failed - told) }
}

/** "Used a skill and Harbor", "Searched the web and ran commands". */
function joined(first: string, second: string): string {
  const both = 'Used '
  if (first.startsWith(both) && second.startsWith(both)) return `${first} and ${second.slice(both.length)}`
  return `${first} and ${second[0].toLowerCase()}${second.slice(1)}`
}

/** After a label that says "Couldn’t …" itself when no call worked. */
export function callsNote({ count, failed }: Calls): string | null {
  if (count === 1) return null
  if (failed === count) return `tried ${count} times`
  return failed > 0 ? `${failed} of ${count} didn’t work` : `${count} times`
}

/** After what a service was asked to do, which reads the same whether it worked or not. */
export function actionNote(calls: Calls): string | null {
  if (calls.failed < calls.count) return callsNote(calls)
  return calls.count === 1 ? 'didn’t work' : `tried ${calls.count} times, none worked`
}

function failedNote(count: number): string | null {
  if (count === 0) return null
  return count === 1 ? '1 call didn’t work' : `${count} calls didn’t work`
}
