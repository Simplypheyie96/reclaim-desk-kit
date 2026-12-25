// Your lost-property desk. This is a filled-in example for a made-up desk: change every value.
// setup.mjs copies this file into your site, so keep it to plain JavaScript and do not put
// anything secret in it. Anyone who opens your site's files can read it.

export const DESK = {
  // A short lowercase id. Letters and digits only.
  id: "lakeside",

  // Your organisation's name. It also becomes your network name (here: lakeside_ferry_terminal_lost_property).
  name: "Lakeside Ferry Terminal",

  // The name of the desk, shown after the organisation name.
  unit: "Lost property",

  // The icon in the page header and the tab. Choose one of: plane, train, bus-2, subway, hotel, building-2,
  // store-2, truck, ticket-2, briefcase, suitcase, map-pin, archive-drawer, inbox.
  icon: "building-2",

  // Header colours and wordmark. ink = header background, accent = buttons, on = text on the accent,
  // word = the big name (and sub = a lighter second word, or ""), style = one of signage, air, bus, hotel.
  brand: { ink: "#1b3a4b", accent: "#2a7f9e", on: "#ffffff", word: "Lakeside", sub: "Ferries", style: "bus" },

  // Starts every item reference, for example LFT-9001.
  prefix: "LFT",

  // Where travellers collect items. Shown to them after they prove an item is theirs.
  where: "Ticket hall, pier 1, next to the information board",

  // Opening hours, written like one of these so the page can say "Open now":
  //   "Every day, 06:00 to 23:00"   "Monday to Saturday, 07:00 to 21:00"   "Every day, all day"
  hours: "Every day, 07:00 to 20:00",

  // true: staff open found items, so the desk can ask what was inside (for example "name one thing in the bag").
  // false: staff never open found items, so the desk asks only about what shows from the outside:
  // marks, tags, damage and brand. An item left with only one question is collected in person, never posted.
  opensItems: true,

  // How many days you keep an item before it goes elsewhere.
  keepsDays: 60,

  // What you tell travellers about posting an item to them. Posting is optional on their side.
  postFee: "Posting costs a flat 10.00, paid on delivery.",

  // The places an item can be found, as staff pick them in the log form. Travellers can narrow a search
  // to one of these places, so use names they would recognise.
  areas: ["Ticket hall", "Pier 1 waiting room", "Pier 2 waiting room", "Car deck", "Cafe"],

  // Items you already hold. Leave this empty to start, then log items from the Staff desk on your site.
  // Keep this file off your web host. setup.mjs publishes no proof answers: your shared log keeps them.
  // The shape of one entry, for trying the kit out with made-up data only:
  //   { ref: "LFT-9001", category: "bag", colour: "black", brand: "", daysAgo: 1, area: "Ticket hall",
  //     keywords: ["backpack"], description: "Black backpack.",
  //     proof: { inside: ["<something in the bag>"], marks: ["<a mark on the outside>"] } }
  // category is one of: bag, suitcase, phone, laptop, headphones, wallet, keys, glasses, clothing, umbrella, book.
  // colour is a plain colour word such as black, blue, red, white, grey, brown, green, yellow.
  // daysAgo is how many days ago it was found; for a real item give the date instead, foundOn: "2026-12-20". proof.inside is read only when opensItems is true.
  // Handed an item on to another desk on the Reclaim network? Add movedTo, for example
  //   movedTo: { desk: "airport", name: "Port Meridian Airport", daysAgo: 0 }
  // with a desk the Staff desk's "Hand on to another desk" list shows. Searches here then say where it went.
  items: [],
};
