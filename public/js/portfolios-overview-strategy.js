// ======================================================================
// portfolios-overview-strategy.js — стратегия портфеля на «Обзоре»: чего он держится, что
// сделать, чтобы к ней вернуться, и куда вложить свободные деньги. Только расчёты, без разметки.
// ----------------------------------------------------------------------
// ПОЛЯ ПОРТФЕЛЯ.
//   p.st  готовая стратегия: 'grow' | 'month' | 'work'; null — «веду по-своему»;
//         поля нет — выводим из состава и цели, как было до стратегий.
//   p.gt  цель, когда веду по-своему: 'cls' доли классов (число в p.targetBond), 'eq' равные
//         доли, 'pay' ровные выплаты, 'none' без цели.
// Стратегии те же, что в «Подборе» (podbor.js): акции по эшелонам 30/40/15/15 и ОФЗ.
//
// ЭШЕЛОНЫ приходят из таблицы (PF.rbEchelonOf). Пока её нет, эшелон у бумаг неизвестен, и
// про эшелоны ничего не советуем: молчать честнее, чем считать всё первым эшелоном.
//
// Везде c — это calc([p]) из portfolios-overview.js, r — его строка.
// ======================================================================
(function () {
    'use strict';
    var PF = window.PF, C = PF.ovc, OFF = .05, EDGE = .045;

    var STR = {
        grow: ['Растить капитал', 'Акции по эшелонам и ОФЗ в заданной доле'],
        month: ['Ежемесячный доход', 'Только ОФЗ, купоны каждый месяц'],
        work: ['Купоны в дело', 'Только ОФЗ, на купоны покупаем новые']
    };
    var GT = { cls: 'Доли классов', eq: 'Равные доли', pay: 'Ровные выплаты', none: 'Без цели' };
    // номер, название, кто сюда попадает, доля в стратегии
    var TIER = [
        ['I', 'Надёжный', 'Платят дивиденды и стараются их повышать', .30],
        ['II', 'Стабильный', 'Платят дивиденды, но размер выплат меняется', .40],
        ['III', 'Рисковый', 'Могут платить, но реинвестируют прибыль в рост', .15],
        ['IV', 'Венчурный', 'Не платят дивидендов, но имеют большой потенциал', .15]
    ];
    function calc(p) { return PF.ovx.calc([p]); }
    function copy(p, o) { return Object.assign({}, p, o); }
    function held(p) { return (p.holdings || []).filter(function (h) { return h.ticker; }); }
    function sum(L, f) { return L.reduce(function (s, x) { return s + f(x); }, 0); }

    // ---------- чего держится портфель ----------
    function onlyB(p) { var L = held(p); return !!L.length && L.every(function (h) { return h.type === 'bond'; }); }
    function onlyS(p) { var L = held(p); return !!L.length && L.every(function (h) { return h.type !== 'bond'; }); }
    function goalOf(p) { return p.targetBond != null && isFinite(+p.targetBond) ? +p.targetBond : null; }
    function own(p) {
        if (p.gt === 'cls') return goalOf(p) != null ? 'cls' : 'none';
        if (p.gt === 'pay') return onlyB(p) || !held(p).length ? 'pay' : 'none';
        return p.gt || (goalOf(p) != null ? 'cls' : onlyB(p) ? 'pay' : onlyS(p) ? 'eq' : 'none');
    }
    function stOf(p) {
        if (p.st !== undefined) return p.st;
        var g = own(p);
        return p.gt ? null : g === 'pay' ? 'month' : g === 'cls' ? 'grow' : null;
    }
    function gtype(p) {
        var k = p.st;
        if (k === 'grow') return goalOf(p) != null ? 'cls' : 'none';
        if (k === 'month') return onlyB(p) || !held(p).length ? 'pay' : 'eq';
        return k === 'work' ? 'eq' : own(p);
    }
    // доля облигаций, с которой начать: какая есть сейчас, ровным числом
    function start(p, max) {
        var c = calc(p), b = c.val > 0 ? Math.round(c.bond / c.val * 20) * 5 : 0;
        return Math.min(max, b || 40);
    }
    // правки цели: возвращают поля, а записывает их тот, кто спросил
    function pickSt(p, v) {
        var g = goalOf(p);
        return { st: v, gt: undefined, targetBond: v !== 'grow' ? p.targetBond : g == null || g >= 100 ? start(p, 80) : g };
    }
    function pickGt(p, v) { return { st: null, gt: v, targetBond: v === 'cls' && goalOf(p) == null ? start(p, 80) : p.targetBond }; }
    function pickGoal(p, v) {
        var o = { st: p.st, gt: p.gt, targetBond: Math.max(0, Math.min(100, Math.round(v))) };
        if (stOf(p) !== 'grow') { o.st = null; o.gt = 'cls'; }
        return o;
    }

    // ---------- эшелоны ----------
    function ecOf(t) { return (PF.rbEchelonOf(t) || 0) - 1; }
    function pot(t) { var v = PF.rbLivePotential ? PF.rbLivePotential({ ticker: t }) : PF.potentialOf(t); return v != null && isFinite(v) ? v : null; }
    // бумаги эшелона с ценой, сверху с самым большим потенциалом
    function cands(i) {
        return PF.rbStockCands(i + 1).map(function (a) { return { t: a.ticker, n: a.name, sec: a.sector, pot: a.pot, unit: PF.rbStkPriceOf(a.ticker) }; })
            .filter(function (a) { return a.unit > 0; });
    }
    // стоимость акций по эшелонам: { V: [I…IV], S: вместе }. Бумаги без эшелона не считаем
    function tierV(c) {
        var V = [0, 0, 0, 0];
        c.L.forEach(function (r) { var i = r.b ? -1 : ecOf(r.t); if (i >= 0) V[i] += r.v; });
        return { V: V, S: V[0] + V[1] + V[2] + V[3] };
    }
    function tierBest(i, max) { return cands(i).filter(function (a) { return a.unit * C.lot(a.t) <= max; })[0]; }
    function potDown(a, b) { return (pot(b.t) || -1e9) - (pot(a.t) || -1e9); }

    // Вернуть эшелоны к стратегии; до пяти пунктов в сторону не трогаем. Без продаж докупаем
    // только до этой границы, иначе просили бы слишком много денег
    function tierOps(p, c, x, how) {
        var E = tierV(c), S = E.S, V = E.V, A = [0, 1, 2, 3], D = [0, 0, 0, 0], goal = goalOf(p);
        function off(i) { return Math.abs(V[i] / S - TIER[i][3]) > OFF; }
        if (!(S > 0) || !A.some(off)) return;
        if (how === 'add') {
            var U = A.filter(function (i) { return off(i) && V[i] < TIER[i][3] * S; }), m = function (i) { return TIER[i][3] - EDGE; }, g = sum(U, m);
            var add = (g * S - sum(U, function (i) { return V[i]; })) / (1 - g);
            U.forEach(function (i) { D[i] = m(i) * (S + add) - V[i]; });
            // акций станет больше, значит и облигаций для той же доли нужно больше
            if (goal < 100 && add > 0) {
                var f = goal / (100 - goal), n0 = f * c.stock - c.bond, n1 = f * (c.stock + add) - c.bond;
                if (n0 > 0) x.ops.forEach(function (o) { if (!o.sw && o.b && o.q > 0) { var u = o.s / o.q; o.q = Math.round(o.q * n1 / n0); o.s = o.q * u; } });
            }
        } else A.forEach(function (i) { D[i] = TIER[i][3] * S - V[i]; });
        A.forEach(function (i) {
            var d = D[i], mine = c.L.filter(function (r) { return !r.b && ecOf(r.t) === i; }), r;
            if (Math.abs(d) < 1) return;
            if (d < 0) r = mine.sort(function (a, b) { return b.v - a.v; })[0];
            else r = mine.sort(potDown)[0] || tierBest(i, d);
            if (!r) return;
            var u = r.unit || r.v / r.q, l = C.lot(r.t), q = Math.round(d / u / l) * l;
            if (q < 0) q = Math.max(q, -r.q);
            var o = x.ops.filter(function (z) { return z.t === r.t && !z.sw; })[0];
            if (o) { o.q += q; o.s = o.q * u; }
            else if (q) x.ops.push({ t: r.t, n: r.n, b: false, q: q, s: q * u });
        });
        x.ops = x.ops.filter(function (o) { return o.q; });
    }
    // Есть только акции или только облигации, а цель просит обе части: подбираем вторую
    function other(p, c, x, how) {
        var g = goalOf(p), sb = !c.bond, d = x.b - g;
        x.one = 0;
        if (Math.abs(d) < PF.DRIFT_THR) { x.ok = 1; return; }
        var part = sb ? g : 100 - g, need = how === 'add' ? c.val * part / Math.max(5, 100 - part) : c.val * part / 100;
        function put(a, s) { var l = sb ? 1 : C.lot(a.t), q = a ? Math.round(s / a.unit / l) * l : 0; if (q > 0) x.ops.push({ t: a.t, n: a.n, b: sb, q: q, s: q * a.unit }); }
        if (sb) C.ofz().slice(0, 2).forEach(function (a, i, L) { put(a, need / L.length); });
        else TIER.forEach(function (e, i) { var a = tierBest(i, need * e[3]); if (a) put(a, need * e[3]); });
        if (how !== 'add' && x.ops.length) c.L.forEach(function (r) {
            var u = r.v / r.q, q = Math.round(need * r.v / c.val / u);
            if (q > 0) x.ops.push({ t: r.t, n: r.n, b: r.b, q: -q, s: -q * u });
        });
    }
    // Что сделать с портфелем. how: 'add' без продаж или 'swap' с продажами
    function plan(p, how) {
        var g = gtype(p), c = calc(p), x = C.plan(PF.ovx.plan(g === 'cls' ? p : copy(p, { targetBond: null })), c.L, g);
        x.p = p; x.g = g;
        if (x.empty || g !== 'cls') return x;
        if (x.one) other(p, c, x, how);
        else if (stOf(p) === 'grow' && !c.wait) {
            var swaps = x.ops.filter(function (o) { return o.sw; }), rest = x.ops.filter(function (o) { return !o.sw; });
            x.ops = rest;
            tierOps(p, c, x, how);
            if (x.ops.length) x.ok = 0;
            // сначала доли, обмены облигаций предложим, когда они встанут на место
            else x.ops = swaps;
        }
        return x;
    }

    // ---------- куда вложить свободные деньги ----------
    // уровень, до которого хватит денег: f растёт, ищем f(x) = sum
    function level(f, s) { var a = 0, b = 1e12, i, m; for (i = 0; i < 80; i++) { m = (a + b) / 2; if (f(m) > s) b = m; else a = m; } return a; }
    // суммы → целые лоты; остаток добираем там, где до целого не хватило меньше всего
    function whole(D, s) {
        var R = Object.keys(D).map(function (t) { var x = D[t], u = x.a.unit * x.l; return { t: t, a: x.a, l: x.l, u: u, v: x.v, k: Math.floor(x.v / u + 1e-9) }; }), left = s - sum(R, function (r) { return r.k * r.u; });
        R.sort(function (a, b) { return (b.v / b.u - b.k) - (a.v / a.u - a.k); }).forEach(function (r) { if (r.v > 0 && left >= r.u) { r.k++; left -= r.u; } });
        return R.filter(function (r) { return r.k; }).map(function (r) { return { t: r.t, n: r.a.n, b: r.a.b, q: r.k * r.l, unit: r.a.unit, s: r.k * r.u }; }).sort(function (a, b) { return b.s - a.s; });
    }
    // сколько приходит в каждую пару месяцев: январь и июль, февраль и август…
    function pays(rows) {
        var P = [0, 0, 0, 0, 0, 0];
        rows.forEach(function (r) { var m = r.b && C.months(r.t); if (m) m.forEach(function (i) { P[i % 6] += C.coupon(r.t) * r.q / 2; }); });
        return P;
    }
    // Новые деньги делим по цели, чуть больше туда, где не хватает: и акции, и ОФЗ есть всегда
    // o: { sum, pk: выбранное руками или null, auto: «подобрать за меня» }
    // → { g, K: что берём, X: [{ t, n, b, q, unit, s }], P: выплаты по парам месяцев }
    function invest(p, o) {
        var s = o.sum, c = calc(p), g = gtype(p), Z = C.ofz(), by = {}, D = {}, mine = !stOf(p), K = o.pk;
        Z.forEach(function (a) { by[a.t] = { t: a.t, n: a.n, unit: a.unit, y: a.y, mo: a.mo, till: a.till, b: true }; });
        function put(t, v) { if (by[t] && v > 0) D[t] = { a: by[t], v: v, l: by[t].b ? 1 : C.lot(t) }; }
        if (g === 'pay') {
            var P = pays(c.L);
            K = [0, 1, 2, 3, 4, 5].map(function (m) { var u = K && K[m]; return u && by[u] ? u : (Z.filter(function (a) { return a.mo === m; })[0] || {}).t; });
            var price = function (m) { return K[m] ? by[K[m]].unit / C.coupon(K[m]) : 0; };
            var lv = level(function (x) { return sum([0, 1, 2, 3, 4, 5], function (m) { return Math.max(0, x - P[m]) * price(m); }); }, s);
            P.forEach(function (v, m) { if (K[m]) put(K[m], Math.max(0, lv - v) * price(m)); });
            return { g: g, K: K, P: P, X: K.some(Boolean) ? whole(D, s) : [], by: by };
        }
        var T = TIER.map(function (e, i) { var L = cands(i); L.forEach(function (a) { a.ec = i; by[a.t] = a; }); return L; });
        var goal = g === 'cls' ? goalOf(p) / 100 : c.val > 0 ? c.bond / c.val : 1;
        var bb = s * (g === 'cls' ? Math.min(.85, Math.max(.15, goal + 2 * (goal - (c.val > 0 ? c.bond / c.val : goal)))) : goal);
        if (g === 'cls' && (goal === 0 || goal === 1)) bb = s * goal;      // цель «только акции» или «только ОФЗ»
        if (stOf(p) === 'work') bb = s;
        if (mine && !K && !o.auto) K = [];
        if (!K) {
            K = [];
            if (!Z[0] || bb < Z[0].unit) bb = 0; else K.push(Z[0].t);
            var fit = function (max) { return function (a) { return a.unit * C.lot(a.t) <= max; }; };
            if (s - bb > 0) T.forEach(function (L, i) { var a = L.filter(fit((s - bb) * TIER[i][3]))[0]; if (a) K.push(a.t); });
            if (!K.length) { var a = T[1].concat(T[0]).filter(fit(s))[0]; if (a) K.push(a.t); }
        }
        K = K.filter(function (t) { return by[t]; });
        var kb = K.filter(function (t) { return by[t].b; }), ks = K.filter(function (t) { return !by[t].b; });
        function low(L) { return Math.min.apply(0, L.map(function (t) { return by[t].unit * (by[t].b ? 1 : C.lot(t)); })); }
        if (!kb.length) bb = 0;
        else if (!ks.length) bb = s;
        else if (o.pk && (bb < low(kb) || s - bb < low(ks))) bb = s * kb.length / K.length;
        if (mine && o.pk) K.forEach(function (t) { put(t, s / K.length); });
        else {
            kb.forEach(function (t) { put(t, bb / kb.length); });
            var G = TIER.map(function (e, i) { return ks.filter(function (t) { return by[t].ec === i; }); }), W = sum([0, 1, 2, 3], function (i) { return G[i].length ? TIER[i][3] : 0; });
            G.forEach(function (L, i) { L.forEach(function (t) { put(t, (s - bb) * TIER[i][3] / W / L.length); }); });
        }
        return { g: g, K: K, X: whole(D, s), by: by, T: T };
    }

    // Копия портфеля, в которой эти бумаги уже куплены сегодня: по ней считаем «станет» и её же
    // открывает настройка портфеля, чтобы записать покупки. Своё имя у копии обязательно:
    // calcPf в одном проходе помнит ответ по id, и копия с чужим id получила бы чужие суммы
    function withBuys(p, X) {
        var q = copy(p, { id: p.id + '~', holdings: (p.holdings || []).map(function (h) { return copy(h, { lots: PF.ensureLots(h).map(function (l) { return copy(l); }) }); }) });
        X.forEach(function (x) {
            var n = x.b ? C.nkd(x.t) : 0, l = { id: PF.genId('l'), buyDate: PF.todayStr(), buyPrice: Math.round((x.unit - n) * 100) / 100, qty: x.q, nkd: Math.round(n * 100) / 100, priceFromApi: true, nkdFromApi: !!x.b };
            var h = q.holdings.filter(function (y) { return PF.ovx.same(y.ticker, x.t); })[0];
            if (h) h.lots.push(l);
            else q.holdings.push({ id: PF.genId('h'), ticker: x.t, name: x.n || PF.lookupName(x.t, x.b ? 'bond' : 'stock'), type: x.b ? 'bond' : 'stock', lots: [l], potAtBuy: x.b ? null : pot(x.t) });
        });
        return q;
    }

    PF.ovs = { STR: STR, GT: GT, TIER: TIER, onlyB: onlyB, goalOf: goalOf, stOf: stOf, gtype: gtype, pickSt: pickSt, pickGt: pickGt, pickGoal: pickGoal,
        ecOf: ecOf, pot: pot, cands: cands, tierV: tierV, plan: plan, pays: pays, invest: invest, copy: copy, withBuys: withBuys };
})();
