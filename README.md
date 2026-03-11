# Aify OpenClaw

AI assistant platform orchestrator. Manages the OpenClaw gateway and its sub-containers via Docker SDK, based on the [aify-container](https://github.com/zimdin12/aify-container) boilerplate.

## Architecture

| Container | Purpose | Port |
|-----------|---------|------|
| `openclaw-gateway` | OpenClaw gateway + control UI | 3000 |
| `openclaw-service` | FastAPI orchestrator | 8800 |

LLM inference provided by [aify-llamacpp-router](https://github.com/zimdin12/aify-llamacpp-router). Memory provided by [aify-openmemory](https://github.com/zimdin12/aify-openmemory).

## Quick Start

```bash
git clone https://github.com/zimdin12/aify-openclaw.git
cd aify-openclaw
cp .env.example .env
# Edit .env: set LLM provider URLs, ports

docker compose up -d --build
```

Access the control UI at `http://localhost:3000`.

## Features

- OpenAI-compatible HTTP API (`POST /v1/chat/completions`)
- Multiple agent configurations (coding, main)
- Memory plugin integration (auto-recall + auto-capture)
- Session management (per-sender, DM scope)
- Cron scheduling, web tools, browser proxy

## Configuration

```
.env                                -> Ports, credentials
config/service.json                 -> Container definitions
openclaw-config/openclaw.json       -> Agents, models, plugins, tools
openclaw-config/workspace/SOUL.md   -> Agent personality
openclaw-config/extensions/         -> Plugins (openmemory, etc.)
```

## License

MIT
