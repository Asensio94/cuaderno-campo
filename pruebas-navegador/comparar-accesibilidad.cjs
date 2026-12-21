const path = require('node:path');
const A = require(path.resolve(process.argv[2])), D = require(path.resolve(process.argv[3]));
const modos = (s) => Object.keys(s).filter((k) => s[k] && typeof s[k] === 'object' && 'docOverflow' in s[k]);
const fila = (s, m) => { const x = s[m]; if (!x) return '-'; return `desb ${x.docOverflow?.overflowPx ?? 0}${x.hojaOverflow ? '/' + (x.hojaOverflow.overflowPx ?? 0) : ''} · <48 ${x.controlsBelow48?.length ?? '?'} · recort ${x.clippedControls?.length ?? '?'} · contr ${x.minContrast?.ratio ?? x.minContrast?.contrast ?? '?'}`; };
for (const sa of A.screens) {
  const sd = D.screens.find((s) => s.id === sa.id);
  for (const m of modos(sa)) console.log(sa.id.padEnd(14), m.padEnd(12), 'ANTES', fila(sa, m), '| DESPUÉS', sd ? fila(sd, m) : 'no medida');
}
console.log('escape', JSON.stringify(A.escapeKeyCheck), '=>', JSON.stringify(D.escapeKeyCheck));
console.log('gps', JSON.stringify(A.gpsDeniedMessage).slice(0,200), '=>', JSON.stringify(D.gpsDeniedMessage).slice(0,300));
console.log('errores', A.consoleErrors.length, A.pageErrors.length, '=>', D.consoleErrors.length, D.pageErrors.length);
