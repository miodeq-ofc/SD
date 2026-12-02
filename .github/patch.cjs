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

replaceFunction('closePopup', `function closePopup(root) {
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
  }`);

const verAt = src.indexOf('@version');
if (verAt < 0) throw new Error('brak @version');
const verEnd = src.indexOf(LF, verAt);
const verLine = src.slice(verAt, verEnd);
if (verLine.indexOf('1.4.4') < 0) throw new Error('brak wersji 1.4.4: ' + verLine);
src = src.slice(0, verAt) + verLine.replace('1.4.4', '1.4.5') + src.slice(verEnd);

if (src === original) throw new Error('brak zmian w pliku');
if (src.indexOf('chooserBox') < 0) throw new Error('brak szukania okna Choose Action');
if (src.indexOf('modal-backdrop') < 0) throw new Error('brak sprzatania backdropu');

fs.writeFileSync(PATH, src);
['.github/patch.cjs', '.github/workflows/patch-formatki.yml'].forEach(function (p) {
  try { fs.unlinkSync(p); } catch (e) { }
});
console.log('patched -> ' + src.length + ' bytes');
