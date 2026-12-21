// The desk page: the desk's own branded site. A public half (how to get an item back, what
// the desk asks, how it keeps things private) and a staff half (what it holds, logging a
// found item, returns booked), plus the "Ask the desk" assistant panel.
// site-actions.js and site.js import this module by the same URL, so they share App.page.
import { DESK, PARTNERS, STORE } from "../desk-data.js";
import { CATEGORIES, COLOURS } from "../shared/lf-core.js";
import { Icons } from "../shared/icons.js";
import { Brand } from "./brand.js";
import { DeskStore } from "./desk-store.js";

export class DeskPage {
  static STEPS = [
    ["search", "Describe it on Reclaim", "One sentence: what it is, where and when."],
    ["shield-check", "Prove it's yours", "Answer two of our questions. \"I don't know\" is free."],
    ["store-2", "Collect or have it posted", "Choose pickup or post in our own booking window."],
  ];

  constructor(doc, store) {
    this.doc = doc;
    this.store = store;
    this.selected = null;
  }

  $(selector) {
    return this.doc.querySelector(selector);
  }

  el(tag, className = "", text = "") {
    const element = this.doc.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  start() {
    Brand.apply(this.doc);
    for (const id of ["#brand-mark", "#panel-mark"]) this.$(id).innerHTML = Icons.svg(DESK.icon);
    Brand.wordmark(this.$("#brand-word"), this.$("#brand-sub"));
    this.$("#find-link").innerHTML = `<span>Find my item</span>${Icons.svg("arrow-right")}`;
    this.drawPublic();
    this.fillSelect("#log-category", Object.entries(CATEGORIES).map(([k, v]) => [k, v.label]), "Choose");
    this.fillSelect("#log-colour", Object.keys(COLOURS).map((k) => [k, k[0].toUpperCase() + k.slice(1)]), "Choose");
    this.fillSelect("#log-area", DESK.areas.map((a) => [a, a]), "Choose");
    this.$("#log-submit").innerHTML = `${Icons.svg("add")}<span>Add to the log</span>`;
    this.$("#log-form").addEventListener("submit", (event) => this.submitLog(event));
    this.startAssistantPanel();
    this.startViews();
    // Returns booked in the desk's own window (another tab) show up here at once.
    globalThis.addEventListener?.("storage", () => this.refresh());
    // Returns booked in another tab, or other staff's changes, reach the shared log: read it again on return.
    globalThis.addEventListener?.("focus", async () => { if (DeskStore.shared) { await DeskStore.load(); this.refresh(); } });
    this.refresh();
    this.startStaff();
  }

  /** Read the shared log, then show it; staff sign in with the desk's key to change it. */
  async startStaff() {
    const form = this.$("#staff-key"), on = this.$("#staff-on"), locked = this.$("#staff-locked");
    const show = () => {
      const shared = Boolean(DeskStore.shared), staff = shared && Boolean(DeskStore.staffKey()), demo = staff && DeskStore.staffKey() === "demo";
      form.hidden = !shared || staff;
      locked.hidden = !shared || staff;
      // The held list and the log form are staff's: with a shared log, nobody else sees them.
      this.$("#staff-grid").hidden = Boolean(STORE.url) && !staff;
      on.hidden = !(staff || DeskStore.trouble);
      on.dataset.demo = String(demo);
      this.$("#staff-out").hidden = !staff;
      this.$("#staff-on-text").textContent = DeskStore.trouble
        || (demo ? "Demo staff, sample data. What you log shows up in Reclaim searches and is removed after a day." : "Signed in as staff. Changes save to the desk's shared log.");
      this.refresh();
    };
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const input = this.$("#staff-key-input"), error = this.$("#staff-key-error");
      const ok = input.value.trim() && (await DeskStore.signIn(input.value.trim()));
      error.hidden = Boolean(ok);
      error.textContent = ok ? "" : "That staff key isn't right for this desk.";
      input.setAttribute("aria-invalid", ok ? "false" : "true");
      if (ok) input.value = ""; else input.focus();
      show();
    });
    this.$("#staff-demo").addEventListener("click", async () => { if (await DeskStore.signIn("demo")) { show(); this.$("#log-category").focus(); } });
    this.$("#staff-out").addEventListener("click", async () => { DeskStore.setStaffKey(""); await DeskStore.load(); show(); });
    await DeskStore.load();
    show();
  }

  /** Wait for a change to reach the shared log; a refusal comes back as the result. */
  async saved(result) {
    if (!result.ok || !this.store.saving) return result;
    const out = await this.store.saving;
    this.store.saving = null;
    return out.ok ? result : { ok: false, reason: out.reason, errors: {} };
  }

  /** The public half: open now, the desk's facts, the steps, what it asks, privacy. */
  drawPublic() {
    const open = Brand.openNow();
    const line = this.$("#open-now");
    line.dataset.open = String(open.open);
    line.innerHTML = Icons.svg("time");
    line.append(this.el("span", "", open.line));
    this.facts(this.$("#desk-facts"), [
      ["Where", DESK.where],
      ["Hours", DESK.hours],
      ["We keep items", `${DESK.keepsDays} days`],
      ["Post", DESK.postFee],
    ]);
    const steps = this.$("#steps");
    for (const [icon, title, text] of DeskPage.STEPS) {
      const li = this.el("li");
      li.innerHTML = `<span class="step-icon">${Icons.svg(icon)}</span>`;
      li.append(this.el("b", "", title), this.el("p", "", text));
      steps.append(li);
    }
    const asks = DESK.opensItems
      ? ["What was inside or with it", "Any marks: a patch, a sticker, a scratch", "The brand"]
      : ["What it looks like from outside", "Any marks you can see", "The brand on it"];
    for (const text of asks) {
      const li = this.el("li");
      li.innerHTML = Icons.svg("check");
      li.append(this.el("span", "", text));
      this.$("#proof-asks").append(li);
    }
    const privacy = [
      ["eye-off", "Other sites see only the kind, colour, day and area of what we hold."],
      ["lock", "Photos stay blurred until you prove it's yours."],
      ["shield-check", "We release it after two right answers. \"I don't know\" costs nothing; three wrong tries and you collect it in person with photo ID."],
    ];
    for (const [icon, text] of privacy) {
      const li = this.el("li");
      li.innerHTML = `<span class="chip-icon">${Icons.svg(icon)}</span>`;
      li.append(this.el("p", "", text));
      this.$("#privacy").append(li);
    }
  }

  facts(list, rows) {
    for (const [k, v] of rows) list.append(this.el("dt", "", k), this.el("dd", "", v));
  }

  /** The floating "Ask the desk" panel that holds the runtime chat. */
  startAssistantPanel() {
    const panel = this.$("#assistant-panel");
    const opener = this.$("#assistant-open");
    const close = this.$("#assistant-close");
    this.$("#launch-icon").innerHTML = Icons.svg("chat-3");
    close.innerHTML = Icons.svg("close");
    const show = (open) => {
      panel.hidden = !open;
      opener.hidden = open;
      opener.setAttribute("aria-expanded", String(open));
      if (open) this.doc.getElementById("ns-input")?.focus?.();
      else opener.focus?.();
    };
    opener.addEventListener("click", () => show(true));
    close.addEventListener("click", () => show(false));
    this.doc.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !panel.hidden && !this.doc.querySelector?.("body > dialog[open]")) show(false);
    });
  }

  fillSelect(selector, options, placeholder) {
    const select = this.$(selector);
    const first = this.doc.createElement("option");
    first.value = "";
    first.textContent = placeholder;
    select.append(first);
    for (const [value, label] of options) {
      const option = this.doc.createElement("option");
      option.value = value;
      option.textContent = label;
      select.append(option);
    }
  }

  refresh() {
    const items = this.store.items();
    const held = items.filter((i) => i.status === "held");
    const moved = items.filter((i) => i.status === "moved").length, returned = items.filter((i) => i.status === "returned").length;
    this.$("#field-count").textContent = [`${held.length} held`, moved && `${moved} handed on`, `${returned} returned`].filter(Boolean).join(" · ");
    this.renderHeld(held);
    this.renderReturns();
    if (["board", "ticket"].includes(DESK.brand.layout)) this.$("#held-now").textContent = String(held.length);
    this.renderRecent(held);
  }

  /** Layouts with a "Handed in lately" row: the newest held items, photo blurred, kind, day and area only. */
  renderRecent(held) {
    if (DESK.brand.layout !== "board") return;
    const list = this.$("#recent");
    list.replaceChildren();
    const ago = (n) => (n === 0 ? "Today" : n === 1 ? "Yesterday" : `${n} days ago`);
    for (const item of held.filter((i) => i.photo).sort((a, b) => a.daysAgo - b.daysAgo).slice(0, 5)) {
      const li = this.el("li");
      li.innerHTML = `<span class="ph"><img alt="" loading="lazy" src="https://images.unsplash.com/${item.photo}?auto=format&fit=crop&w=360&q=60"></span>`;
      const text = this.el("span");
      text.append(this.el("b", "", CATEGORIES[item.category].label), this.el("small", "", `${ago(item.daysAgo)} · ${item.area}`));
      li.append(text);
      list.append(li);
    }
  }

  /** The help layout shows travellers and staff as two views, switched from the header. */
  startViews() {
    if (DESK.brand.layout !== "help") return;
    const staffTab = this.$("#tab-staff");
    const findTab = this.$("#tab-find");
    const show = () => {
      const staff = globalThis.location?.hash === "#staff";
      this.doc.body.dataset.view = staff ? "staff" : "find";
      staffTab.setAttribute("aria-selected", String(staff));
      findTab.setAttribute("aria-selected", String(!staff));
    };
    globalThis.addEventListener?.("hashchange", () => { show(); globalThis.scrollTo?.(0, 0); });
    show();
  }

  /** An empty list: an icon in a circle, a title, one sentence and, when there is one, the next action. */
  emptyState(iconName, title, text, action) {
    const box = this.el("div", "empty");
    const ring = this.el("span", "empty-ic");
    ring.innerHTML = Icons.svg(iconName);
    box.append(ring, this.el("p", "empty-title", title), this.el("p", "empty-text", text));
    if (action) {
      const b = this.el("button", "btn btn-secondary empty-act", action[0]);
      b.type = "button";
      b.addEventListener("click", action[1]);
      box.append(b);
    }
    return box;
  }

  /** What the desk holds now, newest first; each row opens the full staff record. */
  renderHeld(held) {
    const box = this.$("#stage");
    box.replaceChildren();
    if (!held.length) {
      box.append(this.emptyState("archive-drawer", "Nothing held right now", "Items you log show up here, newest first.", ["Log a found item", () => this.$("#log-category").focus()]));
      return;
    }
    const list = this.el("ul", "cards");
    for (const item of held) {
      const li = this.el("li");
      const button = this.el("button", "card");
      button.type = "button";
      button.setAttribute("aria-pressed", String(item.ref === this.selected));
      button.innerHTML = `<span class="card-icon">${Icons.svg(CATEGORIES[item.category].icon)}</span>`;
      const body = this.el("span", "card-body");
      body.append(this.el("b", "", item.description), this.el("small", "", `${item.area} · ${item.foundOn}`));
      button.append(body, this.el("span", "card-ref", item.ref));
      button.addEventListener("click", () => this.select(item.ref));
      li.append(button);
      list.append(li);
    }
    box.append(list);
  }

  /** Show one item's full record (staff view), its private proof facts stay scrambled. */
  select(ref) {
    const box = this.$("#selected");
    if (this.selected === ref) {
      this.selected = null;
      box.hidden = true;
      this.refresh();
      return;
    }
    const item = this.store.item(ref);
    this.selected = ref;
    box.hidden = false;
    box.replaceChildren();
    const head = this.el("div", "section-head");
    head.append(this.el("h3", "", item.description), this.el("span", "card-ref", item.ref));
    const list = this.el("dl", "facts");
    this.facts(list, [
      ["Found", `${item.foundOn}, ${item.area}`],
      ["Private details", "Held scrambled: the desk can check them but not read them"],
      ["Wrong proofs", `${this.store.triesUsed(ref)} of 3`],
    ]);
    box.append(head, list);
    if (PARTNERS.length) box.append(this.handOnForm(item));
    this.renderHeld(this.store.items().filter((i) => i.status === "held"));
  }

  /** Staff hand a held item on to another desk on the network; the record says where it went. */
  handOnForm(item) {
    const form = this.el("form", "hand-on");
    form.noValidate = true;
    const row = this.el("div", "field-row");
    const label = this.el("label", "", "Hand on to another desk");
    const select = this.el("select");
    select.id = label.htmlFor = "hand-on-to";
    select.name = "to";
    select.append(new Option("Choose a desk", ""), ...PARTNERS.map((p) => new Option(p.name, p.id)));
    const error = this.el("p", "field-error");
    error.setAttribute("role", "alert");
    error.hidden = true;
    const go = this.el("button", "btn btn-secondary btn-block", "Hand on");
    go.type = "submit";
    row.append(label, select);
    form.append(row, error, go);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const result = select.value ? await this.handOn(item.ref, select.value) : { ok: false, reason: "Choose the desk that now holds it." };
      if (!result.ok) {
        error.textContent = result.reason;
        error.hidden = false;
        select.setAttribute("aria-invalid", "true");
        select.focus();
      }
    });
    return form;
  }

  /** The page's own hand-on operation; the assistant's hand_on_item calls this too. */
  async handOn(ref, to) {
    const result = await this.saved(this.store.handOn(ref, to));
    if (!result.ok) { this.refresh(); return result; }
    const box = this.$("#selected");
    if (this.selected === ref) {
      box.querySelector(".hand-on")?.replaceWith(this.el("p", "hand-on-done", `Handed to ${result.movedTo.name} on ${result.movedTo.on}. A search here now says they have it.`));
    }
    this.refresh();
    return result;
  }

  async submitLog(event) {
    event.preventDefault();
    const form = event.target;
    const entry = Object.fromEntries(new FormData(form).entries());
    const result = await this.logItem(entry);
    const error = this.$("#log-error");
    for (const el of form.elements) {
      if (el.name) el.setAttribute("aria-invalid", result.errors?.[el.name] ? "true" : "false");
    }
    if (!result.ok) {
      error.textContent = result.reason;
      error.hidden = false;
      form.elements[Object.keys(result.errors || {})[0]]?.focus();
      return;
    }
    error.hidden = true;
    form.reset();
    this.select(result.ref);
  }

  /** The page's own log operation; the assistant's log_found_item calls this too. */
  async logItem(entry) {
    const result = await this.saved(this.store.logItem(entry));
    this.refresh();
    return result;
  }

  renderReturns() {
    const list = this.$("#returns-list");
    const returns = this.store.returns();
    this.$("#returns-count").textContent = String(returns.length);
    list.replaceChildren();
    if (!returns.length) {
      const li = this.el("li", "empty-row");
      li.append(this.emptyState("truck", "No returns booked yet", "An owner books pickup or post here after proving an item is theirs."));
      list.append(li);
      return;
    }
    for (const r of returns.slice().reverse()) {
      const row = this.el("li", "row");
      row.innerHTML = `<span class="chip-icon">${Icons.svg(r.method === "pickup" ? "store-2" : "truck")}</span>`;
      const main = this.el("div", "row-main");
      main.append(this.el("div", "row-title", r.name ? `${r.ref} · ${r.name}` : r.ref), this.el("div", "row-sub", !r.method ? "Booked. Staff sign in to see who and when." : r.method === "pickup" ? `Pickup ${r.slot}` : "Post"));
      row.append(main, ...(r.reference ? [this.el("span", "tag", r.reference)] : []));
      list.append(row);
    }
  }
}

export class App {
  static page = null;
  static start(doc) {
    const page = new DeskPage(doc, new DeskStore());
    page.start();
    return page;
  }
}

App.page = App.start(document);
