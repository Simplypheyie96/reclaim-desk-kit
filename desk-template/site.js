// Mounts the assistant in the desk page's #assistant section, after the on-device
// router (shared/ondevice-router.js) is installed, so the chat works with no key in a
// browser with built-in AI. The page keeps working when the assistant cannot load.
import { OnDeviceRouter } from "./shared/ondevice-router.js";
import { RuntimeIcons } from "./shared/runtime-icons.js";
import { App } from "./js/app.js";
import { DESK, PARTNERS, TRAVELLER_ORIGINS } from "./desk-data.js";
import { ConfirmAction } from "./shared/confirm-action.js";
import { ConsentCard } from "./shared/consent-card.js";
import { LostFoundCore } from "./shared/lf-core.js";

export class AssistantMount {
  static GREETING = `Ask me about ${DESK.name}: opening hours, where to collect, posting. Staff can log a newly found item here${PARTNERS.length ? ", or hand one on to another desk" : ""}. Lost something? Reclaim searches every desk on your trip at once.`;

  /** Words a traveller uses about something they lost, and words staff use when logging a find. */
  static LOST = /\b(lost|lose|losing|left (?:my|it|behind)|forgot|missing|can'?t find|cannot find|misplaced|is (?:it|my) .* there)\b/i;
  static STAFF = /\b(log|logged|logging|found (?:a|an|this)|handed in|turned in|staff)\b/i;
  /** A message that only describes an item ("black bag", "my passport", "iphone 15") is a search too. */
  static ITEM = /\b(bags?|backpacks?|rucksacks?|suitcases?|luggage|holdalls?|duffel|totes?|wallets?|purses?|handbags?|phones?|iphones?|mobiles?|smartphones?|laptops?|macbooks?|tablets?|ipads?|kindles?|passports?|ids?|keys?|keyrings?|umbrellas?|jackets?|coats?|hoodies?|jumpers?|sweaters?|scarf|scarves|hats?|caps?|gloves?|shoes?|trainers?|sneakers?|boots?|headphones?|earbuds?|airpods?|earphones?|glasses|sunglasses|spectacles|watch(?:es)?|rings?|necklaces?|bracelets?|earrings?|jewell?ery|chargers?|cables?|power ?banks?|toys?|teddy|books?|cameras?|bottles?|flasks?|cards?|documents?|folders?)\b/i;
  /** A question about the desk itself stays here, even when it names an item. */
  static ASKING = /^(what|when|where|how|do|does|can|could|are|is there|which|who|why)\b/i;

  static title(ref) {
    const item = App.page?.store?.item(ref);
    return item ? LostFoundCore.title(item) : "";
  }

  /** True when this message is a traveller's search, which belongs on Reclaim. */
  static isSearch(text) {
    if (!text || AssistantMount.STAFF.test(text)) return false;
    if (AssistantMount.LOST.test(text)) return true;
    return AssistantMount.ITEM.test(text) && !AssistantMount.ASKING.test(text) && text.split(/\s+/).length <= 10;
  }

  /**
   * A traveller's search belongs on Reclaim, which asks every desk on the trip, so this chat
   * hands it over instead of searching one desk. Questions about the desk and staff jobs stay.
   */
  static handOff() {
    const input = document.querySelector("#ns-input"), send = document.querySelector("#ns-send"), msgs = document.querySelector("#ns-msgs");
    if (!input || !send || !msgs) return;
    const intercept = (event) => {
      const text = (input.value || "").trim();
      if (!AssistantMount.isSearch(text)) { AssistantMount.last = text; return; }
      event.preventDefault();
      event.stopImmediatePropagation();
      input.value = "";
      const said = document.createElement("div");
      said.className = "ns-msg user"; said.textContent = text;
      msgs.append(said, AssistantMount.card(text));
      msgs.scrollTop = msgs.scrollHeight;
    };
    send.addEventListener("click", intercept, true);
    input.addEventListener("keydown", (event) => { if (event.key === "Enter" && !event.shiftKey && !event.isComposing) intercept(event); }, true);
    // Backstop: if a traveller's search still reaches the desk's AI and it asks for the date
    // lost, the card replaces that form. Staff logging a find never gets this form.
    new MutationObserver(() => {
      for (const form of msgs.querySelectorAll(".ns-w-form:not([data-checked])")) {
        form.dataset.checked = "true";
        const labels = [...form.querySelectorAll(".ns-w-label")].map((l) => l.textContent).join(" ");
        if (!/date lost|lost on|lostOn|when (?:was it|did you) lose/i.test(labels)) continue;
        const card = form.closest(".ns-widget") || form;
        card.replaceWith(AssistantMount.card(AssistantMount.last || ""));
      }
    }).observe(msgs, { childList: true, subtree: true });
  }

  /** The hand-off: one line and a link that opens Reclaim's search with the visitor's words. */
  static card(text) {
      const reply = document.createElement("div");
      reply.className = "ns-msg bot handoff";
      reply.append(`Reclaim searches ${DESK.name} and every other desk on your trip in one go, and only you can claim what it finds.`);
      const go = document.createElement("a");
      go.className = "btn btn-primary handoff-go";
      go.href = `${TRAVELLER_ORIGINS[0]}/search.html${text ? `?q=${encodeURIComponent(text.slice(0, 200))}` : ""}`;
      go.textContent = "Search every desk with Reclaim";
      reply.append(go);
      return reply;
  }


  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      if (App.page) App.page.engine = booted.engine; // the log form reads photos with the AI connected here
      // A desk that handed an item on may ask that desk: the card names it and the whole question. It passes on no other facts.
      ConsentCard.install(booted.engine, []);
      // Handing an item on can't be undone, so staff see the item and the desk before it happens.
      ConfirmAction.install(booted.engine, {
        hand_on_item: {
          title: "Hand this item on?",
          sentence: "It leaves this desk for good. A search will say where it went, and that desk checks the owner's proof.",
          confirm: "Hand it on",
          decline: "Keep it here",
          rows: (a) => [["Item", a.ref], ["What it is", AssistantMount.title(a.ref)], ["To", PARTNERS.find((p) => p.id === a.to)?.name || a.to]],
        },
      });
      AssistantMount.fitPanel();
      AssistantMount.handOff();
      const ready = booted.engine.publisherFundedLLM || booted.engine.mockLLM
        || (booted.engine.byokKey && booted.engine.byokKey !== "demo");
      const ownKey = booted.engine.byokKey && booted.engine.byokKey !== "demo";
      status.textContent = OnDeviceRouter.STATUS[OnDeviceRouter.stateOf(booted.engine)];
      OnDeviceRouter.keepInUseHonest();
      OnDeviceRouter.keepErrorsPlain();
      OnDeviceRouter.routeOlderOpenAIKeys();
      OnDeviceRouter.showRemoveKey();
      // The router says which AI actually answered (built-in, or Reclaim's Otari route).
      globalThis.addEventListener("reclaim:ai-route", (event) => {
        if (!ownKey) status.textContent = OnDeviceRouter.STATUS[event.detail];
      });
      if (ready) AssistantMount.greet();
      return booted.engine;
    } catch (error) {
      status.textContent = "Couldn't load. The page still works.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /** Give the runtime's chat input a name, and put "New chat" in the panel's header. */
  static fitPanel() {
    document.querySelector("#ns-input")?.setAttribute("aria-label", `Message ${DESK.name}`);
    const fresh = document.querySelector("#ns-newchat");
    if (fresh) {
      fresh.removeAttribute("style");
      fresh.className = "head-btn";
      document.querySelector("#assistant-close")?.before(fresh);
    }
  }

  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) first.textContent = AssistantMount.GREETING;
  }
}

// App.page must exist before the actions run; importing it here keeps one page state.
void App;
if (typeof window !== "undefined") {
  RuntimeIcons.watch();
  await AssistantMount.start();
}
