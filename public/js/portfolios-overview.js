// ======================================================================
// portfolios-overview.js — «Обзор»: общая часть и вид для узких экранов
// ----------------------------------------------------------------------
// Здесь состояние, расчёты, график капитала, карта рынка, график бумаги и заявка. Их
// показывают два вида:
//   до 1240px  — блоки конструктора ov:stage, ov:comp, ov:pay; рисует этот файл;
//   от 1240px  — цельная страница, рисует portfolios-overview-wide.js (образец
//                dev/mockups/overview17-mockups.html). Подключается сюда как W = PF.ovx.W.
// Что поменять в портфеле и сколько он приносит, считает portfolios-overview-calc.js.
//
// ЖИВЫЕ УЗЛЫ. renderPortfolios пересобирает вкладку через innerHTML на каждое
// обновление цен. График с канвой и форма, в которой печатают заявку, такого не
// переживают, поэтому блоки отдают в разметку только якорь [data-ov], а сами узлы
// (N.*) живут всё время и переезжают в свежий якорь (PF.ovxPlace).
//
// ДЕНЬГИ. Заявки отправляет не этот файл, а мост PF.pftOv в portfolios-trading.js:
// там счёт, защита, слежка за исполнением и ограничение частоты. Здесь только форма.
// ======================================================================
(function () {
    'use strict';
    var PF = window.PF;
    var esc = PF.esc, dq = PF.dq;
    var DAY = 864e5, M = '\u2212', NB = '\u00a0';
    var MS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
    var MN = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
    var MF = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

    // ---------- иконки (Lucide, как во всём терминале) ----------
    function I(p) { return '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + p + '</svg>'; }
    var IC = {
        lst: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" stroke-width="3"/>',
        reb: '<path d="M12 3v18"/><path d="m19 8 3 8a5 5 0 0 1-6 0zV7"/><path d="M3 7h1a17 17 0 0 0 8-2 17 17 0 0 0 8 2h1"/><path d="m5 8 3 8a5 5 0 0 1-6 0zV7"/><path d="M7 21h10"/>',
        star: '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',
        ud: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
        cand: '<path d="M9 5v4M9 15v3M17 3v2M17 15v4"/><rect width="4" height="6" x="7" y="9" rx="1"/><rect width="4" height="10" x="15" y="5" rx="1"/>',
        ok: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
        back: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
        x: '<path d="M18 6 6 18M6 6l12 12"/>',
        chev: '<path d="m9 18 6-6-6-6"/>',
        tick: '<path d="m5 12.5 4.5 4.5L19 7"/>',
        big: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
        small: '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>',
        key: '<path d="M3 10h18L12 4 3 10ZM5 10v8M10 10v8M14 10v8M19 10v8M3 20h18"/>',
        dep: '<rect x="3" y="4" width="18" height="15" rx="2.5"/><circle cx="12" cy="11.5" r="3.5"/><path d="M12 8v1.5M12 13.5v1.5M8.5 11.5H10M14 11.5h1.5M6 19v2M18 19v2"/>',
        inf: '<path d="M5 9h14l-1.3 9.2a2 2 0 0 1-2 1.8H8.3a2 2 0 0 1-2-1.8L5 9ZM8.5 9 11 4M15.5 9 13 4M10 13v3.5M14 13v3.5"/>',
        ofz: '<path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM14 3v5h5M9 17l6-5M9.3 12.3h.01M14.7 16.7h.01"/>'
    };

    // ---------- состояние ----------
    // Выбор вкладки, периода и вида — предпочтения этого браузера, в облако не уходят
    var KEY = 'pf_ov_v1', HINT = 'pf_ov5_hint_v1';
    var S = { scope: 'all', mode: 'cap', per: 'all', map: 'idx', chg: 'day', un: 'rub', view: 'pap', how: 'add', fav: '', list: 'all', tf: '1d', inds: ['VOL'] };
    try {
        var S0 = JSON.parse(localStorage.getItem(KEY)) || {};
        Object.keys(S).forEach(function (k) { if (typeof S0[k] === typeof S[k]) S[k] = S0[k]; });
        if (!Array.isArray(S.inds)) S.inds = ['VOL'];
    } catch (e) {}
    function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
    var cls = '', full = false;           // показан один класс бумаг; список раскрыт целиком
    var N = {};                           // живые узлы: top, stage, comp, pay, dock
    var born = Date.now();
    var W = null, TK = null;              // W — полная страница (от 1240px); TK — форма заявки

    // ---------- числа ----------
    // Суммы печатаем настоящими и метим data-money: скрывает их общий sums-privacy.js.
    // Публичные цены метим data-money="off", чтобы он их не трогал. Атрибуты и подписи
    // SVG он не видит, поэтому там при скрытых суммах сами пишем точки.
    function hid() { return !!(window.sumsPrivacy && window.sumsPrivacy.isOn && window.sumsPrivacy.isOn()); }
    function f0(n) { return Math.round(Math.abs(n)).toLocaleString('ru-RU'); }
    function rub(n) { return (Math.round(n) < 0 ? M : '') + f0(n) + NB + '₽'; }
    function sg(n) { return (Math.round(n) < 0 ? M : '+') + f0(n) + NB + '₽'; }
    function mon(t, c) { return '<b class="num ' + (c || '') + '" data-money>' + t + '</b>'; }
    function pct(n, d) { return (n < 0 ? M : '+') + Math.abs(n).toFixed(d == null ? 1 : d).replace('.', ',') + '%'; }
    function pc1(n) { return Math.abs(n).toFixed(1).replace('.', ',') + '%'; }
    function cl(n) { return n < 0 ? 'neg' : 'pos'; }
    function pl(n, a, b, c) { return n + NB + PF.plural(n, a, b, c); }
    function dm(t) { var d = new Date(t); return d.getUTCDate() + ' ' + MS[d.getUTCMonth()]; }
    function iso(t) { return new Date(t).toISOString().slice(0, 10); }
    function desk() { return window.matchMedia('(min-width:1240px)').matches; }
    function wide() { return !!(W && N.wide && N.wide.isConnected); }   // показана полная страница
    function dark() { return document.body.classList.contains('dark-mode'); }
    // пишем разметку, только если она изменилась: иначе фоновое обновление цен каждый раз
    // сбивало бы наведение, выделение и фокус
    function set(el, html) { if (el && el.__h !== html) { el.innerHTML = html; el.__h = html; return true; } return false; }

    // ---------- бумаги ----------
    function fid(t) { return PF.fullBondId ? PF.fullBondId(t) : t; }
    function same(a, b) { return a === b || fid(a) === fid(b); }
    // ОФЗ в справочнике — SU26238RMFS4; в строке хватает номера выпуска
    function short(t) { var m = /^(SU\d{5})RMFS\d$/.exec(t); return m ? m[1] : t; }
    function scoped() {
        var v = PF.visibleItems();
        if (S.scope !== 'all' && !v.some(function (p) { return p.id === S.scope; })) S.scope = 'all';
        return v.filter(function (p) { return S.scope === 'all' || p.id === S.scope; });
    }
    // Полная страница умеет показывать одну группу бумаг: тогда вместо портфелей идут их копии
    // только с этой группой. Имя у копии своё, поэтому история и память расчётов не путаются
    function pick() {
        var L = scoped();
        if (!wide() || !cls || cls === 'csh') return L;
        return L.map(function (p) {
            var H = (p.holdings || []).filter(function (h) { return cls === (h.type === 'bond' ? 'bnd' : 'stk'); });
            if (H.length && H.length === p.holdings.length) return p;
            return { id: p.id + ':' + cls, of: p.id, name: p.name, color: p.color, cash: 0, holdings: H, targetBond: null, broker: cls === 'fut' ? p.broker : null };
        }).filter(function (p) { return p.holdings.length || (p.broker && (p.broker.futs || []).length); });
    }
    function loadHist(p) {
        if (!p.of) { PF.loadPfChart(p.id); return; }
        if (typeof btBuildPortfolioSeries !== 'function') return;
        PF.chartBusy[p.id] = true;
        var from = PF.dateToIso(PF.pfFirstBuyDate(p));
        btBuildPortfolioSeries(PF.pfChartAssets(p), from, PF.todayStr())
            .then(function (s) { PF.chartRaw[p.id] = { from: from, series: s }; }, function () {})
            .then(function () { PF.chartBusy[p.id] = false; PF.ovxLive(); });
    }
    function heldOf(t) {
        var q = 0, s = 0, name = '', bond = false;
        scoped().forEach(function (p) {
            (p.holdings || []).forEach(function (h) {
                if (!h.ticker || !same(h.ticker, t)) return;
                var a = PF.aggHolding(h);
                q += a.qty; s += a.invested; name = PF.assetDisplayName(h); bond = h.type === 'bond';
            });
        });
        return q > 0 ? { q: q, a: s / q, name: name, bond: bond } : null;
    }
    function futOf(t) {
        var r = null;
        scoped().forEach(function (p) { ((p.broker && p.broker.futs) || []).forEach(function (f) { if (f.t === t) r = f; }); });
        return r;
    }
    function isBond(t) {
        return /^(SU\d{5}|RU000)/.test(t) || PF.visibleItems().some(function (p) {
            return (p.holdings || []).some(function (h) { return h.type === 'bond' && h.ticker && same(h.ticker, t); });
        });
    }
    function nameOf(t) {
        var c = window.stkFindCompany && window.stkFindCompany(t);
        if (c && c.name) return c.name;
        var h = heldOf(t) || futOf(t);
        if (h) return h.name || h.n;
        return G.t === t && G.meta ? G.meta.name || t : short(t).replace(/^SU(\d{5})$/, 'ОФЗ $1');
    }
    function priceOf(t) {
        if (G.t === t && G.px) return { p: G.px, chg: G.chg != null ? G.chg : quote(t).chg };
        return quote(t);
    }
    function quote(t) {
        if (isBond(t)) {
            var k = PF.bondQuotes[t] != null ? t : fid(t);
            return { p: PF.bondQuotes[k] || 0, chg: PF.bondChg[t] != null ? PF.bondChg[t] : PF.bondChg[k] };
        }
        var q = PF.quotes[t];
        return q ? { p: q.price, chg: q.chgPct } : { p: 0, chg: null };
    }
    function fp(v, t) {   // публичная цена
        var d = v < 1 ? 5 : v < 10 ? 3 : v < 1000 ? 2 : 1;
        return v.toLocaleString('ru-RU', { maximumFractionDigits: d }) + (G.fut && G.t === t ? '' : NB + '₽');
    }

    // ---------- расчёт ----------
    // Капитал — это бумаги. Деньги счёта (p.cash) стоят отдельной строкой: так же
    // считают карточки портфелей, «Сводка» и колонка слева
    function calc(ps) {
        var m = {}, L = [], cash = 0, wait = false, day = 0, dayAny = false, futs = [];
        ps.forEach(function (p) {
            cash += +p.cash || 0;
            ((p.broker && p.broker.futs) || []).forEach(function (f) { futs.push(f); });
            PF.calcPf(p).hs.forEach(function (x) {
                if (!(x.c.qty > 0) || !x.h.ticker) return;
                var t = x.h.ticker, k = fid(t), r = m[k];
                if (!r) { r = m[k] = { t: t, n: PF.assetDisplayName(x.h), b: x.h.type === 'bond', v: 0, inv: 0, q: 0, day: 0, dp: quote(t).chg, price: x.c.cur, buy: 0 }; L.push(r); }
                if (x.c.curSrc === 'buy') { r.wait = 1; wait = true; }
                r.buy = (r.buy * r.q + x.c.buy * x.c.qty) / (r.q + x.c.qty);
                r.v += x.c.value; r.inv += x.c.invested; r.q += x.c.qty;
                if (r.dp != null && r.dp > -99.9) {
                    // у облигации за день двигается чистая цена, НКД в изменение не входит
                    var v = x.c.cur * x.c.qty, d = v - v / (1 + r.dp / 100);
                    r.day += d; day += d; dayAny = true;
                }
            });
        });
        L.sort(function (a, b) { return b.v - a.v; });
        function sum(k, b) { return L.reduce(function (s, r) { return s + (b == null || r.b === b ? r[k] : 0); }, 0); }
        var val = sum('v'), inv = sum('inv');
        return { L: L, futs: futs, cash: cash, val: val, inv: inv, bond: sum('v', true), stock: sum('v', false), pnl: val - inv,
            day: dayAny ? day : null, wait: wait && Date.now() - born < 15000 };
    }
    // ---------- история ----------
    // Серия по календарным дням от первой покупки до сегодня: стоимость и вложенное.
    // Источник — история биржи (PF.chartRaw), запасной — дневные снимки. Последняя точка
    // всегда живая. Чего нет ни там ни там, не дорисовываем: показываем сообщение.
    var askedCh = {};
    function lotsOf(p) {
        var o = [];
        (p.holdings || []).forEach(function (h) {
            PF.ensureLots(h).forEach(function (l) {
                var q = +l.qty || 0;
                if (q > 0 && l.buyDate) o.push({ d: l.buyDate, inv: q * (+l.buyPrice || 0), nkd: h.type === 'bond' ? q * (+l.nkd || 0) : 0 });
            });
        });
        return o;
    }
    function series() {
        var ps = pick().filter(function (p) { return lotsOf(p).length; });
        if (!ps.length) return { none: 1 };
        var today = Date.parse(PF.todayStr()), first = Math.min.apply(0, ps.map(function (p) { return Math.min(today, Date.parse(iso(PF.pfFirstBuyDate(p).getTime()))); }));
        if (today - first < DAY) first = today - DAY;
        var n = Math.round((today - first) / DAY) + 1, out = { n: n, t0: first, p: [], v: new Array(n), q: new Array(n) }, i;
        for (i = 0; i < n; i++) out.v[i] = out.q[i] = 0;
        ps.forEach(function (p) {
            var raw = PF.chartRaw[p.id], ser = raw && raw.series && raw.series.length > 1 ? raw.series : null, lots = lotsOf(p), c = PF.calcPf(p);
            if (!ser) {
                // историю просим раз в минуту: неудача не должна превращаться в поток запросов
                if (!PF.chartBusy[p.id] && !(Date.now() - (askedCh[p.id] || 0) < 60000)) { askedCh[p.id] = Date.now(); setTimeout(function () { loadHist(p); }, 0); }
                var sn = PF.snaps[p.id] || {}, ks = Object.keys(sn).sort();
                if (ks.length > 1) ser = ks.map(function (d) {
                    return { d: d, c: sn[d], inv: 0, snap: 1 };
                });
            }
            if (!ser) { if (PF.chartBusy[p.id] || Date.now() - (askedCh[p.id] || 0) < 20000) out.busy = 1; else out.fail = 1; }
            var v = new Array(n), q = new Array(n), j = 0, last = null, st = -1;
            lots.sort(function (a, b) { return a.d < b.d ? -1 : 1; });
            var li = 0, inv = 0, nkd = 0;
            for (i = 0; i < n; i++) {
                var d = iso(first + i * DAY);
                while (li < lots.length && lots[li].d <= d) { inv += lots[li].inv; nkd += lots[li].nkd; li++; }
                while (ser && j < ser.length && ser[j].d <= d) last = ser[j++];
                if (st < 0 && inv > 0) st = i;
                q[i] = inv + nkd;
                // до первой точки истории стоимость равна вложенному: бумагу только что купили
                v[i] = !inv ? 0 : !last ? q[i] : last.snap ? last.c : last.c + nkd + (inv - (last.inv || inv));
            }
            v[n - 1] = c.value; q[n - 1] = c.invested;
            if (st < 0) st = n - 1;
            for (i = 0; i < n; i++) { out.v[i] += v[i]; out.q[i] += q[i]; }
            out.p.push({ p: p, st: st, r: v.map(function (x, k) { return q[k] > 0 ? x / q[k] - 1 : 0; }) });
        });
        return out;
    }
    function winOf(s) { return S.per === 'all' ? 0 : Math.max(0, s.n - 1 - (+S.per || 0)); }
    // индекс Мосбиржи дневками: линия сравнения и подпись на вкладке «Доходность»
    var IX = { from: '', d: null, ts: 0 };
    function needIdx(from) {
        if (typeof btFetchHistorySeries !== 'function' || Date.now() - IX.ts < (IX.d ? 6 * 36e5 : 60000) && IX.from <= from && IX.from) return;
        IX.ts = Date.now(); IX.from = from;
        btFetchHistorySeries('/iss/history/engines/stock/markets/index/securities/IMOEX.json', iso(Date.parse(from) - 10 * DAY), PF.todayStr())
            .then(function (r) { if (r && r.length > 1) { IX.d = r; paintStage(); paintTabs(); } }, function () {});
    }
    function idxLive() {
        var v = dq('val-imoex'), d = dq('dyn-imoex');
        function num(e) { var x = parseFloat(String(e ? e.textContent : '').replace(/[^\d.,\-\u2212]/g, '').replace('\u2212', '-').replace(',', '.')); return isFinite(x) ? x : null; }
        var c = num(d);
        if (c != null && d.classList.contains('negative')) c = -Math.abs(c);
        return { v: num(v), c: c };
    }
    function idxR(s) {
        needIdx(iso(s.t0));
        if (!IX.d) return null;
        var j = 0, last = null, base = 0, o = [], lv = idxLive().v;
        for (var i = 0; i < s.n; i++) {
            var d = iso(s.t0 + i * DAY);
            while (j < IX.d.length && IX.d[j].d <= d) last = IX.d[j++].c;
            var x = i === s.n - 1 && lv > 0 ? lv : last;
            if (!base && x) base = x;
            o.push(base && x ? x / base - 1 : 0);
        }
        return base ? o : null;
    }

    // ---------- узлы ----------
    function mk(k, tag, cls2, label, html) {
        var e = document.createElement(tag);
        e.className = 'ovx ' + cls2;
        if (label) e.setAttribute('aria-label', label);
        if (html) e.innerHTML = html;
        return (N[k] = e);
    }
    function node(k) {
        if (N[k]) return N[k];
        if (k === 'wide') return (N[k] = W.make());
        if (k === 'top') return mk(k, 'div', 'top');
        if (k === 'comp') return mk(k, 'section', 'card comp', 'Состав');
        if (k === 'pay') return mk(k, 'section', 'card pay', 'Выплаты');
        if (k === 'dock') return mk(k, 'div', 'dock', '', '<div class="dk"></div>');
        mk(k, 'section', 'card stage', 'Капитал, рынок и доходность',
            '<div class="tabs" role="tablist" aria-label="Что показать"></div>' +
            '<div class="view"><div class="bar"></div><div class="plot" id="ovxPlot" role="tabpanel"></div></div>' +
            '<div class="tv" hidden><div class="th"></div><div class="tbd"><div class="tvc"><div class="tb"></div><div class="ol" hidden></div><div class="kc"></div></div><div class="tko" hidden></div></div></div>');
        TK = N.stage.querySelector('.tko');
        var lw = 0, lh = 0;
        new ResizeObserver(function () {
            var p = $('plot');
            if (!p.clientWidth || (p.clientWidth === lw && p.clientHeight === lh)) return;
            lw = p.clientWidth; lh = p.clientHeight;
            if (!G.t) paintStage(true);
        }).observe($('plot'));
        return N[k];
    }
    // форма заявки на полной странице стоит отдельной карточкой справа, поэтому ищем её отдельно
    function $(c) { return c === 'tko' ? TK : N.stage ? N.stage.querySelector('.' + c) : null; }
    function inOv(e) { return !!(N.stage && (N.stage.contains(e) || TK.contains(e))); }
    PF.ovxBlock = function (k) { return '<div class="ovx-a" data-ov="' + k + '"></div>'; };
    // полоса над сеткой и панель под ней. ids — что показано на странице
    PF.ovxFrame = function (ids) {
        var over = PF.dashTab === 'overview', has = ids.indexOf('ov:stage') >= 0 || ids.indexOf('ov:comp') >= 0;
        if (PF.ovxBig(ids)) return { top: hintHtml(has) + PF.ovxBlock('top') + PF.ovxBlock('wide'), end: '' };
        return { top: (over ? hintHtml(has) : '') + (has ? PF.ovxBlock('top') : ''), end: over && has ? PF.ovxBlock('dock') : '' };
    };
    // от 1240px блоки нового «Обзора» складываются в цельную страницу
    PF.ovxBig = function (ids) { return !!W && desk() && PF.dashTab === 'overview' && (ids.indexOf('ov:stage') >= 0 || ids.indexOf('ov:comp') >= 0); };
    PF.ovxBigOn = wide;
    // портфелей нет: та же страница с картой рынка и приглашением начать
    PF.ovxStartHtml = function () { return W && desk() ? PF.ovxBlock('top') + PF.ovxBlock('wide') : ''; };
    PF.ovxMobileHtml = function (cards) {
        return '<div class="ovx-m">' + ['top', 'stage', 'comp', 'pay'].map(PF.ovxBlock).join('') +
            (PF.dashCfg.hidden.news === 0 ? PF.pfdNewsHtml() : '') + cards + PF.ovxBlock('dock') + '</div>';
    };
    // приглашение тем, у кого своя раскладка: сами ничего не меняем
    function hintHtml(has) {
        var v = '';
        try { v = localStorage.getItem(HINT) || ''; } catch (e) {}
        if (v === 'new' && has && PF.pfdPrevLook())
            return '<div class="ovx hint5"><span><b>Это новый «Обзор».</b> Карточки портфелей и история сделок остались в каталоге виджетов.</span><button type="button" class="go2" onclick="ovxHint(\'back\')">Вернуть прежний</button><button type="button" class="go" onclick="ovxHint(\'1\')">Оставить</button></div>';
        if (v || has || !(PF.dashCfg.order || []).length || !PF.dashCfg.hidden || 'ov:stage' in PF.dashCfg.hidden) return '';
        return '<div class="ovx hint5"><span><b>Появился новый «Обзор»:</b> график, весь состав и заявка на одном экране. Ваша раскладка сохранится.</span><button type="button" class="go2" onclick="ovxHint(\'1\')">Не сейчас</button><button type="button" class="go" onclick="ovxHint(\'new\')">Посмотреть</button></div>';
    }
    window.ovxHint = function (v) {
        try { localStorage.setItem(HINT, v === 'back' ? '1' : v); } catch (e) {}
        if (v === 'new') window.pfdNewLook();
        else if (v === 'back') window.pfdOldLook();
        else PF.renderNoAnim();
    };

    // ---------- переезд живых узлов между рендерами ----------
    var keep = null;
    PF.ovxTyping = function () {
        var a = document.activeElement;
        return !!(a && a.tagName === 'INPUT' && (inOv(a) || wide() && N.wide.contains(a)));
    };
    PF.ovxDocked = function () {
        return PF.pfxWide() && PF.dashTab === 'overview' && !!document.querySelector('#pfWrap [data-ov="dock"]');
    };
    // Панель действий и круглая кнопка — общие узлы страницы, в них живут ещё фон и тема.
    // innerHTML уничтожил бы их вместе с доком, поэтому до свопа возвращаем в <body>
    PF.ovxBeforeSwap = function () {
        ['pfActBar', 'pfxFab'].forEach(function (id) {
            var e = dq(id);
            if (e && N.dock && N.dock.contains(e)) document.body.appendChild(e);
        });
        keep = null;
        var a = document.activeElement, scr = [];
        Object.keys(N).forEach(function (k) {
            if (a && N[k].contains(a)) keep = { a: a, sel: selOf(a), k: k };
            Array.prototype.forEach.call(N[k].querySelectorAll('.tko,.scope,.tm,.ol,.p-b,.m-b'), function (e) { if (e.scrollTop || e.scrollLeft) scr.push([e, e.scrollTop, e.scrollLeft]); });
        });
        PF.ovxBeforeSwap.scr = scr;
    };
    function selOf(a) {
        var s = '';
        Array.prototype.forEach.call(a.attributes, function (x) { if (/^data-(?!money)/.test(x.name)) s += '[' + x.name + '="' + x.value.replace(/["\\]/g, '\\$&') + '"]'; });
        return s;
    }
    PF.ovxPlace = function () {
        var seen = {};
        Array.prototype.forEach.call(document.querySelectorAll('#pfWrap [data-ov]'), function (a) {
            var k = a.getAttribute('data-ov');
            seen[k] = 1;
            if (N[k] && N[k].parentNode === a) return;
            a.appendChild(node(k));
        });
        if (seen.wide) W.place(); else if (TK && TK.parentNode !== N.stage.querySelector('.tbd')) { TK.className = 'tko'; N.stage.querySelector('.tbd').appendChild(TK); }
        if (!seen.stage && !seen.wide && G.t) closeTv(true);
        (PF.ovxBeforeSwap.scr || []).forEach(function (x) { x[0].scrollTop = x[1]; x[0].scrollLeft = x[2]; });
        PF.ovxBeforeSwap.scr = [];
    };
    PF.ovxAfterRender = function () {
        if (PF.ovxDocked()) {
            var d = node('dock');
            ['pfActBar', 'pfxFab'].forEach(function (id) { var e = dq(id); if (e && e.parentNode !== d) d.appendChild(e); });
        }
        paint();
        if (keep) {
            var e = keep.a.isConnected ? keep.a : keep.sel && N[keep.k].querySelector(keep.sel);
            if (e) try { e.focus({ preventScroll: true }); } catch (x) {}
            keep = null;
        }
    };
    function on(k) { return !!(N[k] && N[k].isConnected); }
    var liveT = 0;
    PF.ovxLive = function () { if (!liveT) liveT = setTimeout(function () { liveT = 0; paint(); }, 60); };
    function paint() {
        if (wide()) { W.paint(); return; }
        if (S.mode === 'pay') S.mode = 'cap';           // это есть только на полной странице
        if (S.view === 'news') S.view = 'pap';
        if (on('top')) paintTop();
        if (on('stage')) { paintTabs(); if (G.t) { tvHead(); if (!G.T || !G.T.step) tsum(); } else paintStage(); widePaint(); }
        if (on('comp')) paintComp();
        if (on('pay')) paintPay();
        if (on('dock')) paintDock();
    }

    // ---------- полоса над сеткой ----------
    function paintTop() {
        var v = PF.visibleItems(), ok = PF.quotesOkTs, now = Date.now(), late = PF.quotesTs && now - ok > 5 * 60000;
        var d = new Date(ok), hm = PF.pad2(d.getHours()) + ':' + PF.pad2(d.getMinutes());
        scoped();
        set(N.top, (v.length > 1 ? '<div class="scope" role="group" aria-label="Портфель">' + [{ id: 'all', name: 'Все портфели' }].concat(v).map(function (p) {
            return '<button type="button" data-set="scope" data-v="' + esc(p.id) + '" aria-pressed="' + (S.scope === p.id) + '">' + (p.color ? '<i class="dot" style="background:' + esc(PF.colorVal(p.color)) + '"></i>' : '') + esc(p.name) + '</button>';
        }).join('') + '</div>' : '') +
            '<div class="fresh ' + (late ? 'stale' : '') + '">' + (!ok ? (late ? '<i></i>Биржа не отвечает, цены последние известные' : 'Загружаем цены') : '<i></i>' + (late ? 'Биржа не отвечает, цены на ' : 'Цены на ') + hm) + '</div>');
    }

    // ---------- вкладки ----------
    function paintTabs() {
        if (!on('stage')) return;
        if (wide()) { W.tabs(); return; }
        var c = calc(scoped()), ix = idxLive(), s = c.L.length ? series() : null, k = s && !s.none ? idxR(s) : null;
        var T = [
            ['cap', 'Капитал', '<span data-money>' + f0(c.val) + NB + '<small>₽</small></span>',
                !c.L.length ? 'Бумаг пока нет' : c.day == null ? 'изменения за день нет' : '<b class="num ' + cl(c.day) + '" data-money>' + sg(c.day) + '</b> сегодня'],
            ['map', 'Карта рынка', ix.v ? ix.v.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—',
                (ix.c != null ? '<b class="num ' + cl(ix.c) + '">' + pct(ix.c) + '</b> ' : '') + 'индекс МосБиржи'],
            ['ret', 'Доходность', c.inv > 0 ? pct(c.pnl / c.inv * 100) : '—',
                k ? 'индекс <b class="num">' + pct(k[k.length - 1] * 100) + '</b> за тот же срок' : 'за всё время']
        ];
        var had = document.activeElement && $('tabs').contains(document.activeElement) ? document.activeElement.getAttribute('data-v') : '';
        if (set($('tabs'), T.map(function (t) {
            var o = S.mode === t[0];
            return '<button type="button" role="tab" data-set="mode" data-v="' + t[0] + '" aria-selected="' + o + '" tabindex="' + (o ? 0 : -1) + '" aria-controls="ovxPlot"><span class="l">' + t[1] + '</span>' +
                (c.wait && t[0] !== 'map' ? '<span class="sk" style="height:26px;width:70%;margin:8px 0 6px"></span><span class="sk" style="height:12px;width:45%"></span>'
                    : '<span class="v num">' + t[2] + '</span><span class="s">' + t[3] + '</span>') + '</button>';
        }).join('')) && had) focusIn('tabs', '[data-v="' + had + '"]');
    }
    function focusIn(c, sel) { var e = (typeof c === 'string' ? $(c) : c).querySelector(sel); if (e) e.focus({ preventScroll: true }); }
    function seg(k, opts, label) {
        return '<div class="seg" role="group" aria-label="' + label + '">' + opts.map(function (o) {
            return '<button type="button" data-set="' + k + '" data-v="' + o[0] + '" aria-pressed="' + (S[k] === o[0]) + '">' + o[1] + '</button>';
        }).join('') + '</div>';
    }
    var PER = [['30', '30д'], ['90', '90д'], ['180', '180д'], ['all', 'Всё']];
    function msg(t, p, btn) { return '<div class="msg"><b>' + t + '</b><p>' + p + '</p>' + (btn || '') + '</div>'; }

    // ---------- вкладка «Капитал» и «Доходность» ----------
    function paintStage() {
        if (!on('stage') || G.t) return;
        var b = $('bar'), p = $('plot');
        if (!p.clientWidth) return;
        if (wide() && W.stage(b, p)) return;
        if (S.mode === 'map') return paintMap(b, p);
        var s = series(), a;
        p.onpointermove = p.onpointerleave = null;
        if (s.none) { set(b, ''); set(p, msg('Здесь появится ваша линия', 'Добавьте в портфель бумаги, и график начнётся со дня первой покупки.', '<button type="button" class="go" data-act="fill">Добавить бумаги</button>')); return; }
        if (s.busy && !s.fail) { set(b, '<span class="sk" style="width:190px;height:14px"></span>'); set(p, '<div class="sk" style="height:100%"></div>'); return; }
        if (s.fail) { set(b, ''); set(p, msg('История пока не загрузилась', 'Мосбиржа не отдала цены прошлых дней. Состав и суммы посчитаны.', '<button type="button" class="go" data-act="hist">Повторить</button>')); return; }
        a = winOf(s);
        if (S.mode === 'cap') {
            var e = s.n - 1, ern = s.v[e] - s.q[e] - (a ? s.v[a] - s.q[a] : 0);
            set(b, wide() ? W.capBar(ern) : '<div class="leg"><span class="ern"><b class="num ' + cl(ern) + '" data-money>' + sg(ern) + '</b> ' + (ern < 0 ? 'убыток' : 'прибыль') + ' ' + (S.per === 'all' ? 'за всё время' : 'за ' + S.per + ' дней') + '</span><span><i style="background:var(--idx)"></i>Вложено</span><span><i class="ring"></i>Выплаты</span></div>' + seg('per', PER, 'Период'));
            line(p, s, a, [{ n: 'Стоимость', c: 'var(--cap)', y: s.v }, { n: 'Вложено', c: 'var(--idx)', y: s.q, thin: 1 }], 1);
        } else {
            var re = function (R) { return R.map(function (x) { return ((1 + x) / (1 + R[a]) - 1) * 100; }); };
            var ss = s.p.slice(0, 6).map(function (x) { return { n: x.p.name, c: esc(PF.colorVal(x.p.color)), y: re(x.r) }; }), k = idxR(s);
            if (k) ss.push({ n: 'Индекс', c: 'var(--idx)', y: re(k), thin: 1 });
            set(b, '<div class="leg">' + ss.map(function (x) { return '<span><i style="background:' + x.c + '"></i>' + esc(x.n) + ' <b class="num">' + pct(x.y[s.n - 1]) + '</b></span>'; }).join('') + '</div>' + seg('per', PER, 'Период'));
            line(p, s, a, ss, 0);
        }
    }
    function nice(a, b, n) {
        var r = (b - a) / n || 1, p = Math.pow(10, Math.floor(Math.log(r) / Math.LN10)), o = [], s = 10 * p;
        [5, 2.5, 2, 1].forEach(function (x) { if (x * p >= r) s = x * p; });
        for (var v = Math.ceil(a / s) * s; v <= b + 1e-9; v += s) o.push(v);
        return o;
    }
    // монотонный сплайн: гладко, но без выдуманных горбов между настоящими точками
    function smooth(P) {
        var n = P.length, d = [], m = [], i, o;
        if (n < 3) return P.map(function (q, j) { return (j ? 'L' : 'M') + q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join('');
        for (i = 0; i < n - 1; i++) d[i] = (P[i + 1][1] - P[i][1]) / (P[i + 1][0] - P[i][0]);
        m[0] = d[0]; m[n - 1] = d[n - 2];
        for (i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]);
        o = 'M' + P[0][0].toFixed(1) + ',' + P[0][1].toFixed(1);
        for (i = 0; i < n - 1; i++) {
            var h = (P[i + 1][0] - P[i][0]) / 3;
            o += 'C' + [P[i][0] + h, P[i][1] + m[i] * h, P[i + 1][0] - h, P[i + 1][1] - m[i + 1] * h, P[i + 1][0], P[i + 1][1]].map(function (x) { return x.toFixed(1); }).join(',');
        }
        return o;
    }
    // прошедшие купоны и дивиденды выбранных портфелей: iso-дата -> рубли
    function paidMap(from, till) {
        var m = {};
        pick().forEach(function (p) {
            (p.holdings || []).forEach(function (h) {
                if (!h.ticker) return;
                var b = h.type === 'bond', k = b ? fid(h.ticker) : h.ticker, src = b ? PF.coupSched : PF.divSched;
                if (!(k in src)) { PF.ensureSchedule(b ? 'bond' : 'div', k); return; }
                (src[k] || []).forEach(function (c) {
                    if (!(+c.v > 0) || c.d < from || c.d > till) return;
                    var q = PF.qtyAtDate(h, c.d);
                    if (q > 0) m[c.d] = (m[c.d] || 0) + c.v * q;
                });
            });
        });
        return m;
    }
    var LK = '';
    function line(p, s, a, ss, money) {
        var W = p.clientWidth, H = p.clientHeight, N1 = s.n - 1, n = N1 - a, H0 = hid();
        if (n < 1) { a = Math.max(0, N1 - 1); n = N1 - a; }
        var sm = W < 500, pr = money ? (sm ? 64 : 78) : 10, pb = 26, pt = 16, i, I0 = [];
        // длинный период рисуем через несколько дней, иначе линия превращается в лесенку
        var k = Math.max(1, Math.round(n / (sm ? 34 : 64)));
        for (i = N1; i > a; i -= k) I0.unshift(i);
        if (I0.length > 1 && I0[0] - a < k * .6) I0.shift();
        I0.unshift(a);
        var lo = 1 / 0, hi = -1 / 0;
        ss.forEach(function (x) { I0.forEach(function (j) { lo = Math.min(lo, x.y[j]); hi = Math.max(hi, x.y[j]); }); });
        if (!money) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
        var g = (hi - lo) * .1 || Math.abs(hi) * .02 || 1; lo -= g * (money ? 1.4 : 1); hi += g;
        var tk = nice(lo, hi, 4), st = tk[1] - tk[0] || 1, big = Math.abs(hi) >= 1e6, un = big ? 1e6 : 1e3, dec = 0;
        while (dec < 3 && tk.some(function (v) { return Math.abs(Math.round(v / un * Math.pow(10, dec)) / Math.pow(10, dec) - v / un) > 1e-6; })) dec++;
        function lab(v) {
            return money ? H0 ? '•••' : (v / un).toFixed(dec).replace('.', ',') + (big ? ' млн' : ' тыс') : (Math.abs(v) < 1e-9 ? '0' : (v < 0 ? M : '+') + Math.abs(v).toFixed(st < 1 ? 1 : 0).replace('.', ',')) + '%';
        }
        var pl0 = money ? 62 : 44, B = H - pb;
        function X(j) { return pl0 + (j - a) / n * (W - pl0 - pr); }
        function Y(v) { return pt + (hi - v) / (hi - lo) * (H - pt - pb); }
        function day(j) { return s.t0 + j * DAY; }
        function pathOf(y) { return smooth(I0.map(function (j) { return [X(j), Y(y[j])]; })); }
        var xt = [], yrs = n > 700;
        if (n > 100) for (i = a + 1; i <= N1; i++) { var d0 = new Date(day(i)); if (d0.getUTCDate() === 1) xt.push([i, MN[d0.getUTCMonth()] + (yrs ? ' ' + String(d0.getUTCFullYear()).slice(2) : '')]); }
        else { var sp = Math.max(1, Math.round(n / (sm ? 3 : 6))); for (i = a + Math.round(sp / 2); i <= N1; i += sp) xt.push([i, dm(day(i))]); }
        var sk = Math.ceil(xt.length / ((W - pl0) / (n > 100 ? (yrs ? 62 : 46) : 80)));
        xt = xt.filter(function (x, j) { return j % sk === 0 && X(x[0]) > pl0 + 12 && X(x[0]) < W - pr - 14; });
        var h = '<defs><linearGradient id="ovgs" x1="' + pl0 + '" x2="' + (W - pr) + '" y1="0" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" style="stop-color:var(--c1)"/><stop offset=".5" style="stop-color:var(--c2)"/><stop offset="1" style="stop-color:var(--cap)"/></linearGradient><linearGradient id="ovgf" x1="0" y1="' + pt + '" x2="0" y2="' + B + '" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity=".42"/><stop offset=".6" stop-color="#fff" stop-opacity=".14"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="ovgm" maskUnits="userSpaceOnUse" x="0" y="0" width="' + W + '" height="' + H + '"><rect width="' + W + '" height="' + H + '" fill="url(#ovgf)"/></mask><filter id="ovgl" x="-10%" y="-30%" width="120%" height="180%"><feGaussianBlur stdDeviation="7"/></filter></defs>' +
            tk.map(function (v) { return '<line x1="' + pl0 + '" x2="' + (W - pr) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" style="stroke:var(' + (!money && Math.abs(v) < 1e-9 ? '--line2' : '--line') + ')"/><text x="' + (pl0 - 12) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + lab(v) + '</text>'; }).join('') +
            xt.map(function (x) { return '<text x="' + X(x[0]) + '" y="' + (H - 5) + '" text-anchor="middle">' + x[1] + '</text>'; }).join('');
        function near(j) { return I0.reduce(function (b, x) { return Math.abs(x - j) < Math.abs(b - j) ? x : b; }); }
        var pay = {};
        if (money) {
            var v = pathOf(ss[0].y), q = pathOf(ss[1].y);
            // обратный ход по «Вложено»: зеркалим x, чтобы сплайн считался слева направо
            var back = 'L' + smooth(I0.map(function (j) { return [-X(j), Y(ss[1].y[j])]; }).reverse()).slice(1).replace(/(^|[CL])-(\d[\d.]*),/g, '$1$2,').replace(/,-(\d[\d.]*),/g, ',$1,');
            back = back.replace(/-(?=\d)/g, '');
            var box = function (y) { return q + 'L' + X(N1) + ' ' + y + 'L' + X(a) + ' ' + y + 'Z'; };
            // цветная полоса между линиями и есть заработок; ниже вложенных денег она красная
            h += '<clipPath id="ovca"><path d="' + box(0) + '"/></clipPath><clipPath id="ovcb"><path d="' + box(H) + '"/></clipPath><g class="fd"><path d="' + v + 'L' + X(N1) + ' ' + B + 'L' + X(a) + ' ' + B + 'Z" fill="url(#ovgs)" mask="url(#ovgm)"/><path d="' + v + back + 'Z" fill="url(#ovgs)" opacity=".2" clip-path="url(#ovca)"/><path d="' + v + back + 'Z" style="fill:var(--neg)" opacity=".28" clip-path="url(#ovcb)"/><path d="' + v + '" transform="translate(0 9)" fill="none" stroke="url(#ovgs)" stroke-width="5" opacity=".38" filter="url(#ovgl)"/><path d="' + q + '" fill="none" style="stroke:var(--idx)" stroke-width="1.5" opacity=".75" stroke-linejoin="round"/></g><path class="dr" pathLength="1" d="' + v + '" fill="none" stroke="url(#ovgs)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>';
            var pm = paidMap(iso(day(a)), iso(day(N1)));
            Object.keys(pm).forEach(function (d) { var j = near((Date.parse(d) - s.t0) / DAY); pay[j] = (pay[j] || 0) + pm[d]; });
            h += Object.keys(pay).map(function (j) { return '<circle cx="' + X(+j) + '" cy="' + B + '" r="4" style="fill:var(--fut);stroke:var(--pop)" stroke-width="1.5"/>'; }).join('');
            // подписи прямо у концов линий
            var ve = ss[0].y[N1], qe = ss[1].y[N1], y1 = Y(ve), y2 = ve >= qe ? Math.max(Y(qe), y1 + 25) : Math.min(Y(qe), y1 - 25), lw = pr - 10;
            var sh = function (x) { return H0 ? '•••' : (x / un).toFixed(big ? 2 : 0).replace('.', ',') + (sm ? '' : big ? ' млн' : ' тыс'); };
            h += '<rect x="' + (W - lw) + '" y="' + (y1 - 11) + '" width="' + lw + '" height="22" rx="11" style="fill:var(--cap)"/><text x="' + (W - lw / 2) + '" y="' + (y1 + 4) + '" text-anchor="middle" style="fill:var(--capi);font-weight:700">' + sh(ve) + '</text><text x="' + (W - lw / 2) + '" y="' + (y2 + 4) + '" text-anchor="middle">' + sh(qe) + '</text>';
        } else h += ss.map(function (x) { return '<path d="' + pathOf(x.y) + '" fill="none" style="stroke:' + x.c + '" stroke-width="' + (x.thin ? 1.5 : 2.2) + '" stroke-linejoin="round" stroke-linecap="round"/>'; }).join('');
        h += ss.filter(function (x) { return !x.thin; }).map(function (x) {
            return (money ? '<circle cx="' + X(N1) + '" cy="' + Y(x.y[N1]) + '" r="9" style="fill:' + x.c + '" opacity=".2"/>' : '') + '<circle cx="' + X(N1) + '" cy="' + Y(x.y[N1]) + '" r="4.5" style="fill:' + x.c + ';stroke:var(--pop)" stroke-width="2"/>';
        }).join('');
        function val(x, j) { return money ? '<span class="num" data-money>' + rub(x.y[j]) + '</span>' : '<span class="num">' + pct(x.y[j]) + '</span>'; }
        var key = [S.mode, S.per, S.scope, cls].join(), nw = key !== LK;
        var html = '<svg class="c" role="img" aria-label="' + esc(ss.map(function (x) { return x.n + ': ' + (money ? H0 ? 'скрыто' : rub(x.y[N1]) : pct(x.y[N1])); }).join(', ')) + '">' + h + '<g class="cx" visibility="hidden"><line y1="' + pt + '" y2="' + B + '" style="stroke:var(--mut)" stroke-dasharray="3 4"/>' + ss.map(function (x) { return '<circle r="4.5" style="fill:' + x.c + ';stroke:var(--pop)" stroke-width="2"/>'; }).join('') + '</g></svg><div class="tip" hidden></div>';
        if (set(p, html) && nw) {
            LK = key;
            // линия прорисовывается один раз на новый вид. Класс снимаем: перенос узла в
            // свежую разметку запустил бы анимацию заново на каждое обновление цен
            var sv = p.firstChild; sv.classList.add('go1');
            setTimeout(function () { sv.classList.remove('go1'); }, 1100);
        }
        var tip = p.lastChild, cx = p.querySelector('.cx');
        p.onpointermove = function (e) {
            var r = p.getBoundingClientRect(), z = r.width / W || 1, x = (e.clientX - r.left) / z, j = near(a + (x - pl0) / (W - pl0 - pr) * n);
            cx.setAttribute('visibility', 'visible'); cx.setAttribute('transform', 'translate(' + X(j) + ' 0)');
            Array.prototype.forEach.call(cx.querySelectorAll('circle'), function (c, o) { c.setAttribute('cy', Y(ss[o].y[j])); });
            var df = money ? ss[0].y[j] - ss[1].y[j] : 0;
            set(tip, '<b>' + dm(day(j)) + (n > 300 ? ' ' + new Date(day(j)).getUTCFullYear() : '') + '</b>' + ss.map(function (x) { return '<div><span>' + esc(x.n) + '</span>' + val(x, j) + '</div>'; }).join('') +
                (money ? '<div><span>' + (df < 0 ? 'Убыток' : 'Прибыль') + '</span><span class="num ' + cl(df) + '" data-money>' + sg(df) + '</span></div>' : '') +
                (pay[j] ? '<div><span>Выплаты</span><span class="num pos" data-money>' + sg(pay[j]) + '</span></div>' : ''));
            put(tip, X(j), 12, W);
        };
        p.onpointerleave = function () { tip.hidden = true; cx.setAttribute('visibility', 'hidden'); };
    }
    function put(tip, x, y, W) {
        tip.hidden = false;
        var w = tip.offsetWidth;
        tip.style.left = Math.max(0, x + 14 + w > W ? x - w - 14 : x + 14) + 'px'; tip.style.top = y + 'px';
    }

    // ---------- вкладка «Карта рынка» ----------
    // рост 158, падение 44, середина нейтральная — как у карты «Рынка»; тон подобран так,
    // чтобы подписи обычными чернилами читались на любой плитке
    function tc(v) {
        var d = dark(), m = Math.min(1, Math.abs(v) / 3), t = m < .02 ? 0 : Math.pow(m, .8), a = d ? [.33, .012] : [.93, .008], b = d ? [.55, .125] : [.74, .13];
        return 'oklch(' + (a[0] + (b[0] - a[0]) * t).toFixed(3) + ' ' + (a[1] + (b[1] - a[1]) * t).toFixed(3) + ' ' + (v >= 0 ? 158 : 44) + ')';
    }
    var mapErr = false;
    function paintMap(b, p) {
        var own = S.map === 'pf' && !!PF.store.items.length, D = PF.pfdHeatData(), c = calc(scoped()), mine = {};
        c.L.forEach(function (r) { if (!r.b) mine[r.t] = r; });
        PF.pfdHeatLoad(function (err) { mapErr = !!err; if (S.mode === 'map' && !G.t) setTimeout(paintStage, 0); });
        set(b, '<div class="leg"><span>Размер: ' + (own ? 'стоимость позиции' : 'вес в индексе') + '</span><span><span class="num">' + M + '3%</span><i class="sq" style="width:84px;height:8px;background:linear-gradient(90deg,' + [-3, -2, -1, 0, 1, 2, 3].map(tc).join() + ')"></i><span class="num">+3%</span> за день</span></div>' + seg('map', [['idx', 'Индекс'], ['pf', 'Мои акции']], 'Что показывать на карте'));
        p.onpointerleave = p.onpointermove = null;
        if (!own && !(D.w && D.c)) {
            set(p, mapErr ? msg('Карта ждёт биржу', 'Мосбиржа не ответила. Капитал и доходность посчитаны по последним известным ценам.', '<button type="button" class="go" data-act="map">Повторить</button>') : '<div class="sk" style="height:100%"></div>');
            return;
        }
        var W = p.clientWidth, H = p.clientHeight;
        var src = own ? c.L.filter(function (r) { return !r.b; }).map(function (r) { return { tk: r.t, value: r.v }; }) : D.w.slice(0, W * H > 180000 ? 40 : 30);
        if (!src.length) { set(p, msg('В этом портфеле нет акций', 'Карта строится по акциям. Посмотрите индекс целиком или выберите другой портфель.', '<button type="button" class="go" data-set="map" data-v="idx">Показать индекс</button>')); return; }
        function chg(t) { var v = own ? quote(t).chg : D.c[t]; return v == null || !isFinite(v) ? null : +v; }
        set(p, PF.pfhmSquarify(src, W, H).map(function (t) {
            var v = chg(t.tk), w = t.w - 3, h = t.h - 3, fs = Math.max(12, Math.min(19, Math.sqrt(w * h) / 7.5)), big = w > 54 && h > 38, mid = w > t.tk.length * 8 + 4 && h > 18, s = v == null ? '—' : pct(v);
            return '<button type="button" class="tile" data-tk="' + esc(t.tk) + '" aria-label="' + esc(nameOf(t.tk)) + ' ' + s + ', открыть график" style="left:' + t.x.toFixed(1) + 'px;top:' + t.y.toFixed(1) + 'px;width:' + w.toFixed(1) + 'px;height:' + h.toFixed(1) + 'px;background:' + tc(v || 0) + ';font-size:' + fs.toFixed(1) + 'px">' + (mid ? '<b>' + esc(t.tk) + '</b>' : '') + (big ? '<span>' + s + '</span>' : '') + '</button>';
        }).join('') + '<div class="tip" hidden></div>');
        var tip = p.lastChild;
        p.onpointermove = function (e) {
            var x = e.target.closest('.tile');
            if (!x) { tip.hidden = true; return; }
            var t = x.getAttribute('data-tk'), v = chg(t), r = mine[t], q = p.getBoundingClientRect(), z = q.width / W || 1, wt = (D.w || []).filter(function (o) { return o.tk === t; })[0];
            set(tip, '<b>' + esc(nameOf(t)) + '</b><div><span>За день</span><span class="num ' + (v == null ? '' : cl(v)) + '">' + (v == null ? '—' : pct(v)) + '</span></div>' + (wt ? '<div><span>Вес в индексе</span><span class="num">' + pc1(wt.value) + '</span></div>' : '') + (r ? '<div><span>У вас</span><span class="num" data-money>' + rub(r.v) + '</span></div>' : ''));
            put(tip, (e.clientX - q.left) / z, Math.min(H - 96, Math.max(0, (e.clientY - q.top) / z - 20)), W);
        };
        p.onpointerleave = function () { tip.hidden = true; };
    }

    // ---------- «Состав» ----------
    var MC = { b: '#3b82f6', a: '#c78a06', r: '#dc4b32', v: '#8b5cf6' };   // цвета меток терминала
    function marks() { return PF.pftOv ? PF.pftOv.marks : null; }
    // плашкой выделены только бумаги с меткой из избранного, остальные обычным текстом
    function tkr(t, n) {
        var m = marks(), k = m ? m.mark(t) || m.mark(fid(t)) : '';
        return '<b class="tkr ' + (k ? 'm' : '') + '"' + (k ? ' style="--c:' + MC[k] + '"' : '') + ' title="' + esc((n || nameOf(t)) + (k ? ', метка «' + m.name(k) + '»' : '')) + '">' + esc(short(t)) + '</b>';
    }
    function vsw(n) {
        return PF.pfdLive() ? PF.pfdInChromeHtml('ov:comp') + vsw0(n) : vsw0(n);
    }
    function vsw0(n) {
        return '<div class="vsw" role="group" aria-label="Что показать">' + [['pap', 'Бумаги', IC.lst], ['reb', 'Ребаланс' + (n ? ', ушли от цели: ' + n : ''), IC.reb], ['fav', 'Избранное', IC.star]].map(function (x) {
            return '<button type="button" data-set="view" data-v="' + x[0] + '" aria-pressed="' + (S.view === x[0]) + '" title="' + x[1] + '" aria-label="' + x[1] + '">' + I(x[2]) + (x[0] === 'reb' && n ? '<i>' + n + '</i>' : '') + '</button>';
        }).join('') + '</div>';
    }
    // План: докупить недостающий класс или обменять один на другой, бумаги пропорционально
    // их весу. Черновик для глаз; точный план с лотами и комиссией собирает мастер «Ребаланс»
    function plan(p) {
        var c = calc([p]), t = p.targetBond != null && isFinite(+p.targetBond) ? +p.targetBond : null, b = c.val > 0 ? c.bond / c.val * 100 : 0, ops = [];
        if (t == null) return { p: p, b: b, v: c.val, ops: ops, none: 1 };
        if (!(c.stock > 0 && c.bond > 0)) return { p: p, b: b, v: c.val, goal: t, ops: ops, one: 1 };
        var d = b - t;
        if (Math.abs(d) < PF.DRIFT_THR) return { p: p, b: b, v: c.val, goal: t, ops: ops, ok: 1 };
        var buyB = d < 0, add = S.how === 'add' && t > 0 && t < 100;
        var need = add ? (buyB ? c.stock * 100 / (100 - t) : c.bond * 100 / t) - c.val : Math.abs(c.bond - c.val * t / 100);
        function go(isB, sum, k) {
            var L = c.L.filter(function (r) { return r.b === isB; }), T = L.reduce(function (s, r) { return s + r.v; }, 0);
            L.forEach(function (r) { var pr = r.v / r.q, q = Math.round(sum * r.v / T / pr); if (q) ops.push({ t: r.t, n: r.n, b: r.b, q: q * k, s: q * k * pr }); });
        }
        go(buyB, need, 1); if (!add) go(!buyB, need, -1);
        return { p: p, b: b, v: c.val, goal: t, ops: ops };
    }
    function paintComp() {
        var el = N.comp, item = el.closest('.pfd-item');
        el.classList.toggle('full', full);
        if (item) item.classList.toggle('ovx-full', full);
        if (S.view === 'fav' && marks()) paintFav(el); else paintPap(el);
        fit();
    }
    function paintPap(el) {
        var ps = scoped(), c = calc(ps), one = ps.length === 1 ? ps[0] : null, PL = ps.map(plan), off = PL.filter(function (x) { return x.ops.length; }), reb = S.view === 'reb';
        if (c.wait) { set(el, '<div class="in"><div class="hd"><h2>Состав</h2>' + vsw(0) + '</div><div class="sk" style="height:14px;margin:12px 20px 22px"></div>' + new Array(13).join('<div class="sk" style="height:20px;margin:0 20px 10px"></div>') + '</div>'); return; }
        if (!c.L.length && !c.futs.length) { set(el, '<div class="in"><div class="hd"><h2>Состав</h2>' + vsw(0) + '</div>' + msg('Бумаг пока нет', 'Здесь будут доли акций и облигаций, а под ними сами бумаги.', '<button type="button" class="go" data-act="fill">Добавить бумаги</button>') + '</div>'); return; }
        var K = [['stk', 'Акции', c.stock, c.L.filter(function (r) { return !r.b; }).length], ['bnd', 'Облигации', c.bond, c.L.filter(function (r) { return r.b; }).length], ['fut', 'Фьючерсы', 0, c.futs.length]].filter(function (k) { return k[3]; });
        function pc(v) { return c.val > 0 ? v / c.val * 100 : 0; }
        if (cls && !K.some(function (k) { return k[0] === cls; })) cls = '';
        var goal = one && one.targetBond != null && isFinite(+one.targetBond) ? +one.targetBond : null, H0 = hid();
        var L = c.L.map(function (r) { return { k: r.b ? 'bnd' : 'stk', r: r }; }).concat(c.futs.map(function (f) { return { k: 'fut', f: f }; })).filter(function (x) { return !cls || x.k === cls; });
        var none = PL.length && PL.every(function (x) { return x.none; });
        var list = reb ? PL.map(function (x) {
            return '<div class="pg"><i class="dot" style="background:' + esc(PF.colorVal(x.p.color)) + '"></i><span class="el">' + esc(x.p.name) + '</span><span class="num">' + (x.none ? 'цель не задана' : Math.round(x.b) + '% → <b>' + x.goal + '%</b> облиг.') + '</span></div>' +
                (x.ops.length ? x.ops.map(function (o) {
                    return '<button type="button" class="row rb" data-tk="' + esc(o.t) + '" data-q="' + o.q + '"><span class="a">' + tkr(o.t, o.n) + '<span class="bs ' + cl(o.q) + '">' + (o.q < 0 ? 'продать' : 'купить') + '</span></span><span class="w num">' + f0(o.q) + ' шт</span><span class="r num" data-money>' + rub(Math.abs(o.s)) + '</span></button>';
                }).join('') : '<div class="pn">' + (x.none ? 'Подсказать нечего, пока нет цели' : x.one ? 'В портфеле один класс бумаг, менять не на что' : 'В балансе, менять нечего') + '</div>');
        }).join('') : K.map(function (k) {
            var G1 = L.filter(function (x) { return x.k === k[0]; });
            if (!G1.length) return '';
            return (cls ? '' : '<div class="gr"><i style="background:var(--' + k[0] + ')"></i>' + k[1] + '</div>') + G1.map(function (x) {
                if (x.f) return '<button type="button" class="row" data-tk="' + esc(x.f.t) + '" title="' + esc(x.f.n) + '"><span class="a">' + tkr(x.f.t, x.f.n) + '</span><span class="r num">' + f0(x.f.q) + ' контр.</span><span class="g">' + (x.f.q < 0 ? 'шорт' : 'лонг') + '</span></button>';
                // в строке одно число: рубли или доля, по переключателю; остальное в подсказке
                var r = x.r, d = S.chg === 'day' ? r.dp : r.inv > 0 ? (r.v / r.inv - 1) * 100 : null;
                return '<button type="button" class="row" data-tk="' + esc(r.t) + '" title="' + esc(r.n + (H0 ? '' : ': ' + rub(r.v) + ', вложено ' + rub(r.inv)) + ', доля ' + pc1(pc(r.v))) + '"><span class="a">' + tkr(r.t, r.n) + '</span>' +
                    (S.un === 'pct' ? '<span class="r num">' + pc1(pc(r.v)) + '</span>' : '<span class="r num" data-money>' + f0(r.v) + '</span>') +
                    '<span class="g num ' + (d == null || r.wait ? '' : cl(d)) + '">' + (d == null || r.wait ? '—' : pct(d, Math.abs(d) < .1 && d ? 2 : 1)) + '</span></button>';
            }).join('');
        }).join('');
        var P1 = L.filter(function (x) { return x.r; }).map(function (x) { return x.r; }), fi = P1.reduce(function (s, r) { return s + r.inv; }, 0), fv = P1.reduce(function (s, r) { return s + r.v; }, 0) - fi;
        var ob = off.reduce(function (a, x) { return a.concat(x.ops); }, []), buy = ob.reduce(function (s, o) { return s + (o.q > 0 ? o.s : 0); }, 0);
        var aft = (c.bond + ob.reduce(function (s, o) { return s + (o.b ? o.s : 0); }, 0)) / (c.val + ob.reduce(function (s, o) { return s + o.s; }, 0)) * 100;
        set(el, '<div class="in"><div class="hd"><h2>' + (reb ? 'Ребаланс' : 'Состав') + '</h2>' + vsw(off.length) + '</div>' +
            '<div class="mix" role="img" aria-label="' + K.map(function (k) { return k[1] + ' ' + pc(k[2]).toFixed(0) + '%'; }).join(', ') + '">' + K.filter(function (k) { return k[2] > 0; }).map(function (k) { return '<i ' + (reb ? '' : 'data-cls="' + k[0] + '" title="' + k[1] + ': показать только их"') + ' class="' + (!reb && cls && cls !== k[0] ? 'dimd' : '') + '" style="flex:' + k[2].toFixed(2) + ' 0 0;background:var(--' + k[0] + ')"></i>'; }).join('') + (goal != null ? '<u style="left:' + (100 - goal) + '%" title="Цель: ' + goal + '% облигаций"></u>' : '') + '</div>' +
            (reb ? '<div style="height:12px"></div><div class="goal ' + (off.length ? 'warn' : '') + '">' + I(off.length || none ? IC.reb : IC.ok) + '<span>' + (off.length ? (S.how === 'add' ? 'Докупить на ' : 'Обменять на ') + mon(rub(buy)) : none ? 'Сначала задайте целевую долю' : 'Менять ничего не нужно') + '</span>' + (off.length ? '<button type="button" class="go" data-act="rebal" data-v="' + esc(off[0].p.id) + '">Выполнить</button>' : none ? '<button type="button" class="go" data-act="goal">Задать цель</button>' : '') + '</div>'
                : '<div class="cls" role="group" aria-label="Какие бумаги показать"><button type="button" data-cls="" aria-pressed="' + !cls + '">Все<b class="num">100%</b></button>' + K.map(function (k) { return '<button type="button" data-cls="' + k[0] + '" aria-pressed="' + (cls === k[0]) + '">' + k[1] + '<b class="num"><i style="background:var(--' + k[0] + ')"></i>' + (k[0] === 'fut' ? k[3] : pc1(pc(k[2]))) + '</b></button>'; }).join('') + '</div>') +
            '<div class="lsh">' + (reb ? 'Как выровнять ' + seg('how', [['add', 'Докупить'], ['swap', 'Обменять']], 'Способ ребаланса') : '<span>' + pl(L.length, 'бумага', 'бумаги', 'бумаг') + '</span><span style="margin-left:auto">' + seg('un', [['rub', '₽'], ['pct', '%']], 'Что показывать в строке') + '</span><button type="button" class="tg" data-set="chg" data-v="' + (S.chg === 'day' ? 'all' : 'day') + '" title="Переключить на «' + (S.chg === 'day' ? 'за всё время' : 'за день') + '»">' + (S.chg === 'day' ? 'за день' : 'за всё время') + I(IC.ud) + '</button>') + '</div>' +
            '<div class="list">' + list + '</div>' +
            '<dl class="facts" hidden><div><dt>Вложено</dt><dd class="num" data-money>' + rub(fi) + '</dd></div><div><dt>Прибыль</dt><dd class="num ' + cl(fv) + '" data-money>' + sg(fv) + '</dd></div></dl>' +
            '<div class="ft"><button type="button" class="ln more" data-full="1" hidden></button>' + (reb ? '<span>' + (off.length ? 'Облигаций <span class="num">' + pc1(pc(c.bond)) + ' → <b>' + pc1(aft) + '</b></span>' : 'Подсказка, а не совет купить') + '</span>'
                : (one ? '<button type="button" class="ln" data-act="open" data-v="' + esc(one.id) + '">Открыть портфель</button>' : '') + (c.cash > 0 ? '<span><i class="csh"></i>Деньги ' + mon(rub(c.cash)) + '</span>' : '')) + '</div></div>');
    }
    // «Избранное»: метка терминала, цена и сколько до стопа и тейка
    function paintFav(el) {
        var m = marks(), ov = PF.pftOv, why = ov.why(), ord = why ? null : ov.orders(), F = m.list(), cnt = {};
        F.forEach(function (t) { var k = m.mark(t); if (k) cnt[k] = (cnt[k] || 0) + 1; });
        if (S.fav && !cnt[S.fav]) S.fav = '';
        var B = F.filter(isBond); if (B.length && PF.ensureBondQuotes) PF.ensureBondQuotes(B);
        var R = F.filter(function (t) { return !S.fav || m.mark(t) === S.fav; }).map(function (t) {
            var q = quote(t), o = (ord || []).filter(function (x) { return same(x.tk, t); }).map(function (x) { return { o: x, d: q.p > 0 ? (x.px / q.p - 1) * 100 : 999 }; }).sort(function (a, b) { return Math.abs(a.d) - Math.abs(b.d); });
            return { t: t, q: q, o: o, n: o[0] ? Math.abs(o[0].d) : 9999 };
        });
        // сверху те, у кого ближе всего до заявки; остальные в порядке списка
        R.forEach(function (r, i) { r.i = i; });
        R.sort(function (a, b) { return a.n - b.n || a.i - b.i; });
        function P(v) { return v.toLocaleString('ru-RU', { maximumFractionDigits: v < 1 ? 5 : v < 1000 ? 2 : 0 }); }
        function lvl(x, n) { return x ? '<span><b class="num">' + P(x.o.px) + '</b><small class="num ' + (Math.abs(x.d) < 3 ? 'nr' : '') + '" title="Столько осталось до ' + n + '">' + (x.d === 999 ? '—' : pct(x.d)) + '</small></span>' : '<span class="no" title="Не стоит">нет</span>'; }
        var off = PF.visibleItems().map(plan).filter(function (x) { return x.ops.length; }).length;
        set(el, '<div class="in"><div class="hd"><h2>Избранное</h2>' + vsw(off) + '</div>' +
            (Object.keys(cnt).length ? '<div class="cls s" role="group" aria-label="Метка"><button type="button" data-set="fav" data-v="" aria-pressed="' + !S.fav + '">Все</button>' + m.kinds.filter(function (k) { return cnt[k]; }).map(function (k) { return '<button type="button" data-set="fav" data-v="' + k + '" aria-pressed="' + (S.fav === k) + '" class="c" style="--c:' + MC[k] + '">' + esc(m.name(k)) + '</button>'; }).join('') + '</div>' : '<div style="height:12px"></div>') +
            (!F.length ? msg('Избранного пока нет', 'Нажмите звезду на графике бумаги, и она появится здесь вместе со стопом и тейком.')
                : '<div class="fr h"><span>Бумага</span><span>Цена</span><span>Стоп</span><span>Тейк</span></div><div class="list">' + R.map(function (r) {
                    function g(k) { return r.o.filter(function (x) { return x.o.k === k; })[0]; }
                    var b = g('lim');
                    return '<button type="button" class="fr" data-tk="' + esc(r.t) + '"><span>' + tkr(r.t) + '</span><span><b class="num">' + (r.q.p > 0 ? P(r.q.p) : '—') + '</b><small class="num ' + (r.q.chg == null ? '' : cl(r.q.chg)) + '">' + (r.q.chg == null ? '' : pct(r.q.chg)) + '</small></span>' +
                        (!ord ? '<span class="bu no">' + (why ? '—' : 'загружаем') + '</span>' : b && !g('sl') && !g('tp') ? '<span class="bu"><b>' + (b.o.buy ? 'купить' : 'продать') + ' по <span class="num">' + P(b.o.px) + '</span></b><small class="' + (Math.abs(b.d) < 3 ? 'nr' : '') + '">' + (b.d === 999 ? '' : 'осталось <span class="num">' + pc1(b.d) + '</span>') + '</small></span>'
                            : r.o.length ? lvl(g('sl'), 'стопа') + lvl(g('tp'), 'тейка') : '<span class="bu no">' + (ord.part ? 'загружаем' : 'заявок нет') + '</span>') + '</button>';
                }).join('') + '</div>') +
            '<div class="ft"><button type="button" class="ln more" data-full="1" hidden></button><button type="button" class="ln" data-act="find">Добавить бумагу</button>' + (why ? '<button type="button" class="ln" data-act="term" title="Стопы и тейки видны, когда подключён брокер">' + WHY[why][1] + '</button>' : '<span class="hint">% до цены заявки</span>') + '</div></div>');
    }
    // бумаги, которые не влезли целиком, прячем и считаем
    function fit() {
        if (wide()) { W.comp(); return; }
        var l = N.comp.querySelector('.list'), m = N.comp.querySelector('.more'), fx = N.comp.querySelector('.facts');
        if (!l || !m) return;
        var k = Array.prototype.slice.call(l.children), hidN = 0;
        k.forEach(function (x) { x.style.display = ''; });
        if (fx) fx.hidden = true;
        m.hidden = false; m.textContent = 'Ещё 10';
        if (!full) {
            var used = 0, room = desk() ? l.clientHeight : 860, cut = false;
            k.forEach(function (x, i) {
                var h = x.offsetHeight, head = /^(pg|gr)$/.test(x.className);
                if (cut || used + h + (head && k[i + 1] ? k[i + 1].offsetHeight : 0) > room + 1) { cut = true; x.style.display = 'none'; if (!head && x.className !== 'pn') hidN++; } else used += h;
            });
            if (fx && desk() && room - used > 125 && S.view === 'pap') fx.hidden = false;
        }
        m.hidden = !(hidN || full);
        m.textContent = full ? 'Свернуть' : 'Ещё ' + pl(hidN, 'бумага', 'бумаги', 'бумаг');
        markOn();
    }
    function markOn() { Array.prototype.forEach.call(N.comp.querySelectorAll('[data-tk]'), function (x) { x.classList.toggle('on', x.getAttribute('data-tk') === G.t); }); }

    // ---------- «Выплаты» ----------
    var KN = { coupon: 'купон', div: 'дивиденды', redeem: 'погашение' };
    // будущие выплаты выбранных портфелей; одинаковые из разных портфелей сложены
    function payList() {
        var ids = {}, need = false, m = {}, L = [];
        scoped().forEach(function (p) {
            ids[p.id] = 1;
            (p.holdings || []).forEach(function (h) { if (h.ticker && !((h.type === 'bond' ? fid(h.ticker) : h.ticker) in (h.type === 'bond' ? PF.coupSched : PF.divSched))) need = true; });
        });
        PF.collectUpcomingPayouts().forEach(function (e) {
            if (!ids[e.pfId]) return;
            var d = PF.dateToIso(e.date), k = d + e.kind + e.ticker;
            if (m[k]) m[k].s += e.amount; else L.push(m[k] = { d: d, t: e.ticker, n: e.name, k: e.kind, s: e.amount });
        });
        L.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : b.s - a.s; });
        return { L: L, wait: need && Date.now() - born < 20000 };
    }
    function paintPay() {
        var Q = payList(), L = Q.L;
        // погашение возвращает свои же деньги, в доход за год его не считаем
        var y = L.reduce(function (s, x) { return s + (x.k === 'redeem' ? 0 : x.s); }, 0);
        set(N.pay, '<div class="hd"><h2>Выплаты</h2>' + (PF.pfdLive() ? PF.pfdInChromeHtml('ov:pay') : '') + '</div>' + (L.length ? '<div class="body">' + L.slice(0, 4).map(function (x, i) {
            var t = Date.parse(x.d);
            return '<div class="pv ' + (i ? '' : 'now') + '" title="' + esc(x.n + ', ' + dm(t)) + '"><i><b>' + new Date(t).getUTCDate() + '</b>' + MN[new Date(t).getUTCMonth()] + '</i><span><b>' + esc(short(x.t)) + '</b><small>' + KN[x.k] + '</small></span>' + mon(rub(x.s)) + '</div>';
        }).join('') + '</div><div class="ft"><span>За год ' + mon(rub(y)) + '</span></div>'
            : Q.wait ? '<div class="body">' + new Array(5).join('<div class="sk" style="height:40px;margin:13px 20px"></div>') + '</div>'
            : '<div class="msg"><p>Ближайших выплат не нашлось. Купоны и дивиденды появятся здесь с точными датами.</p></div>'));
    }

    // ---------- нижняя панель ----------
    var RT = [['Ключевая', '#4453ef', IC.key], ['Вклады', '#12936a', IC.dep], ['Инфляция', '#d0622f', IC.inf], ['ОФЗ 10 лет', '#b07a0c', IC.ofz]];
    function paintDock() {
        // стрелок изменения тут нет: таблица ставок отдаёт только сегодняшнее значение
        set(N.dock.querySelector('.dk'), PF.rateTiles().map(function (r, i) {
            return '<div class="rt ' + (i % 3 ? 'x' : '') + '" style="--c:' + RT[i][1] + '" title="' + esc(r.l) + '"><span class="ic">' + I(RT[i][2]) + '</span><span><small>' + RT[i][0] + '</small><b>' + esc(String(r.v).replace('.', ',')) + '</b></span></div>';
        }).join(''));
    }

    // ================= ГРАФИК БУМАГИ НА МЕСТЕ БЛОКА =================
    // G.t — открытая бумага; G.c — {instr, src, chart} для общей загрузки свечей из
    // portfolios-chart.js; G.k — рублей в одной единице графика: облигации биржа ведёт в
    // процентах от номинала, а цены заявок и «вашу средней» мы держим в рублях
    var G = { t: '', seq: 0, chart: null, c: null, k: 1, px: 0, chg: null, meta: null, metaErr: '', fut: false, menu: '', T: null, big: false, cb: null, lines: '' };
    var ovN = 'ovxLvl';
    function kit() { return PF.pfcKit; }
    function openTv(t, q) {
        var first = !G.t;
        G.seq++;
        G.t = t; G.menu = ''; G.T = null; G.px = 0; G.chg = null; G.meta = null; G.metaErr = ''; G.fut = !!futOf(t);
        G.k = isBond(t) ? (PF.bondFace(t) || 1000) / 100 : 1;
        G.lines = '';
        node('stage').classList.add('tvon'); $('tv').hidden = false;
        tvHead(); ticket(); widePaint(); if (wide()) W.open(t); else if (on('comp')) markOn();
        chart(q);
        watch();
        if (first) focusIn('th', '[data-tv="close"]');
        if (!desk()) N.stage.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    function closeTv(quiet) {
        var t = G.t;
        G.seq++; G.t = ''; G.T = null; G.big = false; G.menu = '';
        if (TK) TK.hidden = true;
        N.stage.classList.remove('tvon'); $('tv').hidden = true;
        widePaint(); watch();
        if (quiet) return;
        if (wide()) W.close();
        paintTabs(); paintStage();
        if (on('comp')) { fit(); Array.prototype.some.call(N.comp.querySelectorAll('[data-tk]'), function (e) { if (e.getAttribute('data-tk') === t) { e.focus({ preventScroll: true }); return true; } }); }
    }
    function widePaint() {
        if (wide()) { W.size(); return; }
        var it = N.stage.closest('.pfd-item');
        if (it) it.classList.toggle('ovx-wide', !!(G.big && G.t));
    }
    function chart(q) {
        var my = G.seq, t = G.t, h = $('kc'), ov = PF.pftOv, con = ov && ov.why() !== 'none' && ov.why() !== 'lock';
        if (h.__msg) { h.innerHTML = ''; h.__msg = 0; G.chart = null; }
        // у брокера спрашиваем паспорт бумаги: из него шаг цены, лот и живые свечи
        var pass = con ? ov.meta(fid(t)).then(function (m) { return m; }, function (e) { if (my === G.seq) G.metaErr = (e && e.message) || 'Брокер не нашёл бумагу'; return null; }) : Promise.resolve(null);
        Promise.all([PF.pfcEngineReady(), pass]).then(function (r) {
            if (my !== G.seq) return;
            if (!r[0]) throw 0;
            G.meta = r[1];
            if (G.meta && /fut/i.test(G.meta.kind || '')) G.fut = true;
            if (!G.chart) build(h);
            G.c = { chart: G.chart, instr: { ticker: fid(t), uid: G.meta ? G.meta.uid : '' }, src: G.meta ? 'ti' : 'moex' };
            G.chart.setPeriod(kit().tfBy(S.tf).per);
            G.chart.setSymbol({ ticker: t, pricePrecision: decOf(), volumePrecision: 0 });
            inds();
            if (q) newT(q < 0 ? 'sell' : 'buy', Math.abs(q));
            tvHead(); ticket();
            tickPx();
        }).catch(function () {
            if (my !== G.seq) return;
            h.innerHTML = msg('График не загрузился', 'Проверьте соединение и попробуйте ещё раз.', '<button type="button" class="go" data-tv="retry">Повторить</button>'); h.__msg = 1;
        });
    }
    function decOf() {
        if (G.k !== 1) return 2;
        var s = G.meta && G.meta.minInc, p = priceOf(G.t).p;
        if (s > 0) { var x = String(+s.toFixed(8)); if (/e-/.test(x)) return 6; return x.indexOf('.') < 0 ? 0 : Math.min(6, x.split('.')[1].length); }
        return p && p < 1 ? 5 : p && p < 10 ? 3 : 2;
    }
    function build(h) {
        var K = window.klinecharts;
        if (!build.reg) {
            build.reg = 1;
            paints(K);
            // уровень с подписью: пунктир у заявок, сплошная у вашей средней
            K.registerOverlay({ name: ovN, totalStep: 2, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
                // цена средней на шкале; рядом с последней ценой её не пишем, там она налезла бы
                createYAxisFigures: function (x) {
                    var e = x.overlay.extendData, c = x.coordinates[0], b = x.bounding, d = dark();
                    if (!wide() || !e.solid || !c || c.y < 8 || c.y > b.height - 8 || Math.abs(x.yAxis.convertToPixel(priceOf(G.t).p / G.k) - c.y) < 22) return [];
                    return [{ type: 'text', ignoreEvent: true, attrs: { x: 0, y: c.y, text: axis(e.v.toFixed(decOf())), baseline: 'middle', align: 'left' }, styles: { style: 'stroke_fill', color: d ? '#e8eef7' : '#1b2433', backgroundColor: d ? '#243048' : '#ffffff', borderColor: d ? '#3c4a66' : '#d5d9e6', borderSize: 1, borderStyle: 'solid', borderRadius: 9, size: 12, weight: '600', family: 'Inter, sans-serif', paddingLeft: 5, paddingRight: 5, paddingTop: 4, paddingBottom: 4 } }];
                },
                createPointFigures: function (x) {
                    var e = x.overlay.extendData, c = x.coordinates[0], b = x.bounding;
                    if (!c || c.y < 0 || c.y > b.height) return [];
                    // на полной странице средняя тише: тонкая линия, над ней подпись
                    if (e.solid && wide()) return [{ type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x: 0, y: c.y }, { x: b.width, y: c.y }] }, styles: { style: 'solid', color: dark() ? 'rgba(148,163,184,.55)' : 'rgba(93,107,128,.5)', size: 1 } },
                        { type: 'text', ignoreEvent: true, attrs: { x: b.width - 6, y: c.y - 4, text: e.t, baseline: 'bottom', align: 'right' }, styles: { color: dark() ? '#a9b6c9' : '#5d6b80', backgroundColor: 'rgba(0,0,0,0)', size: 12, weight: '500', family: 'Inter, sans-serif', paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0 } }];
                    return [{ type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x: 0, y: c.y }, { x: b.width, y: c.y }] }, styles: { style: e.solid ? 'solid' : 'dashed', color: e.c, size: 1 } },
                        { type: 'text', ignoreEvent: true, attrs: { x: e.solid ? b.width - 6 : 6, y: Math.max(11, Math.min(b.height - 11, c.y)), text: e.t, baseline: 'middle', align: e.solid ? 'right' : 'left' },
                            styles: { color: '#fff', backgroundColor: e.c, size: 11, family: 'Inter, sans-serif', paddingLeft: 6, paddingRight: 6, paddingTop: 3, paddingBottom: 3, borderRadius: wide() ? 8 : 4 } }];
                } });
        }
        var ch = G.chart = K.init(h, { locale: 'ru-RU', timezone: 'Europe/Moscow', styles: skin() });
        PF.pfcZoomFix(ch);
        // свои уровни не дальше 15% от цены всегда в кадре
        ch.overrideYAxis({ paneId: 'candle_pane', createTicks: function (o) {
            // деление шкалы под плашкой цены или средней не рисуем
            if (!wide()) return o.defaultTicks;
            var g = o.range, H = o.bounding.height, h = heldOf(G.t), P = [priceOf(G.t).p / G.k].concat(h ? [h.a / G.k] : []).map(function (v) { return (1 - (v - g.from) / (g.to - g.from)) * H; });
            return o.defaultTicks.filter(function (t) { return P.every(function (y) { return Math.abs(y - t.coord) > 16; }); });
        }, createRange: function (r) {
            var d = r.defaultRange, L = ch.getDataList(), c = L.length ? L[L.length - 1].close : 0, V = levels().map(function (l) { return l.v; }).filter(function (v) { return c && Math.abs(v / c - 1) < .15; });
            if (!V.length) return d;
            var f = Math.min.apply(0, [d.realFrom].concat(V)), t = Math.max.apply(0, [d.realTo].concat(V));
            return { from: f, to: t, range: t - f, realFrom: f, realTo: t, realRange: t - f, displayFrom: f, displayTo: t, displayRange: t - f };
        } });
        // дату у самого края, которая не влезет целиком, не пишем
        ch.overrideXAxis({ createTicks: function (o) { var w = o.bounding.width; return wide() ? o.defaultTicks.filter(function (t) { return t.coord > 24 && t.coord < w - 24; }) : o.defaultTicks; } });
        ch.setThousandsSeparator({ sign: NB, format: axis });
        ch.setFormatter({ formatDate: function (o) {
            var d = new Date(o.timestamp + 3 * 36e5), hr = S.tf === '1h' ? PF.pad2(d.getUTCHours()) + ':00' : '';
            if (o.type === 'xAxis') return hr ? d.getUTCDate() + ' ' + MS[d.getUTCMonth()] + ' ' + hr : S.tf === '1M' ? MN[d.getUTCMonth()] + ' ' + d.getUTCFullYear() : d.getUTCDate() + ' ' + MS[d.getUTCMonth()];
            return d.getUTCDate() + ' ' + MS[d.getUTCMonth()] + ' ' + d.getUTCFullYear() + (hr ? ', ' + hr : '');
        } });
        // про направления догрузки — см. makeLoader в portfolios-chart.js:
        // 'forward' — это история ВЛЕВО, вправо от «сейчас» свечей нет
        ch.setDataLoader({
            getBars: function (p) {
                var my = G.seq + S.tf, c = G.c, tf = kit().tfBy(S.tf), len = ch.getDataList().length;
                function none() { p.callback([], { forward: false, backward: false }); }
                if (!c || p.type === 'backward' || (p.type === 'forward' && len >= 3000)) return none();
                kit().loadBack(c, tf, p.type === 'forward' && p.timestamp ? p.timestamp : Date.now(), p.type === 'init' ? 220 : 90).then(function (rows) {
                    if (my !== G.seq + S.tf) return;
                    if (p.type === 'forward') { var h0 = {}; ch.getDataList().forEach(function (r) { h0[r.timestamp] = 1; }); rows = rows.filter(function (r) { return r.timestamp < p.timestamp && !h0[r.timestamp]; }); }
                    p.callback(rows, { forward: rows.length > 0, backward: false });
                    if (p.type === 'init') {
                        G.empty = !rows.length;
                        fromBars(rows); G.lines = ''; lines(); tvHead();
                    }
                }, function () { if (my !== G.seq + S.tf) return; none(); if (p.type === 'init') { G.empty = true; tvHead(); } });
            },
            subscribeBar: function (p) { G.cb = p.callback; }, unsubscribeBar: function () { G.cb = null; }
        });
        ch.subscribeAction('onCandleBarClick', function (d) {
            var v = d && (d.close || (d.data && d.data.current && d.data.current.close));
            if (v && G.T && G.T.k !== 'mkt' && !G.T.step) { G.T.p = snap(v * G.k); ticket(); }
        });
        new ResizeObserver(function () { if (G.t && h.clientHeight) { ch.resize(); panes(); } }).observe(h);
    }
    // число на шкале: разряды через пробел, на полной странице дробь через запятую
    function axis(v) { var x = String(v).split('.'); return x[0].replace(/\B(?=(\d{3})+$)/g, NB) + (x[1] ? (wide() ? ',' : '.') + x[1] : ''); }
    // ---------- вид свечей на полной странице ----------
    // Масштаб и оси считает движок, свечи и объёмы рисуем сами: скруглённые, под ними мягкая
    // заливка, как на графике капитала. Имена свои (ovx…): общие правки задели бы терминал
    function hues() {
        return dark() ? { u: '#2fbf8c', d: '#f0665c', vu: 'rgba(47,191,140,.36)', vd: 'rgba(240,102,92,.36)', p: '#858eff', w: ['rgba(133,142,255,.2)', 'rgba(133,142,255,0)'] }
            : { u: '#17966a', d: '#d6453d', vu: 'rgba(23,150,106,.34)', vd: 'rgba(214,69,61,.32)', p: '#5661ee', w: ['rgba(86,97,238,.17)', 'rgba(86,97,238,0)'] };
    }
    function box(c, x, y, w, h, r) { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); c.fill(); }
    function eachBar(ch, ax, f) {
        var L = ch.getDataList(), v = ch.getVisibleRange(), w = Math.max(1, Math.round(ch.getBarSpace().bar * .64)), i;
        for (i = Math.max(0, v.realFrom); i < Math.min(L.length, v.realTo); i++) f(L[i], Math.round(ax.convertToPixel(i)), w);
    }
    function paints(K) {
        K.registerIndicator({ name: 'ovxSKIN', shortName: '', figures: [], calc: function (l) { return l.map(function () { return {}; }); },
            createTooltipDataSource: function () { return { name: '', calcParamsText: '', legends: [], features: [] }; },
            draw: function (o) {
                var c = o.ctx, Y = function (v) { return o.yAxis.convertToPixel(v); }, C = hues(), P = [], H = o.bounding.height, g, i;
                c.save();
                eachBar(o.chart, o.xAxis, function (k, x) { P.push([x, Y(k.close)]); });
                if (P.length > 1) {
                    g = c.createLinearGradient(0, Math.min.apply(0, P.map(function (p) { return p[1]; })), 0, H);
                    g.addColorStop(0, C.w[0]); g.addColorStop(1, C.w[1]);
                    c.fillStyle = g; c.beginPath(); c.moveTo(P[0][0], H); c.lineTo(P[0][0], P[0][1]);
                    for (i = 1; i < P.length; i++) { var a = P[i - 1], b = P[i], m = (a[0] + b[0]) / 2; c.bezierCurveTo(m, a[1], m, b[1], b[0], b[1]); }
                    c.lineTo(P[P.length - 1][0], H); c.closePath(); c.fill();
                }
                eachBar(o.chart, o.xAxis, function (k, x, w) {
                    var t = Y(Math.max(k.open, k.close)), h = Math.max(1.5, Y(Math.min(k.open, k.close)) - t);
                    c.fillStyle = k.close >= k.open ? C.u : C.d;
                    box(c, x - .6, Y(k.high), 1.2, Math.max(1, Y(k.low) - Y(k.high)), .6);
                    box(c, x - w / 2, t, w, h, Math.min(2.5, w / 2, h / 2));
                });
                c.restore();
                return true;
            } });
        K.registerIndicator({ name: 'ovxVOL', shortName: 'Объём', series: 'volume', calcParams: [], shouldFormatBigNumber: true, precision: 0, minValue: 0, figures: [{ key: 'volume', title: '', type: 'bar', baseValue: 0 }],
            calc: function (l) { return l.map(function (k) { return { volume: k.volume }; }); },
            createTooltipDataSource: function (o) { var r = o.indicator.result[o.crosshair.dataIndex], v = r && r.volume; return { name: 'Объём', calcParamsText: '', legends: v == null ? [] : [{ title: '', value: v >= 1e6 ? String(+(v / 1e6).toFixed(1)).replace('.', ',') + NB + 'млн' : v >= 1e3 ? Math.round(v / 1e3) + NB + 'тыс' : String(v) }], features: [] }; },
            draw: function (o) {
                var c = o.ctx, C = hues(), z = o.yAxis.convertToPixel(0);
                c.save();
                eachBar(o.chart, o.xAxis, function (k, x, w) { var y = o.yAxis.convertToPixel(k.volume), r = Math.min(3, w / 2); c.fillStyle = k.close >= k.open ? C.vu : C.vd; box(c, x - w / 2, y, w, Math.max(1, z - y), [r, r, 0, 0]); });
                c.restore();
                return true;
            } });
    }
    function skinW() {
        var d = dark(), x = d ? '#94a3b8' : '#5d6b80', g = d ? 'rgba(255,255,255,.055)' : 'rgba(24,38,60,.07)', o = 'rgba(0,0,0,0)', C = hues(), no = { show: false };
        // размер шрифта только целый: на дробном движок перестаёт рисовать перекрестие
        var f = { family: 'Inter, sans-serif', size: 12, weight: '500' }, tg = Object.assign({}, f, { borderRadius: 9, paddingLeft: 7, paddingRight: 7, paddingTop: 4, paddingBottom: 4 });
        var hl = { color: x, textFamily: f.family, textSize: 11 }, bar = {}, T = { color: x, family: f.family, size: 12, weight: '500' };
        var xb = { line: { color: x, style: 'dashed', dashedValue: [2, 4] }, text: Object.assign({}, tg, { color: d ? '#0f172a' : '#fff', backgroundColor: d ? '#e8eef7' : '#101827', borderColor: o }) };
        ['up', 'down', 'noChange'].forEach(function (k) { bar[k + 'Color'] = bar[k + 'BorderColor'] = bar[k + 'WickColor'] = o; });
        return { grid: { horizontal: { show: true, color: g, style: 'solid', size: 1 }, vertical: no },
            candle: { bar: bar, priceMark: { high: hl, low: hl, last: { upColor: C.p, downColor: C.p, noChangeColor: C.p, line: { style: 'dashed', dashedValue: [2, 4], size: 1 }, text: Object.assign({}, tg, { color: d ? '#0f172a' : '#fff', weight: '600', paddingLeft: 5, paddingRight: 5 }) } },
                tooltip: { showRule: 'follow_cross', title: no, legend: Object.assign({}, T, { template: [['Дата', 'time'], ['Откр', 'open'], ['Макс', 'high'], ['Мин', 'low'], ['Закр', 'close']].map(function (k) { return { title: k[0] + ' ', value: '{' + k[1] + '}' }; }) }) } },
            indicator: { tooltip: { showRule: 'follow_cross', title: T, legend: T }, lastValueMark: no,
                lines: ['#0c94a8', '#bf7a1f', '#5661ee', '#8a93b8', '#c2557a'].map(function (k) { return { color: k, size: 1.5, style: 'solid', smooth: false, dashedValue: [2, 2] }; }) },
            xAxis: { axisLine: no, tickLine: no, tickText: T }, yAxis: { axisLine: no, tickLine: no, tickText: T }, separator: { size: 1, color: g }, crosshair: { horizontal: xb, vertical: xb } };
    }
    function skin() {
        if (wide()) return skinW();
        var s = kit().styles(), f = { family: 'JetBrains Mono, monospace', size: 11 };
        s.candle.priceMark.last.text = { color: '#fff', family: f.family, size: 11 };
        s.candle.tooltip = { showRule: 'follow_cross', title: { show: false }, legend: Object.assign({}, s.candle.tooltip.legend, f) };
        s.indicator.tooltip = { showRule: 'follow_cross', title: Object.assign({}, s.candle.tooltip.legend), legend: Object.assign({}, s.candle.tooltip.legend) };
        [s.xAxis, s.yAxis].forEach(function (a) { Object.assign(a.tickText, f); });
        [s.crosshair.horizontal, s.crosshair.vertical].forEach(function (a) { Object.assign(a.text, f); });
        return s;
    }
    // цена и изменение за день из дневных свечей, пока нет ничего свежее
    function fromBars(rows) {
        var n = rows.length; if (!n) return;
        if (!quote(G.t).p || G.meta) G.px = G.px || rows[n - 1].close * G.k;
        if (S.tf === '1d' && n > 1 && quote(G.t).chg == null) G.chg = (rows[n - 1].close / rows[n - 2].close - 1) * 100;
    }
    function isOver(n) { return kit().IND_OVER.some(function (x) { return x.n === n; }); }
    function inds() {
        var have = G.chart.getIndicators() || [];
        var w = wide(), want = S.inds.map(function (n) { return n === 'VOL' && w ? 'ovxVOL' : n; }).concat(w ? ['ovxSKIN'] : []);
        // окно растянули или сузили: у полной страницы свой вид графика
        if (G.fine !== w) { if (G.fine != null) G.chart.setStyles(skin()); G.fine = w; G.lines = ''; if (w) G.chart.setFormatter({ formatBigNumber: function (v) { var n = +v; return Math.abs(n) >= 1e6 ? String(+(n / 1e6).toFixed(1)).replace('.', ',') + NB + 'млн' : Math.abs(n) >= 1e3 ? Math.round(n / 1e3) + NB + 'тыс' : String(v); } }); }
        have.forEach(function (i) { if (want.indexOf(i.name) < 0) G.chart.removeIndicator({ paneId: i.paneId, name: i.name }); });
        want.forEach(function (n) {
            if (have.some(function (i) { return i.name === n; })) return;
            var m = { name: n };
            if (n === 'VOL') m.calcParams = [];
            if (/RSI|KDJ|CCI|WR/.test(n)) m.precision = 0;
            if (isOver(n) || n === 'ovxSKIN') m.paneId = 'candle_pane';
            try { G.chart.createIndicator(m, true); } catch (e) {}
        });
        panes();
    }
    // высоты панелей только целые: на дробных движок перестаёт перерисовывать ось
    function panes() {
        var P = (G.chart.getPaneOptions() || []).filter(function (p) { return !/candle_pane|x_axis_pane/.test(p.id); }), h = $('kc').clientHeight;
        P.forEach(function (p) { G.chart.setPaneOptions({ id: p.id, height: Math.round(Math.max(34, Math.min(h * .18, h * .45 / P.length))), minHeight: 28 }); });
    }
    function myOrders() {
        var o = PF.pftOv && !PF.pftOv.why() ? PF.pftOv.orders() : null;
        return (o || []).filter(function (x) { return G.meta ? x.uid === G.meta.uid : same(x.tk, G.t); });
    }
    function ordName(o) { return o.k === 'lim' ? (o.buy ? 'покупка' : 'продажа') : o.k === 'sl' ? 'стоп' : 'тейк'; }
    function levels() {
        if (!G.t) return [];
        var L = myOrders().map(function (o) { return { v: o.px / G.k, t: ordName(o) + ' ' + f0(o.q), c: o.k === 'sl' || (o.k === 'lim' && !o.buy) ? '#c2410c' : '#0f7a47' }; }), h = heldOf(G.t);
        if (h) L.push({ v: h.a / G.k, t: 'ваша средняя', c: '#4453ef', solid: 1 });
        return L;
    }
    function lines() {
        if (!G.t) return;
        var O = myOrders(), el = $('ol');
        el.hidden = !O.length;
        set(el, O.map(function (o) {
            var t = ordName(o) + ' ' + fp(o.px, G.t);
            return '<span class="' + (o.k === 'sl' || (o.k === 'lim' && !o.buy) ? 'neg' : 'pos') + '">' + ordName(o) + ' <b class="num" data-money="off">' + fp(o.px, G.t) + '</b><i class="num">' + f0(o.q) + NB + unit() + '</i><button type="button" data-x="' + esc(o.id) + '" title="Снять заявку" aria-label="Снять: ' + esc(t) + '">' + I(IC.x) + '</button></span>';
        }).join(''));
        if (!G.chart || !G.chart.getDataList().length) return;
        var L = levels(), key = JSON.stringify(L);
        if (key === G.lines) return;
        G.lines = key;
        G.chart.removeOverlay({ name: ovN });
        L.forEach(function (l) { G.chart.createOverlay({ name: ovN, lock: true, points: [{ value: l.v }], extendData: l }); });
    }
    function unit() { return G.fut ? 'контр.' : 'шт'; }
    function tvHead() {
        if (!G.t) return;
        var t = G.t, h = heldOf(t), f = futOf(t), p = priceOf(t), K = kit(), m = marks(), fav = m && m.list().some(function (x) { return same(x, t); });
        set($('th'), '<button type="button" class="ibt" data-tv="close" title="Вернуться к обзору, Esc" aria-label="Вернуться к обзору">' + I(IC.back) + '</button>' +
            '<div class="nm"><b>' + esc(nameOf(t)) + '</b><span><span class="num">' + esc(short(t)) + '</span>' + (h ? ' · у вас <span data-money>' + f0(h.q) + ' шт</span>' : f ? ' · у вас ' + (f.q < 0 ? 'шорт ' : '') + f0(f.q) + ' контр.' : '') + '</span></div>' +
            '<div class="px"><b class="num" data-money="off">' + (p.p > 0 ? fp(p.p, t) : '—') + '</b><span class="num ' + (p.chg == null ? '' : cl(p.chg)) + '">' + (p.chg == null ? '' : pct(p.chg, Math.abs(p.chg) < .1 && p.chg ? 2 : 1)) + '</span></div>' +
            (m ? '<button type="button" class="star" data-tv="star" aria-pressed="' + !!fav + '" title="Избранное" aria-label="В избранное">' + I(IC.star) + '</button>' : '') +
            '<button type="button" class="ibt big" data-tv="wide" title="' + (G.big ? 'Свернуть' : 'Развернуть') + '" aria-label="' + (G.big ? 'Свернуть график' : 'Развернуть график') + '">' + I(G.big ? IC.small : IC.big) + '</button>' +
            (G.T && wide() ? '' : G.T ? '<button type="button" class="bs2 off" data-tv="noT">Закрыть заявку</button>'
                : (wide() ? '' : '<button type="button" class="bs2 term" data-act="term" title="Открыть ' + esc(short(t)) + ' в терминале" aria-label="Открыть в терминале">' + I(IC.cand) + '<span>Терминал</span></button>') + '<button type="button" class="bs2 buy" data-tv="buy">Купить</button><button type="button" class="bs2 sell" data-tv="sell">Продать</button>'));
        function menu(L, d) { return L.map(function (x) { var o = S.inds.indexOf(x.n) >= 0; return '<button type="button" data-' + d + '="' + x.n + '"' + (d === 'ind' ? ' aria-pressed="' + o + '"' : '') + '>' + x.t + (d === 'ind' && o ? K.IC_CHECK : '') + '</button>'; }).join(''); }
        set($('tb'), '<div class="seg" role="group" aria-label="Интервал свечи">' + ['1h', '1d', '1w', '1M'].map(function (k) { return '<button type="button" data-tf="' + k + '" aria-pressed="' + (S.tf === k) + '">' + K.tfBy(k).lab + '</button>'; }).join('') + '</div>' +
            (G.empty ? '<span class="nd">Свечей за этот срок нет</span>' : '') +
            '<div class="r"><button type="button" class="mb ' + (S.inds.length ? 'has' : '') + '" data-tv="ind" aria-expanded="' + (G.menu === 'ind') + '">' + K.IC_IND + '<span class="w">Индикаторы</span>' + (S.inds.length ? '<i>' + S.inds.length + '</i>' : '') + '</button><button type="button" class="mb" data-tv="draw" title="Рисовать" aria-label="Рисовать" aria-expanded="' + (G.menu === 'draw') + '">' + K.IC_DRAW + '<span>Рисовать</span></button></div>' +
            (G.menu === 'ind' ? '<div class="tm">' + menu(K.IND_OVER.concat(K.IND_PANE), 'ind') + '</div>' : G.menu === 'draw' ? '<div class="tm">' + menu(K.DRAW, 'draw') + '<button type="button" data-draw="">Убрать построения</button></div>' : ''));
    }

    // ---------- живые цены и заявки ----------
    function shown() { return wide() ? N.wide.offsetWidth > 0 : on('stage') && N.stage.offsetWidth > 0 || on('comp') && N.comp.offsetWidth > 0; }
    function watch() {
        if (!PF.pftOv) return;
        PF.pftOv.watch(shown() && (G.t || S.view === 'fav') && !document.hidden, function () {
            if (G.t) { lines(); tvHead(); }
            if (S.view === 'fav' && on('comp')) { if (wide()) W.comp(); else paintComp(); }
        });
    }
    function tickPx() {
        var ov = PF.pftOv, my = G.seq;
        if (!G.t || !G.meta || !ov || document.hidden || !shown()) return;
        ov.px(G.meta.uid, 4000).then(function (x) {
            if (my !== G.seq) return;
            G.px = x.v; tvHead();
            if (G.T && !G.T.step) tsum();
        }, function () {});
    }
    var tk0 = 0;
    setInterval(function () {
        if (!on('stage') && !on('comp')) return;
        watch();
        if (document.hidden || !shown()) return;
        tk0++;
        if (on('stage')) paintTabs();                                    // индекс МосБиржи живёт своим тактом
        if (on('comp') && Date.now() - born < 24000) PF.ovxLive();       // скелеты первых секунд сменяются итогом
        if ((S.mode === 'map' || !PF.store.items.length) && !G.t && tk0 % 20 === 0) paintStage();
        if (!G.t) return;
        if (tk0 % 2 === 0) tickPx();
        if (tk0 % 5 === 0 && G.cb && G.c && !G.empty) {                  // последняя свеча
            var my = G.seq + S.tf, tf = kit().tfBy(S.tf), now = Date.now(), f = now - Math.min(tf.chunk, S.tf === '1M' ? 62 * DAY : 14 * DAY);
            (G.c.src === 'moex' ? kit().moexCandles(G.c.instr.ticker, tf, f, now) : kit().tiCandles(G.c.instr.uid, tf, f, now)).then(function (r) {
                if (my !== G.seq + S.tf || !G.cb || !r.length) return;
                G.cb(r[r.length - 1]);
                if (!G.meta && !quote(G.t).p) { G.px = r[r.length - 1].close * G.k; tvHead(); }
            }, function () {});
        }
    }, 3000);
    document.addEventListener('visibilitychange', watch);

    // ================= ЗАЯВКА =================
    // Почему торговать отсюда нельзя: [что случилось, что сделать]
    var WHY = { none: ['Брокер не подключён. Подключите счёт Т-Инвестиций, и заявки можно будет ставить прямо с графика.', 'Подключить брокера'],
        lock: ['Счёт закрыт PIN-кодом. Откройте его в терминале, и форма заявки появится здесь.', 'Ввести PIN'],
        read: ['Токен подключён только для чтения. Для заявок нужен токен с правом торговли.', 'Сменить доступ'],
        off: ['Связь с брокером прервалась. Проверьте подключение в терминале.', 'Открыть терминал'] };
    var KT = [['lim', 'Лимит'], ['mkt', 'Рынок'], ['sl', 'Стоп'], ['tp', 'Тейк']];
    function lot() { return (G.meta && G.meta.lot) || 1; }
    function step() { return (G.meta && G.meta.minInc) || .01; }
    function snap(v) { var s = step(); return +(Math.round(v / s) * s).toFixed(6); }
    function newT(s, q) {
        var L = lot(), n = q ? Math.max(L, Math.round(q / L) * L) : L, p = priceOf(G.t).p;
        G.T = { s: s, k: 'lim', p: p ? snap(p) : '', q: n, sl: '', tp: '', step: 0, key: PF.pftOv.why() ? '' : PF.pftOv.key(), acc: PF.pftOv.why() ? '' : PF.pftOv.acc(), pos: null, err: '', big: '' };
        if (!PF.pftOv.why()) loadPos(G.T);
    }
    function loadPos(T) {
        PF.pftOv.pos().then(function (x) { T.pos = x; T.posErr = 0; if (G.T === T && !T.step) tsum(); }, function () { T.posErr = 1; if (G.T === T && !T.step) tsum(); });
    }
    function num(v) { return v === '' || v == null ? 0 : +v; }
    function chk() {
        var T = G.T, now = priceOf(G.t).p, p = T.k === 'mkt' ? now : num(T.p), b = T.s === 'buy', main = T.k === 'lim' || T.k === 'mkt', L = lot(), q = num(T.q), er = '';
        var sum = (p + (G.k !== 1 && G.meta ? +G.meta.aci || 0 : 0)) * q, have = T.pos && G.meta ? T.pos.secs[G.meta.uid] || 0 : 0, sl = num(T.sl), tp = num(T.tp);
        if (G.metaErr) er = G.metaErr;
        else if (!G.meta) er = 'Загружаем данные бумаги';
        else if (T.posErr) er = 'Брокер не ответил про остаток. Попробуйте чуть позже';
        else if (!T.pos) er = 'Проверяем остаток на счёте';
        else if (!(p > 0)) er = T.k === 'mkt' ? 'Нет текущей цены' : 'Укажите цену';
        else if (!(q >= 1) || q % 1) er = 'Укажите целое количество';
        else if (q % L) er = 'Лот этой бумаги ' + f0(L) + ' ' + unit() + ', укажите кратное количество';
        else if (!G.fut && !b && q > have) er = have ? 'На счёте только ' + f0(have) + ' шт' : 'На этом счёте такой бумаги нет';
        else if (!G.fut && b && main && sum > T.pos.money) er = 'Не хватает денег, свободно ' + rub(T.pos.money);
        else if (now > 0 && ((T.k === 'sl' && (b ? p <= now : p >= now)) || (T.k === 'tp' && (b ? p >= now : p <= now)))) er = 'Сработает сразу: цена уже за этим уровнем';
        else if (main && ((sl && (b ? sl >= p : sl <= p)) || (tp && (b ? tp <= p : tp >= p)))) er = b ? 'Стоп ставят ниже цены входа, тейк выше' : 'Стоп ставят выше цены входа, тейк ниже';
        return { p: p, sum: sum, er: er };
    }
    function big(c) { return !G.fut && c.sum >= PF.pftOv.limit(); }
    function ticket() {
        var el = $('tko'), T = G.T;
        el.hidden = !T;
        tvHead();
        if (!T) return;
        var ov = PF.pftOv, why = ov.why(), b = T.s === 'buy', main = T.k === 'lim' || T.k === 'mkt';
        var hd = wide() ? W.tkHead(T) : '';
        if (why) { set(el, (hd || '<h2>Заявка</h2>') + '<p>' + WHY[why][0] + '</p><button type="button" class="bs2 one" data-act="term">' + WHY[why][1] + '</button>'); return; }
        if (T.step) return confirm(el, T, b, main);
        set(el, hd + '<div class="sd" role="group" aria-label="Действие"><button type="button" data-ts="s" data-v="buy" aria-pressed="' + b + '">Купить</button><button type="button" data-ts="s" data-v="sell" aria-pressed="' + !b + '">Продать</button></div>' +
            '<div class="seg" role="group" aria-label="Тип заявки">' + KT.map(function (k) { return '<button type="button" data-ts="k" data-v="' + k[0] + '" aria-pressed="' + (T.k === k[0]) + '">' + k[1] + '</button>'; }).join('') + '</div>' +
            (T.k === 'mkt' ? '<div class="fl"><span>Цена</span><span class="num mk" data-money="off"></span></div>' : '<label class="fl"><span>Цена</span><input data-f="p" type="text" inputmode="decimal" autocomplete="off" value="' + String(T.p).replace('.', ',') + '"></label>') +
            '<div class="fl"><label for="ovxQ">Количество</label><input id="ovxQ" data-f="q" type="text" inputmode="numeric" autocomplete="off" value="' + T.q + '"><button type="button" data-tv="less" aria-label="Меньше">' + M + '</button><button type="button" data-tv="more" aria-label="Больше">+</button></div>' +
            (main && !G.fut ? '<div class="f2"><label class="fl"><span>Стоп</span><input data-f="sl" type="text" inputmode="decimal" autocomplete="off" placeholder="нет" value="' + String(T.sl).replace('.', ',') + '"></label><label class="fl"><span>Тейк</span><input data-f="tp" type="text" inputmode="decimal" autocomplete="off" placeholder="нет" value="' + String(T.tp).replace('.', ',') + '"></label></div>' : '') +
            '<div class="sm ac"><span>Счёт</span><b>' + esc(ov.accName()) + '</b></div>' +
            '<div class="su"></div><button type="button" class="bs2 one ' + T.s + '" data-tv="ask"></button>' + (wide() ? '<div class="p-af"></div>' : ''));
        tsum();
    }
    function tsum() {
        var T = G.T, su = TK && TK.querySelector('.su'), a = TK && TK.querySelector('[data-tv="ask"]');
        if (!T || !su || !a) return;
        var c = chk(), wait = /^(Загружаем|Проверяем)/.test(c.er);
        set(su, T.err ? '<div class="sm er" role="alert">' + esc(T.err) + '</div>' : c.er ? '<div class="sm ' + (wait ? '' : 'er') + '" role="status">' + esc(c.er) + '</div>' : G.fut ? '<div class="sm"><span>Обеспечение возьмёт брокер</span></div>' : '<div class="sm"><span>Сумма' + (G.k !== 1 ? ' с НКД' : '') + '</span>' + mon(rub(c.sum)) + '</div>');
        a.disabled = !!c.er || !!T.busy;
        set(a, T.busy ? 'Проверяем цену' : (T.s === 'buy' ? 'Купить ' : 'Продать ') + f0(num(T.q)) + ' ' + unit());
        if (wide()) W.tkAfter(T);
        var mk1 = TK.querySelector('.fl .mk'), p = priceOf(G.t).p;
        if (mk1) set(mk1, '≈ ' + (p > 0 ? fp(p, G.t) : '—'));
    }
    function confirm(el, T, b, main) {
        var ov = PF.pftOv, c = chk(), kn = T.k === 'lim' ? 'По цене ' + fp(num(T.p), G.t) : T.k === 'mkt' ? 'По рынку, около ' + fp(c.p, G.t) : (T.k === 'sl' ? 'Стоп на ' : 'Тейк на ') + fp(num(T.p), G.t);
        var R = [['Бумага', esc(nameOf(G.t))], ['Действие', (b ? 'Купить ' : 'Продать ') + f0(T.q) + ' ' + unit()], ['Тип', '<span data-money="off">' + kn + '</span>']];
        if (main && num(T.sl)) R.push(['Стоп после сделки', '<span data-money="off">' + fp(num(T.sl), G.t) + '</span>']);
        if (main && num(T.tp)) R.push(['Тейк после сделки', '<span data-money="off">' + fp(num(T.tp), G.t) + '</span>']);
        R.push(['Счёт', esc(ov.accName())]);
        if (!G.fut) R.push(['Сумма', '<span data-money>' + rub(c.sum) + '</span>']);
        var stopLost = T.lost && !main, B = big(c) && !T.lost;
        set(el, (wide() ? W.tkHead(T) : '<h2>' + (T.lost ? 'Ответ не пришёл' : 'Проверьте заявку') + '</h2>') + R.map(function (r) { return '<div class="sm"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>'; }).join('') +
            (T.err ? '<div class="sm er" role="alert">' + esc(T.err) + '</div>' : '') +
            (B ? '<label class="fl"><span>Введите сумму</span><input data-f="big" type="text" inputmode="numeric" autocomplete="off" placeholder="' + (hid() ? '' : f0(c.sum)) + '" value="' + esc(T.big) + '"></label>' : '') +
            (stopLost ? '' : '<button type="button" class="bs2 one ' + T.s + '" data-tv="send"' + (T.busy || (B && !bigOk(c)) ? ' disabled' : '') + '>' + (T.busy ? 'Отправляем' : T.lost ? 'Повторить без дубля' : 'Отправить заявку') + '</button>') +
            '<button type="button" class="ln" data-tv="' + (T.lost ? 'noT' : 'edit') + '"' + (T.busy ? ' disabled' : '') + '>' + (T.lost ? 'Закрыть' : 'Изменить') + '</button>');
    }
    function bigOk(c) { return G.T.big.replace(/\D/g, '') === String(Math.round(c.sum)); }
    // свежие цена и остаток перед каждым денежным шагом
    function freshen(T) {
        var ov = PF.pftOv, was = priceOf(G.t).p;
        return Promise.all([ov.px(G.meta.uid, 1000), ov.pos(3000)]).then(function (r) { G.px = r[0].v; T.pos = r[1]; T.posErr = 0; return was > 0 ? Math.abs(r[0].v / was - 1) : 0; });
    }
    function ask() {
        var T = G.T, my = G.seq;
        if (T.busy || chk().er) return;
        T.busy = 1; T.err = ''; tsum();
        freshen(T).then(function () {
            T.busy = 0;
            if (G.T !== T || my !== G.seq) return;
            if (chk().er) { tsum(); return; }
            T.seen = G.px; T.step = 1; T.big = ''; ticket();
            focusIn('tko', big(chk()) ? 'input' : '[data-tv="send"]');
        }, function () { T.busy = 0; if (G.T !== T) return; T.err = 'Брокер не ответил. Попробуйте ещё раз'; tsum(); });
    }
    function send() {
        var T = G.T, my = G.seq, c = chk();
        if (T.busy || (big(c) && !T.lost && !bigOk(c))) return;
        T.busy = 1; T.err = ''; ticket();
        function back(e) { T.busy = 0; T.err = e; if (G.T === T) ticket(); }
        // повтор после обрыва уходит с тем же ключом как есть: дубля брокер не создаст
        (T.lost ? Promise.resolve(0) : freshen(T)).then(function () {
            if (G.T !== T || my !== G.seq) { T.busy = 0; return; }
            var n = chk();
            if (!T.lost) {
                if (n.er) { T.step = 0; T.busy = 0; ticket(); return; }
                if (T.k === 'mkt' && Math.abs(G.px / T.seen - 1) > .005) { T.seen = G.px; T.big = ''; return back('Цена сдвинулась. Проверьте сумму и отправьте ещё раз'); }
            }
            return PF.pftOv.send({ uid: G.meta.uid, acc: T.acc, buy: T.s === 'buy', kind: T.k, lots: Math.round(T.q / lot()), px: T.k === 'mkt' ? 0 : num(T.p), sl: num(T.sl), tp: num(T.tp), key: T.key }).then(function (r) {
                T.busy = 0;
                if (!r.filled && !r.rejected) PF.toast(T.k === 'mkt' ? 'Заявка отправлена, ждём исполнения' : 'Заявка стоит. Снять её можно крестиком над графиком');
                if (G.T === T) { G.T = null; ticket(); lines(); if (!r.rejected) PF.ovi.sent(G.t); }
            });
        }).catch(function (e) {
            if (e && e.lost) { T.lost = 1; back(T.k === 'lim' || T.k === 'mkt' ? 'Связь оборвалась. Заявка могла дойти до биржи: повтор уйдёт с тем же номером и второй не создаст' : 'Связь оборвалась. Заявка могла встать: посмотрите список над графиком, прежде чем ставить ещё одну'); return; }
            // отказ окончательный: следующая попытка — новая заявка со своим ключом
            T.lost = 0; T.key = PF.pftOv.key();
            back((e && e.message) || 'Заявка не прошла. Деньги не списаны');
        });
    }
    function setTicket(f, raw) {
        var T = G.T, v = String(raw).replace(/\s/g, '').replace(',', '.');
        if (f === 'big') { T.big = raw; var s = TK.querySelector('[data-tv="send"]'); if (s) s.disabled = !!T.busy || !bigOk(chk()); return; }
        T[f] = v === '' ? '' : isFinite(+v) ? +v : NaN;
        T.err = ''; tsum();
    }

    // ================= СОБЫТИЯ =================
    function act(a, v) {
        var ps = scoped();
        if (a === 'fill' || a === 'goal') { if (a === 'goal' || ps.length) { var p = ps.filter(function (x) { return v ? x.id === v : x.targetBond == null; })[0] || ps[0]; if (p && PF.ovxBigOn && PF.ovxBigOn()) PF.ove.open(p.id); else if (PF.pfxWide()) window.pfxPortSettings(p.id); else window.pfToggleMenu(p.id); } }
        else if (a === 'open') window.pfxOpenPf(v);
        else if (a === 'rebal') { window.rbwPickPf(v); window.pfxGoTab('rebal'); }
        else if (a === 'find') window.pfGoTerminal();
        else if (a === 'hist') { askedCh = {}; ps.forEach(function (x) { delete PF.chartCache[x.id]; }); paintStage(); }
        else if (a === 'map') { mapErr = false; paintStage(); }
        else if (a === 'term') {
            if (PF.pftOv.why() || !G.t) window.pfxGoTab('trading');
            else { var t = fid(G.t), s = G.T ? G.T.s : 'buy'; PF.pftBuyTicker(t, s); }
        }
    }
    function tvAct(a) {
        var T = G.T;
        if (a === 'close') closeTv();
        else if (a === 'retry') chart();
        else if (a === 'wide') { G.big = !G.big; widePaint(); tvHead(); if (on('comp')) fit(); }
        else if (a === 'star' && wide()) W.star();
        else if (a === 'star') {
            var m = marks(), t0 = m.list().filter(function (x) { return same(x, G.t); })[0], on1 = m.toggle(t0 || fid(G.t));
            PF.toast(on1 ? 'Добавили в избранное' : 'Убрали из избранного'); tvHead(); if (on('comp')) paintComp();
        }
        else if (a === 'ind' || a === 'draw') { G.menu = G.menu === a ? '' : a; tvHead(); }
        else if (a === 'buy' || a === 'sell') { newT(a); ticket(); }
        else if (a === 'noT') { G.T = null; ticket(); }
        else if (!T) return;
        else if (a === 'less' || a === 'more') { var L = lot(); T.q = Math.max(L, (Math.floor((num(T.q) || 0) / L) + (a === 'more' ? 1 : -1)) * L); T.err = ''; $('tko').querySelector('[data-f="q"]').value = T.q; tsum(); }
        else if (a === 'ask') ask();
        else if (a === 'edit') { T.step = 0; T.err = ''; ticket(); }
        else if (a === 'send') send();
    }
    function setS(k, v) {
        S[k] = v; save();
        if (wide() && k !== 'per' && k !== 'map' && k !== 'mode') { W.setS(k); return; }
        if (k === 'scope' || k === 'view' || k === 'fav') { cls = ''; full = false; }
        if (k === 'scope') { paint(); if (G.t) { G.lines = ''; lines(); } }
        else if (k === 'mode') { paintTabs(); paintStage(); }
        else if (k === 'per' || k === 'map') paintStage();
        else { paintComp(); if (k === 'view') watch(); }
    }
    document.addEventListener('click', function (e) {
        var root = e.target.closest && e.target.closest('.ovx');
        if (G.menu && !(root && e.target.closest('.tb'))) { G.menu = ''; tvHead(); }
        if (!root || e.target.closest('#pfActBar,#pfxFab,.pfd-inchrome')) return;
        var pb = e.target.closest('[data-p]');
        if (pb) { W.act(pb.getAttribute('data-p'), pb.getAttribute('data-v') || '', pb); return; }
        var tk = e.target.closest('[data-tk]'), b = e.target.closest('button,[data-cls]');
        if (tk) { openTv(tk.getAttribute('data-tk'), +tk.getAttribute('data-q') || 0); return; }
        if (!b) return;
        var d = b.dataset, host = root;
        if (d.tv) return tvAct(d.tv);
        if (d.act) return act(d.act, d.v);
        if (d.tf) { S.tf = d.tf; save(); G.empty = false; tvHead(); if (G.chart && G.c) { G.lines = ''; G.chart.setPeriod(kit().tfBy(S.tf).per); } focusIn('tb', '[data-tf="' + d.tf + '"]'); return; }
        if (d.ind) { var i = S.inds.indexOf(d.ind); if (i < 0) S.inds.push(d.ind); else S.inds.splice(i, 1); save(); tvHead(); if (G.chart) inds(); return; }
        if (d.draw != null) {
            G.menu = ''; tvHead();
            if (!G.chart) return;
            if (d.draw) { G.chart.createOverlay({ name: d.draw, mode: 'weak_magnet' }); PF.toast('Отметьте точки на графике'); }
            else { G.chart.removeOverlay(); G.lines = ''; lines(); }
            return;
        }
        if (d.ts) {
            G.T[d.ts] = d.v; G.T.err = '';
            if (d.ts === 'k' && d.v !== 'mkt' && !num(G.T.p)) G.T.p = snap(priceOf(G.t).p);
            ticket(); focusIn('tko', '[data-ts="' + d.ts + '"][data-v="' + d.v + '"]'); return;
        }
        if (d.x) { var o = myOrders().filter(function (q) { return String(q.id) === d.x; })[0]; if (o) PF.pftOv.cancel(o); return; }
        if (d.full) { full = !full; paintComp(); return; }
        if (d.cls != null) { cls = d.cls; full = false; paintComp(); focusIn(N.comp, 'button[data-cls="' + d.cls + '"]'); return; }
        if (d.set) { setS(d.set, d.v); var f = d.set === 'chg' ? '.tg' : '[data-set="' + d.set + '"][data-v="' + d.v + '"]'; if (host.isConnected) focusIn(host, f); }
    });
    document.addEventListener('input', function (e) { var f = e.target.dataset && e.target.dataset.f; if (f && G.T && inOv(e.target)) setTicket(f, e.target.value); });
    // правку закончили — догоняем то, что пропустили, пока в поле печатали
    document.addEventListener('focusout', function (e) { if (e.target.tagName === 'INPUT' && inOv(e.target)) PF.ovxLive(); });
    document.addEventListener('keydown', function (e) {
        if (!on('stage') || !N.stage.offsetWidth) return;
        if (e.key === 'Escape' && G.t && !e.defaultPrevented && !document.querySelector('.pfc-ov,.pfsd-panel.open,[role="dialog"][aria-modal="true"]:not([hidden])')) {
            if (G.menu) { G.menu = ''; tvHead(); } else if (G.T) { if (!G.T.busy) { G.T = null; ticket(); } } else if (!(wide() && W.esc())) closeTv();
            e.preventDefault(); // одно нажатие закрывает что-то одно
            return;
        }
        if (e.key === 'Enter' && e.target.dataset && e.target.dataset.f && inOv(e.target)) { e.preventDefault(); if (G.T.step) send(); else ask(); return; }
        if (e.target.getAttribute && e.target.getAttribute('role') === 'tab' && N.stage.contains(e.target) && /Arrow(Left|Right)/.test(e.key)) {
            var m = Array.prototype.map.call($('tabs').querySelectorAll('[role=tab]'), function (x) { return x.getAttribute('data-v'); }), i = (m.indexOf(S.mode) + (e.key === 'ArrowRight' ? 1 : m.length - 1)) % m.length;
            setS('mode', m[i]); focusIn('tabs', '[data-v="' + m[i] + '"]');
        }
    });
    // бумага в «Составе» и её плитка на карте подсвечиваются вместе
    var hot = null;
    document.addEventListener('pointerover', function (e) {
        var x = e.target.closest && e.target.closest('.ovx [data-tk]'), t = x ? x.getAttribute('data-tk') : null;
        if (t === hot) return;
        hot = t;
        ['stage', 'comp', 'pay'].forEach(function (k) { if (on(k)) Array.prototype.forEach.call(N[k].querySelectorAll('[data-tk]'), function (q) { q.classList.toggle('hot', q.getAttribute('data-tk') === t); }); });
    });
    // тема и скрытие сумм меняют класс <body>: у графика свои краски, у SVG свои подписи
    var bc = '';
    new MutationObserver(function () {
        var c = dark() + '|' + hid();
        if (c === bc) return;
        bc = c;
        if (G.chart) G.chart.setStyles(skin());
        PF.ovxLive();
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    // высота строки «Состава» зависит от окна: сколько бумаг влезет, считаем заново
    var rz = 0;
    window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { if (wide()) W.size(true); else if (on('comp')) fit(); }, 120); });
    // граница полной страницы: по обе стороны разная разметка, вкладку собираем заново
    window.matchMedia('(min-width:1240px)').addEventListener('change', function () {
        cls = ''; full = false;
        // иначе перерисовка подождёт, пока в поле печатают, и разметка останется от другой ширины
        if (PF.ovxTyping()) document.activeElement.blur();
        if (window.sbPop.key) window.sbPop.close();
        if (N.stage && N.stage.isConnected || N.wide && N.wide.isConnected) { if (G.t) closeTv(true); PF.renderNoAnim(); }
    });
    // Портфель выбирают в колонке слева. Вернёт false, если «Обзор» у человека собран по-своему
    // и общего выбора портфеля на нём нет: тогда колонка открывает страницу портфеля
    PF.ovxHas = function () {
        var h = (PF.dashTab === 'overview' ? PF.dashCfg : PF.dashCfgFor('overview')) || {};
        return !!(h.on && h.hidden && (h.hidden['ov:stage'] === 0 || h.hidden['ov:comp'] === 0));
    };
    PF.ovxScope = function (id) {
        if (id !== 'all' && !PF.visibleItems().some(function (p) { return p.id === id; })) return false;
        if (!PF.ovxHas()) return false;
        // открыта настройка с несохранёнными правками: сначала спросим, потом перейдём
        if (PF.ove.on() && wide() && !PF.ove.leave(function () { PF.ovxScope(id); PF.renderNoAnim(); if (window.sbCtxSync) window.sbCtxSync(); })) return true;
        if (S.scope !== id) { PF.ovg.drop(); PF.ovi.close(); if (G.t) closeTv(true); S.scope = id; cls = ''; full = false; save(); }
        return true;
    };
    // что показывает полная страница, и чем она пользуется из этого файла
    PF.ovx = {
        S: S, G: G, N: N, I: I, IC: IC, MS: MS, MN: MN, MF: MF, MC: MC, KN: KN, M: M, NB: NB, DAY: DAY, WHY: WHY,
        cls: function (v) { if (v != null) cls = v; return cls; }, tk: function () { return TK; },
        use: function (w) { W = w; }, node: node, mk: mk, $: $, on: on, set: set, save: save, selOf: selOf, focusIn: focusIn, born: born,
        hid: hid, f0: f0, rub: rub, sg: sg, mon: mon, pct: pct, pc1: pc1, cl: cl, pl: pl, dm: dm, iso: iso, dark: dark, seg: seg, PER: PER, msg: msg,
        fid: fid, same: same, short: short, scoped: scoped, pick: pick, heldOf: heldOf, futOf: futOf, isBond: isBond, nameOf: nameOf, quote: quote, priceOf: priceOf, fp: fp,
        calc: calc, plan: plan, payList: payList, idxLive: idxLive, marks: marks, unit: unit, act: act, setS: setS,
        openTv: openTv, closeTv: closeTv, paintStage: paintStage, tvHead: tvHead, ticket: ticket, tsum: tsum, watch: watch, live: function () { PF.ovxLive(); }
    };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(PF.ovxLive);
})();
