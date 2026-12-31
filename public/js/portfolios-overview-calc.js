// ======================================================================
// portfolios-overview-calc.js — расчёты «Обзора»: сколько приносит бумага, какая у неё
// годовая доходность и что поменять в портфеле. Ни разметки, ни событий тут нет.
// ----------------------------------------------------------------------
// ПРИБЫЛЬ ОБЛИГАЦИИ считает PF.rbBondEconAt из portfolios-trades.js, та же функция, что в
// карточке ребаланса: купоны до погашения и номинал минус то, что заплатили, делим на дни
// до погашения. Свои комиссию и налог она берёт из параметров ребаланса.
//
// ГОДОВЫХ: рост цены и полученные выплаты, делённые на вложенное с учётом срока. Покупки
// моложе месяца не берём: доход за неделю, растянутый на год, ничего не говорит.
//
// Везде «строка» r — это { t, n, b, v, inv, q } из calc() в portfolios-overview.js.
// ======================================================================
(function () {
    'use strict';
    var PF = window.PF, DAY = 864e5, MIN_DAYS = 30, EQ_PP = 2, EVEN = .05, GROW = 1, KEEP = .8;

    function fid(t) { return PF.fullBondId ? PF.fullBondId(t) : t; }
    function det(t) { return PF.bondDetail(t) || PF.bondDetail(fid(t)); }
    function iso(t) { return new Date(t).toISOString().slice(0, 10); }
    function nkdOf(t) { var n = PF.curNkdOf(t); return n != null ? n : PF.curNkdOf(fid(t)) || 0; }

    // ---------- купоны ----------
    // месяцы выплат: у ОФЗ два раза в год, значит пара «январь и июль»
    function months(t) {
        var d = det(t), f = d ? +d.freq || 0 : 0, nd = f > 0 && +d.couponValue > 0 ? PF.nextCouponDate(d) : null, o = [];
        if (!nd) return null;
        for (var i = 0; i < f; i++) o.push((nd.getMonth() + Math.round(i * 12 / f)) % 12);
        return o.sort(function (a, b) { return a - b; });
    }
    function coupon(t) { var d = det(t); return d ? +d.couponValue || 0 : 0; }
    // прибыль одной облигации при такой цене покупки (с НКД): { perDay, annual, days } или null
    function econ(t, cost) { return PF.rbBondEconAt(det(t), cost, nkdOf(t), PF.bondFace(t)); }
    // доходность к погашению, % годовых: ставка, при которой купоны и номинал стоят как сейчас
    function ytm(t, price) {
        var d = det(t), mat = d && PF.parseBondDate(d.matDate), f = d ? +d.freq || 0 : 0;
        if (!mat || !(price > 0)) return null;
        var T = (mat.getTime() - Date.now()) / (365 * DAY), c = +d.couponValue || 0, face = +d.face || PF.bondFace(t) || 1000, a = -.5, b = 2;
        if (!(T > 0)) return null;
        for (var i = 0; i < 50; i++) {
            var r = (a + b) / 2, s = face / Math.pow(1 + r, T);
            if (f && c) for (var x = T; x > 0; x -= 1 / f) s += c / Math.pow(1 + r, x);
            if (s > price) a = r; else b = r;
        }
        return (a + b) / 2 * 100;
    }

    // ---------- дивиденды ----------
    // На год вперёд компании дивидендов не объявляют, поэтому мерим последним годом: сколько
    // пришло на акцию за 12 месяцев. Если не платили, берём уже объявленное
    function divYear(t) {
        var L = PF.divSched[t];
        if (!(t in PF.divSched)) { PF.ensureSchedule('div', t); return 0; }
        var now = iso(Date.now()), from = iso(Date.now() - 365 * DAY), past = 0, next = 0;
        (L || []).forEach(function (x) { if (!(+x.v > 0)) return; if (x.d > now) next += +x.v; else if (x.d > from) past += +x.v; });
        return past || next;
    }

    // ---------- что принесла и приносит бумага ----------
    // { t: { inv, q, gain, cap, r, pd, y, pend } }: r — годовых, %; pd — прибыль облигаций в
    // день; y — купоны или дивиденды за год; pend — данные ещё едут
    function own(ps) {
        var m = {}, now = iso(Date.now());
        ps.forEach(function (p) {
            (p.holdings || []).forEach(function (h) {
                if (!h.ticker) return;
                var c = PF.calcHold(h), k = fid(h.ticker), b = h.type === 'bond';
                if (!(c.qty > 0)) return;
                var o = m[k] || (m[k] = { inv: 0, q: 0, gain: 0, cap: 0, r: null, pd: 0, y: 0, pend: 0 });
                var src = b ? PF.coupSched : PF.divSched, key = b ? k : h.ticker, S = src[key], unit = c.value / c.qty;
                if (!(key in src)) { PF.ensureSchedule(b ? 'bond' : 'div', key); o.pend = 1; }
                o.inv += c.invested; o.q += c.qty;
                if (b) {
                    var e = econ(h.ticker, c.invested / c.qty), d = det(h.ticker);
                    if (e) o.pd += e.perDay * c.qty; else o.pend = 1;
                    if (d) o.y += (+d.couponValue || 0) * (+d.freq || 0) * c.qty;
                } else o.y += divYear(h.ticker) * c.qty;
                if (c.curSrc === 'buy') return;       // живой цены нет, доходность считать не из чего
                PF.ensureLots(h).forEach(function (l) {
                    var q = +l.qty || 0, days = l.buyDate ? (Date.now() - Date.parse(l.buyDate)) / DAY : 0;
                    if (!(q > 0) || days < MIN_DAYS) return;
                    var i = q * ((+l.buyPrice || 0) + (b ? +l.nkd || 0 : 0)), got = 0;
                    (S || []).forEach(function (x) { if (+x.v > 0 && x.d > l.buyDate && x.d <= now) got += +x.v; });
                    o.gain += unit * q - i + got * q; o.cap += i * days / 365;
                });
            });
        });
        Object.keys(m).forEach(function (k) { var o = m[k]; o.r = o.cap > 0 ? o.gain / o.cap * 100 : null; });
        return m;
    }

    // ---------- обмен облигаций ----------
    // Продаём выросшую и на те же деньги берём ОФЗ, которая даст больше прибыли в день. Купоны
    // новой приходят в те же месяцы, выплата не должна просесть больше чем на пятую часть.
    function swaps(rows, skip) {
        var fee = PF.rbFee(), C = PF.rbOfzMarket().map(PF.rbOfzCand).filter(function (c) { return c.econ && c.unit > 0; }), out = [], busy = {};
        rows.forEach(function (r) {
            if (!r.b || r.wait || skip[fid(r.t)]) return;
            var up = r.buy > 0 ? (r.price / r.buy - 1) * 100 : 0, mo = months(r.t), e = econ(r.t, r.inv / r.q), best = null;
            if (up < GROW || !mo || !e) return;
            C.forEach(function (c) {
                if (fid(c.t) === fid(r.t) || busy[c.t]) return;
                var m2 = months(c.t);
                if (!m2 || m2.join() !== mo.join()) return;
                var n = Math.floor(r.v * (1 - fee) / (c.unit * (1 + fee))), d = n * c.econ.perDay - r.q * e.perDay;
                if (n < 1 || n * coupon(c.t) < r.q * coupon(r.t) * KEEP) return;
                if (d > .5 && (!best || d > best.d)) best = { t: c.t, n: c.n, q: n, d: d, unit: c.unit };
            });
            if (best) { busy[best.t] = 1; out.push({ t: r.t, n: r.n, b: true, q: -r.q, s: -r.v, up: up, sw: best }); }
        });
        // бумагу, которую сами же покупаем в другом обмене, не продаём
        return out.filter(function (o) { return !busy[fid(o.t)] && !busy[o.t]; });
    }

    // ---------- ровные выплаты ----------
    // Портфель из одних облигаций: сколько приходит в каждую пару месяцев и что докупить,
    // чтобы приходило поровну
    function even(p, rows) {
        var M = [], P = [0, 0, 0, 0, 0, 0], i, ok = true, ops = [], have = {};
        for (i = 0; i < 12; i++) M.push(0);
        rows.forEach(function (r) {
            var mo = months(r.t);
            if (!mo) { ok = false; return; }
            mo.forEach(function (m) { M[m] += coupon(r.t) * r.q; });
        });
        if (!ok) return { pay: 1, wait: 1, M: M, T: 0, ops: [] };
        for (i = 0; i < 6; i++) P[i] = (M[i] + M[i + 6]) / 2;
        var T = Math.max.apply(0, P), mk = PF.rbOfzMarket().map(PF.rbOfzCand).filter(function (c) { return c.econ && c.unit > 0; });
        function fits(t, m) { var x = months(t); return !!x && x.length === 2 && x[0] === m; }
        rows.forEach(function (r) { have[fid(r.t)] = 1; });
        if (T > 0) P.forEach(function (s, m) {
            if (T - s < T * EVEN) return;
            var x = rows.filter(function (r) { return fits(r.t, m); }).sort(function (a, b) { return a.v - b.v; })[0], c = null;
            if (x) c = { t: x.t, n: x.n, unit: x.v / x.q };
            else c = mk.filter(function (z) { return fits(z.t, m) && !have[fid(z.t)]; }).sort(function (a, b) { return b.econ.annual - a.econ.annual; })[0];
            if (!c) return;
            var q = Math.round((T - s) / coupon(c.t));
            if (q > 0) ops.push({ t: c.t, n: c.n, b: true, q: q, s: q * c.unit, m: m });
        });
        return { pay: 1, M: M, T: T, ops: ops };
    }

    // ---------- план портфеля ----------
    // base — план по целевой доле облигаций (plan() в portfolios-overview.js), rows — бумаги,
    // g — что считаем целью (gtype в portfolios-overview-strategy.js):
    //   cls   вернуть доли, а когда они на месте, обменять выросшие облигации
    //   pay   выровнять выплаты и обменять выросшие
    //   eq    равные доли; отклонение до двух процентных пунктов не трогаем
    //   none  цели нет: подсказываем только выгодные обмены
    function plan(base, rows, g) {
        var B = rows.filter(function (r) { return r.b; }), E, skip = {};
        if (!rows.length) { base.empty = 1; return base; }
        if (g === 'cls') { if (!base.ops.length && !base.one) base.ops = swaps(B, skip); return base; }
        base.none = 0;
        if (g === 'pay') {
            E = even(base.p, rows);
            E.ops.forEach(function (o) { skip[fid(o.t)] = 1; });
            base.pay = 1; base.wait = E.wait; base.M = E.M; base.T = E.T; base.ops = E.ops.concat(swaps(B, skip));
            return base;
        }
        if (g !== 'eq') { base.non = 1; base.ops = swaps(B, skip); return base; }
        var V = rows.reduce(function (s, r) { return s + r.v; }, 0), n = rows.length;
        base.eq = 1;
        base.ops = n < 2 || rows.some(function (r) { return r.wait; }) ? [] : rows.map(function (r) {
            var u = r.v / r.q, q = Math.abs(r.v / V * 100 - 100 / n) > EQ_PP ? Math.round((V / n - r.v) / u) : 0;
            return { t: r.t, n: r.n, b: r.b, q: q, s: q * u };
        }).filter(function (o) { return o.q; });
        return base;
    }

    // ---------- что можно купить ----------
    // ОФЗ с живой ценой, самые доходные сверху: { t, n, unit, econ, y, mo, till }. Доходность
    // считается перебором, поэтому список живёт пару секунд, а не пересобирается на каждый вызов
    var OZ = { ts: 0, L: [] };
    function ofz() {
        if (Date.now() - OZ.ts < 2500 && OZ.L.length) return OZ.L;
        OZ.ts = Date.now();
        OZ.L = PF.rbOfzMarket().map(PF.rbOfzCand).filter(function (c) { return c.econ && c.unit > 0; }).map(function (c) {
            var m = months(c.t), y = ytm(c.t, c.unit);
            return { t: c.t, n: c.n, unit: c.unit, econ: c.econ, y: y, mo: m && m.length === 2 ? m[0] : -1, till: c.matDate };
        }).filter(function (c) { return c.y != null; }).sort(function (a, b) { return b.y - a.y; });
        return OZ.L;
    }
    // сколько акций в одном лоте: биржа не продаёт меньше. Пока ответа нет, считаем по одной
    var LOT = null, lotTs = 0;
    function lot(t) {
        if (!LOT && Date.now() - lotTs > 60000) {
            lotTs = Date.now();
            var u = 'https://iss.moex.com/iss/engines/stock/markets/shares/boards/TQBR/securities.json?iss.meta=off&iss.only=securities&securities.columns=SECID,LOTSIZE';
            fetch(window.issUrl ? window.issUrl(u) : u, { credentials: 'omit' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
                var a = j.securities.columns.indexOf('SECID'), b = j.securities.columns.indexOf('LOTSIZE'), o = {};
                if (b < 0 || !j.securities.data.length) return;
                j.securities.data.forEach(function (x) { if (+x[b] > 0) o[x[a]] = +x[b]; });
                LOT = o;
            }).catch(function () {});
        }
        return LOT && LOT[t] || 1;
    }

    // ---------- фьючерс ----------
    // паспорт контракта с биржи: день исполнения, обеспечение и полная стоимость. Пока едет — null
    var FT = {};
    function fut(t, cb) {
        var x = FT[t];
        if (x && (x.d || Date.now() - x.ts < 60000)) return x.d;
        FT[t] = { ts: Date.now(), d: null };
        var u = 'https://iss.moex.com/iss/engines/futures/markets/forts/securities/' + encodeURIComponent(t) + '.json?iss.meta=off&iss.only=securities,marketdata';
        fetch(window.issUrl ? window.issUrl(u) : u, { credentials: 'omit' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
            var o = {};
            [j.securities, j.marketdata].forEach(function (b) { if (b && b.data && b.data[0]) b.columns.forEach(function (c, i) { if (b.data[0][i] != null) o[c] = b.data[0][i]; }); });
            var p = +o.LAST || +o.SETTLEPRICE || +o.PREVSETTLEPRICE || 0, ms = +o.MINSTEP || 0, sp = +o.STEPPRICE || 0;
            if (!o.LASTTRADEDATE) return;
            FT[t].d = { end: o.LASTTRADEDATE, margin: +o.INITIALMARGIN || 0, full: p && ms && sp ? p / ms * sp : 0, step: ms, stepRub: sp };
            if (cb) cb();
        }).catch(function () {});
        return null;
    }

    // купоны и погашения: просим один раз на портфель, дальше раз в минуту, пока чего-то нет
    var asked = {};
    function need(ps, cb) {
        ps.forEach(function (p) {
            var miss = (p.holdings || []).some(function (h) { return h.type === 'bond' && h.ticker && !det(h.ticker); }) ||
                (p.holdings || []).some(function (h) { return h.type === 'bond'; }) && PF.rbOfzMarket().some(function (b) { return !det(b.t); });
            if (!miss || Date.now() - (asked[p.id] || 0) < 60000) return;
            asked[p.id] = Date.now();
            setTimeout(function () { PF.rbEnsureBonds(p, cb); }, 0);
        });
    }

    PF.ovc = { fid: fid, det: det, months: months, coupon: coupon, econ: econ, ytm: ytm, nkd: nkdOf, divYear: divYear, own: own, plan: plan, ofz: ofz, lot: lot, need: need, fut: fut };
})();
