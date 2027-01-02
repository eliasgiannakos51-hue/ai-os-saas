#!/usr/bin/env node
/*
 * THE ONLINE SHOP'S GATE CAN GO RED. Each of these sells the wrong thing, or sells for somebody who may not.
 *
 * Run: node scripts/tests/online-shop.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const SHOP = "src/lib/payments/shop.ts", STORE = "src/lib/payments/shop-store.ts", MAKE = "src/app/api/websites/generate/process/route.ts", EDIT = "src/app/api/websites/edit/route.ts", PAY = "src/app/api/pay/[productId]/route.ts", CHECKOUT = "src/lib/payments/checkout.ts";
const MUTANTS = [
  { name: "a button opens the next product's page", file: SHOP, from: "list[Number(mark[1]) - 1]", to: "list[Number(mark[1])]", expect: "a mark is its product's own page" },
  { name: "a payment page that was made up stays", file: SHOP, from: "return page && (given.match(/[0-9a-f-]{36}/gi) ?? []).some((g) => is(g, page)) ? tag :", to: "return page ? tag :", expect: "a payment page that was made up leads nowhere" },
  { name: "the person's own address is thrown away", file: SHOP, from: "return page && (given.match(/[0-9a-f-]{36}/gi) ?? []).some((g) => is(g, page)) ? tag :", to: "return page === \"\" ? tag :", expect: "...and one that the person gave, or that was on the page, stays as it is" },
  { name: "the payment page opens inside the site's own window", file: SHOP, from: ' target="_blank" rel="noopener"$1>', to: "$1>", expect: "...opened in a window of its own, once, whatever the model wrote" },
  { name: "the model is given the address to copy", file: SHOP, from: "Buy: #buy-${i + 1}`)", to: "Buy: ${payPath(p.id)}`)", expect: "...and never an address, which it could copy wrong" },
  { name: "what is off sale is sold", file: STORE, from: '.eq("user_id", user.id).eq("is_active", true)', to: '.eq("user_id", user.id)', expect: "one's own, and only what is on sale" },
  { name: "everybody's products are on everybody's site", file: STORE, from: '.eq("user_id", user.id).eq("is_active", true)', to: '.eq("is_active", true)', expect: "one's own, and only what is on sale" },
  { name: "a shop with nobody to take the money", file: STORE, from: "if (!account?.charges_enabled) return [];", to: "", expect: "none while Stripe does not let the account take money" },
  { name: "the switch is not asked", file: STORE, from: '!(await isFeatureOn("online-shop", user)) || ', to: "", expect: 'none with "online-shop" closed' },
  { name: "a new site keeps the marks", file: MAKE, from: "      if (sold.length > 0) htmlContent = fillShop(htmlContent, sold, getSiteUrl(), description).html;\n", to: "", expect: "a new site is told of them, and its buttons are filled before its links are read" },
  { name: "a change keeps the marks", file: EDIT, from: "sold.length > 0 ? fillShop(images.html, sold, getSiteUrl(), `${changeRequest}\\n${sourceHtml}`).html : images.html", to: "images.html", expect: "...and so is a change" },
  { name: "a customer who turned back finds nothing", file: CHECKOUT, from: "`${base}/pay/${params.product.id}?cancelled=1`", to: "`${base}/pay/cancel`", expect: "a customer who turned back is taken to the product again" },
  { name: "a customer reads a line of code", file: PAY, from: "if (!limited.allowed) {\n      return back();", to: 'if (!limited.allowed) {\n      return NextResponse.json({ error: "rate_limited" }, { status: 429 });', expect: "...and is never shown a line of code" },
];

runMutations({ name: "online-shop", gate: "scripts/tests/online-shop.test.mjs", targets: [SHOP, STORE, MAKE, EDIT, PAY, CHECKOUT], mutants: MUTANTS });
