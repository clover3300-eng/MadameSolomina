// ===== «ПОДБОР» · ДАННЫЕ И РАСЧЁТ =====
// Первая из трёх частей экрана (десктоп ≥1024px): здесь нет ни DOM, ни состояния.
//   PB.market()          бумаги и цены, приведённые к одному виду
//   PB.refresh(force)    свежие цены, купоны и лоты с Мосбиржи двумя запросами
//   PB.plan(params, m)   что и сколько купить под выбранную цель
//   PB.needFor(sum, …)   сколько вложить ради желаемого дохода в месяц
//   PB.QS / PB.profiles  тест риск-профиля; баллы берутся из vanguard-test.js
// Список бумаг, целевые цены и доходности приезжают из таблицы (js/data.js:
// bonds, monthlyIncomeBonds, allScheduledPayments, echelons). Цены, НКД, купоны,
// ISIN и размер лота уточняет Мосбиржа; не ответила — считаем по последним
// сохранённым, о чём экран честно говорит полосой сверху.
// Дальше по цепочке: podbor-history.js → podbor-view.js → podbor.js.

(function () {
    'use strict';
    var PB = window.PB = window.PB || {};

    var DAY = 864e5, HALF_YEAR = 182;
    var QUOTES_KEY = 'podbor_quotes_v1', LIST_KEY = 'podbor_list_v1';
    var ISS = 'https://iss.moex.com/iss/engines/stock/markets/';
    var BONDS_URL = ISS + 'bonds/boards/TQOB/securities.json?iss.meta=off&iss.only=securities,marketdata' +
        '&securities.columns=SECID,ISIN,PREVPRICE,COUPONVALUE,NEXTCOUPON,ACCRUEDINT,MATDATE,COUPONPERIOD,FACEVALUE' +
        '&marketdata.columns=SECID,LAST,YIELD,SYSTIME';
    var STOCKS_URL = ISS + 'shares/boards/TQBR/securities.json?iss.meta=off&iss.only=securities,marketdata' +
        '&securities.columns=SECID,PREVPRICE,LOTSIZE&marketdata.columns=SECID,LAST,SYSTIME';
    var TIERS = [
        { r: 'I', n: 'Надёжные', w: 0.30 },
        { r: 'II', n: 'Стабильные', w: 0.40 },
        { r: 'III', n: 'Рисковые', w: 0.15 },
        { r: 'IV', n: 'Венчурные', w: 0.15 }
    ];

    // ---------- мелочи ----------
    function num(v) {
        if (typeof v === 'number') return isFinite(v) ? v : 0;
        var n = parseFloat(String(v == null ? '' : v).replace(/[^\d,.\-]/g, '').replace(',', '.'));
        return isFinite(n) ? n : 0;
    }
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    // '2026-12-31' и '31.12.2026' → Date (полночь по местному времени) или null
    function parseDay(s) {
        var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''), d;
        if (m) d = new Date(+m[1], +m[2] - 1, +m[3]);
        else if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s || ''))) d = new Date(+m[3], +m[2] - 1, +m[1]);
        return d && d.getFullYear() > 1990 ? d : null;
    }
    function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
    function today() { var d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
    function readJson(k) { try { return JSON.parse(localStorage.getItem(k)) || null; } catch (e) { return null; } }
    function writeJson(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

    // ---------- Мосбиржа ----------
    // quotes: { ts, at: 'ГГГГ-ММ-ДД ЧЧ:ММ' по часам биржи, b: {SECID: …}, s: {SECID: …} }
    var quotes = readJson(QUOTES_KEY), pending = null, failed = false;

    function table(block) {   // блок ISS {columns, data} → { SECID: {КОЛОНКА: значение} }
        var out = {};
        ((block && block.data) || []).forEach(function (row) {
            var o = {};
            block.columns.forEach(function (c, i) { o[c] = row[i]; });
            if (o.SECID) out[o.SECID] = o;
        });
        return out;
    }
    function getJson(url) {
        return fetch(window.issUrl ? window.issUrl(url) : url, { cache: 'no-store' }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        });
    }
    function readQuotes(bj, sj) {
        var q = { ts: Date.now(), at: '', b: {}, s: {} };
        var bs = table(bj.securities), bm = table(bj.marketdata), ss = table(sj.securities), sm = table(sj.marketdata);
        Object.keys(bs).forEach(function (t) {
            var a = bs[t], m = bm[t] || {}, face = num(a.FACEVALUE) || 1000, pct = num(m.LAST) || num(a.PREVPRICE);
            if (m.SYSTIME > q.at) q.at = m.SYSTIME;
            if (pct > 0) q.b[t] = { p: pct * face / 100, k: num(a.ACCRUEDINT), c: num(a.COUPONVALUE), next: a.NEXTCOUPON,
                per: num(a.COUPONPERIOD) || HALF_YEAR, till: a.MATDATE, isin: a.ISIN, y: num(m.YIELD), face: face };
        });
        Object.keys(ss).forEach(function (t) {
            var a = ss[t], m = sm[t] || {}, p = num(m.LAST) || num(a.PREVPRICE);
            if (m.SYSTIME > q.at) q.at = m.SYSTIME;
            if (p > 0) q.s[t] = { p: p, lot: num(a.LOTSIZE) };
        });
        if (!Object.keys(q.b).length || !Object.keys(q.s).length) throw new Error('пустой ответ');
        return q;
    }
    // Промис общий: экран перерисовывается часто, а запрос нужен один
    PB.refresh = function (force) {
        if (pending) return pending;
        if (!force && quotes && !failed && Date.now() - quotes.ts < 5 * 60000) return Promise.resolve(quotes);
        pending = Promise.all([getJson(BONDS_URL), getJson(STOCKS_URL)]).then(function (r) {
            quotes = readQuotes(r[0], r[1]);
            failed = false;
            // храним только свои бумаги: вся доска — это сотни строк
            var own = tickers(), keep = { ts: quotes.ts, at: quotes.at, b: {}, s: {} };
            own.b.forEach(function (t) { if (quotes.b[t]) keep.b[t] = quotes.b[t]; });
            own.s.forEach(function (t) { if (quotes.s[t]) keep.s[t] = quotes.s[t]; });
            if (own.b.length) writeJson(QUOTES_KEY, keep);
        }).catch(function (e) {
            failed = true;
            console.warn('[Подбор] Мосбиржа не ответила:', e && e.message);
        }).then(function () { pending = null; return quotes; });
        return pending;
    };
    PB.busy = function () { return !!pending; };

    // ---------- список бумаг из таблицы ----------
    // Таблица недоступна — data.js подставляет выдуманные цены и ставит window.demoData.
    // Тогда берём последний настоящий список, а если его нет — честно зовём это примером.
    var written = '';
    function sheet() {
        var has = false;
        try { has = !!(bonds && bonds.length && echelons[0].assets.length); } catch (e) {}
        if (!has) return null;
        var saved = window.demoData ? readJson(LIST_KEY) : null;
        if (saved) return saved;
        var sector = {};
        try { echelonTableData.forEach(function (l) { l.forEach(function (x) { sector[x.t] = x.sector; }); }); } catch (e) {}
        var list = {
            demo: !!window.demoData,
            bonds: bonds.map(function (b) { return { t: b.t, n: b.n, p: num(b.p), y: num(b.y), k: num(b.nkd), till: b.matDate }; }),
            // у «лесенки» в таблице цен нет: до ответа биржи там стоит номинал (js/data.js),
            // поэтому берём цену того же выпуска из основного списка
            ladder: monthlyIncomeBonds.map(function (b) {
                var own = bonds.filter(function (x) { return x.t === b.t; })[0] || {};
                return { t: b.t, n: b.n, p: num(b.nkd ? b.p : own.p || b.p), y: num(b.y), k: num(b.nkd) };
            }),
            pays: allScheduledPayments.map(function (x) { return { t: x.paymentTicker, d: x.dateStr, c: num(x.staticCouponVal) }; }),
            tiers: echelons.map(function (e) {
                return e.assets.slice(0, 3).map(function (s) { return { t: s.t, n: s.n, p: num(s.p), target: num(s.target), sector: sector[s.t] || '' }; });
            })
        };
        // рисуем часто, а список меняется раз в загрузку — лишний раз не пишем
        var text = JSON.stringify(list);
        if (!list.demo && text !== written) { written = text; writeJson(LIST_KEY, list); }
        return list;
    }
    function tickers() {
        var l = sheet() || { bonds: [], ladder: [], tiers: [] };
        return {
            b: l.bonds.concat(l.ladder).map(function (b) { return b.t; }),
            s: [].concat.apply([], l.tiers).map(function (s) { return s.t; })
        };
    }

    // Купоны выпуска на год вперёд: дата первого и шаг. Выплаты после погашения не считаем.
    function couponDays(next, per, till) {
        var now = today(), end = parseDay(till), out = [];
        if (!next) return out;
        while (next < now) next = addDays(next, per);
        for (var i = 0, n = Math.max(1, Math.round(365 / per)); i < n; i++) {
            var d = addDays(next, per * i);
            if (!end || d <= end) out.push(d);
        }
        return out;
    }
    function bondOf(b, list) {
        var q = quotes && !list.demo ? quotes.b[b.t] : null, short = (/^SU(\d{5})/.exec(b.t) || [])[1];
        var det = {}, plan = list.pays.filter(function (x) { return x.t === b.t; });
        try { det = bondDetailsMap[b.t] || {}; } catch (e) {}
        var per = q ? q.per : HALF_YEAR, till = q ? q.till : (parseDay(b.till) ? b.till : det.matDate);
        var next = q ? parseDay(q.next) : plan.map(function (x) { return parseDay(x.d); }).filter(Boolean)
            .concat(parseDay(det.nextCoupon) || []).sort(function (a, c) { return a - c; })[0];
        var c = q && q.c ? q.c : (plan[0] && plan[0].c) || num(det.couponValue);
        return {
            t: b.t, s: short || b.t, n: short ? 'ОФЗ ' + short : b.n, code: q && q.isin ? q.isin : b.t,
            p: q ? q.p : b.p, k: q ? q.k : b.k || 0, y: b.y || (q ? q.y : 0), till: parseDay(till), face: q ? q.face : 1000,
            c: c, year: c * Math.max(1, Math.round(365 / per)),
            pays: couponDays(next, per, till).map(function (d) { return { m: d.getMonth(), day: d.getDate(), at: +d }; })
        };
    }
    PB.market = function () {
        var list = sheet();
        if (!list) return null;
        var live = quotes && !list.demo;
        var ok = function (o) { return o.p > 0; };
        return {
            demo: list.demo,
            // live — цены биржи свежие; stale — биржа молчит, считаем по сохранённым
            state: list.demo ? 'demo' : !failed && live ? 'live' : failed ? 'stale' : 'wait',
            at: live ? quotes.at : '',
            bonds: list.bonds.map(function (b) { return bondOf(b, list); }).filter(ok),
            ladder: list.ladder.map(function (b) { return bondOf(b, list); }).filter(ok),
            tiers: TIERS.map(function (x, i) {
                return { r: x.r, n: x.n, w: x.w, l: (list.tiers[i] || []).map(function (s) {
                    var q = live ? quotes.s[s.t] : null, p = q ? q.p : s.p;
                    return { t: s.t, n: s.n, p: p, target: s.target, sector: s.sector, lot: q ? q.lot : 0, up: s.target > 0 && p > 0 ? s.target / p - 1 : null };
                }).filter(ok) };
            })
        };
    };

    // ---------- состав ----------
    function unit(o, fee) { return (o.p + (o.k || 0)) * (1 + fee); }

    // поровну на выпуски, остаток добираем самыми доходными
    function even(list, budget, fee) {
        var live = list.filter(function (o) { return unit(o, fee) <= budget; }), q = {}, left = budget, on = true;
        live.forEach(function (o) {
            q[o.t] = Math.floor(budget / live.length / unit(o, fee));
            left -= q[o.t] * unit(o, fee);
        });
        live.sort(function (a, b) { return b.y - a.y; });
        while (on) {
            on = false;
            live.forEach(function (o) { if (unit(o, fee) <= left) { q[o.t]++; left -= unit(o, fee); on = true; } });
        }
        return { q: q, cost: budget - left };
    }
    // у эшелона свой вес; внутри поровну и целыми лотами, остаток — в первую бумагу
    function stocks(tiers, budget, fee) {
        var cost = 0;
        var out = tiers.map(function (x) {
            var bud = budget * x.w, left = bud, q = {};
            var add = function (s, money) {
                var lot = s.lot || 1, n = Math.floor(money / (unit(s, fee) * lot)) * lot;
                q[s.t] = (q[s.t] || 0) + n;
                left -= n * unit(s, fee);
            };
            x.l.forEach(function (s) { add(s, bud / x.l.length); });
            if (x.l[0]) add(x.l[0], left);
            cost += bud - left;
            return { r: x.r, n: x.n, l: x.l, q: q, sum: bud - left };
        });
        return { tiers: out, cost: cost };
    }

    // params: { goal: 'grow'|'month'|'work', sum, eq (доля акций 0–100), fee, tax }
    PB.plan = function (P, M) {
        var grow = P.goal === 'grow', list = P.goal === 'month' && M.ladder.length ? M.ladder : M.bonds, eq = grow ? P.eq : 0;
        var B = even(list, P.sum * (1 - eq / 100), P.fee), E = stocks(M.tiers, P.sum * eq / 100, P.fee);
        var rows = list.slice().sort(function (a, b) { return b.y - a.y; }).map(function (o) {
            var q = B.q[o.t] || 0;
            return { o: o, q: q, sum: q * unit(o, P.fee), coupon: q * o.c * (1 - P.tax), year: q * o.year * (1 - P.tax) };
        });
        // выплаты на год вперёд: по месяцам календаря и ближайшая по времени
        var pays = [];
        rows.forEach(function (r) {
            if (r.q) r.o.pays.forEach(function (d) { pays.push({ m: d.m, day: d.day, at: d.at, o: r.o, v: r.coupon }); });
        });
        pays.sort(function (a, b) { return a.m - b.m || a.day - b.day; });
        var months = [];
        for (var m = 0; m < 12; m++) months.push(pays.reduce(function (s, x) { return s + (x.m === m ? x.v : 0); }, 0));
        return {
            eq: eq, bonds: rows, bondCost: B.cost, tiers: E.tiers, stockCost: E.cost, cost: B.cost + E.cost, rest: P.sum - B.cost - E.cost,
            pays: pays, months: months, payYear: months.reduce(function (a, b) { return a + b; }, 0),
            first: pays.slice().sort(function (a, b) { return a.at - b.at; })[0] || null
        };
    };
    PB.unit = unit;
    // сумма под желаемый доход в месяц — по средней купонной доходности лесенки
    PB.needFor = function (perMonth, P, M) {
        var l = M.ladder.length ? M.ladder : M.bonds;
        var r = l.reduce(function (a, o) { return a + o.year / unit(o, P.fee); }, 0) / (l.length || 1) * (1 - P.tax);
        return r > 0 ? Math.ceil(perMonth * 12 / r / 1e4) * 1e4 : 0;
    };

    // ---------- риск-профиль ----------
    // Баллы ответов — из VG_Q (vanguard-test.js), чтобы телефон и десктоп не разошлись;
    // здесь только свои формулировки: s — короткое имя шага, t и o — правки текста.
    var STEPS = [
        { s: 'Когда начнёте выводить' },
        { s: 'Сколько будете тратить' },
        { s: 'Долгий срок для вас', t: 'Что для вас «долгосрочные инвестиции»?' },
        { s: 'Если портфель упал на 31%', drop: 0.31, o: ['Продам всё, что осталось', 'Продам часть', 'Ничего не буду делать', 'Докуплю подешевевшее'] },
        { s: 'Стабильность важнее дохода' },
        { s: 'Уход в защитные активы', t: 'При падении рынка я перехожу в защитные активы: золото, депозиты.' },
        { s: 'Вложусь по совету друга' },
        { s: 'Если облигации упали на 4%', drop: 0.04 },
        { s: 'Какой портфель выберете', t: 'У вас есть 1 000 000 ₽. Какой из трёх портфелей выберете?', o: ['Низкий риск, низкий доход', 'Средний риск, средний доход', 'Высокий риск, высокий доход'] },
        { s: 'Ваши доходы', t: 'Насколько стабильны ваши доходы: зарплата, бизнес, пенсия?' },
        { s: 'Ваши знания', t: 'Как вы оцениваете свои знания об инвестициях?' }
    ];
    PB.quiz = function () {
        var src = [];
        try { src = VG_Q; } catch (e) {}
        return src.map(function (q, i) {
            var x = STEPS[i] || {};
            return { t: x.t || q.t, s: x.s || q.t, drop: x.drop || 0, o: q.o.map(function (o, j) { return [x.o && x.o[j] ? x.o[j] : o[0], o[1]]; }) };
        });
    };
    // m — верхняя граница баллов; пороги те же, что в VG_PROFILES
    PB.PROFILES = [
        { e: 0, m: 22, n: 'Доходный', t: 'Доходный портфель', d: 'Главное для вас сохранить вложенное. Подойдут облигации, акции не нужны.', h: '1–2 года', r: 'по необходимости' },
        { e: 20, m: 28, n: 'Консервативный', t: 'Консервативный портфель', d: 'Главное сохранить капитал. Небольшая доля акций нужна, чтобы обгонять инфляцию.', h: '1–3 года', r: 'по необходимости' },
        { e: 30, m: 35, n: 'Осторожный', t: 'Осторожный портфель', d: 'Безопасность для вас важнее прибыли, но расти портфель тоже должен.', h: '3–5 лет', r: 'раз в год' },
        { e: 40, m: 41, n: 'Умеренный', t: 'Умеренный портфель', d: 'Золотая середина: риск и возможности примерно поровну.', h: '3–7 лет', r: 'раз в год' },
        { e: 50, m: 48, n: 'Сбалансированный', t: 'Сбалансированный портфель', d: 'Вы спокойно переносите колебания рынка ради роста на длинном сроке.', h: '5–10 лет', r: 'раз в год' },
        { e: 60, m: 54, n: 'Рост', t: 'Портфель роста', d: 'Вам важно приумножить капитал, и к просадкам вы готовы.', h: '5–10 лет', r: '1–2 раза в год' },
        { e: 70, m: 60, n: 'Активный рост', t: 'Портфель активного роста', d: 'Высокая доходность для вас важнее ровной кривой.', h: '5–10 лет', r: '1–2 раза в год' },
        { e: 80, m: 999, n: 'Агрессивный', t: 'Агрессивный портфель', d: 'Вы ищете максимальную прибыль, и сильные колебания вас не пугают.', h: 'от 5 лет', r: 'по ситуации' }
    ];
    PB.profileByScore = function (s) { return PB.PROFILES.filter(function (p) { return s <= p.m; })[0]; };
    // ближайший профиль к доле акций; ровно посередине — тот, что спокойнее
    PB.profileNear = function (eq) {
        return PB.PROFILES.reduce(function (a, p) { return Math.abs(p.e - eq) < Math.abs(a.e - eq) ? p : a; });
    };
    // насколько портфель может просесть, % от суммы, при такой доле акций
    var DROP = [[0, 5], [20, 10], [30, 15], [40, 20], [50, 25], [60, 35], [70, 40], [80, 50], [90, 60], [100, 70]];
    PB.drawdown = function (eq) {
        for (var i = 1; i < DROP.length; i++) if (eq <= DROP[i][0]) {
            var a = DROP[i - 1], b = DROP[i];
            return a[1] + (b[1] - a[1]) * (eq - a[0]) / (b[0] - a[0]);
        }
        return 70;
    };

    PB.util = { num: num, iso: iso, parseDay: parseDay, addDays: addDays, today: today, readJson: readJson, writeJson: writeJson, getJson: getJson };
})();
