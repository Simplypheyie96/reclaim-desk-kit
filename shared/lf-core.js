// The rules every lost-property desk runs: what a search may say, how a found item is
// scored against it, and how an owner proves an item is theirs. Pure code with no page,
// so the desk page, its bridge, its return window and the tests all share it.

import { sha256 } from "./sha256.js";

/** Item kinds a traveller can search for, with their icon and the two proof questions. */
export const CATEGORIES = {
  bag: { label: "Bag or backpack", icon: "briefcase", inside: "Name one thing that was inside it.", sealed: true },
  suitcase: { label: "Suitcase", icon: "suitcase", inside: "Name one thing that was packed in it.", sealed: true },
  phone: { label: "Phone", icon: "smartphone", inside: "What is the lock-screen picture?" },
  laptop: { label: "Laptop or tablet", icon: "macbook", inside: "What was with it, such as a sleeve, charger or bag?" },
  headphones: { label: "Headphones", icon: "headphone", inside: "What was in or on the case?", sealed: true },
  wallet: { label: "Wallet or purse", icon: "wallet-3", inside: "Name one card or thing inside it (never a card number).", sealed: true },
  keys: { label: "Keys", icon: "key-2", inside: "What is on the key ring besides keys?" },
  glasses: { label: "Glasses", icon: "glasses", inside: "What is the case like?" },
  clothing: { label: "Clothing", icon: "t-shirt", inside: "What was in the pockets?", sealed: true },
  umbrella: { label: "Umbrella", icon: "umbrella", inside: "What is the handle like?" },
  book: { label: "Book or notebook", icon: "book", inside: "What is written or tucked inside the cover?", sealed: true },
};

/** Proof questions any desk can check from the outside, without opening the item. */
export const MARKS_QUESTION = "Any tag, sticker, engraving, mark or damage on it?";
export const BRAND_QUESTION = "What brand is it?";

/** Answers needed to release an item. Every answer given must fit. */
export const PROOF_NEEDED = 2;

/** Colours a search may name, each with the words that mean it. */
export const COLOURS = {
  black: ["black", "charcoal"],
  grey: ["grey", "gray", "silver", "graphite"],
  white: ["white", "cream", "ivory"],
  blue: ["blue", "navy", "teal"],
  green: ["green", "olive", "khaki"],
  red: ["red", "burgundy", "maroon"],
  orange: ["orange", "rust"],
  yellow: ["yellow", "mustard", "gold"],
  pink: ["pink", "rose"],
  purple: ["purple", "violet", "lilac"],
  brown: ["brown", "tan", "beige", "leather"],
};

/** At most this many wrong proofs per item, then the desk asks for a visit with ID. */
export const MAX_TRIES = 3;
/** Words an answer may hold: enough to describe an item, too few to list guesses. */
export const MAX_ANSWER_WORDS = 10;
/**
 * Words that fit most found items: everyday things, everyday marks, colours. A fact made only of
 * these is easy to guess, so an owner must also name one fact that isn't.
 */
const COMMON_ANSWER_WORDS = ["none", "nothing", "no", "not", "any", "empty", "unknown", "plain", "mark", "marks", "charger", "cable", "lead", "wallet", "purse", "key", "keys", "phone", "pen", "book", "notebook", "card", "cards", "cash", "money", "coins", "receipt", "receipts", "ticket", "laptop", "tablet", "case", "cover", "sleeve", "bag", "pouch", "cloth", "adapter", "plug", "stylus", "fob", "tag", "keyring", "ring", "photo", "picture", "sticker", "scratch", "scratches", "dent", "crack", "cracked", "initials", "name", "stain", "chip", "worn", "broken", "patch", "label", "ribbon", "torn", "faded", "tape", "badge", "mark", "scuff", "hole", "logo", "zip", "strap", "handle", "wood", "wooden", "plastic", "metal", "leather", "fabric", "hard", "soft", "button", "pocket", "black", "white", "blue", "red", "green", "grey", "gray", "brown", "yellow", "pink", "purple", "orange", "silver", "gold", "dark", "light", "old", "new", "water", "bottle", "headphones", "earbuds", "gloves", "opener", "camera", "sandals", "trainers", "shoes", "luggage", "beach", "dog", "cat", "missing", "loose", "arm", "corner", "torch", "umbrella", "glasses", "sunglasses", "scarf", "hat", "jacket", "snacks", "tissues", "makeup", "passport"];

/** Words an answer may hold beyond the fact it names ("a blue sticker from Lisbon"), so a list of guesses doesn't fit. */
export const MAX_EXTRA_WORDS = 3;
const FILLER = new Set(["a", "an", "the", "and", "or", "of", "with", "in", "on", "at", "to", "it", "its", "my", "i", "is", "was", "there", "some", "inside", "also", "think", "maybe", "had", "has", "have", "one", "just", "like", "from", "for", "that", "which", "sure", "pretty", "really", "very", "small", "little", "big", "bit", "this", "they", "were", "be", "pretty", "quite", "probably", "remember"]);

/** A match needs at least this score (out of 100) before a desk mentions it. */
export const MATCH_THRESHOLD = 60;

export class LostFoundCore {
  /**
   * A found item's clear picture, for its proven owner only. Before proof a desk shares item.thumb,
   * a small file that was blurred when the site was built, so no address leads back to the clear one.
   */
  static photo(id, width) {
    if (!id || /^https?:/.test(id)) return id || "";
    return `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${width}&h=${Math.round(width * 1.25)}&q=70`;
  }

  /** What to call an item: its description where the reader may see it, else its colour, kind and public features. */
  static title(item) {
    if (item.description) return item.description;
    const features = (item.keywords || []).join(", ");
    return `${item.colour[0].toUpperCase()}${item.colour.slice(1)} ${CATEGORIES[item.category].label.toLowerCase()}${features ? `: ${features}` : ""}`;
  }

  /**
   * Lower-case words of a text, with plural "s" taken off, so "Chargers" finds "charger".
   *
   * :param text: Any text.
   * :return: The words, in order.
   */
  static words(text) {
    return LostFoundCore.written(text).map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
  }

  /** The words of a text as they were written, in lower case: what a person is shown. */
  static written(text) {
    return String(text || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/[\s-]+/)
      .filter(Boolean);
  }

  /** A random salt for one item's scrambled answers. */
  static newSalt() {
    return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  /** One normalised word, scrambled with the item's salt: the first 16 hex characters of its SHA-256. */
  static hashWord(salt, word) {
    return sha256(`${salt}:${word}`).slice(0, 16);
  }

  /** The scrambled words of a text, in order. */
  static hashWords(salt, text) {
    return LostFoundCore.words(text).map((w) => LostFoundCore.hashWord(salt, w));
  }

  /**
   * The words of a private detail an owner must name. Staff write where a mark is ("coffee ring on the
   * cover"); an owner says "a coffee ring". The place is dropped only when what is left is still specific.
   */
  static factWords(fact) {
    const telling = (text) => LostFoundCore.words(text).filter((w) => !FILLER.has(w));
    const head = telling(String(fact).replace(/\s+(?:on|in|inside|under|near|at|by|along|across|behind|around|down)\s+(?:the|its|one|a|an|both|each)\b.*$/i, ""));
    const common = new Set(LostFoundCore.commonWords());
    if (head.some((w) => !common.has(w))) return head;
    const all = telling(fact);
    return all.length ? all : LostFoundCore.words(fact);
  }

  /**
   * Scramble an item's private answers, so a desk can check them without storing them.
   *
   * :param proof: {inside: [facts], marks: [facts], brand: "text"}.
   * :param salt: The item's own salt.
   * :return: {salt, inside, marks, brand}: each fact a list of scrambled words, brand [] or one fact.
   */
  static hashProof({ inside = [], marks = [], brand = "" }, salt = LostFoundCore.newSalt()) {
    const facts = (list, wordsOf) => list.map((f) => wordsOf(f).map((w) => LostFoundCore.hashWord(salt, w))).filter((f) => f.length);
    return { salt, inside: facts(inside, LostFoundCore.factWords), marks: facts(marks, LostFoundCore.factWords), brand: facts([brand], LostFoundCore.words) };
  }

  /** True when the desk holds a brand for the item (scrambled or plain). */
  static hasBrand(item) {
    return item.proofHash ? item.proofHash.brand.length > 0 : item.hasBrand ?? Boolean(item.brand);
  }

  /** The words of an answer that could name something: no articles, links or filler. */
  static meaningfulWords(text) {
    return [...new Set(LostFoundCore.words(text).filter((w) => !FILLER.has(w)))];
  }

  /**
   * Whether an answer to question id (inside, marks, brand) names one of the item's private facts:
   * false, "common" (only facts made of everyday words, like "charger") or "specific".
   */
  static factFits(item, id, answer) {
    const h = item.proofHash;
    // The question's own words need no repeating: asked what the handle is like, "a duck head" names a "duck head handle".
    const asked = LostFoundCore.words({ inside: CATEGORIES[item.category]?.inside, marks: MARKS_QUESTION, brand: BRAND_QUESTION }[id] || "");
    const bare = (fact, said) => { const rest = fact.filter((w) => !said.has(w)); return rest.length ? rest : fact; };
    if (!h) {
      const plain = id === "brand" ? (item.brand ? [item.brand] : []) : item.proof[id] || [];
      const known = new Set(plain.flatMap((f) => LostFoundCore.words(f)));
      const facts = plain.map((f) => bare(id === "brand" ? LostFoundCore.words(f) : LostFoundCore.factWords(f), new Set(asked)).join(" "));
      const named = facts.filter((f) => LostFoundCore.answerFits(answer, [f]));
      if (!named.length || LostFoundCore.meaningfulWords(answer).filter((w) => !known.has(w)).length > MAX_EXTRA_WORDS) return false;
      const common = new Set([...LostFoundCore.commonWords(), ...LostFoundCore.words((item.keywords || []).join(" "))]);
      return named.some((f) => !LostFoundCore.words(f).every((w) => common.has(w))) ? "specific" : "common";
    }
    const said = new Set(LostFoundCore.hashWords(h.salt, answer));
    const facts = h[id] || [], inQuestion = new Set(asked.map((w) => LostFoundCore.hashWord(h.salt, w)));
    const named = facts.map((fact) => bare(fact, inQuestion)).filter((fact) => fact.length > 0 && fact.every((w) => said.has(w)));
    if (!named.length) return false;
    // A fact named among many other things is a list of guesses, not an owner's answer.
    const known = new Set(facts.flat());
    const extra = LostFoundCore.meaningfulWords(answer).filter((w) => !known.has(LostFoundCore.hashWord(h.salt, w)));
    if (extra.length > MAX_EXTRA_WORDS) return false;
    // Everyday words, and anything the desk shows publicly about this item, never count as specific.
    const common = new Set([...LostFoundCore.commonWords(), ...LostFoundCore.words((item.keywords || []).join(" "))].map((w) => LostFoundCore.hashWord(h.salt, w)));
    return named.some((fact) => !fact.every((w) => common.has(w))) ? "specific" : "common";
  }

  /** The words of a description worth showing and matching on: no "with", "and", "the". */
  static keywords(text) {
    return LostFoundCore.words(text).filter((w) => w.length > 1 && !FILLER.has(w));
  }

  /** The words of a logged item's description a search may show: never one that is part of a proof answer (its brand, a mark, what was inside). */
  static publicWords(description, proofHash) {
    const secret = new Set([...proofHash.inside, ...proofHash.marks, ...proofHash.brand].flat());
    const common = new Set(LostFoundCore.commonWords());
    return LostFoundCore.written(description).filter((said) => {
      const [w] = LostFoundCore.keywords(said);
      return w && (common.has(w) || !secret.has(LostFoundCore.hashWord(proofHash.salt, w)));
    }).slice(0, 4);
  }

  /** The common answer words, written the way words() writes them. */
  static commonWords() {
    return (LostFoundCore._common ||= [...new Set(COMMON_ANSWER_WORDS.flatMap((w) => LostFoundCore.words(w)))]);
  }

  /**
   * The colour key a word means, such as "navy" -> "blue", or "" when it names none.
   */
  static colourKey(text) {
    const words = LostFoundCore.words(text);
    for (const [key, names] of Object.entries(COLOURS)) {
      if (names.some((n) => words.includes(n))) return key;
    }
    return "";
  }

  /** Whole days from date a to date b (YYYY-MM-DD), b minus a. */
  static daysBetween(a, b) {
    return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
  }

  /** Today's date as YYYY-MM-DD in the visitor's own time zone. */
  static today(now = new Date()) {
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  }

  /** The date n days before today, as YYYY-MM-DD. */
  static daysAgo(n, now = new Date()) {
    const d = new Date(`${LostFoundCore.today(now)}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString().slice(0, 10);
  }

  /**
   * Check a search before any item is looked at.
   *
   * :param query: {category, colour, brand, lostOn, description}
   * :return: A reason when the search cannot run, or "".
   */
  static searchProblem(query, today = LostFoundCore.today()) {
    if (!Object.hasOwn(CATEGORIES, query.category)) return "Choose what kind of item it is.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(query.lostOn || "")) return "Give the date it was lost as YYYY-MM-DD.";
    const age = LostFoundCore.daysBetween(query.lostOn, today);
    if (age < 0) return "The date it was lost is in the future.";
    if (age > 90) return "Desks keep found items for up to 90 days. Anything lost earlier has been passed on.";
    return "";
  }

  /**
   * Score one found item against a search, out of 100. Code decides, so the same search
   * always gets the same answer.
   *
   * :param query: The checked search.
   * :param item: A found item from the desk's log.
   * :return: {score, reasons}, score 0 when it cannot be the item.
   */
  static score(query, item) {
    const reasons = [];
    if (item.category !== query.category || (item.status !== "held" && item.status !== "moved")) return { score: 0, reasons };
    // Found before it was lost: not this item.
    const after = LostFoundCore.daysBetween(query.lostOn, item.foundOn);
    if (after < 0) return { score: 0, reasons };
    let score = 45;
    reasons.push("kind");
    const colour = LostFoundCore.colourKey(query.colour);
    if (colour && colour === item.colour) {
      score += 20;
      reasons.push("colour");
    } else if (colour) {
      score -= 15;
    }
    // A desk that keeps its scrambles private can't score a brand here; that only the owner's proof checks.
    const brand = item.proofHash || item.brand ? LostFoundCore.words(query.brand).join(" ") : "";
    const sameBrand = item.proofHash
      ? LostFoundCore.hashWords(item.proofHash.salt, query.brand).join(" ") === (item.proofHash.brand[0] || []).join(" ")
      : brand === LostFoundCore.words(item.brand).join(" ");
    if (brand && sameBrand) {
      score += 15;
      reasons.push("brand");
    } else if (brand && LostFoundCore.hasBrand(item)) {
      score -= 10;
    }
    if (after <= 2) {
      score += 15;
      reasons.push("date");
    } else if (after <= 7) {
      score += 8;
      reasons.push("date");
    }
    if (query.area && query.area === item.area) {
      score += 10;
      reasons.push("place");
    }
    const said = new Set(LostFoundCore.words(query.description));
    const shared = (item.keywords || []).filter((k) => LostFoundCore.words(k).every((w) => said.has(w)));
    if (shared.length) {
      score += Math.min(5, shared.length * 3);
      reasons.push("details");
    }
    // Another desk asking "handed in by <desk>" about an item it passed on: this is that item.
    const from = LostFoundCore.words(item.from);
    if (from.length && said.has("handed") && from.every((w) => said.has(w))) {
      score += 10;
      reasons.push("handed");
    }
    return { score: Math.max(0, Math.min(100, score)), reasons };
  }

  /**
   * The public view of a possible match: what a desk may say before ownership is proven.
   * Never the brand, the private proof facts or the exact description.
   */
  static publicMatch(item, score, reasons = [], opensItems = false) {
    const category = CATEGORIES[item.category];
    // A handed-on item: only where it went and when. Its proof is checked by the desk that has it.
    if (item.status === "moved") {
      return { ref: item.ref, kind: category.label, icon: category.icon, colour: item.colour, foundOn: item.foundOn, area: item.area, score, why: reasons,
        movedTo: { desk: item.movedTo.desk, name: item.movedTo.name, on: item.movedTo.on } };
    }
    return {
      ref: item.ref,
      kind: category.label,
      icon: category.icon,
      colour: item.colour,
      foundOn: item.foundOn,
      area: item.area,
      score,
      thumb: item.thumb || "",
      features: item.keywords || [],
      why: reasons,
      proofQuestions: LostFoundCore.questions(item, opensItems),
    };
  }

  /**
   * The questions a desk can check for an item, in the order it asks them. The "inside"
   * question of a bag or wallet needs the item opened, so a desk that doesn't open items
   * skips it; marks and brand are visible from the outside.
   */
  /**
   * True when the desk can check fewer than PROOF_NEEDED details of an item. One answer then
   * releases the record, but the item is only handed over in person against photo ID.
   */
  static pickupOnly(item, opensItems) {
    return LostFoundCore.questions(item, opensItems).length < PROOF_NEEDED;
  }

  static asksInside(category, opensItems) { return !CATEGORIES[category]?.sealed || Boolean(opensItems); }

  static questions(item, opensItems) {
    const category = CATEGORIES[item.category];
    const list = [];
    if (LostFoundCore.asksInside(item.category, opensItems)) list.push({ id: "inside", text: category.inside });
    list.push({ id: "marks", text: MARKS_QUESTION });
    if (LostFoundCore.hasBrand(item)) list.push({ id: "brand", text: BRAND_QUESTION });
    return list;
  }

  /**
   * Every item a desk has, from what its site publishes and its shared log.
   *
   * :param published: The desk's own items (desk-data), dated in days ago.
   * :param log: {logged, moved, returned} from the shared log.
   */
  static shelf(published, { logged = [], moved = {}, returned = [] } = {}, now = new Date(), keep = false) {
    // keep: the fictional desks' own items stay on the shelf after a booking, so every visitor can
    // try the whole claim. Everything else leaves the shelf once booked.
    const builtIn = new Set(keep ? published.map((i) => i.ref) : []);
    const gone = new Set(returned.filter((ref) => !builtIn.has(ref)));
    const own = published.map((i) => ({
      ...i,
      // A real desk can give the date itself; daysAgo keeps made-up entries recent.
      foundOn: i.foundOn || LostFoundCore.daysAgo(i.daysAgo, now),
      // Handed on to another desk (an airline gives what it finds on board to the airport):
      // the record stays so a search can say where the item went.
      ...(i.movedTo ? { status: "moved", movedTo: { ...i.movedTo, on: LostFoundCore.daysAgo(i.movedTo.daysAgo, now) } } : { status: "held" }),
    }));
    return own.concat(logged)
      .map((i) => (moved[i.ref] ? { ...i, status: "moved", movedTo: moved[i.ref] } : i))
      .map((i) => ({ ...i, status: gone.has(i.ref) ? "returned" : i.status || "held" }));
  }

  /**
   * Search a desk's log.
   *
   * :param items: The desk's found items.
   * :param query: {category, colour, brand, lostOn, description}
   * :return: {ok: true, matches} with at most 3 public matches, or {ok: false, reason}.
   */
  static findMatches(items, query, today = LostFoundCore.today(), opensItems = false) {
    const problem = LostFoundCore.searchProblem(query, today);
    if (problem) return { ok: false, reason: problem };
    const held = items.filter((i) => i.status === "held");
    const kind = held.filter((i) => i.category === query.category);
    const date = kind.filter((i) => LostFoundCore.daysBetween(query.lostOn, i.foundOn) >= 0);
    // Items handed on to another desk are searched too, so the answer can say where one went.
    const close = items.filter((i) => i.status === "held" || i.status === "moved")
      .map((item) => ({ item, ...LostFoundCore.score(query, item) }))
      .filter((m) => m.score >= MATCH_THRESHOLD)
      .sort((a, b) => b.score - a.score);
    const matches = close.slice(0, 3).map((m) => LostFoundCore.publicMatch(m.item, m.score, m.reasons, opensItems));
    // How the desk narrowed its own log, as counts only: no item leaves the desk this way.
    const funnel = { held: held.length, kind: kind.length, date: date.length, close: close.length };
    return { ok: true, checked: held.length, funnel, matches };
  }

  /**
   * True when an answer names at least one of the item's private facts. A fact of
   * several words needs all of them.
   */
  static answerFits(answer, facts) {
    const said = new Set(LostFoundCore.words(answer));
    return facts.some((fact) => {
      const need = LostFoundCore.words(fact);
      return need.length > 0 && need.every((w) => said.has(w));
    });
  }

  /**
   * Check an owner's answers against the item's private facts. A question left blank
   * ("I don't know") costs nothing; with fewer than PROOF_NEEDED answers the desk can't
   * decide, uses no try and asks for a visit with photo ID instead.
   *
   * :param item: The found item, or undefined for an unknown ref.
   * :param answers: {inside?, marks?, brand?}, by the ids of questions(item).
   * :param triesUsed: Wrong proofs already given for this item.
   * :return: {ok, verified, triesLeft, tooFew?, item?} or {ok: false, reason}.
   */
  static verify(item, answers, triesUsed, opensItems = false) {
    if (!item) return { ok: false, reason: "This desk has no item with that reference." };
    if (item.status === "moved") return { ok: false, reason: `This item was handed to ${item.movedTo.name}. Ask them; they check the proof.`, movedTo: { desk: item.movedTo.desk, name: item.movedTo.name, on: item.movedTo.on } };
    if (item.status !== "held") return { ok: false, reason: "This item has already been returned to its owner." };
    if (triesUsed >= MAX_TRIES) {
      return { ok: false, reason: "Too many wrong answers for this item. Visit the desk with photo ID to claim it." };
    }
    // A desk that publishes no proof facts and has no shared log to check them can't decide online.
    if (!item.proofHash && !item.proof) {
      return { ok: true, verified: false, noCheck: true, triesLeft: MAX_TRIES - triesUsed, reason: "This desk can't check answers online yet, so claim the item at the desk with photo ID. No try was used." };
    }
    const asked = LostFoundCore.questions(item, opensItems);
    const given = asked
      .map((q) => [q.id, String(answers?.[q.id] || "").trim()])
      .filter(([, a]) => a);
    // A desk that cannot open an item may have only one question to ask (marks, no brand):
    // then that one answer is all it can need.
    if (given.length < Math.min(PROOF_NEEDED, asked.length)) {
      return { ok: true, verified: false, tooFew: true, triesLeft: MAX_TRIES - triesUsed };
    }
    // An answer stuffed with guesses would fit more facts, so each must be a few words.
    if (given.some(([, a]) => LostFoundCore.meaningfulWords(a).length > MAX_ANSWER_WORDS)) {
      return { ok: true, verified: false, tooLong: true, triesLeft: MAX_TRIES - triesUsed, reason: `Answer each question in a few words (${MAX_ANSWER_WORDS} at most). No try was used.` };
    }
    // Every answer must fit, and one must name something specific: everyday words alone are guessable.
    const fits = given.map(([id, a]) => LostFoundCore.factFits(item, id, a));
    if (!fits.every(Boolean) || !fits.includes("specific")) {
      const triesLeft = MAX_TRIES - triesUsed - 1;
      return { ok: true, verified: false, triesLeft };
    }
    return {
      ok: true,
      verified: true,
      pickupOnly: LostFoundCore.pickupOnly(item, opensItems),
      item: {
        ref: item.ref,
        kind: CATEGORIES[item.category].label,
        description: item.description,
        colour: item.colour,
        foundOn: item.foundOn,
        area: item.area,
        photo: LostFoundCore.photo(item.photo, 720),
      },
    };
  }
}
