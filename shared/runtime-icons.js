// The agent runtime's chat draws its icons as emoji and text symbols (⚙ ⚠️ 🏢 🔗 🌐 …).
// The runtime must stay unchanged, so this swaps them for the site's Remix icons as the
// chat renders, keeping one icon set on every page.
import { Icons } from "./icons.js";

const MAP = {
  "⚙️": "settings-3", "⚙": "settings-3",
  "⚠️": "error-warning", "⚠": "error-warning",
  "🏢": "building-2", "🔗": "links", "🌐": "global", "🧭": "compass-3",
  "↗": "arrow-right-up", "✓": "check", "✕": "close", "↩": "arrow-go-back",
  "→": "arrow-right", "←": "arrow-left", "▸": "arrow-right-s", "▶": "play",
};
const PATTERN = new RegExp(`(${Object.keys(MAP).sort((a, b) => b.length - a.length).join("|")})`, "u");
const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "PRE", "CODE", "OPTION"]);

export class RuntimeIcons {
  static swap(node) {
    if (node.nodeType !== 3 || !PATTERN.test(node.data)) return;
    const parent = node.parentElement;
    if (!parent || SKIP.has(parent.tagName) || parent.closest(".ns-msg.user")) return;
    const parts = node.data.split(PATTERN);
    const frag = document.createDocumentFragment();
    for (const part of parts) {
      if (!part) continue;
      if (Object.hasOwn(MAP, part)) {
        const span = document.createElement("span");
        span.className = "ri";
        span.innerHTML = Icons.svg(MAP[part]);
        frag.append(span);
      } else {
        frag.append(part.replace(/^\s*️/, ""));
      }
    }
    node.replaceWith(frag);
  }

  static sweep(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(RuntimeIcons.swap);
  }

  /** Watch the page body: the runtime adds dialogs there as well as in #agent-app. */
  static watch(root = document.body) {
    RuntimeIcons.sweep(root);
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === "characterData") RuntimeIcons.swap(r.target);
        for (const n of r.addedNodes) {
          if (n.nodeType === 3) RuntimeIcons.swap(n);
          else if (n.nodeType === 1) RuntimeIcons.sweep(n);
        }
      }
    }).observe(root, { childList: true, subtree: true, characterData: true });
  }
}
