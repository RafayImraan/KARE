# Kare Supabase testnet: project setup and first local test

The project `Kare` (`fgqruvhkzyndpmqfzoox`) has been selected by its owner. Database migrations `kare_merchant_orders`, `kare_agent_budget`, and `kare_expose_api_schemas` were applied to this project. RLS is enabled on all six Kare tables. A publishable (public) web key was created for the frontend. The Supabase Edge Function `kare-merchant` was deployed with gateway JWT verification enabled and also validates the session in its handler. It accepts local origins `http://localhost:5173` and `http://127.0.0.1:5173`; these must be updated when a real website origin is chosen.

The project uses an explicit `authenticator` role `pgrst.db_schemas` override (`public, graphql_public, kare, kare_agent`) so the two custom schemas are usable through the Data API. This override may take precedence over future dashboard schema settings; update it deliberately when changing exposed schemas. `anon` has no schema usage on Kare, authenticated users have only the merchant/order rights defined in the migration, and agent budget RPCs are service-role only. An unauthenticated API request was rejected as expected. A real authenticated user/order transaction has **not** yet been tested.

Email authentication is enabled with manual confirmation and the redirect allowlist was set to local port 5173. Default Supabase email service can be restricted to project team members and is rate-limited; mail delivery requires testing and a supported provider setup if non-team users need mail. No email has been sent by this setup.

## Run the frontend locally

From the extracted `kare` project folder with Node 20 installed:

```bash
npm ci
cp config/kare-testnet-public.env.example .env.local
npm run dev
```

On Windows PowerShell replace the copy command with:

```powershell
Copy-Item config/kare-testnet-public.env.example .env.local
```

Open exactly `http://localhost:5173/#/app` in the same browser where you open the email link. Enter an eligible project-owner/team email and request the magic link. Do not share the link, verification code, password, service-role key, wallet private key or recovery phrase in chat. With a valid email session, enter a business name and choose **Save business to account**. With an EVM wallet configured for ME testnet, create a testnet request, then separately sign **Save this request to merchant account**. The latter stores an expected order; it does not itself verify payment.

The `config` file contains only a **publishable key** and public URL/contract address. It does not contain a service-role key. Stop and check any unexpected network or transaction prompt.

## What is not running yet

The Edge Function is only the authenticated signed-order endpoint. The database-backed confirmation/webhook worker still needs a running backend host, an operator-controlled HTTPS webhook endpoint, webhook secret and server-only service credentials. There is no live webhook or automatic confirmation until that worker is configured and running. The x402 budget schema has no provisioned budget or running agent. Real email delivery, a real email session, signed-order API flow, automatic webhook and a distinct-wallet ME testnet payment remain to be verified. ME Pass, non-EVM wallet integrations, cross-chain Intents and real x402 settlement are not enabled by this Supabase setup.

## Wallet sign-in status

EVM Sign-In with Ethereum and Solana Sign-In with Solana are implemented in the frontend using Supabase Auth, with local mocked browser signature tests. In the connected project both Web3 providers are currently **disabled**; a signed disposable-wallet request to the live auth service returned `web3_provider_disabled` and did not create a session. The connector available in this conversation can read these flags but does not provide an operation to change them. Consequently `VITE_WEB3_AUTH_ENABLED=false` in the public configuration and the wallet-sign-in controls remain disabled. To activate later, enable Ethereum and Solana under Supabase Authentication → Providers → Web3, review rate limits, and set that variable to `true` in the local build environment. Then real wallet/session integration testing is required. Solana is for identity sign-in only, not checkout or payment; EVM sign-in is restricted by the app to the ME testnet genesis. A wallet sign-in is a separate account, not an automatic link to an existing email account.

The `kare-verify` Edge Function is now deployed as an authenticated, owner-scoped, **manually invoked** order verification endpoint. Its live health endpoint successfully reached ME testnet, checked chain ID 400 and the configured genesis hash, and observed a confirmed block. Local mocked tests cover matching, unpaid state, mismatched amount, wrong contract bytecode, wrong chain and ownership checks. The UI can invoke the endpoint for a saved account order. A real signed-in merchant order has not yet been tested. A confirmed result queues a stable webhook event; it does not deliver it without the separate worker.
