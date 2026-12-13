const fs = require('fs');
const p = 'wb-tk-v1.0.6.js';
let t = fs.readFileSync(p, 'utf8');
const crlf = t.includes('\r\n');
console.log('crlf', crlf, 'len', t.length);
if (crlf) t = t.replace(/\r\n/g, '\n');
function must(cond, msg) { if (!cond) throw new Error(msg); }
must(t.includes('const S = {\n    data: null,\n    loading: false,'), 'S block');
t = t.replace('const S = {\n    data: null,\n    loading: false,', 'const S = {\n    data: null,\n    lastData: null,\n    last: null,\n    view: \'preview\',\n    loading: false,');
must(t.includes("    const sum = el('div', 'sum', '还没扫描');\n    const bar = el('div', 'bar');"), 'sum block');
t = t.replace("    const sum = el('div', 'sum', '还没扫描');\n    const bar = el('div', 'bar');", "    try {\n        const c0 = ctx();\n        S.last = (c0.chatMetadata && c0.chatMetadata.__wbtk_last) || S.last || null;\n    } catch (e) {}\n    S.view = S.last ? 'last' : 'preview';\n\n    const sum = el('div', 'sum', '还没扫描');\n    const bar = el('div', 'bar');");
fs.writeFileSync(p, t);
console.log('patched', t.length);
