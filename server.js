const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { Pool } = require("pg");

const ROOT = __dirname;
const SESSION_COOKIE = "__Host-neo_session";
const SESSION_COOKIE_LOCAL = "neo_session";
const SESSION_TTL_MS = 60 * 60 * 1000;
const AUTHORIZATION_ENDPOINT = "https://auth.truelayer.com/";
const TOKEN_ENDPOINT = "https://auth.truelayer.com/connect/token";
const API_ORIGIN = "https://api.truelayer.com";
const STATIC_FILES = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/signin", ["signin.html", "text/html; charset=utf-8"]],
  ["/signin.html", ["signin.html", "text/html; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/signin.js", ["signin.js", "text/javascript; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/signin.css", ["signin.css", "text/css; charset=utf-8"]]
]);
const sessions = new Map();

function randomToken() {
  return crypto.randomBytes(32).toString("base64url");
}

function cookieName(production) {
  return production ? SESSION_COOKIE : SESSION_COOKIE_LOCAL;
}

function sessionCookie(value, production, maxAge = SESSION_TTL_MS / 1000) {
  return `${cookieName(production)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${production ? "; Secure" : ""}`;
}

function getCookie(request, name) {
  const cookies = request.headers.cookie || "";
  for (const item of cookies.split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    if (item.slice(0, separator).trim() === name) {
      return item.slice(separator + 1).trim();
    }
  }
  return "";
}

function send(response, status, body, headers = {}) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    ...headers
  });
  response.end(JSON.stringify(body));
}

function redirect(response, location, headers = {}) {
  response.writeHead(303, {
    "Cache-Control": "no-store",
    "Location": location,
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    ...headers
  });
  response.end();
}

function isConfigured(env) {
  return Boolean(env.TRUELAYER_CLIENT_ID && env.TRUELAYER_CLIENT_SECRET && env.TRUELAYER_REDIRECT_URI);
}

function validRedirectUri(value, production) {
  try {
    const url = new URL(value);
    return url.pathname === "/auth/truelayer/callback"
      && !url.search
      && !url.hash
      && !url.username
      && !url.password
      && (production ? url.protocol === "https:" : ["http:", "https:"].includes(url.protocol));
  } catch {
    return false;
  }

  function verifyPassword(password, encodedHash) {
    const [algorithm, salt, hash] = encodedHash.split("$");
    if (algorithm !== "scrypt" || !salt || !hash) return false;
    const actual = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, "base64");
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  }
}

async function providerFetch(fetcher, url, options) {
  let response;
  try {
    response = await fetcher(url, { ...options, signal: AbortSignal.timeout(10000) });
  } catch {
    throw new Error("The account provider could not be reached.");
  }
  if (!response.ok) throw new Error("The account provider rejected the request.");
  return response.json();
}

async function exchangeCode(fetcher, env, code) {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: env.TRUELAYER_CLIENT_ID,
    client_secret: env.TRUELAYER_CLIENT_SECRET,
    redirect_uri: env.TRUELAYER_REDIRECT_URI,
    code
  });
  const tokens = await providerFetch(fetcher, TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });
  if (!tokens.access_token || !Number.isFinite(Number(tokens.expires_in))) {
    throw new Error("The account provider returned an invalid token response.");
  }
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || "",
    expiresAt: Date.now() + Number(tokens.expires_in) * 1000
  };
}

async function refreshTokens(fetcher, env, session) {
  if (!session.refreshToken) throw new Error("The account connection has expired.");
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: env.TRUELAYER_CLIENT_ID,
    client_secret: env.TRUELAYER_CLIENT_SECRET,
    refresh_token: session.refreshToken
  });
  const tokens = await providerFetch(fetcher, TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });
  if (!tokens.access_token || !Number.isFinite(Number(tokens.expires_in))) {
    throw new Error("The account provider returned an invalid token response.");
  }
  session.accessToken = tokens.access_token;
  session.refreshToken = tokens.refresh_token || session.refreshToken;
  session.expiresAt = Date.now() + Number(tokens.expires_in) * 1000;
}

async function getAccountSummaries(fetcher, session) {
  const accountData = await providerFetch(fetcher, `${API_ORIGIN}/data/v1/accounts`, {
    headers: { Authorization: `Bearer ${session.accessToken}` }
  });
  const accounts = Array.isArray(accountData.results) ? accountData.results.slice(0, 20) : [];
  return Promise.all(accounts.map(async (account) => {
    const balanceData = await providerFetch(
      fetcher,
      `${API_ORIGIN}/data/v1/accounts/${encodeURIComponent(account.account_id)}/balance`,
      { headers: { Authorization: `Bearer ${session.accessToken}` } }
    );
    const balance = Array.isArray(balanceData.results) ? balanceData.results[0] : null;
    return {
      name: typeof account.display_name === "string" ? account.display_name : "Bank account",
      currency: typeof balance?.currency === "string" ? balance.currency : "GBP",
      balance: Number.isFinite(Number(balance?.current)) ? Number(balance.current) : null
    };
  }));
}

function createServer({ env = process.env, fetcher = globalThis.fetch } = {}) {
  const production = env.NODE_ENV === "production";
  const authPool = env.DATABASE_URL ? new Pool({
    connectionString: env.DATABASE_URL,
    ssl: production ? { rejectUnauthorized: false } : false
  }) : null;
  const authCookieName = production ? "__Host-neo_auth" : "neo_auth";

  return http.createServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    const name = cookieName(production);
    const sessionId = getCookie(request, name);
    let session = sessions.get(sessionId);
    if (session && Date.now() - session.lastSeen > SESSION_TTL_MS) {
      sessions.delete(sessionId);
      session = undefined;
    }
    if (session) session.lastSeen = Date.now();

    if (url.pathname === "/healthz" && request.method === "GET") {
      return send(response, 200, { ok: true });
    }

    if (url.pathname === "/api/auth/login" && request.method === "POST") {
      if (!authPool) {
        return send(response, 503, { error: "Database authentication is not configured." });
      }
      try {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        const identity = typeof body.identity === "string" ? body.identity.trim().toLowerCase() : "";
        const password = typeof body.password === "string" ? body.password : "";
        if (!identity || password.length < 8) {
          return send(response, 400, { error: "Enter a username or email and your password." });
        }
        const result = await authPool.query(
          "SELECT id, password_hash FROM users WHERE lower(email) = $1 OR lower(username) = $1 LIMIT 1",
          [identity]
        );
        const user = result.rows[0];
        if (!user || !verifyPassword(password, user.password_hash)) {
          return send(response, 401, { error: "The username or password is incorrect." });
        }
        const authSessionId = randomToken();
        await authPool.query(
          "INSERT INTO auth_sessions (id, user_id, expires_at) VALUES ($1, $2, NOW() + INTERVAL '12 hours')",
          [authSessionId, user.id]
        );
        return send(response, 200, { authenticated: true }, {
          "Set-Cookie": `${authCookieName}=${authSessionId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200${production ? "; Secure" : ""}`
        });
      } catch (error) {
        return send(response, 500, { error: "Sign-in is temporarily unavailable." });
      }
    }

    if (url.pathname === "/api/auth/logout" && request.method === "POST") {
      const authSessionId = getCookie(request, authCookieName);
      if (authPool && authSessionId) await authPool.query("DELETE FROM auth_sessions WHERE id = $1", [authSessionId]);
      return send(response, 200, { authenticated: false }, {
        "Set-Cookie": `${authCookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${production ? "; Secure" : ""}`
      });
    }

    if (url.pathname === "/api/auth/me" && request.method === "GET") {
      const authSessionId = getCookie(request, authCookieName);
      if (!authPool || !authSessionId) return send(response, 401, { authenticated: false });
      try {
        const result = await authPool.query(
          `SELECT u.id, u.email, u.username
           FROM auth_sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.id = $1 AND s.expires_at > NOW()
           LIMIT 1`,
          [authSessionId]
        );
        if (!result.rows[0]) return send(response, 401, { authenticated: false });
        return send(response, 200, { authenticated: true, user: result.rows[0] });
      } catch {
        return send(response, 503, { authenticated: false, error: "Authentication service unavailable." });
      }
    }

    if (url.pathname === "/auth/truelayer" && request.method === "GET") {
      if (!isConfigured(env) || !validRedirectUri(env.TRUELAYER_REDIRECT_URI, production)) {
        return redirect(response, "/?link=not-configured");
      }
      const state = randomToken();
      const id = sessionId || randomToken();
      const pendingSession = session || { lastSeen: Date.now() };
      pendingSession.state = state;
      pendingSession.lastSeen = Date.now();
      sessions.set(id, pendingSession);
      const authorizationUrl = new URL(AUTHORIZATION_ENDPOINT);
      authorizationUrl.search = new URLSearchParams({
        response_type: "code",
        client_id: env.TRUELAYER_CLIENT_ID,
        scope: "info accounts balance offline_access",
        redirect_uri: env.TRUELAYER_REDIRECT_URI,
        state
      }).toString();
      return redirect(response, authorizationUrl.toString(), {
        "Set-Cookie": sessionCookie(id, production)
      });
    }

    if (url.pathname === "/auth/truelayer/callback" && request.method === "GET") {
      const providerState = url.searchParams.get("state") || "";
      const returnedState = session?.state || "";
      const providerStateBytes = Buffer.from(providerState);
      const returnedStateBytes = Buffer.from(returnedState);
      if (!session || !returnedState || providerStateBytes.length !== returnedStateBytes.length
        || !crypto.timingSafeEqual(providerStateBytes, returnedStateBytes)) {
        return redirect(response, "/?link=failed");
      }
      delete session.state;
      if (url.searchParams.has("error")) return redirect(response, "/?link=cancelled");
      const code = url.searchParams.get("code");
      if (!code || !isConfigured(env) || !validRedirectUri(env.TRUELAYER_REDIRECT_URI, production)) {
        return redirect(response, "/?link=failed");
      }
      try {
        const tokens = await exchangeCode(fetcher, env, code);
        const authenticatedSessionId = randomToken();
        sessions.delete(sessionId);
        sessions.set(authenticatedSessionId, {
          ...tokens,
          lastSeen: Date.now()
        });
        return redirect(response, "/?link=connected", {
          "Set-Cookie": sessionCookie(authenticatedSessionId, production)
        });
      } catch {
        sessions.delete(sessionId);
        return redirect(response, "/?link=failed", {
          "Set-Cookie": sessionCookie("", production, 0)
        });
      }
    }

    if (url.pathname === "/api/accounts" && request.method === "GET") {
      if (!session?.accessToken) {
        return send(response, 200, { connected: false, configured: isConfigured(env) });
      }
      try {
        if (Date.now() >= session.expiresAt - 30000) await refreshTokens(fetcher, env, session);
        const accounts = await getAccountSummaries(fetcher, session);
        return send(response, 200, { connected: true, accounts });
      } catch {
        return send(response, 502, {
          error: "Account details are temporarily unavailable.",
          configured: isConfigured(env),
          connected: true
        });
      }
    }

    if (url.pathname === "/api/disconnect" && request.method === "POST") {
      if (sessionId) sessions.delete(sessionId);
      return send(response, 200, { disconnected: true }, {
        "Set-Cookie": sessionCookie("", production, 0)
      });
    }

    if (request.method === "GET" && STATIC_FILES.has(url.pathname)) {
      const [file, contentType] = STATIC_FILES.get(url.pathname);
      try {
        const contents = await fs.readFile(path.join(ROOT, file));
        response.writeHead(200, {
          "Cache-Control": "no-cache",
          "Content-Type": contentType,
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff"
        });
        return response.end(contents);
      } catch {
        return send(response, 500, { error: "The page could not be loaded." });
      }
    }

    return send(response, 404, { error: "Not found." });
  });
}

const cleanupTimer = setInterval(() => {
  const cutoff = Date.now() - SESSION_TTL_MS;
  for (const [id, session] of sessions) {
    if (session.lastSeen < cutoff) sessions.delete(id);
  }
}, 10 * 60 * 1000);
cleanupTimer.unref();

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const server = createServer();
  server.listen(port, "0.0.0.0", () => {
    console.log(`NEO server listening on port ${port}`);
  });
}

module.exports = { createServer };
