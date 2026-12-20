// Sign the organiser in to Swiggy MCP (staging/prod) with OAuth 2.1 + PKCE.
//   npm run login -- --mode staging
// Opens a local callback on the redirect URI, prints the Swiggy authorize URL, exchanges the code.
// Requires: staging access from Swiggy + the redirect URI allowlisted (builders@swiggy.in).
import http from "node:http";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { FileOAuthProvider } from "../src/server/oauth.js";

const mode = process.argv.includes("--mode") ? process.argv[process.argv.indexOf("--mode") + 1] : "staging";
const base = mode === "prod" ? "https://mcp.swiggy.com" : (process.env.SWIGGY_STAGING_BASE || "https://mcp-staging.swiggy.com");
const provider = new FileOAuthProvider();
const redirect = new URL(provider.redirectUrl);

const codePromise = new Promise((resolve, reject) => {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, redirect.origin);
    if (u.pathname !== redirect.pathname) { res.writeHead(404).end(); return; }
    const code = u.searchParams.get("code");
    res.writeHead(code ? 200 : 400, { "content-type": "text/html" }).end(code ? "<h3>Signed in. You can close this tab.</h3>" : "Missing code");
    srv.close();
    code ? resolve(code) : reject(new Error(u.searchParams.get("error") || "no code"));
  }).listen(Number(redirect.port || 80));
});

const transport = new StreamableHTTPClientTransport(new URL(`${base}/im`), { authProvider: provider });
const client = new Client({ name: "lsbs-login", version: "0.1.0" });
try {
  await client.connect(transport);
  console.log("Already signed in.");
} catch {
  const code = await codePromise;
  await transport.finishAuth(code);
  const t2 = new StreamableHTTPClientTransport(new URL(`${base}/im`), { authProvider: provider });
  await new Client({ name: "lsbs-login", version: "0.1.0" }).connect(t2);
  console.log("Signed in. Tokens saved to .swiggy-oauth.json (keep it private).");
}
process.exit(0);
