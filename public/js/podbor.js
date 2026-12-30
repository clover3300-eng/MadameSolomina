// ===== «ПОДБОР» · СОСТОЯНИЕ И УПРАВЛЕНИЕ =====
// Рабочая площадь раздела «Расчёт» на десктопе (от 1024px): подбор, покупка по
// списку, риск-профиль и проверка на истории. Четыре экрана, один модуль:
//   podbor-calc.js     данные и расчёт          podbor-view.js     разметка подбора
//   podbor-history.js  кривые за 1, 3 и 5 лет   podbor-screens.js  остальные экраны
// Здесь: что выбрано (P, хранится в podbor_v1), что открыто (S, живёт до
// перезагрузки), действия (act) и посадка на страницу.
//
// НА ТЕЛЕФОНЕ модуль молчит: там прежний «Расчёт» (js/calc-r5…r7.js) и прежний
// «Тест» (js/backtest.js). На десктопе их разметка остаётся в DOM скрытой.
//
// ЭКРАНЫ И ВКЛАДКИ. Подбор, покупка и риск-профиль живут на вкладке сайта calc и
// различаются классом на <body> (pb-buy, pb-risk), проверка — на вкладке backtest.
// Ряд вкладок над страницей рисует js/sidebar-ctx.js: он читает эти классы, а
// хвост ряда (свежесть цен, тема, «Назад») берёт из window.PB.bar().

(function () {
    'use strict';
    var PB = window.PB, U = PB.ui, T = PB.util;
    var KEY = 'podbor_v1', MIN_SUM = 1e5;
    var MQ = window.matchMedia('(min-width: 1024px)');
    var roots = {};                       // calc, backtest → корневой узел экрана
    var P = null;                         // параметры
    var S = { sel: '', month: null, hover: null };
    var H = null, histKey = '';           // кривые проверки на истории
    var M = null, quiz = [];

    function tab() { try { return currentTab; } catch (e) { return ''; } }
    function screen() {
        if (!MQ.matches) return '';
        if (tab() === 'backtest') return S.manual ? 'manual' : 'test';
        return tab() === 'calc' ? S.view || 'calc' : '';
    }

    // ---------- параметры ----------
    function load() {
        var v = T.readJson(KEY) || {}, old = 0, fee = 0.0005, tax = 0.13;
        try { old = getSumInputValue(); } catch (e) {}
        try { if (isFeeSelected && brokerFee >= 0) fee = brokerFee; } catch (e) {}
        try { tax = currentTax; } catch (e) {}
        P = {
            goal: /^(grow|month|work)$/.test(v.goal) ? v.goal : 'grow',
            sum: v.sum >= 0 ? v.sum : old || 1e6,
            eq: v.eq >= 0 && v.eq <= 100 ? v.eq : 50,
            fee: v.fee >= 0 ? v.fee : fee,
            tax: v.tax >= 0 ? v.tax : tax,
            period: [1, 3, 5].indexOf(v.period) >= 0 ? v.period : 5,
            pay: v.pay === 'list' ? 'list' : 'graph',
            ans: v.ans && v.ans.length === quiz.length ? v.ans : quiz.map(function () { return null; }),
            buy: v.buy && v.buy.items && v.buy.items.length ? v.buy : null
        };
    }
    function save() { T.writeJson(KEY, P); }
    function profile() {
        if (!quiz.length || P.ans.some(function (a) { return a == null; })) return null;
        return PB.profileByScore(quiz.reduce(function (s, q, i) { return s + q.o[P.ans[i]][1]; }, 0));
    }
    // то, от чего зависит состав: сменилось — прежние отметки о покупке не годятся
    function buyKey() { return [P.goal, P.sum, P.goal === 'grow' ? P.eq : 0, P.fee, P.tax].join('|'); }
    function started() {
        var B = P.buy;
        return !!B && !B.saved && B.key === buyKey() && Object.keys(B.done).length > 0;
    }

    // ---------- свежесть цен ----------
    // Время биржи московское: «16:27» сегодня, «28 декабря» в другой день
    function stamp(at) {
        var d = T.parseDay(at), time = String(at).slice(11, 16);
        if (!d) return null;
        var msk = new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 10);
        var day = d.getDate() + U.NB + U.MON_OF[d.getMonth()];
        return String(at).slice(0, 10) === msk ? { near: time, full: time } : { near: day, full: day + ', ' + time };
    }
    function feed() {
        var st = M && M.at ? stamp(M.at) : null;
        if (!M || (M.state === 'wait' && PB.busy())) return { tx: 'Загружаем цены', dot: 'wait', when: '' };
        if (M.demo) return { tx: 'Пример, цены условные', dot: 'off', when: '' };
        if (M.state === 'live') return { tx: 'Цены Мосбиржи' + (st ? ', ' + st.near : ''), dot: 'live', when: st ? st.full : '' };
        return { tx: st ? 'Цены от ' + st.full : 'Цены из таблицы', dot: 'off', when: st ? st.full : '' };
    }

    // ---------- отрисовка ----------
    var frame = 0;
    function render() { if (!frame) frame = requestAnimationFrame(draw); }
    function draw() {
        frame = 0;
        var at = screen(), root = roots[tab()], b = document.body.classList;
        b.toggle('pb-on', !!at);
        b.toggle('pb-buy', at === 'buy');
        b.toggle('pb-risk', at === 'risk');
        b.toggle('pb-manual', at === 'manual');
        if (!at || !root) return;
        M = PB.market();
        U.reset();
        U.patch(root, html(at));
        if (window.sbCtxSync) window.sbCtxSync();
        if (S.focus) {   // следующий вопрос с клавиатуры: фокус на первый ответ
            var el = root.querySelector(S.focus);
            S.focus = '';
            if (el) el.focus({ preventScroll: true });
        }
    }
    function html(at) {
        if (at === 'manual') return '<button type="button" class="pb-ob pb-bk2"' + U.on('click', function () { S.manual = false; render(); }) + '>' + U.ic('arrow-left', 16) + 'К проверке моего подбора</button>';
        if (!M && at !== 'risk') return waiting();
        var X = {
            P: P, S: S, M: M, do: act, quiz: quiz, profile: profile(), feed: feed(),
            guest: window.sbAuthed ? !window.sbAuthed() : false, started: started(), B: P.buy
        };
        if (at === 'risk') return PB.screens.risk(X);
        if (at === 'buy') return PB.screens.buy(X);
        if (at === 'test') { history(); X.H = H; return PB.screens.test(X); }
        X.R = PB.plan(P, M);
        return PB.screens.calc(X);
    }
    function waiting() {   // таблица с бумагами ещё едет
        var bar = '<span class="pb-sk"></span>';
        return '<div class="pb-fr" data-key="load" role="status" aria-label="Загружаем бумаги"><section class="pb-pn pb-cal">' + bar.repeat(6) + '</section><div class="pb-rgt pb-rgv"><section class="pb-pn pb-cd pb-top pb-skp">' + bar.repeat(5) +
            '</section><section class="pb-pn pb-cd pb-skp">' + bar.repeat(7) + '</section></div></div>';
    }

    // ---------- проверка на истории ----------
    // доли как в плане, но без округления до штук: на истории важен состав, а не остаток
    function shares() {
        var grow = P.goal === 'grow', eq = grow ? P.eq / 100 : 0, list = P.goal === 'month' && M.ladder.length ? M.ladder : M.bonds, out = [];
        if (eq < 1) list.forEach(function (o) { out.push({ t: o.t, n: o.n, bond: true, group: 'b', w: (1 - eq) / list.length }); });
        if (eq > 0) M.tiers.forEach(function (x) { x.l.forEach(function (s) { out.push({ t: s.t, n: s.n, bond: false, group: x.r, w: eq * x.w / x.l.length }); }); });
        return out;
    }
    function history() {
        if (M.demo) { H = { error: true }; histKey = ''; return; }
        var list = shares(), key = P.period + '|' + list.map(function (a) { return a.t + a.w; }).join();
        if (key === histKey) return;
        histKey = key;
        if (H && H.error) H = null;
        PB.history(list, P.period).then(function (h) { return h; }, function (e) {
            console.warn('[Подбор] история не загрузилась:', e && e.message);
            return { error: true };
        }).then(function (h) {
            if (key === histKey) { H = h; render(); }   // пока считали, могли выбрать другое
        });
    }
    var timer = 0;
    function stop() { clearInterval(timer); S.playing = false; S.pin = null; }

    // ---------- покупка ----------
    function snapshot() {
        var R = PB.plan(P, M), items = [], day = R.first && new Date(R.first.at), prof = PB.profileNear(P.eq), st = M.at && M.state === 'live' ? stamp(M.at) : null;
        R.bonds.forEach(function (r) {
            if (r.q) items.push({ id: r.o.t, t: r.o.t, n: r.o.n, code: r.o.code, bond: true, q: r.q, p: r.o.p, k: r.o.k, face: r.o.face, sum: r.sum, y: r.o.y });
        });
        R.tiers.forEach(function (x, i) {
            x.l.forEach(function (s) {
                var q = x.q[s.t];
                if (q) items.push({ id: s.t, t: s.t, n: s.n, code: s.t, bond: false, q: q, p: s.p, k: 0, lot: s.lot, sum: q * PB.unit(s, P.fee), ech: i + 1, up: s.up });
            });
        });
        // названия портфелей на сайте не длиннее 24 знаков
        return {
            key: buyKey(), goal: P.goal, eq: R.eq, at: st ? st.near : '', items: items, done: {}, saved: '',
            name: P.goal === 'grow' ? (prof.t.length > 24 ? prof.n : prof.t) : P.goal === 'month' ? 'Ежемесячный доход' : 'Купоны в дело',
            next: day ? 'Первый купон ' + day.getDate() + U.NB + U.MON_OF[day.getMonth()] + ', ' + U.rub(R.first.v) : 'Даты дивидендов объявят компании',
            then: P.goal === 'month' ? 'Дальше около ' + U.rub(R.payYear / 12) + ' каждый месяц'
                : P.goal === 'work' || !R.eq ? 'Докупайте бумаги на каждый купон'
                : 'Сверяйте доли ' + (/год/.test(prof.r) ? prof.r : 'хотя бы раз в год')
        };
    }
    // Модуль портфелей грузится лениво, а при обрыве сети ensurePortfoliosJs молчит:
    // ждём 12 секунд и отвечаем сами, иначе кнопка осталась бы нажатой навсегда.
    function withPortfolios(fn) {
        var once = function () { if (fn) { var f = fn; fn = null; clearTimeout(t); f(); } }, t = setTimeout(once, 12000);
        window.ensurePortfoliosJs(once);
    }
    function top() { var c = document.getElementById('contentArea'); if (c) c.scrollTop = 0; }

    // ---------- выгрузка ----------
    function csv(items, name) {
        var n = function (v) { return String(Math.round(v * 100) / 100).replace('.', ','); };
        var rows = [['Бумага', 'Код', 'Тип', 'Штук', 'Цена, ₽', 'НКД, ₽', 'Сумма, ₽']].concat(items.map(function (b) {
            return [b.n, b.code, b.bond ? 'облигация' : 'акция', b.q, n(b.p), b.bond ? n(b.k) : '', n(b.sum)];
        }));
        rows.push(['Итого', '', '', '', '', '', n(items.reduce(function (a, b) { return a + b.sum; }, 0))]);
        var text = '\ufeff' + rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/\u00a0/g, ' ').replace(/"/g, '""') + '"'; }).join(';'); }).join('\r\n');
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8;' }));
        a.download = name + '-' + T.iso(new Date()) + '.csv';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
    }

    // ---------- действия ----------
    function set(o) { for (var k in o) P[k] = o[k]; save(); render(); }
    function change(o) { S.sel = ''; S.month = null; set(o); }   // состав стал другим
    var copyTimer = 0;
    var act = {
        goal: function (g) { S.want = null; change({ goal: g }); },
        sum: function (v) { S.want = null; change({ sum: +v.slice(0, 10) || 0 }); },
        want: function (v) {
            v = +v.slice(0, 8) || 0;
            S.want = v ? U.int(v) : '';
            change({ sum: v ? PB.needFor(v, P, M) : 0 });
        },
        wantDone: function () { S.want = null; render(); },
        share: function (v) { change({ eq: Math.max(0, Math.min(100, v)) }); },
        fee: function (v) { change({ fee: v }); },
        tax: function (v) { change({ tax: v }); },
        useProfile: function (e, go) { change({ goal: 'grow', eq: e }); if (go) act.open('calc'); },
        pay: function (k) { set({ pay: k }); },
        select: function (id, m) {
            var open = S.sel !== id;
            S.sel = open ? id : '';
            S.month = open && m != null ? m : null;
            render();
        },
        month: function (m) { S.sel = ''; S.month = m; render(); },
        hover: function (m) { S.hover = m; render(); },
        tiers: function () { S.tiers = !S.tiers; render(); },
        copy: function (code) {
            var ok = function () {
                S.copied = code;
                render();
                clearTimeout(copyTimer);
                copyTimer = setTimeout(function () { S.copied = ''; render(); }, 1800);
            };
            if (navigator.clipboard) navigator.clipboard.writeText(code).then(ok, function () {});
        },
        chart: function (id) { openTradingViewDirect(id); },
        refresh: function () {
            if (M.demo) { location.reload(); return; }   // не приехала сама таблица: её читают один раз, при загрузке
            S.busy = true;
            render();
            PB.refresh(true).then(function () { S.busy = false; render(); });
        },
        open: function (leaf) { window.sbGo(leaf); },

        // покупка
        buy: function () {
            if (window.sbAuthed && !window.sbAuthed()) { window.sbLogin(); return; }
            if (!started()) P.buy = snapshot();
            S.sel = S.cur = S.error = '';
            S.view = 'buy';
            save(); render(); top();
        },
        back: function () { S.view = ''; render(); top(); },
        current: function (id) { S.cur = id; render(); },
        mark: function (id) {
            if (P.buy.done[id]) delete P.buy.done[id]; else P.buy.done[id] = 1;
            S.cur = '';
            save(); render();
        },
        markAll: function (on) {
            P.buy.done = {};
            if (on) P.buy.items.forEach(function (b) { P.buy.done[b.id] = 1; });
            S.cur = '';
            save(); render();
        },
        name: function (v) { P.buy.name = v; S.error = ''; save(); render(); },
        create: function () {
            var B = P.buy;
            if (S.saving || B.saved) return;
            S.saving = true;
            render();
            withPortfolios(function () {
                S.saving = false;
                var r = window.pfCreateFrom ? window.pfCreateFrom({ name: B.name, items: B.items, src: B.goal === 'month' ? 'monthly' : 'calc', targetBond: 100 - B.eq })
                    : { error: 'Не получилось создать портфель. Проверьте интернет и нажмите ещё раз, отметки сохранятся.' };
                S.error = r.error || '';
                B.saved = r.id || '';
                save(); render();
            });
        },
        undo: function () {
            var id = P.buy.saved;
            if (id) withPortfolios(function () {
                if (window.pfDeleteYes) { window.pfDeleteYes(id); P.buy.saved = ''; S.error = ''; }
                save(); render();
            });
        },
        openPortfolio: function () { window.sbGo('pf:' + P.buy.saved); },
        excel: function () { csv(S.view === 'buy' ? P.buy.items : snapshot().items, 'podbor'); },

        // риск-профиль
        step: function (i) { S.step = i; S.review = true; render(); },
        answer: function (i, o) {
            var was = profile(), keys = document.activeElement && document.activeElement.matches(':focus-visible');
            P.ans[i] = o;
            S.step = i;
            S.review = true;
            save(); render();
            if (was) return;   // ответы пересматривают: к итогу ведёт своя кнопка
            clearTimeout(S.next);
            S.next = setTimeout(function () {   // увидеть отметку и дальше
                S.step = null;
                S.review = false;
                S.focus = keys ? '.pb-qo, .pb-rsb .pb-go' : '';
                render();
            }, 160);
        },
        result: function () { S.step = null; S.review = false; render(); },
        again: function () { S.step = null; S.review = false; set({ ans: quiz.map(function () { return null; }) }); },

        // проверка на истории
        period: function (y) { stop(); S.at = null; set({ period: y }); },
        retry: function () { H = null; histKey = ''; render(); },
        manual: function () { stop(); S.manual = true; if (typeof btSetSource === 'function') btSetSource('manual'); render(); top(); },
        pin: function (x) { var same = !S.playing && S.pin === x; stop(); S.at = null; S.pin = same ? null : x; render(); },
        track: function (e, el) {
            if (S.playing) return;
            var r = el.getBoundingClientRect(), left = 62, w = r.width - left - 14;   // поля графика, .pb-ha
            S.at = Math.max(0, Math.min(1, (e.clientX - r.left - left) / w));
            render();
        },
        untrack: function () { S.at = null; render(); },
        play: function () {
            if (S.playing) { stop(); render(); return; }
            var n = H.p.length - 1, i = 0;
            S.playing = true; S.pin = 0; S.at = null;
            timer = setInterval(function () {
                if (++i > n || screen() !== 'test') stop(); else S.pin = i / n;
                render();
            }, Math.max(95, 1800 / n));
            render();
        }
    };

    // ---------- ряд вкладок (js/sidebar-ctx.js) ----------
    // back — вместо вкладок стоит «Назад к подбору»; tail — правый край ряда
    PB.bar = function () {
        var at = screen();
        if (!at || !P) return null;
        var f = feed(), dark = document.body.classList.contains('dark-mode'), p = profile();
        return {
            back: at === 'buy' ? U.ic('arrow-left', 17) + 'Назад к подбору' : '',
            chip: p ? p.e + '%' : '',
            tail: '<div class="pb-bar">' + (at === 'calc' || at === 'buy' ? '<span class="pb-feed pb-feed-' + f.dot + '">' + f.tx + '</span>' : '') +
                '<button type="button" data-act="theme" aria-label="' + (dark ? 'Светлая тема' : 'Тёмная тема') + '">' + U.ic(dark ? 'sun' : 'moon', 17) + '</button></div>'
        };
    };
    // Переход из ряда вкладок или меню. true — экран наш, дальше вести не надо
    PB.go = function (leaf) {
        if (!MQ.matches || !P) return false;
        if (leaf === 'test') S.manual = false;
        else if (leaf === 'risk') { S.view = 'risk'; S.review = false; S.step = null; }
        else if (leaf === 'calc') S.view = '';
        else return false;
        stop();
        S.sel = '';
        S.tiers = false;
        var to = leaf === 'test' ? 'backtest' : 'calc';
        if (tab() !== to) window.switchTab(to);
        draw(); top();
        return true;
    };

    // ---------- посадка ----------
    function mount(tabId, panel) {
        var host = document.getElementById(panel);
        if (!host) return;
        var el = document.createElement('div');
        el.className = 'pb';
        host.insertBefore(el, host.firstChild);   // первым: в ручном режиме отсюда же кнопка возврата над прежним тестом
        U.bind(el);
        roots[tabId] = el;
    }
    // Таблица и биржа приезжают в своё время. Пока экран открыт, раз в минуту
    // сверяемся (PB.refresh сам не ходит чаще раза в пять минут)
    var listWas = '';
    function watch() {
        if (!screen() || document.hidden) return;
        var now = '';
        try { now = bonds.length + '|' + !!window.demoData + '|' + (bonds[0] || {}).p; } catch (e) {}
        if (now !== listWas) { listWas = now; refresh(); }
    }
    function refresh() {
        if (!screen() || screen() === 'risk' || document.hidden) return;
        PB.refresh().then(render);
        render();
    }
    function init() {
        quiz = PB.quiz();
        load();
        // комиссия по умолчанию нужна и прежнему «Расчёту»: без неё его кнопка выключена
        try { if (!isFeeSelected) ndSelectFee(0.0005, '0,05%', null); } catch (e) {}
        mount('calc', 'panel-calc');
        mount('backtest', 'panel-backtest');
        var openQuiz = window.r5OpenQuiz;
        window.r5OpenQuiz = function () { if (!PB.go('risk') && openQuiz) openQuiz.apply(this, arguments); };
        var orig = window.switchTab;
        window.switchTab = function (t) {
            var was = tab(), r = orig.apply(this, arguments);
            if (tab() !== was) {
                if (was === 'calc' && S.view === 'buy') S.view = '';   // список ждёт под «Продолжить покупку»
                stop();
                draw();
                refresh();
            }
            return r;
        };
        document.addEventListener('keydown', function (e) {
            if (e.key !== 'Escape' || !screen() || !(S.tiers || S.sel)) return;
            S.sel = '';
            S.tiers = false;
            render();
        });
        document.addEventListener('pointerdown', function (e) {
            if (S.tiers && !e.target.closest('.pb-ech, .pb-ei')) { S.tiers = false; render(); }
        });
        MQ.addEventListener('change', function () { draw(); refresh(); });
        document.addEventListener('visibilitychange', refresh);
        window.addEventListener('load', function () { if (window.supa && window.supa.onChange) window.supa.onChange(render); });
        setInterval(watch, 500);
        setInterval(refresh, 60000);
        draw();
        refresh();
    }
    document.addEventListener('DOMContentLoaded', init);
})();
