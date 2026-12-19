# Optional email sign-in and manual testnet webhooks

## Email magic-link sign-in (optional)

This is a browser-side Supabase Auth integration using PKCE, not a custom email/password implementation. It is disabled until an operator explicitly configures a Supabase project and its PUBLIC client key:

```
VITE_SUPABASE_URL=https://<your-project>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<your-publishable-or-anon-key>
```

These values are embedded in the client at build time. **Never put `service_role`, secret, wallet private key or SMTP password in Vite variables.** The app rejects Supabase secret keys and legacy JWTs with a role other than `anon`. Configure the exact application redirect URL (for example `http://localhost:5173/?kare_auth=1`, or your GitHub Pages subpath) in Supabase Auth URL settings, enable email auth, and configure an appropriate email template/sender. The user must open the link in the same browser that requested it, since PKCE stores its verifier there. A delivered email and actual provider callback have not been tested yet; no email was sent by this project during implementation. Free plan limits and default mail service restrictions apply. Use an approved dedicated project—do not change an existing unrelated project without authorization.

Email sign-in is separate from wallet ownership, wallet-signed local profile and payment orders. There is no server-backed merchant profile, row-level-security policy, wallet/account linking, merchant authentication for the existing verifier or sync implemented here. Email login does not authorize contract settlement. Sessions are in browser storage and are exposed to same-origin XSS; never use real funds without a full security review. A sign-out button clears this browser session.

## Manual testnet webhook dispatch

`server/webhook-dispatch.js` first verifies a merchant-controlled expected order using the trusted confirmed-block verifier and compares all order fields. Only on `paid` and exact match does it POST a JSON `payment.settled` event to an **operator-configured** HTTPS endpoint with `kare-signature: t=<unix>,v1=<HMAC-SHA256>`. The HMAC signs `${timestamp}.${rawBody}`. An event id is stable for chain, contract and invoice, so receivers can deduplicate retries. It contains no secret or private key.

To test with an endpoint you own, configure `KARE_WEBHOOK_URL`, `KARE_WEBHOOK_SECRET` (at least 32 random bytes), trusted RPC and optionally `KARE_RPC_TRANSPORT=curl`, then run `node scripts/send-webhook.mjs evidence/example-merchant-order.json`. The example is an old ME testnet self-payment; replace it with your independently stored order to check another invoice. Running the command sends this order's public on-chain data to your configured endpoint. Never use a customer-supplied URL or secret, and never include secrets in `VITE_` variables, source control or browser code.

Optionally set `KARE_ORDER_DIR` after first saving a merchant-controlled expected order with `scripts/save-order.mjs`; dispatch then refuses any order not matching the stored immutable fields. The manual command has no persistent queue or exactly-once guarantee. An optional single-host automatic polling worker is described below. If the HTTP request times out, the recipient may already have received it. The recipient must verify the signature against the raw body, check timestamp, atomically deduplicate the event id, and independently verify order fields and finality before acting. A reorg can invalidate an earlier paid observation. The URL checks are not a complete SSRF/DNS-rebinding defense; keep the server private, use an operator-controlled endpoint, egress restrictions and a reviewed network policy. Do not expose this prototype to public user-configurable webhooks. Automated tests mock the receiver; no external webhook has been sent in this iteration.

### Experimental automatic single-host worker

The optional polling worker checks operator-saved orders at intervals and tries delivery only after the configured confirmed-block verifier matches the order. For one merchant/destination, create a private order directory, save merchant-created orders with `KARE_ORDER_DIR=<dir> node scripts/save-order.mjs <order.json>`, and run:

```sh
KARE_ORDER_DIR=/private/kare/orders \
KARE_WEBHOOK_STATE_DIR=/private/kare/webhook-state \
KARE_WEBHOOK_URL=https://your-controlled-endpoint.example/webhook \
KARE_WEBHOOK_SECRET='<at-least-32-byte-secret>' \
KARE_RPC_TRANSPORT=curl node scripts/webhook-worker.mjs
```

This continuously scans existing records, uses the ME testnet verifier, retries failures on the next poll (default 30 seconds), and retains local acknowledgment markers. A private lock directory restricts operation to one worker per state directory; after an unclean crash, first confirm no worker is active, then manually remove `worker.lock`. One destination and secret apply to all records. Recipients must verify the HMAC over the raw body and deduplicate by event ID: an acknowledgment lost to a crash or network failure causes redelivery. This is **at least once**, not exactly once; markers are local, not replicated, and do not ensure durable storage under power failure. Files, state directory and endpoint must be operator-controlled and protected. Egress filtering is still essential; hostname checks do not prevent DNS rebinding/SSRF. No production use or multi-tenant operation. Worker and delivery tests use simulated verifier/endpoint, not a real webhook receiver. Never put real webhook secrets in Git or share them in chat.
