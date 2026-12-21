// Registers the desk page's operations with the agent runtime. agent-manifest.json loads
// this module through "actions.module"; only the names in "actions.agentTools" become
// model tools, called website_<name>. Each wraps the page's own store, so the assistant
// and the page's form follow one set of rules.
import { App } from "./js/app.js";
import { DeskActions } from "./js/desk-actions.js";
import { PARTNERS } from "./desk-data.js";

const store = () => App.page.store;

export function registerActions(actions) {
  actions.register(DeskActions.info(store));
  actions.register(DeskActions.find(store));
  actions.register(DeskActions.verify(store));
  // The page's own operation, so the field and log refresh after the assistant logs.
  actions.register({ ...DeskActions.log(store), execute: (args) => App.page.logItem(args) });
  if (PARTNERS.length) actions.register({ ...DeskActions.handOn(store), execute: (args) => App.page.handOn(args.ref, args.to) });
}
