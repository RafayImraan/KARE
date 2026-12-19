/* Kare payment-link button. Opens a checkout; it does not confirm payment. */
(function (global) {
  'use strict';
  function validate(url, expectedOrigin) {
    if (typeof expectedOrigin !== 'string' || !expectedOrigin) throw new Error('A trusted Kare origin is required.');
    var origin = new URL(expectedOrigin);
    if (origin.origin !== expectedOrigin || (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && (origin.hostname === 'localhost' || origin.hostname === '127.0.0.1')))) throw new Error('Expected origin must be HTTPS or localhost.');
    var parsed = new URL(url);
    if (parsed.origin !== origin.origin || parsed.username || parsed.password) throw new Error('Checkout link does not match the trusted origin.');
    if (!/^#\/pay\/0x[0-9a-fA-F]{40}\/0x[0-9a-fA-F]{64}$/.test(parsed.hash)) throw new Error('Invalid Kare checkout link.');
    return parsed.href;
  }
  function mount(options) {
    if (!options || !options.container || typeof options.container.appendChild !== 'function') throw new Error('A DOM container is required.');
    var href = validate(options.checkoutUrl, options.expectedOrigin);
    var link = document.createElement('a');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.className = 'kare-pay-button';
    link.textContent = options.label || 'Pay with Kare';
    link.setAttribute('aria-label', 'Open Kare payment checkout in a new tab');
    options.container.appendChild(link);
    return link;
  }
  global.KareCheckout = Object.freeze({validateCheckoutUrl: validate, mount: mount});
})(globalThis);
