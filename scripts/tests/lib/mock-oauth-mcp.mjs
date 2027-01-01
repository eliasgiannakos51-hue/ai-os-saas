// AN APP THAT SPEAKS MCP AND SIGNS PEOPLE IN ON ITS OWN PAGE, on this machine,
// for scripts/tests/connect-stage.prodtest.mjs: the protected-resource and
// authorization-server documents, a registration, a page with an «Allow»
// button, PKCE checked for real, access that runs out after a moment and is renewed,
// and a revocation that is remembered. Refuses anything that is not exactly right.
import http from "node:http";
import { createHash, randomBytes } from "node:crypto";

export async function startOAuthMcp() {
  const clients = new Map();
  const codes = new Map();
  const access = new Map();
  const refresh = new Map();
  const log = { registered: [], authorized: [], tokens: [], revoked: [], calls: [] };
  const life = { seconds: 3600 };
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const origin = `http://127.0.0.1:${server.address().port}`;
      const url = new URL(req.url, origin);
      const json = (code, body, headers = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...headers }); res.end(JSON.stringify(body)); };
      if (url.pathname === "/.well-known/oauth-protected-resource/mcp") return json(200, { resource: `${origin}/mcp`, authorization_servers: [origin], scopes_supported: ["pages:read", "pages:write"] });
      if (url.pathname === "/.well-known/oauth-authorization-server") return json(200, { issuer: origin, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token`, registration_endpoint: `${origin}/register`, revocation_endpoint: `${origin}/revoke`, code_challenge_methods_supported: ["S256"], authorization_response_iss_parameter_supported: true });
      if (url.pathname === "/register" && req.method === "POST") {
        const body = JSON.parse(raw);
        const id = `client-${clients.size + 1}`;
        clients.set(id, body);
        log.registered.push(body);
        return json(201, { client_id: id, ...body });
      }
      if (url.pathname === "/authorize") {
        const q = Object.fromEntries(url.searchParams);
        const client = clients.get(q.client_id);
        if (!client || !client.redirect_uris.includes(q.redirect_uri) || q.code_challenge_method !== "S256" || q.resource !== `${origin}/mcp` || !q.state) { res.writeHead(400); return res.end("bad request"); }
        log.authorized.push(q);
        const code = randomBytes(12).toString("hex");
        codes.set(code, q);
        const to = (extra) => `${q.redirect_uri}?${new URLSearchParams({ state: q.state, iss: origin, ...extra })}`;
        res.writeHead(200, { "Content-Type": "text/html" });
        return res.end(`<!doctype html><title>Σημειωματάριο</title><h1>Επιτρέπεις στο Ionexa;</h1><a id="allow" href="${to({ code })}">Επιτρέπω</a> <a id="deny" href="${to({ error: "access_denied" })}">Όχι</a>`);
      }
      if (url.pathname === "/token" && req.method === "POST") {
        const f = Object.fromEntries(new URLSearchParams(raw));
        log.tokens.push(f);
        const give = (scope) => {
          const a = `at-${randomBytes(12).toString("hex")}`;
          const r = `rt-${randomBytes(12).toString("hex")}`;
          access.set(a, Date.now() + life.seconds * 1000);
          refresh.set(r, f.client_id);
          return json(200, { access_token: a, token_type: "Bearer", expires_in: life.seconds, refresh_token: r, scope });
        };
        if (f.resource !== `${origin}/mcp`) return json(400, { error: "invalid_target" });
        if (f.grant_type === "authorization_code") {
          const q = codes.get(f.code);
          codes.delete(f.code);
          if (!q || q.client_id !== f.client_id || q.redirect_uri !== f.redirect_uri || createHash("sha256").update(f.code_verifier ?? "").digest("base64url") !== q.code_challenge) return json(400, { error: "invalid_grant" });
          return give(q.scope);
        }
        if (f.grant_type === "refresh_token" && refresh.get(f.refresh_token) === f.client_id) { refresh.delete(f.refresh_token); return give(""); }
        return json(400, { error: "invalid_grant" });
      }
      if (url.pathname === "/revoke") { const f = Object.fromEntries(new URLSearchParams(raw)); log.revoked.push(f.token); refresh.delete(f.token); return json(200, {}); }
      if (url.pathname === "/mcp" && req.method === "POST") {
        const token = String(req.headers.authorization ?? "").replace(/^Bearer /, "");
        if (!(access.get(token) > Date.now())) return json(401, { error: "invalid_token" }, { "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="pages:read"` });
        const m = JSON.parse(raw);
        if (m.id === undefined) { res.writeHead(202); return res.end(); }
        const ok = (result) => json(200, { jsonrpc: "2.0", id: m.id, result });
        if (m.method === "initialize") return ok({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "notes", version: "1" } });
        if (m.method === "tools/list") return ok({ tools: [
          { name: "read_page", description: "Reads one page. More words nobody needs.", inputSchema: { type: "object", properties: { title: { type: "string" } } }, annotations: { readOnlyHint: true } },
          { name: "write_page", description: "Writes a page.", inputSchema: { type: "object", properties: { title: { type: "string" } } } },
        ] });
        if (m.method === "tools/call") { log.calls.push({ token, ...m.params }); return ok({ content: [{ type: "text", text: `Έγινε: ${m.params.name}` }] }); }
        return json(200, { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "no" } });
      }
      json(404, { error: "not_found" });
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}/mcp`, origin: `http://127.0.0.1:${server.address().port}`, log, life, close: () => server.close() };
}
