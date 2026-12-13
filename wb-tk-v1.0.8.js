/* ==========================================================================
 * 世界书激活 · TK 面板
 * 酒馆助手（JS-Slash-Runner）单文件脚本
 *
 * 安装：酒馆助手 → 脚本库 → 新建脚本，内容只填这一行：
 *   import 'https://gcore.jsdelivr.net/gh/1665864394y-collab/tavern-avatar-script@v1.0/wb-tk-v1.0.js'
 *
 * 它做什么：
 *   - 列出这次生成真正会用到的世界书条目（蓝灯常驻 / 绿灯关键词 / 递归 / 粘性），按世界书分组；
 *   - 每本书显示「激活条数 + 合计 tk」，点开看每条 tk；
 *   - 条目可以按 tk 大小排序；
 *   - 带 EJS 的条目打 EJS 标，点条目里的「算 EJS」看模板渲染后的真实 tk。
 *
 * 数据从哪来：
 *   优先用酒馆自己的世界书扫描（getWorldInfoPrompt 干跑 + WORLDINFO_SCAN_DONE 事件），
 *   跟真正发请求时的判定一致；拿不到就退回本地近似扫描（常亮 + 关键词 + 次要关键词逻辑）。
 * ========================================================================== */

const VERSION = '1.0.8';
const ROOT_ID = 'wb-tk-root';
const LS = {
    pos: 'wbtk:pos',
    panel: 'wbtk:panel-pos',
    sort: 'wbtk:sort',
    inactive: 'wbtk:inactive',
};

/* ---------------------------------------------------------------- 小工具 */

function pickHostWindow() {
    const list = [];
    try {
        if (window.parent && window.parent !== window) list.push(window.parent);
    } catch (e) {}
    try {
        if (window.top && window.top !== window && list.indexOf(window.top) < 0) list.push(window.top);
    } catch (e) {}
    for (const w of list) {
        try {
            if (w.document && w.document.body) return w;
        } catch (e) {}
    }
    return window;
}

const hostWin = pickHostWindow();
const hostDoc = hostWin.document;
const doc = hostDoc;

function getST() {
    try {
        if (window.SillyTavern && typeof window.SillyTavern.getContext === 'function') return window.SillyTavern;
    } catch (e) {}
    try {
        if (hostWin.SillyTavern && typeof hostWin.SillyTavern.getContext === 'function') return hostWin.SillyTavern;
    } catch (e) {}
    return null;
}

function safe(fn, fallback) {
    try {
        const v = fn();
        return v === undefined ? fallback : v;
    } catch (e) {
        return fallback;
    }
}

function fmt(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return '—';
    return Math.round(v).toLocaleString('en-US');
}

function el(tag, cls, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
}

function toast(msg) {
    try {
        const t = window.toastr || hostWin.toastr;
        if (t && t.info) t.info(msg, '世界书 TK');
    } catch (e) {}
}

/* ------------------------------------------------------------ ST 数据桥 */

function ctx() {
    const S = getST();
    if (!S) throw new Error('拿不到 SillyTavern 接口');
    return S.getContext();
}

function readLorebookSettings() {
    const out = {};
    try {
        const s = typeof getLorebookSettings === 'function' ? getLorebookSettings() : null;
        if (s && typeof s === 'object') Object.assign(out, s);
    } catch (e) {}
    return out;
}

const POS_NAME = {
    0: '角色定义前',
    1: '角色定义后',
    2: '作者注释前',
    3: '作者注释后',
    4: '@深度',
    5: '示例前',
    6: '示例后',
    7: 'outlet',
};

const LOGIC_NAME = { 0: 'AND ANY', 1: 'NOT ALL', 2: 'NOT ANY', 3: 'AND ALL' };

function logicFromName(name) {
    switch (name) {
        case 'and_all':
            return 3;
        case 'not_all':
            return 1;
        case 'not_any':
            return 2;
        case 'and_any':
            return 0;
        default:
            return 0;
    }
}

function posFromName(name) {
    switch (name) {
        case 'before_character_definition':
            return 0;
        case 'after_character_definition':
            return 1;
        case 'before_author_note':
            return 2;
        case 'after_author_note':
            return 3;
        case 'at_depth':
            return 4;
        case 'before_example_messages':
            return 5;
        case 'after_example_messages':
            return 6;
        case 'outlet':
            return 7;
        default:
            return 4;
    }
}

function parseDecorators(content) {
    const out = [];
    const text = String(content || '');
    if (!text.startsWith('@@')) return out;
    for (const line of text.split('\n')) {
        const t = line.trim();
        if (!t) continue;
        if (t.startsWith('@@')) {
            out.push(t.split(/\s+/)[0]);
            continue;
        }
        break;
    }
    return out;
}

/** 把酒馆原始条目 / 酒馆助手规范化条目，统一成内部结构 */
function normalizeEntry(e) {
    const strat = e.strategy || {};
    const pos = e.position;
    const keysRaw = Array.isArray(e.key) ? e.key : Array.isArray(strat.keys) ? strat.keys : [];
    const secRaw = Array.isArray(e.keysecondary)
        ? e.keysecondary
        : strat.keys_secondary && Array.isArray(strat.keys_secondary.keys)
          ? strat.keys_secondary.keys
          : [];
    const constant = typeof e.constant === 'boolean' ? e.constant : strat.type === 'constant';
    const selective = typeof e.selective === 'boolean' ? e.selective : strat.type === 'selective';
    const logicNum = Number.isFinite(e.selectiveLogic) ? e.selectiveLogic : logicFromName(strat.keys_secondary?.logic);
    const positionNum = typeof pos === 'number' ? pos : posFromName(pos?.type);
    const content = String(e.content ?? '');
    const world = String(e.world || '');
    const uid = e.uid;
    const name = String(e.comment || e.name || '(未命名条目)');
    return {
        raw: e,
        world,
        uid,
        key: `${world}.${uid}`,
        name,
        content,
        decorators: Array.isArray(e.decorators) && e.decorators.length ? e.decorators.slice() : parseDecorators(content),
        constant,
        selective,
        keys: keysRaw.map((k) => String(k)),
        secondaryKeys: secRaw.map((k) => String(k)),
        logic: logicNum,
        scanDepth: Number(e.scanDepth ?? strat.scan_depth ?? 0) || 0,
        caseSensitive: e.caseSensitive ?? null,
        matchWholeWords: e.matchWholeWords ?? null,
        probability: e.useProbability === false ? 100 : Number(e.probability ?? 100),
        order: Number(e.order ?? pos?.order ?? 0),
        position: positionNum,
        depth: Number(e.depth ?? pos?.depth ?? 4),
        sticky: Number(e.sticky ?? e.effect?.sticky ?? 0) || 0,
        cooldown: Number(e.cooldown ?? e.effect?.cooldown ?? 0) || 0,
        delay: Number(e.delay ?? e.effect?.delay ?? 0) || 0,
        disabled: typeof e.disable === 'boolean' ? e.disable : e.enabled === false,
        ignoreBudget: !!e.ignoreBudget,
        triggers: Array.isArray(e.triggers) ? e.triggers.slice() : [],
        active: false,
        matched: null,
        tk: undefined,
    };
}

/* ------------------------------------------------------------ 关键词匹配 */

function asRegex(key) {
    if (key instanceof RegExp) return key;
    const m = /^\/(.*)\/([gimsuy]*)$/.exec(String(key));
    if (!m) return null;
    try {
        return new RegExp(m[1], m[2]);
    } catch (e) {
        return null;
    }
}

function matchKey(haystack, key, item, g) {
    const text = String(haystack || '');
    const re = asRegex(key);
    if (re) {
        re.lastIndex = 0;
        return re.test(text);
    }
    const raw = String(key ?? '').trim();
    if (!raw) return false;
    const globalCase = !!g.case_sensitive;
    const globalWhole = !!g.match_whole_words;
    const cs = item.caseSensitive === null || item.caseSensitive === undefined || item.caseSensitive === 'same_as_global' ? globalCase : !!item.caseSensitive;
    const whole = item.matchWholeWords === null || item.matchWholeWords === undefined || item.matchWholeWords === 'same_as_global' ? globalWhole : !!item.matchWholeWords;
    const h = cs ? text : text.toLowerCase();
    const n = cs ? raw : raw.toLowerCase();
    if (!whole) return h.includes(n);
    if (n.split(/\s+/).length > 1) return h.includes(n);
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
        return new RegExp(`(?:^|\\W)(${esc})(?:$|\\W)`).test(h);
    } catch (e) {
        return h.includes(n);
    }
}

function tailText(msgs, depth) {
    const d = Math.max(1, Number(depth) || 2);
    return msgs.slice(Math.max(0, msgs.length - d)).join('\n');
}

function secondaryOk(item, text, g) {
    if (!item.secondaryKeys.length) return true;
    const has = item.secondaryKeys.map((k) => matchKey(text, k, item, g));
    switch (item.logic) {
        case 3:
            return has.every(Boolean);
        case 1:
            return has.some((v) => !v);
        case 2:
            return has.every((v) => !v);
        default:
            return has.some(Boolean);
    }
}

/* ---------------------------------------------------------------- 扫描 */

/** 用酒馆自己的扫描逻辑干跑一次，靠事件把「激活了哪些条目」捞出来 */
async function scanWithST(c, g, includeNames) {
    if (typeof c.getWorldInfoPrompt !== 'function') return null;
    const chat = Array.isArray(c.chat) ? c.chat : [];
    const msgs = chat
        .filter((m) => m && !m.is_system)
        .map((m) => (includeNames ? `${m.name ?? ''}: ${m.mes ?? ''}` : String(m.mes ?? '')));
    const forScan = msgs.slice().reverse();
    const fields = safe(() => (typeof c.getCharacterCardFields === 'function' ? c.getCharacterCardFields() : {}), {}) || {};
    const scanData = {
        personaDescription: fields.persona || '',
        characterDescription: fields.description || '',
        characterPersonality: fields.personality || '',
        characterDepthPrompt: fields.charDepthPrompt || '',
        scenario: fields.scenario || '',
        creatorNotes: fields.creatorNotes || '',
        trigger: 'normal',
    };

    let captured = null;
    const et = c.eventTypes || {};
    const evName = et.WORLDINFO_SCAN_DONE || 'worldinfo_scan_done';
    const es = c.eventSource;
    const onScan = (d) => {
        if (d && d.activated && d.activated.entries) captured = d;
    };
    if (!es || typeof es.on !== 'function') return null;
    es.on(evName, onScan);
    try {
        await c.getWorldInfoPrompt(forScan, Number(c.maxContext) || 4096, true, scanData);
    } finally {
        try {
            es.removeListener(evName, onScan);
        } catch (e) {}
    }
    if (!captured) return null;
    const entries = captured.activated.entries;
    if (!entries || typeof entries.keys !== 'function') return null;
    return {
        entries,
        sorted: Array.isArray(captured.sortedEntries) ? captured.sortedEntries : [],
        msgs,
        budget: captured.budget && Number(captured.budget.current) ? Number(captured.budget.current) : null,
    };
}

/** 拿不到酒馆扫描时的本地近似：常亮 + 关键词 + 次要关键词逻辑 */
async function localScan(c, g, includeNames) {
    const chat = Array.isArray(c.chat) ? c.chat : [];
    const msgs = chat
        .filter((m) => m && !m.is_system)
        .map((m) => (includeNames ? `${m.name ?? ''}: ${m.mes ?? ''}` : String(m.mes ?? '')));
    const depth = Math.max(1, Number(g.scan_depth ?? 2) || 2);

    const names = [];
    const pushName = (n) => {
        if (n && names.indexOf(n) < 0) names.push(n);
    };
    safe(() => pushName(typeof getChatWorldbookName === 'function' ? getChatWorldbookName('current') : null));
    safe(() => {
        const cb = typeof getCharWorldbookNames === 'function' ? getCharWorldbookNames('current') : null;
        if (cb) {
            pushName(cb.primary);
            (cb.additional || []).forEach(pushName);
        }
    });
    safe(() => (typeof getGlobalWorldbookNames === 'function' ? getGlobalWorldbookNames() : []).forEach(pushName));

    const items = [];
    const active = new Set();
    for (const worldName of names) {
        let list = [];
        try {
            list = typeof getWorldbook === 'function' ? await getWorldbook(worldName) : [];
        } catch (e) {
            continue;
        }
        for (const raw of list) {
            const it = normalizeEntry({ ...raw, world: worldName });
            items.push(it);
            if (it.disabled) continue;
            if (it.constant) {
                active.add(it.key);
                continue;
            }
            if (!it.keys.length) continue;
            const text = tailText(msgs, it.scanDepth || depth);
            const hit = it.keys.find((k) => matchKey(text, k, it, g));
            if (!hit) continue;
            if (!secondaryOk(it, text, g)) continue;
            active.add(it.key);
        }
    }
    return { items, active, msgs };
}

/* ---------------------------------------------------------------- token */

const tkCache = new Map();

function estimateTokens(text) {
    let cjk = 0;
    let other = 0;
    for (const ch of String(text || '')) {
        if (/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/.test(ch)) cjk++;
        else other++;
    }
    return Math.max(1, Math.round(cjk * 1.02 + other / 4));
}

async function countTokens(text) {
    const str = String(text || '');
    if (!str) return 0;
    if (tkCache.has(str)) return tkCache.get(str);
    let n = 0;
    try {
        const S = getST();
        n = await S.getTokenCountAsync(str);
    } catch (e) {
        n = 0;
    }
    if (!Number.isFinite(n) || n <= 0) n = estimateTokens(str);
    if (tkCache.size > 4000) tkCache.clear();
    tkCache.set(str, n);
    return n;
}

async function mapLimit(items, limit, fn) {
    let cursor = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        for (;;) {
            const i = cursor++;
            if (i >= items.length) return;
            await fn(items[i], i);
        }
    });
    await Promise.all(workers);
}

/* ---------------------------------------------------------------- 汇总 */

function computeBudget(g, maxContext) {
    const pct = Number(g.context_percentage);
    const cap = Number(g.budget_cap);
    let budget = Math.round(((Number.isFinite(pct) ? pct : 25) * maxContext) / 100) || 1;
    if (Number.isFinite(cap) && cap > 0 && budget > cap) budget = cap;
    return budget;
}

async function collect(onProgress) {
    const c = ctx();
    const g = readLorebookSettings();
    const maxContext = Number(c.maxContext) || 4096;
    const includeNames = g.include_names !== false;

    let captured = null;
    try {
        captured = await scanWithST(c, g, includeNames);
    } catch (e) {
        captured = null;
    }

    let items = [];
    let activeSet = new Set();
    let msgs = [];
    let source = 'st';
    let budget = computeBudget(g, maxContext);

    if (captured && captured.sorted.length) {
        items = captured.sorted.map(normalizeEntry);
        activeSet = new Set(captured.entries.keys());
        msgs = captured.msgs || [];
        if (captured.budget) budget = captured.budget;
    } else {
        source = 'local';
        const fb = await localScan(c, g, includeNames);
        items = fb.items;
        activeSet = fb.active;
        msgs = fb.msgs || [];
    }

    if (!items.length && typeof getWorldbook !== 'function' && typeof getLorebookSettings !== 'function') {
        throw new Error('拿不到世界书接口（酒馆助手版本过旧或没启用？）');
    }

    const depth = Math.max(1, Number(g.scan_depth ?? 2) || 2);
    // 干跑不落 sticky / cooldown，但真实状态存在 chatMetadata 里，这里按酒馆的算法补上
    const timed = (c.chatMetadata && c.chatMetadata.timedWorldInfo) || {};
    const chatLen = Array.isArray(c.chat) ? c.chat.length : 0;
    for (const it of items) {
        const st = timed.sticky && timed.sticky[it.key];
        const cd = timed.cooldown && timed.cooldown[it.key];
        const stickyOn = !!(st && chatLen < Number(st.end));
        const cooldownOn = !!(cd && chatLen < Number(cd.end));
        if (stickyOn) activeSet.add(it.key);
        else if (cooldownOn) activeSet.delete(it.key);
        it.active = activeSet.has(it.key);
        it.stickyActive = stickyOn;
        it.cooling = cooldownOn && !stickyOn;
        if (it.active && !it.constant) {
            const text = tailText(msgs, it.scanDepth || depth);
            it.matched = it.keys.find((k) => matchKey(text, k, it, g)) || null;
        }
    }

    // 规则上「该激活」的条目：不设预算上限、不看包含组/概率，只看蓝灯 / 关键词命中 / 粘性 / 装饰器
    const ruleSet = new Set();
    for (const it of items) {
        if (it.disabled) continue;
        if (it.decorators.includes('@@dont_activate')) continue;
        if (it.constant || it.decorators.includes('@@activate') || it.stickyActive) {
            ruleSet.add(it.key);
            continue;
        }
        if (!it.keys.length) continue;
        const text = tailText(msgs, it.scanDepth || depth);
        if (it.keys.some((k) => matchKey(text, k, it, g)) && secondaryOk(it, text, g)) ruleSet.add(it.key);
    }
    for (const it of items) {
        it.rule = ruleSet.has(it.key);
        it.cut = it.rule && !it.active;
    }

    const relevant = items.filter((it) => it.active || it.rule);
    onProgress?.(0, relevant.length);
    let done = 0;
    await mapLimit(relevant, 6, async (it) => {
        it.tk = await countTokens(it.content);
        done++;
        onProgress?.(done, relevant.length);
    });

    const bookMap = new Map();
    for (const it of items) {
        const name = it.world || '（未绑定世界书）';
        if (!bookMap.has(name)) bookMap.set(name, { name, items: [] });
        bookMap.get(name).items.push(it);
    }

    const books = [];
    for (const b of bookMap.values()) {
        const act = b.items.filter((it) => it.active);
        const ruleList = b.items.filter((it) => it.rule);
        const cut = b.items.filter((it) => it.cut);
        const extras = b.items.filter(
            (it) =>
                !it.active &&
                !it.rule &&
                !it.disabled &&
                (it.decorators.includes('@@always_enabled') ||
                    it.decorators.includes('@@preload') ||
                    it.decorators.includes('@@only_preload') ||
                    it.decorators.includes('@@preprocess') ||
                    it.decorators.includes('@@preprocessing') ||
                    it.decorators.includes('@@generate_before') ||
                    it.decorators.includes('@@generate_after') ||
                    it.decorators.includes('@@render_before') ||
                    it.decorators.includes('@@render_after') ||
                    it.decorators.includes('@@initial_variables') ||
                    /@INJECT|\[InitialVariables\]/.test(it.name)),
        );
        if (!act.length && !ruleList.length && !extras.length) continue;
        books.push({
            name: b.name,
            active: act,
            ruleList,
            cut,
            items: b.items,
            extras,
            total: act.reduce((s, it) => s + (it.tk || 0), 0),
            ruleTotal: ruleList.reduce((s, it) => s + (it.tk || 0), 0),
            allCount: b.items.filter((it) => !it.disabled).length,
        });
    }
    books.sort((a, b) => b.total - a.total || b.ruleTotal - a.ruleTotal);

    const extras = [];
    for (const b of books) extras.push(...b.extras);
    if (extras.length) {
        await mapLimit(extras, 6, async (it) => {
            if (typeof it.tk !== 'number') it.tk = await countTokens(it.content);
        });
    }

    const grand = books.reduce((s, b) => s + b.total, 0);
    const ruleGrand = books.reduce((s, b) => s + b.ruleTotal, 0);
    return {
        version: VERSION,
        source,
        maxContext,
        budget,
        books,
        totals: {
            tk: grand,
            count: books.reduce((s, b) => s + b.active.length, 0),
            ruleTk: ruleGrand,
            ruleCount: books.reduce((s, b) => s + b.ruleList.length, 0),
            cutCount: books.reduce((s, b) => s + b.cut.length, 0),
            books: books.length,
        },
        ts: Date.now(),
    };
}

/* ---------------------------------------------------------------- 状态 */

const S = {
    data: null,
    lastData: null,
    last: null,
    view: 'preview',
    loading: false,
    sort: safe(() => hostWin.localStorage.getItem(LS.sort), 'tk-desc') || 'tk-desc',
    showInactive: safe(() => hostWin.localStorage.getItem(LS.inactive), '0') === '1',
    closedBooks: new Set(),
    openEntries: new Set(),
    status: '',
};

function sortItems(list) {
    const arr = list.slice();
    if (S.sort === 'tk-desc') arr.sort((a, b) => (b.tk || 0) - (a.tk || 0) || a.order - b.order);
    else if (S.sort === 'tk-asc') arr.sort((a, b) => (a.tk || 0) - (b.tk || 0) || a.order - b.order);
    else arr.sort((a, b) => a.order - b.order || (b.tk || 0) - (a.tk || 0));
    return arr;
}

/* ---------------------------------------------------------------- 样式 */

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.wrap {
  position: fixed; inset: 0; pointer-events: none;
  font-family: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  font-size: 13px; line-height: 1.5;
  --bg: rgba(24, 25, 30, .96);
  --bg2: rgba(38, 40, 48, .92);
  --fg: #e8e9ee;
  --dim: #9aa0ae;
  --line: rgba(255, 255, 255, .1);
  --accent: #7aa2ff;
  --blue: #5b9dff;
  --green: #4fd18b;
  --amber: #f0b429;
  color: var(--fg);
}
.wrap.light {
  --bg: rgba(252, 252, 255, .97);
  --bg2: rgba(244, 245, 250, .95);
  --fg: #23252b;
  --dim: #6b7280;
  --line: rgba(0, 0, 0, .1);
  --accent: #2f6bdc;
  --blue: #2f6bdc;
  --green: #1a9e63;
  --amber: #b87800;
}
.ball {
  pointer-events: auto; position: fixed; z-index: 2147483000;
  width: 52px; height: 52px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  background: var(--bg); border: 1px solid var(--line);
  box-shadow: 0 6px 20px rgba(0, 0, 0, .35);
  cursor: pointer; user-select: none; touch-action: none;
  font-size: 12px; font-weight: 600; color: var(--accent);
  letter-spacing: .5px;
}
.ball:hover { border-color: var(--accent); }
.ball .dot {
  position: absolute; top: 4px; right: 4px; width: 7px; height: 7px;
  border-radius: 50%; background: var(--green); box-shadow: 0 0 6px var(--green);
}
.panel {
  pointer-events: auto; position: fixed; z-index: 2147483001;
  width: 430px; max-width: calc(100vw - 24px);
  max-height: min(78vh, 760px);
  display: none; flex-direction: column;
  background: var(--bg); color: var(--fg);
  border: 1px solid var(--line); border-radius: 14px;
  box-shadow: 0 18px 48px rgba(0, 0, 0, .45);
  overflow: hidden;
  backdrop-filter: blur(12px);
}
.panel.show { display: flex; }
.panel header {
  display: flex; align-items: center; gap: 8px;
  padding: 10px 12px; cursor: move; user-select: none;
  background: linear-gradient(180deg, rgba(122, 162, 255, .16), transparent);
  border-bottom: 1px solid var(--line);
}
.panel header .title { font-weight: 600; font-size: 14px; flex: 1; }
.panel header .title small { color: var(--dim); font-weight: 400; margin-left: 6px; font-size: 11px; }
.panel header button {
  border: 1px solid var(--line); background: var(--bg2); color: var(--fg);
  border-radius: 8px; width: 26px; height: 26px; cursor: pointer; font-size: 14px; line-height: 1;
  display: flex; align-items: center; justify-content: center;
}
.panel header button:hover { border-color: var(--accent); color: var(--accent); }
.sum { padding: 8px 12px 4px; color: var(--dim); font-size: 12px; }
.sum b { color: var(--fg); font-weight: 600; }
.sum .warn { color: var(--amber); }
.bar {
  display: flex; align-items: center; gap: 6px; padding: 6px 12px 8px;
  border-bottom: 1px solid var(--line);
}
.seg {
  padding: 2px 8px; border-radius: 999px; font-size: 11px; cursor: pointer;
  border: 1px solid var(--line); color: var(--dim); user-select: none;
}
.seg.on { color: var(--accent); border-color: var(--accent); background: rgba(122, 162, 255, .12); }
.chk { display: flex; align-items: center; gap: 4px; font-size: 11px; color: var(--dim); cursor: pointer; user-select: none; }
.chk input { margin: 0; }
.grow { flex: 1; }
.status { font-size: 11px; color: var(--dim); max-width: 46%; text-align: right; }
.list { overflow: auto; padding: 6px 8px 10px; flex: 1; }
.empty { color: var(--dim); padding: 24px 12px; text-align: center; font-size: 12px; }
.book { margin: 4px 0; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: var(--bg2); }
.book-h {
  display: flex; align-items: center; gap: 8px; padding: 8px 10px; cursor: pointer; user-select: none;
}
.book-h .caret { color: var(--dim); width: 10px; font-size: 10px; transition: transform .12s; }
.book.open .book-h .caret { transform: rotate(90deg); }
.book-h .name { font-weight: 600; font-size: 13px; flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.book-h .meta { margin-left: auto; color: var(--dim); font-size: 11px; white-space: nowrap; }
.book-h .meta b { color: var(--fg); font-weight: 600; font-variant-numeric: tabular-nums; }
.book-h .share { font-size: 10px; color: var(--dim); min-width: 34px; text-align: right; }
.book-b { display: none; border-top: 1px solid var(--line); }
.book.open .book-b { display: block; }
.entry { border-bottom: 1px solid var(--line); }
.entry.off .entry-h .tk, .entry.off .entry-h .nm { color: var(--dim); font-weight: 400; }
.entry.off .entry-h .nm { opacity: .8; }
.entry:last-child { border-bottom: none; }
.entry-h { display: flex; align-items: baseline; gap: 6px; padding: 6px 10px; cursor: pointer; }
.entry-h:hover { background: rgba(122, 162, 255, .08); }
.entry-h .tk {
  font-variant-numeric: tabular-nums; font-weight: 600; color: var(--accent);
  min-width: 44px; text-align: right; font-size: 12px;
}
.entry-h .nm { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tag {
  font-size: 10px; padding: 0 5px; border-radius: 4px; border: 1px solid currentColor;
  opacity: .9; white-space: nowrap; line-height: 15px;
}
.tag.blue { color: var(--blue); }
.tag.green { color: var(--green); }
.tag.amber { color: var(--amber); }
.tag.ejs { color: #c084fc; }
.tag.gray { color: var(--dim); }
.entry-b { display: none; padding: 0 10px 10px 10px; }
.entry.open .entry-b { display: block; }
.entry-meta { color: var(--dim); font-size: 11px; display: flex; flex-wrap: wrap; gap: 4px 10px; margin-bottom: 6px; }
.entry-pre {
  white-space: pre-wrap; word-break: break-word; max-height: 240px; overflow: auto;
  background: rgba(0, 0, 0, .28); border: 1px solid var(--line); border-radius: 8px;
  padding: 8px; font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; line-height: 1.6;
}
.wrap.light .entry-pre { background: rgba(0, 0, 0, .04); }
.entry-acts { display: flex; gap: 8px; margin-top: 6px; align-items: center; }
.mini {
  border: 1px solid var(--line); background: transparent; color: var(--fg);
  border-radius: 6px; padding: 1px 8px; font-size: 11px; cursor: pointer;
}
.mini:hover { border-color: var(--accent); color: var(--accent); }
.ejs-out { font-size: 11px; color: var(--amber); }
.divider {
  padding: 5px 10px; font-size: 11px; color: var(--amber);
  background: rgba(240, 180, 41, .08); border-bottom: 1px solid var(--line);
}
.foot { padding: 8px 12px; color: var(--dim); font-size: 11px; border-top: 1px solid var(--line); line-height: 1.6; }
`;

/* ---------------------------------------------------------------- UI */

let ui = null;

function isDarkTheme() {
    try {
        const bg = hostWin.getComputedStyle(hostDoc.body).backgroundColor;
        const m = /rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(bg || '');
        if (m) {
            const lum = 0.299 * +m[1] + 0.587 * +m[2] + 0.114 * +m[3];
            return lum < 140;
        }
    } catch (e) {}
    return true;
}

function loadPos(key, def) {
    try {
        const v = JSON.parse(hostWin.localStorage.getItem(key) || 'null');
        if (v && Number.isFinite(v.left) && Number.isFinite(v.top)) return v;
    } catch (e) {}
    return def;
}

function savePos(key, pos) {
    try {
        hostWin.localStorage.setItem(key, JSON.stringify(pos));
    } catch (e) {}
}

function clamp(v, min, max) {
    return Math.min(Math.max(v, min), max);
}

function mount(opts) {
    const silent = !!(opts && opts.silent);
    let root = doc.getElementById(ROOT_ID);
    if (root && root.__wbtk) return root.__wbtk;
    if (!root) {
        root = doc.createElement('div');
        root.id = ROOT_ID;
        (doc.body || doc.documentElement).appendChild(root);
    }
    // 关键：宿主必须是「有盒子」的定位元素。
    // WebView2 里宿主若是 display:inline 的静态元素，shadow 里的 fixed 内容会算布局但不绘制、也点不到。
    try {
        root.style.cssText =
            'all:initial;display:block;position:fixed;left:0;top:0;width:100vw;height:100vh;' +
            'pointer-events:none;z-index:2147483000;';
    } catch (e) {}
    const shadow = root.attachShadow({ mode: 'open' });
    const style = doc.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);

    const wrap = el('div', 'wrap' + (isDarkTheme() ? '' : ' light'));
    const ball = el('div', 'ball');
    ball.appendChild(el('span', null, '书tk'));
    const dot = el('span', 'dot');
    ball.appendChild(dot);

    const panel = el('div', 'panel');
    const header = el('header');
    const title = el('div', 'title', '世界书 · TK');
    title.appendChild(el('small', null, 'v' + VERSION));
    const btnRefresh = el('button', null, '⟳');
    btnRefresh.title = '重新扫描';
    const btnClose = el('button', null, '×');
    header.append(title, btnRefresh, btnClose);

    try {
        const c0 = ctx();
        S.last = (c0.chatMetadata && c0.chatMetadata.__wbtk_last) || S.last || null;
    } catch (e) {}
    S.view = S.last ? 'last' : 'preview';

    const sum = el('div', 'sum', '还没扫描');
    const bar = el('div', 'bar');
    const mkSeg = (mode, label) => {
        const s = el('div', 'seg', label);
        s.dataset.sort = mode;
        if (S.sort === mode) s.classList.add('on');
        s.addEventListener('click', () => {
            S.sort = mode;
            try {
                hostWin.localStorage.setItem(LS.sort, mode);
            } catch (e) {}
            bar.querySelectorAll('.seg[data-sort]').forEach((n) => n.classList.toggle('on', n.dataset.sort === mode));
            renderList();
        });
        return s;
    };
    const segTkDesc = mkSeg('tk-desc', 'TK ↓');
    const segTkAsc = mkSeg('tk-asc', 'TK ↑');
    const segOrder = mkSeg('order', '原顺序');
    const mkView = (mode, label) => {
        const s = el('div', 'seg', label);
        s.dataset.view = mode;
        if (S.view === mode) s.classList.add('on');
        s.addEventListener('click', async () => {
            S.view = mode;
            bar.querySelectorAll('.seg[data-view]').forEach((n) => n.classList.toggle('on', n.dataset.view === mode));
            if (mode === 'last') {
                if (!S.lastData) S.lastData = await computeLast();
                setSummary();
                renderList();
                setStatus(S.lastData ? '上一轮记录' : '还没有上一轮记录');
            } else {
                if (!S.data) refresh();
                else { setSummary(); renderList(); }
            }
        });
        return s;
    };
    const segLast = mkView('last', '上一轮');
    const segPrev = mkView('preview', '预演');
    bar.append(segLast, segPrev);
    const chk = el('label', 'chk');
    const chkBox = doc.createElement('input');
    chkBox.type = 'checkbox';
    chkBox.checked = S.showInactive;
    chkBox.addEventListener('change', async () => {
        S.showInactive = chkBox.checked;
        try {
            hostWin.localStorage.setItem(LS.inactive, chkBox.checked ? '1' : '0');
        } catch (e) {}
        if (S.showInactive && S.data) {
            const all = [];
            for (const b of S.data.books) for (const it of b.items) if (typeof it.tk !== 'number') all.push(it);
            if (all.length) {
                let n = 0;
                setStatus(`统计未激活 ${n}/${all.length}`);
                await mapLimit(all, 6, async (it) => {
                    it.tk = await countTokens(it.content);
                    n++;
                    setStatus(`统计未激活 ${n}/${all.length}`);
                });
            }
        }
        renderList();
    });
    chk.append(chkBox, el('span', null, '未激活'));
    const grow = el('div', 'grow');
    const status = el('div', 'status');
    bar.append(segTkDesc, segTkAsc, segOrder, chk, grow, status);

    const list = el('div', 'list');
    const foot = el('div', 'foot', '蓝灯=常驻；绿灯=关键词命中；「预算外」=规则上会激活但预算不够没进上下文。表内 tk 是条目原文。');
    panel.append(header, sum, bar, list, foot);
    wrap.append(ball, panel);
    shadow.appendChild(wrap);

    // 位置
    const ballPos = loadPos(LS.pos, { left: hostWin.innerWidth - 76, top: hostWin.innerHeight - 220 });
    ball.style.left = clamp(ballPos.left, 4, hostWin.innerWidth - 60) + 'px';
    ball.style.top = clamp(ballPos.top, 4, hostWin.innerHeight - 60) + 'px';
    const panelPos = loadPos(LS.panel, { left: clamp(hostWin.innerWidth - 460, 12, hostWin.innerWidth - 440), top: 70 });
    panel.style.left = clamp(panelPos.left, 4, hostWin.innerWidth - 200) + 'px';
    panel.style.top = clamp(panelPos.top, 4, hostWin.innerHeight - 120) + 'px';

    // 交互：点击开合 + 拖动改位置；拖动不吞点击，点击不依赖 pointer 捕获
    let drag = null;
    let lastDragEnd = 0;

    const beginDrag = (e, target, key) => {
        if (e.button !== undefined && e.button !== 0) return;
        const rect = target.getBoundingClientRect();
        drag = {
            target,
            key,
            dx: e.clientX - rect.left,
            dy: e.clientY - rect.top,
            sx: e.clientX,
            sy: e.clientY,
            moved: false,
            pid: e.pointerId,
        };
    };
    const onMove = (e) => {
        if (!drag) return;
        if (!drag.moved && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 6) {
            drag.moved = true;
            try {
                drag.target.setPointerCapture(drag.pid);
            } catch (err) {}
        }
        if (!drag.moved) return;
        const t = drag.target;
        const w = t.offsetWidth || 48;
        const h = t.offsetHeight || 48;
        t.style.left = clamp(e.clientX - drag.dx, 4, hostWin.innerWidth - w - 4) + 'px';
        t.style.top = clamp(e.clientY - drag.dy, 4, hostWin.innerHeight - h - 4) + 'px';
    };
    const onUp = () => {
        if (!drag) return;
        const { target, key, moved } = drag;
        drag = null;
        if (!moved) return;
        lastDragEnd = Date.now();
        savePos(key, { left: parseFloat(target.style.left) || 0, top: parseFloat(target.style.top) || 0 });
    };

    ball.addEventListener('pointerdown', (e) => beginDrag(e, ball, LS.pos));
    header.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        beginDrag(e, panel, LS.panel);
    });
    doc.addEventListener('pointermove', onMove, true);
    doc.addEventListener('pointerup', onUp, true);
    doc.addEventListener('pointercancel', onUp, true);

    // 点击走 click，不用 pointerup 兜：鼠标/触控板/笔都能稳定触发
    ball.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (Date.now() - lastDragEnd < 350) return;
        togglePanel();
    });

    const onKey = (e) => {
        if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'w' || e.key === 'W')) {
            e.preventDefault();
            togglePanel();
        }
    };
    doc.addEventListener('keydown', onKey, true);
    const cleanups = [
        () => doc.removeEventListener('pointermove', onMove, true),
        () => doc.removeEventListener('pointerup', onUp, true),
        () => doc.removeEventListener('pointercancel', onUp, true),
        () => doc.removeEventListener('keydown', onKey, true),
    ];

    btnClose.addEventListener('click', () => togglePanel(false));
    btnRefresh.addEventListener('click', () => refresh());

    // 第三个入口：斜杠命令 /wbtk（球被挡住 / 点不到时的兜底）
    try {
        const S0 = getST();
        const P = S0 && S0.SlashCommandParser;
        const C = S0 && S0.SlashCommand;
        if (P && C && typeof C.fromProps === 'function' && typeof P.addCommandObject === 'function') {
            P.addCommandObject(
                C.fromProps({
                    name: 'wbtk',
                    helpString: '打开 / 关闭世界书 TK 面板（也可点「书tk」球或按 Alt+W）',
                    callback: () => {
                        togglePanel(true);
                        return '';
                    },
                }),
            );
            cleanups.push(() => {
                try {
                    if (P.commands) delete P.commands['wbtk'];
                } catch (e) {}
            });
        }
    } catch (e) {}

    // 脚本库里的按钮（球被别的插件挡住时的第三条路）
    try {
        if (typeof replaceScriptButtons === 'function' && typeof eventOn === 'function' && typeof getButtonEvent === 'function') {
            const btnName = '世界书 TK';
            replaceScriptButtons([{ name: btnName, visible: true }]);
            const evName = getButtonEvent(btnName);
            const onBtn = () => togglePanel();
            eventOn(evName, onBtn);
            cleanups.push(() => {
                try {
                    if (typeof eventRemoveListener === 'function') eventRemoveListener(evName, onBtn);
                    replaceScriptButtons([]);
                } catch (e) {}
            });
        }
    } catch (e) {}

    const api = {
        root,
        shadow,
        panel,
        ball,
        list,
        sum,
        status,
        render: renderList,
        refresh,
        open: (v) => togglePanel(v),
        destroy,
    };
    root.__wbtk = api;

    function togglePanel(force) {
        const show = force === undefined ? !panel.classList.contains('show') : force;
        applyTheme();
        panel.classList.toggle('show', show);
        try {
            hostWin.console.log('[WB-TK] panel', show ? 'open' : 'close');
        } catch (e) {}
        if (show) {
            // 别把面板开在屏幕外（换了分辨率/上次拖太边）
            try {
                const w = panel.offsetWidth || 430;
                const h = panel.offsetHeight || 420;
                const l = clamp(parseFloat(panel.style.left) || 0, 4, Math.max(4, hostWin.innerWidth - w - 4));
                const t = clamp(parseFloat(panel.style.top) || 0, 4, Math.max(4, hostWin.innerHeight - h - 4));
                panel.style.left = l + 'px';
                panel.style.top = t + 'px';
            } catch (e) {}
            // 别把球盖住（盖住了就点不到球关面板）
            try {
                const b = ball.getBoundingClientRect();
                const p = panel.getBoundingClientRect();
                const overlap = !(p.right < b.left || p.left > b.right || p.bottom < b.top || p.top > b.bottom);
                if (overlap) {
                    const left = b.left - p.width - 12;
                    if (left >= 8) {
                        panel.style.left = left + 'px';
                    } else {
                        panel.style.top = Math.max(8, b.top - p.height - 12) + 'px';
                    }
                }
            } catch (e) {}
            if (S.view === 'last') {
                if (!S.lastData || Date.now() - (S.lastData.ts || 0) > 15000) refresh();
                else { setSummary(); renderList(); }
            } else if (!S.data || Date.now() - (S.data.ts || 0) > 15000) {
                refresh();
            } else {
                setSummary();
                renderList();
            }
        }
    }

    function applyTheme() {
        try {
            wrap.classList.toggle('light', !isDarkTheme());
        } catch (e) {}
    }

    // 聊天有新消息 / 切聊天时，面板开着就自动重扫（防抖）
    let refreshTimer = null;
    const evHooks = [];
    function scheduleRefresh() {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
            if (!S.loading) refresh();
        }, 700);
    }
    try {
        const c = ctx();
        const et = c.eventTypes || {};
        const names = [et.MESSAGE_RECEIVED, et.MESSAGE_SENT, et.CHAT_CHANGED].filter(Boolean);
        const onEv = () => {
            if (panel.classList.contains('show')) scheduleRefresh();
        };
        names.forEach((n) => c.eventSource.on(n, onEv));
        evHooks.push(() => names.forEach((n) => {
            try {
                c.eventSource.removeListener(n, onEv);
            } catch (e) {}
        }));

        // 真·上一轮：酒馆真正发请求时激活的世界书条目（预算已经砍完、概率已经掷过）
        try {
            S.last = (c.chatMetadata && c.chatMetadata.__wbtk_last) || null;
        } catch (e) {}
        const actName = et.WORLD_INFO_ACTIVATED || 'world_info_activated';
        const onActivated = (entries) => {
            if (!Array.isArray(entries) || !entries.length) return;
            const seen = new Set();
            const items = [];
            for (const e of entries) {
                const key = `${e.world}.${e.uid}`;
                if (seen.has(key)) continue;
                seen.add(key);
                items.push({
                    world: String(e.world || ''),
                    uid: e.uid,
                    name: String(e.comment || e.name || '(未命名条目)'),
                    content: String(e.content || ''),
                    constant: !!e.constant,
                    keys: Array.isArray(e.key) ? e.key.map(String) : [],
                    secondaryKeys: Array.isArray(e.keysecondary) ? e.keysecondary.map(String) : [],
                    logic: Number(e.selectiveLogic ?? 0),
                    scanDepth: 0,
                    caseSensitive: null,
                    matchWholeWords: null,
                    disabled: false,
                    ignoreBudget: false,
                    stickyActive: false,
                    cooling: false,
                    fromLast: true,
                    order: Number(e.order ?? 0),
                    position: Number(e.position ?? 0),
                    depth: Number(e.depth ?? 4),
                    decorators: Array.isArray(e.decorators) ? e.decorators.slice() : [],
                    sticky: Number(e.sticky ?? 0) || 0,
                    probability: e.useProbability === false ? 100 : Number(e.probability ?? 100),
                });
            }
            S.last = { ts: Date.now(), items };
            try {
                c.chatMetadata.__wbtk_last = S.last;
                if (typeof c.saveMetadata === 'function') c.saveMetadata();
            } catch (e) {}
            if (panel.classList.contains('show') && S.view === 'last') refresh();
        };
        c.eventSource.on(actName, onActivated);
        evHooks.push(() => {
            try {
                c.eventSource.removeListener(actName, onActivated);
            } catch (e) {}
        });
    } catch (e) {}

    function setStatus(text) {
        S.status = text || '';
        status.textContent = S.status;
    }

    function setSummary() {
        const d = S.view === 'last' ? S.lastData : S.data;
        if (!d) {
            sum.textContent = S.view === 'last' ? '还没有上一轮记录：先发一条消息' : '还没扫描';
            return;
        }
        sum.innerHTML = '';
        const t = d.totals;
        if (S.view === 'last') {
            const line = el('div');
            line.append(el('span', null, '上一轮实际进上下文 '), el('b', null, String(t.count)), el('span', null, ` 条 · ${fmt(t.tk)} tk`));
            const line2 = el('div');
            line2.append(el('span', null, '记录于 ' + new Date(d.ts).toLocaleString('zh-CN', { hour12: false }) + '，就是酒馆那次真发请求时激活的条目'));
            sum.append(line, line2);
            return;
        }
        const line = el('div');
        line.append(
            el('span', null, '实际进上下文 '),
            el('b', null, String(t.count)),
            el('span', null, ` 条 · ${fmt(t.tk)} tk`),
        );
        if (t.cutCount) {
            line.append(el('span', null, ' ｜ 规则应激活 '), el('b', null, String(t.ruleCount)), el('span', null, ` 条 · ${fmt(t.ruleTk)} tk`));
        }
        const pct = d.budget ? Math.round((t.tk / d.budget) * 100) : 0;
        const line2 = el('div');
        line2.append(
            el('span', null, `预算 ${fmt(d.budget)} tk（${pct}%）· 上下文 ${fmt(d.maxContext)} · `),
            el('span', null, d.source === 'st' ? '酒馆扫描' : '本地近似'),
        );
        sum.append(line, line2);
        if (t.cutCount) {
            const line3 = el('div');
            line3.append(
                el('span', 'warn', `⚠ 预算不够，${t.cutCount} 条按规则会激活但没进上下文（下面标「预算外」）`),
            );
            sum.appendChild(line3);
        }
    }

    let lastComputing = null;
    async function computeLast() {
        if (!S.last || !Array.isArray(S.last.items) || !S.last.items.length) return null;
        const items = S.last.items.map((raw) => ({
            ...raw,
            key: `${raw.world}.${raw.uid}`,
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

    async function refresh() {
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
        try {
            const data = await collect((done, total) => {
                if (total) setStatus(`统计 tk ${done}/${total}`);
            });
            S.data = data;
            setSummary();
            renderList();
            setStatus(`刷新于 ${new Date(data.ts).toLocaleTimeString('zh-CN', { hour12: false })}`);
        } catch (e) {
            console.error('[WB-TK]', e);
            setStatus('扫描失败：' + (e && e.message ? e.message : e));
            sum.textContent = '扫描失败：' + (e && e.message ? e.message : e);
        } finally {
            S.loading = false;
            btnRefresh.disabled = false;
        }
    }

    function bookOpen(name) {
        return !S.closedBooks.has(name);
    }

    function entryOpen(bookName, it) {
        return S.openEntries.has(`${bookName}.${it.uid}`);
    }

    function renderList() {
        list.textContent = '';
        const d = S.view === 'last' ? S.lastData : S.data;
        if (!d) {
            list.appendChild(el('div', 'empty', '点 ⟳ 扫描一次'));
            return;
        }
        if (!d.books.length) {
            list.appendChild(el('div', 'empty', '这次生成没有任何世界书条目被激活（或没有绑定世界书）'));
            return;
        }
        const grand = d.totals.tk || 1;
        for (const book of d.books) {
            list.appendChild(renderBook(book, grand));
        }
    }

    function renderBook(book, grand) {
        const box = el('div', 'book');
        if (bookOpen(book.name)) box.classList.add('open');

        const head = el('div', 'book-h');
        head.append(el('span', 'caret', '▶'));
        head.append(el('span', 'name', book.name));
        const meta = el('span', 'meta');
        meta.append(el('b', null, String(book.active.length)), el('span', null, `/${book.allCount} 条 · `), el('b', null, fmt(book.total)), el('span', null, ' tk'));
        if (book.cut.length) {
            meta.append(el('span', 'tag amber', `预算外 ${book.cut.length}`));
        }
        const share = el('span', 'share', Math.round((book.total / grand) * 100) + '%');
        head.append(meta, share);
        head.addEventListener('click', () => {
            if (S.closedBooks.has(book.name)) S.closedBooks.delete(book.name);
            else S.closedBooks.add(book.name);
            box.classList.toggle('open', bookOpen(book.name));
        });

        const body = el('div', 'book-b');
        const extraSet = new Set(book.extras);
        const base = S.showInactive ? book.items.filter((it) => !extraSet.has(it)) : book.items.filter((it) => it.active || it.cut);
        const rows = sortItems(base);
        for (const it of rows) body.appendChild(renderEntry(book, it));

        if (book.extras.length) {
            body.appendChild(el('div', 'divider', 'EJS 常驻 / 注入条目（模板插件处理，不计入上面的合计）'));
            for (const it of book.extras) body.appendChild(renderEntry(book, it, true));
        }

        box.append(head, body);
        return box;
    }

    function renderEntry(book, it, isExtra) {
        const row = el('div', 'entry');
        const lit = it.active || it.cut;
        if (!lit || it.disabled) row.classList.add('off');
        const key = `${book.name}.${it.uid}`;
        if (S.openEntries.has(key)) row.classList.add('open');

        const head = el('div', 'entry-h');
        head.append(el('span', 'tk', typeof it.tk === 'number' ? fmt(it.tk) : '…'));
        if (it.disabled) head.append(el('span', 'tag gray', '停用'));
        if (!lit && !isExtra) head.append(el('span', 'tag gray', '未激活'));
        if (it.stickyActive) head.append(el('span', 'tag amber', '粘性'));
        if (it.cooling) head.append(el('span', 'tag gray', '冷却中'));
        if (lit && it.constant) head.append(el('span', 'tag blue', '蓝灯'));
        else if (lit && it.matched) head.append(el('span', 'tag green', '绿灯'));
        else if (lit && it.decorators.includes('@@activate')) head.append(el('span', 'tag gray', '@@activate'));
        else if (lit && it.fromLast) head.append(el('span', 'tag green', '绿灯/其它'));
        else if (lit && !it.stickyActive && !isExtra) head.append(el('span', 'tag gray', '递归/外部'));
        if (it.cut) head.append(el('span', 'tag amber', '预算外'));
        if (isExtra) head.append(el('span', 'tag amber', 'EJS常驻'));
        if (it.probability > 0 && it.probability < 100) head.append(el('span', 'tag gray', `概率${it.probability}%`));
        if (it.sticky > 0) head.append(el('span', 'tag gray', `粘${it.sticky}`));
        if (it.delay > 0) head.append(el('span', 'tag gray', `延${it.delay}`));
        if (/<%/.test(it.content)) head.append(el('span', 'tag ejs', 'EJS'));
        if (/\b(getwi|getWorldInfo|activewi|activateWorldInfo|getWorldInfoData)\s*\(/.test(it.content)) head.append(el('span', 'tag ejs', 'EJS取书'));
        head.append(el('span', 'nm', it.name));

        const body = el('div', 'entry-b');
        const meta = el('div', 'entry-meta');
        const bits = [
            `顺序 ${it.order}`,
            `${POS_NAME[it.position] || '位置?'}${it.position === 4 ? ' ' + it.depth : ''}`,
            `uid ${it.uid}`,
        ];
        if (!it.active) bits.push('未激活');
        if (it.disabled) bits.push('已停用');
        if (it.keys.length) bits.push(`keys: ${it.keys.slice(0, 6).join(' / ')}${it.keys.length > 6 ? ' …' : ''}`);
        if (it.secondaryKeys.length) bits.push(`次键(${LOGIC_NAME[it.logic] || it.logic}): ${it.secondaryKeys.slice(0, 4).join(' / ')}`);
        if (it.matched) bits.push(`命中: ${it.matched}`);
        for (const b of bits) meta.append(el('span', null, b));

        const pre = el('div', 'entry-pre', it.content || '（空）');
        const acts = el('div', 'entry-acts');
        const btnCopy = el('button', 'mini', '复制');
        btnCopy.addEventListener('click', async (e) => {
            e.stopPropagation();
            try {
                await hostWin.navigator.clipboard.writeText(it.content || '');
                btnCopy.textContent = '已复制';
                setTimeout(() => (btnCopy.textContent = '复制'), 1200);
            } catch (err) {
                btnCopy.textContent = '复制失败';
                setTimeout(() => (btnCopy.textContent = '复制'), 1200);
            }
        });
        acts.append(btnCopy);
        const out = el('span', 'ejs-out');
        if (/<%/.test(it.content)) {
            const btnEjs = el('button', 'mini', '算 EJS');
            btnEjs.addEventListener('click', async (e) => {
                e.stopPropagation();
                await calcEjs(it, btnEjs, out);
            });
            acts.append(btnEjs);
        }
        acts.append(out);

        body.append(meta, pre, acts);

        head.addEventListener('click', () => {
            if (S.openEntries.has(key)) S.openEntries.delete(key);
            else S.openEntries.add(key);
            row.classList.toggle('open', S.openEntries.has(key));
        });

        row.append(head, body);
        return row;
    }

    async function calcEjs(it, btn, out) {
        btn.disabled = true;
        btn.textContent = '计算中…';
        out.textContent = '';
        try {
            const E = window.EjsTemplate || hostWin.EjsTemplate;
            if (!E) throw new Error('没找到 EjsTemplate（提示词模板插件没启用？）');
            const evalTemplate = E.evalTemplate || E.evaltemplate;
            const prepareContext = E.prepareContext;
            if (typeof evalTemplate !== 'function' || typeof prepareContext !== 'function') {
                throw new Error('EjsTemplate 接口不完整（提示词模板插件版本过旧？）');
            }
            const env = await prepareContext();
            const rendered = await evalTemplate.call(E, it.content, env);
            const n = await countTokens(rendered);
            const base = typeof it.tk === 'number' ? it.tk : 0;
            const diff = n - base;
            out.textContent = `渲染后 ${fmt(n)} tk（原文 ${fmt(base)}，${diff >= 0 ? '+' : ''}${fmt(diff)}）`;
        } catch (e) {
            out.textContent = 'EJS 计算失败：' + (e && e.message ? e.message : e);
        } finally {
            btn.disabled = false;
            btn.textContent = '算 EJS';
        }
    }

    function destroy() {
        try {
            clearTimeout(refreshTimer);
        } catch (e) {}
        cleanups.forEach((fn) => {
            try {
                fn();
            } catch (e) {}
        });
        evHooks.forEach((fn) => {
            try {
                fn();
            } catch (e) {}
        });
        try {
            if (root && root.parentNode) root.parentNode.removeChild(root);
        } catch (e) {}
        try {
            if (healTimer) clearInterval(healTimer);
        } catch (e) {}
        try {
            delete hostWin.__WBTK__;
        } catch (e) {}
    }

    signalReady(!silent);
    return api;
}

/* ------------------------------------------------------------ 自检/自愈 */

let healTimer = null;

function signalReady(withToast) {
    try {
        console.log(`[WB-TK] v${VERSION} 已挂载（世界书激活 · TK 面板）`);
    } catch (e) {}
    if (withToast) toast(`世界书 TK v${VERSION} 已加载：点右下角「书tk」，或按 Alt+W`);
}

function boot() {
    try {
        if (hostWin.__WBTK__ && typeof hostWin.__WBTK__.destroy === 'function') hostWin.__WBTK__.destroy();
    } catch (e) {}
    try {
        const existing = doc.getElementById(ROOT_ID);
        if (existing) existing.remove();
    } catch (e) {}
    try {
        ui = mount({ silent: false });
        hostWin.__WBTK__ = Object.assign({}, ui, { version: VERSION });
    } catch (e) {
        console.error('[WB-TK] 挂载失败', e);
    }
    if (healTimer) clearInterval(healTimer);
    healTimer = setInterval(() => {
        try {
            if (!doc.getElementById(ROOT_ID)) {
                ui = mount({ silent: true });
                if (ui) hostWin.__WBTK__ = Object.assign({}, ui, { version: VERSION });
            }
        } catch (e) {}
    }, 2500);

    // 第一次装上先自动开一次，确认脚本活着；之后不再自作主张
    try {
        if (!hostWin.localStorage.getItem('wbtk:first-open')) {
            hostWin.localStorage.setItem('wbtk:first-open', '1');
            setTimeout(() => {
                try {
                    if (hostWin.__WBTK__ && typeof hostWin.__WBTK__.open === 'function') hostWin.__WBTK__.open(true);
                } catch (e) {}
            }, 1200);
        }
    } catch (e) {}
}

if (doc.body) boot();
else doc.addEventListener('DOMContentLoaded', boot, { once: true });
