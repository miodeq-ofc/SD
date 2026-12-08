const fs = require('fs');

const PATH = 'script.user.js';
const CR = String.fromCharCode(13);
const LF = String.fromCharCode(10);
let src = fs.readFileSync(PATH, 'utf8');
const eol = src.indexOf(CR + LF) >= 0 ? CR + LF : LF;
const before = src.length;

const block = [
  '',
  '/* ---- CI Current Location: pulsowanie gdy lokalizacja inna niz magazyn glowny ---- */',
  '(function () {',
  '  var OK_TEXT = \'magazyn glowny depozytowy gli\';',
  '  var CSS = [',
  '    '@keyframes formatkiLocBlink {',
  '      0% { background-color: transparent; color: inherit; }',
  '      50% { background-color: #d40000; color: #ffffff; }',
  '      100% { background-color: transparent; color: inherit; }',
  '    }',
  '    '.formatki-loc-blink' {',
  '      animation: formatkiLocBlink 1s ease-in-out infinite !important;',
  '      border-radius: 3px;',
  '    }',
  '  ].join(String.fromCharCode(10));',
  '',
  '  function norm(value) {',
  '    var raw = String(value || \'\');',
  '    var out = \'\';',
  '    for (var i = 0; i < raw.length; i++) {',
  '      var code = raw.charCodeAt(i);',
  '      if (code === 10 || code === 13 || code === 9 || code === 32 || code === 160) {',
  '        if (out.length && out.charAt(out.length - 1) !== \' \') out += \' \';',
  '      } else {',
  '        out += raw.charAt(i);',
  '      }',
  '    }',
  '    return out.trim();',
  '  }',
  '',
  '  function plain(value) {',
  '    var text = norm(value).toLowerCase();',
  '    var out = \'\';',
  '    for (var i = 0; i < text.length; i++) {',
  '      var ch = text.charAt(i);',
  '      var map = { \'ą\': \'a\', \'ć\': \'c\', \'ę\': \'e\', \'ł\': \'l\', \'ń\': \'n\', \'ó\': \'o\', \'ś\': \'s\', \'ź\': \'z\', \'ż\': \'z\' };',
  '      out += map[ch] || ch;',
  '    }',
  '    return out;',
  '  }',
  '',
  '  function ensureStyle() {',
  '    if (document.getElementById(\'formatki-loc-style\')) return;',
  '    var style = document.createElement(\'style\');',
  '    style.id = \'formatki-loc-style\';',
  '    style.textContent = CSS;',
  '    (document.head || document.body || document.documentElement).appendChild(style);',
  '  }',
  '',
  '  function locationText(cell) {',
  '    var links = cell.querySelectorAll(\'a\');',
  '    for (var i = 0; i < links.length; i++) {',
  '      var href = String(links[i].getAttribute(\'href\') || \'\');',
  '      if (href.indexOf(\'/locations/\') < 0) continue;',
  '      var text = norm(links[i].textContent);',
  '      if (text) return text;',
  '    }',
  '    return norm(cell.textContent);',
  '  }',
  '',
  '  function scan() {',
  '    if (!document.body) return;',
  '    ensureStyle();',
  '    var cells = document.querySelectorAll(\'td.field_name\');',
  '    for (var i = 0; i < cells.length; i++) {',
  '      if (plain(cells[i].textContent) !== \'ci current location\') continue;',
  '      var value = cells[i].nextElementSibling;',
  '      if (!value || String(value.className || \'\').indexOf(\'field_content\') < 0) {',
  '        var row = cells[i].parentElement;',
  '        value = row ? row.querySelector(\'td.field_content\') : null;',
  '      }',
  '      if (!value) continue;',
  '      var ok = plain(locationText(value)) === OK_TEXT;',
  '      var has = String(value.className || \'\').indexOf(\'formatki-loc-blink\') >= 0;',
  '      if (ok && has) value.classList.remove(\'formatki-loc-blink\');',
  '      else if (!ok && !has) value.classList.add(\'formatki-loc-blink\');',
  '    }',
  '  }',
  '',
  '  var timer = null;',
  '  function later() {',
  '    if (timer) clearTimeout(timer);',
  '    timer = setTimeout(function () { timer = null; scan(); }, 120);',
  '  }',
  '',
  '  document.addEventListener(\'turbo:load\', later);',
  '  document.addEventListener(\'turbo:render\', later);',
  '  document.addEventListener(\'turbo:frame-load\', later);',
  '  document.addEventListener(\'DOMContentLoaded\', later);',
  '  scan();',
  '  setInterval(scan, 1000);',
  '})();'
].join(String.fromCharCode(10));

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
