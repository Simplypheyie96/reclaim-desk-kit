// One desk's log, proofs and returns. The page, the assistant's actions, the bridge and
// the return window all go through this class, so they follow one set of rules.
// Staff entries, hand-ons and booked returns live in the desk's shared log (STORE, the
// workers/desk-store worker), so every visitor and every traveller's agent sees them; without
// one they stay in this browser's storage for the desk's origin. Wrong proofs stay per browser.
import { DESK, PARTNERS, STORE } from "../desk-data.js";
import { CATEGORIES, COLOURS, LostFoundCore } from "../shared/lf-core.js";
import { Brand } from "./brand.js";

export class DeskStore {
  /**
   * :param storage: A Storage-like object (localStorage in a browser, a Map wrapper in tests).
   * :param now: The current time, for tests.
   */
  constructor(storage = DeskStore.defaultStorage(), now = new Date()) {
    this.storage = storage;
    this.now = now;
    this.key = `lf-${DESK.id}`;
  }

  /** The shared log as last read: {logged, moved, returned, returns?, records?}. null = this browser only. */
  static shared = null;
  /** Why the shared log couldn't be read, or "". */
  static trouble = "";
  static SHARED = ["logged", "moved", "returns"];

  /** The staff key typed on this desk's page, kept for this tab only. */
  static staffKey() {
    try { return globalThis.sessionStorage?.getItem(`lf-${DESK.id}-staff`) || ""; } catch { return ""; }
  }

  static setStaffKey(key) {
    try { key ? globalThis.sessionStorage.setItem(`lf-${DESK.id}-staff`, key) : globalThis.sessionStorage.removeItem(`lf-${DESK.id}-staff`); } catch {}
  }

  static async call(path = "", init = {}) {
    const key = DeskStore.staffKey();
    const res = await fetch(`${STORE.url}/desks/${STORE.desk}${path}`, { ...init, headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(init.headers || {}) } });
    const body = res.status === 204 ? { ok: true } : await res.json().catch(() => ({ ok: false, reason: "The desk's shared log gave an answer it couldn't read." }));
    return { status: res.status, body };
  }

  static UNSAVED = "The desk's shared log can't be reached. Nothing was saved; try again.";

  /** True when this desk's shared log was asked for and didn't answer. */
  static unreachable() {
    return Boolean(STORE.url && !DeskStore.shared && DeskStore.trouble);
  }

  /** Read the shared log. Without a store the page uses this browser's storage; when the log can't be reached, nothing is saved. */
  static async load() {
    if (!STORE.url) return false;
    try {
      const { status, body } = await DeskStore.call();
      if (status !== 200 || !body.ok) throw new Error(body.reason);
      DeskStore.shared = body;
      DeskStore.trouble = "";
      return true;
    } catch (error) {
      DeskStore.shared = null;
      DeskStore.trouble = "The desk's shared log can't be reached, so staff changes and returns aren't shown.";
      return false;
    }
  }

  /** Sign in with a staff key: "" when it is right for this desk, else what went wrong, in words for the page. */
  static async signIn(key) {
    DeskStore.setStaffKey(key);
    const { status } = await DeskStore.call("/staff").catch(() => ({ status: 0 }));
    if (status !== 204) DeskStore.setStaffKey("");
    if (status === 401) return "That staff key isn't right for this desk.";
    if (status !== 204) return "The desk's shared log can't be reached right now, so nobody can sign in. Try again in a moment.";
    await DeskStore.load();
    return "";
  }

  /** Save one change to the shared log; on refusal, read it again so the page shows what is true. */
  static async push(body) {
    try {
      const { body: out } = await DeskStore.call("", { method: "POST", body: JSON.stringify(body) });
      if (out.ok && out.log) DeskStore.shared = { ...DeskStore.shared, ...out.log };
      else await DeskStore.load();
      return out;
    } catch {
      await DeskStore.load();
      return { ok: false, reason: DeskStore.UNSAVED };
    }
  }

  /** The next free ref: one past the highest so far, not the count, since demo items expire and a count would reuse a ref still in the log. */
  static nextRef(logged) {
    return `${DESK.prefix}-${logged.reduce((top, i) => Math.max(top, Number(i.ref.split("-").pop()) || 0), 9000) + 1}`;
  }

  /**
   * Save a logged item. Someone else may have logged one at the same moment and taken its ref: push has then
   * read the log again, so the item takes the next free ref and is sent again, three times at most.
   */
  static async pushItem(item) {
    let out = await DeskStore.push({ op: "log", item });
    for (let again = 0; out.taken && DeskStore.shared && again < 3; again += 1) {
      out = await DeskStore.push({ op: "log", item: { ...item, ref: DeskStore.nextRef(DeskStore.shared.logged || []) } });
    }
    return out;
  }

  /** Staff changes need the shared log and the staff key, on a desk that has one: a change kept only in this browser would look saved. */
  staffProblem() {
    if (DeskStore.unreachable()) return DeskStore.UNSAVED;
    return DeskStore.shared && !DeskStore.staffKey() ? "Staff sign in first: on the desk's page, open Staff desk and enter the staff key." : "";
  }

  /** localStorage when it works, else memory, so a blocked storage never breaks the page. */
  static defaultStorage() {
    try {
      const probe = "__lf_probe";
      globalThis.localStorage.setItem(probe, "1");
      globalThis.localStorage.removeItem(probe);
      return globalThis.localStorage;
    } catch {
      const memory = new Map();
      return {
        getItem: (k) => (memory.has(k) ? memory.get(k) : null),
        setItem: (k, v) => memory.set(k, String(v)),
        removeItem: (k) => memory.delete(k),
      };
    }
  }

  read(name, fallback) {
    if (DeskStore.shared && DeskStore.SHARED.includes(name)) {
      if (name === "returns") return DeskStore.shared.returns || (DeskStore.shared.returned || []).map((ref) => ({ ref }));
      return structuredClone(DeskStore.shared[name] ?? fallback);
    }
    try {
      const raw = this.storage.getItem(`${this.key}-${name}`);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  write(name, value) {
    if (DeskStore.shared && DeskStore.SHARED.includes(name)) {
      DeskStore.shared[name] = value;
      if (name === "returns") DeskStore.shared.returned = value.map((r) => r.ref);
      return;
    }
    this.storage.setItem(`${this.key}-${name}`, JSON.stringify(value));
  }

  today() {
    return LostFoundCore.today(this.now);
  }

  /** Every item in the log: the demo items, then staff entries, with returned ones marked. */
  items() {
    // The site publishes no full descriptions; signed-in staff get them from the shared log.
    const records = (DeskStore.staffKey() && DeskStore.shared?.records) || {};
    const published = DESK.items.map((i) => (records[i.ref] ? { ...i, description: records[i.ref] } : i));
    return LostFoundCore.shelf(published, { logged: this.read("logged", []), moved: this.read("moved", {}), returned: this.returns().map((r) => r.ref) }, this.now, DESK.demo);
  }

  item(ref) {
    return this.items().find((i) => i.ref === ref);
  }

  /** The sample photo a logged item of this kind and colour gets on the fictional desks; "" when there is none. */
  static samplePhoto(category, colour) {
    return DeskStore.stockPhoto(`${category}-${colour}`);
  }

  /** The photos demo staff can try the photo step with: their names, on the fictional desks only. */
  static samples() {
    return DeskStore.staffKey() ? Object.keys(DeskStore.shared?.stock || {}).filter((k) => k.startsWith("sample-")).map((k) => k.slice(7)) : [];
  }

  static stockPhoto(key) {
    const name = DeskStore.staffKey() && DeskStore.shared?.stock?.[key];
    return name ? new URL(`/photos/${name}.jpg`, location.href).href : "";
  }

  /** Whether staff logged this item (not one of the desk's built-in ones). */
  isLogged(ref) {
    return this.read("logged", []).some((i) => i.ref === ref);
  }

  /** Public facts about the desk: name, opening hours, where it is, how returns work. */
  info() {
    return {
      desk: `${DESK.name} ${DESK.unit}`,
      where: DESK.where,
      hours: DESK.hours,
      keepsItemsFor: `${DESK.keepsDays} days`,
      today: this.today(),
      kinds: Object.fromEntries(Object.entries(CATEGORIES).map(([k, v]) => [k, v.label])),
      colours: Object.keys(COLOURS),
      returns: `Collect in person at ${DESK.where}, or have it posted. ${DESK.postFee}`,
      howToClaim: "Search with find_matches, answer 2 of the item's proof questions (or the only one, when it has one) with verify_owner, then book_return opens a window on this desk's site where the owner chooses pickup or post and types their own details.",
      proof: DESK.opensItems
        ? "Staff open found items to log them, so the desk can ask what was inside, the marks on it and its brand. Answer any 2; say you don't know to skip one, which costs no try."
        : "Staff never open found items, so the desk asks only what shows without opening it, such as marks, tags or damage, the brand, or a phone's lock screen. Answer 2, or the only one when there is one; say you don't know to skip one, which costs no try.",
      visit: this.visit(),
      privacy: "This desk never shares its log. A search gets only the kind, colour, date, area and a few plain features of a possible match, with a blurred photo. The full record is released only after the owner's answers match the item's private details.",
    };
  }

  find(query) {
    return LostFoundCore.findMatches(this.items(), query, this.today(), DESK.opensItems);
  }

  triesUsed(ref) {
    return this.read("tries", {})[ref] || 0;
  }

  /**
   * Check an owner's answers. Each wrong proof uses one of the item's tries.
   *
   * :return: The core's verdict, with how to collect when it passes.
   */
  /** How to claim in person when the questions can't settle it. */
  visit() {
    return `Bring photo ID to ${DESK.where} (${DESK.hours}). Staff check the item with you there. We keep it ${DESK.keepsDays} days.`;
  }

  verify(ref, answers) {
    const item = this.item(ref);
    // A desk whose shared log holds the scrambled answers publishes none of them: the log checks
    // the proof and counts the tries, where no visitor can reset them or guess offline.
    if (item && !item.proofHash && STORE.url) return this.verifyShared(ref, answers);
    const result = LostFoundCore.verify(item, answers, this.triesUsed(ref), DESK.opensItems);
    if (result.ok && !result.verified && !result.tooFew && !result.tooLong && !result.noCheck) {
      const tries = this.read("tries", {});
      tries[ref] = (tries[ref] || 0) + 1;
      this.write("tries", tries);
    }
    return this.verdict(result);
  }

  async verifyShared(ref, answers) {
    const { body } = await DeskStore.call("", { method: "POST", body: JSON.stringify({ op: "verify", ref, answers }) })
      .catch(() => ({ body: { ok: false, reason: "The desk's shared log can't be reached, so the answers weren't checked and no try was used. Try again." } }));
    // The shared log keeps a built-in item's age, not its date: the owner sees the same day the search showed.
    if (body.item && !body.item.foundOn) body.item.foundOn = this.item(ref)?.foundOn;
    return this.verdict(body);
  }

  /** What the owner does next: collect in person when the answers fell short, book a return when they fit. */
  verdict(result) {
    if (!result.verified) result.visit = this.visit();
    if (result.verified) {
      result.next = "On Reclaim, call book_return with the same ref and answers to choose pickup or post in this desk's own window. In this desk's own chat, tell the owner to find the item on Reclaim and book it there.";
    }
    return result;
  }

  /** Pickup slots for the next three days the desk is open. */
  pickupSlots() {
    const slots = [];
    for (let day = 1; slots.length < 6 && day < 10; day += 1) {
      const date = LostFoundCore.daysAgo(-day, this.now);
      if (!Brand.openOn(new Date(`${date}T12:00:00Z`).getUTCDay())) continue;
      slots.push(...Brand.pickupTimes().map((time) => `${date} ${time}`));
    }
    return slots;
  }

  /**
   * Check a staff entry for a newly found item.
   *
   * :return: {fieldName: message} for each problem.
   */
  logErrors(entry) {
    const errors = {};
    if (!Object.hasOwn(CATEGORIES, entry.category)) errors.category = "Choose a kind.";
    if (!Object.hasOwn(COLOURS, entry.colour)) errors.colour = "Choose a colour.";
    if (!DESK.areas.includes(entry.area)) errors.area = "Choose where it was found.";
    if (String(entry.description || "").trim().length < 6) errors.description = "Describe it in a few words.";
    if (LostFoundCore.asksInside(entry.category, DESK.opensItems) && LostFoundCore.words(entry.inside).length === 0) errors.inside = "Add at least one private detail.";
    if (LostFoundCore.words(entry.marks).length === 0) errors.marks = "Add at least one mark, or write \"none\".";
    return errors;
  }

  /**
   * Add a found item to the log.
   *
   * :return: {ok: true, ref} or {ok: false, reason, errors}.
   */
  logItem(entry) {
    const staff = this.staffProblem();
    if (staff) return { ok: false, reason: staff, errors: {} };
    const errors = this.logErrors(entry);
    if (Object.keys(errors).length) {
      return { ok: false, reason: Object.values(errors)[0], errors };
    }
    const logged = this.read("logged", []);
    const ref = DeskStore.nextRef(logged);
    const split = (text) => String(text || "").split(/[,;]/).map((s) => s.trim()).filter(Boolean);
    // Saved scrambled, like the built-in items: the plain answers are never stored.
    const proofHash = LostFoundCore.hashProof({ inside: split(entry.inside), marks: split(entry.marks), brand: String(entry.brand || "").trim() });
    logged.push({
      ref,
      category: entry.category,
      colour: entry.colour,
      foundOn: this.today(),
      area: entry.area,
      keywords: LostFoundCore.publicWords(entry.description, proofHash),
      description: String(entry.description).trim(),
      proofHash,
      status: "held",
      ...(DeskStore.samples().includes(entry.sample) ? { sample: entry.sample } : {}),
    });
    this.write("logged", logged);
    this.provable = { ref, ok: this.canProve(logged.at(-1), { inside: split(entry.inside), marks: split(entry.marks), brand: [entry.brand] }) };
    if (DeskStore.shared) {
      this.saving = DeskStore.pushItem(logged.at(-1)).then((out) => {
        if (out.ok) this.provable.ref = out.ref;
        return out;
      });
    }
    return { ok: true, ref, foundOn: this.today() };
  }

  /** Whether an owner who remembers these details could prove the item online: everyday words alone never can. */
  canProve(item, facts) {
    const best = (id) => facts[id].find((f) => LostFoundCore.factFits(item, id, String(f)) === "specific") || facts[id][0];
    const answers = Object.fromEntries(LostFoundCore.questions(item, DESK.opensItems).map(({ id }) => [id, String(best(id) || "")]));
    return Boolean(LostFoundCore.verify(item, answers, 0, DESK.opensItems).verified);
  }

  /**
   * Record that staff handed a held item on to another desk on the network. The record stays,
   * so a search here says where it went; that desk logs it when it arrives and checks the proof.
   *
   * :return: {ok, ref, movedTo} or {ok: false, reason}
   */
  handOn(ref, to) {
    const staff = this.staffProblem();
    if (staff) return { ok: false, reason: staff };
    const item = this.item(ref);
    const partner = PARTNERS.find((p) => p.id === to);
    if (!item) return { ok: false, reason: "This desk has no item with that reference." };
    if (item.status !== "held") return { ok: false, reason: item.status === "moved" ? `This item was already handed to ${item.movedTo.name}.` : "This item has already been returned to its owner." };
    if (!partner) return { ok: false, reason: `Hand it only to a desk on the network: ${PARTNERS.map((p) => p.name).join(", ")}.` };
    const moved = this.read("moved", {});
    moved[ref] = { desk: partner.id, name: partner.name, on: this.today() };
    this.write("moved", moved);
    if (DeskStore.shared) this.saving = DeskStore.push({ op: "move", ref, to: partner.id, on: moved[ref].on });
    return { ok: true, ref, movedTo: moved[ref] };
  }

  returns() {
    return this.read("returns", []);
  }

  /**
   * Check a return before the owner types details: the proof must still pass.
   *
   * :return: A reason, or "".
   */
  async returnProblem(args) {
    if (DeskStore.unreachable()) return DeskStore.UNSAVED;
    const item = this.item(args.ref);
    if (!item) return "This desk has no item with that reference.";
    if (item.status === "moved") return `This item was handed to ${item.movedTo.name}. Ask them; they check the proof.`;
    if (item.status !== "held") return "This item has already been returned to its owner.";
    const verdict = item.proofHash || !STORE.url
      ? LostFoundCore.verify(item, args.answers, this.triesUsed(args.ref), DESK.opensItems)
      : await this.verifyShared(args.ref, args.answers);
    if (!verdict.ok || verdict.noCheck) return verdict.reason;
    if (!verdict.verified) return "The proof answers do not match this item, so nothing can be booked.";
    this.released = verdict.item; // the full record, for the window to show its owner
    return "";
  }

  /** True when this item is handed over only in person (see LostFoundCore.pickupOnly). */
  pickupOnly(ref) {
    const item = this.item(ref);
    return Boolean(item) && LostFoundCore.pickupOnly(item, DESK.opensItems);
  }

  /** The owner's details: errors by field name. */
  detailErrors(method, details, ref = "") {
    const errors = {};
    if (method === "post" && this.pickupOnly(ref)) errors.method = "We could check only one detail of this item, so it is handed over in person with photo ID, never posted.";
    if (String(details.name || "").trim().length < 2) errors.name = "Enter your name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(details.email || "").trim())) errors.email = "Enter an email address.";
    if (method === "pickup" && !this.pickupSlots().includes(details.slot)) errors.slot = "Choose a pickup time.";
    if (method === "post" && String(details.address || "").trim().length < 10) errors.address = "Enter the full postal address.";
    return errors;
  }

  /**
   * Book the return. Call only after returnProblem and detailErrors pass.
   *
   * :return: {reference, summary}
   */
  bookReturn(args, method, details) {
    if (method === "post" && this.pickupOnly(args.ref)) throw new Error(this.detailErrors(method, details, args.ref).method);
    const list = this.returns();
    const reference = `${DESK.prefix}-R${String(100 + list.length + 1)}`;
    const item = this.item(args.ref);
    const summary = method === "pickup"
      ? `${CATEGORIES[item.category].label} ${args.ref}: pickup at ${DESK.where}, ${Brand.when(details.slot)}. Bring photo ID.`
      : `${CATEGORIES[item.category].label} ${args.ref}: we'll post it to the address you gave. ${DESK.postFee}`;
    list.push({
      reference,
      ref: args.ref,
      method,
      slot: method === "pickup" ? details.slot : "",
      name: String(details.name).trim(),
      bookedOn: this.today(),
      via: details.via || "",
    });
    this.write("returns", list);
    if (DeskStore.shared) {
      const r = list.at(-1);
      this.saving = DeskStore.push({ op: "return", ref: args.ref, answers: args.answers, method, slot: r.slot, name: r.name, via: r.via, bookedOn: r.bookedOn });
    }
    return { reference, summary };
  }
}
