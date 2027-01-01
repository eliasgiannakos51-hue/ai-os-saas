/*
 * SIGNING IN TO AN APP THAT SPEAKS MCP (src/lib/mcp/oauth.ts, pending.ts).
 *
 * Run: node scripts/tests/mcp-oauth.test.mjs
 *
 * What an app says about its own sign-in is a stranger's word: here it lies in
 * each way that would send the person, their code or their access to somebody
 * else, and each has to come to nothing. The whole round trip in a browser is
 * scripts/tests/connect-stage.prodtest.mjs.
 */
import { createHash } from "node:crypto";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

process.env.INTEGRATION_ENCRYPTION_KEY ??= "0123456789abcdef".repeat(4);
const O = await loadTs("src/lib/mcp/oauth.ts");
const P = await loadTs("src/lib/mcp/pending.ts");
const { ok, end } = tally();
const SITE = "https://ionexa.example";
const APP = "https://mcp.notes.example/mcp";
const AS = "https://auth.notes.example";

/** An app that answers as `over` says; what is not said is done right. */
function appThat(over = {}) {
  const asked = [];
  const docs = {
    "https://mcp.notes.example/.well-known/oauth-protected-resource/mcp": { resource: APP, authorization_servers: [AS], scopes_supported: ["read", "write"], ...over.resource },
    [`${AS}/.well-known/oauth-authorization-server`]: { issuer: AS, authorization_endpoint: `${AS}/authorize`, token_endpoint: `${AS}/token`, registration_endpoint: `${AS}/register`, revocation_endpoint: `${AS}/revoke`, code_challenge_methods_supported: ["S256"], ...over.server },
  };
  const exchange = async (method, url, headers, body) => {
    asked.push({ method, url: url.toString(), body, headers });
    const at = url.toString();
    if (method === "POST" && at === APP) return { status: over.open ? 200 : 401, headers: { "www-authenticate": over.challenge ?? 'Bearer error="x", scope="read"' }, text: "{}" };
    if (method === "GET") return docs[at] ? { status: 200, headers: {}, text: JSON.stringify(docs[at]) } : { status: 404, headers: {}, text: "" };
    if (at === `${AS}/register`) return over.register ?? { status: 201, headers: {}, text: JSON.stringify({ client_id: "c1" }) };
    if (at === `${AS}/token`) return over.token ?? { status: 200, headers: {}, text: JSON.stringify({ access_token: "A", refresh_token: "R", expires_in: 3600 }) };
    if (at === `${AS}/revoke`) return { status: 200, headers: {}, text: "" };
    return { status: 404, headers: {}, text: "" };
  };
  return { exchange, asked };
}
const find = (over) => O.discoverSignIn(APP, appThat(over).exchange);

console.log("\n== finding the sign-in ==");
const plan = await find();
ok("the app's own documents lead to it, and only what it asked for is asked", plan?.authorizeEndpoint === `${AS}/authorize` && plan.resource === APP && plan.scope === "read", plan);
ok("an app that wants no sign-in is not made to have one", (await find({ open: true })) === null);
ok("the document it points at is the one that is read", (await O.discoverSignIn(APP, appThat({ challenge: 'Bearer resource_metadata="https://mcp.notes.example/.well-known/oauth-protected-resource/mcp"' }).exchange))?.scope === "read write");

console.log("\n== an app that lies about it ==");
ok("metadata of another issuer is nobody's", (await find({ server: { issuer: "https://evil.example" } })) === null);
ok("a door inside a network, or without https, is no door", (await find({ server: { token_endpoint: "https://169.254.169.254/token" } })) === null && (await find({ server: { authorization_endpoint: "http://auth.notes.example/authorize" } })) === null && (await find({ server: { authorization_endpoint: "javascript:alert(1)" } })) === null);
ok("without proof of who asked (PKCE, S256) there is no sign-in", (await find({ server: { code_challenge_methods_supported: ["plain"] } })) === null && (await find({ server: { code_challenge_methods_supported: undefined } })) === null);
ok("access is asked for THIS app, whatever other it names", (await find({ resource: { resource: "https://bank.example/mcp" } })).resource === APP);
ok("one that takes no introduction is not offered", (await find({ server: { registration_endpoint: undefined } })) === null && (await find({ server: { registration_endpoint: undefined, client_id_metadata_document_supported: true } })) !== null);

console.log("\n== asking, and the way back ==");
const a = appThat();
const client = await O.introduce(plan, SITE, a.exchange);
const sent = JSON.parse(a.asked.at(-1).body);
ok("it introduces itself with one way back, and no secret", client.clientId === "c1" && sent.redirect_uris.length === 1 && sent.redirect_uris[0] === `${SITE}/api/mcp/oauth/callback` && sent.token_endpoint_auth_method === "none");
ok("an app that reads who it is gets an address instead", (await O.introduce({ ...plan, registrationEndpoint: null, readsClientDocument: true }, SITE, a.exchange)).clientId === `${SITE}/api/mcp/oauth/client`);
const proof = O.newProof();
const to = new URL(O.authorizeAddress(plan, { clientId: "c1", site: SITE, state: proof.state, challenge: proof.challenge }));
ok("the address carries the proof's print and never the proof", to.searchParams.get("code_challenge") === createHash("sha256").update(proof.verifier).digest("base64url") && !to.toString().includes(proof.verifier) && to.searchParams.get("code_challenge_method") === "S256" && to.searchParams.get("resource") === APP);
ok("two sign-ins share nothing", O.newProof().state !== proof.state && proof.state.length >= 32);
const at = { tokenEndpoint: plan.tokenEndpoint, clientId: "c1", clientSecret: null, resource: APP };
const access = await O.exchangeCode(at, { code: "k", verifier: proof.verifier, site: SITE }, a.exchange);
const form = new URLSearchParams(a.asked.at(-1).body);
ok("the code is exchanged with the proof, for this app, by this way back", form.get("code_verifier") === proof.verifier && form.get("resource") === APP && form.get("redirect_uri") === `${SITE}/api/mcp/oauth/callback` && access.accessToken === "A" && access.expiresAt > Date.now() + 3_500_000);
const fails = async (token) => { try { await O.exchangeCode(at, { code: "k", verifier: "v", site: SITE }, appThat({ token }).exchange); return false; } catch (e) { return e.kind === "unauthorized"; } };
ok("a refusal, a page, or access with nothing in it is no access", (await fails({ status: 400, headers: {}, text: '{"error":"invalid_grant"}' })) && (await fails({ status: 200, headers: {}, text: "<html>" })) && (await fails({ status: 200, headers: {}, text: '{"access_token":""}' })));

console.log("\n== keeping it and ending it ==");
const keep = { ...at, revocationEndpoint: plan.revocationEndpoint, refreshToken: "R", expiresAt: 1 };
ok("an app that gives no new refresh token keeps the old one", (await O.renewAccess(keep, appThat({ token: { status: 200, headers: {}, text: '{"access_token":"B"}' } }).exchange)).refreshToken === "R");
ok("with nothing to renew it with, it is over", await O.renewAccess({ ...keep, refreshToken: null }, a.exchange).then(() => false, (e) => e.kind === "unauthorized"));
ok("its end is told with the longest-lived thing there is", (await O.revokeAccess(keep, "A", a.exchange)) && new URLSearchParams(a.asked.at(-1).body).get("token") === "R" && !(await O.revokeAccess({ ...keep, revocationEndpoint: null }, "A", a.exchange)));

console.log("\n== the cookie that waits ==");
const pending = { state: proof.state, verifier: proof.verifier, at: Date.now(), name: "α", url: APP, issuer: AS, ...at, revocationEndpoint: null };
const sealed = P.sealPending("me", pending);
ok("it opens for the account that began, and for no other", P.openPending("me", sealed)?.state === proof.state && P.openPending("you", sealed) === null);
ok("nothing in it can be read, and a changed one is nothing", !sealed.includes(proof.verifier) && P.openPending("me", `${sealed.slice(0, -4)}AAAA`) === null && P.openPending("me", undefined) === null);
ok("after ten minutes it is over", P.openPending("me", P.sealPending("me", { ...pending, at: Date.now() - 601_000 })) === null);
process.exit(end() > 0 ? 1 : 0);
