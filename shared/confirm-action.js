// Asks the visitor before anything that can't be undone: an agent's action marked
// irreversible (the runtime calls engine.onActionConfirm and sends nothing until the visitor
// agrees), and every remove or delete button on the page (ConfirmAction.ask). The dialog says in plain words what will happen, shows the exact
// values the agent gave, and names each button after what it does.
export class ConfirmAction {
  /**
   * :param engine: The runtime's engine.
   * :param words: By action name: {title, sentence, confirm, decline, rows(args) -> [[label, value]], removes}.
   *   removes: true when saying yes loses something. The button is then red, and the keyboard starts on the way out.
   *   An action with no words here gets the runtime's own dialog.
   */
  static install(engine, words) {
    const fallback = engine.onActionConfirm;
    engine.onActionConfirm = async (items) => {
      if (!items.every((item) => words[ConfirmAction.nameOf(item.action)])) return fallback(items);
      for (const item of items) {
        if (!await ConfirmAction.ask(item.arguments || {}, words[ConfirmAction.nameOf(item.action)])) return false;
      }
      return true;
    };
  }

  /** "website_save_case", "…#save_case" or "save_case" all name save_case. */
  static nameOf(action) {
    return String(action || "").split(/[#/:]/).pop().replace(/^website_/, "");
  }

  /** Open the dialog; resolves true only when the visitor presses the confirm button. */
  static ask(args, w) {
    return new Promise((resolve) => {
      const dlg = document.createElement("dialog");
      dlg.className = "dialog act-dlg";
      const id = `act-${Math.random().toString(36).slice(2, 8)}`;
      dlg.setAttribute("aria-labelledby", id);
      const h = document.createElement("h2");
      h.id = id;
      h.textContent = w.title;
      const p = document.createElement("p");
      p.textContent = w.sentence;
      const dl = document.createElement("dl");
      for (const [label, value] of w.rows(args).filter(([, v]) => v !== undefined && v !== null && v !== "")) {
        const row = document.createElement("div");
        const dt = document.createElement("dt"), dd = document.createElement("dd");
        dt.textContent = label;
        dd.textContent = String(value);
        row.append(dt, dd);
        dl.append(row);
      }
      const act = document.createElement("div");
      act.className = "act-dlg-btns";
      const yes = document.createElement("button"), no = document.createElement("button");
      yes.type = no.type = "button";
      yes.className = w.removes ? "btn btn-danger-fill" : "btn btn-primary";
      no.autofocus = Boolean(w.removes);
      yes.textContent = w.confirm;
      no.className = "btn btn-secondary";
      no.dataset.d = "decline";
      no.textContent = w.decline;
      act.append(yes, no);
      dlg.append(h, p, ...(dl.children.length ? [dl] : []), act);
      const done = (value) => { dlg.close(); dlg.remove(); resolve(value); };
      yes.addEventListener("click", () => done(true));
      no.addEventListener("click", () => done(false));
      dlg.addEventListener("cancel", (e) => { e.preventDefault(); done(false); });
      document.body.append(dlg);
      dlg.showModal();
    });
  }
}
