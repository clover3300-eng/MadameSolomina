// ===== КОЛОНКА САЙДБАРА И ВКЛАДКИ СТРАНИЦ (десктоп, от 1024px) =====
// Модуль рисует четыре узла:
//   #sbxNav   — разделы и портфели (в свёрнутом виде — та же навигация рейкой).
//               «Обзор» — все портфели вместе, строка «Портфели» под ним раскрывается, и
//               каждый портфель открывает тот же «Обзор» только про себя. В рейке список
//               выезжает сбоку;
//   #sbxTerm  — кнопка «Терминал» над чертой подвала;
//   #sbxGuest — приглашение войти вместо строки кабинета (только гость);
//   #pgTabs   — вкладки страницы у разделов, где экранов несколько.
//
// РАЗДЕЛОВ СЕМЬ, ЭКРАНОВ БОЛЬШЕ. Похожее объединено: «Торговля» и «Операции» —
// это «Сделки», «Показатели» и «Отчёты» — «Аналитика», «Индекс» и «Терминал» —
// «Рынок», а подбор, риск-профиль и проверка на истории — «Расчёт». Экраны
// раздела стоят вкладками НА СТРАНИЦЕ, раздел помнит последнюю открытую.
//
// АДРЕСА НЕ ИЗМЕНИЛИСЬ: пункт колонки — это та же вкладка сайта (switchTab) или
// та же подвкладка «Портфелей» (pfxGoTab), поэтому ссылки, «назад» и F5 работают
// как раньше (js/route-hash.js).
//
// ИСХОДНЫЕ ССЫЛКИ #sbNav ОСТАЮТСЯ В РАЗМЕТКЕ: по ним живёт мобильная шторка, и по
// ним же мы узнаём, что показывать, — «Админку» прячет роль (js/admin.js), свои
// вкладки добавляет админка (js/tab-gates.js), «Готовый портфель» появляется
// после расчёта (js/calc-mode.js).
//
// ЧИСЛА. Модуль «Портфелей» ленивый (ensurePortfoliosJs), поэтому доходности и
// метка ребаланса запоминаются в браузере и на любой странице видны сразу, а
// через секунду-другую после загрузки сверяются с живыми ценами.
//
// НАСТРОЙКИ ВИДА (тема, фон, копия, отчёты) — окошко шестерёнки в подвале. Само окошко
// (window.sbPop) общее со страницей «Обзор», его стили — .ovx.p-pop в portfolios-overview.css.
(function () {
    'use strict';
    var MQ = window.matchMedia ? window.matchMedia('(min-width: 1024px)') : { matches: false };
    function wide() { return MQ.matches; }
    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function readJson(key) { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { return {}; } }
    function writeJson(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} }
    function curTab() { try { return (typeof currentTab !== 'undefined' && currentTab) || 'home'; } catch (e) { return 'home'; } }
    function isMac() { return /Mac|iPhone|iPad/.test(navigator.platform || ''); }
    var CTRL = isMac() ? '⌘' : 'Ctrl ';

    // ---------- иконки: Lucide (ISC), сетка 24, штрих 1.75 ----------
    // Класс f — замкнутый контур: у активного раздела он заливается тоном акцента.
    var IC = {
        overview:  '<rect width="7" height="9" x="3" y="3" rx="1" class="f"/><rect width="7" height="5" x="14" y="3" rx="1" class="f"/><rect width="7" height="9" x="14" y="12" rx="1" class="f"/><rect width="7" height="5" x="3" y="16" rx="1" class="f"/>',
        rebal:     '<path d="M12 3v18"/><path d="m19 8 3 8a5 5 0 0 1-6 0zV7" class="f"/><path d="M3 7h1a17 17 0 0 0 8-2 17 17 0 0 0 8 2h1"/><path d="m5 8 3 8a5 5 0 0 1-6 0zV7" class="f"/><path d="M7 21h10"/>',
        deals:     '<path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/>',
        stats:     '<path d="M21 12c.552 0 1.005-.449.95-.998a10 10 0 0 0-8.953-8.951c-.55-.055-.998.398-.998.95v8a1 1 0 0 0 1 1z" class="f"/><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/>',
        mkt:       '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
        plan:      '<rect width="16" height="20" x="4" y="2" rx="2" class="f"/><line x1="8" x2="16" y1="6" y2="6"/><line x1="16" x2="16" y1="14" y2="18"/><path d="M16 10h.01"/><path d="M12 10h.01"/><path d="M8 10h.01"/><path d="M12 14h.01"/><path d="M8 14h.01"/><path d="M12 18h.01"/><path d="M8 18h.01"/>',
        academy:   '<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z" class="f"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>',
        admin:     '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" class="f"/>',
        ports:     '<path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2" class="f"/>',
        close:     '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m16 15-3-3 3-3"/>',
        open:      '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m14 9 3 3-3 3"/>',
        fold:      '<path d="m6 9 6 6 6-6"/>',
        right:     '<path d="m9 18 6-6-6-6"/>',
        cand:      '<path d="M9 5v4M9 15v3M17 3v2M17 15v4"/><rect width="4" height="6" x="7" y="9" rx="1"/><rect width="4" height="10" x="15" y="5" rx="1"/>',
        tick:      '<path d="m5 12.5 4.5 4.5L19 7"/>',
        gear:      '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',
        eye:       '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
        eyeoff:    '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.8 10.8 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
        plus:      '<path d="M5 12h14"/><path d="M12 5v14"/>',
        login:     '<path d="m10 17 5-5-5-5"/><path d="M15 12H3"/><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/>',
        plug:      '<path d="M12 22v-5"/><path d="M15 8V2"/><path d="M17 8a1 1 0 0 1 1 1v4a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1z"/><path d="M9 8V2"/>',
        page:      '<rect x="2" y="4" width="20" height="16" rx="2" class="f"/><path d="M14 4v4"/><path d="M18 4v4"/><path d="M2 8h20"/>'
    };
    function ic(name, size, stroke) {
        return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' +
            (stroke || 1.75) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[name] + '</svg>';
    }

    // ---------- карта сайта ----------
    // Экран: подпись, адрес и чем он открывается — вкладкой сайта (tab) или
    // подвкладкой «Портфелей» (pfx).
    var LEAF = {
        overview:  { tx: 'Обзор',               href: '/portfolios',           pfx: 'overview' },
        rebal:     { tx: 'Ребаланс',            href: '/portfolios#rebal',     pfx: 'rebal' },
        trading:   { tx: 'Торговля',            href: '/portfolios#trading',   pfx: 'trading', al: 'терминал заявка купить продать' },
        ops:       { tx: 'Операции',            href: '/portfolios#ops',       pfx: 'ops', al: 'журнал история сделок' },
        analytics: { tx: 'Показатели',          href: '/portfolios#analytics', pfx: 'analytics', al: 'аналитика диверсификация' },
        reports:   { tx: 'Отчёты',              href: '/portfolios#reports',   pfx: 'reports' },
        ports:     { tx: 'Портфели',            href: '/portfolios#ports',     pfx: 'ports', al: 'мои портфели список сравнение' },
        settings:  { tx: 'Настройки портфелей', href: '/portfolios#settings',  pfx: 'settings' },
        market:    { tx: 'Индекс',              href: '/market',        tab: 'market', al: 'тепловая карта мосбиржа' },
        terminal:  { tx: 'Терминал',            href: '/market-stocks', tab: 'market-stocks', al: 'акции облигации таблица бумаги' },
        calc:      { tx: 'Подбор',              href: '/calc',          tab: 'calc', al: 'рассчитать портфель калькулятор' },
        result:    { tx: 'Готовый портфель',    href: '/portfolio',     tab: 'portfolio' },
        risk:      { tx: 'Риск-профиль',        href: '/calc',          tab: 'calc', al: 'тест анкета стратегия' },
        test:      { tx: 'Проверка на истории', href: '/backtest',      tab: 'backtest', al: 'тест портфеля бэктест' },
        academy:   { tx: 'Академия',            href: '/rebalance',     tab: 'rebalance', al: 'обучение ребалансировка идеи' },
        admin:     { tx: 'Админка',             href: '/admin',         tab: 'admin' }
    };
    // name — вкладка сайта, чьё переименование в админке меняет подпись раздела
    var MINE = [
        { k: 'overview', tx: 'Обзор',     ic: 'overview', to: ['overview'] },
        { k: 'rebal',    tx: 'Ребаланс',  ic: 'rebal',    to: ['rebal'] },
        { k: 'deals',    tx: 'Сделки',    ic: 'deals',    to: ['trading', 'ops'],       hint: 'Торговля и операции' },
        { k: 'stats',    tx: 'Аналитика', ic: 'stats',    to: ['analytics', 'reports'], hint: 'Показатели и отчёты' }
    ];
    var OPEN = [
        { k: 'mkt',     tx: 'Рынок',    ic: 'mkt',     to: ['market', 'terminal'], name: 'market', hint: 'Индекс и терминал' },
        { k: 'plan',    tx: 'Расчёт',   ic: 'plan',    to: ['calc', 'result', 'risk', 'test'], name: 'calc', hint: 'Подбор, риск-профиль, проверка на истории' },
        { k: 'academy', tx: 'Академия', ic: 'academy', to: ['academy'], name: 'rebalance' }
    ];
    var ADMIN = { k: 'admin', tx: 'Админка', ic: 'admin', to: ['admin'], name: 'admin' };

    function shown(el) { return !!el && el.style.display !== 'none'; }
    function renamed(tab) {
        var t = '';
        try { t = (window.tabGates && window.tabGates.titleOf(tab)) || ''; } catch (e) {}
        return t;
    }
    // Своё имя из админки старше нашего. «Академия Ребалансировки» и просто
    // «Академия» — одно и то же имя: в строке стоит короткое.
    function secName(s) {
        var t = s.name ? renamed(s.name) : '';
        return t && t.toLowerCase().indexOf(s.tx.toLowerCase()) !== 0 ? t : s.tx;
    }
    function leafName(k) {
        var t = k === 'terminal' || k === 'test' || k === 'result' ? renamed(LEAF[k].tab) : '';
        return t || LEAF[k].tx;
    }
    function leavesOf(s) {
        // «Готовый портфель» — экран прежнего расчёта (телефон): вкладкой он виден,
        // только пока на нём стоят, — по старой ссылке /portfolio
        return s.to.filter(function (k) { return k !== 'result' || curTab() === 'portfolio'; });
    }
    // «Админка» по роли и вкладки, добавленные в админке
    function extraSections() {
        var out = [];
        Array.prototype.forEach.call(document.querySelectorAll('#sbNav .sb-item.gx-custom[data-tab]'), function (a) {
            var tab = a.getAttribute('data-tab'), lb = a.querySelector('.sb-label'), k = 'x-' + tab;
            LEAF[k] = { tx: lb ? lb.textContent : tab, href: '/' + tab, tab: tab };
            out.push({ k: k, tx: LEAF[k].tx, ic: 'page', to: [k] });
        });
        if (shown($('sbAdminBtn'))) out.push(ADMIN);
        return out;
    }

    // ---- кто что видит ----
    // Гостю не показываем то, что без аккаунта не работает: у него остаются
    // Рынок, Расчёт и Академия. Без облака (пустые ключи в js/supabase-config.js)
    // входа не бывает вовсе — там доступно всё. Пока сессия поднимается, судим по
    // сохранённому ключу входа: иначе у вошедшего мелькал бы гостевой список.
    function authed() {
        var s = window.supa;
        if (!s || !s.enabled || s.isAuthed()) return true;
        if (s.ready) return false;
        try {
            for (var i = 0; i < localStorage.length; i++) if (/^sb-.*-auth-token$/.test(localStorage.key(i))) return true;
        } catch (e) {}
        return false;
    }

    // ---------- где мы ----------
    var pending = '';   // куда идём, пока грузится модуль «Портфелей»
    function pfxTab() {
        if (window.PF && PF.pfxEffTab) { try { return PF.pfxEffTab(); } catch (e) {} }
        if (!localItems().length) return 'overview';
        var h = location.hash.slice(1);
        if (h) return h.indexOf('pf-') === 0 ? 'pf:' + h.slice(3) : h;
        try { return localStorage.getItem('pf_subtab_v1') || 'overview'; } catch (e) { return 'overview'; }
    }
    function place() {
        var t = curTab();
        if (t === 'portfolios') {
            if (pending) return pending;
            var p = pfxTab();
            return p.indexOf('trading') === 0 ? 'trading' : LEAF[p] || p.indexOf('pf:') === 0 ? p : 'overview';
        }
        if (t === 'calc') return document.body.classList.contains('pb-risk') ? 'risk' : 'calc';   // js/podbor.js
        if (t === 'market-bonds') return 'terminal';
        for (var k in LEAF) if (LEAF[k].tab === t) return k;
        return LEAF['x-' + t] ? 'x-' + t : '';
    }
    function sectionOf(leaf) {
        return MINE.concat(OPEN, ADMIN).filter(function (s) { return s.to.indexOf(leaf) >= 0; })[0] || null;
    }

    // ---------- переходы ----------
    var LAST_KEY = 'sb_last_v1';   // { раздел: последняя открытая вкладка } — позиция UI, в облако не едет
    var settingsBack = '';
    // «Портфели» ленивые: switchTab поднимает цепочку, но pfxGoTab появляется
    // только после неё — действие ждёт колбэка ensurePortfoliosJs
    function goPf(leaf, run) {
        pending = leaf;
        if (curTab() !== 'portfolios') window.switchTab('portfolios');
        var go = function () {
            pending = '';
            if (curTab() === 'portfolios') run();
            sync();
        };
        if (window.ensurePortfoliosJs) window.ensurePortfoliosJs(go); else go();
        sync();
    }
    function go(leaf) {
        if (leaf === 'overview') { goPf(leaf, function () { scopeTo('all'); }); return; }
        if (leaf.indexOf('pf:') === 0) {
            // портфель открывается на «Обзоре». Скрытого из общих цифр там нет, и у человека со
            // своей раскладкой нет выбора портфеля: им остаётся страница самого портфеля
            goPf(leaf, function () { if (!scopeTo(leaf.slice(3))) window.pfxOpenPf(leaf.slice(3)); });
            return;
        }
        var L = LEAF[leaf], was = place();
        if (!L) return;
        if (L.pfx) {
            goPf(leaf, function () { if (leaf === 'trading') window.pfxGoTrading(); else window.pfxGoTab(L.pfx); });
            return;
        }
        // подбор, риск-профиль и проверку на истории открывает их модуль (js/podbor.js)
        if (!(window.PB && PB.go && PB.go(leaf)) && was !== leaf) window.switchTab(L.tab);
        sync();
    }
    function scopeTo(id) {
        var ok = !window.PF || !PF.ovxScope || PF.ovxScope(id);
        if (!ok && id !== 'all') return false;
        if (PF.pfxEffTab() === 'overview') PF.renderNoAnim(); else window.pfxGoTab('overview');
        return true;
    }
    // чей «Обзор» открыт: 'all' или id портфеля (до загрузки модуля — как запомнил браузер)
    function scope() {
        var id = window.PF && PF.ovx ? (PF.ovxHas() ? PF.ovx.S.scope : 'all') : readJson('pf_ov_v1').scope;
        return id && localItems().some(function (p) { return p.id === id && !p.hidden; }) ? id : 'all';
    }
    // терминал во весь экран, а кому торговать пока нельзя — страница с объяснением
    function goTerm() {
        goPf('trading', function () { if (window.brokerApi && brokerApi.canTrade()) window.pftEnterTerminal(); else window.pfxGoTab('trading'); });
    }
    // Раздел возвращает на вкладку, которую в нём открывали последней; клик по
    // уже открытому разделу ведёт к его первой вкладке.
    function goSection(s) {
        var here = place(), to = leavesOf(s);
        if (to.indexOf(here) >= 0) { go(to[0]); return; }
        var last = readJson(LAST_KEY)[s.k];
        go(to.indexOf(last) >= 0 && last !== 'result' ? last : to[0]);
    }
    // новый портфель встаёт на место нажатой строки — туда же переходит фокус
    function addPortfolio() {
        goPf('overview', function () {
            var nav = $('sbxNav'), had = nav.contains(document.activeElement);
            window.pfAddPortfolio();
            sync();
            if (had) focusOn(nav.querySelector('[aria-current="page"]'));
        });
    }
    // шестерёнка — переключатель: повторный клик возвращает туда, откуда пришли
    function toggleSettings() {
        var here = place();
        if (here === 'settings') {
            var back = settingsBack || 'overview';
            settingsBack = '';
            goPf(back, function () { if (back.indexOf('pf:') === 0) window.pfxOpenPf(back.slice(3)); else window.pfxGoTab(back); });
        } else {
            settingsBack = curTab() === 'portfolios' ? here : '';
            goPf('settings', function () { window.pfxGoTab('settings'); });
        }
    }

    // ---------- настройки колонки ----------
    var PREFS = 'sb_prefs_v1';     // { pfo: false — список портфелей свёрнут, done: ['levels', …] } — едет в облако
    function prefs() { return readJson(PREFS); }
    function setPref(k, v) {
        var p = prefs();
        p[k] = v;
        writeJson(PREFS, p);
        sync();
    }

    // ---------- портфели ----------
    var SNAP = 'sb_pf_v1';         // последние посчитанные числа; в облако не едут, при выходе стираются
    var MAX = 4;
    var STALE_MS = 5 * 60000;
    var snapStr = '';
    // список портфелей всегда настоящий: из модуля, а пока он не загружен — из хранилища
    function localItems() {
        if (window.PF && PF.store && PF.store.items) return PF.store.items;
        var it = readJson('portfolios_v1').items;
        return Array.isArray(it) ? it : [];
    }
    function clock(ts) {
        var d = new Date(ts), p = function (n) { return n < 10 ? '0' + n : '' + n; };
        return new Date().toDateString() === d.toDateString()
            ? p(d.getHours()) + ':' + p(d.getMinutes())
            : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '');
    }
    // state: live — числа по живым ценам; wait — запомненные, цены ещё идут;
    // stale — цены старые, биржа молчит; none — чисел нет и пока не будет
    function pfData() {
        var items = localItems(), m = null, snap = readJson(SNAP);
        try { if (window.PF && PF.sbModel) m = PF.sbModel(); } catch (e) { m = null; }
        var live = !!(m && m.settled && m.okTs), src = snap, i;
        if (live) {
            src = { ts: m.okTs, drift: m.drift, pf: {} };
            for (i = 0; i < m.items.length; i++) src.pf[m.items[i].id] = m.items[i];
            var str = JSON.stringify(src);
            if (str !== snapStr) { snapStr = str; try { localStorage.setItem(SNAP, str); } catch (e) {} }
        }
        var ts = src.ts || 0, failed = !live && !!m && m.settled;
        var state = live ? (Date.now() - ts > STALE_MS ? 'stale' : 'live') : failed ? (ts ? 'stale' : 'none') : 'wait';
        var today = new Date(ts).toDateString() === new Date().toDateString();
        var rows = items.map(function (p) {
            var n = (src.pf || {})[p.id] || null;
            return {
                id: p.id, name: p.name || 'Портфель', color: p.color, off: !!p.hidden,
                empty: (n ? n.empty : !(p.holdings || []).length) && !((p.broker || {}).futs || []).length,
                sum: n ? n.sum : '', all: n ? n.all : null,
                day: n && (live || today) ? n.day : null,   // вчерашнее «сегодня» показывать нельзя
                known: !!n
            };
        });
        var drift = (src.drift || []).map(function (d) {
            var row = rows.filter(function (r) { return r.id === d.id; })[0];
            return row ? { name: row.name, d: d.d } : null;
        }).filter(Boolean);
        return { rows: rows, drift: drift, state: state, ts: ts, today: today };
    }

    var COLORS = { blue: '#3b82f6', green: '#10b981', amber: '#f59e0b', violet: '#8b5cf6', red: '#ef4444', cyan: '#06b6d4', pink: '#ec4899', slate: '#64748b' };
    function colorOf(c) { return COLORS[c] || (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : COLORS.blue); }

    // ---------- подсказки ----------
    // Свои, а не title: нужны две-три строки, появление с клавиатуры и маска сумм
    // (data-money, js/sums-privacy.js). Содержимое лежит здесь, у узла — ключ.
    var TIPS = {};
    function tip(key, title, lines, side) {
        TIPS[key] = { t: title, l: lines || [] };
        return ' data-tk="' + esc(key) + '" data-ts="' + (side || 'r') + '"';
    }

    // ---------- разделы ----------
    function plural(n, one, few, many) {
        var a = n % 10, b = n % 100;
        return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
    }
    function driftTip(d) {
        var l = [d.drift.map(function (x) {
            return '«' + x.name + '» на ' + x.d.toFixed(1).replace('.', ',') + ' п.п.';
        }).join(', ')];
        if (d.state === 'wait' || d.state === 'stale') l.push('По ценам на ' + clock(d.ts) + (d.state === 'wait' ? ', обновляем' : ''));
        return { t: 'Доли ушли от цели', l: l };
    }
    function cur(on) { return on ? ' aria-current="page"' : ''; }
    function secHtml(s, here, d, rail) {
        var on = s.to.indexOf(here) >= 0 && (s.k !== 'overview' || openPf(here) === 'all'), name = secName(s), n = s.k === 'rebal' ? d.drift.length : 0;
        var last = readJson(LAST_KEY)[s.k], href = LEAF[s.to.indexOf(last) >= 0 ? last : s.to[0]].href;
        var t = '', al = '', dt = n ? driftTip(d) : null;
        if (rail) t = dt ? tip('s-' + s.k, name, [dt.t + ':'].concat(dt.l)) : tip('s-' + s.k, name, s.hint ? [s.hint] : []);
        else if (dt) t = tip('s-' + s.k, dt.t, dt.l);
        if (n) al = ' aria-label="' + esc(name + ': ' + n + ' ' + plural(n, 'портфель ушёл', 'портфеля ушли', 'портфелей ушли') + ' от цели') + '"';
        else if (rail) al = ' aria-label="' + esc(name + (s.hint ? ': ' + s.hint.charAt(0).toLowerCase() + s.hint.slice(1) : '')) + '"';
        return '<a class="sbx-row' + (on ? ' on' : '') + '" href="' + esc(href) + '" data-n="' + esc(s.k) + '" data-act="sec"' + cur(on) + al + t + '>' +
            '<span class="sbx-ic">' + ic(s.ic, 20) + '</span>' +
            (rail ? (n ? '<i class="sbx-dot"></i>' : '')
                  : '<span class="sbx-tx">' + esc(name) + '</span>' +
                    (n ? '<span class="sbx-sig">' + n + ' ' + plural(n, 'портфель', 'портфеля', 'портфелей') + '</span>' : '')) + '</a>';
    }
    function openPf(here) { return here.indexOf('pf:') === 0 ? here.slice(3) : here === 'overview' ? scope() : 'all'; }
    function pillHtml(r, d) {
        if (r.empty) return '<span class="sbx-nil">пусто</span>';
        if (!r.all) return d.state === 'wait' && !r.known ? '<span class="sbx-skel"></span>' : '<span class="sbx-pct">—</span>';
        return '<span class="sbx-pct' + (d.state === 'stale' || !r.all.s ? '' : r.all.s > 0 ? ' up' : ' dn') + '">' + r.all.tx + '</span>';
    }
    function pfTip(r, d) {
        var l = [];
        if (r.empty) l.push('Пока без бумаг');
        else {
            if (r.sum) l.push({ m: r.sum });
            if (r.all || r.day) l.push([r.all && r.all.tx + ' за всё время', r.day && r.day.tx + ' сегодня'].filter(Boolean).join(', '));
            if (r.known && d.state !== 'live' && d.ts) l.push('По ценам на ' + clock(d.ts) + (d.state === 'wait' ? ', обновляем' : ''));
        }
        if (r.off) l.push('Не входит в общие цифры');
        return tip('p-' + r.id, r.name, l);
    }
    function pfHtml(r, cur0, d) {
        var on = cur0 === r.id, act = r.off ? 'Вернуть «' + r.name + '» в общие цифры' : 'Скрыть «' + r.name + '» из общих цифр';
        return '<div class="sbx-wrap' + (on ? ' on' : '') + (r.off ? ' off' : '') + (r.empty ? ' nil' : '') + '"><a class="sbx-row sbx-pf" href="/portfolios#pf-' + esc(encodeURIComponent(r.id)) + '" data-n="pf-' + esc(r.id) + '" data-act="pf" data-key="' + esc(r.id) + '"' +
            cur(on) + ' aria-label="' + esc(r.name + (r.empty ? ', пока без бумаг' : r.all ? ', ' + r.all.tx + ' за всё время' : '') + (r.off ? ', скрыт из общих цифр' : '')) + '"' + pfTip(r, d) + '>' +
            '<i class="sbx-dt" style="background:' + colorOf(r.color) + '" aria-hidden="true"></i><span class="sbx-tx">' + esc(r.name) + '</span>' + pillHtml(r, d) + '</a>' +
            (r.empty && !r.off ? '' : '<button type="button" class="sbx-eye sbx-g" data-e="eye-' + esc(r.id) + '" data-act="eye" data-key="' + esc(r.id) + '" aria-label="' + esc(act) + '"' +
                tip('e-' + r.id, r.off ? 'Вернуть в общие цифры' : 'Скрыть из общих цифр', [], 't') + '>' + ic(r.off ? 'eyeoff' : 'eye', 17) + '</button>') + '</div>';
    }
    function pfList(here, d) {
        var c = openPf(here);
        return '<div class="sbx-list pf">' + d.rows.map(function (r) { return pfHtml(r, c, d); }).join('') +
            (d.rows.length < MAX ? '<button type="button" class="sbx-row sbx-pf sbx-add" data-n="add" data-act="add">' + ic('plus', 15, 2.2) + '<span class="sbx-tx">Новый портфель</span></button>' : '') + '</div>';
    }
    // строка «Портфели»: раскрывает список на месте, а в рейке показывает его сбоку
    function portsHtml(here, d, rail) {
        var inn = openPf(here) !== 'all', open = prefs().pfo !== false;
        if (rail) return '<button type="button" class="sbx-row' + (inn ? ' on' : '') + '" data-n="ports" data-act="fly" aria-haspopup="true" aria-label="Портфели: выбрать"' + tip('ports', 'Портфели', []) + '><span class="sbx-ic">' + ic('ports', 20) + '</span></button>';
        return '<button type="button" class="sbx-row' + (inn && !open ? ' on' : '') + '" data-n="ports" data-act="fold" aria-expanded="' + open + '"><span class="sbx-ic">' + ic('ports', 20) + '</span><span class="sbx-tx">Портфели</span><span class="sbx-fold">' + ic('fold', 16, 2) + '</span></button>' + (open ? pfList(here, d) : '');
    }
    function emptyHtml() {
        return '<div class="sbx-empty"><b>Портфели</b><span>Здесь появятся ваши портфели и их доходность.</span>' +
            '<button type="button" class="sbx-cta" data-n="add" data-act="add">' + ic('plus', 17, 2) + 'Создать портфель</button>' +
            '<button type="button" class="sbx-ln" data-n="broker" data-act="broker">' + ic('plug', 17) + 'Подключить брокера</button></div>';
    }
    function navHtml(here, d, rail, me) {
        var all = function (a) { return a.map(function (s) { return secHtml(s, here, d, rail); }).join(''); };
        var line = '<div class="sbx-line" aria-hidden="true"></div>', rest = '<div class="sbx-list">' + all(OPEN.concat(extraSections())) + '</div>';
        if (!me) return rest;
        return '<div class="sbx-list">' + all(MINE.slice(0, 1)) + (d.rows.length ? portsHtml(here, d, rail) : '') + all(MINE.slice(1)) + '</div>' + line + rest + (d.rows.length || rail ? '' : emptyHtml());
    }

    // ---------- разборы Академии ----------
    // Разбор пройден, когда его пролистали до конца (rbxAcademyWatch в js/rebalance.js)
    var LESSONS = [['levels', 'Два уровня'], ['inside', 'Внутри классов'], ['annual', 'Раз в год']];
    window.sbAcademyDone = function (lesson) {
        var done = prefs().done || [];
        if (done.indexOf(lesson) < 0) setPref('done', done.concat(lesson));
    };
    function openLesson(key) {
        if (!window.rbxAcademyOpen) return;
        window.rbxAcademyOpen();
        if (window.rbxAcademyTab) window.rbxAcademyTab(key);
    }

    // ---------- подвал ----------
    // Имя и роль — из window.supa; технический email телеграм-аккаунтов не
    // показываем (см. isTechEmail в js/profile-menu.js).
    function footSync(me, here, rail, d) {
        var name = 'Кабинет', sub = '', real = false, s = window.supa;
        try {
            if (s && s.enabled && s.isAuthed()) {
                var pr = s.profile || {}, email = pr.email || (s.session && s.session.user && s.session.user.email) || '';
                var tech = /\.mstelegram\.local$/i.test(email);
                real = true;
                name = pr.name || (!tech && email ? email.split('@')[0] : 'Кабинет');
                sub = pr.role === 'owner' ? 'owner' : pr.role === 'admin' ? 'admin' : tech ? '' : email;
            }
        } catch (e) {}
        put('sbUserName', '<b>' + esc(name) + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : ''));
        $('sbPersonal').classList.toggle('authed', real);
        $('sbRailFoot').classList.toggle('guest', !me);
        put('sbxGuest', me ? '' : rail
            ? '<button type="button" class="sbx-row" data-n="login" data-act="login" aria-label="Войти"' + tip('login', 'Войти', ['Вести портфели и сверять доли с целью']) + '><span class="sbx-ic">' + ic('login', 20) + '</span></button><button type="button" class="sbx-row" data-n="set" data-act="settings" aria-label="Тема и фон"' + tip('set', 'Тема и фон', []) + '><span class="sbx-ic">' + ic('gear', 19) + '</span></button>'
            : '<span>Войдите, чтобы вести портфели и сверять доли с целью.</span><button type="button" class="sbx-cta" data-n="login" data-act="login">' + ic('login', 18) + 'Войти</button><button type="button" class="sbx-ln" data-n="set" data-act="settings">' + ic('gear', 17) + 'Тема и фон</button>');
        $('sbSettingsBtn').classList.toggle('on', here === 'settings');
        put('sbxTerm', !me ? '' : '<button type="button" data-n="term" data-act="term"' + (rail ? ' aria-label="Терминал"' + tip('term', 'Терминал', ['Стакан, график и заявки во весь экран']) : '') + '>' + ic('cand', 18) + (rail ? '' : '<span>Терминал</span>') + '</button>');
    }

    // ---------- вкладки страницы ----------
    // Экраны «Расчёта» дополняют ряд: справа свежесть цен и тема, у риск-профиля
    // метка с результатом, а во время покупки вместо вкладок одна дорога назад.
    function tabsHtml(here) {
        var s = sectionOf(here), to = s ? leavesOf(s) : [], bar = window.PB && PB.bar ? PB.bar() : null;
        if (to.length < 2) return '';
        if (bar && bar.back) return '<button type="button" class="pg-back" data-act="go" data-key="' + here + '">' + bar.back + '</button>' + bar.tail;
        return to.map(function (k) {
            return '<a href="' + LEAF[k].href + '" data-act="go" data-key="' + k + '"' + (k === here ? ' class="on"' : '') + cur(k === here) + '>' + esc(leafName(k)) +
                (k === 'risk' && bar && bar.chip ? '<em>' + bar.chip + '</em>' : '') + '</a>';
        }).join('') + (bar ? bar.tail : '');
    }

    // ---------- рендер ----------
    // Узел переписывается, только если разметка изменилась: фоновый тик цен не
    // должен рвать наведение и фокус. Фокус после замены возвращаем на ту же строку.
    var byMouse = 0;
    document.addEventListener('pointerdown', function () { byMouse = Date.now(); }, true);
    function put(id, html) {
        var el = $(id);
        if (!el || el.__h === html) return false;
        var a = document.activeElement, sel = '';
        if (a && el.contains(a)) ['data-n', 'data-e', 'data-key'].some(function (n) {
            var v = a.getAttribute(n);
            if (v) sel = '[' + n + '="' + (window.CSS && CSS.escape ? CSS.escape(v) : v) + '"]';
            return !!v;
        });
        el.innerHTML = html;
        el.__h = html;
        hideTip();
        if (sel) focusOn(el.querySelector(sel) || el.querySelector('[aria-current="page"]') || el.querySelector('[data-n]'));
        return true;
    }
    // программный фокус Chrome считает клавиатурным и рисует обводку; после мыши
    // она лишняя — гасим меткой до первого нажатия клавиши
    function focusOn(el) {
        if (!el) return;
        if (Date.now() - byMouse < 700) {
            el.classList.add('nofv');
            var off = function () {
                el.classList.remove('nofv');
                el.removeEventListener('blur', off);
                document.removeEventListener('keydown', off, true);
            };
            el.addEventListener('blur', off);
            document.addEventListener('keydown', off, true);
        }
        try { el.focus({ preventScroll: true }); } catch (e) {}
    }
    // Не хватило высоты — список прокручивается, и нижний край мягко гаснет
    function fit() { if ($('sbxNav') && $('sbxNav').clientHeight) edge(); }
    function edge() {
        var nav = $('sbxNav');
        nav.classList.toggle('more', nav.scrollTop + nav.clientHeight < nav.scrollHeight - 1);
    }
    function sync() {
        // крошка мобильной шапки зовётся отсюда же — раздел мог сменить имя
        if (window.renderHeaderBadge) { try { window.renderHeaderBadge(curTab()); } catch (e) {} }
        if (!$('sbxNav')) return;
        var tabs = $('pgTabs'), home = curTab() === 'home';
        if (!wide() || home) { put('pgTabs', ''); if (tabs) tabs.hidden = true; document.body.classList.remove('pg-tabs'); return; }
        var here = place(), me = authed(), rail = document.body.classList.contains('sb-rail');
        var sec = sectionOf(here);
        if (sec && sec.to.length > 1) {
            var last = readJson(LAST_KEY);
            if (last[sec.k] !== here) { last[sec.k] = here; writeJson(LAST_KEY, last); }
        }
        var d = me ? pfData() : { rows: [], drift: [], state: 'live', ts: 0 };
        put('sbxNav', navHtml(here, d, rail, me));
        footSync(me, here, rail, d);
        fit();
        var html = tabsHtml(here);
        put('pgTabs', html);
        tabs.hidden = !html;
        if (html) tabs.setAttribute('aria-label', secName(sec) + ': экраны');
        document.body.classList.toggle('pg-tabs', !!html);
        if (drifted !== d.drift.length) {
            drifted = d.drift.length;
            if (here === 'academy' && window.rbxTopSync) window.rbxTopSync();
        }
        prime(me, d);
    }
    var drifted = 0;
    window.sbCtxSync = sync;
    // то же число, что у метки «Ребаланса», — строке статуса на странице Академии
    // (js/rebalance.js); null — колонки нет (телефон), пусть считает сама
    window.sbDriftCount = function () { return wide() ? (authed() ? pfData().drift.length : 0) : null; };

    // Запомненные числа надо сверить: без захода в «Портфели» их некому считать.
    // Поднимаем модуль в спокойную минуту после загрузки страницы, один раз.
    var primed = false;
    function prime(me, d) {
        if (primed || !me || !d.rows.length || (window.PF && PF.sbModel) || !window.ensurePortfoliosJs) return;
        primed = true;
        var run = function () {
            window.ensurePortfoliosJs(function () { tick(); });
        };
        var later = function () { if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 4000 }); else setTimeout(run, 1500); };
        if (document.readyState === 'complete') later(); else window.addEventListener('load', later);
    }
    function tick() {
        if (!wide() || document.hidden || curTab() === 'home') return;
        try { if (window.PF && PF.ensureQuotes && PF.store.items.length) PF.ensureQuotes(); } catch (e) {}
        sync();
    }

    // ---------- показ подсказок ----------
    var tipEl = null, tipTimer = 0, tipFor = null;
    function hideTip() {
        clearTimeout(tipTimer);
        tipFor = null;
        if (tipEl) tipEl.classList.remove('on');
    }
    function showTip(el) {
        var T = TIPS[el.getAttribute('data-tk')];
        if (!T || !document.contains(el)) return;
        if (!tipEl) {
            tipEl = document.createElement('div');
            tipEl.id = 'sbxTip';
            tipEl.setAttribute('aria-hidden', 'true');
            document.body.appendChild(tipEl);
        }
        tipEl.innerHTML = '<b>' + esc(T.t) + '</b>' + T.l.map(function (x) {
            return x.m ? '<span data-money>' + esc(x.m) + '</span>' : '<span>' + esc(x) + '</span>';
        }).join('');
        // тело сжато zoom 0.9 (desktop-zoom.css): rect — в видимых px, left/top — в css-px
        var z = parseFloat(getComputedStyle(document.body).zoom) || 1, r = el.getBoundingClientRect(), side = el.getAttribute('data-ts');
        var w = tipEl.offsetWidth, h = tipEl.offsetHeight, x, y;
        if (side === 'r') {
            x = Math.max(r.right, $('sbPanel').getBoundingClientRect().right - 8 * z) / z + 14;
            y = (r.top + r.height / 2) / z - h / 2;
        } else {
            x = r.right / z - w + (side === 't' ? 40 : 0);
            y = side === 't' ? r.top / z - h - 7 : r.bottom / z + 7;
        }
        x = Math.max(8, Math.min(x, innerWidth / z - w - 8));
        y = Math.max(8, Math.min(y, innerHeight / z - h - 8));
        tipEl.style.left = x + 'px';
        tipEl.style.top = y + 'px';
        tipEl.classList.add('on');
    }
    function armTip(el, ms) {
        if (el === tipFor) return;
        hideTip();
        if (!el) return;
        tipFor = el;
        tipTimer = setTimeout(function () { if (tipFor === el) showTip(el); }, ms);
    }

    // ---------- поиск: разделы, портфели и действия (js/top-search.js) ----------
    // На телефоне пусто: там поиск остаётся поиском бумаг.
    window.sbFind = function (query) {
        var q = String(query || '').trim().toLowerCase();
        if (!wide() || !q) return [];
        var me = authed(), pool = [], add = function (t, k, icon, run, al) { pool.push({ nav: true, t: t, n: k, ic: ic(icon, 19), run: run, al: al || '' }); };
        (me ? MINE : []).concat(OPEN, extraSections()).forEach(function (s) {
            var to = leavesOf(s), nm = secName(s);
            add(nm, 'Раздел', s.ic, function () { goSection(s); }, to.length > 1 ? '' : LEAF[to[0]].al);
            if (to.length > 1) to.forEach(function (k) { add(leafName(k), nm, s.ic, function () { go(k); }, LEAF[k].al); });
        });
        if (me) {
            var rows = localItems();
            if (rows.length) {
                add('Сравнить портфели', 'Раздел', 'ports', function () { go('ports'); }, LEAF.ports.al);
                add('Настройки портфелей', 'Раздел', 'ports', function () { if (place() !== 'settings') toggleSettings(); });
            }
            rows.forEach(function (p) { add(p.name || 'Портфель', 'Портфель', 'ports', function () { go('pf:' + p.id); }); });
            if (rows.length < MAX) add('Новый портфель', 'Действие', 'plus', addPortfolio, 'создать добавить портфель');
        }
        LESSONS.forEach(function (l) { add('Разбор «' + l[1] + '»', 'Академия', 'academy', function () { openLesson(l[0]); }, 'обучение урок ' + l[1]); });
        var rank = function (x) {
            var t = x.t.toLowerCase();
            return t.indexOf(q) === 0 ? 0 : t.split(/[\s«-]+/).some(function (w) { return w.indexOf(q) === 0; }) ? 1
                : x.al.toLowerCase().split(' ').some(function (w) { return q.length > 1 && w.indexOf(q) === 0; }) ? 2 : 9;
        };
        return pool.map(function (x, i) { return [rank(x), i, x]; }).filter(function (x) { return x[0] < 9; })
            .sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).slice(0, 5).map(function (x) { return x[2]; });
    };

    // тем же пользуется «Подбор» (js/podbor.js): кто вошёл, куда вести, как войти
    function login() {
        window.switchTab('home');
        if (window.homeAuthMode) window.homeAuthMode('all');
    }
    window.sbAuthed = authed;
    window.sbGo = go;
    window.sbLogin = login;

    // ---------- клики ----------
    function onClick(e) {
        var hit = e.target.closest ? e.target.closest('[data-act]') : null;
        if (!hit) return;
        // ссылка с Ctrl/⌘/Shift — новая вкладка браузера, не наше дело
        if (hit.tagName === 'A' && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button)) return;
        e.preventDefault();
        hideTip();
        var act = hit.getAttribute('data-act'), key = hit.getAttribute('data-key') || '';
        if (act === 'sec') {
            var n = hit.getAttribute('data-n');
            var s = MINE.concat(OPEN, extraSections()).filter(function (x) { return x.k === n; })[0];
            if (s) goSection(s);
        }
        else if (act === 'go') go(key);
        else if (act === 'pf') go('pf:' + key);
        else if (act === 'fold') setPref('pfo', prefs().pfo === false);
        else if (act === 'fly') pop.open('fly', hit, pfList(place(), pfData()));
        else if (act === 'term') goTerm();
        else if (act === 'eye') window.ensurePortfoliosJs(function () { window.pfToggleHidden(key); sync(); });
        else if (act === 'add') addPortfolio();
        else if (act === 'broker') { if (window.brokerConnect) window.brokerConnect.open(); }
        else if (act === 'login') login();
        else if (act === 'theme') { if (window.requestThemeToggle) window.requestThemeToggle(); else window.toggleTheme(); }
        else if (act === 'settings') popSet(hit);
        else if (act === 'lesson') openLesson(key);
        if (pop.key === 'fly' && act !== 'fly') { if (act === 'eye') setTimeout(function () { pop.open('fly', pop.btn, pfList(place(), pfData()), true); }, 0); else pop.close(); }
    }

    // ---------- окошко у кнопки ----------
    // Одно на сайт: шестерёнка и список портфелей рейки, на «Обзоре» — звёздочка, срок прибыли,
    // выбор портфеля, стратегия, эшелоны и новости.
    // Повторное нажатие закрывает, again — перерисовать открытое.
    var pop = { key: '', btn: null };
    pop.el = function () {
        if (!pop.node) {
            pop.node = document.createElement('div');
            pop.node.hidden = true;
            document.body.appendChild(pop.node);
            // data-tk у строк меню — ключ подсказки, а на «Обзоре» это бумага: его обработчику такой клик не отдаём
            pop.node.addEventListener('click', function (e) { if (pop.key === 'set' || pop.key === 'fly') e.stopPropagation(); onSet(e); onClick(e); });
        }
        return pop.node;
    };
    pop.open = function (key, btn, html, again) {
        var e = pop.el();
        if (pop.key === key && !again) { pop.close(true); return; }
        hideTip();
        pop.key = key; pop.btn = btn;
        e.className = 'ovx p-pop ' + key;
        e.innerHTML = html;
        e.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
        // .ovx возвращает натуральный размер внутри сжатого тела, поэтому px тут видимые
        var r = btn.getBoundingClientRect(), w = e.offsetWidth, h = e.offsetHeight, side = key === 'fly',
            // вниз раскрываются окошки у кнопок сверху страницы и панелей; если снизу не хватает места — вверх
            down = /^(star|per|pf|imp|edl|gt|ech|nf|ivp|clr)$/.test(key) && (r.bottom + 8 + h < innerHeight - 8 || r.top < innerHeight / 2),
            right = /^(star|imp|edl|gt)$/.test(key);
        e.style.left = Math.max(8, Math.min(side ? r.right + 12 : right ? r.right - w : r.left, innerWidth - w - 8)) + 'px';
        e.style.top = Math.max(8, Math.min(side ? r.top - 8 : down ? r.bottom + 8 : r.top - h - 8, innerHeight - h - 8)) + 'px';
        if (!again) { var f = e.querySelector('[aria-pressed="true"],[aria-current="page"],button,a'); if (f) focusOn(f); }
    };
    pop.close = function (back) {
        if (!pop.key) return;
        pop.key = '';
        pop.node.hidden = true;
        pop.btn.setAttribute('aria-expanded', 'false');
        if (back && pop.btn.isConnected) focusOn(pop.btn);
    };
    window.sbPop = pop;
    document.addEventListener('pointerdown', function (e) { if (pop.key && !pop.node.contains(e.target) && !pop.btn.contains(e.target)) pop.close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && pop.key) { e.stopImmediatePropagation(); e.preventDefault(); pop.close(true); } }, true);
    window.addEventListener('resize', function () { pop.close(); });

    // ---------- настройки вида ----------
    function popSet(btn, again) {
        var dk = document.body.classList.contains('dark-mode'), B = window.siteBg, id = B && B.get(), has = authed() && localItems().length;
        var two = function (a) { return '<div class="two">' + a.map(function (x) { return '<button type="button" data-g="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>'; };
        pop.open('set', btn, '<p>Тема</p><div class="sgm">' + [['', 'Светлая'], ['1', 'Тёмная']].map(function (x) { return '<button type="button" data-g="theme" data-v="' + x[0] + '" aria-pressed="' + (!!x[0] === dk) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
            (dk || !B ? '' : '<p>Фон</p><div class="bgs">' + B.list().map(function (b) { var o = b.id === id; return '<button type="button" data-g="bg" data-v="' + esc(b.id) + '" class="sbgpv-' + esc(b.id) + '" aria-pressed="' + o + '" title="' + esc(b.name) + '" aria-label="Фон: ' + esc(b.name) + '">' + (o ? ic('tick', 15, 2.4) : '') + '</button>'; }).join('') + '</div>') +
            (authed() ? '<p>Резервная копия</p>' + two((has ? [['save', 'Выгрузить']] : []).concat([['load', 'Загрузить']])) : '') +
            (has ? '<p>Отчёт в Excel</p>' + two([['xls', 'Позиции'], ['xlt', 'Сделки']]) + '<div class="ln2">' + (document.querySelector('.ovx.px') ? '<button type="button" data-g="widget">Добавить виджет' + ic('right', 15) + '</button>' : '') + '<button type="button" data-g="ports">Сравнить портфели' + ic('right', 15) + '</button><button type="button" data-g="settings">Настройки портфелей' + ic('right', 15) + '</button></div>' : ''), again);
    }
    function onSet(e) {
        var b = e.target.closest('[data-g]');
        if (!b) return;
        var g = b.getAttribute('data-g'), v = b.getAttribute('data-v') || '', btn = pop.btn;
        var run = function (fn) { pop.close(true); if (window.ensurePortfoliosJs) window.ensurePortfoliosJs(function () { window[fn](); }); };
        if (g === 'theme') { if (!!v !== document.body.classList.contains('dark-mode')) { if (window.requestThemeToggle) window.requestThemeToggle(); else window.toggleTheme(); } }
        else if (g === 'bg') window.siteBg.set(v);
        if (g === 'theme' || g === 'bg') {
            // тема может смениться с задержкой: перерисовываем, когда класс уже новый
            setTimeout(function () { if (pop.key === 'set') { popSet(btn, true); focusOn(pop.node.querySelector('[data-g="' + g + '"][aria-pressed="true"]')); } }, 60);
        }
        else if (g === 'save') run('pfExportData');
        else if (g === 'xls') run('pfExportExcelAll');
        else if (g === 'xlt') run('pfExportTradesExcel');
        else if (g === 'widget') { pop.close(); window.pfxAddWidgetClick(); }
        else if (g === 'load') { pop.close(true); window.sbImport(); }
        else { pop.close(); if (g === 'ports') go('ports'); else if (place() !== 'settings') toggleSettings(); }
    }
    // загрузка портфелей из файла: поле одно, его же читает pfImportClick
    window.sbImport = function () {
        if (!window.ensurePortfoliosJs) return;
        window.ensurePortfoliosJs(function () {
            if (!$('pfBkpInput')) {
                var i = document.createElement('input');
                i.type = 'file'; i.id = 'pfBkpInput'; i.accept = 'application/json,.json'; i.style.display = 'none';
                i.onchange = function () { window.pfImportData(i); };
                document.body.appendChild(i);
            }
            window.pfImportClick();
        });
    };

    document.addEventListener('DOMContentLoaded', function () {
        var side = $('sideBar'), tabs = $('pgTabs');
        side.addEventListener('click', onClick);
        if (tabs) tabs.addEventListener('click', onClick);
        side.addEventListener('pointerover', function (e) {
            if (e.pointerType === 'touch') return;
            var el = e.target.closest('[data-tk]');
            // подпись строки уже на экране, поэтому в колонке подсказка не спешит
            armTip(el, el && el.classList.contains('sbx-pf') && !document.body.classList.contains('sb-rail') ? 450 : 120);
        });
        side.addEventListener('pointerleave', hideTip);
        side.addEventListener('focusin', function (e) {
            var el = e.target.closest('[data-tk]');
            if (el && el.matches(':focus-visible') && !el.classList.contains('nofv')) armTip(el, 300);
        });
        side.addEventListener('focusout', hideTip);
        $('sbxNav').addEventListener('scroll', function () { hideTip(); edge(); }, { passive: true });
        // высота меняется не только окном: догрузились шрифты, сменился подвал
        if (window.ResizeObserver) new ResizeObserver(fit).observe($('sbxNav'));
        TIPS.fold = { t: 'Свернуть', l: [CTRL + 'B'] };
        TIPS.mark = { t: 'Обновить страницу', l: [] };
        TIPS.find = { t: 'Поиск', l: [CTRL + 'K'] };
        TIPS.gear = { t: 'Настройки', l: ['Тема, фон, копия и отчёты'] };
        $('sbCmdKey').textContent = CTRL + 'K';
        // подписываемся здесь: клиент облака (js/supabase-client.js) грузится позже нас
        if (window.supa && window.supa.onChange) window.supa.onChange(sync);
        sync();
    });
    // марка меняет роль вместе с шириной колонки (updateCollapseLabel, js/sidebar.js)
    window.sbMarkTip = function (rail) {
        TIPS.mark = rail ? { t: 'Развернуть', l: [CTRL + 'B'] } : { t: 'Обновить страницу', l: [] };
    };
    if (MQ.addEventListener) MQ.addEventListener('change', sync);
    else if (MQ.addListener) MQ.addListener(sync);
    window.addEventListener('resize', fit);
    // тему меняют в разных местах, а её кнопка стоит в ряду вкладок «Расчёта»
    var dark = null;
    new MutationObserver(function () {
        var now = document.body.classList.contains('dark-mode');
        if (now !== dark) { dark = now; sync(); }
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    // цены и доли надо освежать и там, где «Портфели» не открыты
    setInterval(tick, 60000);
    document.addEventListener('visibilitychange', tick);
})();
