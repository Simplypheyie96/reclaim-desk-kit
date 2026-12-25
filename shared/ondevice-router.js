// A keyless AI route for the agent runtime: the browser's own built-in model.
//
// agent-manifest.json names https://on-device.local/v1 as a publisher-funded router, so
// the runtime calls it with no key (spec §4). Nothing is sent anywhere: this module
// answers those calls in the page with the Prompt API (Chrome's built-in Gemini Nano),
// in the OpenAI chat-completions streaming shape the runtime reads, tool calls included.
// Without built-in AI it answers in plain text, which the runtime shows as it is.
// When Reclaim's site-paid Otari route is switched on (ai-proxy.js), a browser without
// built-in AI passes the call there instead, so the chat still works with no key.
// A visitor who adds their own key in the settings goes to the manifest's byok_router.

import { AI_PROXY } from "./ai-proxy.js";
import { ConfirmAction } from "./confirm-action.js";
import { Icons } from "./icons.js";
import { upsertByokProfile } from "../runtime/byok.js";
import { API_KEY_PROVIDERS } from "../runtime/ui.js";

export const ON_DEVICE_BASE = "https://on-device.local/v1";
export const ON_DEVICE_MODEL = "chrome-built-in";

const NO_AI = "This browser has no built-in AI, so the chat needs yours. Open AI model settings and paste your own key (OpenAI, Anthropic, Google, Groq or OpenRouter), or connect OpenRouter or Otari.";
const DOWNLOADING = "Chrome is still getting its built-in AI ready on this device. Try again in a few minutes, or connect a different model in AI model settings.";

export class OnDeviceRouter {
  /** True when this browser has the Prompt API at all. */
  static present() {
    return typeof globalThis.LanguageModel !== "undefined";
  }

  /** "available", "downloadable", "downloading" or "unavailable". */
  static async availability() {
    if (!OnDeviceRouter.present()) return "unavailable";
    try {
      return await globalThis.LanguageModel.availability({ expectedInputs: [{ type: "text", languages: ["en"] }], expectedOutputs: [{ type: "text", languages: ["en"] }] });
    } catch {
      return "unavailable";
    }
  }

  /** Start the model download from a click, when Chrome offers one. */
  static async prepare() {
    if ((await OnDeviceRouter.availability()) === "downloadable") {
      try {
        const session = await globalThis.LanguageModel.create();
        session.destroy();
      } catch {
        // Needs a click on the page; the next chat message tries again.
      }
    }
  }

  static text(status, body) {
    return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }

  static json(body) {
    return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
  }

  /** An SSE response with the chunks the runtime's reader expects. */
  static stream(chunks) {
    const lines = chunks.map((c) => `data: ${JSON.stringify({ model: ON_DEVICE_MODEL, ...c })}\n\n`).join("") + "data: [DONE]\n\n";
    return new Response(lines, { headers: { "Content-Type": "text/event-stream" } });
  }

  /** One assistant message, as a model would send it. */
  static say(text) {
    return OnDeviceRouter.stream([
      { choices: [{ index: 0, delta: { content: text } }] },
      { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
    ]);
  }

  /** Tools in one line each: name, the first sentence of what it does, its inputs. */
  static toolList(tools) {
    return (tools || []).map((t) => {
      const f = t.function || {};
      const first = String(f.description || "").split(/(?<=\.)\s/)[0].slice(0, 220);
      const props = f.parameters?.properties || {};
      const required = new Set(f.parameters?.required || []);
      const args = Object.entries(props).map(([k, v]) => {
        const kind = v.enum ? v.enum.join("|") : v.type || "any";
        return `${k}${required.has(k) ? "" : "?"}: ${kind}`;
      }).join(", ");
      return `- ${f.name}(${args}): ${first}`;
    }).join("\n");
  }

  /** The conversation after the system message, as plain text. */
  static transcript(messages) {
    return messages.filter((m) => m.role !== "system").map((m) => {
      if (m.role === "tool") return `TOOL RESULT (${m.name || m.tool_call_id || "tool"}): ${String(m.content).slice(0, 1800)}`;
      if (m.role === "assistant" && m.tool_calls?.length) {
        return m.tool_calls.map((c) => `ASSISTANT CALLED ${c.function?.name} WITH ${c.function?.arguments}`).join("\n");
      }
      const who = m.role === "user" ? "USER" : "ASSISTANT";
      const text = typeof m.content === "string" ? m.content : JSON.stringify(m.content);
      return `${who}: ${text}`;
    }).join("\n\n");
  }

  /** The system prompt, shortened from the middle when it would not fit. */
  static system(messages, tools, limit) {
    let system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    if (system.length > limit) {
      system = `${system.slice(0, Math.floor(limit * 0.7))}\n…\n${system.slice(-Math.floor(limit * 0.3))}`;
    }
    const names = (tools || []).map((t) => t.function?.name).filter(Boolean);
    return `${system}

You can call these tools:
${OnDeviceRouter.toolList(tools) || "(none)"}

Answer with JSON only: {"action":"reply","text":"..."} to answer the user, or {"action":"call","tool":"<one of: ${names.join(", ")}>","arguments":{...}} to call one tool. Call a tool before stating facts it would give. Never invent tool results.`;
  }

  /**
   * Which AI runs the agent once the runtime has booted: "key" (the visitor's own key),
   * "browser" (Chrome's built-in AI, which the visitor picked) or "none" (connect one first).
   */
  static stateOf(engine) {
    const key = engine?.byokKey && engine.byokKey !== "demo";
    if (!key) return "none";
    return String(engine.top?.llm?.baseUrl || "").startsWith(ON_DEVICE_BASE) ? "browser" : "key";
  }

  /** True when this browser can run Chrome's built-in AI now or after a download. */
  static async offered() {
    return ["available", "downloadable", "downloading"].includes(await OnDeviceRouter.availability());
  }

  /**
   * Pick Chrome's built-in AI: saved as an AI setup whose router is this page's on-device
   * address, answered in the page. Its placeholder key never leaves the page.
   */
  static choose() {
    upsertByokProfile({ name: "Chrome built-in AI", router: ON_DEVICE_BASE, model: ON_DEVICE_MODEL, key: "on-device" });
    OnDeviceRouter.prepare();
    location.reload();
  }

  /** Which AI will answer a visitor with no key: "browser", "otari", "downloading" or "none". */
  static async expected() {
    const state = await OnDeviceRouter.availability();
    if (state === "available") return "browser";
    if (AI_PROXY) return "otari";
    return state === "unavailable" ? "none" : "downloading";
  }

  /** The page's status line for each route. */
  static STATUS = {
    browser: "Online · AI in your browser",
    otari: "Online · AI by Otari",
    downloading: "Your browser is getting its AI ready",
    none: "No AI in this browser · connect your AI key below",
    key: "Online · your own AI key",
  };

  /** What the settings panel's "In use" line says for each keyless route. */
  static IN_USE = {
    browser: "In use: Chrome's built-in AI, free and private in your browser · no key needed",
    otari: "In use: Otari, paid for by Reclaim with a daily limit · no key needed",
    downloading: "In use: Chrome's built-in AI, still downloading · or add your own key below",
    none: "In use: no AI yet · this browser has no built-in AI, so connect Otari or OpenRouter, or paste your own key below",
  };

  /**
   * The runtime's "In use" line reads "paid for by this site" whenever the manifest marks the
   * default route keyless. Reclaim's keyless route is the visitor's own browser, so say which
   * AI really answers instead. A visitor's own key keeps the runtime's own line.
   */
  static keepInUseHonest(root = document) {
    const el = root.querySelector("#ns-in-use");
    if (!el) return;
    const fix = async () => {
      if (!/paid for by this site/.test(el.textContent)) return;
      const text = OnDeviceRouter.IN_USE[await OnDeviceRouter.expected()];
      if (text && el.textContent !== text) el.textContent = text;
    };
    new MutationObserver(fix).observe(el, { childList: true, characterData: true, subtree: true });
    fix();
  }

  /** Say which AI answers, for the page's status line: "browser" or "otari". */
  static announce(route) {
    if (OnDeviceRouter.route === route) return;
    OnDeviceRouter.route = route;
    globalThis.dispatchEvent?.(new CustomEvent("reclaim:ai-route", { detail: route }));
  }

  /** Reclaim's site-paid Otari route, for browsers without built-in AI. */
  static viaOtari(body, signal) {
    OnDeviceRouter.announce("otari");
    return OnDeviceRouter.passthrough(`${AI_PROXY}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  }

  static async complete(body, signal) {
    const state = await OnDeviceRouter.availability();
    if (state !== "available") {
      if (state !== "unavailable") OnDeviceRouter.prepare();
      if (AI_PROXY) return OnDeviceRouter.viaOtari(body, signal);
      // A chat answer (HTTP 200), not an error: the visitor reads how to bring their own AI in the chat itself.
      return OnDeviceRouter.say(state === "unavailable" ? NO_AI : DOWNLOADING);
    }
    OnDeviceRouter.announce("browser");
    const tools = body.tools || [];
    const names = tools.map((t) => t.function?.name).filter(Boolean);
    const schema = {
      type: "object",
      required: ["action"],
      properties: {
        action: { type: "string", enum: names.length ? ["reply", "call"] : ["reply"] },
        text: { type: "string" },
        tool: names.length ? { type: "string", enum: names } : { type: "string" },
        arguments: { type: "object" },
      },
    };
    let session;
    try {
      let limit = 5000;
      for (;;) {
        session = await globalThis.LanguageModel.create({
          initialPrompts: [{ role: "system", content: OnDeviceRouter.system(body.messages || [], tools, limit) }],
          signal,
        });
        const room = session.inputQuota - session.inputUsage;
        if (room > 1200 || limit < 1500) break;
        session.destroy();
        limit = Math.floor(limit * 0.6);
      }
      const prompt = `${OnDeviceRouter.transcript(body.messages || [])}\n\nReply with the JSON for your next step.`;
      const raw = await session.prompt(prompt, { responseConstraint: schema, signal });
      let step;
      try {
        step = JSON.parse(raw);
      } catch {
        step = { action: "reply", text: String(raw) };
      }
      if (step.action === "call" && names.includes(step.tool)) {
        return OnDeviceRouter.stream([
          { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: `call_${Date.now().toString(36)}`, type: "function", function: { name: step.tool, arguments: JSON.stringify(step.arguments || {}) } }] } }] },
          { choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] },
        ]);
      }
      return OnDeviceRouter.stream([
        { choices: [{ index: 0, delta: { content: String(step.text || "I don't have an answer to that.") } }] },
        { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
      ]);
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      if (error?.name === "QuotaExceededError") {
        return OnDeviceRouter.text(413, "This conversation is too long for the built-in AI. Start a new chat, or connect a different model in AI model settings.");
      }
      return OnDeviceRouter.text(500, `The built-in AI could not answer (${error?.message || error}). Try again, or connect a different model in AI model settings.`);
    } finally {
      session?.destroy();
    }
  }

  /**
   * Free OpenRouter models that follow tool calls and JSON, tried in turn when the visitor's
   * free model is busy (checked against OpenRouter's model list on 22 Dec).
   */
  static FREE_FALLBACKS = [
    "google/gemma-4-31b-it:free",
    "google/gemma-4-26b-a4b-it:free",
    "nvidia/nemotron-3.5-super-vl:free",
    "z-ai/glm-5.3:free",
    "recursive/flint-v1.1:free",
    "particle-ai/particle-1:free",
  ];

  /** The ones that can also read a picture: a call with a picture is handed only to these. */
  static FREE_SEEING = [...OnDeviceRouter.FREE_FALLBACKS.slice(0, 3), "particle-ai/particle-1:free", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"];

  /**
   * For each model a pasted key starts on (and its near neighbours), the ones to try when it is busy, best first.
   * Same provider, same key, and never a dearer one than the visitor's pick (each provider's own price list, 25 Dec).
   * The Gemini ones are also all free on a free Google key. Matched by the name alone, so "models/gemini-…" at
   * Google and "anthropic:claude-…" at Otari find their row too and keep their prefix.
   */
  static CHEAPER = {
    "gemini-3.8-flash": ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.1-flash-lite"],
    "gemini-3.6-flash": ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
    "gemini-3.5-flash-lite": ["gemini-3.1-flash-lite"],
    "gpt-oss-120b": ["gpt-oss-20b"],
    "gpt-5.5": ["gpt-6.1-terra", "gpt-6-luna"],
    "gpt-6.3-astra": ["gpt-6.2-sol", "gpt-6.1-terra"],
    "gpt-6.2-sol": ["gpt-6.1-terra", "gpt-6-luna"],
    "gpt-6.1-terra": ["gpt-6-luna"],
    "claude-fable-5-2": ["claude-opus-5-6", "claude-sonnet-5-6"],
    "claude-opus-5-6": ["claude-sonnet-5-6", "claude-haiku-5-5"],
    "claude-sonnet-5-6": ["claude-haiku-5-5"],
    "claude-sonnet-5-5": ["claude-haiku-5-5"],
    "claude-sonnet-5": ["claude-haiku-5-5"],
    "claude-sonnet-4-6": ["claude-sonnet-5-6", "claude-haiku-5-5"],
  };

  /** The models that can answer this call instead of the visitor's pick, with the same key. */
  static standIns(url, model, picture = false) {
    const pick = String(model || "");
    if (/openrouter\.ai/.test(url) && /:free$/.test(pick)) return picture ? OnDeviceRouter.FREE_SEEING : OnDeviceRouter.FREE_FALLBACKS;
    const [, prefix, name] = /^(.*[/:])?(.*)$/.exec(pick);
    return (OnDeviceRouter.CHEAPER[name] || []).map((m) => `${prefix || ""}${m}`);
  }

  /** Otari and OpenRouter carry many makers' models and publish each one's price, so their own list can name a stand-in. */
  static LISTED = /^https:\/\/(?:[\w-]+\.)*(?:otari|openrouter)\.ai\//;
  static lists = new Map();

  /** Up to three models from the provider's list that use tools and cost no more than the pick; other makers' first. */
  static async listed(original, url, init, pick) {
    if (!OnDeviceRouter.LISTED.test(url)) return [];
    const id = `${url} ${pick}`;
    if (!OnDeviceRouter.lists.has(id)) {
      const auth = new Headers(init.headers).get("authorization");
      let models = [];
      try {
        const res = await original(url.replace(/\/chat\/completions$/, "/models"), { headers: auth ? { authorization: auth } : {}, signal: AbortSignal.timeout(8000) });
        if (res.ok) models = (await res.json()).data || [];
      } catch { /* no list, no stand-in */ }
      const price = (m) => [m.pricing?.input_price_per_million ?? m.pricing?.prompt * 1e6, m.pricing?.output_price_per_million ?? m.pricing?.completion * 1e6].map(Number);
      const own = models.find((m) => m.id === pick), [maxIn, maxOut] = own ? price(own) : [], maker = (m) => String(m).split(/[/:]/)[0];
      const fit = models.filter((m) => { const [i, o] = price(m); return m.id !== pick && !/:free$/.test(m.id) && m.supported_parameters?.includes("tools") && i > 0 && i <= maxIn && o <= maxOut; });
      fit.sort((a, b) => (maker(a.id) === maker(pick)) - (maker(b.id) === maker(pick)) || price(b)[1] - price(a)[1]);
      OnDeviceRouter.lists.set(id, fit.slice(0, 3).map((m) => m.id));
    }
    return OnDeviceRouter.lists.get(id);
  }

  /** The day's free requests are used up: OpenRouter's "per-day", Google's "…PerDay…", Groq's "per day (RPD)". */
  static spent(text) { return /per-day|PerDay|quota_exceeded|per day|\((?:RPD|TPD)\)/.test(String(text)); }

  /** The account itself is out of money or at its spending limit: OpenAI and Anthropic say it with 429, Otari with 403. */
  static broke(text) { return /credit_balance_exhausted|insufficient_(?:quota|funds)|spend_limit|usage_limit_exceeded|budget_exceeded|budget limit|budget remaining/.test(String(text)); }

  /** Busy or broken for now: 429, any 5xx (Anthropic's "overloaded" is 529), and Groq's 498. */
  static busy(res) { return res.status === 429 || res.status === 498 || res.status >= 500; }

  /** This model can't answer but another one may: busy, or no longer offered (404). */
  static passOn(res) { return OnDeviceRouter.busy(res) || res.status === 404; }

  /** An error in place of an answer, as a response with that error's own code. */
  static failed(error) {
    const code = Number(error?.code);
    return new Response(JSON.stringify({ error }), { status: code >= 400 && code < 600 ? code : 503, headers: { "Content-Type": "application/json" } });
  }

  /**
   * A streamed answer, handed on once its first piece is in. Until then the provider may only have said "OK" and be
   * keeping the line open, or be about to send an error where the answer should be.
   */
  static async started(res) {
    if (!res.ok || !res.body) return res;
    const reader = res.body.getReader(), dec = new TextDecoder(), pieces = [];
    let text = "", done = false;
    while (!done && !/^data:.*\n/m.test(text)) {
      const step = await reader.read(); done = step.done;
      if (step.value) { pieces.push(step.value); text += dec.decode(step.value, { stream: true }); }
    }
    let first = null;
    try { first = JSON.parse(/^data:\s*(\{.*\})\s*$/m.exec(text)?.[1] || "null"); } catch { /* not JSON: the runtime reads it as it is */ }
    if (first?.error && !first.choices?.length) { reader.cancel().catch(() => {}); return OnDeviceRouter.failed(first.error); }
    if (!text) return OnDeviceRouter.failed({ message: "The model sent an empty answer." });
    return new Response(new ReadableStream({
      start(c) { for (const p of pieces) c.enqueue(p); if (done) c.close(); },
      async pull(c) { const step = await reader.read(); if (step.done) c.close(); else c.enqueue(step.value); },
      cancel(why) { return reader.cancel(why); },
    }), { status: res.status, statusText: res.statusText, headers: res.headers });
  }

  /**
   * One model call with a time limit. A model that hangs in silence (no "busy" reply) would otherwise
   * keep the page on "Reading your message" for minutes. A streamed answer only has to start in time,
   * so a long answer is never cut off; any other answer has to arrive in full.
   */
  static async attempt(original, input, init, ms) {
    const ctl = new AbortController(), outer = init.signal;
    if (outer) { if (outer.aborted) ctl.abort(); else outer.addEventListener("abort", () => ctl.abort(), { once: true }); }
    const timer = setTimeout(() => ctl.abort(), ms);
    let streamed = false;
    try { streamed = JSON.parse(init.body || "{}").stream === true; } catch {}
    try {
      const res = await original(input, { ...init, signal: ctl.signal });
      if (streamed) return await OnDeviceRouter.started(res);
      const text = await res.text();
      let error = null;
      try { const o = JSON.parse(text); if (res.ok && o?.error && !o.choices?.length) error = o.error; } catch {}
      return error ? OnDeviceRouter.failed(error) : new Response(text, { status: res.status, statusText: res.statusText, headers: res.headers });
    }
    catch (e) {
      if (outer?.aborted) throw e;
      if (ctl.signal.aborted) return new Response(JSON.stringify({ error: { message: `The model gave no answer in ${ms / 1000} seconds.` } }), { status: 504, headers: { "Content-Type": "application/json", "X-Reclaim-Timeout": "1" } });
      // An overloaded provider often leaves out the header a browser needs to read its reply, so all the page sees is a failed request.
      if (e instanceof TypeError && globalThis.navigator?.onLine !== false) return new Response(JSON.stringify({ error: { message: "The provider's reply couldn't be read." } }), { status: 520, headers: { "Content-Type": "application/json" } });
      throw e;
    } finally { clearTimeout(timer); }
  }

  /** Tell the page which model is being tried now, so a wait is never silent. */
  static waiting(model, why) { try { dispatchEvent(new CustomEvent("ai-wait", { detail: { model: String(model || "").replace(/:free$/, "").replace(/^.*[/:]/, ""), why } })); } catch {} }

  /** Hosts that refused "answer in JSON" (Anthropic does): they are asked in words alone. */
  static plain = new Set();

  /**
   * Every model call of a visitor's own key goes through here. A model that is busy, silent or used up for the day
   * hands the call to the next one the same key can use, at once; if none can answer, the pick is asked twice more
   * a few seconds later. Other requests pass straight on.
   */
  static async withRetry(original, url, input, init) {
    const isModelCall = url && /\/chat\/completions$/.test(url) && (init.method || "GET").toUpperCase() === "POST";
    if (!isModelCall) return original(input, init);
    let body = null;
    try { body = JSON.parse(init.body || "{}"); } catch { body = null; }
    const pick = body?.model, host = new URL(url).host, free = /openrouter\.ai/.test(url) && /:free$/.test(pick || "");
    const list = body ? OnDeviceRouter.standIns(url, pick, /"image_url"/.test(init.body)) : [];
    const as = (model) => {
      if (!body) return init;
      const next = { ...body, model };
      if (OnDeviceRouter.plain.has(host)) delete next.response_format;
      const text = JSON.stringify(next);
      // Gemini checks that its own signature comes back on a tool call. One made by another Gemini model would be
      // refused, so once a stand-in has answered, Google's own "skip the check" value goes in its place.
      return { ...init, body: OnDeviceRouter.mixed || model !== pick ? text.replace(/("thought_signature":)"(?:[^"\\]|\\.)*"/g, '$1"skip_thought_signature_validator"') : text };
    };
    const ask = async (model, ms) => {
      let res = await OnDeviceRouter.attempt(original, input, as(model), ms);
      if (res.status === 400 && body?.response_format && !OnDeviceRouter.plain.has(host)) {
        OnDeviceRouter.plain.add(host);
        const again = await OnDeviceRouter.attempt(original, input, as(model), ms);
        if (again.status === 400) OnDeviceRouter.plain.delete(host); // the format wasn't what it refused
        res = again;
      }
      // No money is one answer everywhere, so the page can say what to do about it.
      if ((res.status === 429 || res.status === 403) && OnDeviceRouter.broke(await res.clone().text().catch(() => ""))) return new Response(res.body, { status: 402, headers: res.headers });
      return res;
    };
    const spent = async (r) => r.status === 429 && OnDeviceRouter.spent(await r.clone().text().catch(() => ""));
    // Free models get 20 s to start answering, other models with a stand-in 30 s, and one with none a minute.
    const more = OnDeviceRouter.LISTED.test(url) && !free;
    const limit = free || /generativelanguage\.googleapis\.com/.test(url) && list.length ? 20000 : list.length || more ? 30000 : 60000;
    const stop = Date.now() + 80000; // never more than about a minute and a half in all
    // Start on the model that answered last time, so later turns skip the busy ones.
    const known = [pick, ...list, ...(OnDeviceRouter.lists.get(`${url} ${pick}`) || [])];
    const first = known.includes(OnDeviceRouter.freeModel) ? OnDeviceRouter.freeModel : pick;
    let res = await ask(first, limit);
    let out = await spent(res);
    // OpenRouter counts a day's free requests for the whole account, so every free model would say the same: stop
    // here. Google and Groq count them for each model, so the next one may still answer.
    if (out && (free || !list.length)) return res;
    // Also clears a name left from an earlier key: the page shows this one as the model that answered.
    if (res.ok) OnDeviceRouter.freeModel = first === pick ? null : first;
    if (OnDeviceRouter.passOn(res)) {
      const others = [...new Set([...(free ? [] : [pick]), ...list, ...(free ? [] : await OnDeviceRouter.listed(original, url, init, pick))])].filter((m) => m !== first);
      for (const model of others) {
        if (init.signal?.aborted || Date.now() > stop) return res;
        OnDeviceRouter.waiting(model, res.status === 504 ? "slow" : "busy");
        const next = await ask(model, limit);
        if (next.ok) { OnDeviceRouter.freeModel = model; OnDeviceRouter.mixed = true; return next; }
        if (next.status === 401 || next.status === 402) return next;
        // Any other refusal means this key can't use that stand-in, or it is retired: it is passed over, and never
        // stands in for "busy", which is what the visitor needs to hear.
        if (OnDeviceRouter.busy(next)) { out = out && await spent(next); res = next; }
      }
      if (out) return res; // every model has used up its day
    }
    for (const wait of [3000, 6000]) {
      // A model that gave no answer at all is not asked the same thing again.
      if (!OnDeviceRouter.busy(res) || init.signal?.aborted || Date.now() > stop || res.headers.get("X-Reclaim-Timeout")) break;
      const after = Number(res.headers.get("Retry-After")) * 1000;
      await new Promise((ok) => setTimeout(ok, after > 0 && after <= 10000 ? after : wait));
      if (init.signal?.aborted) break;
      OnDeviceRouter.waiting(pick, "retry");
      res = await ask(pick, Math.min(limit, 20000)); // it has just said it is busy, so silence now is not worth a minute
    }
    return res;
  }

  /**
   * The runtime's Delete setup sits inside Advanced settings (and the search page's key panel
   * hides it), yet a visitor must always be able to remove a saved key (spec §4). Put a
   * "Remove my key" button under the key field (and its "Manage this key" link) whenever a setup is saved.
   */
  static showRemoveKey(root = document) {
    const line = root.querySelector("#ns-in-use"), profile = root.querySelector("#ns-profile"), del = root.querySelector("#ns-delete-profile");
    if (!line || !profile || !del || root.querySelector(".rc-remove-key")) return;
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "ghost rc-remove-key"; btn.innerHTML = `${Icons.svg("delete-bin")}<span>Remove my key</span>`;
    // The runtime also keeps this tab's copy of the key in sessionStorage; removing must clear it too,
    // or the page goes on using the key. Then start again from a clean page.
    btn.addEventListener("click", async () => {
      if (!await OnDeviceRouter.askRemoveKey()) return;
      del.dataset.asked = "1";
      del.click();
      for (const k of Object.keys(sessionStorage)) if (k.startsWith("nsweb-byok-")) sessionStorage.removeItem(k);
      const key = root.querySelector("#ns-key");
      if (key) key.value = "";
      location.reload();
    });
    (root.querySelector(".ns-otari-key") || root.querySelector("#ns-key")?.closest("label") || line).after(btn);
    // The runtime's own Delete setup removes a saved key at once: ask first there too.
    del.addEventListener("click", async (event) => {
      if (del.dataset.asked) { delete del.dataset.asked; return; }
      event.stopImmediatePropagation();
      event.preventDefault();
      if (await OnDeviceRouter.askRemoveKey()) { del.dataset.asked = "1"; del.click(); }
    }, true);
    // Shown while any key is in use: a saved setup, or this tab's own copy of one.
    const sync = () => { btn.hidden = !profile.value && !Object.keys(sessionStorage).some((k) => k.startsWith("nsweb-byok-key") || k.startsWith("nsweb-byok-tab-key")); };
    new MutationObserver(sync).observe(profile, { childList: true, subtree: true, attributes: true });
    profile.addEventListener("change", sync);
    sync();
  }

  /** Removing a saved key can't be taken back here (it must be pasted again), so it always asks first. */
  static askRemoveKey() {
    return ConfirmAction.ask({}, {
      title: "Remove your AI key?",
      sentence: "This browser forgets your key and its setup. To use your AI again, you paste the key again.",
      confirm: "Remove my key", decline: "Keep my key", removes: true, rows: () => [],
    });
  }

  /** An OpenAI key from before "sk-proj-": plain "sk-" and no other provider's prefix. */
  static olderOpenAIKey(key) {
    return /^sk-[A-Za-z0-9_-]{20,}$/.test(String(key || "").trim()) && !/^sk-(ant|or|proj|svcacct)-/.test(String(key).trim());
  }

  /**
   * The runtime knows OpenAI keys only by "sk-proj-" and "sk-svcacct-"; an older "sk-" key would go to the
   * default router (Otari). When one is pasted, fill in OpenAI's address and model, as for a newer key.
   */
  static routeOlderOpenAIKeys(root = document) {
    if (root.__olderOpenAI) return;
    root.__olderOpenAI = true;
    const openai = API_KEY_PROVIDERS.find((p) => p.name === "OpenAI");
    root.addEventListener("input", (event) => {
      if (event.target?.id !== "ns-key" || !openai || !OnDeviceRouter.olderOpenAIKey(event.target.value)) return;
      const scope = event.target.closest("form, .ns-settings, dialog") || document;
      const router = scope.querySelector("#ns-router"), model = scope.querySelector("#ns-model");
      if (router && (!router.value.trim() || /otari/.test(router.value))) { router.value = openai.router; router.dispatchEvent(new Event("input", { bubbles: true })); }
      if (model && !model.value.trim()) { model.value = openai.model; model.dispatchEvent(new Event("input", { bubbles: true })); }
    });
  }

  /** The runtime shows a provider error as "LLM HTTP 429: {raw JSON}". Say it in one plain line. */
  static ERRORS = {
    401: "The AI provider didn't accept this key. Check it in AI model settings.",
    403: "The AI provider didn't accept this key. Check it in AI model settings.",
    402: "This AI account is out of credit. Add credit, or use another key in AI model settings.",
    429: "The AI model is busy right now (free models often are). Try again in a minute, or pick another model or your own paid key in AI model settings.",
  };

  static keepErrorsPlain(root = document) {
    const msgs = root.querySelector("#ns-msgs");
    if (!msgs) return;
    const fix = () => {
      for (const el of msgs.querySelectorAll(".ns-msg.bot")) {
        const m = /LLM HTTP (\d{3}):/.exec(el.textContent);
        if (!m) continue;
        el.textContent = OnDeviceRouter.ERRORS[m[1]] || `The AI provider couldn't answer (error ${m[1]}). Try again, or change the model in AI model settings.`;
      }
    };
    new MutationObserver(fix).observe(msgs, { childList: true, subtree: true, characterData: true });
    fix();
  }

  /**
   * One press sends a message once. The runtime reads the provider's model list before it takes a message, and until
   * then the words stay in the box with Send still on, so a second press sent them again. This holds Send, and says
   * so, until the message is in the chat or the runtime asks for something else.
   */
  static sendOnce(root = document) {
    const app = root.querySelector("#agent-app"), input = root.querySelector("#ns-input"), send = root.querySelector("#ns-send");
    if (!app || !input || !send) return;
    let held = false;
    const press = (event) => {
      if (held) { event.preventDefault(); event.stopImmediatePropagation(); return; }
      if (!input.value.trim() || send.classList.contains("ns-send-steering")) return;
      held = true;
      send.disabled = true;
      send.textContent = "Sending…";
      const release = () => {
        watch.disconnect();
        clearTimeout(late);
        held = false;
        send.disabled = false;
        if (send.textContent === "Sending…") send.textContent = "Send";
      };
      const watch = new MutationObserver(release);
      const late = setTimeout(release, 30000);
      // After this press has been handled: a new message or a warning in the chat, or the settings opening.
      watch.observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
      watch.takeRecords();
    };
    send.addEventListener("click", press, true);
    input.addEventListener("keydown", (event) => { if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) press(event); }, true);
  }

  /** Answer runtime calls to ON_DEVICE_BASE; pass every other request through. */
  static install() {
    if (globalThis.__onDeviceRouter) return;
    globalThis.__onDeviceRouter = true;
    const original = globalThis.fetch.bind(globalThis);
    OnDeviceRouter.passthrough = original;
    globalThis.fetch = async (input, init = {}) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url;
      if (!url || !url.startsWith(ON_DEVICE_BASE)) return OnDeviceRouter.withRetry(original, url, input, init);
      const path = url.slice(ON_DEVICE_BASE.length);
      if (path.startsWith("/models")) return OnDeviceRouter.json({ data: [{ id: ON_DEVICE_MODEL, object: "model" }] });
      if (path.startsWith("/chat/completions") && (init.method || "GET").toUpperCase() === "POST") {
        return OnDeviceRouter.complete(JSON.parse(init.body || "{}"), init.signal);
      }
      return OnDeviceRouter.text(404, "Not found.");
    };
  }
}

if (typeof window !== "undefined" && typeof globalThis.fetch === "function") {
  OnDeviceRouter.install();
}
