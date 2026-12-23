// Fill in the log form from a photo. Staff's own AI reads it and staff check every field. The photo is shrunk in this page,
// which also drops where and when it was taken, goes only to that AI, and is never kept or sent to the desk's log.
import { CATEGORIES, COLOURS, LostFoundCore } from "../shared/lf-core.js";
import { OnDeviceRouter } from "../shared/ondevice-router.js";

const SIDE = 768; // enough to read a sticker, small enough to send at once
const list = (o) => JSON.stringify(Object.keys(o));

const ASK = `You help lost-property staff log a found item from a photo. Look at the main item, not the background. Answer only with JSON: {"kind": one of ${list(CATEGORIES)}, or "" if it is none of these, "colour": the item's main colour, one of ${list(COLOURS)}, "brand": the maker's name only if you can read it on the item, else "", "description": the plain item in at most 6 words, with no mark, sticker, tag or name in it, "marks": up to 3 details on it that only its owner would know, each 2 to 4 plain words, such as "fox patch" or "cracked corner", "with": up to 2 things clipped or tied to it, each 1 to 3 words}. Leave a list empty when you see none. Never copy a person's name, an address, or a phone, card or document number.`;

const SHAPE = {
  type: "object",
  properties: {
    kind: { type: "string", enum: [...Object.keys(CATEGORIES), ""] },
    colour: { type: "string", enum: Object.keys(COLOURS) },
    brand: { type: "string" },
    description: { type: "string" },
    marks: { type: "array", items: { type: "string" } },
    with: { type: "array", items: { type: "string" } },
  },
  required: ["kind", "colour", "brand", "description", "marks", "with"],
};

export class PhotoReader {
  /** A picture file or address, shrunk and redrawn as a JPEG data address. */
  static async shrink(source) {
    const blob = source instanceof Blob ? source : await (await fetch(source)).blob();
    const image = await createImageBitmap(blob);
    const k = Math.min(1, SIDE / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * k);
    canvas.height = Math.round(image.height * k);
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    return canvas.toDataURL("image/jpeg", 0.82);
  }

  /**
   * What staff's own AI sees in the photo, as values for the log form.
   *
   * :param engine: the booted runtime engine (site.js), which holds the AI staff connected.
   * :param photo: a JPEG data address from shrink().
   * :return: {category, colour, brand, description, marks, inside}, each "" when not seen.
   */
  static async read(engine, photo) {
    const ask = () => (OnDeviceRouter.stateOf(engine) === "browser" ? PhotoReader.builtIn(photo) : PhotoReader.ownKey(engine, photo));
    let text = await ask(), out = PhotoReader.parse(text);
    if (!out) out = PhotoReader.parse(text = await ask()); // free models now and then send a garbled reply
    if (!out) throw new Error("unreadable reply");
    return PhotoReader.clean(out);
  }

  static parse(text) {
    try { return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); } catch { return null; }
  }

  static async ownKey(engine, photo) {
    const { baseUrl, apiKey } = engine.top.llm;
    const model = engine.modelOverride || engine.top.network.config?.llm_config?.model_name || "";
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      signal: AbortSignal.timeout(95000),
      // Anthropic answers a browser only when asked to, as the runtime does (llm.js).
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey || engine.byokKey}`, ...(/^https:\/\/api\.anthropic\.com\//.test(baseUrl) ? { "anthropic-dangerous-direct-browser-access": "true" } : {}) },
      body: JSON.stringify({ model, messages: [{ role: "user", content: [{ type: "text", text: ASK }, { type: "image_url", image_url: { url: photo } }] }], response_format: { type: "json_object" } }),
    });
    if (!res.ok) throw new Error(`AI provider answered ${res.status}${/per-day/.test(await res.text().catch(() => "")) ? " daily limit" : ""}`);
    return (await res.json()).choices?.[0]?.message?.content || "";
  }

  /** Chrome's built-in AI, where it can read pictures. */
  static async builtIn(photo) {
    const expectedInputs = [{ type: "image" }, { type: "text", languages: ["en"] }], LM = globalThis.LanguageModel;
    if (!LM || (await LM.availability({ expectedInputs }).catch(() => "")) !== "available") throw new Error("no pictures");
    const session = await LM.create({ expectedInputs });
    try {
      const value = await createImageBitmap(await (await fetch(photo)).blob());
      return await session.prompt([{ role: "user", content: [{ type: "text", value: ASK }, { type: "image", value }] }], { responseConstraint: SHAPE, signal: AbortSignal.timeout(30000) });
    } finally { session.destroy(); }
  }

  /** Only what the form can hold: known kinds and colours, short words, and no long number or email read off a label. */
  static clean(out) {
    const say = (v, max) => String(v ?? "").replace(/\S+@\S+/g, "").replace(/\+?\d[\d\s().-]{4,}\d/g, "").replace(/\s+/g, " ").trim().slice(0, max);
    const few = (v, n) => [v ?? []].flat().flatMap((x) => String(x).split(/[,;]/)).map((x) => say(x, 40)).filter((x) => LostFoundCore.words(x).length && !/^(none|no .*|n\/a|nothing)$/i.test(x)).slice(0, n);
    const category = Object.hasOwn(CATEGORIES, out.kind) ? out.kind : "", colour = Object.hasOwn(COLOURS, out.colour) ? out.colour : LostFoundCore.colourKey(out.colour);
    const marks = few(out.marks, 3), inside = few(out.with, 2);
    let description = say(out.description, 100);
    // The public line never gives away a private detail the AI also listed.
    const said = new Set(LostFoundCore.words(description));
    const leaks = [...marks, ...inside].some((m) => LostFoundCore.meaningfulWords(m).some((w) => said.has(w)));
    if (category && (leaks || description.length < 6)) description = `${colour} ${CATEGORIES[category].label.toLowerCase().split(" or ")[0]}`.trim();
    if (description) description = description[0].toUpperCase() + description.slice(1);
    return { category, colour, brand: say(out.brand, 40), description, marks: marks.join(", "), inside: inside.join(", ") };
  }

  /** Why the photo wasn't read, and what to do about it. */
  static why(error) {
    const m = String(error?.message || error);
    if (/no pictures/.test(m)) return "Chrome's built-in AI can't read photos in this browser. Connect a different one, or fill in the form yourself.";
    if (/daily limit/.test(m)) return "You've used today's free AI requests on OpenRouter. Fill in the form yourself, or try again tomorrow.";
    if (/answered 40[13]/.test(m)) return "Your AI provider refused the key. Check it in the assistant's settings, or fill in the form yourself.";
    if (/answered 402/.test(m)) return "Your AI account has no credit. Add some, or fill in the form yourself.";
    if (/answered (400|404|415|422)/.test(m)) return "The AI you connected can't read photos. Connect a different one, or fill in the form yourself.";
    return "Your AI is busy, so the photo wasn't read. Try again in a moment, or fill in the form yourself.";
  }
}
