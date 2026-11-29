import assert from 'node:assert/strict';
import { Readable, Writable } from 'node:stream';
import test from 'node:test';

import { createGameServer } from '../server.mjs';

const password = 'test-only-dev-box-password';
const privateFiles = [
  '/dev-box/controls', '/dev-box.mjs', '/dev-controls.mjs',
  '/moment-replay.html', '/moment-replay.mjs', '/moment-replay.css',
];

function createClient(t, { configured = true, hosted = false } = {}) {
  const host = hosted ? 'crittercards.example' : 'localhost:4173';
  const origin = (hosted ? 'https://' : 'http://') + host;
  const env = {
    CRITTERCARDS_DEV_PASSWORD: configured ? password : undefined,
    RENDER: hosted ? 'true' : undefined,
    RENDER_EXTERNAL_HOSTNAME: hosted ? host : undefined,
  };
  for (const [name, value] of Object.entries(env)) {
    const previous = process.env[name];
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }

  const [handle] = createGameServer().listeners('request');
  return async (url, { method = 'GET', cookie, body, headers = {} } = {}) => {
    const payload = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
    const request = Object.assign(Readable.from(payload), {
      url, method, socket: { remoteAddress: '127.0.0.1' },
      headers: { host, ...(method === 'POST' && { origin, 'content-type': 'application/json' }),
        ...(cookie && { cookie }), ...headers },
    });
    const chunks = [];
    const response = new Writable({
      write(chunk, encoding, done) { chunks.push(chunk); done(); },
    });
    response.writeHead = function (status, headers) {
      this.status = status;
      this.headers = headers;
      return this;
    };
    await handle(request, response);
    return { status: response.status, headers: new Headers(response.headers), text: Buffer.concat(chunks).toString() };
  };
}

async function login(request) {
  const response = await request('/dev-box/login', { method: 'POST', body: { password } });
  assert.equal(response.status, 200);
  assert.equal(JSON.parse(response.text).ok, true);
  const header = response.headers.get('set-cookie');
  assert.match(header, /;\s*HttpOnly\b/i);
  assert.match(header, /;\s*SameSite=Strict\b/i);
  assert.match(header, /;\s*Path=\/(?:;|$)/i);
  const cookie = header.split(';')[0];
  return { cookie, header };
}

test('players can play and flag a moment while developer controls and replays require sign-in', async (t) => {
  const request = createClient(t);
  for (const path of ['/', '/classic', '/godot-client.html', '/app.mjs', '/godot-client.mjs', '/moment-tools.mjs', '/moment-tools.css', '/moments.mjs']) {
    const page = await request(path);
    assert.equal(page.status, 200, path);
    if (path === '/') assert.doesNotMatch(page.text, /id="dev-copy-battle"/);
    if (path === '/moment-tools.mjs') assert.match(page.text, /Flag this moment/);
  }
  const available = await request('/dev-box/available');
  assert.deepEqual(JSON.parse(available.text), { available: true, authenticated: false });
  const entry = await request('/dev-box');
  assert.equal(entry.status, 200);
  assert.match(entry.text, /type=["']password["']/i);
  for (const path of privateFiles) {
    for (const method of ['GET', 'HEAD']) {
      const page = await request(path, { method });
      assert.equal(page.status, 401, method + ' ' + path);
      assert.match(page.headers.get('cache-control'), /no-store/);
      assert.equal(page.headers.has('etag'), false);
      if (path === '/moment-replay.html' && method === 'GET') {
        assert.match(page.text, /type=["']password["']/i);
        assert.doesNotMatch(page.text, /type=["']file["']/i);
      }
    }
  }
  const unknownSession = 'crittercards_dev=' + 'a'.repeat(43);
  assert.equal((await request('/moment-replay.html', { cookie: unknownSession })).status, 401);
  assert.equal((await request('/dev-controls.html')).status, 404);
});

test('a developer can sign in, read private controls and replays, then end the session', async (t) => {
  const request = createClient(t, { hosted: true });
  const rejected = await request('/dev-box/login', { method: 'POST', body: { password: 'incorrect' } });
  assert.equal(rejected.status, 401);
  assert.equal(rejected.headers.has('set-cookie'), false);
  const { cookie, header } = await login(request);
  assert.match(header, /;\s*Secure\b/i);
  assert.equal(JSON.parse((await request('/dev-box/available', { cookie })).text).authenticated, true);
  const entry = await request('/dev-box', { cookie });
  assert.equal(entry.status, 302);
  assert.match(entry.headers.get('location'), /dev-box/);
  for (const path of privateFiles) {
    const page = await request(path, { cookie });
    assert.equal(page.status, 200, path);
    assert.match(page.headers.get('cache-control'), /no-store/);
    if (path === '/moment-replay.html') assert.match(page.text, /type="file"/);
    if (path === '/dev-box/controls') assert.match(page.text, /id="dev-copy-battle"/);
  }
  const logout = await request('/dev-box/logout', { method: 'POST', cookie, body: {} });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie'), /;\s*Max-Age=0\b/i);
  assert.equal((await request('/moment-replay.html', { cookie })).status, 401);
  assert.equal(JSON.parse((await request('/dev-box/available', { cookie })).text).authenticated, false);
});

test('an expired session requires sign-in again, even when the old cookie is still present', async (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const request = createClient(t);
  const { cookie, header } = await login(request);
  const maxAge = /;\s*Max-Age=(\d+)/i.exec(header);
  assert.ok(maxAge && Number(maxAge[1]) > 0);
  assert.equal((await request('/moment-replay.html', { cookie, method: 'HEAD' })).status, 200);
  now += Number(maxAge[1]) * 1000 + 1;
  assert.equal((await request('/moment-replay.html', { cookie, method: 'HEAD' })).status, 401);
  assert.equal(JSON.parse((await request('/dev-box/available', { cookie })).text).authenticated, false);
});

test('an unconfigured server keeps game and flagging available with the developer entry points closed', async (t) => {
  const request = createClient(t, { configured: false });
  for (const path of ['/', '/moment-tools.mjs', '/moments.mjs']) {
    assert.equal((await request(path)).status, 200, path);
  }
  for (const path of ['/dev-box', '/dev-box/available', ...privateFiles]) {
    assert.equal((await request(path)).status, 404, path);
  }
  assert.equal((await request('/dev-box/login', { method: 'POST', body: { password } })).status, 404);
});
