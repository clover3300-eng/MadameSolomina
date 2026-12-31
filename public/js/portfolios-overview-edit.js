// ======================================================================
// portfolios-overview-edit.js — «Соберите портфель» и «Настроить портфель» на «Обзоре»:
// один экран на месте страницы. Слева бумаги, справа итог, цель и сохранение.
// ----------------------------------------------------------------------
// Правят КОПИЮ (Z): в хранилище она попадает только по кнопке «Сохранить». Уходят с
// несохранёнными правками — спрашиваем. Бумага с несколькими покупками не склеивается:
// каждая покупка остаётся своей строкой, иначе пропали бы даты и цены.
//
// Портфель брокера наполняет счёт: у него здесь меняют только название, цвет и цель.
//
// Поля ввода перерисовывать нельзя (курсор и набранное пропадут), поэтому после ввода
// обновляем только итог (up), а целиком строим экран на действиях (build).
// ======================================================================
(function () {
    'use strict';
    var PF = window.PF, X = PF.ovx, V = PF.ovs, C = PF.ovc, O = PF.ovg, G = X.G, N = X.N, I = X.I, IC = X.IC, NB = X.NB;
    var esc = PF.esc, set = X.set, f0 = X.f0, rub = X.rub, pc1 = X.pc1, pct = X.pct, pl = X.pl;
    var FIND = '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', FILE = '<path d="M12 14V4M8 7.5l4-4 4 4M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/>';
    var POP = ['SBER', 'LKOH', 'YDEX', 'T', 'OZON', 'TATN', 'GAZP', 'PLZL', 'NVTK'], DIVS = ['LKOH', 'SBER', 'TATN', 'T', 'PHOR'];
    var Z = null, A = null, B = null;      // копия портфеля и две карточки экрана
    var was = '', add = false, kind = 'stk', q0 = '', ask = '', next = null, idea = null, show = {}, dirtyUi = true;

    function W() { return PF.ovw; }
    function on() { return !!Z; }
    function num(s) { return +String(s).replace(/\s/g, '').replace(',', '.').replace(/[^\d.]/g, '') || 0; }
    function r2(v) { return Math.round(v * 100) / 100; }
    function stamp() { return JSON.stringify([Z.nt ? Z.name : '', Z.color, +Z.cash || 0, Z.targetBond == null ? null : +Z.targetBond, Z.st, Z.gt, Z.broker ? 0 : Z.holdings.map(function (h) { return [h.ticker, h.lots.map(function (l) { return [l.buyDate, l.buyPrice, l.qty]; })]; })]); }
    function dirty() { return on() && stamp() !== was; }
    function bond(t) { return !!C.det(t) || /^SU\d{5}/.test(t) || PF.rbOfzMarket().some(function (b) { return C.fid(b.t) === C.fid(t); }); }
    function ofz(t) { return C.ofz().filter(function (a) { return X.same(a.t, t); })[0]; }
    // чистая цена сейчас: у облигации без накопленного купона, как её и записывают в покупку
    function price(t, b) {
        var o = b && ofz(t), p = o ? o.unit - C.nkd(t) : b ? X.priceOf(t).p : PF.rbStkPriceOf(t) || X.priceOf(t).p;
        return p > 0 ? r2(p) : 0;
    }

    // ---------- открыть, уйти, сохранить ----------
    function open(id, buys) {
        var p = id && PF.findPf(id), c;
        if (Z) { if (!leave(function () { open(id, buys); })) return; }
        if (!p && PF.store.items.length >= PF.MAX_CARDS) { PF.toast('Можно держать ' + pl(PF.MAX_CARDS, 'портфель', 'портфеля', 'портфелей') + '. Удалите ненужный, чтобы создать новый', true); return; }
        if (window.sbPop.key) window.sbPop.close();
        O.drop(); PF.ovi.close();
        if (G.t) X.closeTv();
        if (p) { c = V.withBuys(p, []); c.pid = p.id; c.nt = 1; c.n0 = p.name; }
        else {
            c = PF.makePortfolio(' ');
            c.id += '~'; c.name = ''; c.pid = ''; c.nt = 0; c.targetBond = null;
        }
        Z = c; was = stamp(); add = false; q0 = ''; ask = ''; next = null; idea = null; show = {}; dirtyUi = true;
        if (buys && buys.length) {
            var w = V.withBuys(p, buys), s = buys.reduce(function (a, x) { return a + x.s; }, 0);
            Z.holdings = w.holdings; Z.cash = Math.max(0, r2((+Z.cash || 0) - s));
            buys.forEach(function (x) { Z.holdings.forEach(function (h) { if (X.same(h.ticker, x.t) && h.lots.length > 1) show[h.id] = 1; }); });
        }
        O.edit = { get: function () { return Z; }, goal: function (o) { ['st', 'gt', 'targetBond'].forEach(function (k) { if (o[k] === undefined) delete Z[k]; else Z[k] = o[k]; }); right(); } };
        W().paint();
        var f = A.querySelector('.m-q input'); if (f) f.focus({ preventScroll: true });
        window.scrollTo(0, 0);
    }
    function shut() { Z = null; O.edit = null; ask = ''; next = null; if (N.wide) N.wide.classList.remove('mk'); }
    // можно ли уходить: правок нет — да; есть — спросим, а f выполним после ответа
    function leave(f) {
        if (!Z) return true;
        if (!dirty()) { shut(); return true; }
        ask = 'leave'; next = f || null; right();
        X.focusIn(B, '[data-p="mlv"]');
        return false;
    }
    function exit(f) { if (leave(f)) { if (f) f(); else W().paint(); } }
    function save() {
        Z.holdings.forEach(function (h) { h.lots = h.lots.filter(function (l) { return +l.qty > 0; }); });
        Z.holdings = Z.holdings.filter(function (h) { return h.lots.length; });
        if (!Z.pid && !Z.holdings.length) { build(); return; }
        var p = Z.pid ? PF.findPf(Z.pid) : null, nw = !p, z = Z, name = (Z.nt && Z.name.trim() || auto()).slice(0, 24);
        if (nw) { p = PF.makePortfolio(name); PF.store.items.push(p); }
        p.name = name; p.color = z.color;
        ['st', 'gt'].forEach(function (k) { if (z[k] === undefined) delete p[k]; else p[k] = z[k]; });
        p.targetBond = z.targetBond == null ? null : z.targetBond;
        if (!p.broker) { p.holdings = z.holdings; p.cash = +z.cash || 0; }
        shut();
        PF.saveStore();
        PF.pfInvalidateCharts(p.id);
        PF.ensureQuotes(true);
        if (nw) { X.S.mode = 'cap'; X.S.view = 'pap'; }
        W().scope(p.id);
        PF.renderPortfolios();
        PF.toast(nw ? 'Портфель «' + name + '» создан' : 'Сохранено');
    }

    // ---------- названия и готовые наборы ----------
    // пока человек не назвал портфель сам, называем по составу
    function auto() {
        var L = Z.holdings, b = L.filter(function (h) { return h.type === 'bond'; }).length, n, k = 2, o, m = {};
        if (!L.length) return 'Новый портфель';
        L.forEach(function (h) { (h.type === 'bond' && C.months(h.ticker) || []).forEach(function (i) { m[i] = 1; }); });
        n = o = idea ? idea.n : b === L.length ? Object.keys(m).length === 12 ? 'Каждый месяц' : 'Облигации' : b ? 'Акции и облигации' : 'Акции';
        while (PF.store.items.some(function (p) { return p.name === o && p.id !== Z.pid; })) o = n + ' ' + k++;
        return o;
    }
    // наборы собирает та же стратегия, что советует, куда вложить деньги
    function ideas() {
        function via(o, s) { return V.invest(Object.assign({ id: '~', holdings: [], cash: 0 }, o), { sum: s, pk: null, auto: true }).X; }
        return [
            { n: 'Выплаты каждый месяц', d: 'ОФЗ с купонами в разные месяцы, чтобы закрыть год', st: 'month', f: function (s) { return via({ st: 'month' }, s); } },
            { n: 'Дивиденды', d: 'Компании, которые платят регулярно, поровну', st: null, gt: 'eq', f: function (s) {
                return DIVS.map(function (t) { var u = price(t), l = C.lot(t), q = u ? Math.round(s / DIVS.length / u / l) * l : 0; return { t: t, n: X.nameOf(t), b: false, q: q, unit: u, s: q * u }; }).filter(function (x) { return x.q > 0; });
            } },
            { n: 'Акции и облигации', d: 'Лучшие акции каждого эшелона и ОФЗ, облигаций 40%', st: 'grow', goal: 40, f: function (s) { return via({ st: 'grow', targetBond: 40 }, s); } }
        ];
    }
    function fill(s) {
        var L = idea.f(s);
        if (!L.length) return false;
        Z.holdings = V.withBuys({ id: '', holdings: [] }, L).holdings;
        return true;
    }

    // ---------- бумаги ----------
    function hold(id) { return Z.holdings.filter(function (h) { return h.id === id; })[0]; }
    function lotOf(h, id) { return h && h.lots.filter(function (l) { return l.id === id; })[0]; }
    function cost(h, l) { return ((+l.buyPrice || 0) + (h.type === 'bond' ? +l.nkd || 0 : 0)) * (+l.qty || 0); }
    function put(t) {
        var b = bond(t), h = Z.holdings.filter(function (x) { return X.same(x.ticker, t); })[0], p = price(t, b), n = b ? r2(C.nkd(t)) : 0, k = b ? 1 : C.lot(t);
        var l = { id: PF.genId('l'), buyDate: PF.todayStr(), buyPrice: p, qty: Math.ceil((p > 0 && p < 100 ? 100 : 10) / k) * k, nkd: n, priceFromApi: true, nkdFromApi: b };
        if (h) { h.lots.push(l); show[h.id] = 1; }
        else { h = { id: PF.genId('h'), ticker: t, name: PF.lookupName(t, b ? 'bond' : 'stock'), type: b ? 'bond' : 'stock', lots: [l], potAtBuy: b ? null : V.pot(t) }; Z.holdings.push(h); }
        idea = null; add = false; q0 = '';
        if (!p) ondate(h, l);
        build();
        var f = A.querySelector('[data-l="' + l.id + '"] input');
        if (f) { f.focus({ preventScroll: true }); f.select(); f.closest('.m-r').scrollIntoView({ block: 'nearest' }); }
    }
    // цену и накопленный купон на день покупки берём с биржи, если цену не вписали руками
    function ondate(h, l) {
        var d = l.buyDate;
        function ok() { return Z && l.buyDate === d && Z.holdings.indexOf(h) >= 0; }
        if (l.priceFromApi) PF.lookupHistPrice(h.ticker, h.type, d, function (p) {
            if (!ok() || !l.priceFromApi || !(p > 0)) return;
            l.buyPrice = r2(p);
            var f = A.querySelector('[data-l="' + l.id + '"] [data-m="buyPrice"]');
            if (f && f !== document.activeElement) f.value = String(l.buyPrice).replace('.', ',');
            up(h, l);
        });
        if (h.type === 'bond') PF.lookupHistNkd(h.ticker, d, function (n) { if (ok() && n != null) { l.nkd = r2(n); l.nkdFromApi = true; up(h, l); } });
    }

    // ---------- слева: бумаги ----------
    function inp(l, k, n, v, more) { return '<label><input data-m="' + k + '" autocomplete="off" value="' + esc(v) + '" aria-label="' + esc(n) + '" ' + more + '></label>'; }
    function lotRow(h, l, i) {
        var n = X.nameOf(h.ticker), one = i < 0;
        return '<div class="m-r ' + (one ? '' : 'sub') + '" data-h="' + h.id + '" data-l="' + l.id + '"><span><b>' + (one ? esc(n) : 'Покупка ' + (i + 1)) + '</b>' + (one ? '<small>' + esc(X.short(h.ticker)) + '</small>' : '') + '</span>' +
            inp(l, 'qty', n + ': сколько штук', l.qty || '', 'inputmode="numeric"') + inp(l, 'buyPrice', n + ': цена покупки', l.buyPrice ? String(l.buyPrice).replace('.', ',') : '', 'inputmode="decimal" placeholder="цена"') +
            inp(l, 'buyDate', n + ': дата покупки', l.buyDate || '', 'type="date" max="' + PF.todayStr() + '"') +
            '<b class="su" data-money>' + rub(cost(h, l)) + '</b><button type="button" data-p="mdel" data-v="' + l.id + '" title="' + (one ? 'Убрать ' + esc(n) : 'Убрать эту покупку') + '" aria-label="' + (one ? 'Убрать ' + esc(n) : 'Убрать эту покупку') + '">' + I(IC.x) + '</button></div>';
    }
    function sumRow(h, ro) {
        var a = PF.aggHolding(h), n = X.nameOf(h.ticker), s = h.lots.reduce(function (z, l) { return z + cost(h, l); }, 0), o = show[h.id], k = h.lots.length;
        return '<div class="m-r all" data-h="' + h.id + '"><span><b>' + esc(n) + '</b><small>' + (ro || k < 2 ? esc(X.short(h.ticker)) : '<button type="button" data-p="mlt" data-v="' + h.id + '" aria-expanded="' + !!o + '">' + pl(k, 'покупка', 'покупки', 'покупок') + I(o ? '<path d="m7 14 5-5 5 5"/>' : O.CHV) + '</button>') + '</small></span>' +
            '<span class="q" data-money>' + f0(a.qty) + '</span><span class="a" data-money="off">' + String(r2(a.avgPrice)).replace('.', ',') + '</span><span>' + (k > 1 ? 'в среднем' : a.firstDate ? new Date(a.firstDate).toLocaleDateString('ru-RU', { timeZone: 'UTC' }) : '') + '</span><b class="su" data-money>' + rub(s) + '</b>' + (ro ? '<span></span>' : '<button type="button" data-p="mdel" data-v="' + h.id + '" title="Убрать ' + esc(n) + '" aria-label="Убрать ' + esc(n) + '">' + I(IC.x) + '</button>') + '</div>' +
            (o && !ro && k > 1 ? h.lots.map(function (l, i) { return lotRow(h, l, i); }).join('') : '');
    }
    function field() { return '<div class="m-q">' + I(FIND) + '<input autocomplete="off" placeholder="Название или тикер: Сбербанк, SBER, 26238" aria-label="Найти бумагу"><div class="mqr" hidden></div></div>'; }
    function left() {
        var E = !Z.holdings.length, ro = !!Z.broker, n = Z.holdings.length, h = '<div class="m-h"><h2>' + (Z.pid ? 'Бумаги портфеля <small>' + n + '</small>' : 'Соберите портфель') + '</h2>' +
            (ro ? '' : (Z.pid ? '' : '<button type="button" data-p="mbk">' + I(IC.key) + 'Взять у брокера</button>') + '<button type="button" data-p="mfl" title="CSV с колонками: тикер, дата, цена, количество">' + I(FILE) + 'Из файла</button>') + '</div>';
        if (ro) h += '<p class="m-ro">Бумаги и деньги приходят со счёта брокера и обновляются сами. Здесь меняют название, цвет и цель.</p>';
        if (E) h += ro ? '' : field() + '<div class="m-b"><h3>Готовый набор</h3><div class="m-i">' + ideas().map(function (o, i) {
            var L = o.f(3e5), y = L.reduce(function (s, x) { var d = x.b && C.det(x.t); return s + (x.b ? (d ? (+d.couponValue || 0) * (+d.freq || 0) : 0) : C.divYear(x.t)) * x.q; }, 0);
            return '<button type="button" data-p="mid" data-v="' + i + '"' + (L.length ? '' : ' disabled') + '><b>' + o.n + '</b><span>' + o.d + '</span><em>' + (L.length ? pl(L.length, 'бумага', 'бумаги', 'бумаг') + (y > 0 ? ', около ' + f0(Math.round(y / 120) * 10) + NB + '₽ в месяц с 300' + NB + '000' + NB + '₽' : '') : 'загружаем цены') + '</em></button>';
        }).join('') + '</div><h3>Или по одной</h3><div class="m-p">' + POP.concat(C.ofz().slice(0, 3).map(function (a) { return a.t; })).map(function (t) {
            var p = price(t, bond(t));
            return '<button type="button" data-p="mad" data-v="' + esc(t) + '" title="Добавить ' + esc(X.nameOf(t)) + '">' + I(O.PLUS) + '<span>' + esc(X.nameOf(t)) + '</span><small class="num" data-money="off">' + (p ? X.fp(p, t) : '') + '</small></button>';
        }).join('') + '</div></div>';
        else h += '<div class="m-r m-c"><span>' + (n > 7 ? '<label class="mf">' + I(FIND) + '<input autocomplete="off" placeholder="Найти в портфеле" aria-label="Найти бумагу в портфеле" value="' + esc(q0) + '"></label>' : 'Бумага') + '</span><span>Сколько</span><span>Цена, ₽</span><span>Когда купили</span><span>Сумма</span><span></span></div>' +
            '<div class="m-b l">' + Z.holdings.map(function (x) { return ro || x.lots.length > 1 ? sumRow(x, ro) : lotRow(x, x.lots[0], -1); }).join('') + '<div class="mf0" hidden></div></div>' +
            (ro ? '' : '<div class="m-f">' + (add ? field() : '<button type="button" class="m-a" data-p="mka">' + I(O.PLUS) + '<span>Добавить бумагу</span></button>') + '</div>');
        var b = A.querySelector('.m-b'), y0 = b ? b.scrollTop : 0;
        A.__h = '';
        set(A, h);
        b = A.querySelector('.m-b'); if (b) b.scrollTop = y0;
        sift();
        if (add) find();
    }
    // поиск по бумагам портфеля: строки прячем, введённое в них остаётся
    function sift() {
        var z = A.querySelector('.mf0'), q = q0.trim().toLowerCase(), n = 0;
        if (!z) return;
        Array.prototype.forEach.call(A.querySelectorAll('.m-b .m-r'), function (e) { var h = hold(e.getAttribute('data-h')), ok = !q || (h.ticker + ' ' + X.nameOf(h.ticker)).toLowerCase().indexOf(q) >= 0; e.hidden = !ok; if (ok) n++; });
        z.hidden = !!n;
        if (!n) z.innerHTML = '<p>В портфеле нет «' + esc(q0.trim()) + '»</p>' + (Z.broker ? '' : '<button type="button" data-p="mkf">Найти среди всех бумаг</button>');
    }
    // поиск по всем бумагам
    function all() {
        var m = {}, L = [];
        C.ofz().forEach(function (a) { m[C.fid(a.t)] = 1; L.push({ t: a.t, n: a.n, b: 1 }); });
        (window.stkAllCompanies ? window.stkAllCompanies() : []).forEach(function (c) { if (c && c.ticker && !m[c.ticker]) { m[c.ticker] = 1; L.push({ t: c.ticker, n: c.name || c.ticker }); } });
        V.TIER.forEach(function (e, i) { V.cands(i).forEach(function (a) { if (!m[a.t]) { m[a.t] = 1; L.push({ t: a.t, n: a.n }); } }); });
        return L;
    }
    function rank(x, q) { var t = x.t.toLowerCase(), n = String(x.n).toLowerCase(); return t === q ? 0 : t.indexOf(q) === 0 || n.indexOf(q) === 0 ? 1 : (t + ' ' + n).indexOf(q) >= 0 ? 2 : 9; }
    function find() {
        var i = A.querySelector('.m-q input'), r = A.querySelector('.mqr');
        if (!i) return;
        var q = i.value.trim().toLowerCase(), L = all(), st;
        r.hidden = !q && !add;
        if (r.hidden) return;
        function own(t) { return Z.holdings.some(function (h) { return X.same(h.ticker, t); }); }
        L = q ? L.map(function (x) { return [rank(x, q), x]; }).filter(function (x) { return x[0] < 9; }).sort(function (a, b) { return a[0] - b[0]; }).map(function (x) { return x[1]; })
            : L.filter(function (x) { return !!x.b === (kind === 'bnd') && !own(x.t) && (x.b || V.pot(x.t) != null); }).sort(function (a, b) { return a.b ? 0 : V.pot(b.t) - V.pot(a.t); });
        L = L.slice(0, 6);
        st = L.some(function (x) { return !x.b && V.ecOf(x.t) >= 0; });
        r.innerHTML = '<div class="mq-h">' + (q ? '<span>Нашли</span>' : [['stk', 'Акции'], ['bnd', 'ОФЗ']].map(function (k) { return '<button type="button" data-p="mkc" data-v="' + k[0] + '" aria-pressed="' + (kind === k[0]) + '">' + k[1] + '</button>'; }).join('')) + (st ? O.ask() : '') + '</div>' +
            (L.length ? L.map(function (x, j) {
                var o = x.b ? ofz(x.t) : null, e = x.b ? -1 : V.ecOf(x.t), pt = x.b ? null : V.pot(x.t), p = price(x.t, x.b);
                return '<button type="button" data-p="mad" data-v="' + esc(x.t) + '" class="mq-r ' + (j ? '' : 'hl') + '"><span><b>' + esc(x.n) + '</b><small>' + esc(X.short(x.t)) + (o && o.till ? ', до ' + W().till(o.t) : e >= 0 ? ', ' + V.TIER[e][0] + ' эшелон' : '') + '</small></span><span><b class="num" data-money="off">' + (own(x.t) ? 'докупить' : p ? X.fp(p, x.t) : '—') + '</b><small>' + (o ? pc1(o.y) + ' годовых' : pt != null ? 'потенциал ' + pct(pt, 0) : '') + '</small></span></button>';
            }).join('') : '<p>' + (q ? 'Такой бумаги нет. Проверьте тикер.' : 'Список ещё загружается.') + '</p>');
    }

    // ---------- справа: итог, цель, сохранение ----------
    function total() {
        var c = X.calc([Z]), P = W().per(), pd = 0;
        if (!c.L.length) return '';
        c.L.forEach(function (r) { var e = r.b && r.q ? C.econ(r.t, r.inv / r.q) : null; pd += r.b ? e ? e.perDay * r.q : 0 : C.divYear(r.t) * r.q / 365; });
        return '<div><span>Всего сейчас</span><b data-money>' + rub(c.val + c.cash) + '</b></div>' + (pd > 0 ? '<div><span>' + (c.bond ? 'Прибыль ' : 'Дивиденды ') + P.n + '</span><b data-money>' + rub(pd * P.m) + '</b></div>' : '');
    }
    function right() {
        var E = !Z.holdings.length, a = document.activeElement, sel = a && B.contains(a) ? X.selOf(a) : '', ro = !!Z.broker, h;
        h = '<div class="m-n"><button type="button" data-p="pop" data-v="clr" title="Цвет портфеля" aria-label="Цвет портфеля" aria-haspopup="true">' + W().dot(Z) + '</button><input data-k="name" maxlength="24" autocomplete="off" aria-label="Название портфеля" placeholder="Название" value="' + esc(Z.nt ? Z.name : auto()) + '"></div>' +
            '<div class="m-g">' + O.html([Z], 1) + '</div><div class="m-l">' + (idea ? '<label><span>Сколько вложить</span><input data-k="sum" inputmode="numeric" autocomplete="off" value="' + f0(idea.sum) + '"><u>₽</u></label>' : '') +
            (ro ? '' : '<label><span>Свободные деньги</span><input data-k="cash" inputmode="numeric" autocomplete="off" placeholder="нет" value="' + (Z.cash ? f0(Z.cash) : '') + '"><u>₽</u></label>') + '</div><div class="m-t">' + total() + '</div><div class="m-z">';
        if (ask === 'leave') h += '<p>' + (Z.pid ? 'Есть несохранённые изменения.' : 'Портфель ещё не создан.') + ' Выйти без сохранения?</p><div><button type="button" data-p="mno">Остаться</button><button type="button" class="go" data-p="mlv">Выйти</button></div>';
        else if (ask === 'del') h += '<p>Удалить «' + esc(Z.n0) + '»? Вернуть его будет нельзя. Бумаги у брокера останутся.</p><div><button type="button" data-p="mno">Оставить</button><button type="button" class="rd" data-p="mdy">Удалить</button></div>';
        else h += '<div class="b2"><button type="button" data-p="mx">Отмена</button><button type="button" class="go" data-p="mok"' + (E && !Z.pid ? ' disabled' : '') + '>' + (Z.pid ? 'Сохранить' : 'Создать портфель') + '</button></div>' +
            (Z.pid ? '<div class="dl"><button type="button" data-p="mhd" title="Портфель уйдёт из общих цифр, бумаги останутся">Скрыть</button><button type="button" data-p="mdd">' + (ro ? 'Отключить импорт' : 'Удалить портфель') + '</button></div>' : E ? '<p>Добавьте хотя бы одну бумагу.</p>' : '');
        B.__h = '';
        set(B, h + '</div>');
        ring();
        if (sel) X.focusIn(B, sel);
    }
    function ring() { O.still(B.querySelector('.p-rw > svg'), [Z]); }
    // числа поменялись, поля на месте
    function up(h, l) {
        if (!Z || !B) return;
        if (h && l) {
            var e = A.querySelector('[data-l="' + l.id + '"] .su'); if (e) e.textContent = rub(cost(h, l));
            var a = h.lots.length > 1 && A.querySelector('.all[data-h="' + h.id + '"]');
            if (a) { var g = PF.aggHolding(h); a.querySelector('.q').textContent = f0(g.qty); a.querySelector('.a').textContent = String(r2(g.avgPrice)).replace('.', ','); a.querySelector('.su').textContent = rub(h.lots.reduce(function (z, x) { return z + cost(h, x); }, 0)); }
        }
        var act = document.activeElement;
        if (!O.dragging() && !(act && act.classList && act.classList.contains('hd') && B.contains(act))) set(B.querySelector('.m-g'), O.html([Z], 1));
        ring();
        set(B.querySelector('.m-t'), total());
        var n = B.querySelector('[data-k="name"]'); if (!Z.nt && n !== document.activeElement) n.value = auto();
    }
    function build() { left(); right(); }
    function paint() {
        if (!A) {
            A = document.createElement('section'); A.className = 'card mk1'; A.setAttribute('aria-label', 'Бумаги портфеля');
            B = document.createElement('section'); B.className = 'card mk2'; B.setAttribute('aria-label', 'Итог и цель');
        }
        if (A.parentNode !== N.wide) { N.wide.appendChild(A); N.wide.appendChild(B); }
        N.wide.classList.add('mk');
        if (dirtyUi) { dirtyUi = false; build(); return; }
        // пришли цены: пустой экран показывает наборы и цены, его можно построить заново
        if (!Z.holdings.length && !A.contains(document.activeElement)) left(); else if (!Z.holdings.length && !A.querySelector('.m-q input').value) { left(); A.querySelector('.m-q input').focus({ preventScroll: true }); }
        up();
    }
    function back() {
        return '<h1 class="p-vh">' + (Z.pid ? 'Настройка портфеля' : 'Новый портфель') + '</h1><button type="button" class="s-b" data-p="mx">' + I(IC.back) + 'К обзору</button><span class="m-tt">' + (Z.pid ? 'Настройка: ' + esc(Z.n0) : 'Новый портфель') + '</span>';
    }

    // ---------- файл со сделками ----------
    function file() {
        var i = document.createElement('input');
        i.type = 'file'; i.accept = '.csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain';
        i.onchange = function () {
            var r = new FileReader(), z = Z;
            if (!i.files[0]) return;
            r.onload = function () {
                if (Z !== z || !z) return;
                var x = PF.parseTradesCsv(r.result);
                if (!x.rows.length) { PF.toast('В файле не нашлось сделок. Нужны колонки: тикер, дата, цена, количество', true); return; }
                PF.mergeRowsIntoPf(Z, x.rows);
                idea = null;
                Z.holdings.forEach(function (h) { h.lots.forEach(function (l) { if (!(l.buyPrice > 0)) { l.priceFromApi = true; ondate(h, l); } }); });
                build();
                PF.toast('Добавили ' + pl(x.rows.length, 'покупку', 'покупки', 'покупок') + (x.skipped ? ', пропустили строк: ' + x.skipped : '') + '. Проверьте и сохраните');
            };
            r.onerror = function () { PF.toast('Файл не прочитался', true); };
            r.readAsText(i.files[0]);
        };
        i.click();
    }

    // ---------- действия ----------
    function act(p, v) {
        if (!Z) return false;
        if (p === 'mx') exit(null);
        else if (p === 'mlv') { var f = next; shut(); if (f) f(); else W().paint(); }
        else if (p === 'mno') { ask = ''; next = null; right(); X.focusIn(B, '[data-p="mok"]'); }
        else if (p === 'mok') save();
        else if (p === 'mdd') { if (Z.broker) { var id0 = Z.pid; exit(function () { W().paint(); window.pfBrokerPfDetach(id0); }); } else { ask = 'del'; right(); X.focusIn(B, '[data-p="mno"]'); } }
        else if (p === 'mdy') { var id = Z.pid; shut(); if (X.S.scope === id) W().scope('all'); window.pfDeleteYes(id); }
        else if (p === 'mhd') { var i2 = Z.pid; exit(function () { if (X.S.scope === i2) W().scope('all'); window.pfToggleHidden(i2); }); }
        else if (p === 'mka') { add = true; left(); X.focusIn(A, '.m-q input'); }
        else if (p === 'mkf') { var q = q0; q0 = ''; add = true; left(); var n = A.querySelector('.m-q input'); n.value = q.trim(); find(); n.focus({ preventScroll: true }); }
        else if (p === 'mkc') { kind = v; find(); X.focusIn(A, '.m-q input'); }
        else if (p === 'mad') put(v);
        else if (p === 'mid') {
            var o = ideas()[+v]; idea = o; idea.sum = 3e5;
            if (!fill(3e5)) { idea = null; return true; }
            Z.st = o.st; if (o.gt) Z.gt = o.gt; else delete Z.gt;
            Z.targetBond = o.goal == null ? null : o.goal;
            build(); X.focusIn(B, '[data-k="sum"]');
        }
        else if (p === 'mlt') { if (show[v]) delete show[v]; else show[v] = 1; left(); X.focusIn(A, '[data-p="mlt"][data-v="' + v + '"]'); }
        else if (p === 'mdel') {
            Z.holdings.forEach(function (h) { h.lots = h.id === v ? [] : h.lots.filter(function (l) { return l.id !== v; }); });
            Z.holdings = Z.holdings.filter(function (h) { return h.lots.length; });
            idea = null; build(); X.focusIn(A, '.m-a,.m-q input');
        }
        else if (p === 'mcl') { window.sbPop.close(); Z.color = v; right(); X.focusIn(B, '[data-v="clr"]'); }
        else if (p === 'mfl') file();
        else if (p === 'mbk') exit(function () { W().paint(); if (PF.brokerPfAlive()) window.pfBrokerPfImport(); else window.brokerConnect.open(); });
        else return false;
        return true;
    }
    function pop(v, b) {
        if (v !== 'clr' || !Z) return false;
        window.sbPop.open('clr', b, '<div class="bgs">' + PF.COLORS.map(function (c) { var o = PF.colorVal(Z.color) === c.v; return '<button type="button" data-p="mcl" data-v="' + c.id + '" style="background:' + c.v + ';color:#fff" aria-pressed="' + o + '" aria-label="Цвет портфеля">' + (o ? I(IC.tick) : '') + '</button>'; }).join('') + '</div>');
        return true;
    }

    // ---------- ввод и клавиши ----------
    function mine(e) { return Z && e.target.closest && e.target.closest('.ovx .mk1,.ovx .mk2'); }
    document.addEventListener('input', function (e) {
        if (!mine(e)) return;
        var i = e.target, k = i.getAttribute('data-m'), w = i.getAttribute('data-k'), r = i.closest('.m-r');
        if (k) {
            var h = hold(r.getAttribute('data-h')), l = lotOf(h, r.getAttribute('data-l'));
            if (!l) return;
            if (k === 'buyDate') { if (!i.value || i.value > PF.todayStr() || i.value < '1995-01-01') return; l.buyDate = i.value; ondate(h, l); }
            else if (k === 'qty') { l.qty = Math.floor(num(i.value)); if (idea) { idea = null; var s = B.querySelector('[data-k="sum"]'); if (s) s.closest('label').remove(); } }
            else { l.buyPrice = num(i.value); l.priceFromApi = false; }
            up(h, l);
        }
        else if (w === 'name') { Z.nt = i.value.trim() ? 1 : 0; Z.name = i.value.trim(); }
        else if (w === 'cash') { Z.cash = r2(num(i.value)); up(); }
        else if (w === 'sum') { idea.sum = num(i.value); if (idea.sum > 999 && fill(idea.sum)) { left(); up(); } }
        else if (i.closest('.mf')) { q0 = i.value; sift(); }
        else if (i.closest('.m-q')) find();
    });
    document.addEventListener('change', function (e) { if (mine(e) && /^(cash|sum)$/.test(e.target.getAttribute('data-k') || '')) { var v = num(e.target.value); e.target.value = v ? f0(v) : ''; } });
    document.addEventListener('click', function (e) {
        // нажали мимо поиска: список бумаг закрывается
        if (!Z || !A || e.target.closest('.m-q,.p-pop,[data-p]')) return;
        var r = A.querySelector('.mqr');
        if (add) { add = false; left(); } else if (r) r.hidden = true;
    });
    document.addEventListener('keydown', function (e) {
        if (!Z || !N.wide || !N.wide.offsetWidth || document.querySelector('.pfc-ov,.pfcf-ov,[role="dialog"][aria-modal="true"]:not([hidden])')) return;
        var i = e.target, q = i.closest && i.closest('.m-q'), r = q && q.querySelector('.mqr'), L, k;
        if (i.closest && i.closest('.mf') && e.key === 'Escape' && q0) { i.value = q0 = ''; sift(); e.stopImmediatePropagation(); return; }
        if (q && i.tagName === 'INPUT') {
            L = Array.prototype.slice.call(r.querySelectorAll('.mq-r')); k = -1;
            L.forEach(function (b, j) { if (b.classList.contains('hl')) k = j; });
            if (/^Arrow(Down|Up)$/.test(e.key) && L.length) { e.preventDefault(); if (L[k]) L[k].classList.remove('hl'); L[(k + (e.key === 'ArrowDown' ? 1 : L.length - 1)) % L.length].classList.add('hl'); return; }
            if (e.key === 'Enter' && L[k] && !r.hidden) { e.preventDefault(); L[k].click(); return; }
            if (e.key === 'Escape' && !r.hidden) { if (add && !i.value) { add = false; left(); X.focusIn(A, '.m-a'); } else { i.value = ''; find(); } e.stopImmediatePropagation(); return; }
        }
        if (e.key === 'Enter' && i.getAttribute && i.getAttribute('data-m')) { e.preventDefault(); X.focusIn(A, '.m-a,.m-q input'); return; }
        if (e.key === 'Escape' && !e.defaultPrevented) { e.stopImmediatePropagation(); if (ask) act('mno'); else act('mx'); }
    }, true);

    PF.ove = { on: on, open: open, leave: leave, paint: paint, back: back, act: act, pop: pop };
})();
