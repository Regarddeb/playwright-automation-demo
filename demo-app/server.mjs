// A tiny, dependency-free "back office" app that the automation targets.
//
// It exists so the suite is hermetic: anyone can clone the repo and run every
// test offline, in CI, without depending on a third-party site being up.
// It deliberately behaves like a real internal tool:
//   - cookie sessions that expire
//   - a table that loads asynchronously (no fixed sleeps allowed!)
//   - pagination
//   - a JSON API protected by a bearer token
//   - an "upstream feed" endpoint that can be made flaky on demand
//
// Test hooks under /__test/* let the suite inject failures and reset data.
// They are enabled only when DEMO_TEST_HOOKS is not "0".

import http from 'node:http';
import { randomUUID } from 'node:crypto';

const PORT = Number(process.env.DEMO_PORT ?? 4173);
const API_TOKEN = process.env.API_TOKEN ?? 'demo-api-token';
const SESSION_TTL_MS = Number(process.env.SESSION_TTL_SECONDS ?? 1800) * 1000;
const TEST_HOOKS = process.env.DEMO_TEST_HOOKS !== '0';
const PAGE_SIZE = 5;

const USERS = {
  'ops.user': 'demo-pass-123',
  'auditor.user': 'demo-pass-456',
};

const SEED = [
  ['SKU-001', 'Laptop 14-inch', 'IT Equipment', 12],
  ['SKU-002', 'Office Chair', 'Furniture', 30],
  ['SKU-003', 'Label Printer', 'IT Equipment', 4],
  ['SKU-004', 'Filing Cabinet', 'Furniture', 9],
  ['SKU-005', 'Projector', 'IT Equipment', 3],
  ['SKU-006', 'Whiteboard', 'Office Supplies', 15],
  ['SKU-007', 'Barcode Scanner', 'IT Equipment', 7],
  ['SKU-008', 'Standing Desk', 'Furniture', 6],
  ['SKU-009', 'Paper Shredder', 'Office Supplies', 5],
  ['SKU-010', 'UPS Battery', 'IT Equipment', 11],
  ['SKU-011', 'Bookshelf', 'Furniture', 8],
  ['SKU-012', 'Desk Lamp', 'Office Supplies', 20],
];

// The "upstream" system (think ERP or supplier feed) says stock should be:
const STOCK_FEED = [
  { sku: 'SKU-003', stock: 10 },
  { sku: 'SKU-005', stock: 8 },
  { sku: 'SKU-009', stock: 5 }, // already correct: the task should skip it
  { sku: 'SKU-011', stock: 14 },
];

let products;
let chaos;
const sessions = new Map(); // sid -> { username, expiresAt }

function reset() {
  products = new Map(SEED.map(([sku, name, category, stock]) => [sku, { sku, name, category, stock }]));
  chaos = { failNext: 0, failStatus: 503, slowMs: 0 };
}
reset();

// ---------- helpers ----------

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseCookies(req) {
  return Object.fromEntries(
    (req.headers.cookie ?? '')
      .split(';')
      .map((p) => p.trim().split('='))
      .filter(([k]) => k)
      .map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]),
  );
}

function currentUser(req) {
  const sid = parseCookies(req).sid;
  const session = sid && sessions.get(sid);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    sessions.delete(sid);
    return null;
  }
  return { ...session, sid };
}

function apiAuthorized(req) {
  return req.headers.authorization === `Bearer ${API_TOKEN}` || currentUser(req) !== null;
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const type = req.headers['content-type'] ?? '';
  if (type.includes('application/json')) return raw ? JSON.parse(raw) : {};
  return Object.fromEntries(new URLSearchParams(raw));
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, headers);
  res.end(body);
}
const json = (res, status, data) => send(res, status, JSON.stringify(data), { 'content-type': 'application/json' });
const html = (res, status, body) => send(res, status, body, { 'content-type': 'text/html; charset=utf-8' });
const redirect = (res, location, headers = {}) => send(res, 303, '', { location, ...headers });

function layout(title, body, user) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)} | Stockroom</title>
<style>
  body{font-family:system-ui,sans-serif;margin:0;background:#f6f7f9;color:#1d2330}
  header{background:#1d3557;color:#fff;padding:12px 24px;display:flex;justify-content:space-between;align-items:center}
  main{max-width:860px;margin:24px auto;background:#fff;padding:24px;border-radius:8px;box-shadow:0 1px 3px #0002}
  table{width:100%;border-collapse:collapse} th,td{padding:8px;border-bottom:1px solid #e3e6ea;text-align:left}
  .error{color:#b00020} .toast{background:#e6f4ea;padding:8px 12px;border-radius:6px;margin-bottom:12px}
  label{display:block;margin:12px 0 4px} input{padding:6px;font-size:1rem} button{padding:6px 14px;margin-top:12px}
  nav.pager{display:flex;gap:12px;margin-top:16px;align-items:center}
</style></head>
<body><header><strong>Stockroom</strong>${
    user
      ? `<form method="post" action="/logout" style="margin:0"><span data-testid="current-user">${escapeHtml(user.username)}</span> <button type="submit">Log out</button></form>`
      : ''
  }</header><main>${body}</main></body></html>`;
}

// ---------- pages ----------

function loginPage(error = '', next = '/inventory') {
  return layout(
    'Sign in',
    `<h1>Sign in</h1>
    ${error ? `<p class="error" role="alert" data-testid="login-error">${escapeHtml(error)}</p>` : ''}
    <form method="post" action="/login">
      <input type="hidden" name="next" value="${escapeHtml(next)}">
      <label for="username">Username</label><input id="username" name="username" autocomplete="username">
      <label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password">
      <div><button type="submit">Sign in</button></div>
    </form>`,
  );
}

function inventoryPage(user, page, flash) {
  // The table is filled in by client-side JS after a short, random delay,
  // just like a real SPA. Automation must wait for it properly.
  return layout(
    'Inventory',
    `<h1>Inventory</h1>
    ${flash ? `<p class="toast" role="status" data-testid="toast">${escapeHtml(flash)}</p>` : ''}
    <p data-testid="loading">Loading inventory…</p>
    <table data-testid="inventory-table" hidden>
      <thead><tr><th>SKU</th><th>Name</th><th>Category</th><th>Stock</th><th></th></tr></thead>
      <tbody></tbody>
    </table>
    <nav class="pager" aria-label="Pagination" hidden>
      <a data-testid="prev-page" href="#">Previous</a>
      <span data-testid="page-indicator"></span>
      <a data-testid="next-page" href="#">Next</a>
    </nav>
    <script>
      const page = ${Number(page)};
      const delay = 200 + Math.floor(Math.random() * 800);
      setTimeout(async () => {
        const res = await fetch('/api/products?page=' + page + '&limit=${PAGE_SIZE}');
        const data = await res.json();
        const tbody = document.querySelector('tbody');
        tbody.innerHTML = data.items.map(p =>
          '<tr data-sku="' + p.sku + '"><td>' + p.sku + '</td><td>' + p.name + '</td><td>' + p.category +
          '</td><td data-testid="stock">' + p.stock + '</td><td><a href="/products/' + p.sku + '/edit">Edit</a></td></tr>'
        ).join('');
        document.querySelector('[data-testid=page-indicator]').textContent = 'Page ' + data.page + ' of ' + data.pages;
        const prev = document.querySelector('[data-testid=prev-page]');
        const next = document.querySelector('[data-testid=next-page]');
        if (data.page > 1) prev.href = '/inventory?page=' + (data.page - 1); else prev.remove();
        if (data.page < data.pages) next.href = '/inventory?page=' + (data.page + 1); else next.remove();
        document.querySelector('[data-testid=loading]').remove();
        document.querySelector('[data-testid=inventory-table]').hidden = false;
        document.querySelector('nav.pager').hidden = false;
      }, delay);
    </script>`,
    user,
  );
}

function editPage(user, product) {
  return layout(
    `Edit ${product.sku}`,
    `<h1>Edit <span data-testid="sku">${escapeHtml(product.sku)}</span></h1>
    <p data-testid="product-name">${escapeHtml(product.name)}</p>
    <form method="post" action="/products/${encodeURIComponent(product.sku)}">
      <label for="stock">Stock on hand</label>
      <input id="stock" name="stock" type="number" min="0" value="${product.stock}">
      <div><button type="submit">Save</button></div>
    </form>`,
    user,
  );
}

// ---------- router ----------

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const path = url.pathname;
    const user = currentUser(req);

    if (path === '/health') return json(res, 200, { ok: true });

    // ----- test hooks -----
    if (TEST_HOOKS && path.startsWith('/__test/') && req.method === 'POST') {
      const body = await readBody(req);
      if (path === '/__test/reset') {
        reset();
        return json(res, 200, { ok: true });
      }
      if (path === '/__test/chaos') {
        chaos = { ...chaos, ...body };
        return json(res, 200, chaos);
      }
      if (path === '/__test/expire-sessions') {
        let expired = 0;
        for (const [sid, s] of sessions) {
          if (!body.username || s.username === body.username) {
            sessions.delete(sid);
            expired++;
          }
        }
        return json(res, 200, { expired });
      }
    }

    // ----- auth -----
    if (path === '/') return redirect(res, user ? '/inventory' : '/login');
    if (path === '/login' && req.method === 'GET') return html(res, 200, loginPage('', url.searchParams.get('next') ?? '/inventory'));
    if (path === '/login' && req.method === 'POST') {
      const { username, password, next } = await readBody(req);
      if (!USERS[username] || USERS[username] !== password) {
        return html(res, 401, loginPage('Invalid username or password', next));
      }
      const sid = randomUUID();
      sessions.set(sid, { username, expiresAt: Date.now() + SESSION_TTL_MS });
      const safeNext = typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/inventory';
      return redirect(res, safeNext, { 'set-cookie': `sid=${sid}; HttpOnly; Path=/; SameSite=Lax` });
    }
    if (path === '/logout' && req.method === 'POST') {
      if (user) sessions.delete(user.sid);
      return redirect(res, '/login', { 'set-cookie': 'sid=; Path=/; Max-Age=0' });
    }

    // ----- API -----
    if (path.startsWith('/api/')) {
      if (chaos.slowMs > 0) await sleep(chaos.slowMs);
      if (path === '/api/session') {
        return user ? json(res, 200, { username: user.username, expiresAt: user.expiresAt }) : json(res, 401, { error: 'unauthenticated' });
      }
      if (!apiAuthorized(req)) return json(res, 401, { error: 'unauthenticated' });

      if (path === '/api/stock-feed') {
        if (chaos.failNext > 0) {
          chaos.failNext--;
          return json(res, chaos.failStatus, { error: 'upstream temporarily unavailable' });
        }
        return json(res, 200, { updates: STOCK_FEED });
      }
      if (path === '/api/products') {
        const all = [...products.values()];
        const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit') ?? 100)));
        const pages = Math.max(1, Math.ceil(all.length / limit));
        const page = Math.max(1, Math.min(pages, Number(url.searchParams.get('page') ?? 1)));
        return json(res, 200, { items: all.slice((page - 1) * limit, page * limit), total: all.length, page, pages });
      }
      const m = path.match(/^\/api\/products\/([\w-]+)$/);
      if (m) {
        const product = products.get(m[1]);
        return product ? json(res, 200, product) : json(res, 404, { error: 'not found' });
      }
      return json(res, 404, { error: 'not found' });
    }

    // ----- protected pages -----
    if (!user) return redirect(res, `/login?next=${encodeURIComponent(url.pathname + url.search)}`);

    if (path === '/inventory') {
      return html(res, 200, inventoryPage(user, url.searchParams.get('page') ?? 1, url.searchParams.get('flash')));
    }
    const edit = path.match(/^\/products\/([\w-]+)\/edit$/);
    if (edit) {
      const product = products.get(edit[1]);
      return product ? html(res, 200, editPage(user, product)) : html(res, 404, layout('Not found', '<h1>Not found</h1>', user));
    }
    const save = path.match(/^\/products\/([\w-]+)$/);
    if (save && req.method === 'POST') {
      const product = products.get(save[1]);
      if (!product) return html(res, 404, layout('Not found', '<h1>Not found</h1>', user));
      const stock = Number((await readBody(req)).stock);
      if (!Number.isInteger(stock) || stock < 0) return html(res, 422, layout('Invalid', '<p class="error" role="alert">Stock must be a whole number</p>', user));
      product.stock = stock;
      return redirect(res, `/inventory?flash=${encodeURIComponent(`Saved ${product.sku}`)}`);
    }

    return html(res, 404, layout('Not found', '<h1>Not found</h1>', user));
  } catch (err) {
    console.error(err);
    json(res, 500, { error: 'internal error' });
  }
});

server.listen(PORT, () => console.log(`Stockroom demo app listening on http://localhost:${PORT}`));
