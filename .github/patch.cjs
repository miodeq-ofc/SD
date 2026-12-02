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

replaceFunction('fetchActionCatalog', `function fetchActionCatalog(requestId) {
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
  }`);

const verAt = src.indexOf('@version');
if (verAt < 0) throw new Error('brak @version');
const verEnd = src.indexOf(LF, verAt);
const verLine = src.slice(verAt, verEnd);
if (verLine.indexOf('1.4.1') < 0) throw new Error('brak wersji 1.4.1');
src = src.slice(0, verAt) + verLine.replace('1.4.1', '1.4.2') + src.slice(verEnd);

if (src === original) throw new Error('brak zmian w pliku');
if (src.indexOf('idFromText') < 0) throw new Error('brak nowego katalogu akcji');
if (src.indexOf('action_id=(d+)') >= 0) throw new Error('zostal stary regex');
if (src.indexOf('catalogFrom(doc)') < 0) throw new Error('brak wywolania catalogFrom');
if (src.indexOf('1.4.2') < 0) throw new Error('brak nowej wersji');

fs.writeFileSync(PATH, src);
['.github/patch.cjs', '.github/workflows/patch-formatki.yml'].forEach(function (p) {
  try { fs.unlinkSync(p); } catch (e) { }
});
console.log('patched -> ' + src.length + ' bytes');
