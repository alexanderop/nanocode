# nanocode

A minimal implementation of an AI coding assistant (like Claude Code) in ~350 lines of TypeScript.

**Goal:** Understand how tools like Claude Code work under the hood.

## How It Works

```
┌─────────────────────────────────────────────────────────┐
│                     User Input                          │
└─────────────────────┬───────────────────────────────────┘
                      ▼
┌─────────────────────────────────────────────────────────┐
│                   Agent Loop                            │
│  ┌───────────────────────────────────────────────────┐  │
│  │ 1. Send messages to Claude API                    │  │
│  │ 2. Get response (text + tool calls)               │  │
│  │ 3. Execute any tool calls                         │  │
│  │ 4. If tools were called → loop again with results │  │
│  │ 5. If no tools → return to user                   │  │
│  └───────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────┘
```

## Core Concepts

### 1. The Agentic Loop
The AI can call tools and then continue reasoning based on the results. This loop continues until the AI decides it's done (no more tool calls).

### 2. Tools
Simple functions the AI can invoke:
- `read` - Read file contents
- `write` - Create/overwrite files
- `edit` - Find and replace in files
- `glob` - Find files by pattern
- `grep` - Search file contents
- `bash` - Run shell commands

### 3. Message History
Conversation is maintained as an array of messages, enabling multi-turn interactions.

## Quick Start

```bash
# Set your API key
export ANTHROPIC_API_KEY="sk-..."

# Run
bun run nanocode.ts
```

## Commands
- `/q` or `exit` - Quit
- `/c` - Clear conversation

## Example

```
nanocode | claude-opus-4-5 | /Users/alexanderopalic/Projects/typescript/nanocode

────────────────────────────────────────────────────────────────────────────────
❯  create a simple typescript file as a sum function
────────────────────────────────────────────────────────────────────────────────
[agentLoop] Starting with 1 messages
[agentLoop] Got response, stop_reason: tool_use

⏺ Write(src/sum.ts)
  ⎿  ok
[agentLoop] Starting with 3 messages
[agentLoop] Got response, stop_reason: end_turn

⏺ Created `src/sum.ts` with a simple sum function that takes two numbers and returns their sum.
```

## Requirements
- [Bun](https://bun.sh) runtime
- Anthropic API key

## Project Structure
```
nanocode.ts    # Everything in one file (~350 lines)
```

## Inspiration

This project was inspired by [nanocode](https://github.com/1rgs/nanocode), which implements the same concept in Python. This TypeScript version aims to provide a similar learning experience for the TypeScript/JavaScript ecosystem.

## License
MIT
