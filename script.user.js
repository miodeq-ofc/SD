// ==UserScript==
// @name         Exorigo UPOS – Formatki ekspertyz
// @namespace    https://servicedeskv5.exorigo-upos.pl/expertise-templates
// @version      1.1.0
// @description  Gotowe formatki formularza „Expertise for Repair Request”: zapisywanie i wklejanie pól oraz akcji (Assign Action), osobno dla każdego modelu urządzenia. Dane w pliku JSON synchronizowanym z GitHubem.
// @match        https://servicedeskv5.exorigo-upos.pl/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @connect      api.github.com
// @updateURL    https://raw.githubusercontent.com/miodeq-ofc/SD/main/script.user.js
// @downloadURL  https://raw.githubusercontent.com/miodeq-ofc/SD/main/script.user.js
// ==/UserScript==

(function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   *  Konfiguracja
   * ------------------------------------------------------------------ */

  const MAX_TEMPLATES = 5;                                   // maks. formatek na urządzenie
  const STORE_KEY = 'exorigo.expertise.templates.v1';        // klucz w magazynie (JSON)
  const GH_KEY = 'exorigo.github.config.v1';                 // ustawienia synchronizacji z GitHubem
  const GH_DEFAULT = { owner: 'miodeq-ofc', repo: 'SD', branch: 'main', path: 'exorigo-formatki.json', token: '' };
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

  /* ------------------------------------------------------------------ *
   *  GitHub – konfiguracja i klient API
   *  Wszystkie formatki leżą w repozytorium jako jeden plik JSON.
   *  Każdy zapis (i każde usunięcie) formatki = commit tego pliku.
   * ------------------------------------------------------------------ */

  let ghSha = null;        // ostatnio znane sha pliku w repo (ochrona przed konfliktem)
  let ghPulling = false;

  function loadGhConfig() {
    let saved = {};
    const raw = gmGet(GH_KEY);
    if (raw) {
      try { saved = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { saved = {}; }
    }
    const cfg = Object.assign({}, GH_DEFAULT, saved || {});
    cfg.owner = norm(cfg.owner);
    cfg.repo = norm(cfg.repo);
    cfg.branch = norm(cfg.branch) || 'main';
    cfg.path = norm(cfg.path) || 'exorigo-formatki.json';
    cfg.token = String(cfg.token || '').trim();
    return cfg;
  }

  function saveGhConfig(cfg) {
    gmSet(GH_KEY, stableStringify({
      owner: norm(cfg.owner),
      repo: norm(cfg.repo),
      branch: norm(cfg.branch) || 'main',
      path: norm(cfg.path) || 'exorigo-formatki.json',
      token: String(cfg.token || '').trim()
    }, 2));
  }

  function ghReady(cfg) {
    return !!(cfg && cfg.token && cfg.owner && cfg.repo && cfg.path);
  }

  /* Żądanie HTTP: najpierw GM_xmlhttpRequest (omija CORS), potem fetch. */
  function httpJson(method, url, options) {
    const opts = options || {};
    return new Promise(function (resolve, reject) {
      const done = function (status, text) {
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
        resolve({ status: status, text: text || '', json: json });
      };
      if (typeof GM_xmlhttpRequest === 'function') {
        GM_xmlhttpRequest({
          method: method,
          url: url,
          headers: opts.headers || {},
          data: opts.body,
          timeout: 25000,
          onload: function (r) { done(r.status, r.responseText); },
          onerror: function () { reject(new Error('błąd sieci (GitHub)')); },
          ontimeout: function () { reject(new Error('timeout (GitHub)')); }
        });
        return;
      }
      fetch(url, { method: method, headers: opts.headers || {}, body: opts.body })
        .then(function (r) { return r.text().then(function (t) { done(r.status, t); }); })
        .catch(reject);
    });
  }

  function b64encode(text) {
    const bytes = new TextEncoder().encode(String(text));
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function b64decode(b64) {
    const bin = atob(String(b64 || '').replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function ghFileUrl(cfg, withRef) {
    const base = 'https://api.github.com/repos/' + encodeURIComponent(cfg.owner) + '/' + encodeURIComponent(cfg.repo) +
      '/contents/' + cfg.path.split('/').map(encodeURIComponent).join('/');
    return withRef ? base + '?ref=' + encodeURIComponent(cfg.branch) : base;
  }

  function ghHeaders(cfg, json) {
    const h = {
      'Authorization': 'Bearer ' + cfg.token,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (json) h['Content-Type'] = 'application/json';
    return h;
  }

  function ghError(res) {
    if (res && res.json && res.json.message) return res.json.message;
    return (res && res.text ? res.text.slice(0, 160) : '') || 'brak szczegółów';
  }

  /* Odczyt pliku JSON z repo. Brak pliku (404) to nie błąd – po prostu null. */
  async function ghRead(cfg) {
    const res = await httpJson('GET', ghFileUrl(cfg, true), { headers: ghHeaders(cfg) });
    if (res.status === 404) return { db: null, sha: null };
    if (res.status !== 200) throw new Error('GitHub ' + res.status + ': ' + ghError(res));
    const data = res.json || {};
    const text = data.content ? b64decode(data.content) : '';
    let db = null;
    if (text) {
      try { db = normalizeDb(JSON.parse(text)); }
      catch (e) { throw new Error('plik w repo nie jest poprawnym JSON-em'); }
    }
    return { db: db, sha: data.sha || null };
  }

  /* Zapis pliku JSON do repo (commit). Przy konflikcie sha – jedna ponowna próba. */
  async function ghWrite(db, message) {
    const cfg = loadGhConfig();
    if (!ghReady(cfg)) throw new Error('brak konfiguracji GitHub (repo/token)');
    const text = stableStringify(db, 2);
    let sha = ghSha;
    if (sha === null) {
      const cur = await ghRead(cfg);
      sha = cur.sha;
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const body = { message: message, content: b64encode(text), branch: cfg.branch };
      if (sha) body.sha = sha;
      const res = await httpJson('PUT', ghFileUrl(cfg, false), {
        headers: ghHeaders(cfg, true),
        body: JSON.stringify(body)
      });
      if (res.status === 200 || res.status === 201) {
        ghSha = (res.json && res.json.content && res.json.content.sha) || sha;
        return ghSha;
      }
      if ((res.status === 409 || res.status === 422) && attempt === 0) {
        const cur = await ghRead(cfg);
        sha = cur.sha;   // plik zmienił się w międzyczasie – próbujemy jeszcze raz
        continue;
      }
      throw new Error('GitHub ' + res.status + ': ' + ghError(res));
    }
    throw new Error('konflikt wersji pliku');
  }

  /* Scalanie: dane z repo są ważniejsze, ale lokalne dodatki nie giną. */
  function mergeRemote(remote) {
    const local = loadDb();
    Object.keys(remote.devices).forEach(function (key) {
      const src = remote.devices[key];
      const dst = local.devices[key] || (local.devices[key] = { device: src.device, templates: [] });
      dst.device = src.device || dst.device;
      src.templates.forEach(function (t) {
        const i = dst.templates.findIndex(function (x) { return same(x.name, t.name); });
        if (i >= 0) dst.templates[i] = t;
        else dst.templates.push(t);
      });
    });
    saveDb(local);
    return local;
  }

  function syncBadge(modal, text, tone) {
    const node = modal && modal.querySelector('[data-eo="sync"]');
    if (!node) return;
    node.textContent = text;
    node.className = 'eo-sync' + (tone ? ' eo-sync-' + tone : '');
    node.title = text;
  }

  async function syncPush(modal, message) {
    const cfg = loadGhConfig();
    if (!ghReady(cfg)) { syncBadge(modal, 'GitHub: uzupełnij token', 'warn'); return; }
    syncBadge(modal, 'GitHub: zapisuję…');
    try {
      await ghWrite(loadDb(), message);
      syncBadge(modal, 'GitHub: zapisano ✓', 'ok');
    } catch (e) {
      console.error('[formatki] GitHub – błąd zapisu', e);
      syncBadge(modal, 'GitHub: błąd – ' + (e && e.message ? e.message : e), 'warn');
    }
  }

  async function syncPull(modal) {
    const cfg = loadGhConfig();
    if (!ghReady(cfg) || ghPulling) return;
    ghPulling = true;
    syncBadge(modal, 'GitHub: pobieram…');
    try {
      const cur = await ghRead(cfg);
      ghSha = cur.sha;
      if (cur.db) {
        mergeRemote(cur.db);
        scan();
        syncBadge(document.getElementById('master_popup_content') || modal, 'GitHub: aktualne', 'ok');
      } else {
        syncBadge(modal, 'GitHub: plik powstanie przy zapisie', 'warn');
      }
    } catch (e) {
      console.error('[formatki] GitHub – błąd odczytu', e);
      syncBadge(modal, 'GitHub: błąd – ' + (e && e.message ? e.message : e), 'warn');
    } finally {
      ghPulling = false;
    }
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
      '.eo-tpl-wrap{display:inline-flex;align-items:stretch;border-radius:16px;border:1px solid rgba(16,35,58,.18);',
      'background:#e8eef6;overflow:hidden;transition:filter .12s ease,box-shadow .12s ease;}',
      '.eo-tpl-wrap:hover{filter:brightness(.97);box-shadow:0 1px 3px rgba(16,35,58,.18);}',
      '.eo-tpl-wrap.eo-blue{background:#c3e6fa;border-color:#8ec9e8;}',
      '.eo-tpl-wrap.eo-green{background:#c9ecc8;border-color:#8fd08d;}',
      '.eo-tpl-wrap.eo-red{background:#f8c9c9;border-color:#e59a9a;}',
      '.eo-tpl{background:transparent;border:0;border-radius:0;padding:4px 4px 4px 13px;font-size:13px;',
      'font-family:inherit;cursor:pointer;color:#12293f;}',
      '.eo-tpl:active{transform:translateY(1px);}',
      '.eo-tpl[disabled]{opacity:.55;cursor:progress;}',
      '.eo-tpl-x{background:transparent;border:0;border-left:1px solid rgba(16,35,58,.16);padding:0 8px;',
      'font-size:14px;line-height:1;font-family:inherit;color:#63768a;cursor:pointer;}',
      '.eo-tpl-x:hover{background:rgba(176,43,43,.18);color:#8c1f1f;}',
      '.eo-empty{font-size:12px;color:#6a7c8e;font-style:italic;}',
      '.eo-status{font-size:12px;color:#4a5b6d;}',
      '.eo-status-ok{color:#2c7a3f;}',
      '.eo-status-warn{color:#b3541e;}',
      '.eo-sync{font-size:11px;color:#4a5b6d;background:#e9eff7;border:1px solid #d5e0ec;border-radius:10px;',
      'padding:1px 8px;max-width:330px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.eo-sync:empty{display:none;}',
      '.eo-sync-ok{color:#2c7a3f;background:#e7f5e9;border-color:#bfe0c6;}',
      '.eo-sync-warn{color:#b3541e;background:#fdf0e5;border-color:#f0d3b6;}',
      '.eo-gh{margin:0 0 12px;padding:10px 12px;background:#fbfdff;border:1px solid #d8e2ec;border-radius:8px;font-size:12px;}',
      '.eo-gh[hidden]{display:none;}',
      '.eo-gh-row{display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;}',
      '.eo-gh-row label{min-width:150px;color:#5a6b7d;}',
      '.eo-gh-row input{flex:1 1 auto;max-width:320px;padding:3px 6px;border:1px solid #cfdae6;border-radius:4px;',
      'font-family:inherit;font-size:12px;}',
      '.eo-gh-title{font-weight:700;color:#12293f;font-size:13px;}',
      '.eo-gh-hint{color:#6a7c8e;margin:2px 0 8px;max-width:620px;line-height:1.35;}',
      '.eo-gh-btn{background:#fff;border:1px solid #cfdae6;border-radius:6px;padding:3px 10px;font-family:inherit;',
      'font-size:12px;color:#33475b;cursor:pointer;}',
      '.eo-gh-btn:hover{background:#eef4fa;}',
      '.eo-gh-primary{background:#2767a8;border-color:#2767a8;color:#fff;}',
      '.eo-gh-primary:hover{background:#1f568d;}',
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
      const wrap = document.createElement('span');
      wrap.className = 'eo-tpl-wrap ' + templateColor(t.fields);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'eo-tpl';
      btn.textContent = t.name;
      btn.title = 'Kliknij, aby wypełnić formularz';
      btn.setAttribute('data-eo', 'apply');
      btn.setAttribute('data-tpl', t.name);

      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'eo-tpl-x';
      x.textContent = '×';
      x.title = 'Usuń formatkę „' + t.name + '”';
      x.setAttribute('data-eo', 'delete');
      x.setAttribute('data-tpl', t.name);

      wrap.appendChild(btn);
      wrap.appendChild(x);
      bar.appendChild(wrap);
    });

    if (!templates.length) {
      const empty = document.createElement('span');
      empty.className = 'eo-empty';
      empty.textContent = 'brak – wypełnij formularz i kliknij „Zapisz formatkę”';
      bar.appendChild(empty);
    }

    const status = document.createElement('span');
    status.className = 'eo-status';
    status.setAttribute('data-eo', 'status');
    bar.appendChild(status);

    const sync = document.createElement('span');
    sync.className = 'eo-sync';
    sync.setAttribute('data-eo', 'sync');
    bar.appendChild(sync);

    const tools = document.createElement('span');
    tools.className = 'eo-tools';
    tools.appendChild(toolButton('GitHub', 'gh-open', 'Ustawienia synchronizacji z GitHubem (repo, token)'));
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

  /* ------------------------------------------------------------------ *
   *  Panel ustawień GitHub
   * ------------------------------------------------------------------ */

  function ghPanelStatus(panel, text, tone) {
    const node = panel && panel.querySelector('[data-eo="gh-status"]');
    if (!node) return;
    node.textContent = text;
    node.className = 'eo-status' + (tone ? ' eo-status-' + tone : '');
  }

  function readGhPanel(panel) {
    const repoRaw = norm((panel.querySelector('[data-gh="repo"]') || {}).value).replace(/\.git$/i, '');
    const branch = norm((panel.querySelector('[data-gh="branch"]') || {}).value) || 'main';
    const filePath = norm((panel.querySelector('[data-gh="path"]') || {}).value) || 'exorigo-formatki.json';
    const token = String((panel.querySelector('[data-gh="token"]') || {}).value || '').trim();
    const m = repoRaw.match(/^([^\/\s]+)\/([^\/\s]+)$/);
    if (!m) { ghPanelStatus(panel, 'Repo w formacie właściciel/nazwa', 'warn'); return null; }
    if (!token) { ghPanelStatus(panel, 'Podaj token GitHub', 'warn'); return null; }
    return { owner: m[1], repo: m[2], branch: branch, path: filePath, token: token };
  }

  function openGhPanel(modal) {
    if (!modal) return;
    let panel = modal.querySelector('[data-eo="gh-panel"]');
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'eo-gh';
      panel.setAttribute('data-eo', 'gh-panel');
      panel.innerHTML = [
        '<div class="eo-gh-row"><span class="eo-gh-title">GitHub – gdzie zapisywać formatki</span></div>',
        '<div class="eo-gh-row"><label>Repo (właściciel/nazwa)</label>',
        '<input data-gh="repo" type="text" spellcheck="false" placeholder="miodeq-ofc/SD"></div>',
        '<div class="eo-gh-row"><label>Gałąź</label>',
        '<input data-gh="branch" type="text" spellcheck="false" placeholder="main"></div>',
        '<div class="eo-gh-row"><label>Plik JSON w repo</label>',
        '<input data-gh="path" type="text" spellcheck="false" placeholder="exorigo-formatki.json"></div>',
        '<div class="eo-gh-row"><label>Token GitHub</label>',
        '<input data-gh="token" type="password" spellcheck="false" autocomplete="off"></div>',
        '<div class="eo-gh-hint">Token (fine-grained PAT, uprawnienie „Contents: Read and write” tylko do tego repo) trzyma się lokalnie w Tampermonkey – nie trafia do repo ani do kodu strony. Każde kliknięcie „Zapisz formatkę” i każde usunięcie robi commit pliku JSON.</div>',
        '<div class="eo-gh-row eo-gh-actions">',
        '<button type="button" class="eo-gh-btn eo-gh-primary" data-eo="gh-save">Zapisz ustawienia</button>',
        '<button type="button" class="eo-gh-btn" data-eo="gh-test">Test połączenia</button>',
        '<button type="button" class="eo-gh-btn" data-eo="gh-close">Zamknij</button>',
        '<span class="eo-status" data-eo="gh-status"></span>',
        '</div>'
      ].join('');
      (modal.querySelector('.modal-body') || modal).appendChild(panel);
    }

    const cfg = loadGhConfig();
    panel.querySelector('[data-gh="repo"]').value = cfg.owner && cfg.repo ? cfg.owner + '/' + cfg.repo : '';
    panel.querySelector('[data-gh="branch"]').value = cfg.branch || 'main';
    panel.querySelector('[data-gh="path"]').value = cfg.path || 'exorigo-formatki.json';
    panel.querySelector('[data-gh="token"]').value = cfg.token || '';
    panel.hidden = false;
    ghPanelStatus(panel, ghReady(cfg) ? 'Skonfigurowane' : 'Uzupełnij dane i kliknij „Zapisz ustawienia”', ghReady(cfg) ? 'ok' : '');
  }

  async function ghTest(modal, panel) {
    const cfg = readGhPanel(panel);
    if (!cfg) return;
    ghPanelStatus(panel, 'Sprawdzam…');
    try {
      const cur = await ghRead(cfg);
      ghSha = cur.sha;
      ghPanelStatus(panel, cur.db
        ? 'OK – plik w repo znaleziony (' + Object.keys(cur.db.devices).length + ' urządzeń)'
        : 'OK – pliku jeszcze nie ma, powstanie przy pierwszym zapisie', 'ok');
    } catch (e) {
      ghPanelStatus(panel, 'Błąd: ' + (e && e.message ? e.message : e), 'warn');
    }
  }

  async function ghConnect(modal, panel) {
    const cfg = readGhPanel(panel);
    if (!cfg) return;
    saveGhConfig(cfg);
    ghSha = null;
    ghPanelStatus(panel, 'Łączę i zapisuję…');
    try {
      const cur = await ghRead(cfg);
      ghSha = cur.sha;
      if (cur.db) mergeRemote(cur.db);
      await ghWrite(loadDb(), 'Formatki: konfiguracja synchronizacji');
      ghPanelStatus(panel, 'Gotowe – formatki są w repo', 'ok');
      scan();
      syncBadge(document.getElementById('master_popup_content') || modal, 'GitHub: zapisano ✓', 'ok');
    } catch (e) {
      console.error('[formatki] GitHub – błąd konfiguracji', e);
      ghPanelStatus(panel, 'Błąd: ' + (e && e.message ? e.message : e), 'warn');
    }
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
        window.alert('Limit: ' + MAX_TEMPLATES + ' formatek na urządzenie „' + device + '”.\nUsuń którąś (× przy formatce) i spróbuj ponownie.');
        return;
      }
      entry.templates.push({ name: name, fields: fields, actions: actions });
    }

    saveDb(db);
    const fresh = getDeviceEntry(loadDb(), device);
    renderBar(modal, device, fresh ? sortTemplates(fresh.templates) : []);
    setStatus(modal, (index >= 0 ? 'Nadpisano: ' : 'Zapisano: ') + name, 'ok');
    syncPush(modal, 'Formatki: ' + (index >= 0 ? 'nadpisano' : 'dodano') + ' „' + name + '” (' + device + ')');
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

    renderBar(modal, device, sortTemplates(entry.templates));
    setStatus(modal, 'Usunięto: ' + name, 'ok');
    syncPush(modal, 'Formatki: usunięto „' + name + '” (' + device + ')');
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
        if (modal2) {
          setStatus(modal2, 'Zaimportowano formatek: ' + count, 'ok');
          syncPush(modal2, 'Formatki: import JSON');
        }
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

    /* Przy otwarciu okna raz ściągamy aktualny stan z GitHuba. */
    if (!modal.hasAttribute('data-eo-pulled')) {
      modal.setAttribute('data-eo-pulled', '1');
      if (ghReady(loadGhConfig())) syncPull(modal);
    }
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

    /* Ustawienia GitHub – działają niezależnie od formularza. */
    if (kind === 'gh-open' || kind === 'gh-save' || kind === 'gh-test' || kind === 'gh-close') {
      ev.preventDefault();
      const ghModal = target.closest('#master_popup_content') || document.getElementById('master_popup_content');
      if (!ghModal) return;
      const panel = ghModal.querySelector('[data-eo="gh-panel"]');
      if (kind === 'gh-open') { openGhPanel(ghModal); return; }
      if (kind === 'gh-close') { if (panel) panel.hidden = true; return; }
      if (!panel) return;
      if (kind === 'gh-save') ghConnect(ghModal, panel);
      else ghTest(ghModal, panel);
      return;
    }

    if (kind !== 'save' && kind !== 'apply' && kind !== 'delete' && kind !== 'export' && kind !== 'import') return;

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
      onApply(modal, form, device, requestId, target.getAttribute('data-tpl') || '', target);
      return;
    }
    if (kind === 'delete') {
      ev.preventDefault();
      onDelete(modal, device, target.getAttribute('data-tpl') || '');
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

  try {
    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('Formatki ekspertyz – ustawienia GitHub', function () {
        const modal = document.getElementById('master_popup_content');
        if (modal) openGhPanel(modal);
        else window.alert('Otwórz najpierw okno „Expertise for Repair Request”, potem ustawienia GitHub.');
      });
    }
  } catch (e) { /* ignoruj */ }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
