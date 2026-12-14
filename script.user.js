// ==UserScript==
// @name  Exorigo UPOS - SD
// @namespace    https://servicedeskv5.exorigo-upos.pl/expertise-templates
// @version  1.8.0
// @description  Formatki ekspertyz dla modelu urządzenia
// @match        https://servicedeskv5.exorigo-upos.pl/*
// @match        https://servicedesk.exorigo-upos.pl/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @connect      api.github.com
// @updateURL    https://raw.githubusercontent.com/miodeq-ofc/SD/main/script.user.js
// @downloadURL  https://raw.githubusercontent.com/miodeq-ofc/SD/main/script.user.js
// ==/UserScript==

/* ---- Nawigacja: ukrywanie wybranych pozycji menu ---- */
(function () {
  'use strict';

  // Pozycje menu do ukrycia. Aby przywrocic pozycje, zakomentuj jej linijke (dopisz // na poczatku).
  var UKRYTE_POZYCJE = [
    '/problems',            // Problems
    '/service_catalogues',  // Service Catalogues
    '/location_mids',       // MIDs
    '/tids',                // TIDs
    '/workgroups'           // Workgroups
  ];

  function czyUkryta(href) {
    var sciezka = href;
    try {
      sciezka = new URL(href, location.href).pathname;
    } catch (e) { }
    sciezka = String(sciezka).replace(/\/+$/, '').toLowerCase();
    for (var i = 0; i < UKRYTE_POZYCJE.length; i++) {
      var poz = String(UKRYTE_POZYCJE[i] || '').replace(/\/+$/, '').toLowerCase();
      if (!poz) continue;
      if (sciezka === poz || sciezka.indexOf(poz + '/') === 0) return true;
    }
    return false;
  }

  function ukryj() {
    var linki = document.querySelectorAll('#nav li a[href]');
    for (var i = 0; i < linki.length; i++) {
      if (!czyUkryta(linki[i].getAttribute('href'))) continue;
      var li = linki[i].closest('li');
      if (li && li.style.display !== 'none') li.style.display = 'none';
    }
  }

  ukryj();
  document.addEventListener('DOMContentLoaded', ukryj);
  document.addEventListener('turbo:load', ukryj);
  document.addEventListener('turbo:frame-load', ukryj);
  setInterval(ukryj, 2000);
})();

/* ---- Efektywnosc: procenty dni, karta dzis, srednia ---- */
(function () {
    'use strict';

    if (location.hostname !== 'servicedeskv5.exorigo-upos.pl') return;

    var PROGI = [
        { min: 106, premia: 30, color: '#15803d' },
        { min: 101, premia: 25, color: '#16a34a' },
        { min: 96, premia: 20, color: '#ca8a04' },
        { min: 92, premia: 15, color: '#ea580c' },
        { min: 87, premia: 10, color: '#d97706' },
        { min: 83, premia: 5, color: '#ca8a04' },
        { min: 0, premia: 0, color: '#dc2626' }
    ];

    function procentZTekstu(tekst) {
        var p = tekst.indexOf('%');
        if (p < 0) return null;
        var i = p - 1;
        while (i >= 0 && tekst.charAt(i) === ' ') i--;
        var end = i + 1;
        while (i >= 0) {
            var c = tekst.charAt(i);
            var cyfra = c >= '0' && c <= '9';
            if (cyfra || c === '.' || c === ',' || c === '-') i--;
            else break;
        }
        var surowy = tekst.slice(i + 1, end);
        if (!surowy) return null;
        var v = parseFloat(surowy.split(',').join('.'));
        return isFinite(v) ? v : null;
    }

    function aktualizuj() {
        var tabele = document.querySelectorAll('.zss-eu-table');
        for (var t = 0; t < tabele.length; t++) {
            var tabela = tabele[t];
            var naglowki = tabela.querySelectorAll('thead th');
            var index = -1;
            for (var h = 0; h < naglowki.length; h++) {
                if ((naglowki[h].textContent || '').indexOf('Normatyw') !== -1) { index = h; break; }
            }
            if (index === -1) continue;
            var wiersze = tabela.querySelectorAll('tbody tr');
            for (var r = 0; r < wiersze.length; r++) {
                var komorka = wiersze[r].querySelectorAll(':scope > td')[index];
                if (!komorka) continue;
                if (!komorka.dataset.originalText) komorka.dataset.originalText = (komorka.textContent || '').trim();
                var tekst = komorka.dataset.originalText;
                var procent = procentZTekstu(tekst);
                if (procent === null) continue;
                var prog = null;
                for (var q = 0; q < PROGI.length; q++) {
                    if (procent >= PROGI[q].min) { prog = PROGI[q]; break; }
                }
                if (!prog) continue;
                var wynik = tekst + '|' + prog.premia + '|' + prog.color;
                if (komorka.dataset.renderedResult === wynik) continue;
                komorka.dataset.renderedResult = wynik;
                while (komorka.firstChild) komorka.removeChild(komorka.firstChild);
                var oryginal = document.createElement('span');
                oryginal.textContent = tekst;
                oryginal.style.color = prog.color;
                oryginal.style.fontWeight = '500';
                var premia = document.createElement('span');
                premia.textContent = ' ' + prog.premia + '%';
                premia.style.color = prog.color;
                premia.style.fontWeight = '700';
                premia.style.fontSize = '1.12em';
                komorka.appendChild(oryginal);
                komorka.appendChild(premia);
            }
        }
    }

    var MINUT_DZIEN = 8 * 60;

    function czasNaMinuty(tekst) {
        var m = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(tekst || '');
        if (!m) return null;
        return parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + (m[3] ? parseInt(m[3], 10) / 60 : 0);
    }

    function progDla(procent) {
        for (var i = 0; i < PROGI.length; i++) {
            if (procent >= PROGI[i].min) return PROGI[i];
        }
        return PROGI[PROGI.length - 1];
    }

    function indeksKolumny(tabela, szukane) {
        var naglowki = tabela.querySelectorAll('thead th');
        for (var i = 0; i < naglowki.length; i++) {
            if ((naglowki[i].textContent || '').indexOf(szukane) !== -1) return i;
        }
        return -1;
    }

    function dwa(n) {
        return n < 10 ? '0' + n : String(n);
    }

    function dzisIso() {
        var d = new Date();
        return d.getFullYear() + '-' + dwa(d.getMonth() + 1) + '-' + dwa(d.getDate());
    }

    function czesci(tekst) {
        return (tekst || '').split('/').map(function (x) { return x.trim(); });
    }

    function wstawStylDni() {
        if (document.getElementById('eo-dzis-style')) return;
        var styl = document.createElement('style');
        styl.id = 'eo-dzis-style';
        styl.textContent = [
            '#eo-dzis{margin:0 0 14px;padding:14px 16px;border:1px solid #d8e2ec;border-radius:12px;',
            'background:linear-gradient(180deg,#f7fafd,#eef4fa);box-shadow:0 1px 3px rgba(16,35,58,.1);',
            'font-family:inherit;color:#12293f;}',
            '#eo-dzis-head{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:10px;}',
            '#eo-dzis-title{font-size:15px;font-weight:700;}',
            '#eo-dzis-date{font-size:12px;color:#63768a;}',
            '#eo-dzis-grid{display:flex;flex-wrap:wrap;gap:8px;}',
            '#eo-dzis-grid > div{flex:1 1 130px;background:#fff;border:1px solid #e2eaf2;border-radius:9px;padding:8px 10px;}',
            '#eo-dzis-grid span{display:block;}',
            '.eo-dzis-etykieta{font-size:10px;text-transform:uppercase;letter-spacing:.5px;color:#75879a;margin-bottom:2px;}',
            '.eo-dzis-wartosc{font-size:15px;font-weight:600;}',
            '.eo-dzis-maly{font-size:12px;color:#63768a;}',
            '#eo-dzis-stopka{margin-top:11px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;',
            'border-top:1px dashed #d3e0ec;padding-top:9px;}',
            '#eo-dzis-procent{font-size:23px;font-weight:700;line-height:1;}',
            '#eo-srednia{margin:0 0 10px;padding:6px 10px;border:1px solid #d8e2ec;border-radius:8px;',
            'background:#f7fafd;font-size:12px;color:#63768a;}',
            '#eo-srednia b{font-size:13px;color:#12293f;}',
            '.eo-srednia-premia{display:inline-flex;align-items:center;color:#fff;font-size:11px;font-weight:700;',
            'padding:2px 8px;border-radius:10px;margin-left:6px;vertical-align:middle;white-space:nowrap;}'
        ].join('');
        (document.head || document.documentElement).appendChild(styl);
    }

    function kafel(etykieta, wartosc) {
        var box = document.createElement('div');
        var e = document.createElement('span');
        e.className = 'eo-dzis-etykieta';
        e.textContent = etykieta;
        var w = document.createElement('span');
        w.className = 'eo-dzis-wartosc';
        w.textContent = wartosc;
        box.appendChild(e);
        box.appendChild(w);
        return box;
    }

    function rysujKarte(wiersz, kol, dzis) {
        var kontener = document.getElementById('index_table_container');
        if (!kontener || !kontener.parentNode) return;
        var podpis = dzis + '|' + (wiersz ? (wiersz.textContent || '') : '');
        var karta = document.getElementById('eo-dzis');
        if (karta && karta.dataset.podpis === podpis) return;
        if (!karta) {
            karta = document.createElement('div');
            karta.id = 'eo-dzis';
            kontener.parentNode.insertBefore(karta, document.getElementById('eo-srednia') || kontener);
        }
        karta.dataset.podpis = podpis;
        while (karta.firstChild) karta.removeChild(karta.firstChild);

        var naglowek = document.createElement('div');
        naglowek.id = 'eo-dzis-head';
        var tytul = document.createElement('span');
        tytul.id = 'eo-dzis-title';
        tytul.textContent = 'Efektywność dziś';
        var data = document.createElement('span');
        data.id = 'eo-dzis-date';
        var d = new Date();
        data.textContent = dwa(d.getDate()) + '.' + dwa(d.getMonth() + 1) + '.' + d.getFullYear();
        naglowek.appendChild(tytul);
        naglowek.appendChild(data);
        karta.appendChild(naglowek);

        if (!wiersz) {
            var brak = document.createElement('div');
            brak.className = 'eo-dzis-maly';
            brak.textContent = 'Brak wpisów na dziś.';
            karta.appendChild(brak);
            return;
        }

        var komorki = wiersz.querySelectorAll(':scope > td');
        var odczyt = function (klucz) {
            var i = kol[klucz];
            if (i < 0 || !komorki[i]) return '';
            if (komorki[i].dataset && komorki[i].dataset.eoDni) return komorki[i].dataset.eoDni;
            return (komorki[i].textContent || '').trim();
        };
        var czasLubPusto = function (lista) {
            return lista[1] && lista[1] !== '00:00:00' ? lista[1] : '';
        };

        var normatyw = odczyt('norma') || '00:00:00';
        var minuty = czasNaMinuty(normatyw) || 0;
        var procent = Math.round(minuty / MINUT_DZIEN * 100);
        var prog = progDla(procent);
        var rr = czesci(odczyt('rr'));
        var ci = czesci(odczyt('ci'));
        var zadania = czesci(odczyt('task'));

        var siatka = document.createElement('div');
        siatka.id = 'eo-dzis-grid';
        var maWartosc = function (lista) {
            for (var i = 0; i < lista.length; i++) {
                if (parseInt(lista[i] || '0', 10) > 0) return true;
                if (lista[i] && lista[i] !== '00:00:00' && lista[i].indexOf(':') !== -1) return true;
            }
            return false;
        };
        siatka.appendChild(kafel('Normatyw', normatyw));
        if (maWartosc(rr)) siatka.appendChild(kafel('RR', rr[0] || '0'));
        if (maWartosc(ci)) siatka.appendChild(kafel('CI', ci[0] || '0'));
        if (maWartosc(zadania)) siatka.appendChild(kafel('Zadania', zadania[0] || '0'));
        karta.appendChild(siatka);

        var stopka = document.createElement('div');
        stopka.id = 'eo-dzis-stopka';
        var duzy = document.createElement('span');
        duzy.id = 'eo-dzis-procent';
        duzy.style.color = prog.color;
        duzy.textContent = procent + '%';
        var etykieta = document.createElement('span');
        etykieta.className = 'eo-dzis-maly';
        etykieta.textContent = 'efektywność dnia';
        stopka.appendChild(duzy);
        stopka.appendChild(etykieta);
        karta.appendChild(stopka);
    }

    function malujDni() {
        if (location.pathname.indexOf('index_per_user') === -1) return;
        var tabela = document.querySelector('#index_table_container table');
        if (!tabela) return;
        var kolNorma = indeksKolumny(tabela, 'Normative');
        if (kolNorma === -1) kolNorma = indeksKolumny(tabela, 'Normatyw');
        if (kolNorma === -1) return;
        var kol = {
            rr: indeksKolumny(tabela, 'RR'),
            ci: indeksKolumny(tabela, 'CI'),
            task: indeksKolumny(tabela, 'Task'),
            norma: kolNorma
        };
        wstawStylDni();

        var dzis = dzisIso();
        var wiersze = tabela.querySelectorAll('tbody tr');
        var wierszDzis = null;
        var procenty = [];
        for (var r = 0; r < wiersze.length; r++) {
            var komorka = wiersze[r].querySelectorAll(':scope > td')[kolNorma];
            if (!komorka) continue;
            if (!komorka.dataset.eoDni) komorka.dataset.eoDni = (komorka.textContent || '').trim();
            var tekst = komorka.dataset.eoDni;
            var komorkaDaty = wiersze[r].querySelector('td');
            if (komorkaDaty && (komorkaDaty.textContent || '').trim() === dzis) wierszDzis = wiersze[r];
            if (tekst.indexOf('%') !== -1) continue;
            var minuty = czasNaMinuty(tekst);
            if (minuty === null || minuty < 1) continue;
            var procent = Math.round(minuty / MINUT_DZIEN * 100);
            procenty.push(procent);
            var prog = progDla(procent);
            var wynik = tekst + '|' + procent + '|' + prog.color;
            if (komorka.dataset.eoDniWynik === wynik) continue;
            komorka.dataset.eoDniWynik = wynik;
            while (komorka.firstChild) komorka.removeChild(komorka.firstChild);
            var czas = document.createElement('span');
            czas.textContent = tekst;
            czas.style.color = prog.color;
            czas.style.fontWeight = '500';
            var proc = document.createElement('span');
            proc.textContent = ' ' + procent + '%';
            proc.style.color = prog.color;
            proc.style.fontWeight = '700';
            proc.style.fontSize = '1.12em';
            komorka.appendChild(czas);
            komorka.appendChild(proc);
        }

        rysujSrednia(procenty);
        rysujKarte(wierszDzis, kol, dzis);
    }

    function rysujSrednia(procenty) {
        var kontener = document.getElementById('index_table_container');
        if (!kontener || !kontener.parentNode) return;
        var div = document.getElementById('eo-srednia');
        if (!div) {
            div = document.createElement('div');
            div.id = 'eo-srednia';
            var kartaEl = document.getElementById('eo-dzis');
            kontener.parentNode.insertBefore(div, kartaEl ? kartaEl.nextSibling : kontener);
        }
        var podpis = procenty.join(',');
        if (div.dataset.podpis === podpis) return;
        div.dataset.podpis = podpis;
        while (div.firstChild) div.removeChild(div.firstChild);
        if (!procenty.length) return;
        var suma = 0;
        for (var i = 0; i < procenty.length; i++) suma += procenty[i];
        var srednia = Math.round(suma / procenty.length);
        var mocny = document.createElement('b');
        mocny.textContent = srednia + '%';
        div.appendChild(document.createTextNode('Średnia z ' + procenty.length + ' dni: '));
        div.appendChild(mocny);
        var prog = progDla(srednia);
        var chip = document.createElement('span');
        chip.className = 'eo-srednia-premia';
        chip.style.background = prog.color;
        chip.title = 'Szacowana premia ze średniej';
        chip.textContent = 'premia ' + prog.premia + '%';
        div.appendChild(chip);
        var nota = document.createElement('span');
        nota.textContent = ' (nie liczy urlopów i nieobecności planowanych, np. L4)';
        div.appendChild(nota);
    }

    function czyModalComponents(modal) {
        var tekst = modal.textContent || '';
        return modal.classList.contains('modal') &&
            tekst.indexOf('Components') !== -1 &&
            tekst.indexOf('Remember to add components to the document') !== -1 &&
            tekst.indexOf('Close') !== -1;
    }

    function blokujComponents() {
        var modale = document.querySelectorAll('.modal');
        for (var i = 0; i < modale.length; i++) {
            if (czyModalComponents(modale[i])) modale[i].remove();
        }
        if (document.querySelector('.modal.show')) return;
        var tla = document.querySelectorAll('.modal-backdrop');
        for (var j = 0; j < tla.length; j++) tla[j].remove();
        var b = document.body;
        if (!b) return;
        b.classList.remove('modal-open');
        b.style.removeProperty('overflow');
        b.style.removeProperty('padding-right');
    }

    new MutationObserver(function () { blokujComponents(); }).observe(document.documentElement, { childList: true, subtree: true });

    blokujComponents();
    aktualizuj();
    malujDni();
    document.addEventListener('turbo:load', function () { blokujComponents(); aktualizuj(); malujDni(); });
    document.addEventListener('turbo:render', function () { aktualizuj(); malujDni(); });
    document.addEventListener('turbo:frame-load', function () { aktualizuj(); malujDni(); });
    setInterval(function () { aktualizuj(); malujDni(); }, 1000);
})();


(function () {
  'use strict';

  if (location.hostname !== 'servicedeskv5.exorigo-upos.pl') return;

  const MAX_TEMPLATES = 5;
  const STORE_KEY = 'exorigo.expertise.templates.v1';
  const GH_KEY = 'exorigo.github.config.v1';
  const GH_DEFAULT = { owner: 'miodeq-ofc', repo: 'SD', branch: 'main', path: 'exorigo-formatki.json', token: '' };
  const SYNC_INTERVAL_MS = 10 * 60 * 1000;
  const PAGE = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  let memoryStore = null;

  function gmGet(key) {
    try {
      if (typeof GM_getValue === 'function') {
        const v = GM_getValue(key, null);
        if (v !== null && v !== undefined) return v;
      }
    } catch (e) { }
    try {
      const v = window.localStorage.getItem(key);
      if (v !== null) return v;
    } catch (e) { }
    return memoryStore;
  }

  function gmSet(key, value) {
    try {
      if (typeof GM_setValue === 'function') { GM_setValue(key, value); return; }
    } catch (e) { }
    try { window.localStorage.setItem(key, value); return; } catch (e) { }
    memoryStore = value;
  }

  let ghSha = null;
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
        sha = cur.sha;
        continue;
      }
      throw new Error('GitHub ' + res.status + ': ' + ghError(res));
    }
    throw new Error('konflikt wersji pliku');
  }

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
    if (!ghReady(cfg)) return;
    try {
      await ghWrite(loadDb(), message);
      syncBadge(modal, '');
    } catch (e) {
      console.error('[formatki] GitHub – błąd zapisu', e);
      syncBadge(modal, 'błąd GitHub', 'warn');
    }
  }

  async function syncPull(modal) {
    const cfg = loadGhConfig();
    if (!ghReady(cfg) || ghPulling) return;
    ghPulling = true;
    try {
      const cur = await ghRead(cfg);
      ghSha = cur.sha;
      if (cur.db) {
        mergeRemote(cur.db);
        scan();
      }
      syncBadge(document.getElementById('master_popup_content') || modal, '');
    } catch (e) {
      console.error('[formatki] GitHub – błąd odczytu', e);
      syncBadge(modal, 'błąd GitHub', 'warn');
    } finally {
      ghPulling = false;
    }
  }

  let toastTimer = null;

  function toast(text, tone) {
    let node = document.getElementById('eo-toast');
    if (!node) {
      node = document.createElement('div');
      node.id = 'eo-toast';
      node.className = 'eo-toast';
      (document.body || document.documentElement).appendChild(node);
    }
    node.textContent = text;
    node.className = 'eo-toast' + (tone === 'warn' ? ' eo-toast-warn' : '');
    void node.offsetWidth;
    node.classList.add('eo-toast-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.classList.remove('eo-toast-show'); }, 2000);
  }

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

  const SKIP_CONTROL = /^(submit|button|reset|image|file|hidden)$/;
  const SKIP_CONTROL_NAME = /authenticity_token|_method|csrf|^utf8$/i;

  function controlNodes(form) {
    if (!form || !form.querySelectorAll) return [];
    return Array.prototype.filter.call(form.querySelectorAll('input, select, textarea'), function (node) {
      if (!node) return false;
      if (node.closest && node.closest('.eo-bar, [data-eo]')) return false;
      const tag = node.tagName;
      const type = (node.getAttribute('type') || '').toLowerCase();
      if (tag === 'INPUT' && SKIP_CONTROL.test(type)) return false;
      if (SKIP_CONTROL_NAME.test(node.getAttribute('name') || '')) return false;
      return true;
    });
  }

  function controlKey(node) {
    const name = node.getAttribute('name') || '';
    const tag = node.tagName;
    const type = (node.getAttribute('type') || '').toLowerCase();
    if (tag === 'INPUT' && (type === 'checkbox' || type === 'radio')) return 'c:' + name + '=' + str(node.value);
    if (name) return 'n:' + name;
    if (node.id) return 'i:' + node.id;
    return '';
  }

  function labelText(node) {
    if (!node) return '';
    if (node.id) {
      try {
        const lab = document.querySelector('label[for="' + String(node.id).replace(/"/g, '\\"') + '"]');
        if (lab) return norm(lab.textContent);
      } catch (e) { }
    }
    const wrap = node.closest ? node.closest('label') : null;
    if (wrap) return norm(wrap.textContent);
    const parent = node.parentNode;
    return parent && parent.textContent ? norm(parent.textContent) : '';
  }

  function controlMap(form) {
    const map = {};
    controlNodes(form).forEach(function (node) {
      const key = controlKey(node);
      if (!key) return;
      if (!map[key]) map[key] = [];
      map[key].push(node);
    });
    return map;
  }

  function readControl(node) {
    const tag = node.tagName;
    const type = (node.getAttribute('type') || '').toLowerCase();
    if (tag === 'SELECT') {
      if (node.multiple) {
        const vals = Array.prototype.filter.call(node.options, function (o) { return o.selected; })
          .map(function (o) { return str(o.value); });
        return vals.length ? { k: 's', m: vals } : null;
      }
      const opt = node.options[node.selectedIndex];
      return { k: 's', v: str(node.value), t: opt ? norm(opt.textContent) : '' };
    }
    if (tag === 'INPUT' && (type === 'checkbox' || type === 'radio')) {
      return { k: 'c', c: !!node.checked, g: node.getAttribute('name') || '', t: labelText(node) };
    }
    const value = str(node.value);
    return value ? { k: 't', v: value } : null;
  }

  function captureControls(form) {
    const map = controlMap(form);
    const out = {};
    Object.keys(map).forEach(function (key) {
      const spec = readControl(map[key][0]);
      if (spec) out[key] = spec;
    });
    return out;
  }

  function normalizeControls(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).forEach(function (key) {
      const src = raw[key];
      if (!src || typeof src !== 'object') return;
      const kind = str(src.k);
      if (kind === 'c') out[key] = { k: 'c', c: !!src.c, g: str(src.g), t: str(src.t) };
      else if (kind === 's') {
        const spec = { k: 's' };
        if (Array.isArray(src.m)) spec.m = src.m.map(str);
        else { spec.v = str(src.v); spec.t = str(src.t); }
        out[key] = spec;
      } else if (kind === 't') out[key] = { k: 't', v: str(src.v) };
    });
    return out;
  }

  function findGroupNode(form, spec) {
    if (!spec || !spec.g) return null;
    const nodes = controlNodes(form).filter(function (n) { return (n.getAttribute('name') || '') === spec.g; });
    if (!nodes.length || !spec.t) return null;
    return nodes.filter(function (n) { return same(labelText(n), spec.t); })[0] || null;
  }

  function writeControl(nodes, spec) {
    if (!nodes || !nodes.length || !spec) return false;
    const node = nodes[0];
    const tag = node.tagName;
    let changed = false;
    if (spec.k === 'c') {
      nodes.forEach(function (n) {
        const want = !!spec.c;
        if (n.checked !== want) { n.checked = want; fire(n, ['input', 'change']); changed = true; }
      });
      return changed;
    }
    if (spec.k === 's' && tag === 'SELECT') {
      if (node.multiple) {
        const want = (Array.isArray(spec.m) ? spec.m : []).map(str);
        Array.prototype.forEach.call(node.options, function (o) {
          const should = want.indexOf(str(o.value)) >= 0;
          if (o.selected !== should) { o.selected = should; changed = true; }
        });
        if (changed) fire(node, ['input', 'change']);
        return changed;
      }
      let chosen = null;
      if (str(spec.v)) {
        chosen = Array.prototype.filter.call(node.options, function (o) { return str(o.value) === str(spec.v); })[0] || null;
      }
      if (!chosen && spec.t) {
        chosen = Array.prototype.filter.call(node.options, function (o) { return same(o.textContent, spec.t); })[0] || null;
      }
      if (!chosen) return false;
      if (node.value !== chosen.value) { node.value = chosen.value; fire(node, ['input', 'change']); changed = true; }
      return changed;
    }
    if (spec.k === 't' && tag !== 'SELECT') {
      const value = str(spec.v);
      if (node.value !== value) { node.value = value; fire(node, ['input', 'change']); changed = true; }
      return changed;
    }
    return false;
  }

  let pendingRestore = null;

  function resolveControlNodes(form, map, key, spec) {
    const nodes = map[key];
    if (nodes && nodes.length) return nodes;
    const single = findGroupNode(form, spec);
    return single ? [single] : null;
  }

  function restoreControls(form, controls) {
    if (!form || !controls) { pendingRestore = null; return; }
    const map = controlMap(form);
    const remaining = {};
    Object.keys(controls).forEach(function (key) {
      const spec = controls[key];
      const nodes = resolveControlNodes(form, map, key, spec);
      if (!nodes) { remaining[key] = spec; return; }
      writeControl(nodes, spec);
    });
    pendingRestore = Object.keys(remaining).length ? { controls: remaining, until: Date.now() + 6000 } : null;
  }

  function retryPendingRestore() {
    if (!pendingRestore) return;
    if (Date.now() > pendingRestore.until) { pendingRestore = null; return; }
    const modal = document.getElementById('master_popup_content');
    const form = modal && modal.querySelector('form[action*="repair_request_expertises?id="]');
    if (!form) return;
    const map = controlMap(form);
    const remaining = {};
    Object.keys(pendingRestore.controls).forEach(function (key) {
      const spec = pendingRestore.controls[key];
      const nodes = resolveControlNodes(form, map, key, spec);
      if (!nodes) { remaining[key] = spec; return; }
      writeControl(nodes, spec);
    });
    pendingRestore = Object.keys(remaining).length ? { controls: remaining, until: pendingRestore.until } : null;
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
            controls: normalizeControls(t.controls),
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

  function deviceFromTitle(raw) {
    const text = norm(raw);
    if (!text) return '';
    const quoted = text.match(/`([^`]+)`/);
    let name = quoted ? quoted[1] : text.replace(/^.*?Repair Request\s*/i, '');
    name = name
      .replace(/\s*[–—-]\s*S\/?N\s*:.*$/i, '')
      .replace(/\bS\/?N\s*:.*$/i, '')
      .replace(/[`"]/g, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/[\s–—-]+$/i, '');
    return norm(name);
  }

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
      try { PAGE.calculateValues(); } catch (e) { }
    }
  }

  function collectDeep(root, selector, acc) {
    const out = acc || [];
    if (!root || !root.querySelectorAll) return out;
    try { Array.prototype.push.apply(out, root.querySelectorAll(selector)); } catch (e) { }
    let templates = [];
    try { templates = root.querySelectorAll('template'); } catch (e) { }
    for (let i = 0; i < templates.length; i++) {
      if (templates[i].content) collectDeep(templates[i].content, selector, out);
    }
    return out;
  }

  async function fetchActionCatalog(requestId) {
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

    function actionIdFromNode(node) {
      const attrs = ['href', 'onclick', 'data-url', 'data-href', 'data-action-id', 'data-id'];
      for (let i = 0; i < attrs.length; i++) {
        const raw = node.getAttribute(attrs[i]);
        if (!raw) continue;
        const fromUrl = idFromText(raw);
        if (fromUrl) return fromUrl;
        const plain = digitsOnly(raw);
        if (plain) return plain;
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
      headers: { Accept: 'text/vnd.turbo-stream.html, text/html, application/xhtml+xml' }
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return catalogFrom(doc);
  }

  function applyTurboStream(html) {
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
    if (byId) return { id: String(byId.id), name: byId.name || saved.name };
    const byName = catalog.filter(function (c) { return same(c.name, saved.name); })[0];
    if (byName) return { id: String(byName.id), name: byName.name || saved.name };
    if (id) return { id: id, name: saved.name };
    return null;
  }

  async function applyTemplate(modal, form, requestId, template) {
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
    function shown(el) {
      if (!el || !el.getClientRects) return false;
      if (el.getClientRects().length === 0) return false;
      const style = window.getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden';
    }

    function chooserBox() {
      const nodes = document.querySelectorAll('div, section, form, aside, header');
      for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i];
        const text = String(el.textContent || '');
        if (text.indexOf('Choose Action') < 0) continue;
        if (!shown(el)) continue;
        if (el.querySelector('form[action*="repair_request_expertises"]')) continue;
        let top = el;
        while (top.parentElement && top.parentElement !== document.body) {
          const parent = top.parentElement;
          if (String(parent.textContent || '').indexOf('Choose Action') < 0) break;
          if (parent.querySelector('form[action*="repair_request_expertises"]')) break;
          top = parent;
        }
        if (top === document.body) continue;
        return top;
      }
      return null;
    }

    function hideChooser() {
      const box = chooserBox();
      const backs = document.querySelectorAll('.modal-backdrop');
      for (let i = 0; i < backs.length; i++) {
        const back = backs[i];
        if (back.parentElement) back.parentElement.removeChild(back);
      }
      if (document.body) {
        document.body.classList.remove('modal-open');
        document.body.style.removeProperty('overflow');
        document.body.style.removeProperty('padding-right');
      }
      if (!box) return false;
      box.style.display = 'none';
      box.style.visibility = 'hidden';
      box.setAttribute('aria-hidden', 'true');
      return true;
    }

    let clicked = false;
    if (root && document.body && document.body.contains(root)) {
      const sels = ['[data-bs-dismiss]', '.btn-close', 'button.close', 'a.close', '[data-dismiss]', 'button[aria-label="Close"]'];
      for (let i = 0; i < sels.length; i++) {
        let btn = null;
        try { btn = root.querySelector(sels[i]); } catch (e) { btn = null; }
        if (btn) {
          try { btn.click(); } catch (e) { }
          clicked = true;
          break;
        }
      }
      if (!clicked) root.style.display = 'none';
    }

    if (hideChooser()) clicked = true;
    else if (root && shown(root)) root.style.display = 'none';
    return clicked;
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
  }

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
      '.eo-token{margin-left:auto;width:190px;padding:3px 10px;border:1px solid #cfdae6;border-radius:12px;',
      'background:#fff;color:#33475b;font-family:inherit;font-size:12px;}',
      '.eo-token::placeholder{color:#93a3b4;}',
      '.eo-sync{margin-left:auto;font-size:11px;color:#4a5b6d;background:#e9eff7;border:1px solid #d5e0ec;border-radius:10px;',
      'padding:1px 8px;max-width:330px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.eo-sync:empty{display:none;}',
      '.eo-sync-ok{color:#2c7a3f;background:#e7f5e9;border-color:#bfe0c6;}',
      '.eo-sync-warn{color:#b3541e;background:#fdf0e5;border-color:#f0d3b6;}',
      '.eo-save-row{position:relative!important;}',
      '.eo-save{box-sizing:border-box!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;',
      'float:none!important;position:static!important;',
      'height:auto!important;width:auto!important;min-width:0!important;max-width:none!important;',
      'background:#2f4a63!important;background-image:none!important;background-position:0 0!important;',
      'border:1px solid #23394e!important;border-radius:5px!important;color:#fff!important;',
      'padding:0 18px!important;margin:0!important;white-space:nowrap!important;',
      'font-family:inherit!important;font-size:13px!important;font-weight:600!important;line-height:1!important;',
      'text-align:center!important;text-indent:0!important;text-decoration:none!important;text-shadow:none!important;',
      'letter-spacing:normal!important;box-shadow:0 1px 3px rgba(16,35,58,.28)!important;',
      'cursor:pointer!important;vertical-align:middle!important;}',
      '.eo-save-row .eo-save{position:absolute!important;left:50%!important;top:50%!important;transform:translate(-50%,-50%)!important;}',
      '.eo-save:hover{background:#3b5b78!important;background-image:none!important;}',
      '.eo-save:active{background:#24394d!important;box-shadow:none!important;}',
      '.eo-save:focus-visible{outline:2px solid #7fb2e0!important;outline-offset:2px!important;}',
      '.eo-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:2147483001;',
      'background:#22384d;color:#fff;font-family:inherit;font-size:13px;line-height:1.3;padding:8px 18px;',
      'border-radius:18px;box-shadow:0 6px 20px rgba(16,35,58,.35);opacity:0;pointer-events:none;',
      'transition:opacity .18s ease;}',
      '.eo-toast-show{opacity:1;}',
      '.eo-toast-warn{background:#8c2f1f;}'
    ].join('');
    (document.head || document.documentElement).appendChild(style);
  }

  function renderBar(modal, device, templates) {
    const body = modal.querySelector('.modal-body');
    if (!body) return;
    let bar = modal.querySelector('[data-eo="bar"]');

    const hasToken = ghReady(loadGhConfig());
    const sig = JSON.stringify([device, hasToken, templates.map(function (t) { return [t.name, templateColor(t.fields)]; })]);
    if (bar && bar.getAttribute('data-sig') === sig) return;

    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'eo-bar';
      bar.setAttribute('data-eo', 'bar');
      body.insertBefore(bar, body.firstChild);
    }
    bar.setAttribute('data-sig', sig);
    bar.textContent = '';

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

    const sync = document.createElement('span');
    sync.className = 'eo-sync';
    sync.setAttribute('data-eo', 'sync');
    bar.appendChild(sync);

    if (!hasToken) {
      const token = document.createElement('input');
      token.type = 'password';
      token.className = 'eo-token';
      token.placeholder = 'uzupełnij token';
      token.title = 'Wklej token GitHub (Contents: Read and write) i zatwierdź Enterem – zostaje lokalnie w Tampermonkey';
      token.setAttribute('data-eo', 'token');
      token.setAttribute('autocomplete', 'off');
      token.setAttribute('spellcheck', 'false');
      bar.appendChild(token);
    }
  }

  function fitSaveButton(btn, create) {
    if (!btn || !create) return;
    const rect = create.getBoundingClientRect();
    if (rect.height > 0) btn.style.setProperty('height', Math.round(rect.height) + 'px', 'important');
    const cs = window.getComputedStyle(create);
    if (cs.fontSize) btn.style.setProperty('font-size', cs.fontSize, 'important');
    if (cs.fontFamily) btn.style.setProperty('font-family', cs.fontFamily, 'important');

    const row = btn.parentNode;
    if (row && row.classList && row.classList.contains('eo-save-row') && rect.height > 0) {
      row.style.setProperty('min-height', Math.round(rect.height) + 'px', 'important');
    }
  }

  function ensureSaveButton(form) {
    const submitRow = form.querySelector('p.submit') || form;
    const create = submitRow.querySelector('input[type="submit"]');
    if (submitRow.tagName === 'P') submitRow.classList.add('eo-save-row');

    const existing = form.querySelector('[data-eo="save"]');
    if (existing) { fitSaveButton(existing, create); return; }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Zapisz formatkę';
    btn.className = 'eo-save';
    btn.title = 'Zapisuje aktualnie wypełnione pola jako formatkę dla tego modelu urządzenia';
    btn.setAttribute('data-eo', 'save');
    if (create) submitRow.insertBefore(btn, create);
    else submitRow.appendChild(btn);
    fitSaveButton(btn, create);
  }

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
    const controls = captureControls(form);

    const name = norm(window.prompt('Nazwa formatki dla „' + device + '”:', suggestName(entry.templates)));
    if (!name) return;

    const index = entry.templates.findIndex(function (t) { return same(t.name, name); });
    if (index >= 0) {
      if (!window.confirm('Formatka „' + name + '” już istnieje. Nadpisać?')) return;
      entry.templates[index] = { name: name, fields: fields, controls: controls, actions: actions };
    } else {
      if (entry.templates.length >= MAX_TEMPLATES) {
        window.alert('Limit: ' + MAX_TEMPLATES + ' formatek na urządzenie „' + device + '”.\nUsuń którąś (× przy formatce) i spróbuj ponownie.');
        return;
      }
      entry.templates.push({ name: name, fields: fields, controls: controls, actions: actions });
    }

    saveDb(db);
    const fresh = getDeviceEntry(loadDb(), device);
    renderBar(modal, device, fresh ? sortTemplates(fresh.templates) : []);
    toast((index >= 0 ? 'Nadpisano ' : 'Zapisano ') + name);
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
    toast('Usunięto ' + name);
    syncPush(modal, 'Formatki: usunięto „' + name + '” (' + device + ')');
  }

  async function onApply(modal, form, device, requestId, name, btn) {
    const template = getTemplate(device, name);
    if (!template) { toast('Nie ma formatki: ' + name, 'warn'); return; }

    const oldText = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'wklejam…'; }
    try {
      await applyTemplate(modal, form, requestId, template);
    } catch (e) {
      console.error('[formatki] błąd wklejania', e);
      toast('Błąd wklejania', 'warn');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = oldText; }
    }
    const fresh = getDeviceEntry(loadDb(), device);
    renderBar(modal, device, fresh ? sortTemplates(fresh.templates) : []);
  }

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
    retryPendingRestore();

    if (!modal.hasAttribute('data-eo-pulled')) {
      modal.setAttribute('data-eo-pulled', '1');
      if (ghReady(loadGhConfig())) syncPull(modal);
    }
  }

  function boot() {
    injectStyles();
    scan();

    if (ghReady(loadGhConfig())) syncPull(document.getElementById('master_popup_content'));
    setInterval(function () {
      if (!ghReady(loadGhConfig())) return;
      syncPull(document.getElementById('master_popup_content'));
    }, SYNC_INTERVAL_MS);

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

  document.addEventListener('click', function (ev) {
    const target = ev.target && ev.target.closest ? ev.target.closest('[data-eo]') : null;
    if (!target) return;
    const kind = target.getAttribute('data-eo');

    if (kind !== 'save' && kind !== 'apply' && kind !== 'delete') return;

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
  }, true);

  document.addEventListener('change', function (ev) {
    const input = ev.target;
    if (!input || !input.matches || !input.matches('[data-eo="token"]')) return;
    const token = String(input.value || '').trim();
    if (!token) return;
    const cfg = loadGhConfig();
    cfg.token = token;
    saveGhConfig(cfg);
    ghSha = null;
    input.value = '';
    scan();
    syncPull(document.getElementById('master_popup_content'));
  }, true);

  document.addEventListener('keydown', function (ev) {
    const input = ev.target;
    if (ev.key !== 'Enter' || !input || !input.matches || !input.matches('[data-eo="token"]')) return;
    ev.preventDefault();
    input.blur();
  }, true);

  try {
    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('Formatki ekspertyz – usuń token GitHub', function () {
        const cfg = loadGhConfig();
        cfg.token = '';
        saveGhConfig(cfg);
        ghSha = null;
        scan();
      });
    }
  } catch (e) { }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
/* ---- Return Location: pulsowanie tekstu gdy lokalizacja inna niz magazyn glowny ---- */
(function () {
  if (location.hostname !== 'servicedeskv5.exorigo-upos.pl') return;
  var OK_TEXT = "magazyn glowny depozytowy gli";
  var NL = String.fromCharCode(10);
  var CSS = "@keyframes formatkiLocBlink {" + NL + "  0% { color: inherit; }" + NL + "  50% { color: #d40000; }" + NL + "  100% { color: inherit; }" + NL + "}" + NL + ".formatki-loc-blink, .formatki-loc-blink a {" + NL + "  animation: formatkiLocBlink 1s ease-in-out infinite !important;" + NL + "}";

  var PL = {};
  PL[String.fromCharCode(261)] = "a";
  PL[String.fromCharCode(263)] = "c";
  PL[String.fromCharCode(281)] = "e";
  PL[String.fromCharCode(322)] = "l";
  PL[String.fromCharCode(324)] = "n";
  PL[String.fromCharCode(243)] = "o";
  PL[String.fromCharCode(347)] = "s";
  PL[String.fromCharCode(378)] = "z";
  PL[String.fromCharCode(380)] = "z";

  function norm(value) {
    var raw = String(value || "");
    var out = "";
    for (var i = 0; i < raw.length; i++) {
      var code = raw.charCodeAt(i);
      if (code === 10 || code === 13 || code === 9 || code === 32 || code === 160) {
        if (out.length && out.charAt(out.length - 1) !== " ") out += " ";
      } else {
        out += raw.charAt(i);
      }
    }
    return out.trim();
  }

  function plain(value) {
    var text = norm(value).toLowerCase();
    var out = "";
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      out += PL[ch] || ch;
    }
    while (out.length) {
      var last = out.charAt(out.length - 1);
      if (last >= "a" && last <= "z") break;
      if (last >= "0" && last <= "9") break;
      out = out.slice(0, out.length - 1);
    }
    return out;
  }

  function ensureStyle() {
    if (document.getElementById("formatki-loc-style")) return;
    var style = document.createElement("style");
    style.id = "formatki-loc-style";
    style.textContent = CSS;
    (document.head || document.body || document.documentElement).appendChild(style);
  }

  function locationText(cell) {
    var links = cell.querySelectorAll("a");
    for (var i = 0; i < links.length; i++) {
      var href = String(links[i].getAttribute("href") || "");
      if (href.indexOf("/locations/") < 0) continue;
      var text = norm(links[i].textContent);
      if (text) return text;
    }
    return norm(cell.textContent);
  }

  function scan() {
    if (!document.body) return;
    ensureStyle();
    var cells = document.querySelectorAll("td.field_name");
    for (var i = 0; i < cells.length; i++) {
      if (plain(cells[i].textContent) !== "return location") continue;
      var value = cells[i].nextElementSibling;
      if (!value || String(value.className || "").indexOf("field_content") < 0) {
        var row = cells[i].parentElement;
        value = row ? row.querySelector("td.field_content") : null;
      }
      if (!value) continue;
      var ok = plain(locationText(value)) === OK_TEXT;
      var has = String(value.className || "").indexOf("formatki-loc-blink") >= 0;
      if (ok && has) value.classList.remove("formatki-loc-blink");
      else if (!ok && !has) value.classList.add("formatki-loc-blink");
    }
  }

  var timer = null;
  function later() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { timer = null; scan(); }, 120);
  }

  document.addEventListener("turbo:load", later);
  document.addEventListener("turbo:render", later);
  document.addEventListener("turbo:frame-load", later);
  document.addEventListener("DOMContentLoaded", later);
  scan();
  setInterval(scan, 1000);
})();
