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

const plainBody = [
  'function plain(value) {',
  '    var text = norm(value).toLowerCase();',
  '    var out = "";',
  '    for (var i = 0; i < text.length; i++) {',
  '      var ch = text.charAt(i);',
  '      out += PL[ch] || ch;',
  '    }',
  '    while (out.length) {',
  '      var last = out.charAt(out.length - 1);',
  '      if (last >= "a" && last <= "z") break;',
  '      if (last >= "0" && last <= "9") break;',
  '      out = out.slice(0, out.length - 1);',
  '    }',
  '    return out;',
  '  }'
].join(LF);

replaceFunction('plain', plainBody);

const verAt = src.indexOf('@version');
if (verAt < 0) throw new Error('brak @version');
const verEnd = src.indexOf(eol, verAt);
const verLine = src.slice(verAt, verEnd);
if (verLine.indexOf('1.5.0') < 0) throw new Error('brak wersji 1.5.0: ' + verLine);
src = src.slice(0, verAt) + verLine.replace('1.5.0', '1.5.1') + src.slice(verEnd);

if (src === original) throw new Error('brak zmian w pliku');
if (src.indexOf('while (out.length)') < 0) throw new Error('brak obcinania interpunkcji');
if (src.indexOf('var last = out.charAt(out.length - 1)') < 0) throw new Error('brak nowego ciala plain');
if (src.indexOf('1.5.1') < 0) throw new Error('brak nowej wersji');

fs.writeFileSync(PATH, src);
['.github/patch.cjs', '.github/workflows/patch-formatki.yml'].forEach(function (p) {
  try { fs.unlinkSync(p); } catch (e) { }
});
console.log('patched -> ' + src.length + ' bytes');
