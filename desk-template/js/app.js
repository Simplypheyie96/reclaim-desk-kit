// The desk page: the desk's own branded site. A public half (how to get an item back, what
// the desk asks, how it keeps things private) and a staff half (what it holds, logging a
// found item, returns booked), plus the "Ask the desk" assistant panel.
// site-actions.js and site.js import this module by the same URL, so they share App.page.
import { DESK, PARTNERS, STORE, TRAVELLER_ORIGINS } from "../desk-data.js";
import { CATEGORIES, COLOURS, LostFoundCore } from "../shared/lf-core.js";
import { Icons } from "../shared/icons.js";
import { Brand } from "./brand.js";
import { DeskStore } from "./desk-store.js";
import { PhotoReader } from "./photo-reader.js";
import { OnDeviceRouter } from "../shared/ondevice-router.js";
import { ConfirmAction } from "../shared/confirm-action.js";

export class DeskPage {
  /** Without the shared log nobody can prove an item online, so the desk checks it in person. */
  static STEPS = [
    ["search", "Describe it on Reclaim", "One sentence: what it is, where and when."],
    ...(STORE.url ? [
      ["shield-check", "Prove it's yours", "Answer our questions about it. \"I don't know\" is free."],
      ["store-2", "Collect or have it posted", "Choose pickup or post in our own booking window."],
    ] : [
      ["shield-check", "Prove it's yours", "Come to the desk with photo ID and tell us what only its owner would know."],
      ["store-2", "Take it home", "We hand it over once your answers fit."],
    ]),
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
    // The field is named after the question the owner will be asked, so what staff write answers it.
    const inside = this.$("#log-inside"), hint = inside.placeholder, named = this.$("#log-inside-name"), usual = named.textContent;
    const ask = (kind) => {
      const asked = !kind?.sealed || DESK.opensItems, own = kind && asked;
      // A desk that never opens a bag or wallet can't say what is inside, and never asks its owner.
      this.$("#log-inside-row").hidden = inside.disabled = !asked;
      named.textContent = own ? `Private: ${kind.inside[0].toLowerCase()}${kind.inside.slice(1)}` : usual;
      inside.placeholder = own ? "" : hint;
    };
    this.$("#log-category").addEventListener("change", (event) => ask(CATEGORIES[event.target.value]));
    this.$("#log-form").addEventListener("reset", () => { ask(); this.$("#log-photo").hidden = true; this.clearPhoto(); });
    for (const id of ["#log-category", "#log-colour"]) this.$(id).addEventListener("change", () => this.samplePhoto());
    this.$("#log-submit").innerHTML = `${Icons.svg("add")}<span>Add to the log</span>`;
    this.$("#log-form").addEventListener("submit", (event) => this.submitLog(event));
    // Once a field is answered, the message under it goes.
    this.$("#log-form").addEventListener("input", ({ target }) => {
      target.setAttribute("aria-invalid", "false");
      const error = this.$("#log-error");
      if (target.closest(".field-row")?.contains(error)) error.hidden = true;
    });
    this.startPhoto();
    this.startAssistantPanel();
    this.startViews();
    // Returns booked in the desk's own window (another tab) show up here at once.
    globalThis.addEventListener?.("storage", () => this.refresh());
    // Returns booked in another tab, or other staff's changes, reach the shared log: read it again on return.
    globalThis.addEventListener?.("focus", async () => { if (STORE.url) { await DeskStore.load(); this.showStaff?.(); } });
    this.refresh();
    this.startStaff();
  }

  /** Read the shared log, then show it; staff sign in with the desk's key to change it. */
  async startStaff() {
    const form = this.$("#staff-key"), on = this.$("#staff-on"), locked = this.$("#staff-locked");
    // Run again on every return to the tab, so a shared log that was down shows its sign-in once it is back.
    const show = this.showStaff = () => {
      const shared = Boolean(DeskStore.shared), staff = shared && Boolean(DeskStore.staffKey()), demo = staff && DeskStore.staffKey() === "demo";
      form.hidden = !shared || staff;
      locked.hidden = !shared || staff;
      // The held list and the log form are staff's: with a shared log, nobody else sees them.
      this.$("#staff-grid").hidden = Boolean(STORE.url) && !staff;
      on.hidden = Boolean(STORE.url) && !(staff || DeskStore.trouble);
      on.dataset.demo = String(demo);
      this.$("#staff-demo").hidden = Boolean(DeskStore.shared?.noDemo);
      this.$("#staff-out").hidden = !staff;
      this.$("#staff-on-text").textContent = DeskStore.trouble
        || (!STORE.url ? "This desk has no shared log yet, so items you log here stay in this browser and no traveller can find them." : demo ? "Demo staff, sample data. What you log shows up in Reclaim searches and is removed after a day." : "Signed in as staff. Changes save to the desk's shared log.");
      this.refresh();
    };
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const input = this.$("#staff-key-input"), error = this.$("#staff-key-error");
      const key = input.value.trim(), problem = key ? await DeskStore.signIn(key) : "Enter this desk's staff key.";
      error.hidden = !problem;
      error.textContent = problem;
      input.setAttribute("aria-invalid", String(Boolean(problem)));
      if (problem) input.focus(); else input.value = "";
      show();
    });
    this.$("#staff-demo").addEventListener("click", async () => {
      const problem = await DeskStore.signIn("demo"), error = this.$("#staff-key-error");
      error.hidden = !problem;
      error.textContent = problem;
      if (!problem) { this.$("#staff-key-input").setAttribute("aria-invalid", "false"); show(); this.$("#log-category").focus(); }
    });
    this.$("#staff-out").addEventListener("click", async () => { DeskStore.setStaffKey(""); this.$("#log-next").replaceChildren(); await DeskStore.load(); show(); });
    await DeskStore.load();
    show();
  }

  /** Wait for a change to reach the shared log; a refusal comes back as the result. */
  async saved(result) {
    if (!result.ok || !this.store.saving) return result;
    const out = await this.store.saving;
    this.store.saving = null;
    // A logged item can end up with another ref, when someone else took the first one at the same moment.
    return out.ok ? { ...result, ref: out.ref || result.ref } : { ok: false, reason: out.reason, errors: {} };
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
      ["eye-off", "Other sites see only the kind, colour, day, area and a few plain features of what we hold."],
      ["lock", "Photos stay blurred until you prove it's yours."],
      ["shield-check", STORE.url ? "We release it once your answers match our record. \"I don't know\" costs nothing; three wrong tries and you collect it in person with photo ID." : "We release it only in person, once your answers match our record."],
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
    const show = this.showAssistant = (open) => {
      panel.hidden = !open;
      opener.hidden = open;
      opener.setAttribute("aria-expanded", String(open));
      // On a touch screen, focusing the box would bring the keyboard up over what the agent says first.
      if (open) (globalThis.matchMedia?.("(pointer: coarse)").matches ? close : this.doc.getElementById("ns-input"))?.focus?.();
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
    this.$("#field-count").textContent = [`${held.length} held`, moved && `${moved} handed on`, returned && `${returned} returned`].filter(Boolean).join(" · ");
    this.renderHeld(held);
    this.offerSamples();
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
    for (const item of held.filter((i) => i.thumb).sort((a, b) => b.foundOn.localeCompare(a.foundOn)).slice(0, 5)) {
      const li = this.el("li");
      li.innerHTML = `<span class="ph"><img alt="" loading="lazy" src="${item.thumb}"></span>`;
      const text = this.el("span");
      text.append(this.el("b", "", CATEGORIES[item.category].label), this.el("small", "", `${ago(LostFoundCore.daysBetween(item.foundOn, this.store.today()))} · ${item.area}`));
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
      const mark = (tab, on) => (on ? tab.setAttribute("aria-current", "true") : tab.removeAttribute("aria-current"));
      mark(staffTab, staff);
      mark(findTab, !staff);
    };
    globalThis.addEventListener?.("hashchange", () => { show(); globalThis.scrollTo?.(0, 0); });
    show();
  }

  /** An empty list: the desk agent's robot in this desk's colour (styles.css .empty-bot), a title, one sentence and, when there is one, the next action. */
  emptyState(title, text, action) {
    const box = this.el("div", "empty");
    const bot = this.el("span", "empty-bot");
    bot.setAttribute("aria-hidden", "true");
    box.append(bot, this.el("p", "empty-title", title), this.el("p", "empty-text", text));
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
      box.append(this.emptyState("Nothing held right now", "Items you log show up here, newest first.", ["Log a found item", () => this.$("#log-category").focus()]));
      return;
    }
    const list = this.el("ul", "cards");
    const newest = held.map((item, i) => ({ item, i })).sort((a, b) => b.item.foundOn.localeCompare(a.item.foundOn) || b.i - a.i).map((x) => x.item);
    for (const item of newest) {
      const li = this.el("li");
      li.dataset.ref = item.ref;
      const button = this.el("button", "card");
      button.type = "button";
      button.setAttribute("aria-pressed", String(item.ref === this.selected));
      button.innerHTML = `<span class="card-icon">${Icons.svg(CATEGORIES[item.category].icon)}</span>`;
      const body = this.el("span", "card-body");
      const where = this.el("small", "", `${item.area} · `);
      where.append(this.el("span", "day", Brand.when(item.foundOn)));
      body.append(this.el("b", "", LostFoundCore.title(item)), where);
      button.append(body, this.el("span", "card-ref", item.ref));
      // The record opens under the list, often below the edge of the screen, so it is brought into view.
      button.addEventListener("click", () => {
        this.select(item.ref);
        const box = this.$("#selected");
        if (this.selected) box.scrollIntoView({ block: box.offsetHeight > innerHeight * 0.7 ? "start" : "nearest", behavior: "smooth" });
      });
      li.append(button);
      list.append(li);
    }
    box.append(list);
    this.arrive(list);
  }

  /** The item just logged comes in at the top: the rows under it make room and it holds the desk's colour a moment.
   *  The list is redrawn while this plays (the shared log answers), so it carries on from where it was. */
  arrive(list) {
    const at = this.fresh ? performance.now() - this.fresh.at : Infinity;
    const li = at < 1500 && [...list.children].find((x) => x.dataset.ref === this.fresh.ref);
    if (!li?.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ease = "cubic-bezier(.22, 1, .36, 1)", room = li.offsetHeight + 8;
    const plays = [
      li.animate([{ opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "none" }], { duration: 280, easing: ease }),
      li.firstChild.animate([{ backgroundColor: "color-mix(in srgb, var(--b-accent) 24%, var(--card))" }, { backgroundColor: "color-mix(in srgb, var(--b-accent) 24%, var(--card))", offset: 0.6 }, {}], { duration: 1500 }),
    ];
    for (let x = li.nextElementSibling; x; x = x.nextElementSibling) plays.push(x.animate([{ transform: `translateY(${-room}px)` }, { transform: "none" }], { duration: 240, easing: ease }));
    for (const p of plays) p.currentTime = at;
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
    head.append(this.el("h3", "", LostFoundCore.title(item)), this.el("span", "card-ref", item.ref));
    const list = this.el("dl", "facts");
    this.facts(list, [
      ["Found", `${Brand.when(item.foundOn)}, ${item.area}`],
      ["Private details", "Held scrambled: the desk can check them but not read them"],
    ]);
    if (item.photo?.startsWith("http")) {
      const img = this.el("img", "record-photo");
      Object.assign(img, { src: item.photo, alt: LostFoundCore.title(item), width: 600, height: 750 });
      box.append(head, img, list);
    } else box.append(head, list);
    if (DeskStore.staffKey() === "demo" && this.store.isLogged(ref) && this.fresh?.ref !== ref) box.append(this.findIt(item));
    // Demo staff can hand on only what demo staff logged (the shared log refuses the rest).
    if (PARTNERS.length && (DeskStore.staffKey() !== "demo" || this.store.isLogged(ref))) box.append(this.handOnForm(item));
    this.renderHeld(this.store.items().filter((i) => i.status === "held"));
  }

  /** Once a kind and colour are chosen, the photo the item will be logged with. */
  samplePhoto() {
    const box = this.$("#log-photo"), kind = this.$("#log-category").value, colour = this.$("#log-colour").value;
    // A photo picked from ours is the item's photo and already shows at the top; staff's own isn't kept, so the record shows a sample.
    const src = this.photo?.sample ? "" : DeskStore.samplePhoto(kind, colour);
    box.lastElementChild.textContent = `${this.photo ? "Your photo isn't kept, so the record shows this sample." : "Sample photo."} A search shows it blurred until the owner proves it's theirs.`;
    box.hidden = !src;
    if (!src) return;
    box.firstElementChild.src = src;
    box.firstElementChild.alt = `${colour} ${CATEGORIES[kind].label.toLowerCase()}`;
  }

  /** The photo step above the form: choose a photo, or one of ours, and staff's own AI fills in what it sees. */
  startPhoto() {
    const box = this.$("#photo-fill"), pick = this.el("button", "btn btn-secondary btn-block"), file = this.el("input");
    pick.type = "button";
    pick.innerHTML = `${Icons.svg("camera")}<span>Fill in from a photo</span>`;
    Object.assign(file, { type: "file", accept: "image/*", hidden: true });
    file.setAttribute("aria-label", "Photo of the found item");
    pick.addEventListener("click", () => file.click());
    file.addEventListener("change", () => { const f = file.files[0]; file.value = ""; if (f) this.usePhoto(f); });
    this.photoPick = this.el("div", "photo-pick");
    this.photoPick.append(pick, file, this.el("p", "photo-note", "The AI you connect reads the photo and fills in the form for you to check. The photo isn't kept."));
    this.photoState = this.el("div", "photo-state");
    this.photoState.setAttribute("aria-live", "polite");
    this.photoState.hidden = true;
    box.append(this.photoPick, this.photoState);
    // A field staff change is theirs from then on.
    this.photoTags = new Map();
    for (const type of ["input", "change"]) this.$("#log-form").addEventListener(type, (event) => { if (event.isTrusted) this.photoTags.get(event.target.name)?.remove(); });
    // The long fields grow with their text, so all of it can be checked; Enter still sends the form.
    this.$("#log-form").addEventListener("keydown", (event) => { if (event.key === "Enter" && !event.isComposing && event.target.tagName === "TEXTAREA") { event.preventDefault(); this.$("#log-form").requestSubmit(); } });
  }

  /** Our own photos to try it with, once demo staff are signed in (only the fictional desks have them). */
  offerSamples() {
    const names = DeskStore.samples();
    if (!names.length) { this.sampleRow?.remove(); this.sampleRow = null; }
    if (!names.length || this.sampleRow) return;
    const row = this.sampleRow = this.el("div", "photo-samples");
    row.append(this.el("p", "photo-note", "No photo to hand? Try one of these."));
    for (const name of names) {
      const b = this.el("button", "photo-sample"), img = this.el("img");
      b.type = "button";
      b.setAttribute("aria-label", `Use our photo of a ${CATEGORIES[name].label.toLowerCase()}`);
      Object.assign(img, { src: DeskStore.stockPhoto(`sample-${name}`), alt: "", width: 64, height: 80 });
      b.append(img);
      b.addEventListener("click", () => this.usePhoto(img.src, name));
      row.append(b);
    }
    this.photoPick.append(row);
  }

  clearPhoto() {
    this.photo = null;
    this.photoState.hidden = true;
    this.photoPick.hidden = false;
    // What this photo filled in, and nobody has changed since, goes with it.
    for (const [name, tag] of this.photoTags) { if (tag.isConnected) this.$(`#log-${name}`).value = ""; tag.remove(); }
    this.photoTags.clear();
  }

  /** Read one photo with staff's own AI. A later photo, or a sent form, makes an answer still on its way count for nothing. */
  async usePhoto(source, sample = "") {
    const photo = this.photo = { sample, url: "" };
    const show = (text, ...actions) => {
      const words = this.el("div", "photo-words");
      words.append(this.el("p", "", text));
      if (actions.length) { const row = this.el("div", "photo-acts"); row.append(...actions.map(([label, act]) => { const b = this.el("button", "btn btn-secondary btn-sm", label); b.type = "button"; b.addEventListener("click", act); return b; })); words.append(row); }
      const img = photo.url ? this.el("img") : null;
      if (img) Object.assign(img, { src: sample ? source : photo.url, alt: "The photo you chose", width: 80, height: 100 });
      this.photoState.replaceChildren(...(img ? [img] : []), words);
      this.photoState.hidden = false;
      this.photoPick.hidden = true;
    };
    const other = ["Change photo", () => { this.clearPhoto(); this.samplePhoto(); }], again = ["Try again", () => this.usePhoto(source, sample)];
    try { photo.url = await PhotoReader.shrink(source); } catch {
      if (this.photo === photo) show("That photo couldn't be opened. Try a JPG or PNG.", other);
      return;
    }
    if (this.photo !== photo) return;
    if (!this.engine || OnDeviceRouter.stateOf(this.engine) === "none") {
      show("Reading a photo needs your own AI key. Connect one in the assistant, then try again, or fill in the form yourself.", ["Connect an AI key", () => { this.showAssistant(true); const set = this.doc.querySelector(".ns-settings"); if (set) set.open = true; }], again, other);
      return;
    }
    show("Your AI is reading the photo…");
    this.photoState.dataset.busy = "true";
    const wait = (event) => { if (this.photo === photo) this.photoState.querySelector("p").textContent = `Your AI is busy, so ${event.detail.model} is reading it…`; };
    globalThis.addEventListener("ai-wait", wait);
    try {
      const seen = await PhotoReader.read(this.engine, photo.url);
      if (this.photo !== photo) return;
      if (!seen.category) { show("Your AI couldn't tell what this is. Try a closer photo, or fill in the form yourself.", other); return; }
      this.fillFrom(seen);
      const left = [!seen.marks && "a mark only the owner would know", !seen.inside && LostFoundCore.asksInside(seen.category, DESK.opensItems) && "something inside or with it", "where it was found"].filter(Boolean);
      show(`Filled in from the photo. Check each field, then add ${left.length > 1 ? `${left.slice(0, -1).join(", ")} and ` : ""}${left.at(-1)}.`, other);
    } catch (error) {
      if (this.photo === photo) show(PhotoReader.why(error), again, other);
    } finally {
      globalThis.removeEventListener("ai-wait", wait);
      if (this.photo === photo) delete this.photoState.dataset.busy;
    }
  }

  /** Put what the AI saw in the form, each field marked until staff change it. What it didn't see is left as it was. */
  fillFrom(seen) {
    for (const [name, value] of Object.entries(seen)) {
      const field = this.$(`#log-${name}`);
      this.photoTags.get(name)?.remove();
      if (!value) continue;
      field.value = value;
      field.setAttribute("aria-invalid", "false");
      const tag = this.el("span", "from-photo", "From the photo");
      this.photoTags.set(name, tag);
      field.closest(".field-row").querySelector("label").append(tag);
      field.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  /** Demo staff only: the other half of the story. The item they logged can be searched for, and proved, as its owner. */
  findIt(item) {
    const box = this.el("div", "find-it");
    (this.finds ??= new Map()).set(item.ref, [...(this.finds.get(item.ref) || []), box]);
    const proof = this.store.provable?.ref === item.ref ? this.store.provable.ok : true;
    box.append(this.el("h4", "", `${item.ref} is logged. Now find it as its owner`));
    if (!proof) {
      box.append(this.el("p", "", "You can search for it, but its private details are everyday words that fit many items, so the desk agent would ask you to collect it in person. To get it back online, log another with one detail only its owner would know, like a fox patch."));
    } else {
      box.append(this.el("p", "", "Reclaim opens in a new tab with the search written for you. When the desk agent asks for proof, answer with the private details you logged."));
    }
    const noun = item.category === "clothing" ? "piece of clothing" : CATEGORIES[item.category].label.toLowerCase().split(" or ")[0];
    const lost = `${/s$/.test(noun) ? "" : /^[aeiou]/.test(item.colour) ? "an " : "a "}${item.colour} ${noun}`;
    const age = LostFoundCore.daysBetween(item.foundOn, this.store.today()), day = age < 1 ? "today" : age === 1 ? "yesterday" : `${age} days ago`;
    const go = this.el("a", "btn btn-primary btn-block");
    go.href = `${TRAVELLER_ORIGINS[0]}/search.html?q=${encodeURIComponent(`I lost ${lost} ${day} at ${DESK.name} (${item.area.replaceAll(",", "")})`.slice(0, 200))}`;
    go.target = "_blank";
    go.rel = "noopener";
    go.innerHTML = `<span>Find it on Reclaim</span>${Icons.svg("arrow-right")}`;
    box.append(go);
    return box;
  }

  /** The question before an item is handed on, from this form or from the assistant (site.js). */
  static HAND_ON = {
    title: "Hand this item on?",
    sentence: "It leaves this desk for good. A search will say where it went, and that desk checks the owner's proof.",
    confirm: "Hand it on",
    decline: "Keep it here",
    rows: (a) => {
      const item = App.page?.store?.item(a.ref);
      return [["Item", a.ref], ["What it is", item ? LostFoundCore.title(item) : ""], ["To", PARTNERS.find((p) => p.id === a.to)?.name || a.to]];
    },
  };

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
    select.addEventListener("change", () => { error.hidden = true; select.setAttribute("aria-invalid", "false"); });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (select.value && !await ConfirmAction.ask({ ref: item.ref, to: select.value }, DeskPage.HAND_ON)) return;
      go.disabled = true;
      const result = select.value ? await this.handOn(item.ref, select.value) : { ok: false, reason: "Choose the desk that now holds it." };
      go.disabled = false;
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
    if (!DeskStore.shared) await DeskStore.load();
    const result = await this.saved(this.store.handOn(ref, to));
    if (!result.ok) { this.refresh(); return result; }
    const box = this.$("#selected");
    if (this.selected === ref) {
      box.querySelector(".hand-on")?.replaceWith(this.el("p", "hand-on-done", `Handed to ${result.movedTo.name} on ${Brand.when(result.movedTo.on)}. A search here now says they have it.`));
    }
    // This desk no longer holds it, so nobody proves it here.
    for (const find of this.finds?.get(ref) || []) find.remove();
    this.refresh();
    return result;
  }

  async submitLog(event) {
    event.preventDefault();
    const form = event.target;
    const entry = Object.fromEntries(new FormData(form).entries());
    if (this.photo?.sample) entry.sample = this.photo.sample;
    // One press logs one item: the button waits until this one is saved.
    const go = this.$("#log-submit");
    if (go.disabled) return;
    go.disabled = true;
    const result = await this.logItem(entry).catch(() => ({ ok: false, reason: DeskStore.UNSAVED }));
    // After a save it waits a moment longer, so a late second press doesn't land on the emptied form.
    setTimeout(() => { go.disabled = false; }, result.ok ? 800 : 0);
    const error = this.$("#log-error");
    for (const el of form.elements) {
      if (el.name) el.setAttribute("aria-invalid", result.errors?.[el.name] ? "true" : "false");
    }
    if (!result.ok) {
      // Said under the field it is about, which on a phone can be a screen away from the button.
      const field = form.elements[Object.keys(result.errors || {})[0]];
      if (field) field.closest(".field-row").append(error); else go.before(error);
      error.textContent = result.reason;
      error.hidden = false;
      field?.focus();
      return;
    }
    error.hidden = true;
    form.reset();
    this.select(result.ref);
    // Demo staff get the next step right under the form; on a phone the list is a long way up, so they stay here.
    const next = this.$("#log-next"), demo = DeskStore.staffKey() === "demo";
    next.replaceChildren(...(demo ? [this.findIt(this.store.item(result.ref))] : []));
    const show = demo && globalThis.innerWidth < 900 ? next : this.$(`#stage [data-ref="${result.ref}"]`);
    show?.scrollIntoView?.({ block: "nearest" });
  }

  /** The page's own log operation; the assistant's log_found_item calls this too. */
  async logItem(entry) {
    if (!DeskStore.shared) await DeskStore.load();
    const result = await this.saved(this.store.logItem(entry));
    if (result.ok) this.fresh = { ref: result.ref, at: performance.now() };
    this.refresh();
    return result;
  }

  renderReturns() {
    const list = this.$("#returns-list");
    // Newest first, each item once: a sample item can be booked by one visitor after another.
    const latest = new Map();
    for (const r of this.store.returns().slice().reverse()) if (!latest.has(r.ref)) latest.set(r.ref, r);
    const returns = [...latest.values()];
    this.$("#returns-count").textContent = String(returns.length);
    list.replaceChildren();
    // Said once, not on every row, to whoever may not see it.
    this.$("#returns-note").hidden = !returns.length || Boolean(returns[0].method);
    if (!returns.length) {
      const li = this.el("li", "empty-row");
      li.append(this.emptyState("No returns booked yet", "An owner books pickup or post here after proving an item is theirs."));
      list.append(li);
      return;
    }
    for (const [i, r] of returns.entries()) {
      const row = this.el("li", "row"), item = this.store.item(r.ref);
      // The clear photo for staff, the blurred one for anyone else.
      const photo = LostFoundCore.photo(item?.photo || DeskStore.shared?.bookedPhotos?.[r.ref], 160) || item?.thumb;
      if (photo) {
        const img = this.el("img", "row-photo");
        Object.assign(img, { src: photo, alt: "", width: 56, height: 70, loading: i < 8 ? "eager" : "lazy" });
        row.append(img);
      } else row.innerHTML = `<span class="chip-icon">${Icons.svg(r.method === "pickup" ? "store-2" : "truck")}</span>`;
      const main = this.el("div", "row-main");
      const how = !r.method ? "Booked" : r.method === "pickup" ? `Pickup ${Brand.when(r.slot)}` : "Post";
      main.append(this.el("div", "row-title", item ? LostFoundCore.title(item) : r.ref), this.el("div", "row-sub", [r.ref, r.name, how].filter(Boolean).join(" · ")));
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
