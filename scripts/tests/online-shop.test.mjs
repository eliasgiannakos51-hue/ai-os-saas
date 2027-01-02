#!/usr/bin/env node
/*
 * AN ONLINE SHOP FROM WORDS (docs/QUEUE.md PAR-19; the switch "online-shop").
 *
 * Run: node scripts/tests/online-shop.test.mjs
 *
 * A button that opens the wrong product's page takes money for something else, so what is run here is where each button leads, whatever the model
 * wrote; whose products a site is told of; and what a customer is shown when there is nothing to pay.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { runWith, smallTables } from "./lib/run-with.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const P = await loadTs("src/lib/business/profile.ts"), S = await runWith("src/lib/payments/shop.ts", { "@/lib/business/profile": P });
const id = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000001`, SITE = "https://ionexa.example";
const sold = [{ id: id(1), name: "Τυρόπιτα", description: "Χειροποίητη,\n με φέτα", price_cents: 250, currency: "eur", is_recurring: false, recurring_interval: null }, { id: id(2), name: "Κουτί της εβδομάδας", description: null, price_cents: 2400, currency: "eur", is_recurring: true, recurring_interval: "month" }];

console.log("\nwhat the model is told");
const said = S.shopBlock(sold).replaceAll("\u00a0", " ");
ok("each product with its name, its price and its mark", said.includes("1. Τυρόπιτα: 2,50 €. Χειροποίητη, με φέτα. Buy: #buy-1") && said.includes("2. Κουτί της εβδομάδας: 24 € a month. Buy: #buy-2"), said);
ok("...and never an address, which it could copy wrong", !said.includes(id(1)) && !said.includes("/pay/"));
ok("no cart and no card form of its own", /Do not build a cart, a checkout, a card form/.test(said));
ok("nothing on sale is nothing said", S.shopBlock([]) === "");

console.log("\nwhere a button leads");
const fill = (html, list = sold, given = "") => S.fillShop(html, list, SITE, given), to = (html, ...r) => /href="([^"]*)"/.exec(fill(html, ...r).html)[1];
ok("a mark is its product's own page", to('<a class="b" href="#buy-1">Αγορά</a>') === `${SITE}/pay/${id(1)}` && to("<a href='#buy-2'>Αγορά</a>") === `${SITE}/pay/${id(2)}`);
ok("...opened in a window of its own, once, whatever the model wrote", (() => { const h = fill('<a href="#buy-1" target="_self" rel="nofollow" class="x">Αγορά</a>').html; return h === `<a href="${SITE}/pay/${id(1)}" class="x" target="_blank" rel="noopener">Αγορά</a>`; })());
ok("a mark that is nobody's leads nowhere", ["#buy-0", "#buy-3", "#buy-99"].every((m) => to(`<a href="${m}">x</a>`) === "#"));
ok("a payment page that was made up leads nowhere", to(`<a href="${SITE}/pay/${id(7)}">x</a>`) === "#" && to(`<a href="/pay/${id(7)}">x</a>`) === "#");
ok("...and one that the person gave, or that was on the page, stays as it is", to(`<a href="${SITE}/pay/${id(7)}">x</a>`, sold, `βάλε και το ${SITE}/pay/${id(7).toUpperCase()}`) === `${SITE}/pay/${id(7)}`);
ok("a button that was right stays right when the page is changed again", (() => { const once = fill('<a href="#buy-2">x</a>').html; return fill(once).html === once; })());
ok("no other link is touched", ["#buy", "#buy-1a", "#products", "https://shop.example/pay/1", "about", "mailto:a@b.gr", "tel:210"].every((h) => to(`<a href="${h}">x</a>`) === h) && fill("<a>x</a>").html === "<a>x</a>");
ok("it says how many buttons there are", fill('<a href="#buy-1">a</a><a href="#buy-2">b</a><a href="#buy-9">c</a>').links === 2);

console.log("\nwhose products");
const store = { payments_accounts: [{ id: "x", user_id: "a", charges_enabled: true }, { id: "y", user_id: "b", charges_enabled: false }], payments_products: [{ ...sold[0], user_id: "a", is_active: true, created_at: "1" }, { ...sold[1], user_id: "a", is_active: false, created_at: "2" }, { ...sold[1], id: id(3), user_id: "b", is_active: true, created_at: "3" }] };
const open = new Set(["online-shop", "ionexa-payments"]); let broken = false;
const Shop = await runWith("src/lib/payments/shop-store.ts", { "@/lib/supabase/admin": { createAdminClient: () => { if (broken) throw new Error("down"); return smallTables(store); } }, "@/lib/flags/flags": { isFeatureOn: async (k) => open.has(k) }, "@/lib/log-error": { logApiError: () => undefined }, "@/lib/payments/shop": S });
const names = async (user) => (await Shop.soldBy({ id: user })).map((p) => p.name).join();
ok("one's own, and only what is on sale", (await names("a")) === "Τυρόπιτα");
ok("none while Stripe does not let the account take money", (await names("b")) === "" && (await names("nobody")) === "");
for (const k of ["online-shop", "ionexa-payments"]) { open.delete(k); ok(`none with "${k}" closed`, (await names("a")) === ""); open.add(k); }
broken = true;
ok("a fault here is no reason for a site not to be made", (await names("a")) === "");
broken = false;

console.log("\nin the tools");
const code = (f) => stripComments(readFileSync(f, "utf8"));
const make = code("src/app/api/websites/generate/process/route.ts"), edit = code("src/app/api/websites/edit/route.ts");
ok("a new site is told of them, and its buttons are filled before its links are read", /shopBlock\(sold\)/.test(make) && make.indexOf("fillShop(htmlContent, sold, getSiteUrl(), description)") > 0 && make.indexOf("fillShop(htmlContent") < make.indexOf("makeGeneratedLinksSafe("));
ok("...and so is a change", /shopBlock\(sold\)/.test(edit) && edit.indexOf("fillShop(images.html") > 0 && edit.indexOf("fillShop(images.html") < edit.indexOf("updatedHtml = makeGeneratedLinksSafe("));
ok("their prices count as given, and are not taken out as made up", /repairInventedNumbers\(documents\[i\], description \+ business\)/.test(make) && /const business = \(await businessBlock\(supabase, user\.id\)\) \+ shopBlock\(sold\);/.test(make));
ok("a customer who turned back is taken to the product again", ["checkout", "subscriptions"].every((f) => code(`src/lib/payments/${f}.ts`).includes("/pay/${params.product.id}?cancelled=1")));
const pay = code("src/app/api/pay/[productId]/route.ts");
ok("...and is never shown a line of code", !/NextResponse\.json\(/.test(pay) && (pay.match(/return back\(\);/g) ?? []).length === 4);

process.exit(end() > 0 ? 1 : 0);
