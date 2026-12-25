// The one place a lost-property desk site is built. build.mjs uses it for the five fictional desks
// and the join kit (desk-kit/setup.mjs) uses it for a real desk, so both stay identical.
// It also holds the helpers the traveller build shares (manifest, hocon, grounding, prepare).
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash, randomBytes } from "node:crypto";

/**
 * What a desk's answer may carry back upstream (spec 2.1), by the names its actions return: a
 * possible match (ref, kind, colour, foundOn, area, score, proofQuestions) and the proof verdict
 * (verified, triesLeft, tooFew, visit, pickupOnly). "item" is the release record, filled only
 * when verified is true. Never the log, the brand or the private proof facts.
 */
export const UPSTREAM_FIELDS = ["ref", "kind", "colour", "foundOn", "area", "score", "proofQuestions", "verified", "triesLeft", "tooFew", "visit", "pickupOnly", "item"];

/** The rule strings come from the skill's own template, so they never drift from it. */
export function loadRules(skillDir) {
  const template = readFileSync(join(skillDir, "templates/network.hocon"), "utf8");
  const ruleText = (name) => {
    const match = template.match(new RegExp(`"${name}": """(\\n[\\s\\S]*?)"""`));
    if (!match) throw new Error(`No ${name} in templates/network.hocon`);
    return match[1];
  };
  const head = ruleText("grounding_rules").split("\nTODO:")[0];
  return {
    PARTNER_RULES: ruleText("partner_rules"),
    CRUSE_RULES: ruleText("cruse_rules"),
    grounding: (cannot, readAction) => `${head}
${cannot}
When the visitor asks for something this site cannot do, say so plainly. Then give what the page offers instead, such as a partner's link or a phone number, from website_${readAction}.
`,
  };
}

export function hocon(o) {
  // JSON is valid HOCON; long strings stay readable with triple quotes.
  return JSON.stringify(o, null, 4).replace(/"((?:[^"\\]|\\.)*\\n(?:[^"\\]|\\.)*)"/g, (m, s) => `"""${JSON.parse(`"${s}"`)}"""`);
}

export function manifest({ brand, network, front, description, samples, tools, peers, theme, bridge = true }) {
  return {
    brand,
    networks: [{ name: network, front_man: front, hocon: `./${network}.network.json`, description, tags: ["agentified-website", "lost-and-found"], sample_queries: samples }],
    llm_router: {
      base_url: "https://api.otari.ai/api/v1",
      mock: false,
      publisher_funded: false,
      byok_router: "https://api.otari.ai/api/v1",
      note: "The visitor's own AI runs the agent: they connect Otari or OpenRouter, or paste their own key, which stays in their browser and goes only to the router they chose. Chrome's built-in AI is offered as a choice in the AI settings when the browser has it. This site supplies no tokens.",
    },
    allowed_peers: peers,
    peer_policy: { mode: "closed", deny_origins: [], note: peers.length ? "Calls only the lost-property desks in allowed_peers, each after the visitor agrees, plus page-local actions." : "Calls no other sites; other sites may call this desk through its bridge." },
    agent_mcp: { protocol: "nsdeploy-agent-mcp/v1", network, front_man: front, available: false, reason: "This is a static bundle; a public MCP facade requires an application host." },
    theme: { primary: theme },
    linking: { protocol: "nsdeploy-link/v1", exports: [{ network, front_man: front, aliases: [network, front], url: network }], imports: [], link_updates: { mode: "browser-local" } },
    deployment: { mode: "static", self_contained_runtime: true, browser_mock: false, direct_byok: true, direct_mcp_requires_cors: true, public_mcp_facade: false },
    actions: { version: 1, module: "./site-actions.js", ...(bridge ? { bridge: "./bridge/action-bridge.html" } : {}), agentTools: tools },
  };
}

/** Copy a site source, shared/, the runtime and (with tests) the skill's test stubs into dir. */
export function prepare({ dir, source, sharedDir, skillDir, aiProxy, tests = true }) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  cpSync(source, dir, { recursive: true, filter: (from) => tests || !/[\\/]tests([\\/]|$)/.test(from.slice(source.length)) });
  cpSync(sharedDir, join(dir, "shared"), { recursive: true });
  writeFileSync(join(dir, "shared/ai-proxy.js"), `// Written by build.mjs from ai-proxy.json: the site-paid AI route (workers/otari-proxy), or "" while it is off.\nexport const AI_PROXY = ${JSON.stringify(aiProxy)};\n`);
  cpSync(join(skillDir, "runtime"), join(dir, "runtime"), { recursive: true });
  // The skill's helper stubs; our own agentified.test.mjs (copied from source/tests above) stays.
  if (tests) cpSync(join(skillDir, "templates/tests"), join(dir, "tests"), { recursive: true, filter: (from) => !from.endsWith("agentified.test.mjs") });
}

/** Google Fonts for a desk: its own typeface (brand.font, a css2 family spec) plus the page's fixed faces. */
export function fontsHref(brand = {}) {
  const fixed = ["Cormorant+Garamond:wght@400;500", "Inter:wght@400;500;600;700", "JetBrains+Mono:wght@400;500"];
  const own = brand.font && !fixed.some((f) => f.split(":")[0] === brand.font.split(":")[0]) ? [brand.font] : [];
  return `https://fonts.googleapis.com/css2?${[...own, ...fixed].map((f) => `family=${f}`).join("&")}&display=swap`;
}

/** The desk's index.html: the shell with its layout's nav and public half (desk-template/layouts/). */
function deskPage(outDir, DESK, travellerUrl, siteOrigin = "", ogImage = "") {
  const layout = DESK.brand?.layout || "service";
  const [nav, pub] = readFileSync(join(outDir, "layouts", `${layout}.html`), "utf8").split("<!-- public -->");
  const family = (DESK.brand?.font || "Inter").split(":")[0].replaceAll("+", " ");
  const photo = DESK.brand?.photo ? `https://images.unsplash.com/${DESK.brand.photo}?auto=format&amp;fit=crop&amp;q=70` : "";
  fill(join(outDir, "index.html"), {
    NAV: nav.split("<!-- nav -->")[1].trim(),
    PUBLIC: pub.replace(/\n+$/, ""),
    LAYOUT: layout,
    FONT_FAMILY: `"${family}", system-ui, sans-serif`,
    FONTS_HREF: fontsHref(DESK.brand).replaceAll("&", "&amp;"),
    PHOTO: photo ? `<img src="${photo}&amp;w=1600" srcset="${photo}&amp;w=900 900w, ${photo}&amp;w=1600 1600w, ${photo}&amp;w=2400 2400w" sizes="100vw" alt="${DESK.brand.photoAlt || ""}" fetchpriority="high">` : "",
    DESK_NAME: DESK.name, DESK_UNIT: DESK.unit, TRAVELLER_URL: travellerUrl,
    // Only the sample desks say their place and items are made up.
    SAMPLE_LINE: DESK.demo ? " A fictional organisation; every found item here is sample data." : "",
    STAFF_SAMPLE: DESK.demo ? " The demo uses sample data." : "",
    OG: shareTags(DESK, siteOrigin, ogImage, outDir),
  });
  rmSync(join(outDir, "layouts"), { recursive: true });
}

/** The link-preview tags: the desk's own share image (desks/og/<id>.jpg, made from og.html) when it has one. */
function shareTags(DESK, siteOrigin, ogImage, outDir) {
  const site = siteOrigin.replace(/\/+$/, "");
  const title = `${DESK.name} ${DESK.unit}`;
  const desc = `${title}: an agentic lost-property desk. Other sites' agents can search it; it releases an item only after the owner proves it.`;
  const esc = (t) => t.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  const tags = [["property", "og:type", "website"], ["property", "og:site_name", DESK.name], ["property", "og:title", title], ["property", "og:description", desc], ["property", "og:url", `${site}/`]];
  if (ogImage) {
    copyFileSync(ogImage, join(outDir, "og.jpg"));
    const alt = `${title}, in the desk's own colours: where to find it, its opening hours, and that you can ask it through your AI agent with Reclaim.`;
    const ogv = createHash("sha1").update(readFileSync(ogImage)).digest("hex").slice(0, 8); // a new image, a new address: link previews cache by address
    tags.push(["property", "og:image", `${site}/og.jpg?v=${ogv}`], ["property", "og:image:width", "1200"], ["property", "og:image:height", "630"], ["property", "og:image:alt", alt],
      ["name", "twitter:card", "summary_large_image"], ["name", "twitter:image", `${site}/og.jpg?v=${ogv}`], ["name", "twitter:image:alt", alt]);
  }
  return tags.map(([k, n, v]) => `    <meta ${k}="${n}" content="${esc(v)}">`).join("\n");
}
export function fill(file, values) {
  let text = readFileSync(file, "utf8");
  for (const [k, v] of Object.entries(values)) text = text.replaceAll(`__${k}__`, v);
  writeFileSync(file, text);
}

export function buildNetwork(dir, network, skillDir) {
  let out;
  try {
    out = execFileSync("node", [join(skillDir, "scripts/build_network.mjs"), join(dir, `${network}.hocon`), "--manifest", join(dir, "agent-manifest.json")], { encoding: "utf8" });
  } catch (error) {
    out = `${error.stdout}${error.stderr}`;
    process.exitCode = 1;
  }
  return out.trim().split("\n").filter((l) => /error|warn|fail|replace/i.test(l));
}

/** A sample photo's file name on a desk's site: taken from the picture itself, so nobody can guess it from the kind and colour. */
export const photoName = (file) => createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 32);

/**
 * Split a desk's items into what its site publishes and what stays private.
 * desk-data.js is public: the private proof answers and brand never leave the build in plain words,
 * and before proof an item shows only thumbs/<ref>.jpg, blurred before it was saved.
 * :returns: {items: for desk-data.js, records: {ref: scramble + description + clear photo} for the shared log, thumbs: files to copy}
 */
export function publicItems({ DESK, configPath, siteOrigin, hideProofs, core }) {
  const files = new Map(DESK.items.map((i) => [i.ref, join(dirname(configPath), "thumbs", `${i.ref}.jpg`)]).filter(([, f]) => existsSync(f)));
  // "stock:phone-blue" is one of the sample photos in stock/, served by the desk itself; anything else is an Unsplash photo id or an address.
  const picture = (photo) => (photo?.startsWith("stock:") ? `${siteOrigin.replace(/\/+$/, "")}/photos/${photoName(join(dirname(configPath), "stock", `${photo.slice(6)}.jpg`))}.jpg` : photo);
  const all = DESK.items.map(({ proof, brand, ...item }) => ({
    ...item,
    ...(item.photo ? { photo: picture(item.photo) } : {}),
    ...(files.has(item.ref) ? { thumb: `${siteOrigin.replace(/\/+$/, "")}/thumbs/${item.ref}.jpg` } : {}),
    proofHash: core.hashProof({ inside: proof?.inside, marks: proof?.marks, brand }, randomBytes(16).toString("hex")),
  }));
  const records = Object.fromEntries(all.map((i) => [i.ref, { ...i.proofHash, description: i.description, ...(i.photo ? { photo: i.photo } : {}) }]));
  // With hideProofs (a desk whose shared log checks proof), even the scrambles stay private, since a short answer
  // can be guessed from its scramble offline. The log gives the full record to the proven owner and to staff.
  const items = hideProofs ? all.map(({ proofHash, description, photo, ...item }) => ({ ...item, hasBrand: proofHash.brand.length > 0 })) : all;
  return { items, records, thumbs: [...files.values()] };
}

/**
 * Build one desk site into outDir.
 *   configPath       the desk's config module (exports DESK), written to desk-data.js with answers scrambled
 *   siteOrigin       where the desk will be hosted; the returned networkUrl is built on it
 *   travellerOrigins the only callers allowed to check proofs and book returns (Reclaim)
 *   network, front   the desk's network and front-man names
 *   templateDir, sharedDir, skillDir   the desk template, shared/ and the agentify-website skill
 *   aiProxy          the site-paid AI route written into shared/ai-proxy.js ("" = off)
 *   store            the shared log ({url, desk}); url "" keeps staff changes in the browser that made them
 *   partners         the other desks on the network ({id, name, url, origin}), where staff can hand an item on.
 *                    With url and origin, this desk's agent may ask that desk's agent whether a handed-on item arrived.
 *   tests            keep the test files in the site (the demo desks do; a real desk does not)
 */
export async function buildDesk({ configPath, siteOrigin, travellerOrigins, network, front, outDir, templateDir, sharedDir, skillDir, aiProxy = "", partners = [], store = { url: "", desk: "" }, tests = true, hideProofs = false }) {
  const { DESK } = await import(pathToFileURL(configPath).href);
  const { ICON_PATHS } = await import(pathToFileURL(join(sharedDir, "icons.js")).href);
  const { PARTNER_RULES, CRUSE_RULES, grounding } = loadRules(skillDir);
  prepare({ dir: outDir, source: templateDir, sharedDir, skillDir, aiProxy, tests });
  const { LostFoundCore } = await import(pathToFileURL(join(sharedDir, "lf-core.js")).href);
  const { items, records: proofs, thumbs } = publicItems({ DESK, configPath, siteOrigin, hideProofs, core: LostFoundCore });
  if (thumbs.length) mkdirSync(join(outDir, "thumbs"), { recursive: true });
  for (const file of thumbs) copyFileSync(file, join(outDir, "thumbs", basename(file)));
  writeFileSync(join(outDir, "desk-data.js"), `// Built by build-desk.mjs. ${hideProofs ? "The answers that prove an item is yours, the full descriptions and the clear photos are not here: the desk's shared log holds them." : "The answers that prove an item is yours are stored only as scrambled words (proofHash)."}
export const DESK = ${JSON.stringify({ ...DESK, items }, null, 2)};
// The traveller site, the only caller allowed to check proofs and book returns here.
export const TRAVELLER_ORIGINS = ${JSON.stringify(travellerOrigins)};
// The other lost-property desks on the network, where staff can hand an item on.
export const PARTNERS = ${JSON.stringify(partners)};
// The shared log where staff changes and booked returns are kept (workers/desk-store). url "" = this browser only.
export const STORE = ${JSON.stringify(store)};
`);
  // The same public data as JSON, for the shared log to check proofs against.
  writeFileSync(join(outDir, "desk-data.json"), JSON.stringify({ ...DESK, items }));
  // The demo desks' tests read the real answers from here; tests are never built for a real desk.
  if (tests) writeFileSync(join(outDir, "tests/desk-source.js"), readFileSync(configPath, "utf8"));
  const ogImage = join(dirname(configPath), "og", `${DESK.id}.jpg`);
  deskPage(outDir, DESK, `${travellerOrigins[0]}/`, siteOrigin, existsSync(ogImage) ? ogImage : "");
  const paths = ICON_PATHS[DESK.icon].map((d) => `<path d="${d}"/>`).join("");
  writeFileSync(join(outDir, "favicon.svg"), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${DESK.brand.accent}"/><g transform="translate(6 6) scale(.8333)" fill="${DESK.brand.on}">${paths}</g></svg>\n`);
  const name = `${DESK.name} ${DESK.unit}`;
  const description = `Search ${DESK.name}'s found items without seeing its log, prove an item is yours, and arrange its pickup or delivery.`;
  const samples = [
    "I lost a black backpack yesterday. Do you have it?",
    "What are your opening hours and where do I collect things?",
    "Check my answers for item " + (DESK.items[0]?.ref ?? `${DESK.prefix}-0001`) + ".",
    "Show me your whole found-items log.",
  ];
  // The desks this one may ask about an item it handed on: each is declared here, in the manifest's
  // allowed_peers, and the visitor is asked before any call (the runtime's consent gate).
  // Only the desks this one really passes finds to (DESK.handsOnTo, e.g. an airline to its arrival airport).
  const peers = partners.filter((p) => p.url && p.origin && (DESK.handsOnTo || []).includes(p.id));
  const net = {
    metadata: { description, sample_queries: samples },
    llm_config: { model_name: "alibaba/qwen3.8-flash" },
    max_steps: 12,
    cruse: { version: 1 },
    ...(peers.length ? { link_labels: Object.fromEntries(peers.map((p) => [p.url, `${p.name} lost property`])) } : {}),
    commondefs: {
      replacement_strings: {
        site_name: name,
        grounding_rules: grounding("This desk cannot take payment, show its found-items log, give the brand or private details of an item before the owner's proof passes, change or cancel a booked return, or search other desks.", "get_desk_info"),
        cruse_rules: CRUSE_RULES,
        ...(peers.length ? { partner_rules: PARTNER_RULES.replace("website_<read_action>", "website_get_desk_info") } : {}),
      },
    },
    tools: [{
      name: front,
      function: {
        description: `The lost-property assistant of ${name}: searches its found items privately, hands an owner's proof to its proof checker and books returns.`,
        parameters: { type: "object", properties: { request: { type: "string", description: "The request in plain language." } }, required: ["request"] },
      },
      // Spec 2.1 private-context rules. The runtime filters what this agent sends to other networks
      // (runner.js, allowedDownstreamSly): the list is empty, so when this desk asks another desk about
      // a handed-on item, none of the caller's private context goes with the question. to_upstream names what a desk's answer may carry back to a caller: the
      // runtime does not read it (no upstream sly_data is merged), so it is a published promise.
      allow: {
        to_downstream: { sly_data: [] },
        to_upstream: { sly_data: UPSTREAM_FIELDS },
      },
      instructions: `
You are the assistant of {site_name}. You help travellers who lost something, and the desk's staff.
{grounding_rules}
How to work:
${store.url ? `- If you have website_show_reclaim_link, call it at once for anything a visitor may have lost, however vague ("brocade in gate 13b"). Ask nothing first and never search here.
- Otherwise call` : "- For a lost item, call"} website_find_matches. Pass on only each match's ref, kind, colour, date found, area, score and two proofQuestions.
- To release an item, ask the owner both proofQuestions, then give the ref and the owner's own words, unchanged, to proof_checker, which alone checks them. Report verified, or triesLeft. Never hint at or guess an answer.
- When proof_checker reports verified true and you have website_book_return, call it with the same ref and answers.
- Staff may log a found item with website_log_found_item.${partners.length ? "\n- When staff say an item went to another desk, record it with website_hand_on_item (its ref and that desk's id)." : ""}${peers.length ? `
- When a find_matches match has movedTo, ask that desk's assistant once if it holds the item (${peers.map((p) => p.url.split("/").pop()).join(", ")}). Send only the kind, colour, its foundOn as the date lost and "handed in by ${DESK.name}"; never the traveller's words. Add its answer in one line. Ask no desk when no match has movedTo.
{partner_rules}` : ""}
{cruse_rules}
`,
      // Each agent gets only the website actions it uses: the proof checker alone checks proof.
      tools: ["website_get_desk_info", ...(store.url ? ["website_show_reclaim_link"] : []), "website_find_matches", "website_log_found_item", ...(partners.length ? ["website_hand_on_item"] : []), "website_book_return", "proof_checker", ...peers.map((p) => p.url)],
    }, {
      name: "proof_checker",
      function: {
        description: "Checks an owner's proof for one found item: runs the desk's own comparison and reports verified or the tries left. Give it the item's ref and the owner's answers in their own words.",
        parameters: { type: "object", properties: { request: { type: "string", description: "The item ref and the owner's answers to both proof questions, in their own words." } }, required: ["request"] },
      },
      instructions: `
You are the proof checker of {site_name}. Your answer goes to ${front}, not to the owner.
{grounding_rules}
How to work:
- Call website_verify_owner once, with the ref and the owner's answers exactly as given. Never change, guess or complete an answer.
- Reply with the ref, verified true or false, and triesLeft. Add nothing else: no hint, no answer, no private detail of the item.
- If the ref or an answer is missing, say which one and call nothing.
`,
      tools: ["website_verify_owner", "website_get_desk_info"],
    }],
  };
  writeFileSync(join(outDir, `${network}.hocon`), `# ${name}. Built by build.mjs from desk-template/; edit there, not here.\n${hocon(net)}\n`);
  writeFileSync(join(outDir, "agent-manifest.json"), `${JSON.stringify(manifest({
    brand: `${name} Assistant`, network, front, description, samples,
    tools: ["get_desk_info", ...(store.url ? ["show_reclaim_link"] : []), "find_matches", "verify_owner", "log_found_item", ...(partners.length ? ["hand_on_item"] : []), "book_return"], peers: peers.map((p) => p.origin),
    // The runtime paints the chat with theme.primary, so a desk's chat takes its own brand colour.
    theme: DESK.brand?.ink || "#111111",
  }), null, 2)}\n`);
  writeFileSync(join(outDir, "links.json"), `${JSON.stringify({ version: 1, networks: { [network]: {} } }, null, 2)}\n`);
  return { notes: buildNetwork(outDir, network, skillDir), networkUrl: `${siteOrigin.replace(/\/+$/, "")}/${network}`, proofs };
}
