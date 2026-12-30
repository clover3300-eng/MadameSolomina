// ===== «ПРОВЕРКА НА ИСТОРИИ» · РАСЧЁТ =====
// PB.history(shares, years) → промис с кривыми портфеля и индекса по месяцам:
//   { p, x, dates, missing, partial }   p[i], x[i] — во сколько раз выросли вложения к месяцу i
// shares: [{ t, bond: bool, group, w }] — доли бумаг, сумма w = 1.
//
// КАК СЧИТАЕМ. Покупаем один раз в начале срока и больше не трогаем. Цены — закрытия
// месяцев с Мосбиржи; купоны и дивиденды вкладываем в ту же бумагу, поэтому и сравниваем
// с MCFTR, индексом Мосбиржи с дивидендами, а не с IMOEX: против ценового индекса портфель
// с выплатами выигрывал бы нечестно. Сплиты приводим к нынешним акциям. Бумаги, которой
// в начале срока ещё не было, не выдумываем: её долю делят остальные той же группы.

(function () {
    'use strict';
    var PB = window.PB, U = PB.util;
    var ISS = 'https://iss.moex.com/iss/', MONTHS_BACK = 61;
    var cache = {};   // SECID → промис { close: {'ГГГГ-ММ': цена}, pays: [{d, v}], splits }

    // не больше шести запросов разом: бумаг два десятка, прокси один
    var queue = [], running = 0;
    function limit(job) {
        return new Promise(function (res, rej) {
            queue.push(function () { return job().then(res, rej); });
            next();
        });
    }
    function next() {
        if (running >= 6 || !queue.length) return;
        running++;
        queue.shift()().then(function () { running--; next(); });
    }

    function monthKey(d) { return U.iso(d).slice(0, 7); }
    function monthEnd(i) {   // конец месяца i месяцев назад; для текущего — сегодня
        var t = U.today();
        return i ? new Date(t.getFullYear(), t.getMonth() - i + 1, 0) : t;
    }
    function candles(market, t) {
        var url = ISS + 'engines/stock/markets/' + market + '/securities/' + t + '/candles.json?iss.meta=off&iss.only=candles' +
            '&candles.columns=close,begin&interval=31&from=' + monthKey(monthEnd(MONTHS_BACK)) + '-01';
        return limit(function () { return U.getJson(url); }).then(function (j) {
            var out = {};
            ((j.candles && j.candles.data) || []).forEach(function (r) { if (+r[0] > 0) out[String(r[1]).slice(0, 7)] = +r[0]; });
            return out;
        });
    }
    function asset(a) {
        if (cache[a.t]) return cache[a.t];
        // не доехали выплаты — считаем без них, но предупреждаем (pays: null)
        var soft = function (job) { return limit(job).catch(function () { return null; }); };
        cache[a.t] = Promise.all([
            candles(a.bond ? 'bonds' : 'shares', a.t),
            soft(function () { return a.bond ? btFetchCoupons(a.t) : btFetchDividends(a.t); }),
            a.bond ? null : soft(function () { return btFetchAllSplits(); })
        ]).then(function (r) {
            var close = r[0], splits = (r[2] || []).filter(function (s) { return s.t === a.t; });
            return { t: a.t, bond: a.bond, close: close, splits: splits,
                // свечи биржи могут приехать уже пересчитанными: тогда скачка в месяц сплита нет
                jumps: splits.filter(function (s) { return jumped(close, s); }),
                pays: r[1] && r[1].slice().sort(function (x, y) { return x.d < y.d ? -1 : 1; }) };
        });
        cache[a.t].catch(function () { delete cache[a.t]; });
        return cache[a.t];
    }
    function jumped(close, s) {
        var m = s.d.slice(0, 7), keys = Object.keys(close).sort();
        var before = keys.filter(function (k) { return k < m; }).pop(), after = keys.filter(function (k) { return k >= m; })[0];
        return !!before && !!after && Math.abs(Math.log(close[before] / close[after])) > Math.abs(Math.log(s.after / s.before)) / 2;
    }
    // Индекс с дивидендами: дневная история страницами по 100, берём последнюю точку месяца
    function index() {
        if (cache.$index) return cache.$index;
        var from = U.iso(monthEnd(MONTHS_BACK)), till = U.iso(U.today()), starts = [];
        for (var s = 0; s < 1400; s += 100) starts.push(s);
        cache.$index = Promise.all(starts.map(function (s) {
            return limit(function () {
                return U.getJson(ISS + 'history/engines/stock/markets/index/securities/MCFTR.json?iss.meta=off&iss.only=history' +
                    '&history.columns=TRADEDATE,CLOSE&from=' + from + '&till=' + till + '&start=' + s);
            });
        })).then(function (pages) {
            var out = {};
            pages.forEach(function (j) { ((j.history && j.history.data) || []).forEach(function (r) { if (+r[1] > 0) out[r[0].slice(0, 7)] = +r[1]; }); });
            if (!Object.keys(out).length) throw new Error('нет истории индекса');
            return out;
        });
        cache.$index.catch(function () { delete cache.$index; });
        return cache.$index;
    }

    // накопленный купон облигации на дату: доля текущего купонного периода
    function accrued(pays, day) {
        if (!pays) return 0;
        for (var i = 0; i < pays.length; i++) if (pays[i].d > day) {
            var b = U.parseDay(pays[i].d), a = i ? U.parseDay(pays[i - 1].d) : U.addDays(b, -182);
            return Math.max(0, Math.min(1, (U.parseDay(day) - a) / (b - a))) * pays[i].v;
        }
        return 0;
    }
    // во сколько раз выросла бумага вместе с выплатами; null — в начале срока её не было
    function growth(A, dates) {
        var adj = function (list, d) { return list.reduce(function (m, s) { return s.d > d ? m * s.after / s.before : m; }, 1); };
        // цена одной нынешней бумаги; в месяц без торгов держим прошлую. ОФЗ — в % от 1000 ₽
        var price = function (d) {
            var c = A.close[d.slice(0, 7)];
            if (c) clean = A.bond ? c * 10 : c / adj(A.jumps, d);
            return clean;
        };
        var clean = 0, out = [1], prev = price(dates[0]);
        if (!prev) return null;
        if (A.bond) prev += accrued(A.pays, dates[0]);
        for (var i = 1; i < dates.length; i++) {
            var now = price(dates[i]) + (A.bond ? accrued(A.pays, dates[i]) : 0), paid = 0;
            (A.pays || []).forEach(function (p) { if (p.d > dates[i - 1] && p.d <= dates[i]) paid += A.bond ? p.v : p.v / adj(A.splits, p.d); });
            out.push(out[i - 1] * (now + paid) / prev);
            prev = now;
        }
        return out;
    }

    PB.history = function (shares, years) {
        var n = years * 12, dates = [];
        for (var i = n; i >= 0; i--) dates.push(U.iso(monthEnd(i)));
        return Promise.all([index(), Promise.all(shares.map(asset))]).then(function (r) {
            var ix = r[0], base = 0, last = 0, x = dates.map(function (d) {
                last = ix[d.slice(0, 7)] || last;
                base = base || last;
                return last / base;
            });
            if (!base) throw new Error('нет истории индекса');
            var g = r[1].map(function (A) { return growth(A, dates); });
            // доля отсутствовавшей бумаги уходит своей группе, а пустой группы — всем остальным
            var live = function (f) { return shares.reduce(function (s, a, i) { return s + (g[i] && f(a) ? a.w : 0); }, 0); };
            var full = function (gr) { return shares.reduce(function (s, a) { return s + (a.group === gr ? a.w : 0); }, 0); };
            var w = shares.map(function (a, i) {
                return g[i] ? a.w * full(a.group) / live(function (b) { return b.group === a.group; }) : 0;
            }), sum = w.reduce(function (a, b) { return a + b; }, 0);
            if (!sum) throw new Error('нет истории бумаг');
            return {
                x: x, dates: dates,
                p: dates.map(function (_, j) { return w.reduce(function (s, wi, i) { return s + (wi ? wi / sum * g[i][j] : 0); }, 0); }),
                missing: shares.filter(function (a, i) { return !g[i]; }).map(function (a) { return a.n; }),
                partial: r[1].some(function (A) { return !A.pays; })
            };
        });
    };
})();
