// The desk's own fictional brand (desks/<id>.js → DESK.brand), shared by the page and
// the pickup-or-post window: colours as CSS variables, the brand style as data-brand.
import { DESK } from "../desk-data.js";

export class Brand {
  static apply(doc) {
    const root = doc.documentElement;
    if (!root?.style) return;
    root.style.setProperty("--b-ink", DESK.brand.ink);
    root.style.setProperty("--b-accent", DESK.brand.accent);
    root.style.setProperty("--b-on", DESK.brand.on);
    root.dataset.brand = DESK.brand.style;
    root.style.setProperty("--brand-font", `"Middle dot", "${Brand.family()}", system-ui, sans-serif`);
  }

  /** The desk's own typeface name, from its Google Fonts spec ("Plus+Jakarta+Sans:ital,..."). */
  static family() {
    return (DESK.brand.font || "Inter").split(":")[0].replaceAll("+", " ");
  }

  /** Google Fonts for the desk's typeface and the fixed faces (the same list build-desk.mjs links). */
  static fontsHref() {
    const fixed = ["Cormorant+Garamond:wght@400;500", "Inter:wght@400;500;600;700", "JetBrains+Mono:wght@400;500"];
    const own = DESK.brand.font && !fixed.some((f) => f.split(":")[0] === DESK.brand.font.split(":")[0]) ? [DESK.brand.font] : [];
    return `https://fonts.googleapis.com/css2?${[...own, ...fixed].map((f) => `family=${f}`).join("&")}&display=swap`;
  }

  /** The wordmark's two parts: the brand word, and its lighter second word if any. */
  static wordmark(word, sub) {
    word.textContent = DESK.brand.word;
    sub.textContent = DESK.brand.sub;
    sub.hidden = !DESK.brand.sub;
  }

  static DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  /** Whether the desk opens on a weekday (0 = Sunday): "Monday to Saturday, ..." names its days, "Every day, ..." is all of them. */
  static openOn(weekday) {
    const [, from, to] = DESK.hours.match(/([A-Z][a-z]+day) to ([A-Z][a-z]+day)/) || [];
    const a = Brand.DAYS.indexOf(from), b = Brand.DAYS.indexOf(to);
    if (a < 0 || b < 0) return true;
    return a <= b ? weekday >= a && weekday <= b : weekday >= a || weekday <= b;
  }

  /** A date, or a pickup slot, the way people read it: "2026-12-24 10:00" is "Thu 24 Dec, 10:00". */
  static when(text) {
    const [day, time] = String(text || "").split(" "), date = new Date(`${day}T12:00:00Z`);
    if (Number.isNaN(+date)) return String(text || "");
    const said = date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");
    return time ? `${said}, ${time}` : said;
  }

  /** 10:00 and 16:00, or opening time when the desk is closed at both. */
  static pickupTimes() {
    const t = DESK.hours.match(/(\d\d:\d\d) to (\d\d:\d\d)/);
    if (!t) return ["10:00", "16:00"];
    const times = ["10:00", "16:00"].filter((time) => time >= t[1] && time < t[2]);
    return times.length ? times : [t[1]];
  }

  /** "Every day, 06:00 to 23:00" → whether the desk is open now, and until when. */
  static openNow(now = new Date()) {
    if (/all day/i.test(DESK.hours)) return { open: true, line: "Open now · all day, every day" };
    const t = DESK.hours.match(/(\d\d):(\d\d) to (\d\d):(\d\d)/);
    if (!t) return { open: false, line: DESK.hours };
    const mins = now.getHours() * 60 + now.getMinutes();
    const today = Brand.openOn(now.getDay());
    const open = today && mins >= +t[1] * 60 + +t[2] && mins < +t[3] * 60 + +t[4];
    // The next opening: later today, or the next day the desk opens (named when that isn't tomorrow).
    let ahead = today && mins < +t[1] * 60 + +t[2] ? 0 : 1;
    while (!Brand.openOn((now.getDay() + ahead) % 7)) ahead += 1;
    return { open, line: open ? `Open now · until ${t[3]}:${t[4]}` : `Closed · opens ${!today || ahead > 1 ? `${Brand.DAYS[(now.getDay() + ahead) % 7]} ` : ""}${t[1]}:${t[2]}` };
  }
}
