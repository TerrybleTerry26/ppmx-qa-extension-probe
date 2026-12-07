// QA Extension Probe — page logic.
// Talks to the PPM Express host with the same message protocol the PPMX client SDK uses
// (version 1.0.0): request_connection over window.postMessage, then context / access token
// over the MessageChannel port the host returns.
'use strict';

(function () {
  const VERSION = '1.0.0';
  const T = {
    RequestConnection: 'ppmx_extension_request_connection',
    ResponseConnection: 'ppmx_extension_response_connection',
    RequestContext: 'ppmx_extension_request_context',
    ResponseContext: 'ppmx_extension_response_context',
    RequestAccessToken: 'ppmx_extension_request_access_token',
    ResponseAccessToken: 'ppmx_extension_response_access_token',
  };
  const TIMEOUT_MS = 5000;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const t0 = performance.now();
  const ms = () => `${Math.round(performance.now() - t0)} ms`;
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());

  function step(text, state) {
    const li = document.createElement('li');
    li.className = state;
    li.textContent = `${state === 'ok' ? '✔' : state === 'err' ? '✖' : '…'} ${text} (${ms()})`;
    $('steps').appendChild(li);
    return li;
  }

  function hostOrigin() {
    try {
      if (location.ancestorOrigins && location.ancestorOrigins.length) return location.ancestorOrigins[0];
    } catch (_) { /* ignore */ }
    try { if (document.referrer) return new URL(document.referrer).origin; } catch (_) { /* ignore */ }
    return null;
  }

  // ---- host connection -------------------------------------------------------------------
  let port = null;
  const pending = new Map();

  function connect() {
    return new Promise((resolve, reject) => {
      if (window.parent === window) {
        reject(new Error('Not inside PPM Express (no parent window). Open the probe from PPM Express.'));
        return;
      }
      const id = uuid();
      const origin = hostOrigin();
      const onMsg = (e) => {
        const d = typeof e.data === 'string' ? safeParse(e.data) : e.data;
        if (!d || d.type !== T.ResponseConnection) return;
        if (origin && e.origin !== origin) {
          reject(new Error(`Connection response came from ${e.origin}, expected ${origin}`));
          return;
        }
        window.removeEventListener('message', onMsg);
        clearTimeout(timer);
        port = e.ports && e.ports[0];
        if (!port) { reject(new Error('Host answered without a MessageChannel port')); return; }
        port.onmessage = onPortMessage;
        resolve({ origin: e.origin });
      };
      window.addEventListener('message', onMsg);
      const timer = setTimeout(() => {
        window.removeEventListener('message', onMsg);
        reject(new Error(`No answer from the host within ${TIMEOUT_MS / 1000} s`));
      }, TIMEOUT_MS);
      window.parent.postMessage(JSON.stringify({ id, type: T.RequestConnection, version: VERSION }), origin || '*');
    });
  }

  function safeParse(s) { try { return JSON.parse(s); } catch (_) { return null; } }

  function onPortMessage(e) {
    const d = e.data || {};
    if (d.version && d.version !== VERSION) console.warn(`Host protocol version ${d.version}, probe uses ${VERSION}`);
    const p = pending.get(d.id);
    if (!p) return;
    pending.delete(d.id);
    clearTimeout(p.timer);
    if (d.error) p.reject(new Error(typeof d.error === 'string' ? d.error : JSON.stringify(d.error)));
    else p.resolve(d.data);
  }

  function request(type) {
    return new Promise((resolve, reject) => {
      const id = uuid();
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`No ${type} answer within ${TIMEOUT_MS / 1000} s`)); }, TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
      port.postMessage({ type, version: VERSION, id });
    });
  }

  function tokenFrom(data) {
    if (typeof data === 'string') return data;
    if (data && typeof data === 'object') return data.accessToken || data.token || data.access_token || null;
    return null;
  }

  // ---- projects --------------------------------------------------------------------------
  async function loadProjects(token) {
    const box = $('projects');
    box.className = 'muted';
    box.textContent = 'Loading projects…';
    const started = performance.now();
    let res;
    try {
      res = await fetch('/ppmx/projects?pageSize=10&pageNumber=0', { headers: { Authorization: `Bearer ${token}` } });
    } catch (e) {
      box.className = 'err';
      box.textContent = `Network error calling the probe server: ${e.message}`;
      return;
    }
    const took = Math.round(performance.now() - started);
    const text = await res.text();
    const body = safeParse(text);
    if (!res.ok) {
      box.className = 'err';
      box.innerHTML = `<strong>HTTP ${res.status}</strong> from PPM Express API (${took} ms)<pre>${esc(text.slice(0, 2000))}</pre>`;
      step(`Projects request failed: HTTP ${res.status}`, 'err');
      return;
    }
    const list = Array.isArray(body) ? body : (body && Array.isArray(body.data) ? body.data : []);
    const total = body && typeof body.totalCount === 'number' ? body.totalCount : null;
    $('projects-meta').textContent = `— showing ${Math.min(list.length, 10)}${total !== null ? ` of ${total}` : ''}, ${took} ms`;
    step(`Projects loaded: ${list.length}`, 'ok');
    if (!list.length) { box.textContent = 'The API returned no projects.'; return; }
    const pick = (p, keys) => { for (const k of keys) if (p[k] !== undefined && p[k] !== null && typeof p[k] !== 'object') return p[k]; return ''; };
    const nameOf = (v) => (v && typeof v === 'object' ? (v.name || v.fullName || v.displayName || '') : v);
    const rows = list.slice(0, 10).map((p) => `
      <tr>
        <td>${esc(pick(p, ['name', 'title']))}</td>
        <td>${esc(pick(p, ['state', 'status', 'stage']) || nameOf(p.stage) || nameOf(p.status))}</td>
        <td>${esc(nameOf(p.manager) || nameOf(p.projectManager) || nameOf(p.owner) || pick(p, ['managerName', 'ownerName']))}</td>
        <td class="muted">${esc(pick(p, ['id']))}</td>
      </tr>`).join('');
    box.className = '';
    box.innerHTML = `<table><thead><tr><th>Name</th><th>State</th><th>Manager</th><th>Id</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  // ---- build info ------------------------------------------------------------------------
  async function loadBuild() {
    try {
      const b = await (await fetch('/build.json', { cache: 'no-store' })).json();
      const rows = [['Version', b.version], ['Built at', b.builtAt || 'n/a'], ['Commit', b.commit || 'n/a'], ['Server started', b.startedAt], ['Page loaded', new Date().toISOString()], ['Host origin', hostOrigin() || 'none (not framed)']];
      $('build').innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    } catch (e) {
      $('build').textContent = `Could not read build info: ${e.message}`;
    }
  }

  // ---- run -------------------------------------------------------------------------------
  async function run() {
    $('steps').innerHTML = '';
    $('context').className = 'muted';
    $('context').textContent = 'Waiting for the connection…';
    $('projects').className = 'muted';
    $('projects').textContent = 'Waiting for the access token…';
    $('projects-meta').textContent = '';
    try {
      const c = await connect();
      step(`Connected to host ${c.origin}`, 'ok');
    } catch (e) {
      step(e.message, 'err');
      $('context').textContent = 'No context: the host connection failed.';
      $('projects').textContent = 'No projects: the host connection failed.';
      return;
    }
    try {
      const ctx = await request(T.RequestContext);
      step('Context received', 'ok');
      $('context').className = '';
      $('context').textContent = JSON.stringify(ctx, null, 2);
    } catch (e) {
      step(`Context: ${e.message}`, 'err');
      $('context').className = 'err';
      $('context').textContent = e.message;
    }
    let token = null;
    try {
      token = tokenFrom(await request(T.RequestAccessToken));
      if (!token) throw new Error('Host answered, but no token was in the answer');
      // Never show or log the token itself.
      step(`Access token received (${token.length} characters)`, 'ok');
    } catch (e) {
      step(`Access token: ${e.message}`, 'err');
      $('projects').className = 'err';
      $('projects').textContent = 'No projects: no access token.';
      return;
    }
    await loadProjects(token);
  }

  $('rerun').addEventListener('click', () => { if (port) { try { port.close(); } catch (_) {} port = null; } run(); });
  loadBuild();
  run();
})();
