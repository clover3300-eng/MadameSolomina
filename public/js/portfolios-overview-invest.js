// ======================================================================
// portfolios-overview-invest.js — «Вложить свободные деньги» на «Обзоре»: что купить, на
// сколько и что изменится. Встаёт справа на место списка бумаг.
// ----------------------------------------------------------------------
// Подбор считает PF.ovs.invest: по стратегии портфеля или из того, что отметили руками.
//
// ДЕНЬГИ. Здесь ничего не покупается. «Купить» собирает список, и каждая бумага из него
// открывается в обычной форме заявки (openTv), со всеми её проверками и подтверждением:
// отправляет человек, по одной. Без брокера купленное записывают в портфель через его
// настройку, где всё видно и можно поправить до сохранения.
// ======================================================================
(function () {
    'use strict';
    var PF = window.PF, X = PF.ovx, V = PF.ovs, C = PF.ovc, O = PF.ovg, G = X.G, I = X.I, IC = X.IC, MF = X.MF, NB = X.NB;
    var esc = PF.esc, set = X.set, f0 = X.f0, rub = X.rub, pc1 = X.pc1, pct = X.pct;
    var D = null;          // { id, sum, pk, auto, tab, op, Q: [{ t, n, b, q, unit, s, ok }] }

    function W() { return PF.ovw; }
    function pf() { return D && PF.findPf(D.id); }
    function on() { if (D && !pf()) D = null; return !!D; }
    function num(s) { return +String(s).replace(/\s/g, '').replace(',', '.').replace(/[^\d.]/g, '') || 0; }
    function open() {
        if (D) { D = null; return; }
        var v = PF.visibleItems(), one = W().single(), p = one || v.slice().sort(function (a, b) { return (+b.cash || 0) - (+a.cash || 0); })[0];
        if (!p) return;
        O.drop();
        if (G.t) X.closeTv();
        D = { id: p.id, sum: Math.floor(+p.cash || 0), pk: null, auto: false, tab: 'stk', op: null, Q: null };
        // фокус после того, как список справа перерисуется
        setTimeout(function () { var i = X.N.comp && X.N.comp.querySelector('.iv-s input'); if (i && !X.hid()) { i.focus({ preventScroll: true }); i.select(); } }, 0);
    }
    function close() { D = null; }

    // ---------- части ----------
    function income(c) { return c.L.reduce(function (s, r) { var e = r.b && r.q ? C.econ(r.t, r.inv / r.q) : null; return s + (r.b ? e ? e.perDay * r.q : 0 : C.divYear(r.t) * r.q / 365); }, 0); }
    function ln(n, a, b) { return '<div><span>' + n + '</span><b>' + a + I(W().TI.to) + b + '</b></div>'; }
    function till(t) { var d = W().till(t); return d ? 'до ' + d : ''; }
    function row(R, c, t, l, v, cls) {
        var a = R.by[t], o = R.K.indexOf(t) >= 0, x = R.X.filter(function (z) { return z.t === t; })[0], h = c.L.filter(function (z) { return X.same(z.t, t); })[0];
        return '<button type="button" class="p-o iv-o" data-p="ivt" data-v="' + esc(t) + '" aria-pressed="' + o + '"><i>' + I(o ? IC.tick : W().TI.plus) + '</i><span><b>' + esc(a.n || t) + '</b><small>' + l + (h ? (l ? ', ' : '') + 'у вас ' + pc1(h.v / c.val * 100) : '') + '</small></span>' +
            '<span><b class="num ' + (cls || '') + '" data-money="off">' + v + '</b><small>' + (x ? f0(x.q) + NB + 'шт, ' + W().m(rub(x.s)) : o ? 'не хватает денег' : W().pub(X.fp(a.b ? a.unit - C.nkd(t) : a.unit, t))) + '</small></span></button>';
    }
    // первые n и всё отмеченное; остальное под кнопкой
    function cut(R, k, L, n) { return D.op === k ? L : L.filter(function (t, i) { return i < n || R.K.indexOf(t) >= 0; }); }
    function more(k, L, S) { var n = L.length - S.length; return n || D.op === k ? '<button type="button" class="mr_" data-p="ivx" data-v="' + k + '">' + (D.op === k ? 'Свернуть' : 'Ещё ' + n) + '</button>' : ''; }

    function shell(p) {
        var k = V.stOf(p), many = !W().single();
        return '<div class="iv-h"><div><h2>Вложить свободные деньги</h2><p class="sub">' + (k ? 'По стратегии «' + V.STR[k][0] + '»' : 'По-своему, без стратегии') + '</p></div><button type="button" data-p="ivno" title="Закрыть" aria-label="Закрыть">' + I(IC.x) + '</button></div>' +
            '<div class="iv-s"><label><input inputmode="numeric" autocomplete="off" aria-label="Сколько вложить, рублей"><u>₽</u></label>' + (p.cash >= 1 ? '<div><button type="button" data-p="ivq" data-v="' + Math.floor(p.cash) + '">Все</button><button type="button" data-p="ivq" data-v="' + Math.floor(p.cash / 2) + '">Половина</button></div>' : '') +
            (many ? '<button type="button" class="iv-p" data-p="pop" data-v="ivp" aria-haspopup="true"><span>В портфель</span><b>' + W().dot(p) + esc(p.name) + I(O.CHV) + '</b></button>' : '') + '</div>' +
            '<div class="iv-m0"></div><div class="p-b iv-b"></div><p class="iv-w" role="status"></p><button type="button" class="p-go iv-g" data-p="ivgo"></button>';
    }
    function paint(el) {
        var p = pf();
        if (D.Q) { queue(el, p); return; }
        if (set(el, shell(p))) { var i = el.querySelector('.iv-s input'); i.value = D.sum ? f0(D.sum) : ''; }
        body(el, p);
    }
    function body(el, p) {
        var R = V.invest(p, D), K = R.K.filter(Boolean), c = X.calc([p]), a = X.calc([V.withBuys(p, R.X)]), P = W().per(), g = R.g, s = R.X.reduce(function (z, x) { return z + x.s; }, 0), st = V.stOf(p), H = '', L = '', Z = C.ofz(), m = W().m;
        var ready = Z.length || (R.T || []).some(function (x) { return x.length; });
        var back = D.pk || !K.length && ready ? '<button type="button" class="mr_ rs_" data-p="ivz">' + (st ? 'Вернуть по стратегии' : 'Подобрать за меня') + '</button>' : '';
        if (!ready) L = '<div class="p-m">Загружаем цены, чтобы подобрать бумаги.</div>';
        else if (g === 'pay') {
            var A = R.P, B = V.pays(a.L), mx = Math.max.apply(0, B.concat(1)), i6 = [0, 1, 2, 3, 4, 5], hid = X.hid();
            H = '<div class="iv-r">' + ln('Самый слабый месяц', m(rub(Math.min.apply(0, A))), m(rub(Math.min.apply(0, B)))) + '</div><div class="iv-m" role="img" aria-label="Выплаты по месяцам до и после покупки">' +
                i6.concat(i6).map(function (k, i) { return '<span title="' + MF[i] + (hid ? '' : ': ' + rub(A[k]) + ', станет ' + rub(B[k])) + '"><i style="height:' + (B[k] / mx * 100).toFixed(1) + '%"><u style="height:' + (B[k] ? A[k] / B[k] * 100 : 0).toFixed(1) + '%"></u></i><small>' + MF[i].charAt(0) + '</small></span>'; }).join('') + '</div>' +
                '<div class="iv-c"><span><i></i>приходит сейчас</span><span><i class="n"></i>добавит покупка</span>' + back + '</div>';
            L = i6.sort(function (x, y) { return (B[y] - A[y]) - (B[x] - A[x]); }).map(function (k) {
                var T = Z.filter(function (z) { return z.mo === k; }).map(function (z) { return z.t; }), add = B[k] - A[k], S = cut(R, 'm' + k, T, 2), nm = MF[k] + ' и ' + MF[k + 6].toLowerCase();
                if (!T.length) return '';
                return add > .5 || !R.X.length || D.op === 'm' + k ? '<div class="p-k"><span><b>' + nm + '</b></span><span>' + (add > .5 ? m('+' + rub(add)) : '') + more('m' + k, T, S) + '</span></div>' + S.map(function (t) { return row(R, c, t, till(t), pc1(R.by[t].y)); }).join('')
                    : '<div class="p-k ok"><span>' + nm + '</span><span>выплат хватает</span></div>';
            }).join('');
        } else {
            var bn = D.tab === 'bnd', sum = function (b) { return R.X.reduce(function (z, x) { return z + (!!x.b === b ? x.s : 0); }, 0); };
            H = '<div class="iv-r">' + (g === 'cls' ? ln('Облигации, цель ' + V.goalOf(p) + '%', pc1(c.val ? c.bond / c.val * 100 : 0), pc1(a.val ? a.bond / a.val * 100 : 0)) : '') + ln((a.bond ? 'Прибыль ' : 'Дивиденды ') + P.n, m(rub(income(c) * P.m)), m(rub(income(a) * P.m))) + '</div>' +
                '<div class="iv-t" role="tablist">' + [['stk', 'Акции', false], ['bnd', 'ОФЗ', true]].map(function (z) { var v = sum(z[2]); return '<button type="button" role="tab" data-p="ivk" data-v="' + z[0] + '" aria-selected="' + (D.tab === z[0]) + '">' + z[1] + '<small>' + (v ? m(rub(v)) : 'не берём') + '</small></button>'; }).join('') + '</div>';
            if (bn) { var T0 = Z.map(function (z) { return z.t; }), S0 = cut(R, 'b', T0, 7); L = '<div class="iv-l"><span>Самые доходные сверху</span>' + back + '<span>Годовых</span></div>' + S0.map(function (t) { return row(R, c, t, till(t), pc1(R.by[t].y)); }).join('') + '<div class="iv-l">' + more('b', T0, S0) + '</div>'; }
            else {
                var E = V.tierV(c);
                L = '<div class="iv-l">' + O.ask() + back + '<span>Потенциал</span></div>' + V.TIER.map(function (e, i) {
                    var T = R.T[i].map(function (z) { return z.t; }), S = cut(R, 'e' + i, T, 2);
                    if (!T.length) return '';
                    return '<div class="p-k"><span><i class="rm">' + e[0] + '</i><b>' + e[1] + '</b></span>' + (st === 'grow' && E.S ? '<small>' + Math.round(E.V[i] / E.S * 100) + '%, цель ' + Math.round(e[3] * 100) + '%</small>' : '') + more('e' + i, T, S) + '</div>' +
                        S.map(function (t) { var v = R.by[t].pot; return row(R, c, t, esc(t), v == null ? '—' : pct(v, 0), v == null ? '' : X.cl(v)); }).join('');
                }).join('');
                if (!R.T.some(function (x) { return x.length; })) L = '<div class="p-m">Таблица эшелонов ещё не загрузилась. ОФЗ уже можно выбрать.</div>';
            }
        }
        set(el.querySelector('.iv-m0'), H);
        set(el.querySelector('.iv-b'), L);
        Array.prototype.forEach.call(el.querySelectorAll('[data-p="ivq"]'), function (b) { b.setAttribute('aria-pressed', +b.getAttribute('data-v') === D.sum); });
        var b = el.querySelector('.iv-g'), w = el.querySelector('.iv-w'), cash = +p.cash || 0, no = D.sum - cash, left = D.sum - s;
        D.X = R.X;
        b.disabled = !R.X.length || no > .5;
        set(b, R.X.length ? 'Купить на ' + m(rub(s)) : 'Купить');
        w.className = 'iv-w' + (no > .5 ? ' bad' : '');
        set(w, no > .5 ? 'В портфеле свободно ' + m(rub(cash)) + ', не хватает ' + m(rub(no)) : !D.sum ? 'Введите сумму.' : !R.X.length ? !ready ? '' : K.length ? 'Не хватает даже на одну бумагу. Введите больше или выберите дешевле.' : 'Отметьте, что купить.' : left >= 1 ? 'Останется ' + m(rub(left)) : '');
    }

    // ---------- покупаем по одной ----------
    function queue(el, p) {
        var why = PF.pftOv.why(), n = D.Q.filter(function (x) { return x.ok; }).length, nx = D.Q.filter(function (x) { return !x.ok; })[0], m = W().m, s = D.Q.reduce(function (z, x) { return z + x.s; }, 0);
        var put = !p.broker ? '<button type="button" class="' + (why || !nx ? 'p-go iv-g' : 'iv-n') + '" data-p="ivput">Записать покупки в портфель</button>' : '';
        set(el, '<div class="iv-h"><div><h2>Купить на ' + m(rub(s)) + '</h2><p class="sub">' + (why ? 'Список для покупки' : n ? 'Отправлено ' + n + ' из ' + D.Q.length : 'Заявки отправляете вы, по одной') + '</p></div><button type="button" data-p="ivno" title="Закрыть" aria-label="Закрыть">' + I(IC.x) + '</button></div>' +
            '<div class="p-b iv-b">' + D.Q.map(function (x) {
                return '<' + (why ? 'div' : 'button type="button" data-p="ivn" data-v="' + esc(x.t) + '"') + ' class="p-o iv-o" aria-pressed="' + !!x.ok + '"><i>' + (x.ok ? I(IC.tick) : '') + '</i><span><b>' + esc(x.n || x.t) + '</b><small>' + (x.ok ? 'заявка отправлена' : f0(x.q) + NB + 'шт по ' + W().pub(X.fp(x.b ? x.unit - C.nkd(x.t) : x.unit, x.t))) + '</small></span><span><b>' + m(rub(x.s)) + '</b></span></' + (why ? 'div' : 'button') + '>';
            }).join('') + '</div>' +
            '<p class="iv-w">' + (why ? X.WHY[why][0] + (p.broker ? '' : ' Купленное у брокера можно записать в портфель сразу.') : nx ? 'Откроется форма заявки: проверьте цену и количество и подтвердите.' : p.broker ? 'Все заявки отправлены. Портфель обновится, когда сделки пройдут.' : 'Все заявки отправлены. Запишите покупки, чтобы увидеть их в этом портфеле.') + '</p>' +
            (why || !nx ? '' : '<button type="button" class="p-go iv-g" data-p="ivn" data-v="' + esc(nx.t) + '">Заявка: ' + esc(nx.n || nx.t) + '</button>') + put +
            (why ? '<button type="button" class="iv-n" data-act="term">' + X.WHY[why][1] + '</button>' : '') + '<button type="button" class="iv-n" data-p="ivbk">Вернуться к выбору</button>');
    }
    // заявка ушла: отмечаем бумагу и возвращаем список, чтобы открыть следующую
    function sent(t) {
        if (!on() || !D.Q) return;
        D.Q.forEach(function (x) { if (X.same(x.t, t)) x.ok = 1; });
        if (G.t) X.closeTv();
        W().redraw();
    }

    function act(p, v) {
        if (!/^iv/.test(p) || !on()) return false;
        var sel = '';
        if (p === 'ivno') D = null;
        else if (p === 'ivq') { D.sum = +v; var i = X.N.comp.querySelector('.iv-s input'); if (i) i.value = D.sum ? f0(D.sum) : ''; sel = '[data-p="ivq"][data-v="' + v + '"]'; }
        else if (p === 'ivp') { window.sbPop.close(); D = { id: v, sum: Math.floor(+(PF.findPf(v) || {}).cash || 0), pk: null, auto: false, tab: D.tab, op: null, Q: null }; }
        else if (p === 'ivt') {
            var R = V.invest(pf(), D), K = R.K.slice(), z = R.by[v];
            if (R.g === 'pay') { var mo = (C.ofz().filter(function (a) { return a.t === v; })[0] || {}).mo; if (mo >= 0) K[mo] = v; }
            else if (z) K = K.indexOf(v) >= 0 ? K.filter(function (t) { return t !== v; }) : K.concat(v);
            D.pk = K; sel = '[data-p="ivt"][data-v="' + v + '"]';
        }
        else if (p === 'ivk') { D.tab = v; D.op = null; sel = '[data-p="ivk"][data-v="' + v + '"]'; }
        else if (p === 'ivx') { D.op = D.op === v ? null : v; sel = '[data-p="ivx"][data-v="' + v + '"]'; }
        else if (p === 'ivz') { D.pk = null; D.auto = true; }
        else if (p === 'ivgo') { D.Q = (D.X || []).map(function (x) { return Object.assign({ ok: 0 }, x); }); sel = '.iv-g'; }
        else if (p === 'ivbk') { D.Q = null; sel = '.iv-s input'; }
        else if (p === 'ivn') { var q = D.Q.filter(function (x) { return x.t === v; })[0]; if (q) X.openTv(q.t, q.q); return true; }
        else if (p === 'ivput') { var P = pf(), Q = D.Q; D = null; PF.ove.open(P.id, Q); return true; }
        W().redraw();
        var b = p === 'ivk' && X.N.comp.querySelector('.iv-b'); if (b) b.scrollTop = 0;
        if (sel) X.focusIn(X.N.comp, sel);
        return true;
    }
    function pop(v, b) {
        if (v !== 'ivp' || !on()) return false;
        window.sbPop.open('ivp', b, PF.visibleItems().map(function (p) { return '<button type="button" data-p="ivp" data-v="' + esc(p.id) + '" aria-pressed="' + (D.id === p.id) + '">' + W().dot(p) + '<span>' + esc(p.name) + '</span>' + (D.id === p.id ? I(IC.tick) : '') + '</button>'; }).join(''));
        return true;
    }
    document.addEventListener('input', function (e) {
        if (!on() || !e.target.closest || !e.target.closest('.ovx .iv-s')) return;
        D.sum = num(e.target.value);
        body(X.N.comp, pf());
    });
    document.addEventListener('change', function (e) { if (on() && e.target.closest && e.target.closest('.ovx .iv-s')) e.target.value = D.sum ? f0(D.sum) : ''; });
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && on() && !G.t && X.N.comp && X.N.comp.offsetWidth && !e.defaultPrevented) { D = null; W().redraw(); }
    });

    PF.ovi = { on: on, open: open, close: close, paint: paint, act: act, pop: pop, sent: sent };
})();
