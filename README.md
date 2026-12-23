# Reclaim desk kit

Live network: [reclaim-ex7.pages.dev](https://reclaim-ex7.pages.dev) and five example desks built with this kit, such as [Port Meridian Airport](https://port-meridian-airport.pages.dev). Download the latest kit from the [join page](https://reclaim-ex7.pages.dev/join), or clone this repository.

This kit turns a lost-property desk into a small website that Reclaim travellers' agents can ask. You fill in one file, run one command, and put the result on any web host.

## What it does

A traveller tells their agent what they lost. The agent asks the desks on their journey, yours among them. Your site answers from its own found-items list. It lets an item go only after the owner proves it is theirs, then books a pickup or a posting.

## What it shares

With any site, when asked: your desk's name, place and hours, and for each possible match the kind of item, its colour, the date found and the area. Nothing else.

With Reclaim only (its address is fixed in `setup.mjs`): checking an owner's answers, and booking a return.

Proof facts, such as what was inside an item or a mark on it, never appear on your site, not even scrambled. The shared log keeps them and compares the owner's answers, and only "yes" or "no, tries left" comes back.

## The 5 steps

You need Node 22 or newer on one computer. Nothing is installed.

1. Open `desk.config.js` and change every value to match your desk. Each field has a comment.
2. Run `node setup.mjs https://your-desk.example` with the address where the site will live. It builds a `site/` folder and prints what to do next.
3. Upload the contents of `site/` to any static HTTPS host (Netlify, Cloudflare Pages, GitHub Pages, your own server). The site must sit at the top of its own address, not in a folder.
4. Ask to join with the [join form](https://reclaim-ex7.pages.dev/join#ask): your network URL, which `setup.mjs` prints (for example `https://your-desk.example/lakeside_ferry_terminal_lost_property`), and your origin. Joining isn't automatic yet: Reclaim adds your desk by hand.
5. Reclaim sends you three things: your desk id, the shared log's address and your staff key (privately, by email). Build again with all three, then upload `site/` again:
   `node setup.mjs https://your-desk.example --store <address> --desk <id> --key <staff key>`
   This also sends your items' full descriptions and their proof answers, scrambled, to the shared log. Your site publishes neither: the log gives them only to an item's proven owner and to your staff. Run it again whenever you change the items in `desk.config.js`.

## The shared log and your staff key

Your site is static, so on its own it has nowhere to keep what staff log during the day. The shared log keeps it for you.

- **With the shared log**, what staff log or hand on, and the returns owners book, are kept there, and every traveller's agent sees them at once. It also checks every owner's answers: three tries per person for each item, and ten a day from everyone for an item staff log, then the owner claims it at your desk.
- **Without it**, items logged at the Staff desk stay in the browser that logged them. Travellers' agents run in their own browsers, so they find only the items listed in `desk.config.js` (with `movedTo` for one handed on). No one can prove an item online, so owners claim items at your desk with photo ID.
- **The staff key** signs staff in on your site's Staff desk. It lets them log items, hand them on and see booked returns with owners' names. Without the key, the Staff desk shows only how many items the desk holds; the list and the log form open once staff sign in. Anyone can also try it as labelled demo staff: what they log is sample data, removed after a day. Keep the key like a password; ask Reclaim for a new one if it leaks.

## Hosting without `_headers`

`site/_headers` sets headers on Netlify and Cloudflare Pages. On another host, set them yourself: send `Access-Control-Allow-Origin: *` and `Access-Control-Expose-Headers: Access-Control-Allow-Origin` on `/agent-manifest.json`, the network file `/<name>.network.json` and the address `/<name>`, `/links.json`, `/agent-mcp.json` and the two files in `/.well-known/`. Send `Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'` on `/runtime/sandbox-worker.js`.

## How staff log items

Open your site and go to the Staff desk section. Pick the kind, colour and place, describe the item, and add its private details (what is inside, marks). The item is then findable.

Write at least one detail only the owner would know: "fox patch", "lighthouse keyring", "Lisbon tram ticket". Everyday words alone ("charger", "scratch", "blue case") fit most items, so they never count as the telling answer: an owner must name one specific detail to release the item. `setup.mjs` lists any item in `desk.config.js` that has none.

Passed an item on to another desk on the network, such as the airport where a flight landed? Open the item in Held now and choose **Hand on to another desk**, or tell your site's assistant. A search at your desk then says which desk has it, and the traveller's agent asks that desk next. The other desk logs the item when it arrives.

## Read before going live

- Keep `desk.config.js` off your web host. `setup.mjs` publishes no proof answers: a short answer could be guessed from its scramble, so only the shared log holds them.
- Keep the staff key out of shared scripts and files: `setup.mjs` needs it only to send your proof answers.

## How to test

1. Run `node setup.mjs http://127.0.0.1:8099`.
2. Serve the `site/` folder at that address with a server that reads its `_headers` file, for example `npx wrangler@4 pages dev site --ip 127.0.0.1 --port 8099`. A plain static server skips those headers, and the check in step 3 then fails.
3. Run `node skill/scripts/check_partner.mjs http://127.0.0.1:8099/<your network name> --origin <Reclaim's address>`. It checks that your network can be read by Reclaim's site and lists anything to fix. Use the same command with your real address once you are live.

## Folder

- `desk.config.js` your desk, the only file you edit
- `setup.mjs` builds `site/`
- `build-desk.mjs`, `desk-template/`, `shared/`, `skill/` what the build uses
- `LICENSE` Apache License 2.0, for the whole kit; `NOTICE` says where `skill/` comes from
