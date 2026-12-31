// ======================================================================
// portfolios-overview-wide.js — полная страница «Обзора», от 1240px
// ----------------------------------------------------------------------
// Образец: dev/mockups/overview17-mockups.html. Правила оформления: dev/DESIGN.md.
//
// Слева одна большая карточка (капитал, доходность, карта рынка, выплаты), под ней три блока
// и строка новостей. Справа бумаги, ребаланс, избранное и новости. Нажали на бумагу: слева
// вместо графика капитала открылась её карточка, блоки говорят о ней. Заявка появляется
// справа и только по кнопке «Купить» или «Продать». Страница помещается в окно целиком.
//
// Состояние, графики, заявку и общие функции даёт portfolios-overview.js (PF.ovx), расчёты —
// portfolios-overview-calc.js (PF.ovc). Действия кнопок: data-p="имя" data-v="значение" → act().
// ======================================================================
(function () {
    'use strict';
    var PF = window.PF, X = PF.ovx, C = PF.ovc;
    var S = X.S, G = X.G, N = X.N, I = X.I, IC = X.IC, M = X.M, NB = X.NB, DAY = X.DAY, MN = X.MN, MF = X.MF;
    var esc = PF.esc, set = X.set, f0 = X.f0, rub = X.rub, sg = X.sg, pct = X.pct, pc1 = X.pc1, cl = X.cl, dm = X.dm, fid = X.fid, same = X.same, short = X.short;
    var RH = 52, KH = 36;                  // высота строки бумаги и заголовка группы
    var GN = { stk: 'Акции', bnd: 'Облигации', fut: 'Фьючерсы' };
    var TI = {
        eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>', no: '<path d="m4 4 16 16"/>',
        plus: '<path d="M12 5v14M5 12h14"/>', pen: '<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>', bin: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7"/>',
        to: '<path d="M5 12h14M13 6l6 6-6 6"/>', dn: '<path d="m7 10 5 5 5-5"/>'
    };
    var INFO = false;                      // вместо графика бумаги показаны подробности о ней
    var ED = null;                         // правят список избранного: { id, v }
    var CM = '', wasE = false;             // выбранный месяц выплат
    var abt = null;

    function m(t, c) { return '<span class="num ' + (c || '') + '" data-money>' + t + '</span>'; }
    function pub(t, c) { return '<span class="num ' + (c || '') + '" data-money="off">' + t + '</span>'; }
    function up1(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
    function pl(n, a, b, c) { return X.pl(n, a, b, c); }
    function empty() { return !PF.store.items.length; }
    function kd(r) { return r.b ? 'bnd' : 'stk'; }
    function per() { var k = PF.rbPeriod(); return { k: k, n: PF.rbPeriods[k][0], m: PF.rbPeriods[k][1] }; }
    // разница прибыли бывает меньше рубля: до сотни показываем десятые
    function rr(n) { return Math.abs(n) < 100 ? (n < 0 ? M : '+') + Math.abs(n).toFixed(1).replace('.0', '').replace('.', ',') + NB + '₽' : sg(n); }
    function d1(n) { return (n < 0 ? M : '') + Math.abs(n).toFixed(Math.abs(n) < 10 ? 2 : 1).replace('.', ',') + NB + '₽'; }
    function xp(d) { return d == null ? '' : pct(d, Math.abs(d) < .1 && d ? 2 : 1); }
    function day(t) { return new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(/\s?г\.$/, ''); }
    // дата выплаты: ближайшие называем словами
    function when(d) {
        var n = Math.round((Date.parse(d) - Date.parse(PF.todayStr())) / DAY);
        return n <= 0 ? 'сегодня' : n === 1 ? 'завтра' : dm(Date.parse(d)) + (n < 15 ? ', через ' + pl(n, 'день', 'дня', 'дней') : '');
    }

    // ---------- данные одного прохода ----------
    // Всё, что нужно странице, считаем один раз на перерисовку
    var D = null;
    function data() {
        if (D) return D;
        var ps = X.scoped(), a = X.calc(ps), d = { ps: ps, all: a, c: a, ops: {}, sw: [], own: C.own(ps), pay: X.payList() };
        if (X.cls() === 'fut' && !a.futs.length || X.cls() === 'csh' && !(a.cash > 0) || X.cls() === 'stk' && !a.stock || X.cls() === 'bnd' && !a.bond) X.cls('');
        var g = X.cls();
        if (g && g !== 'csh') d.c = X.calc(X.pick());
        d.tot = a.val + a.cash;
        d.X = ps.map(function (p) { return C.plan(X.plan(p), X.calc([p]).L); }).filter(function (x) { return !x.empty; });
        d.X.forEach(function (x) { x.ops.forEach(function (o) { var k = fid(o.t); d.ops[k] = (d.ops[k] || 0) + o.q; if (o.sw) d.sw.push(o); }); });
        D = d;
        setTimeout(function () { D = null; }, 0);
        return d;
    }
    function ownOf(d, t) { return d.own[fid(t)] || { r: null, pd: 0, y: 0, inv: 0, gain: 0, cap: 0 }; }
    function swOf(d, t) { return d.sw.filter(function (o) { return same(o.t, t); })[0]; }
    function verb(q, u) { return (q < 0 ? 'продать ' : 'докупить ') + f0(q) + NB + (u || 'шт'); }

    // ---------- каркас ----------
    var blk, nln;
    function make() {
        var e = document.createElement('div');
        e.className = 'ovx px';
        e.innerHTML = '<div class="p-l"><div class="p-d"></div><section class="card p-n" aria-label="Новости" hidden></section></div>';
        blk = e.querySelector('.p-d'); nln = e.querySelector('.p-n');
        return e;
    }
    // график, список и форма заявки общие с узким видом: забираем их к себе
    function place() {
        var l = N.wide.firstChild, st = X.node('stage'), co = X.node('comp'), t = X.tk();
        if (st.parentNode !== l) l.insertBefore(st, l.firstChild);
        if (co.parentNode !== N.wide) N.wide.appendChild(co);
        if (t.parentNode !== N.wide) { t.className = 'tko card'; t.setAttribute('aria-label', 'Заявка'); N.wide.appendChild(t); }
        if (!abt) { abt = document.createElement('div'); abt.className = 'abt'; abt.hidden = true; X.$('tvc').appendChild(abt); }
        size();
    }
    // высота карточек: всё, что осталось в окне под заголовком
    function size(again) {
        var e = N.wide;
        if (!e || !e.isConnected || !e.offsetWidth) return;
        e.classList.toggle('big', !!(G.big && G.t));
        e.classList.toggle('new', empty());
        var y = e.getBoundingClientRect().top;
        for (var p = e.parentNode; p && p.nodeType === 1; p = p.parentNode) y += p.scrollTop;
        var a = Math.max(560, Math.floor(window.innerHeight - y - 24)) + 'px';
        if (e.style.getPropertyValue('--A') !== a) { e.style.setProperty('--A', a); again = true; }
        if (again) comp();
    }
    function paint() {
        D = null;
        if (empty()) { S.mode = 'map'; wasE = true; } else if (wasE) { S.mode = 'cap'; wasE = false; }
        C.need(X.scoped(), X.live);
        size(); top(); tabs(); blocks(); strip(); comp();
        if (G.t) { X.tvHead(); if (!G.T || !G.T.step) X.tsum(); } else X.paintStage();
    }

    // ---------- заголовок ----------
    function top() {
        if (!X.on('top')) return;
        var v = PF.visibleItems(), one = S.scope !== 'all' ? X.scoped()[0] : v.length === 1 ? v[0] : null, d = data(), n = d.all.L.length + d.all.futs.length;
        var ok = PF.quotesOkTs, late = PF.quotesTs && Date.now() - ok > 5 * 60000, t = new Date(ok), hm = PF.pad2(t.getHours()) + ':' + PF.pad2(t.getMinutes()), h = X.hid();
        set(N.top, '<h1 class="p-ti">' + (empty() ? 'Обзор' : one ? esc(one.name) : 'Все портфели') +
            (empty() ? '' : '<span>' + (one ? n ? d.all.L.length ? pl(n, 'бумага', 'бумаги', 'бумаг') : pl(n, 'фьючерс', 'фьючерса', 'фьючерсов') : 'пока без бумаг' : pl(v.length, 'портфель', 'портфеля', 'портфелей')) + '</span>') + '</h1>' +
            (one ? '<button type="button" class="p-ed" data-p="edit" data-v="' + esc(one.id) + '" title="Состав, цель, название и цвет портфеля">' + I(TI.pen) + '<span>Изменить</span></button>' : '') +
            '<div class="p-e"><div class="fresh ' + (late ? 'stale' : '') + '">' + (!ok ? (late ? '<i></i>Биржа не отвечает, цены последние известные' : 'Загружаем цены') : '<i></i>' + (late ? 'Биржа не отвечает, цены на ' : 'Цены на ') + hm) + '</div>' +
            (empty() ? '' : '<button type="button" class="p-ey" data-p="eye" aria-pressed="' + h + '" title="' + (h ? 'Показать суммы' : 'Скрыть суммы') + '" aria-label="' + (h ? 'Показать суммы' : 'Скрыть суммы') + '">' + I(TI.eye + (h ? TI.no : '')) + '</button>') + '</div>');
    }

    // ---------- вкладки ----------
    // Выплаты на год вперёд по месяцам. Погашение возвращает свои же деньги, в доход не идёт
    function year() {
        var L = data().pay.L.filter(function (p) { return !X.cls() || X.cls() === 'csh' || (X.isBond(p.t) ? 'bnd' : 'stk') === X.cls(); });
        var n = new Date(), y = n.getFullYear() * 12 + n.getMonth(), o = [], i, sum = 0;
        function key(d) { return +d.slice(0, 4) * 12 + +d.slice(5, 7) - 1; }
        if (L.length && key(L[0].d) > y) y++;
        for (i = 0; i < 12; i++) o.push({ k: String(y + i), m: (y + i) % 12, s: 0, L: [] });
        L.forEach(function (p) {
            var j = key(p.d) - y;
            if (j === 12 && !o[12]) o.push({ k: String(y + 12), m: (y + 12) % 12, s: 0, L: [] });
            if (!o[j]) return;
            o[j].L.push(p);
            if (p.k !== 'redeem') { o[j].s += p.s; sum += p.s; }
        });
        return { M: o, L: L, sum: sum };
    }
    function tabs() {
        if (empty()) return;
        var d = data(), c = d.c, g = X.cls(), Y = year(), pay = Y.L.length > 0, el = X.$('tabs');
        if (S.mode === 'pay' && !pay && !d.pay.wait) S.mode = 'cap';
        // у счёта из одних фьючерсов капитал — это свободные деньги
        var F = d.all.futs.length && !d.all.L.length && !g;
        var T = [['cap', F ? 'Свободные деньги' : GN[g] || 'Капитал', F ? '<span data-money>' + f0(d.all.cash) + NB + '<small>₽</small></span>' : g === 'fut' ? pl(d.all.futs.length, 'фьючерс', 'фьючерса', 'фьючерсов') : '<span data-money>' + f0(c.val) + NB + '<small>₽</small></span>'],
            ['ret', 'Доходность', c.inv > 0 ? pct(c.pnl / c.inv * 100) : '—'], ['map', 'Карта рынка', X.idxLive().v ? X.idxLive().v.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—']];
        if (pay || d.pay.wait) T.push(['pay', 'Выплаты за год', '<span data-money>' + f0(Y.sum) + NB + '<small>₽</small></span>']);
        var a = document.activeElement, had = a && el.contains(a) ? a.getAttribute('data-v') : '';
        if (set(el, T.map(function (t) {
            var o = S.mode === t[0], w = t[0] === 'pay' ? !pay : t[0] !== 'map' && c.wait;
            return '<button type="button" role="tab" data-set="mode" data-v="' + t[0] + '" aria-selected="' + o + '" tabindex="' + (o ? 0 : -1) + '" aria-controls="ovxPlot"><span class="l">' + t[1] + '</span>' +
                (w ? '<span class="sk" style="height:22px;width:70%;margin:6px 0 4px"></span>' : '<span class="v num">' + t[2] + '</span>') + '</button>';
        }).join('')) && had) X.focusIn('tabs', '[data-v="' + had + '"]');
    }
    // что рисуем в большой карточке сами; остальное рисует portfolios-overview.js
    function stage(b, p) {
        var g = X.cls(), d = data();
        if (empty()) return false;
        if (S.mode !== 'map' && S.mode !== 'pay' && d.all.futs.length && (g === 'fut' || !d.all.L.length)) {
            p.onpointermove = p.onpointerleave = null; set(b, '');
            set(p, X.msg('Линии для фьючерсов нет', 'Прибыль по ним приходит на счёт каждый день, поэтому своей стоимости у них нет. Откройте контракт, чтобы увидеть его график.'));
            return true;
        }
        if (S.mode !== 'pay') return false;
        p.onpointermove = p.onpointerleave = null;
        var Y = year();
        if (!Y.L.length) { set(b, ''); set(p, '<div class="sk" style="height:100%"></div>'); return true; }
        var mx = Math.max.apply(0, Y.M.map(function (x) { return x.s; }).concat(1)), cur = Y.M.filter(function (x) { return x.k === CM; })[0] || Y.M.filter(function (x) { return x.L.length; })[0], w = p.clientWidth > 720;
        var K = {}, L = [];
        cur.L.forEach(function (x) { var k = x.d + x.t + x.k; if (!K[k]) L.push(K[k] = x); });
        set(b, '<div class="leg"><b class="mo">' + MF[cur.m] + '</b>' + (L.length ? L.slice(0, 3).map(function (x) { return '<span>' + dm(Date.parse(x.d)) + ', ' + esc(X.nameOf(x.t)) + (x.k === 'redeem' ? ', погашение' : '') + ' ' + m(rub(x.s)) + '</span>'; }).join('') + (L.length > 3 ? '<span>и ещё ' + (L.length - 3) + '</span>' : '') : '<span>выплат нет</span>') + '</div>' + (w ? '' : '<span class="un">тыс. ₽</span>'));
        set(p, '<div class="p-c" style="--m:' + Y.M.length + '">' + Y.M.map(function (x) {
            return '<button type="button" data-p="cm" data-v="' + x.k + '" aria-pressed="' + (x === cur) + '" aria-label="' + MF[x.m] + (X.hid() ? '' : ': ' + rub(x.s)) + '"><span><b class="num" data-money>' + (x.s ? w ? f0(x.s) : (x.s / 1000).toFixed(1).replace('.', ',') : '') + '</b><i style="height:' + (x.s / mx * 86).toFixed(1) + '%"></i></span>' + MN[x.m] + '</button>';
        }).join('') + '</div>');
        return true;
    }
    function capBar(ern) {
        var c = data().c;
        return '<div class="leg"><span class="ern">' + m(sg(ern), cl(ern)) + (ern < 0 ? 'убыток ' : 'прибыль ') + (S.per === 'all' ? 'за всё время' : 'за ' + S.per + ' дней') + '</span>' +
            (c.day == null ? '' : '<span>' + m(sg(c.day), cl(c.day)) + 'сегодня</span>') + '</div>' + X.seg('per', X.PER, 'Период');
    }

    // ---------- три блока под графиком ----------
    var CH = I(IC.chev);
    function card(a, l, v, s, c) { return '<button type="button" class="card ' + (c || '') + '" ' + a + '><span class="l">' + l + '</span><span class="v">' + v + '</span><span class="s">' + s + '</span>' + CH + '</button>'; }
    function bare(l, v, s) { return '<div class="card"><span class="l">' + l + '</span><span class="v">' + v + '</span><span class="s">' + s + '</span></div>'; }
    // блок прибыли: срок меняют прямо в нём
    function pcard(l, v, s, go) {
        var P = per();
        return '<div class="card pc"><button type="button" class="hit" ' + go + ' aria-label="' + l + ' ' + P.n + ': подробнее"></button><span class="l">' + l + ' <button type="button" data-p="pop" data-v="per" title="За день, неделю или месяц" aria-haspopup="true">' + P.n + I(TI.dn) + '</button></span><span class="v">' + v + '</span><span class="s">' + s + '</span></div>';
    }
    function goalS(x) {
        return x.pay ? x.wait ? 'считаем купоны' : x.ops.some(function (o) { return !o.sw; }) ? 'выровнять выплаты' : 'выплаты ровные' : x.eq ? 'цель: равные доли' : x.none ? 'цель не задана' : 'цель: ' + x.goal + '% облигаций';
    }
    function blocks() {
        var d = data(), t = G.t, P = per(), L = d.c.L, F = d.all.futs, h = '';
        if (t) { L = d.all.L.filter(function (r) { return same(r.t, t); }); F = F.filter(function (f) { return f.t === t; }); } else if (X.cls() && X.cls() !== 'fut') F = [];
        if (!L.length && F.length) h = futBlocks(d, F, t);
        else if (L.length && d.c.wait) h = [1, 2, 3].map(function () { return '<div class="card"><span class="sk" style="height:14px;width:60%"></span><span class="sk" style="height:22px;width:80%;margin-top:10px"></span></div>'; }).join('');
        else if (L.length) {
            var bn = L.filter(function (r) { return r.b; }), st = L.filter(function (r) { return !r.b; });
            var add = function (a, k) { return a.reduce(function (s, r) { return s + ownOf(d, r.t)[k]; }, 0); };
            var pd = add(bn, 'pd'), by = add(bn, 'y'), sy = add(st, 'y'), cap = add(L, 'cap'), R = cap > 0 ? add(L, 'gain') / cap * 100 : null, pend = L.some(function (r) { return ownOf(d, r.t).pend; });
            var ys = 0, yv = 0;
            bn.forEach(function (r) { var y = C.ytm(r.t, r.v / r.q); if (y != null) { ys += y * r.v; yv += r.v; } });
            var go = t ? 'data-p="abt" data-v="1"' : 'data-p="pay"', K = Object.keys(d.ops).filter(function (k) { return L.some(function (r) { return same(r.t, k); }); });
            var sw = d.sw.filter(function (o) { return L.some(function (r) { return same(r.t, o.t); }); }), so = t && sw[0], sd = sw.reduce(function (s, o) { return s + o.sw.d; }, 0), all = K.length && sw.length === K.length;
            if (bn.length) h = pcard('Прибыль', pd || !pend ? m(rub((pd + sy / 365) * P.m)) : '…', sy ? 'дивиденды ' + m(rub(sy / 365 * P.m)) : 'купоны ' + m(rub(by / 12)) + '/мес.', go);
            else if (t) h = card(go, 'Дивиденды за год', sy ? m(rub(sy)) : pend ? '…' : 'нет', sy ? pc1(sy / L[0].v * 100) + ' от цены' : 'за последний год');
            else h = sy ? pcard('Дивиденды', m(rub(sy / 365 * P.m)), m(rub(sy)) + ' за год', go) : bare('Дивиденды', pend ? '…' : 'нет', 'за последний год не платили');
            var ob = bn.length && !st.length;
            h += card('data-p="ret"', ob ? 'Годовых с купонами' : 'Годовых', R == null ? pend ? '…' : 'рано' : '<span class="num ' + (R < 0 ? 'neg' : '') + '">' + pct(R) + '</span>', R == null && !pend && !yv ? 'меньше месяца в портфеле' : ob && yv ? 'к погашению ' + pc1(ys / yv) : 'с учётом выплат');
            if (t) {
                var q = d.ops[fid(t)];
                h += card(K.length ? 'data-p="tk" data-v="' + esc(t) + '" data-n="' + q + '"' : 'data-p="reb"', 'Ребаланс', so ? 'Обменять' : K.length ? (q < 0 ? 'Продать ' : 'Докупить ') + f0(q) : 'Не нужен',
                    so ? 'на ' + esc(sname(so.sw)) + ', ' + m(rr(so.sw.d * P.m)) : K.length ? 'подставить в заявку' : 'доля ' + pc1(L[0].v / d.tot * 100), K.length ? 'wr' : '');
            } else {
                var off = d.X.filter(function (x) { return x.ops.length; });
                h += card('data-p="reb"', 'Ребаланс', all ? pl(K.length, 'обмен', 'обмена', 'обменов') : K.length ? pl(K.length, 'бумага', 'бумаги', 'бумаг') : d.X.length && d.X.every(function (x) { return x.none; }) ? 'Нет цели' : 'Не нужен',
                    all ? m(rr(sd * P.m)) + ' ' + P.n : off.length > 1 ? 'в разных портфелях' : off.length ? goalS(off[0]) : d.X.length === 1 ? goalS(d.X[0]) : 'все в балансе', K.length ? 'wr' : '');
            }
        }
        blk.hidden = !h;
        set(blk, h);
    }
    function futBlocks(d, F, t) {
        var I0 = F.map(function (f) { return { f: f, i: C.fut(f.t, X.live) }; }), k = I0.filter(function (x) { return x.i; }), mg = k.reduce(function (s, x) { return s + x.i.margin * Math.abs(x.f.q); }, 0);
        k.sort(function (a, b) { return a.i.end < b.i.end ? -1 : 1; });
        var n = F.reduce(function (s, f) { return s + Math.abs(f.q); }, 0), left = k[0] ? Math.max(0, Math.round((Date.parse(k[0].i.end) - Date.parse(PF.todayStr())) / DAY)) : 0;
        return bare('Позиция', pl(n, 'контракт', 'контракта', 'контрактов'), F.length === 1 ? F[0].q < 0 ? 'шорт' : 'лонг' : 'фьючерсов: ' + F.length) +
            bare('Обеспечение', mg && k.length === F.length ? m(rub(mg)) : '—', d.all.cash > 0 ? 'свободно ' + m(rub(d.all.cash)) : 'берёт брокер под сделку') +
            bare('Исполнение', k[0] ? dm(Date.parse(k[0].i.end)) : '—', k[0] ? 'через ' + pl(left, 'день', 'дня', 'дней') : 'биржа пока не ответила');
    }
    function sname(o) { var h = /(\d{5})/.exec(o.t); return h ? h[1] : o.n; }

    // ---------- новости ----------
    function news() {
        var d = data(), R = PF.nwItems(d.ps.map(function (p) { return p.id; }), S.scope === 'all'), g = X.cls();
        return g && g !== 'csh' ? R.L.filter(function (x) { return x.tks.some(function (t) { return d.c.L.some(function (r) { return same(r.t, t); }); }); }) : R.L;
    }
    // свежая одной строкой под графиком, все остальные во вкладке справа
    function strip() {
        var L = news(), w = G.t ? L.filter(function (x) { return x.tks.some(function (t) { return same(t, G.t); }); })[0] : L[0];
        nln.hidden = !w;
        if (w) set(nln, '<button type="button" class="t" data-p="nw" data-v="' + esc(w.link) + '"><b>Новости</b>' + (w.un ? '<i title="Новая"></i>' : '') + '<span>' + esc(w.t) + '</span><small>' + esc(w.rel) + '</small></button>' + (L.length > 1 && !G.t ? '<button type="button" class="a" data-p="view" data-v="news">Все ' + L.length + '</button>' : ''));
    }

    // ---------- правая карточка ----------
    function row(t, s, v, x, xc, at) {
        return '<button type="button" class="p-o' + (G.t && same(G.t, t) ? ' on' : '') + '" data-tk="' + esc(t) + '" ' + (at || '') + ' title="' + esc(X.nameOf(t)) + ': открыть карточку"><span><b>' + esc(X.nameOf(t)) + '</b><small>' + s + '</small></span><span><b>' + v + '</b><small class="' + (xc || '') + '">' + x + '</small></span></button>';
    }
    function capt(t, x, st) { return '<div class="p-k"' + (st || '') + '><b>' + t + '</b><span>' + (x || '') + '</span></div>'; }
    function payRow(p) { return row(p.t, when(p.d), m(rub(p.s)), X.KN[p.k]); }
    function favRow(t) {
        var k = X.marks(), a = k.mark(t) || k.mark(fid(t)), q = X.quote(t), O = PF.pftOv.why() ? [] : (PF.pftOv.orders() || []).filter(function (o) { return same(o.tk, t); });
        var s = O.length ? O.slice(0, 2).map(function (o) { return (o.k === 'sl' ? 'стоп ' : o.k === 'tp' ? 'тейк ' : o.buy ? 'купить по ' : 'продать по ') + pub(X.fp(o.px, t)); }).join(', ')
            : a ? '<span style="color:color-mix(in oklab,' + X.MC[a] + ' 72%,var(--ink));font-weight:600">' + esc(short(t)) + '</span>, ' + esc(k.name(a)).toLowerCase() : esc(short(t));
        return row(t, s, q.p > 0 ? pub(X.fp(q.p, t)) : '—', q.chg == null ? '' : pub(xp(q.chg)), q.chg == null ? '' : cl(q.chg));
    }
    function paper(d, r) {
        var o = ownOf(d, r.t), q = d.ops[fid(r.t)], so = q && swOf(d, r.t), g = r.v - r.inv, P = per(), w = r.wait;
        return '<button type="button" class="p-r' + (G.t && same(G.t, r.t) ? ' on' : '') + '" data-tk="' + esc(r.t) + '" title="' + esc(r.n) + ': открыть карточку"><span><b>' + esc(r.n) + '</b><small class="' + (q ? 'rb' : '') + '">' + (so ? 'обмен на ' + esc(sname(so.sw)) : q ? verb(q) : f0(r.q) + NB + 'шт') + '</small></span>' +
            '<span><b data-money>' + rub(r.v) + '</b><small>' + pc1(d.tot > 0 ? r.v / d.tot * 100 : 0) + '</small></span>' +
            '<span>' + (r.b ? o.pd ? m(rub(o.pd * P.m)) : '…' : w ? '…' : m(sg(g), cl(g)) + '<small class="' + (r.dp == null ? '' : cl(r.dp)) + '">' + xp(r.dp) + '</small>') + '</span>' +
            '<span>' + (w || o.pend && o.r == null ? '…' : o.r == null ? '<span title="Меньше месяца в портфеле">рано</span>' : '<span class="num ' + cl(o.r) + '">' + pct(o.r, Math.abs(o.r) < 100 ? 1 : 0) + '</span>') + '</span></button>';
    }
    function futRow(f) {
        var i = C.fut(f.t, X.live);
        return '<button type="button" class="p-r' + (G.t === f.t ? ' on' : '') + '" data-tk="' + esc(f.t) + '" title="' + esc(f.n) + ': открыть карточку"><span><b>' + esc(f.n) + '</b><small>' + (f.q < 0 ? 'шорт' : 'лонг') + '</small></span><span><b>' + f0(f.q) + '</b><small>контр.</small></span><span>' + (i ? m(rub(i.margin * Math.abs(f.q))) : '—') + '</span><span>' + (i ? dm(Date.parse(i.end)) : '—') + '</span></button>';
    }
    function groupHead(d, g, L, at, tag) {
        var P = per(), v = 0, x = 0, f = g === 'fut';
        L.forEach(function (r) { v += r.v || 0; x += g === 'bnd' ? ownOf(d, r.t).pd * P.m : f ? 0 : r.v - r.inv; });
        return '<' + tag + ' class="p-r p-k" ' + at + '><span><b>' + GN[g] + '</b><em>' + L.length + '</em></span><span class="up">' + (f ? 'Контракты' : 'Стоимость') + '</span>' +
            (f ? '<span class="lw"></span><span class="lw"></span><span class="lw"></span>' : '<span class="lw"><b data-money>' + rub(v) + '</b></span><span class="lw">' + m(g === 'bnd' ? rub(x) : sg(x)) + '</span><span class="lw">' + pc1(d.tot > 0 ? v / d.tot * 100 : 0) + '</span>') +
            '<span class="up" title="' + (g === 'bnd' ? 'Купоны и номинал минус цена покупки, делим на дни до погашения' : f ? 'Гарантийное обеспечение' : 'За всё время и за день') + '">' + (g === 'bnd' ? up1(P.n) : f ? 'Залог' : 'Прибыль') + '</span><span class="up" title="' + (f ? 'День исполнения' : 'Рост цены и выплаты за время владения') + '">' + (f ? 'Срок' : 'Годовых') + '</span></' + tag + '>';
    }
    function alloc(d) {
        var a = d.all, g = X.cls(), T = d.tot || 1, A = [['stk', 'Акции', a.stock], ['bnd', 'Облигации', a.bond], ['fut', 'Фьючерсы', 0, a.futs.length], ['csh', 'Деньги', a.cash]];
        return '<div class="p-al"><div class="br" aria-hidden="true">' + A.filter(function (x) { return x[2] > 0; }).map(function (x) { return '<i class="' + (g && g !== x[0] ? 'of' : '') + '" style="--c:var(--' + x[0] + ');flex:' + (x[2] / T).toFixed(4) + ' 1 0"></i>'; }).join('') + '</div><div class="lg" role="group" aria-label="Показать группу активов">' +
            '<button type="button" data-p="cls" data-v="" aria-pressed="' + !g + '"><b>Все</b>активы</button>' + A.map(function (x) {
                var has = x[2] > 0 || x[3];
                return '<button type="button" data-p="cls" data-v="' + x[0] + '" aria-pressed="' + (g === x[0]) + '"' + (has ? '' : ' disabled') + '><b class="num">' + (x[0] === 'fut' ? x[3] || 0 : pc1(x[2] / T * 100).replace(',0%', '%')) + '</b><i style="--c:var(--' + x[0] + ')"></i>' + x[1] + '</button>';
            }).join('') + '</div></div>';
    }

    // ---- вкладка «Состав» ----
    function viewPap(d, room) {
        var g = X.cls(), c = d.c, P = d.pay.L, b = '';
        if (g === 'csh') {
            return { b: capt('Свободные деньги', m(rub(d.all.cash))) + d.ps.filter(function (p) { return +p.cash > 0; }).map(function (p) { return '<div class="p-o"><span><b>' + esc(p.name) + '</b><small>' + pc1(+p.cash / (PF.calcPf(p).value + +p.cash) * 100) + ' портфеля</small></span><span><b data-money>' + rub(+p.cash) + '</b></span></div>'; }).join('') +
                (P.length ? capt('Скоро придут') + P.slice(0, 6).map(payRow).join('') : '') };
        }
        var Q = [['stk', c.L.filter(function (r) { return !r.b; })], ['bnd', c.L.filter(function (r) { return r.b; })], ['fut', d.all.futs]].filter(function (x) { return x[1].length && (!g || g === x[0]); });
        var cash = c.cash > 0 && !g, h = Q.reduce(function (s, x) { return s + x[1].length * RH + 46; }, cash ? 56 : 0);
        function body(x) { return x[1].map(function (r) { return x[0] === 'fut' ? futRow(r) : paper(d, r); }).join(''); }
        if (h > room) {
            // не помещается: заголовки всех групп остаются на виду, нажатие листает к своей
            var n = Q.length;
            return { k: 'pin', b: Q.map(function (x, i) { return groupHead(d, x[0], x[1], 'type="button" data-p="go" data-v="' + x[0] + '" style="top:' + i * KH + 'px;bottom:' + (n - 1 - i + (cash ? 1 : 0)) * KH + 'px"', 'button') + body(x); }).join('') + (cash ? capt('Деньги', m(rub(c.cash)), ' style="bottom:0"') : '') };
        }
        b = Q.map(function (x) { return groupHead(d, x[0], x[1], '', 'div') + body(x); }).join('') + (cash ? capt('Деньги', m(rub(c.cash))) : '');
        // короткий список продолжается тем, что полезно каждый день: выплатами, затем избранным
        var left = room - h;
        function more(t, R) { var k = Math.min(R.length, Math.floor((left - 57) / RH)); if (k > 1 || k === R.length && k) { b += capt(t) + R.slice(0, k).join(''); left -= 57 + k * RH; } }
        more('Ближайшие выплаты', P.filter(function (p) { return !g || (X.isBond(p.t) ? 'bnd' : 'stk') === g; }).slice(0, left < 114 + RH * 6 ? 8 : 4).map(payRow));
        if (!g && X.marks()) more('Избранное', X.marks().list().filter(function (t) { return !d.all.L.some(function (r) { return same(r.t, t); }); }).map(favRow));
        return { b: b };
    }
    // ---- вкладка «Ребаланс» ----
    function planText(x) {
        if (x.pay) return x.wait ? 'Загружаем купоны, чтобы посчитать выплаты' : x.ops.some(function (o) { return !o.sw; }) ? 'Цель: каждый месяц по ' + m(rub(x.T)) : 'Каждый месяц приходит около ' + m(rub(x.M.reduce(function (a, v) { return a + v; }, 0) / 12));
        return x.eq ? 'Цель: равные доли' : x.none ? 'Цель не задана: сколько держать в облигациях' : 'Облигаций ' + Math.round(x.b) + '%, цель ' + x.goal + '%';
    }
    function yearBars(x) {
        return '<div class="p-y" aria-hidden="true">' + MN.map(function (n, i) { var h = x.T > 0 ? x.M[i] / x.T * 100 : 0, a = Math.max(0, 100 - h); return '<span>' + (a < 5 ? '' : '<i class="ad" style="height:' + a.toFixed(1) + '%"></i>') + '<i style="height:' + Math.min(100, h).toFixed(1) + '%"></i><u>' + n + '</u></span>'; }).join('') + '</div>';
    }
    function swapRows(d, x) {
        var L = x.ops.filter(function (o) { return o.sw; }), P = per();
        if (!L.length) return '';
        var a = X.calc([x.p]).L.reduce(function (s, r) { var e = r.b && C.econ(r.t, r.inv / r.q); return s + (e ? e.perDay * r.q : 0); }, 0), z = L.reduce(function (s, o) { return s + o.sw.d; }, 0);
        return '<div class="p-sw"><span>Прибыль ' + P.n + '</span><b>' + m(rub(a * P.m)) + '<i>' + I(TI.to) + '</i>' + m(rub((a + z) * P.m)) + '</b><small>Меняем выросшие бумаги на более выгодные. Сумма вложений та же, купоны в те же месяцы.</small></div>' +
            L.map(function (o) {
                return '<div class="p-o p-x"><span><b>' + esc(o.n) + I(TI.to) + esc(sname(o.sw)) + '</b><small><button type="button" data-tk="' + esc(o.t) + '" data-q="' + o.q + '" title="Открыть заявку на продажу">продать ' + f0(o.q) + '</button>, <button type="button" data-tk="' + esc(o.sw.t) + '" data-q="' + o.sw.q + '" title="Открыть заявку на покупку">купить ' + f0(o.sw.q) + '</button></small></span><span><b class="pos" data-money>' + rr(o.sw.d * P.m) + '</b><small>выросла на ' + pc1(o.up) + '</small></span></div>';
            }).join('');
    }
    function viewReb(d) {
        var A = d.X.filter(function (x) { return x.ops.length || x.none || d.X.length === 1; }), f = '';
        if (!d.X.length) return { b: '<div class="p-m">' + (d.all.futs.length ? 'Фьючерсы в ребалансе не участвуют.' : 'Добавьте бумаги, и здесь появится план.') + '</div>' };
        var b = A.map(function (x) {
            var own = x.ops.filter(function (o) { return !o.sw; }), sw = x.ops.length > own.length;
            return '<div class="p-m">' + (d.X.length > 1 ? '<b>' + esc(x.p.name) + '.</b> ' : '') + (own.length || x.pay || x.none ? '' : 'Портфель в балансе. ') + planText(x) +
                (x.none ? '<button type="button" class="ac" data-act="goal" data-v="' + esc(x.p.id) + '">Задать цель</button>' : '') + '</div>' +
                (own.length && x.goal != null ? '<div class="p-hw">' + X.seg('how', [['add', 'Докупить'], ['swap', 'Продать и купить']], 'Как вернуть доли') + '</div>' : '') +
                (x.pay && x.T ? yearBars(x) : '') + swapRows(d, x) + (sw && own.length ? capt('Докупить, чтобы выплаты были ровными') : '') +
                own.map(function (o) { return row(o.t, up1(verb(o.q)), m(rub(Math.abs(o.s))), o.m != null ? MF[o.m].toLowerCase() + ' и ' + MF[o.m + 6].toLowerCase() : 'по ' + pub(X.fp(Math.abs(o.s / o.q), o.t)), '', 'data-q="' + o.q + '"'); }).join('');
        }).join('') || '<div class="p-m">Все портфели в балансе, менять ничего не нужно.</div>';
        // мастер умеет возвращать доли облигаций; обмен и ровные выплаты делают заявками из строк
        var w = d.X.filter(function (x) { return x.goal != null && !x.pay && !x.eq && x.ops.some(function (o) { return !o.sw; }); })[0];
        if (w) f = '<button type="button" class="p-go" data-act="rebal" data-v="' + esc(w.p.id) + '">Выполнить план по шагам</button>';
        return { b: b, f: f };
    }
    // ---- вкладка «Избранное»: те же списки, что в терминале ----
    function lists() { var k = X.marks(); return k ? k.lists() : []; }
    function curList() { var A = lists(), l = A.filter(function (x) { return x.id === S.list; })[0]; if (!l) { S.list = 'all'; l = A[0]; } return l; }
    function viewFav() {
        var A = lists(), l = curList(), t = l ? X.marks().list(l.id) || [] : [];
        if (l.id !== 'all') t = l.t; else t = X.marks().list();
        var B = t.filter(X.isBond); if (B.length && PF.ensureBondQuotes) PF.ensureBondQuotes(B);
        function ib(p, i, n) { return '<button type="button" class="ic" data-p="' + p + '" title="' + n + '" aria-label="' + n + '">' + I(i) + '</button>'; }
        return { b: (ED ? '<form class="p-ls ed"><input maxlength="24" autocomplete="off" aria-label="Название списка" placeholder="Название списка" value="' + esc(ED.v) + '"><button class="ok">' + (ED.id ? 'Сохранить' : 'Создать') + '</button>' + ib('edno', IC.x, 'Отмена') + '</form>'
            : '<div class="p-ls"><div role="group" aria-label="Списки избранного">' + A.map(function (x) { return '<button type="button" data-p="lst" data-v="' + esc(x.id) + '" aria-pressed="' + (x.id === l.id) + '">' + esc(x.n) + '<em>' + (x.id === 'all' ? X.marks().list() : x.t).length + '</em></button>'; }).join('') + '</div>' + (l.id === 'all' ? '' : ib('ren', TI.pen, 'Переименовать список') + ib('dell', TI.bin, 'Удалить список')) + (A.length <= X.marks().max ? ib('newl', TI.plus, 'Новый список') : '') + '</div>') +
            (t.length ? t.map(favRow).join('') : '<div class="p-m">' + (l.id === 'all' ? 'Отметьте бумагу звёздочкой в её карточке, и она появится здесь.' : 'Список пуст. Откройте бумагу и нажмите на звёздочку, чтобы добавить её сюда.') + '</div>') };
    }
    var lastK = '';
    function comp() {
        var el = N.comp, a = document.activeElement;
        if (!el || !el.isConnected) return;
        if (a && a.tagName === 'INPUT' && el.contains(a) && ED) return;      // печатают название списка
        if (empty()) {
            set(el, '<div class="p-s"><h2>Начните с первого портфеля</h2><p>Добавьте бумаги, которые у вас уже есть. Сделки проводить не нужно.</p><button type="button" data-p="new">Создать портфель</button><button type="button" data-p="imp">Загрузить из файла</button>' + (window.brokerConnect ? '<button type="button" data-p="brk">Подключить брокера</button>' : '') +
                '<ul><li><b>Сколько вы зарабатываете</b>Прибыль в день, дивиденды и доходность годовых</li><li><b>Что пора поправить</b>Какие бумаги докупить или продать</li><li><b>Обгоняете ли вы рынок</b>Сравнение с индексом Мосбиржи</li></ul></div>');
            return;
        }
        var d = data(), L = news(), r;
        if (!d.ps.length) { set(el, X.msg('Все портфели скрыты', 'Верните портфель в общие цифры: глаз на его строке в меню слева.')); return; }
        if (S.view === 'news' && !L.length || S.view === 'fav' && !X.marks()) S.view = 'pap';
        var room = parseFloat(N.wide.style.getPropertyValue('--A')) - 58 - 12 - 98;
        if (S.view === 'reb') r = viewReb(d);
        else if (S.view === 'fav') r = viewFav();
        else if (S.view === 'news') r = { b: L.map(function (w) { return '<button type="button" class="p-w ' + (w.un ? 'nw' : '') + '" data-p="nw" data-v="' + esc(w.link) + '">' + esc(w.t) + '<span>' + esc(w.tks.map(X.nameOf).join(', ')) + (w.rel ? ', ' + esc(w.rel) : '') + '</span></button>'; }).join('') };
        else if (d.all.wait) r = { b: new Array(9).join('<div class="sk" style="height:38px;margin:7px 12px"></div>') };
        else if (!d.all.L.length && !d.all.futs.length && !(d.all.cash > 0)) r = { b: X.msg('Бумаг пока нет', 'Здесь будет видно, сколько приносит каждая.') };
        else r = viewPap(d, room);
        var pb = el.querySelector('.p-b'), y = pb ? pb.scrollTop : 0, sel = a && el.contains(a) ? X.selOf(a) : '', key = [S.view, S.list, S.scope, X.cls()].join();
        if (set(el, alloc(d) + '<div class="p-h">' + [['pap', 'Состав'], ['reb', 'Ребаланс']].concat(X.marks() ? [['fav', 'Избранное']] : [], L.length ? [['news', 'Новости']] : []).map(function (v) { return '<button type="button" data-p="view" data-v="' + v[0] + '" aria-pressed="' + (S.view === v[0]) + '">' + v[1] + '</button>'; }).join('') + '</div><div class="p-b ' + (r.k || '') + '">' + r.b + '</div>' + (r.f || ''))) {
            pb = el.querySelector('.p-b');
            if (key === lastK) pb.scrollTop = y;
            if (sel) X.focusIn(el, sel);
        }
        lastK = key;
        if (r.k) { pb.onscroll = heads; heads(); }
    }
    // у группы, что ушла из вида, в заголовке итоги вместо названий столбцов
    function heads() {
        var pb = N.comp.querySelector('.p-b'), H = pb.querySelectorAll('.p-r.p-k'), B = pb.getBoundingClientRect().bottom, n = H.length;
        Array.prototype.forEach.call(H, function (h, i) {
            var x = h.nextElementSibling, q = x && x.getBoundingClientRect();
            h.classList.toggle('dn', !!q && (q.bottom <= h.getBoundingClientRect().bottom + 4 || q.top + 30 > B - (n - 1 - i) * KH));
        });
    }

    // ---------- карточка бумаги: график или подробности ----------
    function tvSwitch() {
        return '<div class="seg p-iv" role="group" aria-label="Что показать">' + [['0', 'График'], ['1', X.isBond(G.t) ? 'О выпуске' : G.fut ? 'О контракте' : 'О компании']].map(function (x) { return '<button type="button" data-p="abt" data-v="' + x[0] + '" aria-pressed="' + (INFO === (x[0] === '1')) + '">' + x[1] + '</button>'; }).join('') + '</div>';
    }
    function dl(L, c) { return '<dl class="' + (c || '') + '">' + L.map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + x[1] + '</dd></div>'; }).join('') + '</dl>'; }
    function about() {
        if (!abt) return;
        X.$('tvc').classList.toggle('nf', INFO);
        abt.hidden = !INFO;
        if (INFO) set(abt, X.isBond(G.t) ? aboutBond(G.t) : G.fut ? aboutFut(G.t) : aboutStock(G.t));
    }
    function aboutBond(t) {
        var h = X.heldOf(t), D0 = C.det(t), nk = C.nkd(t), p = X.priceOf(t).p, d = data(), r = d.all.L.filter(function (x) { return same(x.t, t); })[0], P = per();
        var c = r ? r.inv / r.q : p > 0 ? p + nk : 0, e = c ? C.econ(t, c) : null, n = h ? h.q : 1;
        if (!D0 || !e) return X.msg('Параметры выпуска загружаются', 'Биржа ещё не прислала купоны и дату погашения.');
        var face = +D0.face || PF.bondFace(t) || 1000, cp = +D0.couponValue || 0, fr = +D0.freq || 0, k = cp * fr * e.days / 365 + nk, tot = e.perDay * e.days, fee = c * PF.rbFee(), tax = k + face - c - fee - tot, y = C.ytm(t, p > 0 ? p + nk : c);
        var S0 = (PF.coupSched[fid(t)] || []).filter(function (x) { return x.d >= PF.todayStr() && +x.v > 0; }).slice(0, 3), mon = Math.round(e.days / 30.44), yy = Math.floor(mon / 12);
        function z(v) { return h ? m(v) : pub(v); }
        return '<section><h3>Откуда берётся прибыль</h3>' + dl([['Купоны до погашения', pub('+' + d1(k))], ['Вернут номинал', pub('+' + d1(face))], [h ? 'Вы заплатили' : 'Цена сейчас', z(M + d1(c))]].concat(fee > .005 ? [['Комиссия', pub(M + d1(fee))]] : [], tax > .005 ? [['Налог', pub(M + d1(tax))]] : [])) + dl([['Прибыль с одной бумаги', z(d1(tot))]], 'sum') +
            '<p>Делим на ' + pl(e.days, 'день', 'дня', 'дней') + ' до погашения и умножаем на ' + f0(n) + NB + 'шт</p><div class="big"><b>' + z(n > 1 ? rub(e.perDay * n * P.m) : d1(e.perDay * P.m)) + '</b><span>' + P.n + '</span></div></section>' +
            '<section><h3>Выпуск</h3>' + dl([['Погашение', day(Date.now() + e.days * DAY)], ['Осталось', mon < 2 ? pl(e.days, 'день', 'дня', 'дней') : [yy ? pl(yy, 'год', 'года', 'лет') : '', mon % 12 ? mon % 12 + ' мес.' : ''].filter(Boolean).join(' ')], ['Купон', pub(d1(cp)) + (fr ? ', ' + pl(fr, 'раз', 'раза', 'раз') + ' в год' : '')], ['Ставка купона', pc1(cp * fr / face * 100)], ['К погашению', y == null ? '—' : pc1(y) + ' годовых']]) +
            (S0.length ? '<h3>Ближайшие купоны</h3>' + dl(S0.map(function (x) { return [day(Date.parse(x.d)), h ? m(rub(x.v * h.q)) : pub(d1(+x.v))]; })) : '') + '</section>';
    }
    function aboutStock(t) {
        var h = X.heldOf(t), p = X.priceOf(t).p, o = window.stkFindCompany && window.stkFindCompany(t), mn = (o && o.main) || {}, now = PF.todayStr(), Y0 = +now.slice(0, 4), Y = [], i;
        if (!(t in PF.divSched)) PF.ensureSchedule('div', t);
        var SC = (PF.divSched[t] || []).filter(function (x) { return +x.v > 0; }), nx = SC.filter(function (x) { return x.d >= now; }).sort(function (a, b) { return a.d < b.d ? -1 : 1; })[0], yr = C.divYear(t);
        for (i = 5; i >= 0; i--) { var L = SC.filter(function (x) { return +x.d.slice(0, 4) === Y0 - i; }); Y.push({ y: Y0 - i, v: L.reduce(function (s, x) { return s + +x.v; }, 0), n: L.length && L.every(function (x) { return x.d >= now; }) }); }
        var mx = Math.max.apply(0, Y.map(function (x) { return x.v; })), txt = '';
        try { txt = String((typeof companyDescriptions !== 'undefined' && companyDescriptions[t]) || '').replace(/<[^>]+>/g, ' ').trim(); } catch (e) {}
        function f(k, n) { var v = String(mn[k] || '').trim(); return v && !/^[-—#]/.test(v.replace(/^-(?=\d)/, '')) ? [[n, pub(esc(v.replace('.', ',').replace(/^-/, M)))]] : []; }
        var K = [].concat(o && o.sector ? [['Отрасль', esc(o.sector)]] : [], f('P/E', 'Цена к прибыли, P/E'), f('P/BV', 'Цена к капиталу, P/BV'), f('ROE', 'Рентабельность, ROE'), f('Изменение Чистой прибыли', 'Прибыль за год'), f('Маржа Чистой прибыли', 'Чистая маржа'));
        return '<section><h3>Дивиденды на акцию</h3>' + (mx > 0 ? '<div class="dv">' + Y.map(function (x) { return '<span class="' + (x.n ? 'nx' : '') + '"><b class="num">' + (x.v ? x.v.toFixed(x.v < 100 ? 1 : 0).replace('.', ',') : '') + '</b><i style="height:' + (x.v / mx * 100).toFixed(1) + '%"></i><u>' + x.y + '</u></span>'; }).join('') + '</div>' : '') +
            (mx > 0 || nx ? dl([].concat(yr && p > 0 ? [['Доходность за год', pc1(yr / p * 100)]] : [], nx ? [['Ближайшая выплата', dm(Date.parse(nx.d))], ['На одну акцию', pub(d1(+nx.v))]] : [], nx && h ? [['Вам придёт', m(rub(+nx.v * h.q))]] : [], nx ? [] : [['Ближайшая выплата', 'пока не объявлена']])) : '<p>' + (t in PF.divSched ? 'За последние шесть лет выплат не было.' : 'Загружаем историю выплат.') + '</p>') + '</section>' +
            '<section><h3>Компания</h3>' + (txt ? '<p class="tx">' + esc(txt) + '</p>' : '') + (K.length ? dl(K) : txt ? '' : '<p>Сведений о компании пока нет.</p>') + '</section>';
    }
    function aboutFut(t) {
        var f = X.futOf(t), i = C.fut(t, X.live), q = f ? f.q : 1;
        if (!i) return X.msg('Паспорт контракта загружается', 'Биржа ещё не прислала срок и обеспечение.');
        var n = Math.max(0, Math.round((Date.parse(i.end) - Date.parse(PF.todayStr())) / DAY));
        return '<section><h3>Если цена изменится</h3>' + (i.full ? dl([5, 1, -1, -5].map(function (p) { var v = i.full * q * p / 100; return ['На ' + (p > 0 ? '+' : M) + Math.abs(p) + '%', f ? m(sg(v), cl(v)) : pub(sg(v), cl(v))]; })) : '') + '<p>' + (f ? 'Для вашей позиции: ' + (q < 0 ? 'шорт ' : '') + pl(Math.abs(q), 'контракт', 'контракта', 'контрактов') : 'Для одного контракта') + '. Прибыль и убыток приходят на счёт каждый день.</p></section>' +
            '<section><h3>Контракт</h3>' + dl([['Исполнение', day(Date.parse(i.end))], ['Осталось', pl(n, 'день', 'дня', 'дней')], ['Обеспечение', pub(rub(i.margin))]].concat(i.full ? [['Полная стоимость', pub(rub(i.full))]] : [], i.full && i.margin ? [['Плечо', (i.full / i.margin).toFixed(1).replace('.', ',') + ' к 1']] : [])) + '</section>';
    }

    // ---------- заявка: справа на месте списка ----------
    function tkHead(T) {
        var p = X.priceOf(G.t).p;
        return '<div class="p-tt"><div><h2>' + (T.lost ? 'Ответ не пришёл' : T.step ? 'Проверьте заявку' : 'Заявка') + '</h2><span>' + esc(X.nameOf(G.t)) + (p > 0 ? ', ' + pub(X.fp(p, G.t)) : '') + '</span></div>' + (T.busy ? '' : '<button type="button" data-tv="noT" title="Закрыть заявку" aria-label="Закрыть заявку">' + I(IC.x) + '</button>') + '</div>';
    }
    function tkAfter(T) {
        var e = X.tk().querySelector('.p-af');
        if (!e) return;
        if (!T.pos || !G.meta) { set(e, ''); return; }
        var h = T.pos.secs[G.meta.uid] || 0, n = h + (T.s === 'buy' ? 1 : -1) * (+T.q || 0);
        function w(q) { return q ? (q < 0 ? 'шорт ' : '') + f0(q) + NB + X.unit() : 'нет'; }
        set(e, '<div><span>Сейчас у вас</span><b data-money>' + w(h) + '</b></div><div><span>После сделки</span><b data-money>' + w(G.fut ? n : Math.max(0, n)) + '</b></div><div><span>Свободные деньги</span><b data-money>' + rub(T.pos.money) + '</b></div>');
    }

    // ---------- всплывающие окошки: звёздочка и срок прибыли ----------
    // само окошко общее с левым меню (sbPop в js/sidebar-ctx.js)
    function popPer(b) {
        var P = per();
        window.sbPop.open('per', b, Object.keys(PF.rbPeriods).map(function (k) { return '<button type="button" data-p="pp" data-v="' + k + '" aria-pressed="' + (P.k === k) + '"><span>' + up1(PF.rbPeriods[k][0]) + '</span>' + (P.k === k ? I(IC.tick) : '') + '</button>'; }).join(''));
    }
    // в каком списке бумага лежит: в хранилище она может быть записана коротко или полностью
    function inList(L) { return L.filter(function (x) { return same(x, G.t); })[0]; }
    function popStar(b, again) {
        var k = X.marks(), a = inList(k.list()), mk = a ? k.mark(a) : '';
        window.sbPop.open('star', b, '<p>' + esc(X.nameOf(G.t)) + ': в каких списках</p>' + lists().map(function (l) {
            var L = l.id === 'all' ? k.list() : l.t, o = !!inList(L);
            return '<button type="button" data-p="inl" data-v="' + esc(l.id) + '" aria-pressed="' + o + '"><i class="bx">' + (o ? I(IC.tick) : '') + '</i><span>' + esc(l.n) + '</span><small>' + L.length + '</small></button>';
        }).join('') + '<p>Метка</p><div class="mk">' + k.kinds.map(function (x) { return '<button type="button" data-p="mark" data-v="' + x + '" style="--c:' + X.MC[x] + '" aria-pressed="' + (mk === x) + '">' + esc(k.name(x)) + '</button>'; }).join('') + '</div>', again);
    }
    function star(again) { var b = N.stage.querySelector('[data-tv="star"]'); if (b) popStar(b, again === true); }

    // ---------- действия ----------
    function redo() { D = null; tabs(); blocks(); strip(); comp(); if (!G.t) X.paintStage(); }
    function shut() { if (G.t) X.closeTv(); }
    function act(p, v, b) {
        var k = X.marks(), t;
        D = null;
        if (p === 'go') {                                   // листаем к группе
            var B = b.parentNode, A = Array.prototype.slice.call(B.querySelectorAll('[data-p="go"]')), i = A.indexOf(b);
            B.scrollTo({ top: i ? b.nextElementSibling.offsetTop - B.offsetTop - (i + 1) * KH : 0, behavior: window.matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
        } else if (p === 'pop') popPer(b);
        else if (p === 'pp') { window.sbPop.close(); PF.rbPeriod(v); redo(); about(); X.focusIn(N.wide, '.pc [data-v="per"]'); }
        else if (p === 'abt') { INFO = v === '1'; X.tvHead(); X.focusIn('tb', '[data-p="abt"][data-v="' + (INFO ? 1 : 0) + '"]'); }
        else if (p === 'inl' || p === 'mark') {
            t = inList(k.list()) || fid(G.t);
            if (p === 'mark') k.setMark(t, k.mark(t) === v ? '' : v);
            else { var l = lists().filter(function (x) { return x.id === v; })[0], has = inList(v === 'all' ? k.list() : l.t); if (has) k.del(has, v); else k.add(t, v); }
            X.tvHead(); comp(); star(true);
            X.focusIn(window.sbPop.el(), '[data-p="' + p + '"][data-v="' + v + '"]');
        }
        else if (p === 'lst') { S.list = v; X.save(); comp(); }
        else if (p === 'newl' || p === 'ren') { ED = p === 'ren' ? { id: S.list, v: curList().n } : { v: '' }; comp(); N.comp.querySelector('.p-ls input').focus(); }
        else if (p === 'edno') edit(null);
        else if (p === 'dell') { var x = curList(); k.drop(x.id); S.list = 'all'; X.save(); comp(); PF.toast('Список «' + x.n + '» удалён, бумаги остались в общем'); }
        else if (p === 'pay' || p === 'ret') { if (p === 'pay' && !year().L.length && !data().pay.wait) p = 'cap'; shut(); X.setS('mode', p); X.focusIn('tabs', '[data-v="' + p + '"]'); }
        else if (p === 'reb') { X.setS('view', 'reb'); X.focusIn(N.comp, '[data-p="view"][data-v="reb"]'); }
        else if (p === 'tk') X.openTv(v, +b.getAttribute('data-n') || 0);
        else if (p === 'cls') { shut(); X.cls(X.cls() === v ? '' : v); S.view = 'pap'; X.save(); redo(); X.focusIn(N.comp, '[data-p="cls"][data-v="' + X.cls() + '"]'); }
        else if (p === 'view') { ED = null; X.setS('view', v); X.focusIn(N.comp, '[data-p="view"][data-v="' + v + '"]'); }
        else if (p === 'cm') { CM = v; X.paintStage(); X.focusIn('plot', '[data-v="' + v + '"]'); }
        else if (p === 'nw') PF.nwOpen(v);
        else if (p === 'eye') { window.pfxToggleSums(); }
        else if (p === 'edit') window.pfxPortSettings(v);
        else if (p === 'new') window.pfAddPortfolio();
        else if (p === 'imp') window.sbImport();
        else if (p === 'brk') window.brokerConnect.open();
    }
    function edit() { ED = null; var a = document.activeElement; if (a && N.comp.contains(a)) a.blur(); comp(); }
    document.addEventListener('submit', function (e) {
        if (!e.target.matches('.ovx .p-ls')) return;
        e.preventDefault();
        var v = e.target.querySelector('input').value.trim();
        if (!v || !ED) return;
        if (ED.id) X.marks().rename(ED.id, v); else S.list = X.marks().newList(v) || 'all';
        X.save(); edit();
    });
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && ED && N.comp && N.comp.contains(e.target)) { edit(); e.stopImmediatePropagation(); }
    }, true);

    X.use({
        make: make, place: place, size: size, paint: paint, tabs: tabs, stage: stage, comp: comp, capBar: capBar, act: act, star: star, tvSwitch: tvSwitch, about: about, tkHead: tkHead, tkAfter: tkAfter,
        open: function () { D = null; INFO = false; X.tvHead(); size(); blocks(); strip(); comp(); },
        close: function () { D = null; INFO = false; about(); size(); blocks(); strip(); comp(); },
        setS: function (k) { D = null; if (k === 'view') { comp(); X.watch(); } else redo(); }
    });
    // новость прочитали или ленту дозагрузили
    PF.ovxNews = function () { if (PF.ovxBigOn()) { D = null; strip(); comp(); } };
})();
