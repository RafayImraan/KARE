# Kare payment-link integration (testnet prototype)

The payment-link button opens an existing on-chain invoice in a separate tab. It does **not** create an invoice, verify merchant identity, embed a wallet, or confirm payment. Always verify settlement on ME testnet using the invoice contract and event; a browser redirect or closed tab is not proof of payment.

1. Host the static application at a trusted HTTPS origin (or `http://localhost:5173` for local testing).
2. Create an invoice using the merchant workspace and copy its payment link.
3. On the merchant site, load `<script src="https://YOUR-KARE-ORIGIN/kare-checkout.js"></script>` after hosting, replacing the origin with the exact URL you control. The script is served from the same site as the Kare app; if hosted under a subpath such as GitHub Pages, include that subpath (for example `/KARE/kare-checkout.js`).
4. Create an empty DOM element with ID `kare-checkout` and call:

```js
KareCheckout.mount({
  container: document.getElementById('kare-checkout'),
  expectedOrigin: 'https://YOUR-KARE-ORIGIN',
  checkoutUrl: 'THE_FULL_CHECKOUT_LINK_FOR_THIS_INVOICE',
  label: 'Pay with Kare'
});
```

The example values must be replaced with the real origin and invoice URL. `expectedOrigin` is the security boundary: set it to a known trusted origin, never derive it from untrusted checkout data. `checkoutUrl` is rejected if its origin, scheme or invoice path does not match. Style the generated `.kare-pay-button` on your merchant site. A localhost QR or localhost link only works on the device running the app.

**Limitations:** The checkout is an unaudited, same-chain testnet prototype; it does not implement cross-chain or ME Pass. Cross-chain routes, callback authentication, invoices generated from merchant backends, event indexing, authenticated callbacks, persistent merchant orders and automated fulfillment are not implemented. A separate read-only server-side verifier is available: see [payment-verifier.md](payment-verifier.md). There is deliberately no success callback. The open tab uses `noopener noreferrer`, and payment requires a compatible injected EVM wallet in that tab.
