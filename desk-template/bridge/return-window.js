// The return booking another site's agent asks for, confirmed in this desk's own window.
// Adapted from the agentify-website write-window template. The agent sends only the
// item's ref and the owner's proof answers; the window checks the proof again, then the
// owner chooses pickup or post and types their own details here, never in the chat.
// The chat gets back only the return's reference and what was booked.
import { DESK, TRAVELLER_ORIGINS } from "../desk-data.js";
import { DeskActions } from "../js/desk-actions.js";
import { DeskStore } from "../js/desk-store.js";
import { Icons } from "../shared/icons.js";
import { Brand } from "../js/brand.js";

export class ReturnWindow {
  static definition() {
    return {
      name: "book_return",
      description: `Book the return of an item after verify_owner said verified true, in one call, with the same ref and answers. A window opens on ${DESK.name}'s site where the owner chooses pickup or post and types their own name, email and address, so never ask for them. It returns only once they have confirmed or cancelled there: ok true with the return's reference and what was booked, or ok false with the reason, such as the owner cancelling.`,
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: TRAVELLER_ORIGINS,
      confirmsInWindow: true,
      inputSchema: DeskActions.returnSchema(),
      outputSchema: DeskActions.returnResult(),
      execute: ReturnWindow.start,
    };
  }

  static async start(args, context) {
    ReturnWindow.asked = true;
    ReturnWindow.lost?.remove();
    await DeskStore.load();
    const store = new DeskStore();
    const problem = await store.returnProblem(args);
    if (problem) return { ok: false, reason: problem };
    const state = { store, request: args, caller: ReturnWindow.hostOf(context?.callerOrigin), done: false };
    return new Promise((resolve) => ReturnWindow.show(state, resolve));
  }

  static show(state, resolve) {
    state.resolve = resolve;
    document.title = `${DESK.name} · Book a return`;
    ReturnWindow.chrome();
    const box = document.createElement("main");
    box.className = "window";
    state.box = box;
    const item = state.store.released;
    // The owner sees the item they are booking: proof is checked, so the photo is unblurred.
    const head = document.createElement("div");
    head.className = "rw-item";
    const words = document.createElement("div");
    words.append(ReturnWindow.el("h1", item.description), ReturnWindow.el("p", `${state.request.ref} · found ${Brand.when(item.foundOn)}, ${item.area}`, "muted"));
    if (item.photo) {
      const img = document.createElement("img");
      img.className = "rw-photo";
      img.src = item.photo;
      img.alt = item.description;
      img.width = 112; img.height = 140;
      head.append(img);
    }
    head.append(words);
    box.append(
      ReturnWindow.el("p", "Proof checked", "tag"),
      head,
      ReturnWindow.el("p", `${state.caller} asked us to book this return for you. Type your details here: that site gets back only the reference. This window stays open for 3 minutes.`, "muted"),
      ReturnWindow.form(state),
    );
    document.body.append(box);
    state.form.elements.method[0].focus();
  }

  /** In the desk's own window (never in a hidden frame): a cover from the first moment, so no bare page shows. */
  static cover() {
    if (ReturnWindow.veil || typeof window === "undefined" || window.parent !== window) return;
    const v = document.createElement("div");
    v.style.cssText = "position:fixed;inset:0;z-index:99999;visibility:visible;display:grid;place-items:center;padding:24px;background:#0b0c0f;color:#fff;font:400 16px/1.4 system-ui,sans-serif;text-align:center";
    v.textContent = `Opening ${DESK.name}\u2026`;
    v.setAttribute("role", "status");
    document.documentElement.append(v);
    ReturnWindow.veil = v;
    // Refreshed, the window waits for a request that never comes again: say where to start over.
    setTimeout(() => { if (!ReturnWindow.asked && !ReturnWindow.lost) ReturnWindow.orphan(); }, 12000);
  }

  /** The desk's fonts, styles and branded bar, shared by the booking and the orphan page. */
  static chrome() {
    if (ReturnWindow.dressed) return;
    ReturnWindow.dressed = true;
    // Stay hidden until the desk's styles arrive, so the window never flashes as bare HTML.
    // A plain cover says the desk is opening meanwhile, and lifts once styles and type are both in.
    const root = document.documentElement;
    root.style.visibility = "hidden";
    ReturnWindow.cover();
    let shown = false;
    const show = () => { if (shown) return; shown = true; root.style.visibility = ""; ReturnWindow.veil?.remove(); ReturnWindow.veil = null; };
    setTimeout(show, 8000);
    for (const href of [Brand.fontsHref(), "../styles.css"]) {
      const sheet = document.createElement("link");
      sheet.rel = "stylesheet";
      sheet.href = new URL(href, import.meta.url).href;
      if (href === "../styles.css") sheet.onload = sheet.onerror = () => Promise.race([document.fonts?.ready || Promise.resolve(), new Promise((r) => setTimeout(r, 2500))]).then(show);
      document.head.append(sheet);
    }
    const meta = document.createElement("meta");
    meta.name = "viewport";
    meta.content = "width=device-width, initial-scale=1";
    document.head.append(meta);
    const header = document.createElement("header");
    header.className = "bar";
    header.innerHTML = `<span class="word"><span class="mark">${Icons.svg(DESK.icon)}</span><span class="name"><b></b><small></small></span></span>`;
    Brand.apply(document);
    Brand.wordmark(header.querySelector(".name b"), header.querySelector(".name small"));
    document.body.append(header);
  }

  /**
   * Opened straight, not by Reclaim (a pop-up opened as a plain tab has no opener):
   * say where the booking starts instead of the runtime's bare one-line notice.
   */
  static orphan() {
    document.title = `${DESK.name} · Book a return`;
    ReturnWindow.chrome();
    const box = ReturnWindow.lost = document.createElement("main");
    box.className = "window";
    const back = document.createElement("a");
    back.className = "btn btn-primary";
    back.href = `${TRAVELLER_ORIGINS[0]}/search.html`;
    back.textContent = "Back to Reclaim";
    box.append(
      ReturnWindow.el("h1", "Book your return from Reclaim"),
      ReturnWindow.el("p", "This window opens from Reclaim once you've proved an item is yours. Go back to Reclaim, find the item and press Arrange again.", "muted"),
      ReturnWindow.el("p", "If nothing opens, allow pop-ups for Reclaim's site in your browser.", "muted"),
      back,
    );
    document.body.append(box);
    // The runtime then appends its own plain notice to the page; keep only this one.
    new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 3 && n.remove()))).observe(document.body, { childList: true });
  }

  static form(state) {
    const form = document.createElement("form");
    form.noValidate = true;
    state.form = form;
    const only = state.store.pickupOnly(state.request.ref);
    const slots = state.store.pickupSlots().map((s) => `<option value="${s}">${Brand.when(s)}</option>`).join("");
    form.innerHTML = `
      <fieldset class="choice">
        <legend class="label">How do you want it back?</legend>
        <label class="option"><input type="radio" name="method" value="pickup" checked><span>${Icons.svg("store-2")} Collect it</span></label>
        <label class="option"><input type="radio" name="method" value="post"${only ? " disabled" : ""}><span>${Icons.svg("truck")} Post it to me</span></label>
      </fieldset>
      ${only ? `<p class="note">${Icons.svg("shield-check")}<span>We could check only one detail of this item, so we hand it over in person against photo ID. We can't post it.</span></p>` : ""}
      <div class="field-row" data-for="pickup">
        <label for="rw-slot">Pickup time</label>
        <select id="rw-slot" aria-describedby="rw-slot-error" name="slot"><option value="">Choose</option>${slots}</select>
        <p class="field-error" id="rw-slot-error" hidden></p>
      </div>
      <div class="field-row" data-for="post" hidden>
        <label for="rw-address">Postal address</label>
        <textarea id="rw-address" aria-describedby="rw-address-error" name="address" maxlength="300" autocomplete="street-address"></textarea>
        <p class="field-error" id="rw-address-error" hidden></p>
      </div>
      <div class="field-row">
        <label for="rw-name">Your name</label>
        <input id="rw-name" aria-describedby="rw-name-error" name="name" maxlength="80" autocomplete="name">
        <p class="field-error" id="rw-name-error" hidden></p>
      </div>
      <div class="field-row">
        <label for="rw-email">Email</label>
        <input id="rw-email" aria-describedby="rw-email-error" name="email" type="email" maxlength="120" autocomplete="email">
        <p class="field-error" id="rw-email-error" hidden></p>
      </div>
      <p class="muted" id="rw-note"></p>
      <div class="actions">
        <button class="btn btn-primary" type="submit">Confirm pickup or delivery</button>
        <button class="btn btn-secondary" type="button" id="rw-cancel">Cancel</button>
      </div>`;
    const note = form.querySelector("#rw-note");
    const sync = () => {
      const method = form.elements.method.value;
      form.querySelector('[data-for="pickup"]').hidden = method !== "pickup";
      form.querySelector('[data-for="post"]').hidden = method !== "post";
      note.textContent = method === "pickup" ? `Collect at ${DESK.where}. Bring photo ID.` : DESK.postFee;
    };
    form.addEventListener("change", sync);
    sync();
    // Once a field is answered, the message under it goes.
    form.addEventListener("input", ({ target }) => {
      const line = form.querySelector(`#rw-${target.name}-error`);
      if (line) { line.hidden = true; target.setAttribute("aria-invalid", "false"); }
    });
    form.addEventListener("submit", (event) => ReturnWindow.submit(state, event));
    form.querySelector("#rw-cancel").addEventListener("click", () => ReturnWindow.cancel(state));
    return form;
  }

  static async submit(state, event) {
    event.preventDefault();
    if (state.done || state.busy) return;
    const form = state.form;
    const method = form.elements.method.value;
    const details = {
      name: form.elements.name.value,
      email: form.elements.email.value,
      slot: form.elements.slot.value,
      address: form.elements.address.value,
      via: state.caller,
    };
    const errors = state.store.detailErrors(method, details, state.request.ref);
    if (errors.method) {
      form.querySelector("#rw-note").textContent = errors.method;
      form.elements.method[0].focus();
      return;
    }
    let first = null;
    for (const name of ["slot", "address", "name", "email"]) {
      const line = form.querySelector(`#rw-${name}-error`);
      line.textContent = errors[name] || "";
      line.hidden = !errors[name];
      form.elements[name].setAttribute("aria-invalid", errors[name] ? "true" : "false");
      if (errors[name] && !first) first = form.elements[name];
    }
    if (first) {
      first.focus();
      return;
    }
    // One booking per window: a second press while this one is saved does nothing.
    state.busy = true;
    form.querySelector('[type="submit"]').disabled = form.querySelector("#rw-cancel").disabled = true;
    // Check the proof once more: another tab, or another visitor, may have booked this item meanwhile.
    await DeskStore.load();
    const problem = await state.store.returnProblem(state.request);
    if (problem) {
      ReturnWindow.finish(state, "Not booked", problem, { ok: false, reason: problem });
      return;
    }
    const done = state.store.bookReturn(state.request, method, details);
    if (state.store.saving) {
      const out = await state.store.saving;
      if (!out.ok) {
        ReturnWindow.finish(state, "Not booked", out.reason, { ok: false, reason: out.reason });
        return;
      }
      done.reference = out.reference;
    }
    // The fictional desks' own items stay on the shelf so the next visitor can claim them too.
    const shelf = DESK.demo && DESK.items.some((i) => i.ref === state.request.ref) ? " This desk is fictional, so the item stays on the shelf for the next visitor." : "";
    ReturnWindow.finish(state, `Booked · ${done.reference}`, `${done.summary}${shelf} This window closes now.`, {
      ok: true,
      reference: done.reference,
      summary: `${done.summary}${shelf}`,
      note: "Booked. The owner chose the method and typed their details in the desk's own window, which has now closed.",
    });
  }

  static cancel(state) {
    if (state.done || state.busy) return; // a booking being saved can't be called off halfway
    ReturnWindow.finish(state, "Cancelled", `Nothing was booked. This window closes now, and ${state.caller} carries on.`, {
      ok: false,
      reason: "Cancelled in the desk's window. Nothing was booked.",
    });
  }

  static finish(state, title, text, result) {
    state.done = true;
    const done = document.createElement("section");
    done.className = "confirmation";
    done.setAttribute("role", "status");
    done.append(ReturnWindow.el("h1", title), ReturnWindow.el("p", text, "muted"));
    // What was booked stays in view: the item's own photo and name.
    const item = result.ok && state.box.querySelector(".rw-item");
    if (item) {
      const name = item.querySelector("h1");
      name.replaceWith(ReturnWindow.el("p", name.textContent, "rw-name"));
      done.append(item);
    }
    state.box.replaceChildren(done);
    state.resolve(result);
  }

  static hostOf(origin) {
    try {
      return new URL(origin).host;
    } catch {
      return "another site";
    }
  }

  static el(tag, text, className = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
  }
}
