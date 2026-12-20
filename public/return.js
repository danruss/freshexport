(() => {
  'use strict';
  const callback = location.href;
  history.replaceState(null, '', location.pathname);
  const state = new URL(callback).searchParams.get('state');
  let done = false;
  let channel;
  const show = () => {
    document.getElementById('outcome').textContent = done
      ? 'The original tab received the response. You can close this tab.'
      : 'We couldn’t find an active connection.';
    document.getElementById('fallback').hidden = done;
  };
  const finish = (message) => {
    if (done || message?.type !== 'freshexport-ack' || message.state !== state) return;
    done = true;
    channel?.close();
    if (document.readyState !== 'loading') show();
    else document.addEventListener('DOMContentLoaded', show, { once: true });
    window.close();
  };
  document.addEventListener('DOMContentLoaded', () => setTimeout(show, 2500), { once: true });
  if (!/^[a-f0-9]{64}$/.test(state)) return;
  const message = { type: 'freshexport-callback', callback, state };
  if (typeof BroadcastChannel === 'function') {
    channel = new BroadcastChannel('freshexport-' + state);
    channel.onmessage = (event) => finish(event.data);
    channel.postMessage(message);
    setTimeout(() => channel.close(), 15000);
  }
})();
