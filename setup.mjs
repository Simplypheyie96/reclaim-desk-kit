#!/usr/bin/env node
// Builds your desk's site from desk.config.js into ./site, ready to host.
//   node setup.mjs https://lost-property.example.org
// Needs Node 22 or newer. Nothing is installed. Nothing leaves your computer, except that a desk on
// Reclaim's shared log (--store) sends it the scrambled proof answers and the full descriptions, which the site never publishes.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildDesk } from "./build-desk.mjs";
import { addPolicies } from "./csp.mjs";

// Reclaim's site, the only caller allowed to check proofs and book returns at your desk.
// Set when this kit was made. Change it only to test against another Reclaim site: --reclaim <origin>.
const RECLAIM_ORIGIN = "https://reclaim-ex7.pages.dev";

// The desks already on the Reclaim network when this kit was made: where your staff can hand an
// item on (an airline giving the airport what it finds on board). Reclaim sends a new kit as desks join.
const NETWORK_DESKS = [{"id":"airport","name":"Port Meridian Airport","url":"https://port-meridian-airport.pages.dev/port_meridian_airport_lost_property","origin":"https://port-meridian-airport.pages.dev"},{"id":"airline","name":"Northline Air","url":"https://northline-air.pages.dev/northline_air_lost_property","origin":"https://northline-air.pages.dev"},{"id":"rail","name":"Meridian Rail","url":"https://meridian-rail.pages.dev/meridian_rail_lost_property","origin":"https://meridian-rail.pages.dev"},{"id":"bus","name":"Harbour Coaches","url":"https://harbour-coaches.pages.dev/harbour_coaches_lost_property","origin":"https://harbour-coaches.pages.dev"},{"id":"hotel","name":"Harbourview Hotel","url":"https://harbourview-hotel.pages.dev/harbourview_hotel_lost_property","origin":"https://harbourview-hotel.pages.dev"}];

const HERE = dirname(fileURLToPath(import.meta.url));
const fail = (message) => { console.error(`\n${message}\n`); process.exit(1); };

const args = process.argv.slice(2);
const flag = args.indexOf("--reclaim");
const reclaim = flag >= 0 ? args.splice(flag, 2)[1] : RECLAIM_ORIGIN;
// The shared log Reclaim gives your desk when it joins: --store <address> --desk <your desk id>.
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : ""; };
const store = { url: opt("--store").replace(/\/+$/, ""), desk: opt("--desk") };
const staffKey = opt("--key");
if (Boolean(store.url) !== Boolean(store.desk)) fail("Give both --store and --desk, as Reclaim sent them, or neither.");
if (store.url && !staffKey) fail("Give your staff key too (--key), so the shared log takes your desk's proof answers.");
const given = args[0];
if (!given) fail("Say where the site will be hosted, for example:\n  node setup.mjs https://lost-property.example.org");

let url;
try { url = new URL(given); } catch { fail(`"${given}" is not a web address. Write it in full, for example https://lost-property.example.org`); }
const local = ["localhost", "127.0.0.1"].includes(url.hostname);
if (url.protocol !== "https:" && !(local && url.protocol === "http:")) fail("The site must be on https. (http is allowed only for localhost and 127.0.0.1, for testing.)");
if (url.pathname !== "/" || url.search || url.hash) fail(`Use the address without a path, for example ${url.origin}. The site must sit at the top of its own address.`);

let DESK;
try { ({ DESK } = await import(pathToFileURL(join(HERE, "desk.config.js")).href)); } catch (error) { fail(`desk.config.js could not be read: ${error.message}`); }
for (const key of ["name", "unit", "icon", "prefix", "where", "hours", "areas", "items", "brand"]) if (DESK?.[key] === undefined) fail(`desk.config.js is missing "${key}".`);
if (!Array.isArray(DESK.areas) || !DESK.areas.length) fail('desk.config.js: "areas" needs at least one place.');

// An owner must name at least one thing only they would know. Warn about items whose proof facts
// are all everyday words ("charger", "scratch") or things the site shows anyway (keywords).
const { LostFoundCore } = await import(pathToFileURL(join(HERE, "shared", "lf-core.js")).href);
const weak = DESK.items.filter((it) => {
  const plain = new Set([...LostFoundCore.commonWords(), ...LostFoundCore.words((it.keywords || []).join(" "))]);
  const asked = LostFoundCore.questions({ ...it, proofHash: null }, DESK.opensItems).map((q) => q.id).slice(0, 2);
  const facts = asked.flatMap((id) => (id === "brand" ? [it.brand] : it.proof?.[id] || []));
  return !facts.some((f) => !LostFoundCore.words(f).every((w) => plain.has(w)));
}).map((it) => it.ref);
if (weak.length) console.log(`\nNo owner can prove these online yet: ${weak.join(", ")}. Give each one detail only the owner would know,\nlike "fox patch" or "lighthouse keyring" rather than "patch" or "keyring" (README.md, "How staff log items").`);

// "Lakeside Ferry Terminal" becomes the network lakeside_ferry_terminal_lost_property.
const slug = String(DESK.name).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
if (!slug) fail('desk.config.js: "name" needs letters or digits.');
const network = `${slug}_lost_property`;
const front = `${slug}_desk`;

const outDir = join(HERE, "site");
const { notes, networkUrl, proofs } = await buildDesk({
  configPath: join(HERE, "desk.config.js"), siteOrigin: url.origin, travellerOrigins: [reclaim.replace(/\/+$/, "")],
  network, front, outDir, templateDir: join(HERE, "desk-template"), sharedDir: join(HERE, "shared"), skillDir: join(HERE, "skill"), tests: false,
  store, hideProofs: true,
  partners: (Array.isArray(NETWORK_DESKS) ? NETWORK_DESKS : []).filter((d) => d.name !== DESK.name),
});
if (process.exitCode) fail(`The network did not build:\n  ${notes.join("\n  ")}`);

// The site publishes no proof answers, not even scrambled (a short answer can be guessed from its
// scramble), and no full descriptions. The shared log keeps them, checks every owner's answers, three
// tries each, and gives the full record only to the proven owner and your staff.
if (store.url) {
  const res = await fetch(`${store.url}/desks/${encodeURIComponent(store.desk)}`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: url.origin, Authorization: `Bearer ${staffKey}` },
    body: JSON.stringify({ op: "proofs", proofs }),
  }).catch(() => null);
  const out = await res?.json().catch(() => null);
  if (!res?.ok || !out?.ok) fail(`The shared log didn't take your desk's proof answers${out?.reason ? `: ${out.reason}` : res ? ` (${res.status}).` : ": it couldn't be reached."}\nNothing changed there. Check the address, desk id and staff key Reclaim sent you, then run this again.`);
}

// The runtime asks for these headers so other sites' agents can read your network and run in a sandbox.
const cors = ["/agent-manifest.json", `/${network}.network.json`, `/${network}`, "/links.json", "/agent-mcp.json", "/.well-known/nsdeploy.json", "/.well-known/nsdeploy-agent.json"];
writeFileSync(join(outDir, "_headers"), `${cors.map((p) => `${p}\n  Access-Control-Allow-Origin: *\n  Access-Control-Expose-Headers: Access-Control-Allow-Origin`).join("\n")}
/runtime/sandbox-worker.js
  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'
`);

// What each page may run, show and contact: only this site's own scripts, and the addresses it needs.
const peers = (Array.isArray(NETWORK_DESKS) ? NETWORK_DESKS : []).map((d) => d.origin).filter((o) => o && o !== url.origin);
addPolicies(outDir, { sites: peers, data: store.url ? [new URL(store.url).origin] : [] });

const warnings = notes.filter((n) => !/Before hosting/.test(n));
console.log(`
Built ${DESK.name}: ${DESK.unit} into ${outDir}
${warnings.length ? `\nBuild notes:\n  ${warnings.join("\n  ")}\n` : ""}
Next:
  1. Upload the contents of the site/ folder to your static HTTPS host, at ${url.origin}/
     Keep the _headers file in it. Netlify and Cloudflare Pages read it. On another host, set the same
     headers by hand: see README.md, "Hosting without _headers".
  2. Open ${url.origin}/ and check your desk page loads.
  3. Check it, once the site is live:
       node skill/scripts/check_partner.mjs ${networkUrl} --origin ${reclaim}
${store.url ? `  4. Staff sign in on your site's Staff desk with the staff key Reclaim sent you. What they log is
     kept in the shared log, where every traveller's agent finds it. Your items' proof answers were sent
     to the shared log, which checks every owner's answers; run this again whenever you change items.` : `  4. Ask to join with the join form (README.md, step 4), giving your site's address:
       ${url.origin}
     Reclaim sends back your desk id, the shared log's address and your
     staff key. Then build again and upload site/ again:
       node setup.mjs ${url.origin} --store <address> --desk <id> --key <staff key>

Until then, owners claim items at your desk with photo ID: the site publishes no proof answers, so
only the shared log can check them online.`}
`);
