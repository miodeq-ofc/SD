const fs = require('fs');
const NL = String.fromCharCode(10);
const PATH = 'script.user.js';
const NAME = 'Exorigo UPOS - SD';
const VERSION = '1.6.0';

const BLOCK = [
  "(function () {",
  "    'use strict';",
  "",
  "    var PROGI = [",
  "        { min: 106, premia: 30, color: '#15803d' },",
  "        { min: 101, premia: 25, color: '#16a34a' },",
  "        { min: 96, premia: 20, color: '#ca8a04' },",
  "        { min: 92, premia: 15, color: '#ea580c' },",
  "        { min: 87, premia: 10, color: '#d97706' },",
  "        { min: 83, premia: 5, color: '#ca8a04' },",
  "        { min: 0, premia: 0, color: '#dc2626' }",
  "    ];",
  "",
  "    function procentZTekstu(tekst) {",
  "        var p = tekst.indexOf('%');",
  "        if (p < 0) return null;",
  "        var i = p - 1;",
  "        while (i >= 0 && tekst.charAt(i) === ' ') i--;",
  "        var end = i + 1;",
  "        while (i >= 0) {",
  "            var c = tekst.charAt(i);",
  "            var cyfra = c >= '0' && c <= '9';",
  "            if (cyfra || c === '.' || c === ',' || c === '-') i--;",
  "            else break;",
  "        }",
  "        var surowy = tekst.slice(i + 1, end);",
  "        if (!surowy) return null;",
  "        var v = parseFloat(surowy.split(',').join('.'));",
  "        return isFinite(v) ? v : null;",
  "    }",
  "",
  "    function aktualizuj() {",
  "        var tabele = document.querySelectorAll('.zss-eu-table');",
  "        for (var t = 0; t < tabele.length; t++) {",
  "            var tabela = tabele[t];",
  "            var naglowki = tabela.querySelectorAll('thead th');",
  "            var index = -1;",
  "            for (var h = 0; h < naglowki.length; h++) {",
  "                if ((naglowki[h].textContent || '').indexOf('Normatyw') !== -1) { index = h; break; }",
  "            }",
  "            if (index === -1) continue;",
  "            var wiersze = tabela.querySelectorAll('tbody tr');",
  "            for (var r = 0; r < wiersze.length; r++) {",
  "                var komorka = wiersze[r].querySelectorAll(':scope > td')[index];",
  "                if (!komorka) continue;",
  "                if (!komorka.dataset.originalText) komorka.dataset.originalText = (komorka.textContent || '').trim();",
  "                var tekst = komorka.dataset.originalText;",
  "                var procent = procentZTekstu(tekst);",
  "                if (procent === null) continue;",
  "                var prog = null;",
  "                for (var q = 0; q < PROGI.length; q++) {",
  "                    if (procent >= PROGI[q].min) { prog = PROGI[q]; break; }",
  "                }",
  "                if (!prog) continue;",
  "                var wynik = tekst + '|' + prog.premia + '|' + prog.color;",
  "                if (komorka.dataset.renderedResult === wynik) continue;",
  "                komorka.dataset.renderedResult = wynik;",
  "                while (komorka.firstChild) komorka.removeChild(komorka.firstChild);",
  "                var oryginal = document.createElement('span');",
  "                oryginal.textContent = tekst;",
  "                oryginal.style.color = prog.color;",
  "                oryginal.style.fontWeight = '500';",
  "                var premia = document.createElement('span');",
  "                premia.textContent = ' ' + prog.premia + '%';",
  "                premia.style.color = prog.color;",
  "                premia.style.fontWeight = '700';",
  "                premia.style.fontSize = '1.12em';",
  "                komorka.appendChild(oryginal);",
  "                komorka.appendChild(premia);",
  "            }",
  "        }",
  "    }",
  "",
  "    function czyModalComponents(modal) {",
  "        var tekst = modal.textContent || '';",
  "        return modal.classList.contains('modal') &&",
  "            tekst.indexOf('Components') !== -1 &&",
  "            tekst.indexOf('Remember to add components to the document') !== -1 &&",
  "            tekst.indexOf('Close') !== -1;",
  "    }",
  "",
  "    function blokujComponents() {",
  "        var modale = document.querySelectorAll('.modal');",
  "        for (var i = 0; i < modale.length; i++) {",
  "            if (czyModalComponents(modale[i])) modale[i].remove();",
  "        }",
  "        if (document.querySelector('.modal.show')) return;",
  "        var tla = document.querySelectorAll('.modal-backdrop');",
  "        for (var j = 0; j < tla.length; j++) tla[j].remove();",
  "        var b = document.body;",
  "        if (!b) return;",
  "        b.classList.remove('modal-open');",
  "        b.style.removeProperty('overflow');",
  "        b.style.removeProperty('padding-right');",
  "    }",
  "",
  "    new MutationObserver(function () { blokujComponents(); }).observe(document.documentElement, { childList: true, subtree: true });",
  "",
  "    blokujComponents();",
  "    aktualizuj();",
  "    document.addEventListener('turbo:load', function () { blokujComponents(); aktualizuj(); });",
  "    document.addEventListener('turbo:render', function () { aktualizuj(); });",
  "    document.addEventListener('turbo:frame-load', function () { aktualizuj(); });",
  "    setInterval(aktualizuj, 1000);",
  "})();",
  ""
].join(NL);

function keyOf(line) {
  const t = line.trim();
  if (t.indexOf('//') !== 0) return '';
  const at = t.indexOf('@');
  if (at === -1) return '';
  let j = at + 1;
  while (j < t.length) {
    const c = t.charAt(j);
    const litera = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
    if (!litera) break;
    j++;
  }
  return t.slice(at, j);
}

const src = fs.readFileSync(PATH, 'utf8');
if (src.indexOf('procentZTekstu') !== -1) throw new Error('helper already present');

const lines = src.split(NL);
let endIdx = -1;
for (let i = 0; i < lines.length; i++) {
  if (lines[i].indexOf('==/UserScript==') !== -1) { endIdx = i; break; }
}
if (endIdx === -1) throw new Error('header end not found');

console.log('HEADER ' + JSON.stringify(lines.slice(0, endIdx + 1)));

let nameIdx = -1;
let verIdx = -1;
for (let i = 0; i <= endIdx; i++) {
  const key = keyOf(lines[i]);
  if (key === '@name') nameIdx = i;
  if (key === '@version') verIdx = i;
}
if (nameIdx === -1) throw new Error('name key not found');
if (verIdx === -1) throw new Error('version key not found');

function setValue(index, key, value) {
  const line = lines[index];
  const prefix = line.slice(0, line.indexOf(key) + key.length);
  lines[index] = prefix + '  ' + value;
}

setValue(nameIdx, '@name', NAME);
setValue(verIdx, '@version', VERSION);
lines[endIdx] = lines[endIdx] + NL + NL + BLOCK;

const out = lines.join(NL);
if (out.indexOf(NAME) === -1) throw new Error('name missing');
if (out.indexOf(VERSION) === -1) throw new Error('version missing');
if (out.indexOf('zss-eu-table') === -1) throw new Error('block missing');
if (out.split('==/UserScript==').length !== 2) throw new Error('single header expected');

fs.writeFileSync(PATH, out);
fs.unlinkSync('.github/patch.cjs');
fs.unlinkSync('.github/workflows/patch-formatki.yml');
console.log('patched');
