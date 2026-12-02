const fs = require('fs');

const PATH = 'script.user.js';
let src = fs.readFileSync(PATH, 'utf8');
const eol = src.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
const original = src;

function findFunction(name) {
  let idx = src.indexOf('function ' + name + '(');
  if (idx < 0) idx = src.indexOf('function ' + name + ' (');
  if (idx < 0) throw new Error('nie znaleziono funkcji: ' + name);
  const open = src.indexOf('{', idx);
  if (open < 0) throw new Error('brak ciala funkcji: ' + name);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return { start: idx, end: i + 1 };
    }
  }
  throw new Error('niedomknieta funkcja: ' + name);
}

function replaceFunction(name, code) {
  const span = findFunction(name);
  src = src.slice(0, span.start) + code.replace(/\r\n/g, '\n').split('\n').join(eol) + src.slice(span.end);
}

replaceFunction('fetchActionCatalog', `function fetchActionCatalog(requestId) {
    function actionIdFromNode(node) {
      const attrs = ['href', 'onclick', 'data-url', 'data-href', 'data-action-id', 'data-id'];
      for (let i = 0; i < attrs.length; i++) {
        const raw = node.getAttribute(attrs[i]);
        if (!raw) continue;
        const hit = String(raw).match(/assign_action\?([^"'\s>]*)/);
        if (hit) {
          const idMatch = hit[1].match(/(?:^|&)action_id=(\d+)/);
          if (idMatch) return idMatch[1];
        }
        if (attrs[i] === 'data-action-id' || attrs[i] === 'data-id') {
          const plain = String(raw).trim();
          if (/^\d+$/.test(plain)) return plain;
        }
      }
      return null;
    }

    function catalogFrom(root) {
      const out = [];
      const seen = {};
      const nodes = collectDeep(root, 'a, button, [onclick], [data-action-id], [data-url]');
      nodes.forEach(function (node) {
        const id = actionIdFromNode(node);
        if (!id || seen[id]) return;
        seen[id] = true;
        const name = norm(node.getAttribute('title') || '') || norm(node.textContent);
        out.push({ id: String(id), name: name });
      });
      return out;
    }

    const url = '/repair_request_documents/assign_action_popup?repair_request_id=' + encodeURIComponent(requestId);
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: { 'Accept': 'text/vnd.turbo-stream.html, text/html, application/xhtml+xml' }
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return catalogFrom(doc);
  }`);

replaceFunction('resolveAction', `function resolveAction(saved, catalog) {
    const id = saved.id ? String(saved.id) : '';
    const byId = id ? catalog.filter(function (c) { return String(c.id) === id; })[0] : null;
    if (byId) return { id: String(byId.id), name: byId.name || saved.name };
    const byName = catalog.filter(function (c) { return same(c.name, saved.name); })[0];
    if (byName) return { id: String(byName.id), name: byName.name || saved.name };
    if (id) return { id: id, name: saved.name };
    return null;
  }`);

replaceFunction('applyTurboStream', `function applyTurboStream(html) {
    const Turbo = PAGE.Turbo || window.Turbo;
    if (Turbo && typeof Turbo.renderStreamMessage === 'function') {
      Turbo.renderStreamMessage(html);
      return true;
    }
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const streams = doc.querySelectorAll('turbo-stream');
    let did = false;
    Array.prototype.forEach.call(streams, function (s) {
      const targetId = s.getAttribute('target');
      const action = s.getAttribute('action') || 'replace';
      const tpl = s.querySelector('template');
      const target = targetId ? document.getElementById(targetId) : null;
      if (!target || !tpl) return;
      if (action === 'append') target.insertAdjacentHTML('beforeend', tpl.innerHTML);
      else if (action === 'prepend') target.insertAdjacentHTML('afterbegin', tpl.innerHTML);
      else if (action === 'replace') target.innerHTML = tpl.innerHTML;
      else if (action === 'update') target.innerHTML = tpl.innerHTML;
      else if (action === 'before') target.insertAdjacentHTML('beforebegin', tpl.innerHTML);
      else if (action === 'after') target.insertAdjacentHTML('afterend', tpl.innerHTML);
      else if (action === 'remove') target.parentNode.removeChild(target);
      else return;
      did = true;
    });
    return did;
  }`);

replaceFunction('applyTemplate', `function applyTemplate(modal, form, requestId, template) {
    const fields = normalizeFields(template.fields);
    writeFormValues(form, fields);
    restoreControls(form, template.controls);

    const actions = Array.isArray(template.actions) ? template.actions : [];
    if (!actions.length) {
      toast('Wklejono ' + template.name);
      return;
    }

    const token = val(byName(form, 'authenticity_token')) || metaCsrf();
    let catalog = [];
    try {
      catalog = await fetchActionCatalog(requestId);
    } catch (e) {
      console.warn('[formatki] nie udało się pobrać listy akcji – używam zapisanych ID', e);
    }

    const existing = readAssignedActions(catalog);
    const missing = [];
    const failed = [];

    for (let i = 0; i < actions.length; i++) {
      const saved = actions[i];
      const resolved = resolveAction(saved, catalog);
      if (!resolved) { missing.push(saved.name); continue; }
      const duplicate = existing.some(function (x) {
        return (x.id && resolved.id && String(x.id) === String(resolved.id)) || same(x.name, resolved.name);
      });
      if (duplicate) continue;
      try {
        await assignAction(requestId, resolved.id, token);
        existing.push({ id: String(resolved.id), name: resolved.name });
      } catch (e) {
        console.error('[formatki] nie udało się dodać akcji', resolved, e);
        failed.push(resolved.name + ' (' + (e && e.message ? e.message : 'błąd') + ')');
      }
    }

    restoreControls(form, template.controls);

    const after = readAssignedActions(null);
    const absent = actions.map(function (a) { return a.name; }).filter(function (name) {
      return !after.some(function (x) { return same(x.name, name); });
    });

    if (failed.length || absent.length) {
      const parts = [];
      if (failed.length) parts.push('błąd: ' + failed.join(', '));
      if (absent.length) parts.push('nie dodano: ' + absent.join(', '));
      console.warn('[formatki] akcje – brak w katalogu:', missing, 'błąd:', failed, 'brak w formularzu:', absent);
      syncBadge(modal, 'akcje – ' + parts.join('; '), 'warn');
    }
    toast('Wklejono ' + template.name);
  }`);

const verRe = new RegExp('(@version\\s+)1\\.4\\.0');
if (!verRe.test(src)) throw new Error('nie znalazlem @version 1.4.0');
src = src.replace(verRe, function (m, p1) { return p1 + '1.4.1'; });

if (src === original) throw new Error('brak zmian w pliku');
if (src.indexOf('catalogFrom(doc)') < 0) throw new Error('brak patcha katalogu akcji');
if (src.indexOf("action === 'update'") < 0) throw new Error('brak patcha turbo-stream');
if (src.indexOf('nie dodano: ') < 0) throw new Error('brak patcha raportowania akcji');
if (src.indexOf('1.4.1') < 0) throw new Error('brak nowej wersji');
if (src.indexOf('async async ') >= 0) throw new Error('podwojny async w pliku');
if (src.indexOf('async function applyTemplate(') < 0) throw new Error('applyTemplate nie jest async');

fs.writeFileSync(PATH, src);
['.github/patch.cjs', '.github/workflows/patch-formatki.yml'].forEach(function (p) {
  try { fs.unlinkSync(p); } catch (e) { }
});
console.log('patched script.user.js -> ' + src.length + ' bytes');
