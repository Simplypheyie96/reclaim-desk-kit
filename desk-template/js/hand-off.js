// A traveller's search belongs on Reclaim, which asks every desk on the trip. This is the line and the
// button that hand it over, shown in the chat by the page (site.js) or by the desk's agent (show_reclaim_link).
import { DESK, TRAVELLER_ORIGINS } from "../desk-data.js";

export class HandOff {
  /** One line and a link that opens Reclaim's search with the visitor's words. */
  static card(text = "") {
    const card = document.createElement("div");
    card.className = "ns-msg bot handoff";
    card.append(`Reclaim searches ${DESK.name} and every other desk on your trip in one go, and only you can claim what it finds.`);
    const go = document.createElement("a");
    go.className = "btn btn-primary handoff-go";
    go.href = `${TRAVELLER_ORIGINS[0]}/search.html${text ? `?q=${encodeURIComponent(text.slice(0, 200))}` : ""}`;
    go.textContent = "Search every desk with Reclaim";
    card.append(go);
    return card;
  }

  /** Put the card in the chat. */
  static show(text) {
    const msgs = document.querySelector("#ns-msgs");
    if (!msgs) return { ok: false, reason: `Search on Reclaim: ${TRAVELLER_ORIGINS[0]}/search.html` };
    msgs.append(HandOff.card(text));
    msgs.scrollTop = msgs.scrollHeight;
    return { ok: true, shown: "A button that opens Reclaim's search with these words. Reply with one short line that points to it, and ask nothing." };
  }
}
