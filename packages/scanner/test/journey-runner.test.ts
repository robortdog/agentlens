import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runJourney } from "../src/journey/runner.js";
import { ScriptedPolicy, SimDriver, VirtualClock, loadScenario } from "../src/journey/sim.js";
import type { SimSite, ScriptStep } from "../src/journey/sim.js";
import { runReplayJourney } from "../src/journey/journeys.js";
import { LlmPolicy, toDecision } from "../src/journey/agent.js";
import type { MessagesClient } from "../src/journey/agent.js";
import { detectFriction, detectResults, partyInUrl, dateInUrl } from "../src/journey/detect.js";
import type { PageState } from "../src/journey/types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const REPLAY_DIR = path.join(here, "..", "..", "..", "data", "replay");

const HOTEL = { type: "hotel" as const, date: "2026-12-20", checkout: "2026-12-22", party: 2 };

function run(site: SimSite, script: ScriptStep[], extra: Partial<Parameters<typeof runJourney>[0]> = {}) {
  const clock = new VirtualClock();
  return runJourney({
    url: site.pages[site.start].url,
    request: HOTEL,
    driver: new SimDriver(site, clock),
    policy: new ScriptedPolicy(script, clock),
    clock,
    mode: "replay",
    ...extra,
  });
}

// ---------- replays of the round-2 research ----------

const EXPECTED: Record<string, { outcome: string; friction: string[]; requested: string }> = {
  "capella-singapore": { outcome: "reached_availability", friction: ["guest_count_reset"], requested: "available" },
  "fullerton-hotel": { outcome: "reached_availability", friction: ["popup_or_cookie_wall", "date_picker_misfire"], requested: "available" },
  "jumbo-seafood": { outcome: "reached_availability", friction: [], requested: "unavailable" },
  odette: { outcome: "reached_availability", friction: [], requested: "unavailable" },
  "marina-bay-sands": { outcome: "reached_availability", friction: [], requested: "available" },
};

for (const [slug, exp] of Object.entries(EXPECTED)) {
  test(`replay ${slug}: reproduces the round-2 outcome through the real runner and rails`, async () => {
    const t = await runReplayJourney(await loadScenario(path.join(REPLAY_DIR, `${slug}.json`)));
    assert.equal(t.outcome, exp.outcome);
    assert.deepEqual(t.friction.map((f) => f.kind), exp.friction);
    assert.equal(t.availability?.requested, exp.requested);
    assert.equal(t.mode, "replay");
    assert.ok(t.safety.every((s) => !s.stopped), "no rail had to stop a faithful replay");
    // Observed durations (where recorded) are matched within 10 %.
    if (t.observed?.durationSec) assert.ok(Math.abs(t.durationMs / 1000 - t.observed.durationSec) <= t.observed.durationSec * 0.1, `${t.durationMs} ms`);
  });
}

test("replay _demo-rails: allowlist, PII value and results rails all fire", async () => {
  const t = await runReplayJourney(await loadScenario(path.join(REPLAY_DIR, "_demo-rails.json")));
  assert.deepEqual(
    t.safety.map((s) => s.rule),
    ["domain_allowlist", "pii_value", "results_reached"],
  );
  assert.equal(t.outcome, "reached_availability");
  assert.ok(!t.domains.includes("www.some-ota.example"));
});

// ---------- rails inside the loop ----------

const home = (elements: SimSite["pages"][string]["elements"], text = "Hotel home") => ({ url: "https://www.venue.com.sg/", title: "Home", text, elements });

test("runner: reaching a guest-details page stops before anything is typed", async () => {
  const site: SimSite = {
    start: "home",
    pages: {
      home: home([{ ref: "e1", tag: "a", role: "link", name: "Book", href: "https://be.synxis.com/x", to: "guest" }]),
      guest: {
        url: "https://be.synxis.com/guest",
        title: "Guest details",
        text: "Your details",
        elements: [
          { ref: "e1", tag: "input", role: "textbox", name: "First name", hints: ["given-name"], inputType: "text" },
          { ref: "e2", tag: "input", role: "textbox", name: "Email", hints: [], inputType: "email" },
        ],
      },
    },
  };
  const t = await run(site, [{ name: "Book" }, { kind: "type", name: "First name", value: "Alex" }]);
  assert.equal(t.outcome, "stopped_at_pii_gate");
  assert.ok(t.steps.every((s) => s.action?.kind !== "type"), "nothing typed");
  assert.equal(t.safety[0].rule, "pii_gate");
});

test("runner: a captcha wall ends the journey as blocked", async () => {
  const site: SimSite = {
    start: "home",
    pages: { home: { url: "https://www.venue.com.sg/", title: "Just a moment...", text: "Checking your browser before accessing. Verify you are human.", elements: [] } },
  };
  const t = await run(site, [{ kind: "wait" }]);
  assert.equal(t.outcome, "blocked");
  assert.match(t.outcomeDetail, /bot wall/);
});

test("runner: a navigation off the allowlist (e.g. a JS redirect) is aborted and ends the journey", async () => {
  const site: SimSite = {
    start: "home",
    pages: {
      home: home([{ ref: "e1", tag: "button", role: "button", name: "Check rates", to: "ota" }]),
      ota: { url: "https://www.some-ota.example/hotel", title: "OTA", text: "", elements: [] },
    },
  };
  const t = await run(site, [{ name: "Check rates" }, { kind: "wait" }]);
  assert.equal(t.outcome, "gave_up");
  assert.equal(t.safety.at(-1)?.rule, "domain_allowlist");
  assert.ok(!t.domains.includes("www.some-ota.example"));
});

test("runner: robots-disallowed venue paths are refused, the reservation flow is exempt", async () => {
  const site: SimSite = {
    start: "home",
    pages: {
      home: home([
        { ref: "e1", tag: "a", role: "link", name: "Members", href: "https://www.venue.com.sg/private/members", to: "home" },
        { ref: "e2", tag: "a", role: "link", name: "Book", href: "https://www.venue.com.sg/booking/", to: "home" },
      ]),
    },
  };
  const t = await run(site, [{ name: "Members" }, { name: "Book" }, { finish: { outcome: "gave_up" } }], {
    robots: { host: "www.venue.com.sg", text: "User-agent: *\nDisallow: /private/\nDisallow: /booking/\n" },
  });
  assert.equal(t.steps[1].guard.rule, "robots");
  assert.equal(t.steps[2].guard.allowed, true);
});

test("runner: step budget ends a wandering agent", async () => {
  const site: SimSite = { start: "home", pages: { home: home([{ ref: "e1", tag: "button", role: "button", name: "Gallery" }]) } };
  const t = await run(site, Array.from({ length: 20 }, () => ({ name: "Gallery" })), { maxSteps: 5 });
  assert.equal(t.outcome, "gave_up");
  assert.equal(t.steps.length, 5);
  assert.equal(t.safety.at(-1)?.rule, "step_budget");
});

test("runner: time budget is enforced on the (virtual) clock", async () => {
  const site: SimSite = { start: "home", pages: { home: home([{ ref: "e1", tag: "button", role: "button", name: "Gallery" }]) } };
  const t = await run(site, Array.from({ length: 20 }, () => ({ name: "Gallery", thinkMs: 30_000 })), { maxMs: 60_000 });
  assert.equal(t.safety.at(-1)?.rule, "time_budget");
});

// ---------- detectors ----------

const ps = (url: string, text = "", extra: Partial<PageState> = {}): PageState => ({ url, title: "", text, elements: [], forms: [], frames: [], tabs: 1, ...extra });

test("detectResults: room list in an engine counts; homepage marketing copy does not", () => {
  assert.equal(detectResults(ps("https://www.venue.com/", "Rooms from SGD 450 per night. Suites from SGD 900 per night."), HOTEL).shown, false);
  assert.equal(detectResults(ps("https://be.synxis.com/?arrive=2026-12-20", "Deluxe SGD 450 per night. Suite SGD 900 per night."), HOTEL).shown, true);
  const r = detectResults(ps("https://www.sevenrooms.com/reservations/x", "No availability at 7:30 PM. Other available times: 12:15 PM, 12:45 PM."), {
    type: "restaurant",
    date: "2026-12-19",
    time: "19:30",
    party: 2,
  });
  assert.equal(r.shown, true);
  assert.equal(r.requested, "unavailable");
});

test("detectFriction: guest count reset, date misfire, new tab, iframe handover, cookie wall, JS-only engine", () => {
  const prev = ps("https://www.venue.com/");
  const kinds = (p: PageState) => detectFriction(prev, p, HOTEL, "www.venue.com").map((h) => h.kind);
  assert.deepEqual(kinds(ps("https://be.synxis.com/?arrive=2026-12-20&adult=1")), ["guest_count_reset"]);
  assert.deepEqual(kinds(ps("https://be.synxis.com/?arrive=2026-12-21&adult=2")), ["date_picker_misfire"]);
  assert.deepEqual(kinds(ps("https://be.synxis.com/", "", { tabs: 2 })), ["new_tab_handover"]);
  assert.deepEqual(kinds(ps("https://www.venue.com/dining", "", { frames: ["https://www.sevenrooms.com/widget"] })), ["iframe_handover"]);
  assert.deepEqual(
    kinds(ps("https://www.venue.com/", "We use cookies.", { elements: [{ ref: "e1", tag: "button", role: "button", name: "Accept all", hints: [] }] })),
    ["popup_or_cookie_wall"],
  );
  assert.deepEqual(kinds(ps("https://www.tablecheck.com/x", "x".repeat(900), { serverTextChars: 40 })), ["js_only_engine"]);
  assert.equal(partyInUrl("https://x.com/?numAdults=3"), 3);
  assert.equal(dateInUrl("https://x.com/?arrive=12/20/2026"), "2026-12-20");
});

// ---------- the Claude policy, with a fake client (no network) ----------

test("LlmPolicy: sends tools + page state, maps tool calls to actions, answers 'look' internally", async () => {
  const calls: { tools: number; last: unknown; fallbacks?: unknown }[] = [];
  const replies = [
    { type: "tool_use", id: "t1", name: "look", input: {} },
    { type: "tool_use", id: "t2", name: "click", input: { ref: "e1", reason: "open booking" } },
    {
      type: "tool_use",
      id: "t3",
      name: "finish",
      input: { outcome: "reached_availability", note: "rooms", requested: "available", headline: "2 rooms", options: [{ label: "Deluxe", price: "SGD 420" }], currency: "SGD", from_price: "SGD 420" },
    },
  ];
  const client: MessagesClient = {
    beta: {
      messages: {
        create: async (body) => {
          calls.push({ tools: body.tools?.length ?? 0, last: body.messages.at(-1), fallbacks: (body as { fallbacks?: unknown }).fallbacks });
          const block = replies.shift()!;
          return { content: [block], stop_reason: "tool_use", usage: { input_tokens: 100, output_tokens: 10 } } as never;
        },
      },
    },
  };
  const policy = new LlmPolicy({ client });
  const state = ps("https://www.venue.com/", "Welcome", { elements: [{ ref: "e1", tag: "a", role: "link", name: "Book now", hints: [] }] });
  const obs = { step: 1, stepsLeft: 39, msLeft: 200_000, request: HOTEL, state, lastResult: "start", onResults: false, capture: async () => Buffer.from("jpg") };
  const d1 = await policy.decide(obs);
  assert.deepEqual(d1, { type: "act", action: { kind: "click", ref: "e1", reason: "open booking" } });
  assert.equal(calls.length, 2, "look was answered with a screenshot and the model asked again");
  assert.match(JSON.stringify(calls[0].last), /Book now/);
  assert.match(JSON.stringify(calls[1].last), /image\/jpeg/);
  assert.equal(calls[0].fallbacks, "default");
  const d2 = await policy.decide({ ...obs, lastResult: "ok" });
  assert.equal(d2.type, "finish");
  assert.equal(d2.type === "finish" && d2.summary?.fromPrice, "SGD 420");
  assert.match(JSON.stringify(calls[2].last), /tool_result/);
  assert.deepEqual(policy.usage(), { inputTokens: 300, outputTokens: 30, calls: 3 });
});

test("toDecision: unknown friction kinds become 'other'; wait is capped", () => {
  assert.deepEqual(toDecision("report_friction", { kind: "weird", detail: "x" }), { type: "report_friction", kind: "other", detail: "x" });
  assert.deepEqual(toDecision("wait", { seconds: 99 }), { type: "act", action: { kind: "wait", ms: 10_000 } });
});
