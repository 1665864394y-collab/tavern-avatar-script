const fs = require('fs');
let t = fs.readFileSync('wb-tk-v1.0.6.js', 'utf8');
if (t.includes('\r\n')) t = t.replace(/\r\n/g, '\n');

function must(cond, msg) { if (!cond) throw new Error(msg); }

// 1) computeLast 放在 refresh 之前
const anchor = '    async function refresh() {';
must(t.includes(anchor), 'refresh anchor');
const compute = `    let lastComputing = null;
    async function computeLast() {
        if (!S.last || !Array.isArray(S.last.items) || !S.last.items.length) return null;
        const items = S.last.items.map((raw) => ({
            ...raw,
            key: \`\${raw.world}.\${raw.uid}\`,
            active: true,
            rule: true,
            cut: false,
            matched: null,
            tk: undefined,
        }));
        await mapLimit(items, 6, async (it) => {
            it.tk = await countTokens(it.content);
        });
        const map = new Map();
        for (const it of items) {
            const name = it.world || '（未绑定世界书）';
            if (!map.has(name)) map.set(name, { name, items: [] });
            map.get(name).items.push(it);
        }
        const books = [];
        for (const b of map.values()) {
            books.push({
                name: b.name,
                active: b.items,
                ruleList: b.items,
                cut: [],
                items: b.items,
                extras: [],
                total: b.items.reduce((s, i) => s + (i.tk || 0), 0),
                ruleTotal: 0,
                allCount: b.items.length,
            });
        }
        books.sort((a, b) => b.total - a.total);
        return {
            source: 'last',
            ts: S.last.ts,
            maxContext: 0,
            budget: 0,
            books,
            totals: {
                tk: books.reduce((s, b) => s + b.total, 0),
                count: items.length,
                ruleTk: 0,
                ruleCount: 0,
                cutCount: 0,
                books: books.length,
            },
        };
    }

    async function refresh() {`;
t = t.replace(anchor, compute);

// 2) refresh 里按视图分支
const oldRefresh = `    async function refresh() {
        if (S.loading) return;
        S.loading = true;
        applyTheme();
        btnRefresh.disabled = true;
        setStatus('扫描中…');
        try {`;
must(t.includes(oldRefresh), 'refresh body');
const newRefresh = `    async function refresh() {
        if (S.loading) return;
        S.loading = true;
        applyTheme();
        btnRefresh.disabled = true;
        if (S.view === 'last') {
            setStatus('读上一轮…');
            try {
                S.lastData = await computeLast();
                setSummary();
                renderList();
                setStatus(S.lastData ? '上一轮记录' : '还没有上一轮记录');
            } catch (e) {
                setStatus('读取失败：' + (e && e.message ? e.message : e));
            } finally {
                S.loading = false;
                btnRefresh.disabled = false;
            }
            return;
        }
        setStatus('扫描中…');
        try {`;
t = t.replace(oldRefresh, newRefresh);

fs.writeFileSync('wb-tk-v1.0.6.js', t);
console.log('ok');
