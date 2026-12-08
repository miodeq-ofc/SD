const fs = require('fs');
const target = 'script.user.js';
const NL = String.fromCharCode(10);
let src = fs.readFileSync(target, 'utf8');

const cssLine = [
  '  var NL = String.fromCharCode(10);',
  '  var CSS = "@keyframes formatkiLocBlink {" + NL + "  0% { color: inherit; }" + NL + "  50% { color: #d40000; }" + NL + "  100% { color: inherit; }" + NL + "}" + NL + ".formatki-loc-blink, .formatki-loc-blink a {" + NL + "  animation: formatkiLocBlink 1s ease-in-out infinite !important;" + NL + "}";'
].join(NL);

const cssAnchor = '  var CSS = "@keyframes formatkiLocBlink {';
const cssStart = src.indexOf(cssAnchor);
if (cssStart < 0) throw new Error('brak linii CSS');
const cssEnd = src.indexOf(NL, cssStart);
if (cssEnd < 0) throw new Error('brak konca linii CSS');
src = src.slice(0, cssStart) + cssLine + src.slice(cssEnd);

const edits = [
  ['/* ---- CI Current Location: pulsowanie gdy lokalizacja inna niz magazyn glowny ---- */', '/* ---- Return Location: pulsowanie tekstu gdy lokalizacja inna niz magazyn glowny ---- */'],
  ['if (plain(cells[i].textContent) !== "ci current location") continue;', 'if (plain(cells[i].textContent) !== "return location") continue;'],
  ['// @version      1.5.1', '// @version      1.5.2']
];

for (const pair of edits) {
  if (src.indexOf(pair[0]) < 0) throw new Error('brak: ' + pair[0]);
  src = src.split(pair[0]).join(pair[1]);
}

if (src.indexOf('var NL = String.fromCharCode(10);') < 0) throw new Error('brak NL');
if (src.indexOf('"return location"') < 0) throw new Error('brak return location');
if (src.indexOf('ci current location') >= 0) throw new Error('zostal stary selector');
if (src.indexOf('.formatki-loc-blink a {') < 0) throw new Error('brak nowego CSS');

fs.writeFileSync(target, src);
fs.unlinkSync('.github/patch.cjs');
fs.unlinkSync('.github/workflows/patch-formatki.yml');
console.log('OK ' + src.length);
