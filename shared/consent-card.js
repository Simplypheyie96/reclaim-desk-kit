// Words the runtime's consent card is missing. Before this page's agent contacts another site,
// the runtime shows "Contact X on your behalf?" with the first 140 characters of the request.
// This fills in what the visitor needs to decide: which site, the whole question the agent will
// send, and every other fact that goes with it (the sly_data the published network passes on),
// or that nothing else does. The card's buttons and its answer stay the runtime's own.
export class ConsentCard {
  /** Plain names for the facts a network may pass on. */
  static LABELS = { kind: "kind of item", colour: "colour", lost_date: "day lost", area: "where you lost it" };

  /**
   * :param engine: The runtime's engine; its onConsent must already be set.
   * :param passes: The sly_data keys this site's front agent passes to other sites (to_downstream).
   */
  static install(engine, passes = []) {
    const ask = engine.onConsent;
    engine.onConsent = (info) => {
      const answer = ask(info);
      ConsentCard.dress(info, engine, passes);
      return answer;
    };
  }

  static dress(info, engine, passes) {
    if (info.kind !== "network") return;
    const cards = document.querySelectorAll(".ns-consent");
    const card = cards[cards.length - 1];
    if (!card || card.dataset.dressed) return;
    card.dataset.dressed = "1";
    const host = String(info.peerOrigin || "").replace(/^https?:\/\//, "");
    const title = card.querySelector(".ns-consent-title");
    if (title) {
      title.textContent = "";
      const b = document.createElement("b");
      b.textContent = info.peerLabel || host;
      title.append("Ask ", b, " on your behalf?");
    }
    const sub = card.querySelector(".ns-consent-sub");
    if (sub) sub.textContent = `A separate website: ${host}`;
    const p = (cls, text) => { const el = document.createElement("p"); el.className = cls; el.textContent = text; return el; };
    const req = card.querySelector(".ns-consent-req");
    const what = p("ns-consent-req", `Your agent will ask: \u201c${String(info.requestText || "").trim()}\u201d`);
    if (req) req.replaceWith(what); else sub?.after(what);
    const sly = engine.slyData || {};
    const goes = passes.filter((k) => sly[k] !== undefined && sly[k] !== null && sly[k] !== "")
      .map((k) => `${ConsentCard.LABELS[k] || k}: ${sly[k]}`);
    what.after(p("ns-consent-shares", goes.length ? `Also sent with it: ${goes.join("; ")}. Nothing else about you.` : "Nothing else about you goes with it."));
  }
}
