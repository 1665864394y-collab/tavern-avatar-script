const fs = require('fs');
const p = 'D:/dsh/酒馆/_work/tavern-avatar-script/wb-tk-v1.0.6.js';
let t = fs.readFileSync(p, 'utf8');
if (t.includes('\r\n')) t = t.replace(/\r\n/g, '\n');
function must(c, m) { if (!c) throw new Error(m); }

// setSummary：按视图分支
const oldHead = `    function setSummary() {
        const d = S.data;
        if (!d) return;
        sum.innerHTML = '';
        const t = d.totals;`;
must(t.includes(oldHead), 'setSummary head');
const newHead = `    function setSummary() {
        const d = S.view === 'last' ? S.lastData : S.data;
        if (!d) {
            sum.textContent = S.view === 'last' ? '还没有上一轮记录：先发一条消息' : '还没扫描';
            return;
        }
        sum.innerHTML = '';
        const t = d.totals;
        if (S.view === 'last') {
            const line = el('div');
            line.append(el('span', null, '上一轮实际进上下文 '), el('b', null, String(t.count)), el('span', null, \` 条 · \${fmt(t.tk)} tk\`));
            const line2 = el('div');
            line2.append(el('span', null, '记录于 ' + new Date(d.ts).toLocaleString('zh-CN', { hour12: false }) + '，就是酒馆那次真发请求时激活的条目'));
            sum.append(line, line2);
            return;
        }`;
t = t.replace(oldHead, newHead);

// renderList：按视图取数据
const oldList = `    function renderList() {
        list.textContent = '';
        const d = S.data;
        if (!d) {`;
must(t.includes(oldList), 'renderList head');
const newList = `    function renderList() {
        list.textContent = '';
        const d = S.view === 'last' ? S.lastData : S.data;
        if (!d) {`;
t = t.replace(oldList, newList);

fs.writeFileSync(p, t);
console.log('ok');
