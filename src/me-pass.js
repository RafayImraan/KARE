// Read-only, opt-in ME Pass host probe. This is not an EVM wallet provider.
// Protocol: https://mepassportal-open.mec.me/en-US/docs/article_2
export function createMePassProbe(host, { timeoutMs = 15000 } = {}) {
  const pending = new Map();
  let seq = 0;
  const previous = host.MeConnect;
  function channel() {
    if (typeof host.flutter_inappwebview?.callHandler === 'function') return p => host.flutter_inappwebview.callHandler('jsToApp', p);
    if (typeof host.webkit?.messageHandlers?.jsToApp?.postMessage === 'function') return p => host.webkit.messageHandlers.jsToApp.postMessage(p);
    for (const name of ['jsToApp', 'JSBright', 'MyKotlinObject']) {
      if (typeof host[name]?.postMessage === 'function') return p => host[name].postMessage(p);
    }
    return null;
  }
  function onMessage(raw) {
    let message = raw;
    try { if (typeof message === 'string') message = JSON.parse(message); } catch { return; }
    let params = message?.params;
    try { if (typeof params === 'string') params = JSON.parse(params); } catch { return; }
    const entry = message?.method === 'getUserInfo' && params?.methodId && pending.get(params.methodId);
    if (entry) {
      pending.delete(params.methodId); clearTimeout(entry.timer);
      if (params.result === false || params.data?.result === false) entry.reject(new Error('ME Pass declined the request.'));
      else {
        const address = params.data?.address ?? params.address;
        // Do not retain or expose token, authentication details, or other personal data.
        if (typeof address !== 'string' || !/^(?:0x[0-9a-fA-F]{40}|me1[023456789acdefghjklmnpqrstuvwxyz]{20,90})$/.test(address)) entry.reject(new Error('ME Pass did not return a valid address.'));
        else entry.resolve({ address });
      }
    } else if (typeof previous === 'function') previous.call(host, raw);
  }
  host.MeConnect = onMessage;
  return {
    available: () => Boolean(channel()),
    getAddress() {
      const send = channel();
      if (!send) return Promise.reject(new Error('ME Pass host channel not detected. Open Kare inside an approved ME Pass test environment.'));
      const methodId = `kare-${Date.now()}-${++seq}-${Math.random().toString(36).slice(2)}`;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(methodId); reject(new Error('ME Pass did not respond. Check host access and try again.')); }, timeoutMs);
        pending.set(methodId, { resolve, reject, timer });
        try {
          const result = send(JSON.stringify({method:'getUserInfo', params:{method:'getUserInfo', methodId}}));
          if (result && typeof result.then === 'function') result.catch(() => { if (pending.delete(methodId)) { clearTimeout(timer); reject(new Error('ME Pass host request failed.')); } });
        } catch { pending.delete(methodId); clearTimeout(timer); reject(new Error('ME Pass host request failed.')); }
      });
    },
    dispose() {
      if (host.MeConnect === onMessage) host.MeConnect = previous;
      for (const entry of pending.values()) { clearTimeout(entry.timer); entry.reject(new Error('ME Pass request cancelled.')); }
      pending.clear();
    }
  };
}
