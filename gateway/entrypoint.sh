#!/bin/bash
set -e

cd /home/openclaw/app

# Clone and build if first start
if [ ! -f package.json ]; then
  echo "Cloning OpenClaw..."
  git clone https://github.com/openclaw/openclaw .
  echo "Installing dependencies..."
  pnpm install
fi

if [ ! -d dist ]; then
  echo "Building OpenClaw..."
  pnpm run build
fi

if [ ! -f dist/control-ui/index.html ]; then
  echo "Building Control UI..."
  pnpm ui:build
fi

# Safety: copy example config if real config missing
if [ ! -f /home/openclaw/.openclaw/openclaw.json ] && [ -f /home/openclaw/.openclaw/openclaw.example.json ]; then
  echo "WARNING: openclaw.json missing — copying from example."
  cp /home/openclaw/.openclaw/openclaw.example.json /home/openclaw/.openclaw/openclaw.json
fi

echo "Setting up workspace..."
chown -R openclaw:openclaw /home/openclaw/projects 2>/dev/null || true
if [ -f /home/openclaw/.openclaw/workspace/AGENTS.md ] && [ ! -f /home/openclaw/projects/AGENTS.md ]; then
  cp /home/openclaw/.openclaw/workspace/*.md /home/openclaw/projects/ 2>/dev/null || true
fi

# Install recommended skills
SKILLS="dex skill-creator agent-browser github docker-sandbox debug-pro mcp-builder pr-reviewer summarize"
for skill in $SKILLS; do
  if [ ! -d "/home/openclaw/projects/skills/$skill" ]; then
    echo "Installing skill: $skill..."
    timeout 30 su -s /bin/bash openclaw -c "cd /home/openclaw/app && npx --yes clawhub install $skill" 2>/dev/null || echo "  $skill: install failed or timed out (non-fatal)"
  fi
done
echo "Skills ready"

# Fix permissions on config directory
# OpenClaw blocks world-writable (777) plugin dirs, so use 755/644
# OpenClaw creates subdirs (canvas, cron, etc.) at runtime
find /home/openclaw/.openclaw -type d -exec chmod 755 {} + 2>/dev/null || true
find /home/openclaw/.openclaw -type f -exec chmod 644 {} + 2>/dev/null || true
chown -R openclaw:openclaw /home/openclaw/.openclaw 2>/dev/null || true

if [ -d /home/openclaw/.openclaw/extensions/openmemory ]; then
  echo "openmemory plugin ready"
fi

echo ""
echo "================================================="
echo "OpenClaw Gateway Starting..."
echo "================================================="
echo "Gateway:        http://localhost:3000"
echo "LLM Router:     llamacpp-router-service:11434"
echo "OpenMemory:     openmemory-api:8765"
echo ""

exec su -s /bin/bash openclaw -c "cd /home/openclaw/app && exec node openclaw.mjs gateway --port 3000 --bind lan --auth token --token ${OPENCLAW_GATEWAY_PASSWORD:-secret} --allow-unconfigured"
