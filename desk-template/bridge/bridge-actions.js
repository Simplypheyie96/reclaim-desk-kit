// The actions this desk shares with other agent sites, through its action bridge.
// bridge/agent-manifest.json loads this module in the bridge frame, which has no page,
// so each action reads a fresh store, from the desk's shared log.
//
// - get_desk_info and find_matches are public-safe: a search returns only the kind,
//   colour, date and area of possible matches, never the log. Any site may call them,
//   such as a hotel or a taxi app helping a guest.
// - verify_owner and book_return release the full record and book a return, so only
//   the traveller site may call them. book_return opens in this desk's own window.
import { TRAVELLER_ORIGINS } from "../desk-data.js";
import { DeskActions } from "../js/desk-actions.js";
import { DeskStore } from "../js/desk-store.js";
import { ReturnWindow } from "./return-window.js";

const EVERY_SITE = ["*"];
const store = () => new DeskStore();
// Each answer reads the desk's shared log first, so staff changes made anywhere are in it.
const fresh = (action) => ({ ...action, execute: async (args) => { await DeskStore.load(); return action.execute(args); } });

export function registerActions(actions) {
  if (typeof window !== "undefined" && window.opener && window.parent === window) ReturnWindow.cover(); // opened for a return: covered until its page is ready
  if (typeof window !== "undefined" && !window.opener && window.parent === window) ReturnWindow.orphan();
  actions.register({ ...fresh(DeskActions.info(store)), availability: "bridge", callerOrigins: EVERY_SITE });
  actions.register({ ...fresh(DeskActions.find(store)), availability: "bridge", callerOrigins: EVERY_SITE });
  actions.register({ ...fresh(DeskActions.verify(store)), availability: "bridge", callerOrigins: TRAVELLER_ORIGINS });
  actions.register(ReturnWindow.definition());
}
