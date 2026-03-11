/**
 * OpenMemory Plugin for OpenClaw (v2 — Memory Agent)
 *
 * Provides a single natural language memory agent that autonomously
 * searches, stores, deletes, and updates memories across all 3 databases.
 *
 * Tools:
 * 1. mem_agent - natural language memory agent (search/store/delete/update)
 *
 * Auto-recall and auto-capture hooks inject/extract memories automatically.
 * All processing runs locally via Ollama (no cloud APIs).
 */

type OpenClawPluginApi = any;

// ============================================================================
// Config
// ============================================================================

interface OpenMemoryConfig {
  apiUrl: string;
  userId: string;
  autoRecall: boolean;
  autoCapture: boolean;
  maxRecallResults: number;
  debug: boolean;
}

function parseConfig(raw: unknown): OpenMemoryConfig {
  const cfg = (raw ?? {}) as Record<string, unknown>;
  return {
    apiUrl: (cfg.apiUrl as string) || "http://openmemory-mcp:8765",
    userId: (cfg.userId as string) || "steven",
    autoRecall: cfg.autoRecall !== false,
    autoCapture: cfg.autoCapture !== false,
    maxRecallResults: (cfg.maxRecallResults as number) || 5,
    debug: cfg.debug === true,
  };
}

// ============================================================================
// API Helpers
// ============================================================================

interface SearchResponse {
  query: string;
  results: Array<{ id: string; memory: string; score: number; source: string }>;
  total: number;
  sources_used: string[];
}

async function apiCall(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    body?: unknown;
    params?: Record<string, string>;
  } = {},
): Promise<unknown> {
  const { method = "GET", body, params } = options;

  let url = `${baseUrl}${path}`;
  if (params) {
    const qs = new URLSearchParams(params).toString();
    if (qs) url += `?${qs}`;
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  const resp = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`OpenMemory API ${method} ${path}: ${resp.status} ${resp.statusText} ${text}`);
  }

  const contentType = resp.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return resp.json();
  }
  return resp.text();
}

// ============================================================================
// Plugin
// ============================================================================

export default function register(api: OpenClawPluginApi) {
  const cfg = parseConfig(api.pluginConfig);

  const log = (msg: string) => {
    if (cfg.debug) api.logger.debug(`openmemory: ${msg}`);
    else api.logger.info(`openmemory: ${msg}`);
  };

  log(`registered (api: ${cfg.apiUrl}, user: ${cfg.userId}, recall: ${cfg.autoRecall}, capture: ${cfg.autoCapture})`);

  // ========================================================================
  // Tool: mem_agent — natural language memory agent
  // ========================================================================

  api.registerTool({
    name: "mem_agent",
    description:
      "Talk to the Memory Agent in natural language. It autonomously searches, stores, deletes, or updates memories across all 3 databases (vector, graph, metadata). Examples: 'What hobbies does Steven have?', 'Steven has a girlfriend called Mirjam', 'Delete all memories about dark mode', 'Steven switched from UE5 to Godot'. The agent determines intent and chains tool calls as needed.",
    parameters: {
      type: "object",
      properties: {
        request: {
          type: "string",
          description: "Natural language request for the memory agent",
        },
      },
      required: ["request"],
    },
    async execute(_toolCallId: string, params: any) {
      const { request } = params as { request: string };

      try {
        const result = await apiCall(cfg.apiUrl, "/api/v1/brain", {
          method: "POST",
          body: { request, user_id: cfg.userId },
        }) as {
          answer?: string;
          steps?: number;
          tools_called?: string[];
          success?: boolean;
          error?: string;
          elapsed_seconds?: number;
        };

        const answer = result?.answer || "No response from memory agent.";
        let text = answer;
        if (cfg.debug && result?.steps) {
          text += `\n\n[Agent: ${result.steps} steps, tools: ${result.tools_called?.join(", ") || "none"}, ${result.elapsed_seconds?.toFixed(1)}s]`;
        }

        return {
          content: [{ type: "text", text }],
        };
      } catch (err) {
        return {
          content: [{ type: "text", text: `Memory agent error: ${String(err)}` }],
          isError: true,
        };
      }
    },
  });

  // ========================================================================
  // Auto-recall: inject relevant memories before each agent turn
  // ========================================================================

  if (cfg.autoRecall) {
    api.on("before_agent_start", async (event: { prompt?: string }) => {
      if (!event.prompt || event.prompt.length < 10) return;

      try {
        // Use brain agent for recall — it synthesizes across all 3 DBs
        const result = await apiCall(cfg.apiUrl, "/api/v1/brain", {
          method: "POST",
          body: {
            request: `What do you know that's relevant to this topic: ${event.prompt.slice(0, 200)}`,
            user_id: cfg.userId,
          },
        }) as { answer?: string; success?: boolean };

        if (!result?.answer || !result.success) return;

        let context = "<openmemory-context>\n";
        context += "Relevant context from long-term memory:\n\n";
        context += result.answer;
        context += "\n</openmemory-context>";

        log(`auto-recall: injected memory context`);

        return { prependContext: context };
      } catch (err) {
        api.logger.warn(`openmemory: auto-recall failed: ${String(err)}`);
      }
    });
  }

  // ========================================================================
  // Auto-capture: store conversation insights after each agent turn
  // ========================================================================

  if (cfg.autoCapture) {
    api.on("agent_end", async (event: { messages?: any[]; success?: boolean }) => {
      if (!event.success) return;

      const allMessages = event.messages || [];
      let userMsg = "";
      let assistantMsg = "";
      for (let i = allMessages.length - 1; i >= 0; i--) {
        const m = allMessages[i];
        const content = typeof m.content === "string" ? m.content : "";
        if (!assistantMsg && m.role === "assistant" && content) {
          assistantMsg = content;
        }
        if (!userMsg && m.role === "user" && content) {
          userMsg = content;
        }
        if (userMsg && assistantMsg) break;
      }

      if (userMsg.length < 20) return;

      // For code generation tasks (long assistant responses), summarize what was built
      // rather than sending the raw code to the brain agent
      let captureText: string;
      if (assistantMsg.length > 2000) {
        // Long response = likely code generation. Capture the task, not the output.
        captureText = `Store this: Steven asked to build something. Task: ${userMsg.slice(0, 500)}. The task was completed successfully.`;
      } else {
        captureText = `Process this conversation and store any memorable facts:\nUser: ${userMsg.slice(0, 500)}\nAssistant: ${assistantMsg.slice(0, 500)}`;
      }

      try {
        await apiCall(cfg.apiUrl, "/api/v1/brain", {
          method: "POST",
          body: {
            request: captureText,
            user_id: cfg.userId,
          },
        });

        log("auto-capture: conversation processed via brain agent");
      } catch (err) {
        api.logger.warn(`openmemory: auto-capture failed: ${String(err)}`);
      }
    });
  }

  // ========================================================================
  // Service
  // ========================================================================

  api.registerService({
    id: "openmemory",
    async start() {
      try {
        await apiCall(cfg.apiUrl, "/docs");
        log("service started - OpenMemory API is reachable");
      } catch (err) {
        api.logger.error(`openmemory: API not reachable at ${cfg.apiUrl}: ${String(err)}`);
        api.logger.error("openmemory: ensure openmemory-mcp container is running and healthy");
      }
    },
    stop() {
      log("service stopped");
    },
  });
}
