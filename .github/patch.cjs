const fs = require('fs');

const PATH = 'script.user.js';
const CR = String.fromCharCode(13);
const LF = String.fromCharCode(10);
let src = fs.readFileSync(PATH, 'utf8');
const eol = src.indexOf(CR + LF) >= 0 ? CR + LF : LF;
const before = src.length;

const cssLines = [
  '@keyframes formatkiLocBlink {',
  '  0% { background-color: transparent; color: inherit; }',
  '  50% { background-color: #d40000; color: #ffffff; }',
  '  100% { background-color: transparent; color: inherit; }',
  '}',
  '.formatki-loc-blink {',
  '  animation: formatkiLocBlink 1s ease-in-out infinite !important;',
  '  border-radius: 3px;',
  '}'
];
const cssExpr = cssLines.map(function (line) { return JSON.stringify(line); }).join(' + String.fromCharCode(10) + ');

function q(text) { return JSON.stringify(text); }

const L = [];
L.push('');
L.push('/* ---- CI Current Location: pulsowanie gdy lokalizacja inna niz magazyn glowny ---- */');
L.push('(function () {');
L.push('  var OK_TEXT = ' + q('magazyn glowny depozytowy gli') + ';');
L.push('  var CSS = ' + cssExpr + ';');
L.push('');
L.push('  var PL = {};');
L.push('  PL[String.fromCharCode(261)] = ' + q('a') + ';');
L.push('  PL[String.fromCharCode(263)] = ' + q('c') + ';');
L.push('  PL[String.fromCharCode(281)] = ' + q('e') + ';');
L.push('  PL[String.fromCharCode(322)] = ' + q('l') + ';');
L.push('  PL[String.fromCharCode(324)] = ' + q('n') + ';');
L.push('  PL[String.fromCharCode(243)] = ' + q('o') + ';');
L.push('  PL[String.fromCharCode(347)] = ' + q('s') + ';');
L.push('  PL[String.fromCharCode(378)] = ' + q('z') + ';');
L.push('  PL[String.fromCharCode(380)] = ' + q('z') + ';');
L.push('');
L.push('  function norm(value) {');
L.push('    var raw = String(value || ' + q('') + ');');
L.push('    var out = ' + q('') + ';');
L.push('    for (var i = 0; i < raw.length; i++) {');
L.push('      var code = raw.charCodeAt(i);');
L.push('      if (code === 10 || code === 13 || code === 9 || code === 32 || code === 160) {');
L.push('        if (out.length && out.charAt(out.length - 1) !== ' + q(' ') + ') out += ' + q(' ') + ';');
L.push('      } else {');
L.push('        out += raw.charAt(i);');
L.push('      }');
L.push('    }');
L.push('    return out.trim();');
L.push('  }');
L.push('');
L.push('  function plain(value) {');
L.push('    var text = norm(value).toLowerCase();');
L.push('    var out = ' + q('') + ';');
L.push('    for (var i = 0; i < text.length; i++) {');
L.push('      var ch = text.charAt(i);');
L.push('      out += PL[ch] || ch;');
L.push('    }');
L.push('    return out;');
L.push('  }');
L.push('');
L.push('  function ensureStyle() {');
L.push('    if (document.getElementById(' + q('formatki-loc-style') + ')) return;');
L.push('    var style = document.createElement(' + q('style') + ');');
L.push('    style.id = ' + q('formatki-loc-style') + ';');
L.push('    style.textContent = CSS;');
L.push('    (document.head || document.body || document.documentElement).appendChild(style);');
L.push('  }');
L.push('');
L.push('  function locationText(cell) {');
L.push('    var links = cell.querySelectorAll(' + q('a') + ');');
L.push('    for (var i = 0; i < links.length; i++) {');
L.push('      var href = String(links[i].getAttribute(' + q('href') + ') || ' + q('') + ');');
L.push('      if (href.indexOf(' + q('/locations/') + ') < 0) continue;');
L.push('      var text = norm(links[i].textContent);');
L.push('      if (text) return text;');
L.push('    }');
L.push('    return norm(cell.textContent);');
L.push('  }');
L.push('');
L.push('  function scan() {');
L.push('    if (!document.body) return;');
L.push('    ensureStyle();');
L.push('    var cells = document.querySelectorAll(' + q('td.field_name') + ');');
L.push('    for (var i = 0; i < cells.length; i++) {');
L.push('      if (plain(cells[i].textContent) !== ' + q('ci current location') + ') continue;');
L.push('      var value = cells[i].nextElementSibling;');
L.push('      if (!value || String(value.className || ' + q('') + ').indexOf(' + q('field_content') + ') < 0) {');
L.push('        var row = cells[i].parentElement;');
L.push('        value = row ? row.querySelector(' + q('td.field_content') + ') : null;');
L.push('      }');
L.push('      if (!value) continue;');
L.push('      var ok = plain(locationText(value)) === OK_TEXT;');
L.push('      var has = String(value.className || ' + q('') + ').indexOf(' + q('formatki-loc-blink') + ') >= 0;');
L.push('      if (ok && has) value.classList.remove(' + q('formatki-loc-blink') + ');');
L.push('      else if (!ok && !has) value.classList.add(' + q('formatki-loc-blink') + ');');
L.push('    }');
L.push('  }');
L.push('');
L.push('  var timer = null;');
L.push('  function later() {');
L.push('    if (timer) clearTimeout(timer);');
L.push('    timer = setTimeout(function () { timer = null; scan(); }, 120);');
L.push('  }');
L.push('');
L.push('  document.addEventListener(' + q('turbo:load') + ', later);');
L.push('  document.addEventListener(' + q('turbo:render') + ', later);');
L.push('  document.addEventListener(' + q('turbo:frame-load') + ', later);');
L.push('  document.addEventListener(' + q('DOMContentLoaded') + ', later);');
L.push('  scan();');
L.push('  setInterval(scan, 1000);');
L.push('})();');

const block = L.join(LF);

src = src.split(CR + LF).join(LF);
src = src.replace(/\s+$/, '');
src += block.split(LF).join(eol) + eol;
src = src.split(LF).join(eol);

const verAt = src.indexOf('@version');
if (verAt < 0) throw new Error('brak @version');
const verEnd = src.indexOf(eol, verAt);
const verLine = src.slice(verAt, verEnd);
if (verLine.indexOf('1.4.5') < 0) throw new Error('brak wersji 1.4.5: ' + verLine);
src = src.slice(0, verAt) + verLine.replace('1.4.5', '1.5.0') + src.slice(verEnd);

if (src.length <= before) throw new Error('brak zmian w pliku');
if (src.indexOf('formatkiLocBlink') < 0) throw new Error('brak animacji');
if (src.indexOf('formatki-loc-blink') < 0) throw new Error('brak klasy pulsu');
if (src.indexOf('1.5.0') < 0) throw new Error('brak nowej wersji');

fs.writeFileSync(PATH, src);
['.github/patch.cjs', '.github/workflows/patch-formatki.yml'].forEach(function (p) {
  try { fs.unlinkSync(p); } catch (e) { }
});
console.log('patched -> ' + src.length + ' bytes');
