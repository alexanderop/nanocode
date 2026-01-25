#!/usr/bin/env bun
/**
 * nanocode - minimal claude code alternative (TypeScript/Bun)
 * Pure functional implementation
 */

// --- Types ---

type ToolSchema = Readonly<Record<string, string>>

type Tool = Readonly<{
  description: string
  schema: ToolSchema
  execute: (args: Record<string, unknown>) => Promise<string>
}>

type TextBlock = Readonly<{ type: 'text'; text: string }>
type ToolUseBlock = Readonly<{ type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }>
type ContentBlock = TextBlock | ToolUseBlock
type ToolResultBlock = Readonly<{ type: 'tool_result'; tool_use_id: string; content: string }>

type Message = Readonly<{
  role: 'user' | 'assistant'
  content: string | readonly ContentBlock[] | readonly ToolResultBlock[]
}>

type ApiResponse = Readonly<{
  content: readonly ContentBlock[]
  stop_reason: string
}>

// --- Constants ---

const API_URL = process.env.ANTHROPIC_API_URL ?? 'https://api.anthropic.com/v1/messages'
const MODEL = process.env.ANTHROPIC_MODEL ?? 'claude-opus-4-5'

// ANSI colors
const RESET = '\x1b[0m'
const BOLD = '\x1b[1m'
const DIM = '\x1b[2m'
const BLUE = '\x1b[34m'
const CYAN = '\x1b[36m'
const GREEN = '\x1b[32m'
const RED = '\x1b[31m'
const MAGENTA = '\x1b[35m'

// Depth tracking for subagent visualization
let currentDepth = 0

// Commands with descriptions
const COMMANDS: ReadonlyMap<string, string> = new Map([
  ['/clear', 'Clear conversation history'],
  ['/help', 'Show available commands'],
  ['/exit', 'Exit nanocode'],
  ['/quit', 'Exit nanocode'],
])

const COMMAND_NAMES = [...COMMANDS.keys()] as const

async function readInput(promptText: string): Promise<string> {
  return new Promise((resolve) => {
    let input = ''
    let selectedIndex = 0

    const getMatches = (): string[] => {
      if (!input.startsWith('/')) return []
      if (input === '/') return COMMAND_NAMES.slice()
      return COMMAND_NAMES.filter(cmd => cmd.startsWith(input))
    }

    const render = () => {
      // Clear previous render
      process.stdout.write('\x1b[2K\r') // Clear line, move to start

      const matches = getMatches()

      // Clear suggestion lines (up to 6 lines below)
      for (let i = 0; i < 6; i++) {
        process.stdout.write('\x1b[B\x1b[2K') // Move down, clear line
      }
      // Move back up
      process.stdout.write(`\x1b[${6}A`)

      // Write prompt and input
      process.stdout.write(`${promptText}${input}`)

      // Show autocomplete dropdown if we have matches
      if (matches.length > 0 && input.startsWith('/')) {
        const cursorCol = promptText.replace(/\x1b\[[0-9;]*m/g, '').length + input.length

        process.stdout.write('\n')
        process.stdout.write(`${DIM}${'─'.repeat(50)}${RESET}\n`)

        matches.slice(0, 4).forEach((cmd, i) => {
          const desc = COMMANDS.get(cmd) ?? ''
          const prefix = i === selectedIndex ? `${CYAN}▸ ` : '  '
          const cmdStyle = i === selectedIndex ? `${BOLD}${CYAN}` : CYAN
          const descTrunc = desc.length > 40 ? desc.slice(0, 37) + '...' : desc
          process.stdout.write(`${prefix}${cmdStyle}${cmd.padEnd(16)}${RESET} ${DIM}${descTrunc}${RESET}\n`)
        })

        // Move cursor back to input line
        const linesToMove = 2 + Math.min(matches.length, 4)
        process.stdout.write(`\x1b[${linesToMove}A`)
        process.stdout.write(`\x1b[${cursorCol + 1}G`) // Move cursor to end of input
      }
    }

    const clearDropdown = () => {
      const matches = getMatches()
      if (matches.length > 0 && input.startsWith('/')) {
        process.stdout.write('\n')
        for (let i = 0; i < 5; i++) {
          process.stdout.write('\x1b[2K\n') // Clear lines
        }
        process.stdout.write(`\x1b[${6}A`)
      }
    }

    process.stdin.setRawMode(true)
    process.stdin.resume()

    const onData = (key: Buffer) => {
      const char = key.toString()
      const matches = getMatches()

      // Ctrl+C
      if (char === '\x03') {
        clearDropdown()
        process.stdout.write('\n')
        process.exit(0)
      }

      // Enter
      if (char[0] === '\r' || char[0] === '\n') {
        // If we have matches and one is selected, use it
        if (matches.length > 0 && input.startsWith('/') && input !== matches[selectedIndex]) {
          input = matches[selectedIndex]
          render()
          return
        }
        clearDropdown()
        process.stdin.setRawMode(false)
        process.stdin.removeListener('data', onData)
        process.stdout.write('\n')
        resolve(input.trim())
        return
      }

      // Tab - autocomplete
      if (char === '\t') {
        if (matches.length > 0) {
          input = matches[selectedIndex]
          selectedIndex = 0
        }
        render()
        return
      }

      // Backspace
      if (char === '\x7f' || char === '\b') {
        if (input.length > 0) {
          input = input.slice(0, -1)
          selectedIndex = 0
        }
        render()
        return
      }

      // Arrow up
      if (char === '\x1b[A') {
        if (selectedIndex > 0) selectedIndex--
        render()
        return
      }

      // Arrow down
      if (char === '\x1b[B') {
        if (selectedIndex < matches.length - 1) selectedIndex++
        render()
        return
      }

      // Escape - clear suggestions
      if (char === '\x1b' && key.length === 1) {
        if (input.startsWith('/')) {
          clearDropdown()
          input = ''
          render()
        }
        return
      }

      // Regular character
      if (char.length === 1 && char >= ' ') {
        input += char
        selectedIndex = 0
        render()
      }
    }

    process.stdin.on('data', onData)
    render()
  })
}

// --- Main Entry Point ---

async function main(): Promise<void> {
  console.log(`${BOLD}nanocode${RESET} | ${DIM}${MODEL} | ${process.cwd()}${RESET}\n`)

  const systemPrompt = `Concise coding assistant. cwd: ${process.cwd()}`

  const loop = async (messages: readonly Message[]): Promise<void> => {
    console.log(separator())
    const input = await readInput(`${BOLD}${BLUE}❯${RESET} `)
    console.log(separator())

    if (!input) return loop(messages)
    if (input === '/exit' || input === '/quit' || input === 'exit') process.exit(0)
    if (input === '/') {
      printCommands()
      return loop(messages)
    }
    if (input === '/help') {
      printCommands()
      return loop(messages)
    }
    if (input === '/clear') {
      console.log(`${GREEN}⏺ Cleared conversation${RESET}`)
      return loop([])
    }
    // Handle unknown commands
    if (input.startsWith('/')) {
      const matches = COMMAND_NAMES.filter(cmd => cmd.startsWith(input))
      if (matches.length > 0) {
        console.log(`${DIM}Did you mean: ${matches.join(', ')}?${RESET}`)
        return loop(messages)
      }
      console.log(`${RED}Unknown command: ${input}${RESET}`)
      console.log(`${DIM}Type /help to see available commands${RESET}`)
      return loop(messages)
    }

    try {
      const newMessages = await agentLoop(
        [...messages, { role: 'user', content: input }],
        systemPrompt
      )
      console.log()
      return loop(newMessages)
    } catch (err) {
      console.log(`${RED}⏺ Error: ${err instanceof Error ? err.message : String(err)}${RESET}`)
      return loop(messages)
    }
  }

  await loop([])
}

// --- Agentic Loop ---

async function agentLoop(
  messages: readonly Message[],
  systemPrompt: string,
  tools: ReadonlyMap<string, Tool> = TOOLS,
  depth: number = 0
): Promise<readonly Message[]> {
  currentDepth = depth
  const depthLabel = depth > 0 ? `:${depth}` : ''
  console.log(`${DIM}${indent()}[agentLoop${depthLabel}] Starting with ${messages.length} messages${RESET}`)
  const response = await callApi(messages, systemPrompt, tools)
  console.log(`${DIM}${indent()}[agentLoop${depthLabel}] Got response, stop_reason: ${response.stop_reason}${RESET}`)
  printResponse(response)

  const toolResults = await processToolCalls(response.content)
  const newMessages: Message[] = [
    ...messages,
    { role: 'assistant', content: response.content }
  ]

  if (toolResults.length === 0) {
    return newMessages
  }

  return agentLoop(
    [...newMessages, { role: 'user', content: toolResults }],
    systemPrompt,
    tools,
    depth
  )
}

async function processToolCalls(
  blocks: readonly ContentBlock[]
): Promise<readonly ToolResultBlock[]> {
  const toolUseBlocks = blocks.filter((b): b is ToolUseBlock => b.type === 'tool_use')

  const results: ToolResultBlock[] = []
  for (const block of toolUseBlocks) {
    const result = await runTool(block.name, block.input)
    printToolCall(block.name, block.input, result)
    results.push({
      type: 'tool_result',
      tool_use_id: block.id,
      content: result
    })
  }
  return results
}

// --- API Client ---

async function callApi(
  messages: readonly Message[],
  systemPrompt: string,
  tools: ReadonlyMap<string, Tool> = TOOLS
): Promise<ApiResponse> {
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY ?? '',
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 8192,
      system: systemPrompt,
      messages,
      tools: makeSchema(tools)
    })
  })

  if (!response.ok) {
    const text = await response.text()
    throw new Error(`API error ${response.status}: ${text}`)
  }

  return response.json() as Promise<ApiResponse>
}

// --- Tool Execution ---

async function runTool(name: string, args: Record<string, unknown>): Promise<string> {
  const tool = TOOLS.get(name)
  if (!tool) return `error: unknown tool ${name}`
  try {
    return await tool.execute(args)
  } catch (err) {
    return `error: ${err instanceof Error ? err.message : String(err)}`
  }
}

// --- Tool Registry ---

const TOOLS: ReadonlyMap<string, Tool> = new Map<string, Tool>([
  ['read', {
    description: 'Read file with line numbers (file path, not directory)',
    schema: { path: 'string', offset: 'number?', limit: 'number?' },
    execute: read
  }],
  ['write', {
    description: 'Write content to file',
    schema: { path: 'string', content: 'string' },
    execute: write
  }],
  ['edit', {
    description: 'Replace old with new in file (old must be unique unless all=true)',
    schema: { path: 'string', old: 'string', new: 'string', all: 'boolean?' },
    execute: edit
  }],
  ['glob', {
    description: 'Find files by pattern, sorted by mtime',
    schema: { pat: 'string', path: 'string?' },
    execute: glob
  }],
  ['grep', {
    description: 'Search files for regex pattern',
    schema: { pat: 'string', path: 'string?' },
    execute: grep
  }],
  ['bash', {
    description: 'Run shell command',
    schema: { cmd: 'string' },
    execute: bash
  }],
  ['subagent', {
    description: 'Launch autonomous agent for complex subtasks. Agent runs in isolation with fresh context.',
    schema: { prompt: 'string', description: 'string?' },
    execute: subagent
  }]
])

// --- Schema Generator ---

function makeSchema(tools: ReadonlyMap<string, Tool>): readonly object[] {
  return Array.from(tools.entries()).map(([name, tool]) => ({
    name,
    description: tool.description,
    input_schema: {
      type: 'object',
      properties: Object.fromEntries(
        Object.entries(tool.schema).map(([k, v]) => [
          k,
          { type: v.replace('?', '') === 'number' ? 'integer' : v.replace('?', '') }
        ])
      ),
      required: Object.entries(tool.schema)
        .filter(([, v]) => !v.endsWith('?'))
        .map(([k]) => k)
    }
  }))
}

// --- Tool Implementations ---

async function read(args: Record<string, unknown>): Promise<string> {
  const path = args.path as string
  const text = await Bun.file(path).text()
  const lines = text.split('\n')
  const offset = (args.offset as number | undefined) ?? 0
  const limit = (args.limit as number | undefined) ?? lines.length
  return lines
    .slice(offset, offset + limit)
    .map((line, i) => `${(offset + i + 1).toString().padStart(4)}| ${line}`)
    .join('\n')
}

async function write(args: Record<string, unknown>): Promise<string> {
  await Bun.write(args.path as string, args.content as string)
  return 'ok'
}

async function edit(args: Record<string, unknown>): Promise<string> {
  const path = args.path as string
  const old = args.old as string
  const replacement = args.new as string
  const replaceAll = (args.all as boolean | undefined) ?? false

  const text = await Bun.file(path).text()
  if (!text.includes(old)) return 'error: old_string not found'

  const count = text.split(old).length - 1
  if (!replaceAll && count > 1) {
    return `error: old_string appears ${count} times, must be unique (use all=true)`
  }

  const newText = replaceAll ? text.replaceAll(old, replacement) : text.replace(old, replacement)
  await Bun.write(path, newText)
  return 'ok'
}

async function glob(args: Record<string, unknown>): Promise<string> {
  const pattern = args.pat as string
  const basePath = (args.path as string | undefined) ?? '.'
  const fullPattern = `${basePath}/${pattern}`.replace('//', '/')

  const globber = new Bun.Glob(fullPattern)
  const files: string[] = []
  for (const file of globber.scanSync('.')) {
    files.push(file)
  }

  // Sort by mtime descending
  const sorted = files
    .map(f => ({ path: f, mtime: Bun.file(f).lastModified }))
    .sort((a, b) => b.mtime - a.mtime)
    .map(f => f.path)

  return sorted.join('\n') || 'none'
}

async function grep(args: Record<string, unknown>): Promise<string> {
  const pattern = new RegExp(args.pat as string)
  const basePath = (args.path as string | undefined) ?? '.'
  const hits: string[] = []

  const globber = new Bun.Glob(`${basePath}/**/*`)
  for (const filepath of globber.scanSync('.')) {
    try {
      const file = Bun.file(filepath)
      if ((await file.exists()) && file.size < 1_000_000) {
        const text = await file.text()
        text.split('\n').forEach((line, i) => {
          if (pattern.test(line) && hits.length < 50) {
            hits.push(`${filepath}:${i + 1}:${line}`)
          }
        })
      }
    } catch {
      // Skip files that can't be read
    }
  }
  return hits.join('\n') || 'none'
}

async function bash(args: Record<string, unknown>): Promise<string> {
  const cmd = args.cmd as string
  const result = Bun.spawnSync(['sh', '-c', cmd], { timeout: 30_000 })
  const stdout = result.stdout.toString()
  const stderr = result.stderr.toString()
  return (stdout + stderr).trim() || '(empty)'
}

async function subagent(args: Record<string, unknown>): Promise<string> {
  const prompt = args.prompt as string
  const savedDepth = currentDepth
  const newDepth = currentDepth + 1

  // Filter out subagent tool to prevent recursion
  const filteredTools = new Map(
    Array.from(TOOLS.entries()).filter(([name]) => name !== 'subagent')
  )

  // Print subagent start banner
  printSubagentStart(newDepth)

  // Run isolated agent loop with fresh history
  const systemPrompt = `Concise coding assistant. cwd: ${process.cwd()}`
  const messages = await agentLoop(
    [{ role: 'user', content: prompt }],
    systemPrompt,
    filteredTools,
    newDepth
  )

  // Print subagent end banner
  printSubagentEnd()

  // Restore parent depth
  currentDepth = savedDepth

  // Extract final assistant response
  const lastMessage = messages[messages.length - 1]
  if (lastMessage?.role === 'assistant' && Array.isArray(lastMessage.content)) {
    const textBlocks = (lastMessage.content as readonly ContentBlock[])
      .filter((b): b is TextBlock => b.type === 'text')
    return textBlocks.map(b => b.text).join('\n') || 'Agent completed with no output'
  }

  return 'Agent completed'
}

// --- Display Helpers ---

function indent(): string {
  return '  '.repeat(currentDepth)
}

function printSubagentStart(depth: number): void {
  const width = Math.min(process.stdout.columns || 80, 60)
  const label = depth > 1 ? ` Subagent (depth ${depth}) ` : ' Subagent '
  const padding = '─'.repeat(Math.max(0, width - label.length - 2))
  console.log(`\n${MAGENTA}╭─${BOLD}${label}${RESET}${MAGENTA}${padding}${RESET}`)
}

function printSubagentEnd(): void {
  const width = Math.min(process.stdout.columns || 80, 60)
  const padding = '─'.repeat(Math.max(0, width - 12))
  console.log(`${MAGENTA}╰─${DIM} Completed ${RESET}${MAGENTA}${padding}${RESET}\n`)
}

function printCommands(): void {
  console.log(`\n${BOLD}Available commands:${RESET}`)
  for (const [cmd, desc] of COMMANDS) {
    console.log(`  ${CYAN}${cmd.padEnd(10)}${RESET} ${DIM}${desc}${RESET}`)
  }
  console.log()
}

function separator(): string {
  const width = Math.min(process.stdout.columns || 80, 80)
  return `${DIM}${'─'.repeat(width)}${RESET}`
}

function renderMarkdown(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, `${BOLD}$1${RESET}`)
}

function printResponse(response: ApiResponse): void {
  const color = currentDepth > 0 ? MAGENTA : CYAN
  const prefix = indent()
  for (const block of response.content) {
    if (block.type === 'text') {
      console.log(`\n${prefix}${color}⏺${RESET} ${renderMarkdown(block.text)}`)
    }
  }
}

function printToolCall(name: string, args: Record<string, unknown>, result: string): void {
  const color = currentDepth > 0 ? MAGENTA : GREEN
  const prefix = indent()
  const argPreview = String(Object.values(args)[0] ?? '').slice(0, 50)
  console.log(`\n${prefix}${color}⏺ ${name.charAt(0).toUpperCase() + name.slice(1)}${RESET}(${DIM}${argPreview}${RESET})`)

  const lines = result.split('\n')
  const preview = lines[0].slice(0, 60) +
    (lines.length > 1 ? ` ... +${lines.length - 1} lines` : lines[0].length > 60 ? '...' : '')
  console.log(`${prefix}  ${DIM}⎿  ${preview}${RESET}`)
}

main()
