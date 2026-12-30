// ===== «ПОРТФЕЛИ» · «ОБЗОР» НА ОДНОМ ЭКРАНЕ (модуль цепочки #pfLazySrc) =====
// Пять блоков конструктора и страница, которая из них собрана:
//   ov:main  бумаги, выплаты, операции + график дохода и капитала
//   ov:next  ближайшая выплата        ov:mix  из чего собрано, цель и перекладка
//   ov:map   карта рынка              ov:news новости по бумагам
//
// РАСКЛАДКА. PF.dashCfg.tpl === 'ov' — блоки стоят на своих местах и вместе
// занимают ровно окно (сетка в css/portfolios-overview.css, .ovw-pin). Человек
// потянул блок, добавил или убрал — раскладка «отпускается» в 'ovf': места и
// высоты замораживаются в col/span/h, дальше её ведёт обычный masonry-пакер.
// В обоих режимах блоки видны только по явному hidden[id] === 0 (см. pfdIsHidden).
//
// На телефоне конструктора нет: те же блоки идут стопкой (ovwPhoneHtml).
// Данные берём у ядра и соседних модулей, своих хранилищ, кроме положения
// переключателей (ovw_ui_v1), здесь нет.
(function () {
    'use strict';
    var PF = window.PF;
    var esc = PF.esc, attr = PF.attr, jsArg = PF.jsArg, dq = PF.dq, clamp = PF.clamp, findPf = PF.findPf, visibleItems = PF.visibleItems;
    var quotes = PF.quotes, aggHolding = PF.aggHolding, calcHold = PF.calcHold, calcPf = PF.calcPf;
    var NB = '\u00a0', DAY = 864e5;
    var MON = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
    var MONF = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
    var IDS = ['ov:main', 'ov:next', 'ov:news', 'ov:mix', 'ov:map'];
    var SPAN = { 'ov:main': 9, 'ov:next': 3, 'ov:news': 3, 'ov:mix': 3, 'ov:map': 6 };
    var COL = { 'ov:main': 1, 'ov:next': 10, 'ov:news': 10, 'ov:mix': 1, 'ov:map': 4 };
    var HGT = { 'ov:main': 558, 'ov:next': 344, 'ov:news': 609, 'ov:mix': 396, 'ov:map': 396 };

    // ---------- состояние переключателей ----------
    var UI_KEY = 'ovw_ui_v1';
    var U = (function () { try { return JSON.parse(localStorage.getItem(UI_KEY) || '{}') || {}; } catch (e) { return {}; } })();
    function saveUi() { try { localStorage.setItem(UI_KEY, JSON.stringify({ mode: U.mode, per: U.per, day: U.day, off: U.off, fold: U.fold })); } catch (e) {} }
    if (U.mode !== 'cap') U.mode = 'inc';
    if (['30', '90', '365'].indexOf(U.per) < 0) U.per = 'all';
    U.fold = U.fold || {};
    var S = { tab: 0, sel: '', next: 0, edit: false, nw: '', pf: '', ctl: false, strip: 0 };

    // ---------- числа и даты ----------
    function nf(n, d) { return Math.abs(n).toLocaleString('ru-RU', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
    function sign(n) { return n < 0 ? '−' : '+'; }
    function rub(n) { return n == null ? '—' : (Math.round(n) < 0 ? '−' : '') + nf(Math.round(n)) + NB + '₽'; }
    function srub(n) { return n == null ? '—' : (Math.round(n) ? sign(n) : '') + nf(Math.round(n)) + NB + '₽'; }
    function pct(n) { if (n == null || !isFinite(n)) return '—'; var r = Math.round(n * 10) / 10; return (r ? sign(r) : '') + nf(r, 1) + '%'; }
    function price(n) { return nf(n, n < 1 ? 4 : n < 10000 ? 2 : 0); }
    function short(n) {
        var a = Math.abs(n), s = n < 0 ? '−' : '';
        if (a >= 1e9) return s + nf(a / 1e9, a < 1e10 ? 2 : 1) + NB + 'млрд';
        if (a >= 1e6) return s + nf(a / 1e6, a < 1e7 ? 2 : 1) + NB + 'млн';
        if (a >= 1e4) return s + nf(a / 1e3) + NB + 'тыс.';
        return s + nf(a);
    }
    function cls(n) { return n == null || Math.abs(n) < 0.05 ? '' : n < 0 ? 'dn' : 'up'; }
    function day(iso) { var p = String(iso).slice(0, 10).split('-'); return new Date(+p[0], p[1] - 1, +p[2]); }
    function dm(d) { return d.getDate() + NB + MON[d.getMonth()]; }
    function dmy(d) { return dm(d) + (d.getFullYear() === new Date().getFullYear() ? '' : NB + d.getFullYear()); }
    function plural(n, a, b, c) { return PF.plural(n, a, b, c); }

    // ---------- значки ----------
    var IC = {
        chev: '<path d="m6 9 6 6 6-6"/>', right: '<path d="m9 6 6 6-6 6"/>', arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>', down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
        up: '<path d="M12 19V5M6 11l6-6 6 6"/>', sort: '<path d="m8 9 4-4 4 4M8 15l4 4 4-4"/>', back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
        target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>', check: '<path d="m5 12.5 4.5 4.500L19 7.5"/>',
        minus: '<path d="M6 12h12"/>', plus: '<path d="M6 12h12M12 6v12"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
        ctl: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5"/>',
        cal: '<rect x="4" y="5" width="16" height="15.5" rx="2.5"/><path d="M4 10h16M8 3v4M16 3v4"/>',
        pie: '<path d="M12 3.500a8.5 8.5 0 1 0 8.5 8.500H12Z"/><path d="M15.5 3.800a8.5 8.5 0 0 1 4.7 4.700h-4.700Z"/>',
        news: '<path d="M8 4h11.500v14a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-8H8"/><path d="M8 4v14a2 2 0 0 1-2 2M11.5 8H16v4h-4.500ZM11.5 16H16"/>',
        spark: '<path d="M12 4c.6 4.7 3.3 7.4 8 8-4.7.6-7.4 3.3-8 8-.6-4.7-3.3-7.4-8-8 4.7-.6 7.4-3.3 8-8Z"/>',
        pen: '<path d="M16.5 4.500a2.1 2.1 0 0 1 3 3L8 19l-4 1 1-4ZM13 20h7"/>', file: '<path d="M14 3.500H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-10ZM14 3.500v5h5M12 17v-5M9.5 14 12 11.500l2.5 2.5"/>',
        chart: '<path d="M4 4v16h16M8 15l3.5-4 3 2.500L20 8"/>'
    };
    function ic(k, s, w) {
        return '<svg viewBox="0 0 24 24" width="' + (s || 18) + '" height="' + (s || 18) + '" fill="none" stroke="currentColor" stroke-width="' + (w || 1.8) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[k] + '</svg>';
    }
    // Знаки компаний — свои рисунки на фирменном цвете; остальным бумагам первая буква
    var LOGO = {
        SBER: ['#1E8E3E', 'M20 12a8 8 0 1 1-4-6.900M8.5 11.500l3 3L20 6.5'],
        LKOH: ['#C8102E', 'M12 3c3.4 4.2 5.5 7 5.5 10.200a5.5 5.5 0 0 1-11 0C6.5 10 8.6 7.2 12 3ZM9.5 14a2.6 2.6 0 0 0 2.5 2.5'],
        GAZP: ['#0B6FC2', 'M12 3c1 3.5 5.5 5.5 5.5 10.300a5.5 5.5 0 0 1-11 0c0-2 1-3.3 2.2-4.6.5 1.6 1.3 2.3 2 2.500C10.3 8.5 10.5 5.5 12 3Z'],
        YDEX: ['#E5321B', 'M13.5 20V4h-2a4.5 4.5 0 0 0 0 9h2M11 13l-3.5 7'],
        T: ['#FFDD2D', 'M5 4.500h14v7.500c0 4-3 6.5-7 8-4-1.5-7-4-7-8ZM9 9h6M12 9v6', '#1C202A'],
        MTSS: ['#D9122B', 'M5 9.500a10 10 0 0 1 14 0M8 13a5.7 5.7 0 0 1 8 0M12 17h.01'],
        PHOR: ['#0E7C66', 'M5 19C5 10 10 5 19 5c0 9-4 13-10 13-1.5 0-2.5-.3-4 1ZM5 19c2-4 5-7 9-9'],
        TATN: ['#0F8A5F', 'M8 4c2 2.6 3.2 4.3 3.2 6.200a3.2 3.2 0 0 1-6.4 0C4.8 8.3 6 6.6 8 4ZM16 10c2 2.6 3.2 4.3 3.2 6.200a3.2 3.2 0 0 1-6.4 0c0-1.9 1.2-3.6 3.2-6.200Z']
    };
    LOGO.TATNP = LOGO.TATN; LOGO.SBERP = LOGO.SBER;
    var HUES = ['#4453EF', '#0E7C86', '#8A4FD0', '#B4531F', '#2F6FB5', '#A63A6B', '#4C7A2B', '#6A5D4D'];
    function logo(tk) {
        var g = LOGO[tk], h = 0;
        if (g) return '<i style="background:' + g[0] + ';color:' + (g[2] || '#fff') + '"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + g[1] + '"/></svg></i>';
        for (var k = 0; k < tk.length; k++) h = h * 31 + tk.charCodeAt(k) >>> 0;
        return '<i style="background:' + HUES[h % HUES.length] + ';color:#fff">' + esc(tk.charAt(0)) + '</i>';
    }

    // ---------- чей капитал показываем ----------
    // Вкладка портфеля — один портфель; на телефоне — выбранный в ленте; иначе все видимые
    function wide() { return PF.pfxWide(); }
    function scope() {
        if (PF.pfxIsPfTab(PF.dashTab) && wide()) { var p = findPf(PF.dashTab.slice(3)); if (p) return [p]; }
        var v = visibleItems();
        if (!wide() && S.pf) { var one = v.filter(function (x) { return x.id === S.pf; }); if (one.length) return one; }
        return v;
    }
    function inScope(pid) { return scope().some(function (p) { return p.id === pid; }); }
    function bondName(h) {
        var n = PF.assetDisplayName(h), m = /^(?:SU|ОФЗ[\s-]*(?:ПД|ИН|ПК|АД)?[\s-]*(?:SU)?)(\d{5})/.exec(n) || /^SU(\d{5})/.exec(h.ticker);
        return m ? 'ОФЗ' + NB + m[1] : n;
    }
    // Одна строка на бумагу, даже если она лежит в нескольких портфелях
    function papers() {
        var by = {}, out = [];
        scope().forEach(function (p) {
            calcPf(p).hs.forEach(function (x) {
                if (!x.h.ticker || !(x.c.qty > 0)) return;
                var k = x.h.type + ':' + x.h.ticker, r = by[k];
                if (!r) {
                    r = by[k] = { k: k, h: x.h, tk: x.h.ticker, type: x.h.type, name: x.h.type === 'bond' ? bondName(x.h) : x.h.ticker, qty: 0, inv: 0, val: 0, cur: x.c.cur, src: x.c.curSrc, pfs: [], from: '' };
                    out.push(r);
                }
                r.qty += x.c.qty; r.inv += x.c.invested; r.val += x.c.value; r.pfs.push(p.name);
                if (x.c.firstDate && (!r.from || x.c.firstDate < r.from)) r.from = x.c.firstDate;
            });
        });
        out.forEach(function (r) {
            var q = r.type === 'bond' ? null : quotes[r.tk], c = q && q.chgPct != null && isFinite(+q.chgPct) ? +q.chgPct : null;
            r.pnl = r.val - r.inv; r.all = r.inv > 0 ? r.pnl / r.inv * 100 : 0;
            r.dp = c; r.d = c == null || c <= -99.9 ? null : r.val - r.val / (1 + c / 100);
            r.wait = r.src === 'buy';                  // котировки ещё нет, доход неизвестен
        });
        out.sort(function (a, b) { return b.val - a.val; });
        return out;
    }
    function sums() {
        var o = { val: 0, inv: 0, cash: 0, st: 0, bd: 0, day: null };
        scope().forEach(function (p) {
            var c = calcPf(p), d = PF.dayDelta(p, c.value);
            o.val += c.value; o.inv += c.invested; o.st += c.stockVal; o.bd += c.bondVal; o.cash += +p.cash || 0;
            if (d != null && isFinite(d)) o.day = (o.day || 0) + d;
        });
        o.pnl = o.val - o.inv;
        return o;
    }

    // ---------- история ----------
    var idx = {}, ph = {};             // ряды индекса и цен бумаг: ключ → массив | 'load' | 'err'
    function hist(store, key, path, from) {
        var v = store[key];
        if (v) return v;
        if (typeof btFetchHistorySeries !== 'function') return (store[key] = 'err');
        store[key] = 'load';
        btFetchHistorySeries(path, from, PF.todayStr()).then(function (r) { store[key] = r && r.length > 1 ? r : 'err'; }, function () { store[key] = 'err'; })
            .then(function () { repaint('ov:main'); });
        return 'load';
    }
    function bench() { var s = sums(); return s.val > 0 && s.bd / s.val > 0.7 ? 'RGBI' : 'IMOEX'; }
    // Биржа могла не отдать историю какой-то бумаги (новый выпуск, снята с торгов): в ряду
    // нет ни её цены, ни затрат. Считаем её по цене покупки, иначе в последней, живой точке
    // линия прыгает на всю стоимость этой бумаги
    function whole(p, s) {
        var lots = [];
        (p.holdings || []).forEach(function (h) { if (h.ticker) aggHolding(h).lots.forEach(function (l) { if (+l.qty > 0 && l.buyDate) lots.push([l.buyDate, l.qty * (+l.buyPrice || 0)]); }); });
        lots.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
        for (var i = 0, j = 0, t = 0, out = []; i < s.length; i++) {
            while (j < lots.length && lots[j][0] <= s[i].d) t += lots[j++][1];
            var miss = t - s[i].inv;
            out.push(miss > 1 ? { d: s[i].d, c: s[i].c + miss, inv: t } : s[i]);
        }
        return out;
    }
    // суммарный ряд по дням: стоимость и вложенное; дыры закрываем прошлым значением
    function daily() {
        var ps = scope().filter(function (p) { return (p.holdings || []).some(function (h) { return h.ticker && aggHolding(h).qty > 0; }); });
        if (!ps.length) return { state: 'empty' };
        var per = [], busy = false, all = {};
        ps.forEach(function (p) {
            var r = PF.chartRaw[p.id], ch = PF.chartCache[p.id];
            if (r && r.series && r.series.length > 1) per.push(whole(p, r.series));
            else if (!(ch && ch.err)) busy = true;
        });
        if (busy) return { state: 'load' };
        if (!per.length) return { state: 'err' };
        per.forEach(function (s) { s.forEach(function (q) { all[q.d] = 1; }); });
        var ds = Object.keys(all).sort(), v = ds.map(function () { return 0; }), inv = v.slice();
        per.forEach(function (s) {
            for (var i = 0, j = 0, c = 0, n = 0; i < ds.length; i++) {
                while (j < s.length && s[j].d <= ds[i]) { c = s[j].c; n = s[j].inv; j++; }
                v[i] += c; inv[i] += n;
            }
        });
        var k = sums(), t = PF.todayStr();
        // последняя точка — живая и та же, что в числах над графиком
        if (PF.quotesTs && per.length === ps.length && k.val > 0) {
            if (ds[ds.length - 1] !== t) { ds.push(t); v.push(0); inv.push(0); }
            v[v.length - 1] = k.val; inv[inv.length - 1] = k.inv;
        }
        return ds.length > 1 ? { state: 'ok', d: ds, v: v, inv: inv } : { state: 'err' };
    }
    function cut(q) {
        if (q.state !== 'ok' || U.per === 'all') return q;
        var lim = PF.dateToIso(new Date(Date.now() - U.per * DAY)), a = 0;
        while (a < q.d.length - 2 && q.d[a] < lim) a++;
        return { state: 'ok', d: q.d.slice(a), v: q.v.slice(a), inv: q.inv.slice(a), part: a > 0 };
    }
    // те же покупки в те же дни, но на весь рынок: сколько стоил бы такой портфель
    function indexLine(q) {
        var b = bench(), r = hist(idx, b + q.d[0], '/iss/history/engines/stock/markets/index/securities/' + b + '.json', q.d[0]);
        if (typeof r === 'string') return { b: b, state: r };
        for (var i = 0, j = 0, c = r[0].c, units = q.v[0] / c, out = []; i < q.d.length; i++) {
            while (j < r.length && r[j].d <= q.d[i]) c = r[j++].c;
            if (i) units += (q.inv[i] - q.inv[i - 1]) / c;
            out.push(units * c);
        }
        return { b: b, state: 'ok', v: out };
    }

    // ---------- полотно графика ----------
    var G = null;                      // то, что сейчас нарисовано: для подсказки и выделения
    function ticks(lo, hi) {
        var raw = (hi - lo) / 5 || 1, p = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), s = [1, 2, 2.5, 5, 10].filter(function (k) { return k * p >= raw; })[0] * p, o = [];
        for (var t = Math.ceil(lo / s) * s; t <= hi + s * 1e-6; t += s) o.push(Math.abs(t) < s * 1e-6 ? 0 : t);
        return o;
    }
    function xlabels(ds) {
        var n = ds.length, a = day(ds[0]), b = day(ds[n - 1]), days = (b - a) / DAY, out = [], prev = '', last = -99, long = days > 900;
        for (var i = 0; i < n; i++) {
            var d = day(ds[i]), k = days < 50 ? Math.floor((d - a) / DAY / 7) : long ? d.getFullYear() : d.getFullYear() * 12 + d.getMonth(), x = i / (n - 1) * 100;
            if (k === prev) continue;
            var first = prev === ''; prev = k;
            if (first && days >= 50 || x < 5 || x > (wide() ? 86 : 76) || x - last < 12.5) continue;
            last = x;
            out.push([x, days < 50 ? dm(d) : long ? d.getFullYear() : MON[d.getMonth()] + (d.getMonth() ? '' : ' ' + d.getFullYear())]);
        }
        return out;
    }
    // o: d — даты, y — кривая, base — уровень, от которого красим, z — вторая кривая,
    //    step — ступени «внесли», tag/tagT — подпись уровня, fmt — подписи шкалы
    function plot(o) {
        var n = o.y.length, all = o.y.concat(o.z || [], o.step || [], o.base == null ? [] : [o.base]);
        var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), pad = (hi - lo) * .06 || Math.abs(hi) * .02 || 1;
        lo -= pad; hi += pad;
        var W = 1000, H = 1000, X = function (i) { return i / (n - 1) * W; }, Y = function (v) { return (hi - v) / (hi - lo) * H; };
        function path(a) { return a.map(function (v, i) { return (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); }).join(''); }
        var line = path(o.y), by = o.base == null ? H : Y(o.base), id = 'ovwg' + (++plot.n), s2 = '';
        if (o.step) o.step.forEach(function (v, i) { s2 += i ? 'H' + X(i).toFixed(1) + 'V' + Y(v).toFixed(1) : 'M0 ' + Y(v).toFixed(1); });
        var split = o.base != null && !o.step, k = clamp(by / H, 0, 1), pc = function (v) { return (v * 100).toFixed(2) + '%'; };
        var up = o.flip ? 'var(--gd)' : 'var(--gu)', dn = o.flip ? 'var(--gu)' : 'var(--gd)';
        var grad = split
            ? '<linearGradient id="' + id + 'l" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="' + H + '"><stop offset="' + pc(k) + '" stop-color="' + up + '"/><stop offset="' + pc(k) + '" stop-color="' + dn + '"/></linearGradient>' +
              '<linearGradient id="' + id + 'a" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="' + H + '"><stop offset="0" stop-color="' + up + '" stop-opacity=".34"/><stop offset="' + pc(k) + '" stop-color="' + up + '" stop-opacity=".04"/><stop offset="' + pc(k) + '" stop-color="' + dn + '" stop-opacity=".04"/><stop offset="1" stop-color="' + dn + '" stop-opacity=".4"/></linearGradient>'
            : '<linearGradient id="' + id + 'a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--gl)" stop-opacity=".2"/><stop offset="1" stop-color="var(--gl)" stop-opacity="0"/></linearGradient>';
        var end = o.y[n - 1], bad = split && (end < o.base) !== !!o.flip, tg = o.tag == null ? null : Y(o.tagT == null ? o.base : o.tagT) / H * 100;
        var ty = ticks(lo, hi).map(function (t) {
            var y = Y(t) / H * 100;
            if (t === o.base && split) return '';
            return '<div class="ovw-gy" style="top:' + y.toFixed(2) + '%">' + (tg != null && y > tg - 6 && y < tg + (o.tagN ? 16 : 6) ? '' : '<span data-money' + (o.pub ? '="off"' : '') + '>' + o.fmt(t) + '</span>') + '</div>';
        }).join('');
        G = { o: o, n: n, lo: lo, hi: hi };
        return '<div class="ovw-gp" tabindex="0" role="img" aria-label="' + attr(o.label) + '">' +
            '<div class="ovw-ys">' + ty + (tg == null ? '' : '<div class="ovw-gy z" style="top:' + tg.toFixed(2) + '%"><span class="tag"' + (o.tag === '0' ? '' : ' data-money' + (o.pub ? '="off"' : '')) + '>' + o.tag + '</span>' + (o.tagN ? '<em' + (tg < 7 ? ' class="u"' : '') + '>' + o.tagN + '</em>' : '') + '</div>') + '</div>' +
            '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true"><defs>' + grad + '</defs>' +
                '<path d="' + line + 'L' + W + ' ' + by.toFixed(1) + 'L0 ' + by.toFixed(1) + 'Z" fill="url(#' + id + 'a)"/>' +
                (split ? '<path d="M0 ' + by.toFixed(1) + 'H' + W + '" class="b"/>' : '') + (s2 ? '<path d="' + s2 + '" class="i"/>' : '') +
                (o.z ? '<path d="' + path(o.z) + '" class="z"/>' : '') +
                '<path d="' + line + '" class="m" stroke="' + (split ? 'url(#' + id + 'l)' : 'var(--gl)') + '"/></svg>' +
            '<i class="ovw-end' + (split ? bad ? ' dn' : ' up' : '') + '" style="top:' + (Y(end) / H * 100).toFixed(2) + '%"></i>' +
            '<i class="ovw-cx"></i><i class="ovw-cd"></i><i class="ovw-rg"></i><div class="ovw-tip" role="status"></div></div>' +
            '<div class="ovw-gx">' + xlabels(o.d).map(function (l) { return '<span style="left:' + l[0].toFixed(1) + '%">' + l[1] + '</span>'; }).join('') + '<span class="e">сегодня</span></div>';
    }
    plot.n = 0;

    // подсказка под курсором, стрелки с клавиатуры и выделение отрезка протяжкой
    var hv = { i: -1, a: -1, down: false };
    function hover(box, i, a) {
        if (!G || !box) return;
        i = clamp(i, 0, G.n - 1);
        var o = G.o, X = function (k) { return k / (G.n - 1) * 100; }, range = a >= 0 && a !== i, l = Math.min(a, i), r = Math.max(a, i);
        var tip = box.querySelector('.ovw-tip'), cx = box.querySelector('.ovw-cx'), cd = box.querySelector('.ovw-cd'), rg = box.querySelector('.ovw-rg');
        cx.style.left = cd.style.left = X(i) + '%'; cd.style.top = (G.hi - o.y[i]) / (G.hi - G.lo) * 100 + '%';
        rg.style.left = X(l) + '%'; rg.style.width = range ? X(r) - X(l) + '%' : 0;
        tip.innerHTML = range ? '<b>' + dmy(day(o.d[l])) + ' – ' + dmy(day(o.d[r])) + '</b>' + o.range(l, r) : '<b>' + (i === G.n - 1 ? 'Сегодня' : dmy(day(o.d[i]))) + '</b>' + o.tip(i);
        var c = range ? (X(l) + X(r)) / 2 : X(i);
        tip.style.left = c + '%'; tip.style.setProperty('--tx', c < 22 ? '-12%' : c > 78 ? '-88%' : '-50%');
        box.classList.toggle('rng', range); box.classList.add('hot');
        hv.i = i; hv.a = a;
    }
    function leave() { var b = document.querySelector('.ovw-gp.hot'); if (b) b.classList.remove('hot', 'rng'); hv.i = hv.a = -1; hv.down = false; }
    function at(box, e) { var r = box.getBoundingClientRect(); return Math.round((e.clientX - r.left) / r.width * (G.n - 1)); }
    document.addEventListener('pointermove', function (e) {
        var b = e.target.closest && e.target.closest('#pfWrap .ovw-gp');
        if (hv.down && !b) b = document.querySelector('#pfWrap .ovw-gp');
        if (!b || !G) { if (hv.i >= 0 && !hv.down) leave(); return; }
        hover(b, at(b, e), hv.down ? hv.a < 0 ? at(b, e) : hv.a : -1);
    });
    document.addEventListener('pointerdown', function (e) {
        var b = e.target.closest && e.target.closest('#pfWrap .ovw-gp');
        if (!b || !G || e.button) return;
        hv.down = e.pointerType === 'mouse'; hover(b, at(b, e), -1); hv.a = hv.i;
    });
    document.addEventListener('pointerup', function () { hv.down = false; });
    document.addEventListener('keydown', function (e) {
        var b = e.target.classList && e.target.classList.contains('ovw-gp') ? e.target : null;
        if (!b || !G || !/^(ArrowLeft|ArrowRight|Escape)$/.test(e.key)) return;
        e.preventDefault();
        if (e.key === 'Escape') { leave(); return; }
        var from = hv.i < 0 ? G.n - 1 : hv.i;
        hover(b, from + (hv.i < 0 ? 0 : e.key === 'ArrowLeft' ? -1 : 1), e.shiftKey ? hv.a >= 0 ? hv.a : from : -1);
    });
    document.addEventListener('focusout', function (e) { if (e.target.classList && e.target.classList.contains('ovw-gp')) leave(); });

    // ---------- блок «Бумаги и график» ----------
    function call(a, v) { return ' onclick="ovwDo(\'' + a + '\'' + (v == null ? '' : ',\'' + jsArg(v) + '\'') + ',event)"'; }
    function seg(list, cur, a, lbl) {
        return '<span class="ovw-seg" role="group" aria-label="' + lbl + '">' + list.map(function (x) {
            return '<button type="button"' + (x[0] === cur ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + call(a, x[0]) + '>' + x[1] + '</button>';
        }).join('') + '</span>';
    }
    function tabs() {
        return '<div class="ovw-tabs" role="tablist">' + ['Бумаги', 'Выплаты', 'Операции'].map(function (t, i) {
            return '<button type="button" role="tab" aria-selected="' + (S.tab === i) + '"' + (S.tab === i ? ' class="on"' : '') + call('tab', i) + '>' + t + '</button>';
        }).join('') + '</div>';
    }
    function chrome(id) { return wide() ? PF.pfdInChromeHtml(id) : ''; }
    function stat(cap, p, sum, k, main) {
        return '<div class="ovw-st' + (main ? ' big' : '') + '"><small>' + cap + (p ? '<sup class="' + k + '">' + p + '</sup>' : '') + '</small><b class="' + k + '" data-money>' + sum + '</b></div>';
    }
    function listHtml(ps) {
        var G2 = [['stock', 'Акции'], ['bond', 'Облигации'], ['future', 'Фьючерсы']], d = !!U.day;
        var out = '<button type="button" class="ovw-per"' + call('day') + ' title="Показать изменение ' + (d ? 'за всё время' : 'за сегодня') + '">' + (d ? 'за сегодня' : 'за всё время') + ic('sort', 14) + '</button><div class="ovw-ls" data-skey="ovw-ls">';
        G2.forEach(function (g) {
            var a = ps.filter(function (r) { return g[0] === 'stock' ? r.type !== 'bond' && r.type !== 'future' : r.type === g[0]; });
            if (!a.length) return;
            var base = 0, res = 0, any = false, shut = !!U.fold[g[0]];
            a.forEach(function (r) {
                if (d ? r.d == null : r.wait) return;
                any = true; res += d ? r.d : r.pnl; base += d ? r.val - r.d : r.inv;
            });
            var p = any && base > 0 ? res / base * 100 : null;
            out += '<button type="button" class="ovw-gh' + (shut ? ' shut' : '') + '" aria-expanded="' + !shut + '"' + call('fold', g[0]) + '>' + ic('chev', 14, 2) + '<b>' + g[1] + '</b><i>' + a.length + '</i><span class="' + cls(p) + '">' + pct(p) + '</span></button>';
            if (!shut) out += a.map(function (r) {
                var v = d ? r.dp : r.wait ? null : r.all;
                return '<button type="button" class="ovw-r' + (S.sel === r.k ? ' on' : '') + '" aria-pressed="' + (S.sel === r.k) + '"' + call('paper', r.k) + '><span>' + esc(r.name) + '</span><span class="' + cls(v) + '">' + (v == null && !d ? '…' : pct(v)) + '</span></button>';
            }).join('');
        });
        return out + '</div>';
    }
    function hint(icon, t, s, btn) { return '<div class="ovw-hint"><i>' + ic(icon, 24, 1.7) + '</i><p>' + t + '</p>' + (s ? '<small>' + s + '</small>' : '') + (btn || '') + '</div>'; }
    function capitalHtml() {
        var k = sums(), full = daily(), q = cut(full), inc = U.mode === 'inc', wait = PF.pfQuotesWarming(), sk = PF.skelHtml(150, 26);
        var head = '<div class="ovw-top">' + seg([['inc', 'Доход'], ['cap', 'Капитал']], U.mode, 'mode', 'Что показать') + chrome('ov:main') +
            seg([['30', '30д'], ['90', '90д'], ['365', 'Год'], ['all', 'Всё']], U.per, 'per', 'Период') + '</div>';
        var part = q.part, n = q.state === 'ok' ? q.d.length - 1 : 0;
        var r0 = part ? q.v[0] - q.inv[0] : 0, res = part ? k.pnl - r0 : k.pnl, put = part ? q.v[0] + k.inv - q.inv[0] : k.inv;
        var rp = put > 0 ? res / put * 100 : null, cap = 'доход за ' + (!part ? 'всё время' : U.per === '365' ? 'год' : U.per + ' дней');
        var dp = k.day != null && k.val - k.day > 0 ? k.day / (k.val - k.day) * 100 : null;
        var sInc = wait ? stat(cap, '', sk, '', inc) : stat(cap, pct(rp), srub(res), cls(rp), inc);
        var sDay = k.day == null ? '' : stat('сегодня', pct(dp), srub(k.day), cls(dp));
        var sCap = stat('капитал', '', wait ? sk : rub(k.val), '', !inc);
        var body, foot = '';
        if (q.state === 'load') body = '<div class="ovw-wait" role="status" aria-label="Загружаем историю цен"></div>';
        else if (q.state !== 'ok') body = hint('chart', q.state === 'empty' ? 'График появится, когда в портфеле будут бумаги' : 'Биржа не отдала историю цен', '', q.state === 'empty' ? '' : '<button type="button" class="ovw-btn"' + call('retry') + '>Попробовать ещё раз</button>');
        else {
            var z = indexLine(q), on = !U.off && z.state === 'ok', y = q.v.map(function (v, i) { return inc ? v - q.inv[i] - r0 : v; });
            var zi = z.state === 'ok' ? z.v.map(function (v, i) { return inc ? v - q.v[0] - (q.inv[i] - q.inv[0]) + (part ? 0 : q.v[0] - q.inv[0]) : v; }) : null;
            var nm = z.b === 'RGBI' ? 'Индекс гособлигаций' : 'Индекс Мосбиржи';
            var row = function (l, v, c) { return '<span><i>' + l + '</i><em class="' + (c || '') + '" data-money>' + v + '</em></span>'; };
            body = plot({
                d: q.d, y: y, z: on ? zi : null, base: inc ? 0 : null, step: inc ? null : q.inv, tag: inc ? '0' : short(q.inv[n]), tagT: inc ? null : q.inv[n], tagN: inc ? '' : 'внесли',
                fmt: function (v) { return short(v).replace('тыс.', 'тыс'); }, label: (inc ? 'График дохода, ' + cap + ': ' + srub(res) : 'График капитала: ' + rub(k.val)),
                tip: function (i) { return inc ? row('доход', srub(y[i]), cls(y[i])) + (on ? row('индекс', srub(zi[i])) : '') : row('капитал', rub(y[i])) + row('внесли', rub(q.inv[i])) + (on ? row('индекс', rub(zi[i])) : ''); },
                range: function (a, b) { var g = q.v[b] - q.inv[b] - q.v[a] + q.inv[a], w = q.v[a] + q.inv[b] - q.inv[a]; return row('доход', srub(g), cls(g)) + row('это', pct(w > 0 ? g / w * 100 : null), cls(g)); }
            });
            var ip = zi ? (z.v[n] - q.v[0] - (q.inv[n] - q.inv[0]) + (part ? 0 : q.v[0] - q.inv[0])) / put * 100 : null, df = ip == null || rp == null ? null : Math.round((Math.round(rp * 10) - Math.round(ip * 10))) / 10;
            foot = '<div class="ovw-ix"><button type="button" class="' + (U.off ? 'off' : '') + '" aria-pressed="' + !U.off + '"' + call('index') + ' title="Как выросли бы те же деньги, вложенные в индекс в те же дни"><i></i>' + nm + (ip == null ? '' : ' <b>' + pct(ip) + '</b>') + '</button>' +
                (df == null || wait ? z.state === 'load' ? '<span>загружаем индекс</span>' : '' : '<span>' + (df === 0 ? 'Вы идёте вровень' : 'Вы ' + (df < 0 ? 'отстаёте' : 'впереди') + ' на ' + nf(df, 1) + '%') + '</span>') + '</div>';
        }
        return '<div class="ovw-g">' + head + '<div class="ovw-sts">' + (inc ? sInc + sDay + sCap : sCap + sDay + sInc) + '</div>' + body + foot + '</div>';
    }
    function paperHtml(r) {
        var bond = r.type === 'bond', full = bond ? PF.fullBondId(r.tk) : r.tk, from = r.from || PF.dateToIso(new Date(Date.now() - 365 * DAY));
        var s = hist(ph, full + from, '/iss/history/engines/stock/markets/' + (bond ? 'bonds' : 'shares') + '/securities/' + full + '.json', from);
        var buy = 0, qty = 0, val = sums().val, name = bond ? '' : ((window.stkFindCompany && window.stkFindCompany(r.tk) || {}).name || '');
        scope().forEach(function (p) { (p.holdings || []).forEach(function (h) { if (h.ticker === r.tk && h.type === r.h.type) { var a = aggHolding(h); buy += a.invested; qty += a.qty; } }); });
        buy = qty ? buy / qty : r.cur;
        var head = '<div class="ovw-top"><span class="ovw-pn"><b>' + esc(r.name) + '</b>' + (name && name !== r.tk ? '<i>' + esc(name) + '</i>' : '') + '<i>' + esc(r.pfs.length > 2 ? r.pfs.length + ' ' + plural(r.pfs.length, 'портфель', 'портфеля', 'портфелей') : r.pfs.join(', ')) + '</i></span>' +
            '<button type="button" class="ovw-btn"' + call('paper', '') + '>Весь капитал</button></div>';
        var st = '<div class="ovw-sts"><div class="ovw-st big"><small>цена сейчас</small><b data-money="off">' + (r.wait ? '…' : price(r.cur) + NB + '₽') + '</b></div>' +
            (r.d == null ? '' : stat('сегодня', pct(r.dp), srub(r.d), cls(r.dp))) + (r.wait ? '' : stat('с покупки', pct(r.all), srub(r.pnl), cls(r.all))) + '</div>', body;
        if (s === 'load') body = '<div class="ovw-wait" role="status" aria-label="Загружаем историю цены"></div>';
        else if (s === 'err') body = hint('chart', 'По этой бумаге биржа не отдала историю');
        else {
            var m = bond ? PF.bondFace(r.tk) / 100 : 1, ds = [], y = [], seen = '';
            s.forEach(function (q) { if (q.d !== seen) { ds.push(q.d); y.push(q.c * m); seen = q.d; } else y[y.length - 1] = q.c * m; });
            if (!r.wait) { if (ds[ds.length - 1] === PF.todayStr()) y[y.length - 1] = r.cur; else { ds.push(PF.todayStr()); y.push(r.cur); } }
            body = plot({ d: ds, y: y, base: buy, tag: price(buy).replace(/,00$/, ''), tagN: 'цена покупки', fmt: function (v) { return price(v).replace(/,0+$/, ''); }, pub: true, label: 'Цена ' + r.name + ' с первой покупки',
                tip: function (i) { var g = (y[i] / buy - 1) * 100; return '<span><i>цена</i><em>' + price(y[i]) + NB + '₽</em></span><span><i>к покупке</i><em class="' + cls(g) + '">' + pct(g) + '</em></span>'; },
                range: function (a, b) { var g = (y[b] / y[a] - 1) * 100; return '<span><i>цена</i><em class="' + cls(g) + '">' + pct(g) + '</em></span>'; } });
        }
        return '<div class="ovw-g">' + head + st + body + '<div class="ovw-ix ovw-px"><span>Доля в капитале <b>' + nf(val > 0 ? r.val / val * 100 : 0, 1) + '%</b></span><span>Штук <b data-money>' + nf(r.qty) + '</b></span>' +
            (bond ? '' : '<button type="button" class="ovw-lk"' + call('company', r.tk) + '>О компании</button>') + '</div></div>';
    }
    // --- вкладки «Выплаты» и «Операции»: две колонки с общей шапкой ---
    function rowHtml(d, t, s, v, k) {
        return '<div class="ovw-ev"><span class="ovw-db"><b>' + d.getDate() + '</b><i>' + MON[d.getMonth()] + '</i></span><span class="ovw-et"><b>' + esc(t) + '</b><i>' + s + '</i></span><span class="ovw-es ' + (k || '') + '" data-money>' + v + '</span></div>';
    }
    function colHtml(t, sum, rows, none, key, k) {
        return '<div class="ovw-c2"><div class="ovw-ch"><b>' + t + '</b><i>' + rows.length + '</i><span class="' + (k || '') + '" data-money>' + sum + '</span></div>' +
            (rows.length ? '<div class="ovw-cl" data-skey="' + key + '">' + rows.join('') + '</div>' : '<p class="ovw-no">' + none + '</p>') + '</div>';
    }
    function upcoming() { return PF.collectUpcomingPayouts().filter(function (e) { return inScope(e.pfId); }); }
    var KIND = { coupon: 'купон', div: 'дивиденды', redeem: 'погашение' };
    function evName(e) {
        var b = e.kind !== 'div';
        return b ? bondName({ ticker: e.ticker, name: e.name, type: 'bond' }) : e.ticker;
    }
    function paysHtml() {
        var ev = upcoming(), inc = ev.filter(function (e) { return e.kind !== 'redeem'; }), tot = inc.reduce(function (s, e) { return s + e.amount; }, 0);
        if (!ev.length) return ['', '<div class="ovw-2">' + hint('cal', 'Объявленных выплат пока нет', 'Купоны и дивиденды появятся здесь сами') + '</div>'];
        var f = ev[0].date, m0 = f.getFullYear() * 12 + f.getMonth(), A = [[], []], sm = [0, 0], lbl = function (a, b) { return MONF[a % 12] + ' – ' + MONF[b % 12].toLowerCase(); };
        ev.forEach(function (e) {
            var c = e.date.getFullYear() * 12 + e.date.getMonth() - m0 < 6 ? 0 : 1, one = e.qty > 0 ? e.amount / e.qty : 0;
            if (e.kind !== 'redeem') sm[c] += e.amount;
            A[c].push(rowHtml(e.date, evName(e), (e.kind === 'coupon' ? '' : KIND[e.kind] + ', ') + '<u data-money>' + nf(e.qty) + ' шт.</u> по ' + nf(one, 2) + NB + '₽', srub(e.amount), e.kind === 'redeem' ? '' : 'up'));
        });
        var hc = inc.some(function (e) { return e.kind === 'coupon'; }), hd = inc.some(function (e) { return e.kind === 'div'; });
        return ['<b class="up" data-money>' + srub(tot) + '</b> ' + (hc && hd ? 'купонами и дивидендами' : hd ? 'дивидендами' : 'купонами') + ' за год',
            '<div class="ovw-2">' + colHtml(lbl(m0, m0 + 5), srub(sm[0]), A[0], 'В эти месяцы выплат нет', 'ovw-p0', 'up') + colHtml(lbl(m0 + 6, m0 + 11), srub(sm[1]), A[1], 'Пока ничего не объявлено', 'ovw-p1', 'up') + '</div>'];
    }
    function opsHtml() {
        var pn = {}, many = scope().length > 1;
        scope().forEach(function (p) { pn[p.id] = p.name; });
        var tr = PF.collectTrades(true).filter(function (t) { return pn[t.pid] && t.date; }), got = PF.ovwPastPayouts().filter(function (e) { return pn[e.pfId]; });
        if (!tr.length && !got.length) return ['', '<div class="ovw-2">' + hint('cal', 'Операций пока нет', 'Покупки и выплаты появятся здесь сами') + '</div>'];
        var buy = 0, sold = false, a = tr.map(function (t) {
            if (t.side === 'sell') sold = true; else buy += t.total;
            var nm = t.type === 'bond' ? bondName({ ticker: t.ticker, name: t.name, type: 'bond' }) : t.ticker, w = [t.side === 'sell' ? 'продажа' : '', many ? esc(t.pfName) : ''].filter(Boolean).join(', ');
            return rowHtml(day(t.date), nm, w || '<u data-money>' + nf(t.qty) + ' шт.</u> по ' + price(t.price) + NB + '₽', t.side === 'sell' ? srub(t.total) : rub(t.total), t.side === 'sell' ? 'up' : '');
        }), sum = 0, b = got.map(function (e) { sum += e.amount; return rowHtml(e.date, evName(e), KIND[e.kind] + (many ? ', ' + esc(e.pfName) : ''), srub(e.amount), 'up'); });
        var first = tr.concat(got.map(function (e) { return { date: PF.dateToIso(e.date) }; })).reduce(function (m, t) { return !m || t.date < m ? t.date : m; }, ''), n = a.length + b.length, fd = day(first);
        return ['<b>' + n + '</b> ' + plural(n, 'операция', 'операции', 'операций') + ' с ' + ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'][fd.getMonth()] + ' ' + fd.getFullYear(),
            '<div class="ovw-2">' + colHtml(sold ? 'Сделки' : 'Покупки', rub(buy), a, 'Покупок пока нет', 'ovw-o0') + colHtml('Получили', srub(sum), b, 'Выплат пока не было', 'ovw-o1', 'up') + '</div>'];
    }
    function mainHtml() {
        if (S.tab) {
            var x = S.tab === 1 ? paysHtml() : opsHtml();
            return '<section class="ovw ovw-main t' + S.tab + '"><div class="ovw-hd">' + tabs() + chrome('ov:main') + '<p>' + x[0] + '</p></div>' + x[1] + '</section>';
        }
        var ps = papers(), r = S.sel ? ps.filter(function (q) { return q.k === S.sel; })[0] : null;
        if (S.sel && !r) S.sel = '';
        return '<section class="ovw ovw-main"><div class="ovw-l"><div class="ovw-hd">' + tabs() + '</div>' +
            (ps.length ? listHtml(ps) : hint('plus', 'В портфеле пока нет бумаг', '', '<button type="button" class="ovw-btn"' + call('compose') + '>Добавить бумаги</button>')) + '</div>' + (r ? paperHtml(r) : capitalHtml()) + '</section>';
    }

    // ---------- блок «Ближайшая выплата» ----------
    function nextHtml() {
        var ev = upcoming().slice(0, 5), n = ev.length;
        if (!n) return '<section class="ovw ovw-next none"><div class="ovw-hd"><h2>Ближайшая выплата</h2>' + chrome('ov:next') + '</div>' + hint('cal', 'Объявленных выплат пока нет', 'Покажем, когда и сколько придёт') + '</section>';
        S.next = clamp(S.next, 0, n - 1);
        var e = ev[S.next], one = e.qty > 0 ? e.amount / e.qty : 0;
        return '<section class="ovw ovw-next"><div class="ovw-nh"><span>' + (S.next ? 'Следующая выплата' : 'Ближайшая выплата') + '</span>' + chrome('ov:next') + '<b class="up" data-money>' + srub(e.amount) + '</b></div>' +
            '<div class="ovw-nn"><span class="ovw-nd"><b>' + e.date.getDate() + '</b><i>' + MON[e.date.getMonth()] + '</i></span><h2>' + (e.kind === 'div' ? 'Дивиденды' : e.kind === 'redeem' ? 'Погашение' : 'Купон') + ' ' + esc(evName(e)) + '</h2></div>' +
            '<dl><div><dt>Когда</dt><dd>' + PF.daysUntilText(e.date) + '</dd></div><div><dt>На одну бумагу</dt><dd data-money="off">' + nf(one, 2) + NB + '₽</dd></div><div><dt>Портфель</dt><dd>' + esc(e.pfName) + '</dd></div></dl>' +
            '<div class="ovw-nf"><span class="ovw-dots">' + (n > 1 ? ev.map(function (_, i) { return '<button type="button"' + (i === S.next ? ' class="on"' : '') + ' aria-label="Выплата ' + (i + 1) + ' из ' + n + '"' + call('next', i) + '></button>'; }).join('') : '') + '</span>' +
            '<button type="button" class="ovw-btn"' + call('pays') + '>Все выплаты</button></div></section>';
    }

    // ---------- блок «Из чего собрано» ----------
    function mix() {
        var ps = scope(), k = sums(), V = k.st + k.bd, thr = PF.DRIFT_THR || 3, o = { ps: ps, k: k, V: V, st: V > 0 ? Math.round(k.st / V * 100) : 0, move: 0, off: [], same: null };
        var ts = ps.filter(function (p) { return calcPf(p).value > 0; }).map(function (p) { return p.targetBond == null || !isFinite(+p.targetBond) ? null : clamp(Math.round(+p.targetBond), 0, 100); });
        o.any = ts.some(function (t) { return t != null; });
        if (ts.length && ts.every(function (t) { return t != null && t === ts[0]; })) o.same = 100 - ts[0];
        ps.forEach(function (p) {
            var c = calcPf(p); if (p.targetBond == null || !(c.value > 0)) return;
            var d = c.bondPct - p.targetBond;
            if (Math.abs(d) >= thr) { o.move += Math.abs(d) / 100 * c.value; o.off.push(p.name); }
        });
        return o;
    }
    function arc(a, b, c) { return b - a <= 0 ? '' : '<circle cx="80" cy="80" r="70" stroke="' + c + '" pathLength="100" stroke-dasharray="' + (b - a) + ' ' + (100 - b + a) + '" stroke-dashoffset="' + (-a) + '"/>'; }
    function mixHtml() {
        var o = mix(), k = o.k, head = '<div class="ovw-hd"><h2>Из чего собрано</h2>' + (o.V > 0 && !S.edit ? '<button type="button" class="ovw-ib" title="Задать цель" aria-label="Задать цель"' + call('edit') + '>' + ic('target', 18, 1.7) + '</button>' : '') + chrome('ov:mix') + '</div>';
        if (S.edit) return '<section class="ovw ovw-mix ed">' + head + '<p class="ovw-ap">Сколько акций вы хотите держать, остальное облигации</p><div class="ovw-al" data-skey="ovw-al">' + o.ps.map(function (p) {
            var t = p.targetBond == null ? null : 100 - Math.round(+p.targetBond), c = calcPf(p);
            return '<div class="ovw-lg"><span class="nm">' + esc(p.name) + '</span><button type="button" aria-label="' + attr(p.name) + ': меньше акций"' + call('goal', p.id + '|-5') + '>' + ic('minus', 16, 2) + '</button><b' + (t == null ? ' class="q"' : '') + '>' + (t == null ? 'нет' : t + '%') + '</b><button type="button" aria-label="' + attr(p.name) + ': больше акций"' + call('goal', p.id + '|5') + '>' + ic('plus', 16, 2) + '</button></div>';
        }).join('') + '</div><div class="ovw-aq"><button type="button" class="ovw-btn ac"' + call('edit') + '>Готово</button>' + (o.any ? '<button type="button" class="ovw-btn"' + call('nogoal') + '>Убрать ' + (o.ps.length > 1 ? 'цели' : 'цель') + '</button>' : '') + '</div></section>';
        if (!(o.V > 0)) return '<section class="ovw ovw-mix">' + head + hint('pie', 'Покажем доли акций, облигаций и денег') + '</section>';
        var T = o.same, d = T == null ? 0 : o.st - T, bd = 100 - o.st, mid, a = T == null ? 0 : (T / 100 * 360 - 90) * Math.PI / 180;
        if (T != null && o.move) mid = '<b>+' + Math.abs(d) + '%</b><span>лишние<br>' + (d > 0 ? 'акции' : 'облигации') + '</span>';
        else if (T != null) mid = '<b class="ok">' + ic('check', 30, 2.2) + '</b><span>по вашей<br>цели</span>';
        else mid = '<b>' + Math.max(o.st, bd) + '%</b><span>' + (o.st >= bd ? 'акции' : 'облигации') + '</span>';
        if (T != null && o.move && !d) mid = '<b>' + o.off.length + '</b><span>' + plural(o.off.length, 'портфель', 'портфеля', 'портфелей') + '<br>не по цели</span>';
        function row(c, n, s, v) { return '<div class="ovw-lg"><i class="' + c + '"></i><span>' + n + '</span><small' + (T == null || c === 'c3' ? ' data-money' : '') + '>' + s + '</small>' + (v == null ? '' : '<b>' + v + '%</b>') + '</div>'; }
        var btn = o.move ? '<button type="button" class="ovw-btn ac"' + call('rebal') + ' title="' + attr('Не по цели: ' + o.off.join(', ')) + '"><span data-money>Переложить ' + short(o.move) + NB + '₽</span>' + ic('arrow', 16, 2) + '</button>'
            : '<button type="button" class="ovw-btn ac"' + call('edit') + '>' + (o.any ? 'Изменить цель' : 'Задать цель') + '</button>';
        return '<section class="ovw ovw-mix">' + head + '<div class="ovw-rg9"><svg viewBox="0 0 160 160" role="img" aria-label="Акции ' + o.st + '%, облигации ' + bd + '%"><g fill="none" stroke-width="17" transform="rotate(-90 80 80)">' + arc(0, o.st, 'var(--c1)') + arc(o.st, 100, 'var(--c2)') + '</g>' +
            (T == null || T === 0 || T === 100 ? '' : '<path d="M' + [59, 81].map(function (r) { return (80 + r * Math.cos(a)).toFixed(1) + ' ' + (80 + r * Math.sin(a)).toFixed(1); }).join('L') + '" stroke="var(--ink)" stroke-width="3.5" stroke-linecap="round"/>') +
            '</svg><div>' + mid + '</div></div><div class="ovw-al">' + row('c1', 'Акции', T == null ? short(k.st) + NB + '₽' : 'цель ' + T + '%', o.st) + row('c2', 'Облигации', T == null ? short(k.bd) + NB + '₽' : 'цель ' + (100 - T) + '%', bd) + (k.cash > 0 ? row('c3', 'Деньги', short(k.cash) + NB + '₽') : '') + '</div>' + btn + '</section>';
    }

    // ---------- блок «Карта рынка» ----------
    function mapNote() { var t = PF.pfdHeatStamp && PF.pfdHeatStamp(); return 'за сегодня' + (t ? ', цены на ' + t : ''); }
    function mapHtml() {
        var m = PF.pfdHeatMode();
        return '<section class="ovw ovw-map pf-heatblk"><div class="ovw-hd"><h2>Карта рынка</h2><span class="ovw-mt">' + mapNote() + '</span><button type="button" class="ovw-lk" onclick="switchTab(\'market\')">Весь рынок</button>' + chrome('ov:map') + '</div>' +
            '<div class="pfhm-box">' + (PF.pfdHeatStamp() ? '' : '<div class="pfhm-state">Загружаем карту рынка…</div>') + '</div>' +
            '<div class="ovw-mf">' + seg([['idx', 'Индекс'], ['pf', 'Мои акции']], m, 'map', 'Что на карте') + '<span class="ovw-sc">−3%<i></i>+3%</span></div></section>';
    }

    // ---------- блок «Новости» ----------
    function ago(t) {
        var m = Math.round((Date.now() - t) / 6e4);
        if (!t) return '';
        if (m < 60) return m < 2 ? 'только что' : m + ' мин назад';
        var h = Math.round(m / 60); if (h < 24) return h + NB + 'ч назад';
        var d = Math.round(h / 24); if (d === 1) return 'вчера';
        return d < 7 ? d + ' ' + plural(d, 'день', 'дня', 'дней') + ' назад' : dmy(new Date(t));
    }
    function newsHtml() {
        var list = PF.nwStripOrder(PF.pfdNewsList()), C = PF.newsHtmlCache, un = {}, tot = 0, all = [], load = 0;
        list.forEach(function (x) { var u = PF.nwUnreadOf(x.tk); un[x.tk] = u; tot += u.length; });
        if (S.nw && !un[S.nw]) S.nw = '';
        list.forEach(function (x) {
            var e = C[x.tk]; if (!e) { load++; return; }
            if (S.nw && S.nw !== x.tk) return;
            (e.items || []).forEach(function (it, i) { all.push({ x: x, it: it, i: i, un: un[x.tk].indexOf(it) >= 0 }); });
        });
        all.sort(function (a, b) { return (b.it.date || 0) - (a.it.date || 0); });
        var head = '<div class="ovw-hd"><h2>Новости</h2>' + (tot ? '<button type="button" class="ovw-lk" onclick="pfdNwReadAll()">Прочитать всё</button>' : '') + chrome('ov:news') + '</div>';
        if (!list.length) return '<section class="ovw ovw-news pf-newsblk">' + head + hint('news', 'Соберём новости, когда в портфеле появятся акции') + '</section>';
        var strip = '<div class="ovw-zw"><div class="ovw-zs"><button type="button" class="ovw-zi all' + (S.nw ? '' : ' sel') + '"' + call('news', '') + '><i>Все</i><span>лента</span></button>' + list.map(function (x) {
            var n = un[x.tk].length;
            return '<button type="button" class="ovw-zi' + (n ? ' un' : '') + (S.nw === x.tk ? ' sel' : '') + '"' + call('news', x.tk) + ' aria-label="' + attr(x.tk + (n ? ', новых: ' + n : '')) + '"><span class="o">' + logo(x.tk) + (n > 1 ? '<em>' + n + '</em>' : '') + '</span><span>' + esc(x.tk) + '</span></button>';
        }).join('') + '</div><button type="button" class="ovw-za l" aria-label="Назад по бумагам"' + call('strip', -1) + '>' + ic('right', 16, 2) + '</button><button type="button" class="ovw-za r" aria-label="Дальше по бумагам"' + call('strip', 1) + '>' + ic('right', 16, 2) + '</button></div>';
        var rows = all.slice(0, 40).map(function (a) {
            var c = a.x.chg;
            return '<button type="button" class="ovw-zr' + (a.un ? ' un' : '') + (S.nw ? ' one' : '') + '" onclick="pfdNwOpenItem(\'' + jsArg(a.x.tk) + '\',' + a.i + ')">' + (S.nw ? '' : '<b>' + esc(a.x.tk) + '</b><small class="' + cls(c) + '">' + (c == null ? '' : pct(c)) + '</small>') + '<time>' + ago(a.it.date) + '</time><span>' + esc(a.it.t) + '</span></button>';
        }).join('');
        return '<section class="ovw ovw-news pf-newsblk">' + head + strip + '<div class="ovw-zb' + (S.more && !wide() ? ' open' : '') + '" data-skey="ovw-zb">' + (rows || '<p class="ovw-no">' + (load ? 'Загружаем новости…' : 'Свежих новостей нет') + '</p>') + '</div><button type="button" class="ovw-zm ovw-btn"' + call('more') + '></button></section>';
    }
    // замеры после отрисовки: стрелки ленты и «Ещё N новостей»
    function fitNews() {
        Array.prototype.forEach.call(document.querySelectorAll('#pfWrap .ovw-news'), function (w) {
            var s = w.querySelector('.ovw-zs'), b = w.querySelector('.ovw-zb'), m = w.querySelector('.ovw-zm');
            if (!s) return;
            s.parentNode.classList.toggle('l', s.scrollLeft > 4);
            s.parentNode.classList.toggle('r', s.scrollLeft + s.clientWidth < s.scrollWidth - 4);
            var low = b.scrollTop + b.clientHeight, n = 0;
            Array.prototype.forEach.call(b.children, function (r) { if (r.offsetTop - b.offsetTop + r.offsetHeight > low + 6) n++; });
            var open = b.classList.contains('open'), end = !n && b.scrollTop > 4 || open;
            b.classList.toggle('f', n > 0);
            m.style.visibility = n || end ? '' : 'hidden';
            m.innerHTML = end ? (open ? 'Свернуть' : 'К началу') + ic('up', 16, 2) : 'Ещё ' + n + ' ' + plural(n, 'новость', 'новости', 'новостей') + ic('down', 16, 2);
        });
    }
    document.addEventListener('scroll', function (e) {
        var c = e.target.classList;
        if (!c || !(c.contains('ovw-zs') || c.contains('ovw-zb'))) return;
        if (c.contains('ovw-zs')) S.strip = e.target.scrollLeft;
        fitNews();
    }, true);
    window.addEventListener('resize', function () { requestAnimationFrame(fitNews); });

    // ---------- перерисовка одного блока ----------
    var VIEW = { 'ov:main': mainHtml, 'ov:next': nextHtml, 'ov:mix': mixHtml, 'ov:map': mapHtml, 'ov:news': newsHtml };
    var NAME = { 'ov:main': 'Бумаги и график', 'ov:next': 'Ближайшая выплата', 'ov:mix': 'Из чего собрано', 'ov:map': 'Карта рынка', 'ov:news': 'Новости' };
    // inner — внутри общего прохода рендера: кэш расчётов уже открыт, закрывать его не нам
    function draw(id, inner) {
        if (!inner) PF.calcMemoBegin();
        try { return '<div class="ovw-x" data-ov="' + id + '">' + VIEW[id]() + '</div>'; }
        catch (e) { if (window.console) console.error('[overview] ' + id, e); return '<div class="ovw-x" data-ov="' + id + '"><section class="ovw">' + hint('chart', 'Этот блок не загрузился', 'Обновите страницу') + '</section></div>'; }
        finally { if (!inner) PF.calcMemoEnd(); }
    }
    function repaint(id) {
        Array.prototype.forEach.call(document.querySelectorAll('#pfWrap .ovw-x[data-ov="' + id + '"]'), function (x) {
            if (hv.down) return;
            var keep = {}, t = document.createElement('div'), f = document.activeElement, fk = f && x.contains(f) ? f.getAttribute('onclick') : null;
            Array.prototype.forEach.call(x.querySelectorAll('[data-skey]'), function (el) { keep[el.getAttribute('data-skey')] = el.scrollTop; });
            t.innerHTML = draw(id);
            var n = t.firstChild;
            x.parentNode.replaceChild(n, x);
            Array.prototype.forEach.call(n.querySelectorAll('[data-skey]'), function (el) { var y = keep[el.getAttribute('data-skey')]; if (y) el.scrollTop = y; });
            if (fk) Array.prototype.some.call(n.querySelectorAll('button'), function (el) { if (el.getAttribute('onclick') !== fk) return false; el.focus({ preventScroll: true }); return true; });
        });
        after(id);
    }
    function after(id) {
        if (id === 'ov:map' && PF.pfdHeatRenderNow) PF.pfdHeatRenderNow();
        if (!id || id === 'ov:news') {
            Array.prototype.forEach.call(document.querySelectorAll('#pfWrap .ovw-zs'), function (s) { s.scrollLeft = S.strip; });
            fitNews();
        }
    }

    // ---------- нажатия ----------
    var DO = {
        tab: function (v) { S.tab = +v; repaint('ov:main'); },
        mode: function (v) { U.mode = v; saveUi(); repaint('ov:main'); },
        per: function (v) { U.per = v; saveUi(); repaint('ov:main'); },
        day: function () { U.day = U.day ? 0 : 1; saveUi(); repaint('ov:main'); },
        fold: function (v) { U.fold[v] = U.fold[v] ? 0 : 1; saveUi(); repaint('ov:main'); },
        index: function () { U.off = U.off ? 0 : 1; saveUi(); repaint('ov:main'); },
        paper: function (v) { S.sel = S.sel === v ? '' : v; repaint('ov:main'); if (S.sel && !wide()) toCard('.ovw-g'); },
        company: function (v) { window.pfOpenTicker(v); },
        retry: function () { scope().forEach(function (p) { PF.pfInvalidateCharts(p.id); }); ask(); repaint('ov:main'); },
        next: function (v) { S.next = +v; repaint('ov:next'); },
        pays: function () {
            if (!document.querySelector('#pfWrap [data-ov="ov:main"]')) { window.pfxGoTab('ops'); return; }
            S.tab = 1; repaint('ov:main'); toCard('[data-ov="ov:main"] .ovw-tabs');
        },
        edit: function () { S.edit = !S.edit; repaint('ov:mix'); if (!S.edit) PF.renderNoAnim(); },
        goal: function (v) {
            var a = v.split('|'), p = findPf(a[0]); if (!p) return;
            var c = calcPf(p), t = p.targetBond == null ? Math.round((c.value > 0 ? c.stockPct : 60) / 5) * 5 : clamp(100 - p.targetBond + +a[1], 0, 100);
            p.targetBond = 100 - t; PF.saveStore(); repaint('ov:mix');
        },
        nogoal: function () {
            var was = scope().map(function (p) { return [p.id, p.targetBond]; });
            scope().forEach(function (p) { p.targetBond = null; });
            PF.saveStore(); S.edit = false; PF.renderNoAnim();
            PF.toast('Цель убрана', false, { label: 'Вернуть', fn: function () { was.forEach(function (w) { var p = findPf(w[0]); if (p) p.targetBond = w[1]; }); PF.saveStore(); PF.renderNoAnim(); } });
        },
        rebal: function () { window.pfxGoTab('rebal'); },
        map: function (v) { window.pfdHeatSetMode(v); },
        news: function (v) { S.nw = S.nw === v ? '' : v; repaint('ov:news'); var b = document.querySelector('#pfWrap .ovw-zb'); if (b) { b.scrollTop = 0; fitNews(); } },
        strip: function (v, e) { var s = e.currentTarget.parentNode.querySelector('.ovw-zs'); s.scrollBy({ left: v * s.clientWidth * .7, behavior: 'smooth' }); },
        more: function (v, e) {
            // на телефоне лента раскрывается на месте: прокрутка внутри блока спорила бы со страницей
            if (!wide()) { S.more = !S.more; repaint('ov:news'); return; }
            var b = e.currentTarget.parentNode.querySelector('.ovw-zb'), end = b.scrollTop + b.clientHeight >= b.scrollHeight - 6;
            b.scrollTo({ top: end ? 0 : b.scrollTop + b.clientHeight - 40, behavior: 'smooth' });
        },
        // добавить бумаги: шторка настроек портфеля, на телефоне — его карточка ниже
        compose: function () { var p = scope()[0]; if (!p) return; if (wide()) window.pfxPortSettings(p.id); else { window.pfToggleMenu(p.id); toCard('#ovwCards'); } },
        ctl: function () { S.ctl = !S.ctl; ctlSync(); },
        pf: function (v) { S.pf = S.pf === v ? '' : v; S.sel = ''; S.next = 0; PF.renderNoAnim(); },
        card: function () { toCard('#ovwCards'); },
        take: function () { take(true); },
        skip: function () { PF.dashCfg.ovSeen = 1; PF.saveDashCfg(); PF.renderNoAnim(); },
        gopick: function () { window.switchTab('calc'); },
        find: function () { window.switchTab('market'); }
    };
    window.ovwDo = function (a, v, e) { if (e === undefined && v && v.type) { e = v; v = null; } if (DO[a]) DO[a](v, e); };
    function toCard(sel) { requestAnimationFrame(function () { var el = document.querySelector('#pfWrap ' + sel); if (el && !wide()) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }); }

    // ---------- раскладка ----------
    function isOv(c) { return !!c && (c.tpl === 'ov' || c.tpl === 'ovf'); }
    function stdCfg() {
        var c = { tpl: 'ov', order: IDS.slice(), span: Object.assign({}, SPAN), h: {}, hm: {}, hidden: {}, col: {}, allocPf: 'all' };
        IDS.forEach(function (id) { c.hidden[id] = 0; });
        return c;
    }
    function put(c) {
        var d = PF.dashCfg;
        d.on = true; delete d.cleared;
        d.tpl = c.tpl || ''; d.order = (c.order || []).slice(); d.span = Object.assign({}, c.span); d.h = Object.assign({}, c.h); d.hm = Object.assign({}, c.hm);
        d.hidden = Object.assign({}, c.hidden); d.col = Object.assign({}, c.col); d.thm = Object.assign({}, c.thm); d.allocPf = c.allocPf || 'all';
        if (d.tpl === 'ov') (d.notes || []).forEach(function (n) { d.hidden['note:' + n.id] = 1; });   // заметки остаются, но в этот вид не лезут
    }
    // прежняя раскладка человека кладётся в prev: «Как было у вас» в «Раскладках»
    function take(own) {
        var d = PF.dashCfg;
        if (own) PF.pfdPushUndo();
        if (!isOv(d)) d.prev = PF.pfdLayoutSnap();
        d.ovSeen = 1; put(stdCfg()); PF.saveDashCfg();
        if (own) { PF.pfdRerender(); PF.toast('Новый вид включён. Прежний лежит в «Раскладках»', false, { label: 'Вернуть', fn: back }); }
    }
    function back() {
        var d = PF.dashCfg; if (!d.prev) return;
        PF.pfdPushUndo(); put(d.prev); PF.saveDashCfg(); PF.pfdRerender(); PF.updateLayoutBtn();
        PF.toast('Вернул раскладку, которая была у вас');
    }
    window.ovwApply = function (k) {
        var d = PF.dashCfg;
        PF.dashEdit = false;
        if (k === 'prev') { back(); return; }
        PF.pfdPushUndo();
        if (!isOv(d) && PF.pfLayoutActiveKind() === 'custom') d.prev = PF.pfdLayoutSnap();
        d.ovSeen = 1; put(stdCfg());
        PF.saveDashCfg(); PF.pfdRerender(); PF.updateLayoutBtn();
        PF.toast('Включён «Обзор на одном экране»');
    };
    // первый показ: новичку и тому, кто не трогал прежнюю стандартную, — новый вид;
    // своя раскладка остаётся как есть, над ней один раз появляется предложение
    function seed() {
        var d = PF.dashCfg;
        if (PF.dashTab !== 'overview' || !visibleItems().length) return;
        if (!d.order.length && !Object.keys(d.hidden).length && !d.tpl) { d.ovSeen = 1; put(stdCfg()); PF.saveDashCfg(); return; }
        if (d.ovSeen || isOv(d)) return;
        if (PF.pfLayoutActiveKind() === 'base') take(false);
    }
    function offerHtml() {
        var d = PF.dashCfg;
        if (PF.dashTab !== 'overview' || d.ovSeen || isOv(d)) return '';
        return '<div class="ovw-offer" role="note"><i>' + ic('spark', 20) + '</i><p><b>У «Обзора» новый вид</b> Бумаги, график, выплаты, карта и новости на одном экране. Ваша раскладка сохранится.</p>' +
            '<button type="button" class="ovw-btn ac"' + call('take') + '>Посмотреть</button><button type="button" class="ovw-btn"' + call('skip') + '>Не сейчас</button></div>';
    }
    // классы сетки: стоят ли блоки на своих местах или раскладку уже ведёт пакер
    function gridCls(shown) {
        var d = PF.dashCfg;
        if (!isOv(d)) return '';
        var pin = d.tpl === 'ov' && shown.length === IDS.length && shown.every(function (id) { return SPAN[id]; });
        if (!pin && d.tpl === 'ov') freeze(d, null);
        return ' ovw-page' + (pin ? ' ovw-pin' : ' ovw-free pfd-masonry');
    }
    var frozen = '';
    function sig(d) { return JSON.stringify([d.order.filter(function (id) { return d.hidden[id] === 0; }), IDS.map(function (id) { return [d.span[id], d.col[id], d.h[id]]; })]); }
    function freeze(d, grid) {
        d.tpl = 'ovf'; d.span = Object.assign({}, d.span, SPAN); d.col = Object.assign({}, d.col, COL);
        IDS.forEach(function (id) { var el = grid && grid.querySelector('[data-pfd="' + id + '"]'); d.h[id] = el ? el.offsetHeight : HGT[id]; delete (d.hm || {})[id]; });
        frozen = sig(d);
    }
    function unpin() {
        var d = PF.dashCfg, grid = dq('pfdGrid');
        if (d.tpl !== 'ov') return;
        if (grid && !grid.classList.contains('ovw-pin')) grid = null;
        freeze(d, grid);
        if (!grid) return;
        IDS.forEach(function (id) {
            var el = grid.querySelector('[data-pfd="' + id + '"]');
            if (el) { el.style.gridColumn = COL[id] + ' / span ' + SPAN[id]; el.style.height = d.h[id] + 'px'; el.classList.add('pfd-hset'); }
        });
        grid.classList.remove('ovw-pin'); grid.classList.add('ovw-free', 'pfd-masonry');
        PF.pfdSchedulePack();
    }
    // жест ничего не поменял — возвращаем блоки на места, иначе случайный рывок
    // навсегда отвязал бы страницу от высоты окна
    function repin() {
        var d = PF.dashCfg;
        if (d.tpl !== 'ovf' || !frozen || sig(d) !== frozen) return false;
        frozen = ''; put(stdCfg()); PF.saveDashCfg(); PF.pfdRerender();
        return true;
    }

    // ---------- круглая кнопка вместо панели в углу ----------
    function ctlSync() {
        var b = dq('ovwCtl');
        if (!b) {
            b = document.createElement('button'); b.type = 'button'; b.id = 'ovwCtl'; b.setAttribute('onclick', "ovwDo('ctl',event)");
            document.body.appendChild(b);
        }
        document.body.classList.toggle('ovw-ctl', S.ctl);
        b.setAttribute('aria-expanded', String(S.ctl));
        b.setAttribute('aria-label', S.ctl ? 'Закрыть панель' : 'Настроить страницу');
        b.title = S.ctl ? 'Закрыть' : 'Виджеты, раскладки, фон и тема';
        if (b.__k !== S.ctl) { b.innerHTML = ic(S.ctl ? 'x' : 'ctl', 22, 2); b.__k = S.ctl; }
    }
    document.addEventListener('click', function (e) {
        if (!S.ctl || e.target.closest('#ovwCtl')) return;
        // внутри панели закрываемся только там, где кнопка уводит дальше: магазин, раскладки, новый портфель
        if (e.target.closest('#pfActBar') && !e.target.closest('.pfab-btn, [onclick^="pfLayoutsToggle"]')) return;
        S.ctl = false; ctlSync();
    }, true);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.ctl) { S.ctl = false; ctlSync(); } });

    // ---------- страницы ----------
    function item(id, body) { return '<div class="pfd-item" data-pfd="' + id + '"><div class="pfd-body">' + body + '</div></div>'; }
    // новичок: что сделать первым делом, живая карта и подсказки на местах блоков
    function firstHtml() {
        function way(a, i, t, s, main) { return '<button type="button" class="ovw-way' + (main ? ' main' : '') + '" onclick="' + a + '"><i>' + ic(i, 20) + '</i><b>' + t + '</b><span>' + s + '</span></button>'; }
        var main = '<section class="ovw ovw-first"><h1>Добавьте свой первый портфель</h1><p>Здесь появятся ваши бумаги, доход и график капитала</p><div class="ovw-ways">' +
            way("ovwDo('gopick')", 'spark', 'Собрать в «Подборе»', 'Ответьте на пару вопросов и получите готовый список бумаг', 1) +
            way('pfAddPortfolio()', 'pen', 'Создать вручную', 'Впишите тикеры, количество и цену покупки') +
            way('pfCsvClick(null)', 'file', 'Загрузить из CSV-файла', 'Подойдёт отчёт брокера: тикер, дата, цена, количество') + '</div>' +
            '<div class="ovw-ghost"><svg viewBox="0 0 850 200" preserveAspectRatio="none" aria-hidden="true"><path d="M0 170C60 150 110 158 150 146S200 112 245 111 300 120 330 112 380 78 430 76s80 10 120 6S590 44 620 41s60 9 100 4 45-41 75-42 40 8 55 2V200H0Z" class="f"/><path d="M0 170C60 150 110 158 150 146S200 112 245 111 300 120 330 112 380 78 430 76s80 10 120 6S590 44 620 41s60 9 100 4 45-41 75-42 40 8 55 2" class="l"/></svg><span>так будет выглядеть ваш график</span></div></section>';
        function soft(id, c, t, h) { return item(id, '<div class="ovw-x"><section class="ovw ' + c + ' soft"><div class="ovw-hd"><h2>' + t + '</h2></div>' + h + '</section></div>'); }
        return '<div class="pfd-grid ovw-page ovw-pin ovw-new" id="pfdGrid">' + item('ov:main', '<div class="ovw-x">' + main + '</div>') +
            soft('ov:next', 'ovw-next', 'Ближайшая выплата', hint('cal', 'Покажем, когда и сколько придёт дивидендов и купонов')) +
            soft('ov:mix', 'ovw-mix', 'Из чего собрано', hint('pie', 'Увидите доли акций и облигаций и то, насколько они ушли от вашей цели')) +
            item('ov:map', draw('ov:map', 1)) +
            soft('ov:news', 'ovw-news', 'Новости', hint('news', 'Соберём новости по вашим бумагам, без лишнего') + '<button type="button" class="ovw-btn ac"' + call('find') + '>Найти бумагу</button>') + '</div>';
    }
    // телефон: лента портфелей, те же блоки стопкой и карточки портфелей ниже
    function phoneHtml(cards) {
        var vis = visibleItems(), one = scope().length === 1 && vis.length > 1;
        var chips = vis.length < 2 ? '' : '<div class="ovw-ps">' + vis.map(function (p) {
            var c = calcPf(p);
            return '<button type="button" class="' + (S.pf === p.id ? 'on' : '') + '" aria-pressed="' + (S.pf === p.id) + '" style="--pc:' + PF.colorVal(p.color) + '"' + call('pf', p.id) + '><i>' + esc(p.name.slice(0, /^[А-ЯЁA-Z][а-яёa-z]/.test(p.name) ? 2 : 1)) + '</i><span><b>' + esc(p.name) + '</b><small data-money>' + rub(c.value) + '</small></span><em class="' + cls(c.pnlPct) + '">' + pct(c.pnlPct) + '</em></button>';
        }).join('') + '</div>';
        return '<div class="ovw-phone">' + chips + ['ov:main', 'ov:next', 'ov:mix', 'ov:map', 'ov:news'].map(function (id) { return item(id, draw(id, 1)); }).join('') +
            '<div class="ovw-cards" id="ovwCards"><h2>' + (vis.length > 1 ? 'Портфели' : 'Портфель') + '</h2>' + cards + '</div></div>';
    }
    function phoneOn() { return !wide() && isOv(PF.dashCfgFor('overview')); }

    // ---------- связь со страницей ----------
    var rawSig = '';
    function rawNow() { return scope().map(function (p) { var r = PF.chartRaw[p.id], c = PF.chartCache[p.id]; return p.id + (r && r.series ? r.series.length + r.from : c && c.err ? 'e' : ''); }).join(); }
    function ask() { scope().forEach(function (p) { if (!(PF.chartRaw[p.id] && PF.chartRaw[p.id].series) && !(PF.chartCache[p.id] && PF.chartCache[p.id].err)) PF.loadPfChart(p.id); }); }
    PF.ovwChartReady = function () {     // ядро досчитало историю портфеля
        if (!document.querySelector('#pfWrap [data-ov="ov:main"]') || S.tab) return;
        var s = rawNow();
        if (s !== rawSig) { rawSig = s; repaint('ov:main'); }
    };
    PF.ovwAfterRender = function () {
        if (wide()) ctlSync();
        if (!document.querySelector('#pfWrap .ovw-x')) return;
        rawSig = rawNow();
        if (hv.i >= 0) hover(document.querySelector('#pfWrap .ovw-gp'), hv.i, hv.a);   // тик цен не гасит подсказку
        if (document.querySelector('#pfWrap [data-ov="ov:main"]')) ask();
        after('');
    };
    PF.ovwHeatDone = function () { Array.prototype.forEach.call(document.querySelectorAll('#pfWrap .ovw-mt'), function (e) { e.textContent = mapNote(); }); };
    PF.ovwNewsRepaint = function () { repaint('ov:news'); };
    PF.ovwToCards = function () { toCard('#ovwCards'); };
    PF.ovwBlocks = function () { return IDS.map(function (id) { return { id: id, name: NAME[id], htmlFn: function () { return draw(id, 1); }, span: SPAN[id], defHidden: true }; }); };
    PF.ovwIsOv = isOv; PF.ovwStdCfg = stdCfg; PF.ovwSeed = seed; PF.ovwOfferHtml = offerHtml; PF.ovwGridCls = gridCls;
    PF.ovwUnpin = unpin; PF.ovwRepin = repin; PF.ovwFirstHtml = firstHtml; PF.ovwPhoneHtml = phoneHtml; PF.ovwPhoneOn = phoneOn;
    // карточка портфеля живёт на «Обзоре» не всегда: в новом виде у портфеля своя вкладка
    PF.ovwCardAway = function (pid) { var c = PF.dashCfgFor('overview'); return isOv(c) && (c.hidden || {})['pf:' + pid] !== 0; };
})();
