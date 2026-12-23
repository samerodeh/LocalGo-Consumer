// LocalGO restaurant tablet. Plain JavaScript served by the backend: no build
// step, works in any tablet browser and can be added to the home screen.
(() => {
  'use strict';
  const POLL_MS = 5000;
  const root = document.getElementById('app');
  const state = {
    config: null, session: null, restaurants: [], merchant: null, orders: [], menu: null,
    tab: 'orders', sheet: null, offline: false, error: '', busy: false, soundOn: false, pausedUntil: null,
  };
  let audio = null;
  let wakeLock = null;

  // Order and customer text is always set as text, never as HTML.
  function h(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
    return node;
  }

  const store = {
    get() { try { return JSON.parse(localStorage.getItem('localgo-restaurant')); } catch { return null; } },
    set(v) { try { v ? localStorage.setItem('localgo-restaurant', JSON.stringify(v)) : localStorage.removeItem('localgo-restaurant'); } catch { /* private mode */ } },
  };

  async function token(grant, body) {
    const res = await fetch(`${state.config.supabaseUrl}/auth/v1/token?grant_type=${grant}`, {
      method: 'POST', headers: { apikey: state.config.supabaseKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Object.assign(new Error('Wrong email or password.'), { status: res.status });
    const data = await res.json();
    state.session = { access: data.access_token, refresh: data.refresh_token, expires: Date.now() + data.expires_in * 1000 };
    store.set(state.session);
  }

  async function api(path, method = 'GET', body) {
    if (state.session.expires - Date.now() < 60000) {
      try { await token('refresh_token', { refresh_token: state.session.refresh }); }
      catch (err) { if (err.status === 400 || err.status === 401) signOut(); throw err; }
    }
    const res = await fetch(`../v1/restaurant/${path}`, {
      method, headers: { Authorization: `Bearer ${state.session.access}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) { signOut(); throw new Error('Please sign in again.'); }
    if (!res.ok) {
      const detail = await res.json().then((j) => j.detail).catch(() => null);
      throw new Error(typeof detail === 'string' ? detail : 'That did not work. Try again.');
    }
    return res.json();
  }

  function signOut() {
    state.session = null; state.merchant = null; state.orders = []; state.sheet = null; store.set(null); render();
  }

  // ---- alert sound -------------------------------------------------------
  function beep() {
    if (!audio || audio.state !== 'running') return;
    [0, 0.25, 0.5].forEach((at) => {
      const osc = audio.createOscillator(); const gain = audio.createGain();
      osc.frequency.value = 988; gain.gain.value = 0.35;
      osc.connect(gain).connect(audio.destination);
      osc.start(audio.currentTime + at); osc.stop(audio.currentTime + at + 0.17);
    });
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  }

  async function keepAwake() {
    try { wakeLock = await navigator.wakeLock.request('screen'); } catch { /* unsupported */ }
  }

  async function startSound() {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    await audio.resume();
    state.soundOn = true; beep(); keepAwake(); render();
  }

  // Rings until somebody taps the order.
  const seen = new Set();
  setInterval(() => {
    if (state.orders.some((o) => o.status === 'new' && !seen.has(o.id))) beep();
  }, 3000);

  // ---- data ----------------------------------------------------------------
  async function refresh() {
    if (!state.session || !state.merchant) return;
    try {
      const data = await api(`${state.merchant.id}/orders`);
      state.orders = data.orders; state.pausedUntil = data.restaurant.paused_until; state.offline = false;
    } catch { state.offline = true; }
    // An open dialog is left alone so it does not jump while someone is tapping.
    if (!state.sheet) render();
  }

  async function start() {
    const { restaurants } = await api('me');
    state.restaurants = restaurants;
    state.merchant = restaurants.length === 1 ? restaurants[0] : null;
    render();
    await refresh();
  }

  async function act(fn) {
    if (state.busy) return;
    state.busy = true; state.error = ''; render();
    try { await fn(); state.sheet = null; }
    catch (err) { state.error = err.message; }
    state.busy = false;
    await refresh(); render();
  }

  const orderPath = (order, action) => `${state.merchant.id}/orders/${order.id}/${action}`;

  // ---- screens -------------------------------------------------------------
  const minutesAgo = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));

  function signInScreen() {
    const email = h('input', { type: 'email', placeholder: 'Email', autocomplete: 'username', required: true, 'aria-label': 'Email' });
    const password = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password', required: true, 'aria-label': 'Password' });
    return h('form', { class: 'center', onsubmit: async (e) => {
      e.preventDefault(); state.error = '';
      try { await token('password', { email: email.value.trim(), password: password.value }); await start(); }
      catch (err) { state.error = err.message; render(); }
    } },
    h('h1', null, 'LocalGO Restaurant'), h('p', { class: 'muted' }, 'Sign in with the account LocalGO gave your restaurant.'),
    email, password, state.error && h('p', { class: 'error', role: 'alert' }, state.error),
    h('button', { class: 'primary', type: 'submit' }, 'Sign in'));
  }

  function chooseScreen() {
    return h('div', { class: 'center' },
      h('h1', null, state.restaurants.length ? 'Choose your restaurant' : 'No restaurant on this account'),
      state.restaurants.map((r) => h('button', { onclick: () => { state.merchant = r; refresh(); render(); } }, r.name)),
      h('button', { onclick: signOut }, 'Sign out'));
  }

  function card(order) {
    const isNew = order.status === 'new';
    const waiting = order.status === 'awaiting_customer';
    return h('article', { class: `card${isNew ? ' new' : ''}`, onclick: () => seen.add(order.id) },
      h('div', { class: 'row' }, h('span', { class: 'num' }, order.number), h('span', { class: 'muted' }, order.customer)),
      h('p', { class: 'muted' },
        isNew ? `Waiting ${minutesAgo(order.since)} min`
          : waiting ? 'Asking the customer about a missing item'
            : order.status === 'processing' ? 'Updating…'
              : order.status === 'cancelled' ? (order.cancelReason || 'Cancelled')
                : `${order.status === 'ready' ? 'Ready' : `Cooking, ${order.prepMinutes} min`} · ${order.driver ? `driver: ${order.driver.replace('_', ' ')}` : 'no driver yet'}`),
      h('ul', { class: 'lines' }, order.lines.map((line) =>
        h('li', { class: order.unavailable.includes(line.id) && waiting ? 'gone' : null }, line.label))),
      isNew && h('div', { class: 'actions' },
        h('button', { class: 'primary', onclick: () => { state.sheet = { type: 'accept', order, minutes: 20 }; render(); } }, 'Accept'),
        h('button', { onclick: () => { state.sheet = { type: 'missing', order, minutes: 20, ids: new Set() }; render(); } }, 'Item unavailable'),
        h('button', { class: 'danger', onclick: () => { state.sheet = { type: 'reject', order }; render(); } }, 'Reject')),
      order.status === 'preparing' && h('div', { class: 'actions' },
        h('button', { class: 'green', disabled: state.busy, onclick: () => act(() => api(orderPath(order, 'ready'), 'POST')) }, 'Food is ready')));
  }

  function board() {
    const withDriver = (o) => o.driver && o.driver !== 'accepted';
    const columns = [
      ['New', state.orders.filter((o) => ['new', 'awaiting_customer', 'processing'].includes(o.status))],
      ['Preparing', state.orders.filter((o) => o.status === 'preparing' && !withDriver(o))],
      ['Ready', state.orders.filter((o) => o.status === 'ready' && !withDriver(o))],
    ];
    return h('main', { class: 'board' }, columns.map(([title, list]) =>
      h('section', { class: 'col' }, h('h2', null, `${title} (${list.length})`),
        list.length ? list.map(card) : h('div', { class: 'empty' }, 'Nothing here'))));
  }

  function history() {
    const past = state.orders.filter((o) => o.status === 'cancelled' || (o.driver && o.driver !== 'accepted')).reverse();
    return h('main', { class: 'list' }, h('h2', null, 'Last 24 hours'),
      past.length ? past.map((o) => h('div', { class: 'item' },
        h('strong', null, o.number), h('span', null, o.lines.map((l) => l.label).join(', ')),
        h('em', { class: 'muted' }, o.status === 'cancelled' ? (o.cancelReason || 'Cancelled') : o.driver.replace('_', ' '))))
        : h('div', { class: 'empty' }, 'No finished orders yet'));
  }

  async function loadMenu() {
    try { state.menu = (await api(`${state.merchant.id}/menu`)).items; }
    catch (err) { state.error = err.message; }
    render();
  }

  function menu() {
    if (!state.menu) return h('main', { class: 'list' }, 'Loading menu…');
    const set = (item, value) => act(async () => {
      await api(`${state.merchant.id}/sold-out`, 'PUT', { item_id: item.id, state: value });
      await loadMenu();
    });
    return h('main', { class: 'list' }, state.menu.map((item) =>
      h('div', { class: `item${item.soldOut ? ' out' : ''}` },
        h('span', null, item.name, item.soldOut ? ' (sold out)' : ''),
        item.soldOut ? h('button', { class: 'green', onclick: () => set(item, 'available') }, 'Back in stock')
          : [h('button', { onclick: () => set(item, 'today') }, 'Sold out today'),
            h('button', { onclick: () => set(item, 'until_further_notice') }, 'Until I say')])));
  }

  function sheet() {
    const s = state.sheet;
    if (!s) return null;
    const close = () => { state.sheet = null; state.error = ''; render(); };
    const times = () => h('div', { class: 'times' }, [10, 15, 20, 30, 45].map((m) =>
      h('button', { class: s.minutes === m ? 'on' : null, onclick: () => { s.minutes = m; render(); } }, `${m} min`)));
    let body;
    if (s.type === 'accept') {
      body = [h('h2', null, `Accept ${s.order.number}`), h('p', null, 'How long until it is ready?'), times(),
        h('button', { class: 'primary', disabled: state.busy,
          onclick: () => act(() => api(orderPath(s.order, 'accept'), 'POST', { prep_minutes: s.minutes })) }, 'Accept order')];
    } else if (s.type === 'missing') {
      body = [h('h2', null, `What is unavailable on ${s.order.number}?`),
        s.order.lines.map((line) => h('label', { class: 'pick' },
          h('input', { type: 'checkbox', checked: s.ids.has(line.id),
            onchange: (e) => { e.target.checked ? s.ids.add(line.id) : s.ids.delete(line.id); render(); } }),
          line.label)),
        h('p', { class: 'muted' }, 'Ticked items are marked sold out for today. The customer chooses to continue or cancel.'),
        h('p', null, 'Time to make the rest'), times(),
        h('button', { class: 'primary', disabled: state.busy || !s.ids.size,
          onclick: () => act(() => api(orderPath(s.order, 'unavailable'), 'POST', { item_ids: [...s.ids], prep_minutes: s.minutes })) },
        s.ids.size === s.order.lines.length ? 'Nothing is available: cancel order' : 'Ask the customer')];
    } else if (s.type === 'reject') {
      body = [h('h2', null, `Reject ${s.order.number}?`), h('p', null, 'The customer is not charged.'),
        [['busy', 'We are too busy'], ['closed', 'We are closed'], ['other', 'Another reason']].map(([reason, label]) =>
          h('button', { class: 'danger', disabled: state.busy,
            onclick: () => act(() => api(orderPath(s.order, 'reject'), 'POST', { reason })) }, label))];
    } else {
      body = [h('h2', null, 'Pause new orders'), [15, 30, 60].map((m) =>
        h('button', { onclick: () => act(() => api(`${state.merchant.id}/pause`, 'PUT', { minutes: m })) }, `Pause ${m} minutes`)),
      h('button', { onclick: () => act(() => api(`${state.merchant.id}/pause`, 'PUT', { minutes: 720 })) }, 'Pause for the rest of the day')];
    }
    return h('div', { class: 'sheet' }, h('div', { role: 'dialog', 'aria-modal': 'true' }, body,
      state.error && h('p', { class: 'error', role: 'alert' }, state.error),
      h('button', { onclick: close }, 'Back')));
  }

  function render() {
    if (!state.config) return;
    if (!state.session) return root.replaceChildren(signInScreen());
    if (!state.merchant) return root.replaceChildren(chooseScreen());
    const paused = state.pausedUntil && new Date(state.pausedUntil) > new Date();
    const tab = (id, label) => h('button', { class: state.tab === id ? 'on' : null, onclick: () => {
      state.tab = id; state.error = ''; if (id === 'menu') { state.menu = null; loadMenu(); } render();
    } }, label);
    const scroll = window.scrollY;
    root.replaceChildren(...[
      h('header', null, h('h1', null, state.merchant.name), tab('orders', 'Orders'), tab('menu', 'Sold out'), tab('history', 'History'),
        paused ? h('button', { class: 'on', onclick: () => act(() => api(`${state.merchant.id}/pause`, 'PUT', { minutes: null })) }, 'Resume orders')
          : h('button', { onclick: () => { state.sheet = { type: 'pause' }; render(); } }, 'Pause'),
        h('button', { onclick: signOut }, 'Sign out')),
      !state.soundOn && h('div', { class: 'banner warn' }, h('button', { class: 'primary', onclick: startSound }, 'Turn on order sound')),
      state.offline && h('div', { class: 'banner bad', role: 'alert' }, 'No connection. New orders are not showing. Check the Wi-Fi.'),
      paused && h('div', { class: 'banner warn' }, 'Paused. Customers cannot place new orders.'),
      !state.merchant.uses_tablet && h('div', { class: 'banner warn' }, 'Tablet ordering is not switched on for this restaurant yet.'),
      state.error && !state.sheet && h('div', { class: 'banner bad', role: 'alert' }, state.error),
      state.tab === 'menu' ? menu() : state.tab === 'history' ? history() : board(),
      sheet(),
    ].filter(Boolean));
    window.scrollTo(0, scroll);
  }

  setInterval(refresh, POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (state.soundOn) { audio.resume(); keepAwake(); }
    refresh();
  });

  (async () => {
    try {
      state.config = await (await fetch('../v1/restaurant/config')).json();
    } catch {
      root.textContent = 'LocalGO is not reachable. Check the Wi-Fi and reload.';
      return;
    }
    state.session = store.get();
    if (state.session) { try { await start(); return; } catch { /* fall through to sign in */ } }
    render();
  })();
})();
