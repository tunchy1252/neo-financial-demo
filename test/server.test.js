const assert = require("node:assert/strict");
const { once } = require("node:events");
const test = require("node:test");
const { createServer } = require("../server");

async function startServer(options) {
  const server = createServer(options);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  return {
    server,
    origin: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    })
  };
}

test("health and static pages are served without a provider configuration", async (t) => {
  const app = await startServer({ env: { NODE_ENV: "test" } });
  t.after(app.close);

  const health = await fetch(`${app.origin}/healthz`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });

  const page = await fetch(app.origin);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Account overview/);

  const signInPage = await fetch(`${app.origin}/signin`);
  assert.equal(signInPage.status, 200);
  assert.match(await signInPage.text(), /Sign in/);

  const accounts = await fetch(`${app.origin}/api/accounts`);
  assert.deepEqual(await accounts.json(), { connected: false, configured: false });
});

test("authorization uses state, read-only scopes, and an HttpOnly session cookie", async (t) => {
  const env = {
    NODE_ENV: "test",
    TRUELAYER_CLIENT_ID: "client-id",
    TRUELAYER_CLIENT_SECRET: "server-only-secret",
    TRUELAYER_REDIRECT_URI: "http://localhost:3000/auth/truelayer/callback"
  };
  const app = await startServer({ env });
  t.after(app.close);

  const response = await fetch(`${app.origin}/auth/truelayer`, { redirect: "manual" });
  const redirectUrl = new URL(response.headers.get("location"));
  const cookie = response.headers.get("set-cookie");
  assert.equal(redirectUrl.origin, "https://auth.truelayer.com");
  assert.equal(redirectUrl.searchParams.get("response_type"), "code");
  assert.equal(redirectUrl.searchParams.get("scope"), "info accounts balance offline_access");
  assert.ok(redirectUrl.searchParams.get("state"));
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.equal(redirectUrl.searchParams.has("client_secret"), false);
});

test("callback rejects a mismatched OAuth state without exchanging the code", async (t) => {
  const env = {
    NODE_ENV: "test",
    TRUELAYER_CLIENT_ID: "client-id",
    TRUELAYER_CLIENT_SECRET: "server-only-secret",
    TRUELAYER_REDIRECT_URI: "http://localhost:3000/auth/truelayer/callback"
  };
  let fetchCalls = 0;
  const app = await startServer({
    env,
    fetcher: async () => {
      fetchCalls += 1;
      throw new Error("should not be called");
    }
  });
  t.after(app.close);

  const start = await fetch(`${app.origin}/auth/truelayer`, { redirect: "manual" });
  const cookie = start.headers.get("set-cookie").split(";")[0];
  const callback = await fetch(
    `${app.origin}/auth/truelayer/callback?code=secret-code&state=wrong`,
    { headers: { Cookie: cookie }, redirect: "manual" }
  );
  assert.equal(callback.headers.get("location"), "/?link=failed");
  assert.equal(fetchCalls, 0);
});

test("callback exchanges codes server-side and exposes only account summaries", async (t) => {
  const env = {
    NODE_ENV: "test",
    TRUELAYER_CLIENT_ID: "client-id",
    TRUELAYER_CLIENT_SECRET: "server-only-secret",
    TRUELAYER_REDIRECT_URI: "http://localhost:3000/auth/truelayer/callback"
  };
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith("/connect/token")) {
      return Response.json({ access_token: "private-access-token", refresh_token: "private-refresh-token", expires_in: 3600 });
    }
    if (String(url).endsWith("/data/v1/accounts")) {
      return Response.json({ results: [{ account_id: "provider-account-id", display_name: "Current account" }] });
    }
    if (String(url).endsWith("/provider-account-id/balance")) {
      return Response.json({ results: [{ currency: "GBP", current: 125.5 }] });
    }
    throw new Error("Unexpected provider endpoint");
  };
  const app = await startServer({ env, fetcher });
  t.after(app.close);

  const start = await fetch(`${app.origin}/auth/truelayer`, { redirect: "manual" });
  const state = new URL(start.headers.get("location")).searchParams.get("state");
  const pendingCookie = start.headers.get("set-cookie").split(";")[0];
  const callback = await fetch(
    `${app.origin}/auth/truelayer/callback?code=one-time-code&state=${state}`,
    { headers: { Cookie: pendingCookie }, redirect: "manual" }
  );
  assert.equal(callback.headers.get("location"), "/?link=connected");
  const connectedCookie = callback.headers.get("set-cookie").split(";")[0];

  const accountsResponse = await fetch(`${app.origin}/api/accounts`, {
    headers: { Cookie: connectedCookie }
  });
  const accountBody = await accountsResponse.json();
  assert.deepEqual(accountBody, {
    connected: true,
    accounts: [{ name: "Current account", currency: "GBP", balance: 125.5 }]
  });
  assert.equal(JSON.stringify(calls).includes("private-access-token"), true);
  assert.equal(JSON.stringify(accountBody).includes("private-access-token"), false);
  assert.equal(JSON.stringify(accountBody).includes("provider-account-id"), false);
});
