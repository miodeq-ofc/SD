const fs = require('fs');

const PATH = 'script.user.js';
const CR = String.fromCharCode(13);
const LF = String.fromCharCode(10);
let src = fs.readFileSync(PATH, 'utf8');
const eol = src.indexOf(CR + LF) >= 0 ? CR + LF : LF;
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
  const body = code.split(CR + LF).join(LF).split(LF).join(eol);
  src = src.slice(0, span.start) + body + src.slice(span.end);
}

replaceFunction('applyTemplate', `function applyTemplate(modal, form, requestId, template) {
    function digitsOnly(value) {
      const text = String(value || '').trim();
      if (!text) return '';
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch < '0' || ch > '9') return '';
      }
      return text;
    }

    function idFromText(value) {
      const text = String(value || '');
      const marker = 'action_id=';
      let from = 0;
      while (from < text.length) {
        const at = text.indexOf(marker, from);
        if (at < 0) break;
        let i = at + marker.length;
        let digits = '';
        while (i < text.length && text[i] >= '0' && text[i] <= '9') {
          digits += text[i];
          i++;
        }
        if (digits) return digits;
        from = at + marker.length;
      }
      return '';
    }

    function findAssignLink(actionId, name) {
      const nodes = document.querySelectorAll('a, button, [onclick]');
      let byName = null;
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        if (node.closest && node.closest('#actions_list')) continue;
        const direct = digitsOnly(node.getAttribute('data-action-id') || '');
        if (actionId && direct && String(direct) === String(actionId)) return node;
        const href = String(node.getAttribute('href') || '');
        const click = String(node.getAttribute('onclick') || '');
        const dataUrl = String(node.getAttribute('data-url') || '');
        const blob = href + ' ' + click + ' ' + dataUrl;
        if (blob.indexOf('assign_action?') < 0) continue;
        const id = idFromText(blob);
        if (actionId && id && String(id) === String(actionId)) return node;
        if (!byName && name && same(node.textContent, name)) byName = node;
      }
      return byName;
    }

    function popupRootFor(node) {
      let el = node;
      for (let i = 0; i < 12 && el; i++) {
        const id = String(el.id || '');
        const cls = String(el.className || '');
        const role = el.getAttribute ? String(el.getAttribute('role') || '') : '';
        if (role === 'dialog' || /popup|modal|dialog/i.test(id) || /popup|modal|dialog/i.test(cls)) return el;
        el = el.parentElement;
      }
      return null;
    }

    function closePopup(root) {
      if (!root || !document.body || !document.body.contains(root)) return false;
      const sels = ['[data-bs-dismiss]', '.btn-close', 'button.close', 'a.close', '[data-dismiss]', 'button[aria-label="Close"]'];
      for (let i = 0; i < sels.length; i++) {
        let btn = null;
        try { btn = root.querySelector(sels[i]); } catch (e) { btn = null; }
        if (btn) {
          try { btn.click(); } catch (e) { }
          return true;
        }
      }
      root.style.display = 'none';
      return true;
    }

    function openAssignPopup() {
      const bar = document.querySelector('#actions_list a[onclick*="assign_action_popup"]') ||
        document.querySelector('#actions_list a[title="Assign Action"]');
      if (!bar) return false;
      try { bar.click(); } catch (e) { return false; }
      return true;
    }

    function rowPresent(actionId, name) {
      const rows = readAssignedActions(null);
      return rows.some(function (x) {
        return (actionId && x.id && String(x.id) === String(actionId)) || same(x.name, name);
      });
    }

    function waitFor(check, timeout) {
      return new Promise(function (resolve) {
        const until = Date.now() + timeout;
        const tick = function () {
          let got = null;
          try { got = check(); } catch (e) { got = null; }
          if (got) { resolve(got); return; }
          if (Date.now() > until) { resolve(null); return; }
          setTimeout(tick, 120);
        };
        tick();
      });
    }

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
      console.warn('[formatki] nie udało się pobrać listy akcji', e);
    }

    const existing = readAssignedActions(catalog);
    const missing = [];
    const failed = [];
    let popupOpened = false;
    let popupRoot = null;

    for (let i = 0; i < actions.length; i++) {
      const saved = actions[i];
      const resolved = resolveAction(saved, catalog);
      if (!resolved) { missing.push(saved.name); continue; }
      const duplicate = existing.some(function (x) {
        return (x.id && resolved.id && String(x.id) === String(resolved.id)) || same(x.name, resolved.name);
      });
      if (duplicate) continue;

      let done = false;
      let reason = '';

      let link = findAssignLink(resolved.id, resolved.name);
      if (!link && !popupOpened) {
        popupOpened = openAssignPopup();
        if (popupOpened) {
          link = await waitFor(function () { return findAssignLink(resolved.id, resolved.name); }, 2500);
        }
      }

      if (link) {
        if (!popupRoot) popupRoot = popupRootFor(link);
        try { link.click(); } catch (e) { }
        const appeared = await waitFor(function () { return rowPresent(resolved.id, resolved.name); }, 3000);
        if (appeared) done = true;
        else reason = 'klik nie dodal wiersza';
      } else {
        reason = 'brak linku w menu';
      }

      if (!done) {
        try {
          await assignAction(requestId, resolved.id, token);
          const appeared = await waitFor(function () { return rowPresent(resolved.id, resolved.name); }, 2500);
          if (appeared) done = true;
          else reason = reason + '; POST bez wiersza';
        } catch (e) {
          const msg = e && e.message ? e.message : 'blad';
          reason = reason + '; POST ' + msg;
        }
      }

      if (done) existing.push({ id: String(resolved.id), name: resolved.name });
      else failed.push(resolved.name + ' (' + reason + ')');
    }

    restoreControls(form, template.controls);

    const absent = actions.map(function (a) { return a.name; }).filter(function (name) {
      return !rowPresent('', name);
    });

    if (popupRoot) closePopup(popupRoot);

    if (failed.length || absent.length) {
      const parts = [];
      if (failed.length) parts.push('blad: ' + failed.join(', '));
      if (absent.length) parts.push('nie dodano: ' + absent.join(', '));
      console.warn('[formatki] akcje', missing, failed, absent);
      syncBadge(modal, 'akcje – ' + parts.join('; '), 'warn');
    }
    toast('Wklejono ' + template.name);
  }`);

const verAt = src.indexOf('@version');
if (verAt < 0) throw new Error('brak @version');
const verEnd = src.indexOf(LF, verAt);
const verLine = src.slice(verAt, verEnd);
if (verLine.indexOf('1.4.3') < 0) throw new Error('brak wersji 1.4.3');
src = src.slice(0, verAt) + verLine.replace('1.4.3', '1.4.4') + src.slice(verEnd);

if (src === original) throw new Error('brak zmian w pliku');
if (src.indexOf('popupRootFor') < 0) throw new Error('brak szukania popupu');
if (src.indexOf('closePopup(popupRoot)') < 0) throw new Error('brak zamykania popupu');
if (src.indexOf('1.4.4') < 0) throw new Error('brak nowej wersji');

fs.writeFileSync(PATH, src);
['.github/patch.cjs', '.github/workflows/patch-formatki.yml'].forEach(function (p) {
  try { fs.unlinkSync(p); } catch (e) { }
});
console.log('patched -> ' + src.length + ' bytes');
