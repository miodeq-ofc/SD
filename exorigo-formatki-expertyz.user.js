// ==UserScript==
// @name         Exorigo UPOS – Formatki ekspertyz
// @namespace    https://servicedeskv5.exorigo-upos.pl/expertise-templates
// @version      1.0.0
// @description  Gotowe formatki formularza „Expertise for Repair Request”: zapisywanie i wklejanie pól oraz akcji (Assign Action), osobno dla każdego modelu urządzenia. Dane trzymane jako JSON.
// @match        https://servicedeskv5.exorigo-upos.pl/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

(function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   *  Konfiguracja
   * ------------------------------------------------------------------ */

  const MAX_TEMPLATES = 5;                                   // maks. formatek na urządzenie
  const STORE_KEY = 'exorigo.expertise.templates.v1';        // klucz w magazynie (JSON)
  const PAGE = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  /* ------------------------------------------------------------------ *
   *  Magazyn JSON (GM_* → localStorage → pamięć)
   * ------------------------------------------------------------------ */

  let memoryStore = null;

  function gmGet(key) {
    try {
      if (typeof GM_getValue === 'function') {
        const v = GM_getValue(key, null);
        if (v !== null && v !== undefined) return v;
      }
    } catch (e) { /* ignoruj */ }
    try {
      const v = window.localStorage.getItem(key);
      if (v !== null) return v;
    } catch (e) { /* ignoruj */ }
    return memoryStore;
  }

  function gmSet(key, value) {
    try {
      if (typeof GM_setValue === 'function') { GM_setValue(key, value); return; }
    } catch (e) { /* ignoruj */ }
    try { window.localStorage.setItem(key, value); return; } catch (e) { /* ignoruj */ }
    memoryStore = value;
  }

  /* Stabilna serializacja: posortowane klucze + stałe wcięcie.
     Dzięki temu ten sam stan = ten sam plik JSON (zero przypadkowych zmian w git). */
  function sortDeep(value) {
    if (Array.isArray(value)) return value.map(sortDeep);
    if (value && typeof value === 'object') {
      const out = {};
      Object.keys(value).sort().forEach(function (k) { out[k] = sortDeep(value[k]); });
      return out;
    }
    return value === undefined ? null : value;
  }

  function stableStringify(value, indent) {
    return JSON.stringify(sortDeep(value), null, indent === undefined ? 2 : indent) + '\n';
  }

  function emptyDb() {
    return { version: 1, devices: {} };
  }

  function norm(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }

  function same(a, b) {
    return norm(a).toLowerCase() === norm(b).toLowerCase();
  }

  function deviceKey(device) {
    return norm(device).toLowerCase();
  }

  function str(v) {
    return v == null ? '' : String(v);
  }

  function normalizeFields(f) {
    const o = f || {};
    return {
      shipmentJustificationId: str(o.shipmentJustificationId),
      shipmentJustificationLabel: str(o.shipmentJustificationLabel),
      cause: str(o.cause),
      warranty: str(o.warranty),
      warrantyJustification: str(o.warrantyJustification),
      accepted: str(o.accepted),
      mechanicalDamage: !!o.mechanicalDamage,
      workTimeHours: str(o.workTimeHours),
      workTimeMinutes: str(o.workTimeMinutes),
      inExternalService: !!o.inExternalService,
      inExternalServiceText: str(o.inExternalServiceText)
    };
  }

  function normalizeDb(raw) {
    const db = emptyDb();
    if (!raw || typeof raw !== 'object' || !raw.devices || typeof raw.devices !== 'object') return db;
    Object.keys(raw.devices).forEach(function (key) {
      const src = raw.devices[key] || {};
      const device = norm(src.device) || norm(key);
      if (!device) return;
      const templates = Array.isArray(src.templates) ? src.templates
        .filter(function (t) { return t && typeof t.name === 'string' && norm(t.name); })
        .map(function (t) {
          return {
            name: norm(t.name),
            fields: normalizeFields(t.fields),
            actions: Array.isArray(t.actions) ? t.actions
              .filter(function (a) { return a && norm(a.name); })
              .map(function (a) { return { id: a.id == null || a.id === '' ? null : String(a.id), name: norm(a.name) }; })
              : []
          };
        }) : [];
      db.devices[deviceKey(device)] = { device: device, templates: templates };
    });
    return db;
  }

  function loadDb() {
    const raw = gmGet(STORE_KEY);
    if (!raw) return emptyDb();
    try {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return normalizeDb(parsed);
    } catch (e) {
      console.warn('[formatki] uszkodzony JSON w magazynie – zaczynam od pustej bazy', e);
      return emptyDb();
    }
  }

  function sortTemplates(list) {
    return list.slice().sort(function (a, b) {
      return a.name.localeCompare(b.name, 'pl', { sensitivity: 'base' });
    });
  }

  function saveDb(db) {
    Object.keys(db.devices).forEach(function (k) {
      db.devices[k].templates = sortTemplates(db.devices[k].templates);
    });
    gmSet(STORE_KEY, stableStringify(db, 2));
  }

  function getDeviceEntry(db, device) {
    return db.devices[deviceKey(device)] || null;
  }

  function getTemplate(device, name) {
    const entry = getDeviceEntry(loadDb(), device);
    if (!entry) return null;
    return entry.templates.filter(function (t) { return same(t.name, name); })[0] || null;
  }

  /* ------------------------------------------------------------------ *
   *  Urządzenie z tytułu okna
   *  "Expertise for Repair Request `VoCoVo VCV4310 - S/N: EB202503080792`"
   *  → "VoCoVo VCV4310"
   * ------------------------------------------------------------------ */

  function deviceFromTitle(raw) {
    const text = norm(raw);
    if (!text) return '';
    const quoted = text.match(/`([^`]+)`/);
    let name = quoted ? quoted[1] : text.replace(/^.*?Repair Request\s*/i, '');
    name = name
      .replace(/\s*[–—-]\s*S\/?N\s*:.*$/i, '')  // „ - S/N: ...”
      .replace(/\bS\/?N\s*:.*$/i, '')           // „S/N: ...” bez myślnika
      .replace(/[`"]/g, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/[\s–—-]+$/i, '');
    return norm(name);
  }

  /* ------------------------------------------------------------------ *
   *  Formularz – odczyt i wypełnianie
   * ------------------------------------------------------------------ */

  function byName(form, name) {
    return form ? form.querySelector('[name="' + name + '"]') : null;
  }

  function byCheckbox(form, name) {
    return form ? form.querySelector('input[type="checkbox"][name="' + name + '"]') : null;
  }

  function val(node) {
    return node && typeof node.value === 'string' ? node.value : '';
  }

  function fire(node, types) {
    types.forEach(function (type) {
      node.dispatchEvent(new Event(type, { bubbles: true }));
    });
  }

  function metaCsrf() {
    const m = document.querySelector('meta[name="csrf-token"]');
    return m ? m.getAttribute('content') || '' : '';
  }

  function repairRequestId(form) {
    const m = (form && form.getAttribute('action') || '').match(/repair_request_expertises\?id=(\d+)/);
    return m ? m[1] : '';
  }

  function readFormValues(form) {
    const sj = byName(form, 'document[shipment_justification_id]');
    const opt = sj && sj.selectedOptions && sj.selectedOptions[0];
    const md = byCheckbox(form, 'document[mechanical_damage]');
    const ext = byCheckbox(form, 'document[in_external_service]');
    return {
      shipmentJustificationId: val(sj),
      shipmentJustificationLabel: opt ? norm(opt.textContent) : '',
      cause: val(byName(form, 'document[cause]')),
      warranty: val(byName(form, 'document[warranty]')),
      warrantyJustification: val(byName(form, 'document[warranty_justification]')),
      accepted: val(byName(form, 'document[accepted]')),
      mechanicalDamage: !!(md && md.checked),
      workTimeHours: val(byName(form, 'document[work_time_hours]')),
      workTimeMinutes: val(byName(form, 'document[work_time_minutes]')),
      inExternalService: !!(ext && ext.checked),
      inExternalServiceText: val(byName(form, 'document[in_external_service_text]'))
    };
  }

  function setSelect(form, name, value, fallbackLabel) {
    const node = byName(form, name);
    if (!node) return;
    const wanted = str(value);
    let chosen = null;
    if (wanted) {
      chosen = Array.prototype.filter.call(node.options, function (o) { return o.value === wanted; })[0] || null;
    }
    if (!chosen && fallbackLabel) {
      chosen = Array.prototype.filter.call(node.options, function (o) { return same(o.textContent, fallbackLabel); })[0] || null;
    }
    node.value = chosen ? chosen.value : '';
    fire(node, ['input', 'change']);
  }

  function setText(form, name, value) {
    const node = byName(form, name);
    if (!node) return;
    node.value = str(value);
    fire(node, ['input', 'change']);
  }

  function setCheckbox(form, name, checked) {
    const node = byCheckbox(form, name);
    if (!node) return;
    node.checked = !!checked;
    fire(node, ['input', 'change']);
  }

  function writeFormValues(form, fields) {
    const f = normalizeFields(fields);
    setSelect(form, 'document[shipment_justification_id]', f.shipmentJustificationId, f.shipmentJustificationLabel);
    setText(form, 'document[cause]', f.cause);
    setSelect(form, 'document[warranty]', f.warranty);
    setText(form, 'document[warranty_justification]',
      f.warranty === 'false' && !norm(f.warrantyJustification) ? '-' : f.warrantyJustification);
    setSelect(form, 'document[accepted]', f.accepted);
    setCheckbox(form, 'document[mechanical_damage]', f.mechanicalDamage);
    setText(form, 'document[work_time_hours]', f.workTimeHours || '0');
    setText(form, 'document[work_time_minutes]', f.workTimeMinutes || '0');
    setCheckbox(form, 'document[in_external_service]', f.inExternalService);
    setText(form, 'document[in_external_service_text]', f.inExternalServiceText);

    const showWarranty = f.warranty === 'false';
    const wjRow = document.getElementById('warranty_justification_toggle');
    const accRow = document.getElementById('acceptance_toggle');
    if (wjRow) wjRow.style.display = showWarranty ? '' : 'none';
    if (accRow) accRow.style.display = showWarranty ? '' : 'none';

    if (typeof PAGE.calculateValues === 'function') {
      try { PAGE.calculateValues(); } catch (e) { /* ignoruj */ }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Akcje (Assign Action)
   * ------------------------------------------------------------------ */

  function collectDeep(root, selector, acc) {
    const out = acc || [];
    if (!root || !root.querySelectorAll) return out;
    try { Array.prototype.push.apply(out, root.querySelectorAll(selector)); } catch (e) { /* ignoruj */ }
    let templates = [];
    try { templates = root.querySelectorAll('template'); } catch (e) { /* ignoruj */ }
    for (let i = 0; i < templates.length; i++) {
      if (templates[i].content) collectDeep(templates[i].content, selector, out);
    }
    return out;
  }

  async function fetchActionCatalog(requestId) {
    const url = '/repair_request_documents/assign_action_popup?repair_request_id=' + encodeURIComponent(requestId);
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: { 'Accept': 'text/vnd.turbo-stream.html, text/html, application/xhtml+xml' }
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const anchors = collectDeep(doc, 'a[href*="action_id="]');
    const out = [];
    const seen = {};
    anchors.forEach(function (a) {
      const href = a.getAttribute('href') || '';
      const m = href.match(/assign_action\?[^#]*?\baction_id=(\d+)/);
      if (!m || seen[m[1]]) return;
      const name = norm(a.textContent);
      if (!name) return;
      seen[m[1]] = true;
      out.push({ id: m[1], name: name });
    });
    return out;
  }

  function applyTurboStream(html) {
    const Turbo = PAGE.Turbo || window.Turbo;
    if (Turbo && typeof Turbo.renderStreamMessage === 'function') {
      Turbo.renderStreamMessage(html);
      return true;
    }
    // Awaryjnie: samodzielna obsługa <turbo-stream>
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
      else return;
      did = true;
    });
    return did;
  }

  async function assignAction(requestId, actionId, token) {
    const url = '/repair_request_documents/assign_action?action_id=' +
      encodeURIComponent(actionId) + '&id=' + encodeURIComponent(requestId);
    const body = new URLSearchParams();
    if (token) body.set('authenticity_token', token);
    const headers = {
      'Accept': 'text/vnd.turbo-stream.html, text/html, application/xhtml+xml',
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest'
    };
    if (token) headers['X-CSRF-Token'] = token;
    const res = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: headers, body: body });
    const text = await res.text();
    if (!res.ok) throw new Error('HTTP ' + res.status);
    if (/turbo-stream/i.test(res.headers.get('content-type') || '') || /<turbo-stream/i.test(text)) {
      applyTurboStream(text);
    }
    return text;
  }

  function actionNameFromRow(tr, cell, actionLink) {
    if (cell) {
      /* Nazwa siedzi w pierwszej komórce; usuwamy z niej linki/ikony akcji typu „usuń”. */
      const clone = cell.cloneNode(true);
      Array.prototype.slice.call(clone.querySelectorAll('a')).forEach(function (a) {
        const href = a.getAttribute('href') || '';
        if (/unassign|remove|delete|destroy/i.test(href) || !norm(a.textContent)) a.parentNode.removeChild(a);
      });
      Array.prototype.slice.call(clone.querySelectorAll('img')).forEach(function (img) {
        img.parentNode.removeChild(img);
      });
      const fromCell = norm(clone.textContent);
      if (fromCell) return fromCell;
    }
    if (actionLink) return norm(actionLink.textContent);
    return norm(tr.textContent);
  }

  function readAssignedActions(catalog) {
    const list = document.getElementById('actions_list');
    if (!list) return [];
    const rows = Array.prototype.filter.call(list.querySelectorAll('tr'), function (tr) {
      if (tr.id === 'actions_list_bar') return false;
      if (tr.querySelector('a[title="Assign Action"]')) return false;
      return true;
    });
    const out = [];
    rows.forEach(function (tr) {
      const cell = tr.querySelector('td');
      const link = tr.querySelector('a[href*="action_id="]');
      let id = null;
      if (link) {
        const m = (link.getAttribute('href') || '').match(/action_id=(\d+)/);
        if (m) id = m[1];
      }
      if (!id) {
        const hidden = Array.prototype.filter.call(tr.querySelectorAll('input[type="hidden"]'), function (i) {
          return /^\d+$/.test(String(i.value || '')) && /action/i.test(i.name || '');
        })[0];
        if (hidden) id = String(hidden.value);
      }
      if (!id && tr.dataset) id = tr.dataset.actionId || tr.dataset.action_id || null;

      const name = actionNameFromRow(tr, cell, link);
      if (!name && !id) return;

      if (!id && catalog) {
        const hit = catalog.filter(function (c) { return same(c.name, name); })[0];
        if (hit) id = hit.id;
      }
      out.push({ id: id ? String(id) : null, name: name || ('Akcja ' + id) });
    });
    return out;
  }

  function resolveAction(saved, catalog) {
    const id = saved.id ? String(saved.id) : '';
    const byId = id ? catalog.filter(function (c) { return String(c.id) === id; })[0] : null;
    if (byId) return byId;
    const byName = catalog.filter(function (c) { return same(c.name, saved.name); })[0];
    if (byName) return byName;
    if (id) return { id: id, name: saved.name };
    return null;
  }

  async function applyTemplate(modal, form, requestId, template) {
    const fields = normalizeFields(template.fields);
    writeFormValues(form, fields);

    const actions = Array.isArray(template.actions) ? template.actions : [];
    if (!actions.length) {
      setStatus(modal, 'Wklejono pola: ' + template.name + ' (bez akcji)', 'ok');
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
    let added = 0;
    let skipped = 0;
    const missing = [];
    const failed = [];

    for (let i = 0; i < actions.length; i++) {
      const saved = actions[i];
      const resolved = resolveAction(saved, catalog);
      if (!resolved) { missing.push(saved.name); continue; }
      const duplicate = existing.some(function (x) {
        return (x.id && resolved.id && String(x.id) === String(resolved.id)) || same(x.name, resolved.name);
      });
      if (duplicate) { skipped++; continue; }
      try {
        await assignAction(requestId, resolved.id, token);
        existing.push({ id: String(resolved.id), name: resolved.name });
        added++;
      } catch (e) {
        console.error('[formatki] nie udało się dodać akcji', resolved, e);
        failed.push(resolved.name);
      }
    }

    const parts = ['Wklejono pola: ' + template.name, 'akcje +' + added];
    if (skipped) parts.push('pominięto ' + skipped + ' (już były)');
    if (missing.length) parts.push('brak w katalogu: ' + missing.join(', '));
    if (failed.length) parts.push('błąd: ' + failed.join(', '));
    setStatus(modal, parts.join(' · '), (missing.length || failed.length) ? 'warn' : 'ok');
  }

  /* ------------------------------------------------------------------ *
   *  Wygląd – kolor formatki zależy od pól:
   *    Warranty = Yes                       → błękitny
   *    Warranty = No + Skip Acceptance = Yes → zielony
   *    Warranty = No + Skip Acceptance = No  → czerwony
   * ------------------------------------------------------------------ */

  function templateColor(fields) {
    const f = normalizeFields(fields);
    if (f.warranty === 'true') return 'eo-blue';
    if (f.warranty === 'false') return f.accepted === 'true' ? 'eo-green' : 'eo-red';
    return '';
  }

  function injectStyles() {
    if (document.getElementById('eo-formatki-style')) return;
    const style = document.createElement('style');
    style.id = 'eo-formatki-style';
    style.textContent = [
      '.eo-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 12px;padding:8px 10px;',
      'background:#f5f8fc;border:1px solid #d8e2ec;border-radius:8px;font-size:13px;line-height:1.4;}',
      '.eo-bar-label{font-weight:700;font-size:11px;letter-spacing:.05em;text-transform:uppercase;',
      'color:#5a6b7d;margin-right:2px;}',
      '.eo-tpl{border:1px solid rgba(16,35,58,.18);border-radius:16px;padding:4px 13px;font-size:13px;',
      'cursor:pointer;color:#12293f;background:#e8eef6;transition:filter .12s ease,box-shadow .12s ease;}',
      '.eo-tpl:hover{filter:brightness(.96);box-shadow:0 1px 3px rgba(16,35,58,.18);}',
      '.eo-tpl:active{transform:translateY(1px);}',
      '.eo-tpl[disabled]{opacity:.55;cursor:progress;}',
      '.eo-blue{background:#c3e6fa;border-color:#8ec9e8;}',
      '.eo-green{background:#c9ecc8;border-color:#8fd08d;}',
      '.eo-red{background:#f8c9c9;border-color:#e59a9a;}',
      '.eo-status{font-size:12px;color:#4a5b6d;}',
      '.eo-status-ok{color:#2c7a3f;}',
      '.eo-status-warn{color:#b3541e;}',
      '.eo-tools{margin-left:auto;display:flex;gap:5px;}',
      '.eo-tool{background:#fff;border:1px solid #cfdae6;border-radius:6px;padding:2px 8px;font-size:11px;',
      'color:#4a5b6d;cursor:pointer;}',
      '.eo-tool:hover{background:#eef4fa;}',
      '.eo-save{background:#eef4fb;border:1px dashed #7f9ab8;color:#1b3450;border-radius:4px;padding:4px 12px;',
      'margin-right:8px;font-size:13px;cursor:pointer;vertical-align:middle;}',
      '.eo-save:hover{background:#e1ecf8;}'
    ].join('');
    (document.head || document.documentElement).appendChild(style);
  }

  function setStatus(modal, text, tone) {
    const node = modal.querySelector('[data-eo="status"]');
    if (!node) return;
    node.textContent = text;
    node.className = 'eo-status' + (tone ? ' eo-status-' + tone : '');
  }

  function toolButton(label, action, title) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'eo-tool';
    b.textContent = label;
    b.title = title;
    b.setAttribute('data-eo', action);
    return b;
  }

  function renderBar(modal, device, templates) {
    const body = modal.querySelector('.modal-body');
    if (!body) return;
    let bar = modal.querySelector('[data-eo="bar"]');

    if (!templates.length) {
      if (bar) bar.remove();
      return;
    }

    const sig = JSON.stringify([device, templates.map(function (t) { return [t.name, templateColor(t.fields)]; })]);
    if (bar && bar.getAttribute('data-sig') === sig) return;

    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'eo-bar';
      bar.setAttribute('data-eo', 'bar');
      body.insertBefore(bar, body.firstChild);
    }
    bar.setAttribute('data-sig', sig);
    bar.textContent = '';

    const label = document.createElement('span');
    label.className = 'eo-bar-label';
    label.textContent = 'Formatki:';
    bar.appendChild(label);

    templates.forEach(function (t) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'eo-tpl ' + templateColor(t.fields);
      btn.textContent = t.name;
      btn.title = 'Kliknij, aby wypełnić formularz · Shift+klik = usuń formatkę';
      btn.setAttribute('data-eo', 'apply');
      btn.setAttribute('data-tpl', t.name);
      bar.appendChild(btn);
    });

    const status = document.createElement('span');
    status.className = 'eo-status';
    status.setAttribute('data-eo', 'status');
    bar.appendChild(status);

    const tools = document.createElement('span');
    tools.className = 'eo-tools';
    tools.appendChild(toolButton('Eksport JSON', 'export', 'Zapisz wszystkie formatki do pliku JSON'));
    tools.appendChild(toolButton('Import JSON', 'import', 'Wczytaj formatki z pliku JSON'));
    bar.appendChild(tools);

    const file = document.createElement('input');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.style.display = 'none';
    file.setAttribute('data-eo', 'import-file');
    bar.appendChild(file);
  }

  function ensureSaveButton(form) {
    if (form.querySelector('[data-eo="save"]')) return;
    const submitRow = form.querySelector('p.submit') || form;
    const create = submitRow.querySelector('input[type="submit"]');
    const btn = document.createElement('input');
    btn.type = 'button';
    btn.value = 'Zapisz formatkę';
    btn.className = 'eo-save';
    btn.title = 'Zapisuje aktualnie wypełnione pola jako formatkę dla tego modelu urządzenia';
    btn.setAttribute('data-eo', 'save');
    if (create) submitRow.insertBefore(btn, create);
    else submitRow.appendChild(btn);
  }

  /* ------------------------------------------------------------------ *
   *  Zapis / usuwanie / eksport / import
   * ------------------------------------------------------------------ */

  function suggestName(templates) {
    for (let i = 1; i <= MAX_TEMPLATES; i++) {
      const candidate = 'Formatka ' + i;
      if (!templates.some(function (t) { return same(t.name, candidate); })) return candidate;
    }
    return 'Formatka';
  }

  function onSave(modal, form, device) {
    const db = loadDb();
    const key = deviceKey(device);
    const entry = db.devices[key] || (db.devices[key] = { device: device, templates: [] });

    const fields = readFormValues(form);
    if (fields.warranty === 'false' && !norm(fields.warrantyJustification)) {
      fields.warrantyJustification = '-';
      setText(form, 'document[warranty_justification]', '-');
    }
    const actions = readAssignedActions(null);

    const name = norm(window.prompt('Nazwa formatki dla „' + device + '”:', suggestName(entry.templates)));
    if (!name) return;

    const index = entry.templates.findIndex(function (t) { return same(t.name, name); });
    if (index >= 0) {
      if (!window.confirm('Formatka „' + name + '” już istnieje. Nadpisać?')) return;
      entry.templates[index] = { name: name, fields: fields, actions: actions };
    } else {
      if (entry.templates.length >= MAX_TEMPLATES) {
        window.alert('Limit: ' + MAX_TEMPLATES + ' formatek na urządzenie „' + device + '”.\nUsuń którąś (Shift+klik) i spróbuj ponownie.');
        return;
      }
      entry.templates.push({ name: name, fields: fields, actions: actions });
    }

    saveDb(db);
    const fresh = getDeviceEntry(loadDb(), device);
    renderBar(modal, device, fresh ? sortTemplates(fresh.templates) : []);
    setStatus(modal, (index >= 0 ? 'Nadpisano: ' : 'Zapisano: ') + name, 'ok');
  }

  function onDelete(modal, device, name) {
    const db = loadDb();
    const entry = getDeviceEntry(db, device);
    if (!entry) return;
    const index = entry.templates.findIndex(function (t) { return same(t.name, name); });
    if (index < 0) return;
    if (!window.confirm('Usunąć formatkę „' + name + '”?')) return;

    entry.templates.splice(index, 1);
    if (!entry.templates.length) delete db.devices[deviceKey(device)];
    saveDb(db);

    renderBar(modal, device, entry.templates.length ? sortTemplates(entry.templates) : []);
    setStatus(modal, 'Usunięto: ' + name, 'ok');
  }

  async function onApply(modal, form, device, requestId, name, btn) {
    const template = getTemplate(device, name);
    if (!template) { setStatus(modal, 'Nie znaleziono formatki: ' + name, 'warn'); return; }

    const oldText = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'wklejam…'; }
    setStatus(modal, 'Wklejam: ' + name + '…');
    try {
      await applyTemplate(modal, form, requestId, template);
    } catch (e) {
      console.error('[formatki] błąd wklejania', e);
      setStatus(modal, 'Błąd wklejania: ' + (e && e.message ? e.message : e), 'warn');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = oldText; }
    }
    const fresh = getDeviceEntry(loadDb(), device);
    renderBar(modal, device, fresh ? sortTemplates(fresh.templates) : []);
  }

  function onExport() {
    const text = stableStringify(loadDb(), 2);
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'exorigo-formatki.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function onImport(modal, file) {
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const incoming = normalizeDb(JSON.parse(String(reader.result || '{}')));
        const db = loadDb();
        let count = 0;
        Object.keys(incoming.devices).forEach(function (key) {
          const src = incoming.devices[key];
          const dst = db.devices[key] || (db.devices[key] = { device: src.device, templates: [] });
          dst.device = src.device || dst.device;
          src.templates.forEach(function (t) {
            const index = dst.templates.findIndex(function (x) { return same(x.name, t.name); });
            if (index >= 0) dst.templates[index] = t;
            else dst.templates.push(t);
            count++;
          });
          if (dst.templates.length > MAX_TEMPLATES) {
            dst.templates = sortTemplates(dst.templates).slice(0, MAX_TEMPLATES);
          }
        });
        saveDb(db);
        const modal2 = document.getElementById('master_popup_content');
        scan();
        if (modal2) setStatus(modal2, 'Zaimportowano formatek: ' + count, 'ok');
      } catch (e) {
        console.error('[formatki] import nieudany', e);
        window.alert('Nie udało się wczytać pliku JSON: ' + (e && e.message ? e.message : e));
      }
    };
    reader.readAsText(file);
  }

  /* ------------------------------------------------------------------ *
   *  Wpięcie w stronę
   * ------------------------------------------------------------------ */

  function hookWarranty(form) {
    if (form.getAttribute('data-eo-warranty') === '1') return;
    form.setAttribute('data-eo-warranty', '1');
    const select = byName(form, 'document[warranty]');
    if (!select) return;
    select.addEventListener('change', function () {
      if (select.value !== 'false') return;
      const justification = byName(form, 'document[warranty_justification]');
      if (justification && !norm(justification.value)) {
        justification.value = '-';
        fire(justification, ['input', 'change']);
      }
    });
  }

  function scan() {
    const modal = document.getElementById('master_popup_content');
    if (!modal) return;
    const form = modal.querySelector('form[action*="repair_request_expertises?id="]');
    if (!form) return;
    const titleNode = modal.querySelector('.modal-title');
    const device = deviceFromTitle(titleNode ? titleNode.textContent : '');
    if (!device) return;
    if (!repairRequestId(form)) return;

    injectStyles();
    ensureSaveButton(form);
    hookWarranty(form);

    const entry = getDeviceEntry(loadDb(), device);
    renderBar(modal, device, entry ? sortTemplates(entry.templates) : []);
  }

  function boot() {
    injectStyles();
    scan();

    let queued = false;
    const observer = new MutationObserver(function () {
      if (queued) return;
      queued = true;
      setTimeout(function () {
        queued = false;
        try { scan(); } catch (e) { console.error('[formatki]', e); }
      }, 60);
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  /* Zdarzenia – delegowane, bo modal jest przebudowywany przez Turbo. */
  document.addEventListener('click', function (ev) {
    const target = ev.target && ev.target.closest ? ev.target.closest('[data-eo]') : null;
    if (!target) return;
    const kind = target.getAttribute('data-eo');
    if (kind !== 'save' && kind !== 'apply' && kind !== 'export' && kind !== 'import') return;

    const modal = target.closest('#master_popup_content');
    if (!modal) return;
    const form = modal.querySelector('form[action*="repair_request_expertises?id="]');
    if (!form) return;
    const titleNode = modal.querySelector('.modal-title');
    const device = deviceFromTitle(titleNode ? titleNode.textContent : '');
    const requestId = repairRequestId(form);
    if (!device || !requestId) return;

    if (kind === 'save') {
      ev.preventDefault();
      onSave(modal, form, device);
      return;
    }
    if (kind === 'apply') {
      ev.preventDefault();
      const name = target.getAttribute('data-tpl') || '';
      if (ev.shiftKey) { onDelete(modal, device, name); return; }
      onApply(modal, form, device, requestId, name, target);
      return;
    }
    if (kind === 'export') {
      ev.preventDefault();
      onExport();
      return;
    }
    if (kind === 'import') {
      ev.preventDefault();
      const input = modal.querySelector('[data-eo="import-file"]');
      if (input) input.click();
    }
  }, true);

  document.addEventListener('change', function (ev) {
    const input = ev.target;
    if (!input || !input.matches || !input.matches('[data-eo="import-file"]')) return;
    const modal = input.closest('#master_popup_content');
    const file = input.files && input.files[0];
    if (modal && file) onImport(modal, file);
    input.value = '';
  }, true);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
