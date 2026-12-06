/**
 * Claude as the journey agent: a manual tool-use loop (so every tool call passes the code-level safety rails before the
 * browser executes it). One tool call per turn; each tool result carries the new page state.
 */

import type Anthropic from "@anthropic-ai/sdk";
import type { Observation, Policy } from "./runner.js";
import type { AvailabilitySummary, Decision, FrictionKind, JourneyRequest, PageState } from "./types.js";

export const DEFAULT_MODEL = "claude-sonnet-5-5";

/** Models that accept the server-side refusal fallback ("default" routing). */
const FALLBACK_MODELS = /^claude-(sonnet-5-5|opus-5-5|opus-5|fable-5-[12])$/;

const FRICTION_KINDS: FrictionKind[] = [
  "date_picker_misfire",
  "guest_count_reset",
  "popup_or_cookie_wall",
  "captcha_or_bot_wall",
  "new_tab_handover",
  "iframe_handover",
  "js_only_engine",
  "closed_on_requested_day",
  "other",
];

const ref = { type: "string", description: "Element ref from the page snapshot, e.g. e12 or f1e3" } as const;
const reason = { type: "string", description: "One short sentence: why this action" } as const;

export const TOOLS: Anthropic.Messages.Tool[] = [
  {
    name: "click",
    description: "Click a link, button, date cell, tab or option.",
    input_schema: { type: "object", properties: { ref, reason }, required: ["ref", "reason"], additionalProperties: false },
    strict: true,
  },
  {
    name: "type",
    description: "Replace the text of a search field (dates, guest counts, destination). Never personal data. Does not press Enter.",
    input_schema: {
      type: "object",
      properties: { ref, text: { type: "string" }, reason },
      required: ["ref", "text", "reason"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "select",
    description: "Choose an option in a <select> (e.g. number of adults) by its visible label.",
    input_schema: {
      type: "object",
      properties: { ref, option: { type: "string" }, reason },
      required: ["ref", "option", "reason"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "scroll",
    description: "Scroll the page.",
    input_schema: { type: "object", properties: { direction: { type: "string", enum: ["down", "up"] } }, required: ["direction"], additionalProperties: false },
    strict: true,
  },
  {
    name: "wait",
    description: "Wait for slow widgets to load (max 10 s).",
    input_schema: { type: "object", properties: { seconds: { type: "integer" } }, required: ["seconds"], additionalProperties: false },
    strict: true,
  },
  {
    name: "back",
    description: "Go back to the previous page.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    strict: true,
  },
  {
    name: "look",
    description: "Get a screenshot of the current viewport (use for calendars and visual widgets the text snapshot does not explain).",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    strict: true,
  },
  {
    name: "report_friction",
    description: "Record something that made the task harder (it does not end the journey).",
    input_schema: {
      type: "object",
      properties: { kind: { type: "string", enum: FRICTION_KINDS }, detail: { type: "string" } },
      required: ["kind", "detail"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "finish",
    description:
      "End the journey. Call as soon as availability (room list with prices, or time slots / 'fully booked') is on screen, or when you cannot get further.",
    input_schema: {
      type: "object",
      properties: {
        outcome: { type: "string", enum: ["reached_availability", "no_availability_shown", "blocked", "gave_up"] },
        note: { type: "string", description: "One sentence on what happened" },
        requested: { type: "string", enum: ["available", "unavailable", "unknown"], description: "Is the exact requested date/time/party bookable?" },
        headline: { type: "string", description: "e.g. '10 room types from SGD 2,300/night' or '7:30pm full; 12:15 and 12:45 offered'" },
        options: {
          type: "array",
          description: "Room types with prices, or alternative time slots (max 15)",
          items: {
            type: "object",
            properties: { label: { type: "string" }, price: { type: "string" } },
            required: ["label", "price"],
            additionalProperties: false,
          },
        },
        currency: { type: "string" },
        from_price: { type: "string" },
      },
      required: ["outcome", "note", "requested", "headline", "options", "currency", "from_price"],
      additionalProperties: false,
    },
    strict: true,
  },
];

export function describeRequest(r: JourneyRequest): string {
  const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  if (r.type === "hotel") return `a room for ${r.party} adult${r.party > 1 ? "s" : ""}, check-in ${fmt(r.date)}, check-out ${fmt(r.checkout ?? r.date)}`;
  return `a table for ${r.party}, ${fmt(r.date)}${r.time ? ` at ${r.time}` : ""}`;
}

export const SYSTEM_PROMPT = `You are a careful booking-research agent testing whether an AI agent can reach LIVE AVAILABILITY on a hotel or restaurant website. You operate a real browser through tools. Each tool result gives you the page: URL, title, the interactive elements as [ref] role "name" (hints), and visible text.

Goal: get from the venue's website to the screen that shows live availability for the requested stay or table (a room list with prices, or available time slots / "fully booked") — then call finish with a summary of what is shown. That screen is the END of the journey.

Hard rules (also enforced in code; a violation is blocked and logged):
- Never enter personal data: no names, emails, phone numbers, addresses, card numbers, passwords, membership numbers. Never log in or create an account.
- Never click book / reserve / select room / confirm / pay / checkout / continue once availability is on screen. Do not join waitlists or hold tables.
- Only submit date / party search widgets. Only type dates, times and small numbers.
- Stay on the venue's site and its booking engine.
- If a guest-details, login or payment form appears, stop (finish with gave_up and say so).
- Dismiss cookie banners with the least-permissive close/accept option needed to continue.
- If a captcha or "verify you are human" wall appears, do not try to solve it: finish with outcome "blocked".

How to work: be efficient (step and time budgets apply). Prefer the site's main "Book" / "Reservations" / "Check availability" entry point. Set dates and party size carefully and check them after any handover to a booking engine; if a value was reset (e.g. adults went back to 1), fix it and report_friction. Report friction (cookie walls, date pickers that misfire, values lost on handover, new tabs, iframes, closed days) as you meet it. Use "look" for calendars when the text snapshot is ambiguous. Call exactly one tool per turn.`;

export function renderState(s: PageState, maxElements = 160): string {
  const lines = s.elements.slice(0, maxElements).map((e) => {
    const bits = [`[${e.ref}] ${e.role || e.tag}`];
    if (e.name) bits.push(`"${e.name}"`);
    if (e.inputType && e.inputType !== "text") bits.push(`type=${e.inputType}`);
    if (e.value) bits.push(`value="${e.value}"`);
    if (e.options?.length) bits.push(`options=[${e.options.slice(0, 12).join(" | ")}]`);
    const hints = e.hints.filter((h) => h !== e.name).slice(0, 3);
    if (hints.length) bits.push(`(${hints.join("; ")})`);
    if (e.disabled) bits.push("disabled");
    if (e.newTab) bits.push("opens-new-tab");
    return bits.join(" ");
  });
  return [
    `URL: ${s.url}`,
    `Title: ${s.title}`,
    s.tabs > 1 ? `Tabs open: ${s.tabs} (you are on the newest)` : "",
    s.frames.length ? `Frames: ${s.frames.map((f) => safeHost(f)).join(", ")}` : "",
    `Elements (${s.elements.length}${s.elements.length > maxElements ? `, first ${maxElements}` : ""}):`,
    ...lines,
    "Visible text:",
    s.text.slice(0, 5000),
  ]
    .filter(Boolean)
    .join("\n");
}

function safeHost(u: string): string {
  try {
    return new URL(u).hostname;
  } catch {
    return u;
  }
}

/** The subset of the SDK client the policy uses — injectable so tests can fake it with no network. */
export interface MessagesClient {
  beta: { messages: { create(body: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming): Promise<Anthropic.Beta.Messages.BetaMessage> } };
}

export interface LlmPolicyOptions {
  model?: string;
  client?: MessagesClient;
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
}

export class LlmPolicy implements Policy {
  kind = "llm" as const;
  model: string;
  private client?: MessagesClient;
  private messages: Anthropic.Beta.Messages.BetaMessageParam[] = [];
  private pendingToolId: string | null = null;
  private counters = { inputTokens: 0, outputTokens: 0, calls: 0 };
  private nudges = 0;

  constructor(private opts: LlmPolicyOptions = {}) {
    this.model = opts.model ?? DEFAULT_MODEL;
    this.client = opts.client;
  }

  usage() {
    return { ...this.counters };
  }

  private async getClient(): Promise<MessagesClient> {
    if (!this.client) {
      const { default: AnthropicClient } = await import("@anthropic-ai/sdk");
      this.client = new AnthropicClient() as unknown as MessagesClient;
    }
    return this.client;
  }

  private observationText(obs: Observation): string {
    const head = [
      `Step ${obs.step}; ${obs.stepsLeft} steps and ${Math.round(obs.msLeft / 1000)} s left.`,
      obs.onResults ? `AVAILABILITY IS ON SCREEN (${obs.resultsWhy}). Do not click anything else: call finish now with the summary of what is shown.` : "",
      `Last action: ${obs.lastResult}`,
    ].filter(Boolean);
    return `${head.join("\n")}\n\n${renderState(obs.state)}`;
  }

  async decide(obs: Observation): Promise<Decision> {
    let content: Anthropic.Beta.Messages.BetaContentBlockParam[] | string;
    if (!this.pendingToolId) {
      content = `Task: check availability at ${obs.venueName ?? "this venue"} for ${describeRequest(obs.request)}.\n\n${this.observationText(obs)}`;
    } else {
      content = [{ type: "tool_result", tool_use_id: this.pendingToolId, content: this.observationText(obs) }];
    }
    this.messages.push({ role: "user", content });
    this.pendingToolId = null;

    for (let inner = 0; inner < 6; inner++) {
      const res = await this.call();
      this.messages.push({ role: "assistant", content: res.content });
      if (res.stop_reason === "refusal") return { type: "finish", outcome: "gave_up", note: "model declined the task" };
      const tool = res.content.find((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === "tool_use");
      if (!tool) {
        if (++this.nudges > 2) return { type: "finish", outcome: "gave_up", note: "agent stopped calling tools" };
        this.messages.push({ role: "user", content: "Call exactly one tool (or finish)." });
        continue;
      }
      const input = (tool.input ?? {}) as Record<string, unknown>;
      if (tool.name === "look") {
        const img = await obs.capture();
        this.messages.push({
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: tool.id,
              content: img
                ? [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: img.toString("base64") } }]
                : "Screenshot unavailable.",
            },
          ],
        });
        continue;
      }
      this.pendingToolId = tool.id;
      return toDecision(tool.name, input);
    }
    return { type: "finish", outcome: "gave_up", note: "agent looped without acting" };
  }

  private async call(): Promise<Anthropic.Beta.Messages.BetaMessage> {
    const client = await this.getClient();
    const useFallback = FALLBACK_MODELS.test(this.model);
    const res = await client.beta.messages.create({
      model: this.model,
      max_tokens: this.opts.maxTokens ?? 4096,
      system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
      tools: TOOLS as Anthropic.Beta.Messages.BetaTool[],
      tool_choice: { type: "auto", disable_parallel_tool_use: true },
      output_config: { effort: this.opts.effort ?? "medium" },
      cache_control: { type: "ephemeral" },
      messages: this.messages,
      ...(useFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
    this.counters.calls++;
    this.counters.inputTokens += (res.usage.input_tokens ?? 0) + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0);
    this.counters.outputTokens += res.usage.output_tokens ?? 0;
    return res;
  }
}

/** Maps a tool call to a runner decision. Exported for tests. */
export function toDecision(name: string, input: Record<string, unknown>): Decision {
  const s = (k: string) => (typeof input[k] === "string" ? (input[k] as string) : undefined);
  switch (name) {
    case "click":
      return { type: "act", action: { kind: "click", ref: s("ref"), reason: s("reason") } };
    case "type":
      return { type: "act", action: { kind: "type", ref: s("ref"), value: s("text") ?? "", reason: s("reason") } };
    case "select":
      return { type: "act", action: { kind: "select", ref: s("ref"), value: s("option") ?? "", reason: s("reason") } };
    case "scroll":
      return { type: "act", action: { kind: "scroll", direction: s("direction") === "up" ? "up" : "down" } };
    case "wait":
      return { type: "act", action: { kind: "wait", ms: Math.min(Number(input.seconds ?? 2), 10) * 1000 } };
    case "back":
      return { type: "act", action: { kind: "back" } };
    case "report_friction": {
      const kind = (FRICTION_KINDS as string[]).includes(s("kind") ?? "") ? (s("kind") as FrictionKind) : "other";
      return { type: "report_friction", kind, detail: s("detail") ?? "" };
    }
    case "finish": {
      const outcome = (["reached_availability", "no_availability_shown", "blocked", "gave_up"] as const).find((o) => o === s("outcome")) ?? "gave_up";
      const options = Array.isArray(input.options)
        ? (input.options as { label?: unknown; price?: unknown }[]).slice(0, 15).map((o) => ({ label: String(o.label ?? ""), price: o.price ? String(o.price) : undefined }))
        : [];
      const requested = (["available", "unavailable", "unknown"] as const).find((r) => r === s("requested")) ?? "unknown";
      const summary: AvailabilitySummary | undefined =
        outcome === "reached_availability" || outcome === "no_availability_shown"
          ? { requested, headline: s("headline") ?? "", options, currency: s("currency") || undefined, fromPrice: s("from_price") || undefined }
          : undefined;
      return { type: "finish", outcome, summary, note: s("note") };
    }
    default:
      return { type: "act", action: { kind: "wait", ms: 500, reason: `unknown tool ${name}` } };
  }
}
