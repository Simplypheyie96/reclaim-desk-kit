// Writes a Content Security Policy into every page of a built site: only the site's own scripts run, and
// pages load pictures, frames and data only from the places listed here (spec section 4, "Threat boundary").
// It is a meta tag, so it works on any static host and in local builds alike.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const TAG = /\n?[ \t]*<meta http-equiv="Content-Security-Policy"[^>]*>/g;
const hash = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

/**
 * :param dir: The built site.
 * :param sites: Origins of the desks it may frame, contact and show pictures from.
 * :param data: Other addresses its pages may send to, such as the desks' shared log.
 *
 * A page that runs the agent may reach any https address, and a model on the visitor's own computer, since the
 * visitor may connect any AI provider. Every other page reaches only the addresses above.
 */
export function addPolicies(dir, { sites = [], data = [] } = {}) {
  for (const file of readdirSync(dir, { recursive: true })) {
    if (!file.endsWith(".html") || file.endsWith(".src.html")) continue;
    const path = join(dir, file);
    const html = readFileSync(path, "utf8").replace(TAG, "");
    const charset = /<meta charset="[^"]*"\s*\/?>/i;
    if (!charset.test(html)) continue; // a piece of a page, not a page
    // The page's own inline scripts and handlers are named by their fingerprints, so an added one never runs.
    const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => hash(m[1]));
    const handlers = [...html.replace(/<script[\s\S]*?<\/script>/gi, "").matchAll(/<[^>]*?\son[a-z]+="([^"]*)"/gi)].map((m) => hash(m[1]));
    const connect = html.includes('id="agent-app"') ? ["https:", "http://localhost:*", "http://127.0.0.1:*"] : [...sites, ...data];
    const policy = {
      "default-src": ["'self'"],
      "script-src": ["'self'", ...inline, ...(handlers.length ? ["'unsafe-hashes'", ...handlers] : [])],
      "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      "font-src": ["'self'", "data:", "https://fonts.gstatic.com"],
      "img-src": ["'self'", "data:", "blob:", "https:", ...sites], // a desk may name an item's photo by its address, on any host
      "media-src": ["'self'", "data:", "blob:"],
      "connect-src": ["'self'", "data:", "blob:", ...connect],
      "frame-src": ["'self'", ...sites],
      "worker-src": ["'self'", "blob:"],
      "object-src": ["'none'"],
      "base-uri": ["'self'"],
      "form-action": ["'self'"],
    };
    const content = Object.entries(policy).map(([name, values]) => `${name} ${[...new Set(values)].join(" ")}`).join("; ");
    writeFileSync(path, html.replace(charset, (tag) => `${tag}\n<meta http-equiv="Content-Security-Policy" content="${content}">`));
  }
}
