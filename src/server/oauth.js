// File-backed OAuth 2.1 + PKCE provider for Swiggy MCP (staging/production).
// The MCP SDK does discovery, Dynamic Client Registration (POST /auth/register), PKCE S256,
// token exchange and refresh. We only persist client info + tokens and open the browser.
// Tokens: access 5 days, refresh 30 days sliding (per Swiggy auth docs). The scheduler keeps the
// organiser's session alive across the ≥24h gap by refreshing before dispatch.
//
// NOTE: redirect URIs must be allowlisted by Swiggy (email builders@swiggy.in).
import fs from "node:fs";
import path from "node:path";

const STORE = path.resolve(process.env.SWIGGY_TOKEN_STORE || ".swiggy-oauth.json");
const load = () => { try { return JSON.parse(fs.readFileSync(STORE, "utf8")); } catch { return {}; } };
const save = (patch) => { const s = { ...load(), ...patch }; fs.writeFileSync(STORE, JSON.stringify(s, null, 2), { mode: 0o600 }); };

export class FileOAuthProvider {
  constructor({ redirectUrl = process.env.SWIGGY_REDIRECT_URI || "http://localhost:8976/callback", onAuthorizeUrl } = {}) {
    this._redirect = redirectUrl;
    this._onUrl = onAuthorizeUrl || ((u) => console.log(`\n[oauth] Open this URL to sign in to Swiggy:\n${u}\n`));
  }
  get redirectUrl() { return this._redirect; }
  get clientMetadata() {
    return { client_name: "Little Surprise, Big Smiles (prototype)", redirect_uris: [this._redirect],
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none",
      scope: "mcp:tools mcp:resources mcp:prompts" };
  }
  clientInformation() { return load().client; }
  saveClientInformation(client) { save({ client }); }
  tokens() { return load().tokens; }
  saveTokens(tokens) { save({ tokens, savedAt: Date.now() }); }
  redirectToAuthorization(url) { this._onUrl(url.toString()); }
  saveCodeVerifier(v) { save({ verifier: v }); }
  codeVerifier() { const v = load().verifier; if (!v) throw new Error("No PKCE verifier saved"); return v; }
  invalidateCredentials(scope) {
    const s = load();
    if (scope === "all") return fs.rmSync(STORE, { force: true });
    if (scope === "tokens") delete s.tokens; if (scope === "client") delete s.client; if (scope === "verifier") delete s.verifier;
    fs.writeFileSync(STORE, JSON.stringify(s, null, 2), { mode: 0o600 });
  }
}
