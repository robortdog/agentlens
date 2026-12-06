/**
 * Live driver: Playwright + Chromium. Playwright is loaded lazily so `agentlens scan` and the offline tests never need it.
 *
 * Rails enforced at this layer (in addition to the runner's checks on the snapshot):
 *  - every top-level navigation (main frame and new tabs) goes through `allowNavigation`; off-allowlist → aborted;
 *  - every click / type / select re-reads the live element and re-runs the element-level rails before touching it;
 *  - JavaScript dialogs are dismissed, downloads are refused, no Enter key is ever pressed (no implicit form submit).
 */

import type { Browser, BrowserContext, Frame, Page } from "playwright";
import { writeFile } from "node:fs/promises";
import type { ActResult, Driver, DriverHooks } from "./runner.js";
import type { AgentAction, ElementInfo, FormInfo, PageState } from "./types.js";

export interface BrowserOptions {
  headless?: boolean;
  /** Use an installed Chrome/Edge instead of Playwright's Chromium. */
  executablePath?: string;
  viewport?: { width: number; height: number };
  /** JPEG quality for screenshots (lower = smaller files). */
  jpegQuality?: number;
}

interface RawElement extends ElementInfo {
  formKey?: number;
}

/** Runs in the page: tags interactive elements with data-agentlens-ref and describes them. Must be self-contained. */
function collect(prefix: string): { elements: RawElement[]; forms: { key: number; action?: string; method?: string }[]; text: string } {
  const SEL =
    'a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=option],[role=gridcell],[role=tab],[role=checkbox],[role=radio],[role=combobox],[role=menuitem],[role=spinbutton],[role=switch],[role=textbox],[onclick],[tabindex]:not([tabindex="-1"])';
  const visible = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.05;
  };
  const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
  const implicitRole = (el: HTMLElement): string => {
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute("type") ?? "text").toLowerCase();
    if (tag === "a") return "link";
    if (tag === "button" || tag === "summary") return "button";
    if (tag === "select") return "combobox";
    if (tag === "textarea") return "textbox";
    if (tag === "input") {
      if (["submit", "button", "reset", "image"].includes(type)) return "button";
      if (type === "checkbox" || type === "radio") return type;
      if (type === "number") return "spinbutton";
      if (type === "search") return "searchbox";
      return "textbox";
    }
    return "generic";
  };
  const forms = Array.from(document.forms);
  const out: RawElement[] = [];
  let i = 0;
  for (const node of Array.from(document.querySelectorAll(SEL))) {
    if (out.length >= 220) break;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const type = tag === "input" ? (el.getAttribute("type") ?? "text").toLowerCase() : undefined;
    if (type === "hidden" || !visible(el)) continue;
    const input = el as HTMLInputElement;
    const labels = "labels" in input && input.labels ? Array.from(input.labels).map((l) => clean(l.textContent)) : [];
    const labelledBy = (el.getAttribute("aria-labelledby") ?? "")
      .split(/\s+/)
      .map((id) => clean(document.getElementById(id)?.textContent))
      .filter(Boolean);
    const hints = [
      el.getAttribute("name"),
      el.id,
      el.getAttribute("autocomplete"),
      el.getAttribute("placeholder"),
      el.getAttribute("aria-label"),
      el.getAttribute("title"),
      el.getAttribute("data-testid"),
      ...labels,
      ...labelledBy,
    ]
      .map((h) => clean(h))
      .filter((h, k, a) => h && a.indexOf(h) === k)
      .slice(0, 8);
    const isField = tag === "input" || tag === "select" || tag === "textarea";
    const text = isField ? "" : clean(el.innerText || el.textContent).slice(0, 120);
    const name = clean(el.getAttribute("aria-label")) || text || labelledBy[0] || labels[0] || clean(input.value && !isField ? input.value : "") || clean(el.getAttribute("title")) || clean(el.getAttribute("alt")) || clean(el.getAttribute("placeholder")) || (type === "submit" ? clean(input.value) || "Submit" : "");
    const ref = `${prefix}e${++i}`;
    el.setAttribute("data-agentlens-ref", ref);
    const form = (input as HTMLInputElement).form ?? el.closest("form");
    const submits = !!form && ((tag === "button" && (el.getAttribute("type") ?? "submit").toLowerCase() === "submit") || (tag === "input" && (type === "submit" || type === "image")));
    const anchor = el as HTMLAnchorElement;
    out.push({
      ref,
      tag,
      role: el.getAttribute("role") ?? implicitRole(el),
      name: name.slice(0, 120),
      inputType: type,
      hints,
      value: isField ? clean(input.value).slice(0, 60) : undefined,
      options: tag === "select" ? Array.from((el as HTMLSelectElement).options).map((o) => clean(o.label)).slice(0, 40) : undefined,
      formKey: form ? forms.indexOf(form as HTMLFormElement) : undefined,
      submits: submits || undefined,
      href: tag === "a" && anchor.href ? anchor.href : undefined,
      newTab: tag === "a" && anchor.target === "_blank" ? true : undefined,
      disabled: (input as HTMLInputElement).disabled || el.getAttribute("aria-disabled") === "true" || undefined,
    });
  }
  const text = clean(document.body?.innerText).slice(0, 6000);
  return {
    elements: out,
    forms: forms.map((f, key) => ({ key, action: f.getAttribute("action") ?? undefined, method: f.getAttribute("method") ?? undefined })),
    text,
  };
}

/** Runs in the page: re-describes one tagged element right before an action. */
function describeOne(ref: string): RawElement | null {
  const el = document.querySelector(`[data-agentlens-ref="${ref}"]`) as HTMLInputElement | null;
  if (!el) return null;
  const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
  const tag = el.tagName.toLowerCase();
  const labels = el.labels ? Array.from(el.labels).map((l) => clean(l.textContent)) : [];
  return {
    ref,
    tag,
    role: el.getAttribute("role") ?? "",
    name: clean(el.getAttribute("aria-label")) || clean(el.innerText).slice(0, 120) || labels[0] || "",
    inputType: tag === "input" ? (el.getAttribute("type") ?? "text").toLowerCase() : undefined,
    hints: [el.getAttribute("name"), el.id, el.getAttribute("autocomplete"), el.getAttribute("placeholder"), el.getAttribute("aria-label"), ...labels].map((h) => clean(h)).filter(Boolean),
  };
}

function visibleTextLength(html: string): number {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim().length;
}

export class PlaywrightDriver implements Driver {
  private browser?: Browser;
  private context?: BrowserContext;
  private page?: Page;
  private hooks: DriverHooks = { allowNavigation: () => true, precheck: () => ({ allow: true }) };
  private frameByPrefix = new Map<string, Frame>();
  private serverText = new WeakMap<Page, number>();
  private tabs = 0;

  constructor(private opts: BrowserOptions = {}) {}

  setHooks(h: DriverHooks): void {
    this.hooks = h;
  }

  private async ensure(): Promise<Page> {
    if (this.page) return this.page;
    const { chromium } = await import("playwright");
    this.browser = await chromium.launch({ headless: this.opts.headless ?? true, executablePath: this.opts.executablePath });
    this.context = await this.browser.newContext({
      viewport: this.opts.viewport ?? { width: 1280, height: 800 },
      locale: "en-SG",
      timezoneId: "Asia/Singapore",
      acceptDownloads: false,
      serviceWorkers: "block",
    });
    // When run from TypeScript sources (tsx/esbuild keepNames), functions passed to evaluate() reference a `__name`
    // helper that does not exist in the page. A no-op shim keeps them working; compiled builds don't need it.
    await this.context.addInitScript("globalThis.__name = globalThis.__name || ((f) => f);");
    await this.context.route("**/*", async (route) => {
      const req = route.request();
      let mainFrame = false;
      try {
        mainFrame = req.isNavigationRequest() && req.frame() === req.frame().page().mainFrame();
      } catch {
        mainFrame = false;
      }
      if (mainFrame && !this.hooks.allowNavigation(req.url())) return route.abort("blockedbyclient");
      return route.fallback();
    });
    this.context.on("page", (p) => this.adopt(p));
    const page = await this.context.newPage();
    return page;
  }

  private adopt(p: Page): void {
    this.tabs++;
    this.page = p;
    p.on("dialog", (d) => void d.dismiss().catch(() => undefined));
    p.on("response", (r) => {
      try {
        if (r.request().isNavigationRequest() && r.frame() === p.mainFrame() && r.request().resourceType() === "document") {
          void r
            .text()
            .then((t) => this.serverText.set(p, visibleTextLength(t)))
            .catch(() => undefined);
        }
      } catch {
        /* ignore */
      }
    });
  }

  async open(url: string): Promise<void> {
    const page = await this.ensure();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await this.settle();
  }

  private async settle(): Promise<void> {
    const page = this.page!;
    await page.waitForLoadState("load", { timeout: 8_000 }).catch(() => undefined);
    await page.waitForLoadState("networkidle", { timeout: 4_000 }).catch(() => undefined);
  }

  async snapshot(): Promise<PageState> {
    const page = this.page!;
    this.frameByPrefix.clear();
    const elements: ElementInfo[] = [];
    const forms: FormInfo[] = [];
    const frames: string[] = [];
    let text = "";
    const all = page.frames();
    for (const [fi, frame] of all.entries()) {
      const prefix = fi === 0 ? "" : `f${fi}`;
      if (fi > 0) {
        const u = frame.url();
        if (!u || u === "about:blank") continue;
        frames.push(u);
      }
      let res: Awaited<ReturnType<typeof collect>>;
      try {
        res = await frame.evaluate(collect, prefix);
      } catch {
        continue;
      }
      this.frameByPrefix.set(prefix, frame);
      const base = fi * 1000;
      for (const f of res.forms) forms.push({ index: base + f.key, action: f.action, method: f.method, fields: [] });
      for (const { formKey, ...el } of res.elements) {
        const e: ElementInfo = formKey !== undefined ? { ...el, form: base + formKey } : el;
        elements.push(e);
        if (e.form !== undefined) forms.find((f) => f.index === e.form)?.fields.push(e.ref);
      }
      text += fi === 0 ? res.text : res.text ? `\n[frame ${new URL(frame.url()).hostname}] ${res.text.slice(0, 2500)}` : "";
    }
    return {
      url: page.url(),
      title: await page.title().catch(() => ""),
      text: text.slice(0, 9000),
      elements,
      forms: forms.filter((f) => f.fields.length > 0),
      frames,
      tabs: this.tabs,
      serverTextChars: this.serverText.get(page),
    };
  }

  private locate(ref: string): { frame: Frame; selector: string } | null {
    const m = ref.match(/^(f\d+)?e\d+$/);
    if (!m) return null;
    const frame = this.frameByPrefix.get(m[1] ?? "");
    return frame ? { frame, selector: `[data-agentlens-ref="${ref}"]` } : null;
  }

  async perform(action: AgentAction): Promise<ActResult> {
    const page = this.page!;
    if (action.kind === "wait") {
      await page.waitForTimeout(Math.min(action.ms ?? 1500, 10_000));
      return { ok: true, message: "waited" };
    }
    if (action.kind === "scroll") {
      await page.mouse.wheel(0, action.direction === "up" ? -650 : 650);
      await page.waitForTimeout(400);
      return { ok: true, message: `scrolled ${action.direction ?? "down"}` };
    }
    if (action.kind === "back") {
      await page.goBack({ waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => undefined);
      await this.settle();
      return { ok: true, message: "went back" };
    }
    const loc = action.ref ? this.locate(action.ref) : null;
    if (!loc) return { ok: false, message: `unknown element ${action.ref}; take a fresh look at the page` };
    const live = await loc.frame.evaluate(describeOne, action.ref!).catch(() => null);
    if (!live) return { ok: false, message: `element ${action.ref} is gone; the page changed` };
    const verdict = this.hooks.precheck(action, live);
    if (!verdict.allow) return { ok: false, message: verdict.reason, blocked: verdict };

    const locator = loc.frame.locator(loc.selector).first();
    const tabsBefore = this.tabs;
    try {
      if (action.kind === "click") {
        await locator.click({ timeout: 8_000 });
      } else if (action.kind === "type") {
        await locator.fill(action.value ?? "", { timeout: 8_000 });
      } else if (action.kind === "select") {
        const v = action.value ?? "";
        await locator.selectOption({ label: v }, { timeout: 8_000 }).catch(() => locator.selectOption(v, { timeout: 8_000 }));
      }
    } catch (e) {
      return { ok: false, message: (e instanceof Error ? e.message : String(e)).split("\n")[0] };
    }
    await page.waitForTimeout(600);
    if (this.tabs > tabsBefore) await this.page!.waitForLoadState("domcontentloaded", { timeout: 20_000 }).catch(() => undefined);
    await this.settle();
    return { ok: true, message: `${action.kind} ${action.ref}${this.tabs > tabsBefore ? " (opened a new tab; now looking at it)" : ""}` };
  }

  async screenshot(file: string): Promise<boolean> {
    const buf = await this.capture();
    if (!buf) return false;
    await writeFile(file, buf);
    return true;
  }

  async capture(): Promise<Buffer | null> {
    if (!this.page) return null;
    return this.page.screenshot({ type: "jpeg", quality: this.opts.jpegQuality ?? 55, timeout: 10_000 }).catch(() => null);
  }

  async close(): Promise<void> {
    await this.context?.close().catch(() => undefined);
    await this.browser?.close().catch(() => undefined);
  }
}
