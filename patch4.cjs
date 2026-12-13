const fs = require('fs');
const p = 'D:/dsh/酒馆/_work/tavern-avatar-script/wb-tk-v1.0.6.js';
let t = fs.readFileSync(p, 'utf8');
if (t.includes('\r\n')) t = t.replace(/\r\n/g, '\n');
function must(c, m) { if (!c) throw new Error(m); }
must(t.includes("const VERSION = '1.0.6';"), 'version');
t = t.replace("const VERSION = '1.0.6';", "const VERSION = '1.0.7';");

const oldOpen = `            if (!S.data || Date.now() - (S.data.ts || 0) > 15000) refresh();
            else renderList();
        }
    }`;
must(t.includes(oldOpen), 'toggle body');
const newOpen = `            if (S.view === 'last') {
                if (!S.lastData || Date.now() - (S.lastData.ts || 0) > 15000) refresh();
                else { setSummary(); renderList(); }
            } else if (!S.data || Date.now() - (S.data.ts || 0) > 15000) {
                refresh();
            } else {
                setSummary();
                renderList();
            }
        }
    }`;
t = t.replace(oldOpen, newOpen);
fs.writeFileSync(p, t);
console.log('ok');
