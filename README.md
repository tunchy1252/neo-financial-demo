# NEO Financial

The site is served by a small Node.js backend so the TrueLayer OAuth callback and provider credentials are kept off the browser. The integration requests read-only account and balance access; it does not request transaction history or support payments.

## Run locally

Use Node.js 20 or newer:

```sh
npm start
```

Without TrueLayer settings, the educational site still loads, but account linking is unavailable. To test a connection, configure a TrueLayer application and set `TRUELAYER_CLIENT_ID`, `TRUELAYER_CLIENT_SECRET`, and `TRUELAYER_REDIRECT_URI`. The redirect URI must end in `/auth/truelayer/callback` and match the URI registered with TrueLayer. Keep the client secret on the server; never add it to frontend code or commit it.

## Deploy on Render

Create the web service from this repository using `render.yaml`. Set the three `TRUELAYER_*` environment variables in the Render dashboard. Register the exact HTTPS callback URL for the service in the TrueLayer application settings before enabling account linking. Use production credentials only after TrueLayer has approved the application for production access.

OAuth tokens and linked account details are held in server memory for the browser session and are discarded on disconnect, expiry, server restart, or instance replacement. This starter does not provide durable user accounts or persistent token storage. Before using it with customers, complete a privacy and regulatory review, add the required user authentication and consent-management process, and select an appropriate persistent encrypted storage design if connections must survive restarts.
