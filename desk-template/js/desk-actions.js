// The desk's actions, described once. The page (site-actions.js) and the bridge
// (bridge/bridge-actions.js) both register these, so an agent sees the same names and
// inputs on the desk's own page and from a traveller's site.
import { CATEGORIES } from "../shared/lf-core.js";
import { PARTNERS } from "../desk-data.js";
import { HandOff } from "./hand-off.js";

const REF = {
  type: "string",
  minLength: 6,
  maxLength: 12,
  description: "The item's reference from find_matches, such as PMA-2048.",
};

const ANSWER = { type: "string", maxLength: 160 };
const ANSWERS = {
  type: "object",
  additionalProperties: false,
  properties: { inside: ANSWER, marks: ANSWER, brand: ANSWER },
  description: "The owner's own answers, keyed by the id of each proofQuestion. Pass their words as given; leave out a question they don't know. Never guess or fill in an answer.",
};

// What each action answers with. The runtime checks every answer against its schema and refuses one with a
// field not listed here, so a new field in an answer is added here too. Undefined fields count as absent.
const TEXT = { type: "string" };
const YES = { type: "boolean" };
const COUNT = { type: "integer", minimum: 0 };
const list = (items) => ({ type: "array", items });
const fields = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const answer = (properties) => fields({ ok: { type: "boolean", description: "False when nothing was done; reason says why." }, reason: TEXT, ...properties }, ["ok"]);
const MOVED = fields({ desk: TEXT, name: TEXT, on: TEXT }, ["desk", "name"]);
const MATCH = fields({
  ref: TEXT, kind: TEXT, icon: TEXT, colour: TEXT, foundOn: TEXT, area: TEXT, score: { type: "number", minimum: 0, maximum: 100 },
  thumb: { type: "string", description: "A blurred photo." }, features: list(TEXT), why: list(TEXT),
  proofQuestions: list(fields({ id: TEXT, text: TEXT }, ["id", "text"])), movedTo: MOVED,
}, ["ref", "kind", "score"]);

export class DeskActions {
  /** Read: the desk's public facts. */
  static info(store) {
    return {
      name: "get_desk_info",
      description: "Read this lost-property desk's public facts: name, where it is, opening hours, how long it keeps items, today's date, the item kinds and colours a search accepts, how returns work and what it shares. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      outputSchema: fields({
        desk: TEXT, where: TEXT, hours: TEXT, keepsItemsFor: TEXT, today: TEXT, returns: TEXT, howToClaim: TEXT, proof: TEXT, visit: TEXT, privacy: TEXT,
        kinds: fields(Object.fromEntries(Object.keys(CATEGORIES).map((k) => [k, TEXT]))), colours: list(TEXT),
      }, ["desk", "where", "hours", "today", "kinds", "colours"]),
      execute: () => store().info(),
    };
  }

  /** Read: search the log, returning only public facts of possible matches. */
  static find(store) {
    return {
      name: "find_matches",
      description: "Search this desk's found items for a lost one. Returns at most 3 possible matches with only ref, kind, colour, date found, area, a score out of 100 and the two proofQuestions the owner must answer; the desk never shares its log, the brand or private details. Also returns funnel: counts of how the desk narrowed its log (held, same kind, found on or after the day, close enough), never the items. A match with movedTo was handed on to another desk ({desk, name, on}): tell the owner to ask that desk, which holds it now and checks the proof. An empty list means no item fits. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["category", "lostOn"],
        properties: {
          category: { type: "string", enum: Object.keys(CATEGORIES), description: "The kind of item." },
          colour: { type: "string", maxLength: 30, description: "Its main colour in a word, such as black or navy." },
          brand: { type: "string", maxLength: 40, description: "The brand, if the owner knows it." },
          lostOn: { type: "string", format: "date", description: "The date it was lost, YYYY-MM-DD." },
          area: { type: "string", maxLength: 60, description: "Where at this desk it was lost, one of the areas from get_desk_info, when the owner knows. Ranks items found there first." },
          description: { type: "string", maxLength: 200, description: "A short description of the item only: no names, emails, phone numbers or booking codes." },
        },
      },
      outputSchema: answer({ checked: COUNT, funnel: fields({ held: COUNT, kind: COUNT, date: COUNT, close: COUNT }), matches: list(MATCH) }),
      execute: (args) => store().find(args),
    };
  }

  /** Read: hand a visitor's search to Reclaim. Only on the desk's own page, so Reclaim's own agent never gets it. */
  static toReclaim() {
    return {
      name: "show_reclaim_link",
      description: "Show the visitor on this desk's own page a button that opens Reclaim, which searches this desk and the other desks on Reclaim along their trip. Call it as soon as the visitor names anything they may have lost, however short or unclear their words: do not ask what it is, whether it is lost or found, or for more detail. Reclaim asks for those. Not for a question about this desk, or for staff who say they are logging or handing on an item. Changes nothing and sends nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["words"],
        properties: { words: { type: "string", maxLength: 200, description: "The visitor's own words about the item, unchanged." } },
      },
      outputSchema: answer({ shown: TEXT }),
      execute: (args) => HandOff.show(args.words),
    };
  }

  /** Read: check the owner's answers. Wrong answers use one of 3 tries. */
  static verify(store) {
    return {
      name: "verify_owner",
      description: "Check the owner's answers to an item's proofQuestions against the private details only this desk holds. 2 answers are needed (1 when the item has only one proofQuestion) and every answer given must fit; at least one must name something specific, since everyday words alone (charger, scratch) fit most items. A question the owner doesn't know is left out and costs nothing. Each answer must be a few words (10 at most); tooLong true means an answer was longer, so no try was used. With verified true it releases the full record. With verified false it gives triesLeft (3 wrong proofs per item) and visit, how to claim in person with photo ID; tooFew true means fewer than 2 answers, so no try was used. Ask the owner in their own words first.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["ref", "answers"],
        properties: { ref: REF, answers: ANSWERS },
      },
      outputSchema: answer({
        verified: YES, triesLeft: COUNT, tooFew: YES, tooLong: YES, noCheck: YES, tooMany: YES, busy: YES, pickupOnly: YES, movedTo: MOVED, visit: TEXT, next: TEXT,
        item: fields({ ref: TEXT, kind: TEXT, description: TEXT, colour: TEXT, foundOn: TEXT, area: TEXT, photo: TEXT }, ["ref"]),
      }),
      execute: (args) => store().verify(args.ref, args.answers),
    };
  }

  /** Write: staff add a found item. Only on the desk's own page. */
  static log(store) {
    return {
      name: "log_found_item",
      description: "Staff only: add a newly found item to this desk's log. Needs the kind, colour, where it was found, a short public description and private details for the owner's proof (inside: things in or with it; marks: tags, stickers or damage), with at least one only the owner would know (a fox patch, not a patch). Call it only when the visitor asks to log an item. Returns the new ref.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["category", "colour", "area", "description", "inside", "marks"],
        properties: {
          category: { type: "string", enum: Object.keys(CATEGORIES), description: "The kind of item." },
          colour: { type: "string", maxLength: 20, description: "One colour from get_desk_info." },
          brand: { type: "string", maxLength: 40, description: "The brand, if any." },
          area: { type: "string", maxLength: 60, description: "Where it was found, one of the areas the page's form lists." },
          description: { type: "string", maxLength: 160, description: "Short public description." },
          inside: { type: "string", maxLength: 200, description: "Private: things in or with it, comma separated." },
          marks: { type: "string", maxLength: 200, description: "Private: tags, stickers, engravings or damage, comma separated." },
        },
      },
      outputSchema: answer({ ref: TEXT, foundOn: TEXT, errors: fields({ category: TEXT, colour: TEXT, area: TEXT, description: TEXT, inside: TEXT, marks: TEXT }) }),
      execute: (args) => store().logItem(args),
    };
  }

  /** Staff record that a held item went to another desk. It can't be undone, so the page asks first (site.js). Only on the desk's own page. */
  static handOn(store) {
    return {
      name: "hand_on_item",
      description: `Staff only: record that a held item was handed on to another lost-property desk on the network, such as an airline passing a find from a flight to the arrival airport. The item stays in this log as handed on: a later find_matches here says which desk has it, and proofs go to that desk, which logs the item when it arrives. Desks on the network: ${PARTNERS.map((p) => `${p.id} (${p.name})`).join(", ") || "none"}. Call it only when the visitor asks and says they are staff, with the item's ref from this log.`,
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["ref", "to"],
        properties: {
          ref: REF,
          to: { type: "string", enum: PARTNERS.map((p) => p.id), description: "The id of the desk that now holds the item." },
        },
      },
      outputSchema: answer({ ref: TEXT, movedTo: MOVED, errors: fields({}) }),
      execute: (args) => store().handOn(args.ref, args.to),
    };
  }

  /** The schema book_return shares with the return window. */
  static returnSchema() {
    return {
      type: "object",
      additionalProperties: false,
      required: ["ref", "answers"],
      properties: { ref: REF, answers: ANSWERS },
    };
  }

  /** What book_return answers with once the owner has confirmed or cancelled in the window. */
  static returnResult() {
    return answer({ reference: TEXT, summary: TEXT, note: TEXT });
  }
}
