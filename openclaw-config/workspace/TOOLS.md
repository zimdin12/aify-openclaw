# TOOLS.md - Local Notes & Rules

Environment-specific notes and coding rules. This is your cheat sheet.

## Critical: Tool Call Formatting (READ THIS)

Local LLMs: follow these rules EXACTLY to avoid validation errors.

### `write` / `fs_write` tool
- The `content` parameter MUST be a **plain string**, NOT a JSON object
- WRONG: `"content": { "type": "text", "text": "..." }`
- RIGHT: `"content": "const App = () => { ... }"`
- Multi-line content: use `\n` for newlines inside the string

### `sessions_spawn` tool
- `config` must include `workspace` (string path) and `model` (object with `primary` key)
- `instructions` is a plain string, not an array
- If you don't need a subagent, just run commands directly with `bash`/`exec`

### General rules
- Keep tool calls simple. One tool per step when possible.
- If a tool call fails with a validation error, DO NOT retry the same format. Read the error and fix the parameter types.
- After 2 failed attempts at the same tool, try a different approach entirely.
- Prefer `bash` for file creation over `write` when the content is complex (heredoc works).

## Important: Dev Servers & Long-Running Commands

When starting dev servers (`vite`, `next dev`, `npm start`, `npm run dev`, `pnpm dev`):
- **Always run them in the background** with `&` or `nohup`
- These commands block forever and will hit the run timeout
- Example: `cd /home/openclaw/projects/myapp && npm run dev &`
- To check if a dev server is running: `curl -s http://localhost:5173` or `lsof -i :5173`
- Ports 3001, 5173, and 8080 are forwarded to the host — user can open them in their browser

## Important: Context Management

- Local LLMs have slow prompt processing (~2.5ms per token). Long conversations = slow responses.
- If you've made 3+ failed tool calls in a row, STOP and reassess your approach.
- Don't repeat large code blocks in conversation — reference files by path instead.
- For large projects, create files one at a time rather than generating everything in one turn.

## Coding Quality Rules (READ THIS)

### NEVER delete source code to fix build issues
- If `npm install` or `npm run build` fails, **fix the config/dependencies**, NOT the source files.
- **NEVER `rm -rf` a project directory** that has source code. You will lose all your work.
- If dependencies won't install, try: `pnpm install`, then `npm install --legacy-peer-deps`, then ask for help. Do NOT start over.
- If a build has TypeScript errors, fix them one by one. Don't delete the files.

### Before claiming "done"
- **BUILD is not enough.** A clean `npm run build` does NOT mean it works. Start the dev server, check the page loads, verify features work.
- **Test what you build.** After creating a component or page, `curl` the dev server or check the console output for errors.
- **Don't over-scaffold.** If asked for 6 games, build exactly 6 games. Don't create placeholder stubs for extras.
- **Don't claim features work without testing them.** If you added search/filter/sort, test that they actually function.

### Tailwind CSS (CRITICAL)
- **Tailwind v4** uses `@import "tailwindcss"` in CSS. There is NO `tailwind.config.ts` or `tailwind.config.js`.
- Custom colors in v4 go in `@theme { }` block inside CSS, NOT in a config file.
- PostCSS plugin is `@tailwindcss/postcss`, NOT `tailwindcss`.
- **NEVER mix v3 and v4 patterns.** If `@tailwindcss/postcss` is in `postcss.config.js`, you are on v4.
- v3 pattern (DO NOT USE with v4): `tailwind.config.ts` + `content: [...]` + `theme: { extend: { ... } }`
- v4 pattern (USE THIS): `@import "tailwindcss";` + `@theme { --color-*: ...; }` in CSS

### Common mistakes to avoid
- **Unused imports** — don't import components you don't use
- **Hardcoded values** — if a badge shows count, wire it to actual state, not "0"
- **Decorative features** — search bars, filters, sorts must actually work, not just look pretty
- **Wrong component references** — if you list 6 items, make sure routes/links match actual components

### Project structure
- Create files one at a time for large projects (better quality per file)
- Use TypeScript properly — define interfaces, don't use `any`
- Keep components focused — one component, one responsibility

## Local Environment

- **LLM**: llama.cpp at `llama-llm:8080` (primary), LM Studio on host at `host.docker.internal:11434` (fallback)
- **Memory**: OpenMemory API at `http://openmemory-mcp:8765`
- **GPU**: RTX 4090 (24GB) — shared between llama.cpp instances
- **Projects**: `/home/openclaw/projects` (persistent Docker volume)
- **Prompt eval speed**: ~400 tokens/sec. A 20k token conversation takes ~50 seconds before first output token.
