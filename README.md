# NEO Financial

The site is a live account dashboard backed by PostgreSQL authentication and optional read-only TrueLayer bank connections.

## Configure live authentication

Use Node.js 20 or newer and a PostgreSQL database:

```sh
npm install
```

Set `DATABASE_URL` to the PostgreSQL connection string. Optionally set `OWNER_EMAIL` and `OWNER_USERNAME`, then create the owner account:

```sh
npm run setup:owner
```

The command creates a cryptographically random password and prints the owner credentials once. PostgreSQL stores only a salted `scrypt` password hash. Save the generated password securely; it cannot be recovered.

Start the application with:

```sh
npm start
```

## Configure TrueLayer

Set `TRUELAYER_CLIENT_ID`, `TRUELAYER_CLIENT_SECRET`, and `TRUELAYER_REDIRECT_URI`. The redirect URI must end in `/auth/truelayer/callback` and match the URI registered with TrueLayer. Keep the client secret on the server.

## Deploy on Render

Create the web service and PostgreSQL database from `render.yaml`, or provision PostgreSQL separately. Set `DATABASE_URL` and the TrueLayer variables in the service environment. Run `npm run setup:owner` once with those variables available, then deploy the web service. OAuth tokens and linked account details remain server-side and are cleared on disconnect, expiry, or server restart.
