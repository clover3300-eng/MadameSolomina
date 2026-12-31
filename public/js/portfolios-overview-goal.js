// ======================================================================
// portfolios-overview-goal.js — цель портфеля на «Обзоре»: линия долей, кольцо с целью,
// выбор стратегии, эшелоны. Грузится до portfolios-overview-wide.js и -edit.js, они его зовут.
// ----------------------------------------------------------------------
// ЛИНИЯ И КОЛЬЦО — одна фигура. В «Составе» доли лежат линией, в «Ребалансе» та же линия
// сгибается в кольцо, снаружи встаёт цель. t: 0 линия, 1 кольцо; g: рост столбиков выплат.
//
// ЧЕРНОВИК ЦЕЛИ. Пока не нажали «Сохранить цель», правка живёт в draft и до хранилища не
// доходит: PF.saveStore() зовут из многих мест, и правка прямо в портфеле сохранилась бы сама.
// Страница берёт портфели через PF.ovg.over(), там черновик уже подставлен.
//
// В настройке портфеля черновик не нужен, там правят копию: её даёт PF.ovg.edit (см. -edit.js).
// ======================================================================
(function () {
    'use strict';
    var PF = window.PF, X = PF.ovx, V = PF.ovs, S = X.S, I = X.I, IC = X.IC, NB = X.NB, MN = X.MN, MF = X.MF;
    var esc = PF.esc, f0 = X.f0, rub = X.rub, pc1 = X.pc1;
    var CHV = '<path d="m7 10 5 5 5-5"/>', PLUS = '<path d="M12 5v14M5 12h14"/>', NEXT = '<path d="m9 18 6-6-6-6"/>';
    var LINK = '<path d="M10 14a4.5 4.5 0 0 0 6.4.4l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4-.4l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>';
    var FREE = '<path d="m13.5 5 .5-.5a4.5 4.5 0 0 1 6.4 6.4l-2 2"/><path d="m10.5 19-.5.5a4.5 4.5 0 0 1-6.4-6.4l2-2"/><path d="M8 3.5V6M3.5 8H6M16 20.5V18M20.5 16H18"/>';
    var ASK = '<path d="M9.2 9a2.9 2.9 0 0 1 5.6 1c0 2-2.8 2.5-2.8 4.5M12 18h.01"/>';
    var draft = null;                      // { id, st, gt, targetBond }

    function m(t) { return '<span class="num" data-money>' + t + '</span>'; }
    function share(v) { return Math.round(v * 100); }

    // ---------- черновик ----------
    function over(ps) { return draft ? ps.map(function (p) { return p.id === draft.id ? V.copy(p, draft) : p; }) : ps; }
    function drop() { var h = !!draft; draft = null; return h; }
    function change(p, o) {
        if (PF.ovg.edit) { PF.ovg.edit.goal(o); return; }
        draft = Object.assign({ id: p.id }, o);
        PF.ovg.redraw();
    }
    function save() {
        var p = draft && PF.findPf(draft.id);
        if (!p) { drop(); return; }
        ['st', 'gt'].forEach(function (k) { if (draft[k] === undefined) delete p[k]; else p[k] = draft[k]; });
        p.targetBond = draft.targetBond == null ? null : draft.targetBond;
        drop();
        PF.saveStore();
        PF.renderPortfolios();
        PF.toast('Цель портфеля «' + p.name + '» сохранена');
    }
    function cur() { return PF.ovg.edit ? PF.ovg.edit.get() : over(X.scoped())[0]; }
    function step(d) { var p = cur(); change(p, V.pickGoal(p, Math.round(((V.goalOf(p) || 0) + d) / 5) * 5)); }

    // ---------- из чего состоит фигура ----------
    function classes(c) { return [['stk', 'Акции', c.stock], ['bnd', 'Облигации', c.bond], ['csh', 'Деньги', c.cash]].filter(function (a) { return a[2] > 0; }); }
    function tones(L, T) {
        var o = [];
        ['stk', 'bnd'].forEach(function (k) {
            var A = L.filter(function (r) { return (r.b ? 'bnd' : 'stk') === k; });
            A.forEach(function (r, i) { o.push({ t: r.t, k: k, n: r.n, v: r.v / T, c: 'color-mix(in srgb,var(--' + k + ') ' + Math.round(100 - 58 * (i / Math.max(1, A.length - 1))) + '%,var(--pop))' }); });
        });
        return o;
    }
    function model(ps) {
        var c = X.calc(ps), tot = c.val + c.cash, one = ps.length === 1, x = one ? V.plan(ps[0], S.how) : null, K = classes(c);
        var s0 = K.length < 2 && c.L.length ? tones(c.L, c.val) : K.map(function (a) { return { k: a[0], n: a[1], v: a[2] / tot, c: 'var(--' + a[0] + ')' }; }), s1 = s0, g = x ? V.gtype(ps[0]) : '';
        if (g === 'cls' && c.val > 0) s1 = [['stk', 'Акции', c.stock], ['bnd', 'Облигации', c.bond]].map(function (a) { return { k: a[0], n: a[1], v: a[2] / c.val, c: 'var(--' + a[0] + ')' }; });
        else if (g === 'eq' && c.val > 0) s1 = tones(c.L, c.val);
        return { c: c, p: ps[0], x: x, g: g, s0: s0, s1: s1, K: K, tot: tot };
    }

    // ---------- рисуем ----------
    function radius(W) { return W < 400 ? 60 : 72; }
    function at(cx, r, f) { var a = (f - .5) * 2 * Math.PI; return (cx + Math.sin(a) * r).toFixed(2) + ' ' + (cx - Math.cos(a) * r).toFixed(2); }
    function arc(cx, r, a, b) { return b <= a ? '' : 'M' + at(cx, r, a) + 'A' + r + ' ' + r + ' 0 0 1 ' + at(cx, r, (a + b) / 2) + 'A' + r + ' ' + r + ' 0 0 1 ' + at(cx, r, b); }
    function wedge(cx, r0, r1, a, b) {
        function P(r, x) { return (cx + Math.sin(x) * r).toFixed(2) + ' ' + (cx - Math.cos(x) * r).toFixed(2); }
        return 'M' + P(r0, a) + 'L' + P(r1, a) + 'A' + r1 + ' ' + r1 + ' 0 0 1 ' + P(r1, b) + 'L' + P(r0, b) + 'A' + r0 + ' ' + r0 + ' 0 0 0 ' + P(r0, a) + 'Z';
    }
    function draw(el, M, t, g) {
        var w = el.parentNode, W = w.clientWidth;
        if (!W) return;
        var R = radius(W), cx = R + 25, gt = M.g, goal = V.goalOf(M.p || {}), hid = X.hid(), o = '', T = 0, n = 0, a = 0;
        // дуга длиной L с углом th: при th = 0 это прямая, при полном круге — кольцо
        var L = W - 4 + (2 * Math.PI * R - W + 4) * t, k = 2 * Math.PI * t / L, mx = W / 2 + (cx - W / 2) * t, my = 5 + 20 * t, sw = 10 + 10 * t;
        function pt(f) { var s = (f - .5) * L; return k < 1e-5 ? [mx + s, my] : [mx + Math.sin(k * s) / k, my + (1 - Math.cos(k * s)) / k]; }
        var H = t === 0 ? 10 : Math.max(10, my + (1 - Math.cos(Math.min(Math.PI, Math.PI * t))) / k + 5 + 20 * t), mon = gt === 'pay' && t === 1 && M.x && M.x.M;
        w.style.height = (mon ? 2 * cx : H) + 'px';
        w.style.setProperty('--x', 2 * cx + 14 + 'px');
        if (!mon) {
            var use = !t ? M.s0 : gt !== 'cls' ? M.s1 : M.s1.map(function (s) {
                var from = M.s0.filter(function (z) { return z.k === s.k; }).reduce(function (x, z) { return x + z.v; }, 0);
                return Object.assign({}, s, { v: s.v * t + (1 - t) * from });
            }).concat(t < 1 ? M.s0.filter(function (z) { return z.k === 'csh'; }).map(function (z) { return Object.assign({}, z, { v: z.v * (1 - t) }); }) : []);
            use = use.filter(function (s) { return s.v > 0; });
            use.forEach(function (s) { T += s.v; n++; });
            var gap = n > 1 ? Math.min(3, L / n / 3) / L / 2 : 0;
            use.forEach(function (s) {
                var b = a + s.v / T, q = [], j, N;
                if (b - a > gap * 2 + 1e-4) {
                    N = Math.max(1, Math.ceil((b - a) * 64 * (t ? Math.max(.4, t) : .02)));
                    for (j = 0; j <= N; j++) q.push(pt(a + gap + (b - a - gap * 2) * j / N).map(function (z) { return z.toFixed(2); }).join(' '));
                    o += '<path d="M' + q.join('L') + '" stroke="' + s.c + '" stroke-width="' + sw.toFixed(1) + '" ' + (s.t ? 'data-tk="' + esc(s.t) + '"' : t ? '' : 'data-p="cls" data-v="' + s.k + '"') + ' class="' + (S.view === 'pap' && X.cls() && s.k !== X.cls() && !PF.ovg.edit ? 'of' : '') + '"><title>' + esc(s.n) + ': ' + pc1(s.v / T * 100) + '</title></path>';
                }
                a = b;
            });
            if (!M.s1.length && t) o = '<circle cx="' + cx + '" cy="' + cx + '" r="' + R + '" stroke="var(--line2)" stroke-width="2" stroke-dasharray="3 6"/>';
        }
        var op = Math.max(0, t * 5 - 4), c1 = '', c2 = '', c = M.c;
        if (op && gt === 'cls' && M.s1.length) {
            var G = 1 - goal / 100, r = R + 18, z = (G - .5) * 2 * Math.PI, e = .006;
            o += '<g opacity="' + op + '"><path d="' + arc(cx, r, e, G - e) + '" stroke="var(--stk)" stroke-width="4"/><path d="' + arc(cx, r, G + e, 1 - e) + '" stroke="var(--bnd)" stroke-width="4"/>' +
                '<circle class="hd" tabindex="0" role="slider" aria-label="Цель: доля облигаций" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + goal + '" aria-valuetext="' + goal + '%" cx="' + (cx + Math.sin(z) * r).toFixed(2) + '" cy="' + (cx - Math.cos(z) * r).toFixed(2) + '" r="8"/></g>';
        }
        if (op && gt === 'eq' && M.s1.length > 1) o += '<g opacity="' + op + '">' + M.s1.map(function (s, i) { return '<path d="' + arc(cx, R + 18, (i + .06) / M.s1.length, (i + .94) / M.s1.length) + '" stroke="' + s.c + '" stroke-width="4"/>'; }).join('') + '</g>';
        if (op) {
            if (mon) {
                var x = M.x, r0 = R * .6, r1 = R + 4;
                MN.forEach(function (nm, i) {
                    var A = (i + .05) / 6 * Math.PI, B = (i + .95) / 6 * Math.PI, v = x.T > 0 ? x.M[i] / x.T : 0, md = (A + B) / 2;
                    o += '<path class="tr" d="' + wedge(cx, r0, r1, A, B) + '"/>' +
                        (v > 0 ? '<path fill="var(--bnd)" stroke="none" d="' + wedge(cx, r0, r0 + (r1 - r0) * Math.min(1, Math.max(.04, v * g)), A, B) + '"><title>' + MF[i] + (hid ? '' : ': ' + rub(x.M[i])) + '</title></path>' : '') +
                        (x.T > 0 && v < .95 && g === 1 ? '<path class="ad" d="' + wedge(cx, r0 + (r1 - r0) * v + 1.5, r1 - .5, A, B) + '"><title>' + MF[i] + (hid ? ': не хватает до ровных выплат' : ': не хватает ' + rub(x.T - x.M[i])) + '</title></path>' : '') +
                        '<text x="' + (cx + Math.sin(md) * (r1 + 14)).toFixed(1) + '" y="' + (cx - Math.cos(md) * (r1 + 11) + 3.5).toFixed(1) + '" class="mn">' + nm + '</text>';
                });
                c1 = hid ? '•••' : x.wait ? '…' : f0(x.M.reduce(function (s, v) { return s + v; }, 0) / 12); c2 = '₽ в мес.';
            } else if (gt === 'cls' && c.val > 0) { c1 = share(c.bond / c.val) + '%'; c2 = 'облигации'; }
            else if (gt === 'eq' && M.s1.length) { c1 = M.s1.length; c2 = PF.plural(M.s1.length, 'бумага', 'бумаги', 'бумаг'); }
            else if (M.K.length) { var top = M.K.slice().sort(function (p, q) { return q[2] - p[2]; })[0]; c1 = share(top[2] / M.tot) + '%'; c2 = top[1].toLowerCase(); }
            o += '<g opacity="' + op + '"><text x="' + cx + '" y="' + (cx + 3) + '" class="c1 ' + (mon ? 'sm' : '') + '">' + c1 + '</text><text x="' + cx + '" y="' + (cx + 19) + '" class="c2">' + c2 + '</text></g>';
        }
        if (el.__r !== o) {
            var f = document.activeElement, had = f && f.classList && f.classList.contains('hd') && el.contains(f);
            el.innerHTML = o; el.__r = o;
            if (had) { f = el.querySelector('.hd'); if (f) f.focus(); }
        }
        var s = w.querySelector('.p-rs');
        if (s) s.style.opacity = op;
    }
    // Страница: линия и кольцо переходят друг в друга. В фоне и при «меньше движения» — сразу
    var A = { t: 0, g: 0, raf: 0 };
    function run(el, ps) {
        cancelAnimationFrame(A.raf);
        if (!el || !ps.length) { A.t = A.g = 0; return; }
        var to = S.view === 'reb' ? 1 : 0, M = model(ps);
        if (document.hidden || window.matchMedia('(prefers-reduced-motion:reduce)').matches) { A.t = to; A.g = 1; }
        draw(el, M, A.t, A.g);
        if (A.t === to && (!to || A.g === 1)) return;
        var f = A.t, g0 = A.g, t0 = performance.now(), D = 560 * Math.abs(to - f) || 1;
        (function next() {
            A.raf = requestAnimationFrame(function (n) {
                var x = Math.max(0, Math.min(1, (n - t0) / D)), e = x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
                A.t = x === 1 ? to : f + (to - f) * e;
                if (x === 1) A.g = to ? Math.min(1, g0 + (n - t0 - D) / 260) : 0;
                draw(el, M, A.t, A.g);
                if (x < 1 || to && A.g < 1) next();
            });
        })();
    }

    // ---------- подпись рядом с кольцом ----------
    function side(ps) {
        var p = ps[0], c = X.calc(ps), x, g, k, h;
        function ln(k, n, a, b) { return '<div><i style="--c:var(--' + k + ')"></i><span>' + n + '</span><em class="num">' + a + '</em>' + (b != null ? '<b class="num">' + b + '</b>' : '') + '</div>'; }
        if (ps.length !== 1) return '<div class="gl">' + classes(c).map(function (a) { return ln(a[0], a[1], pc1(a[2] / (c.val + c.cash) * 100)); }).join('') + '</div><p>Цель ставят в каждом портфеле отдельно. Откройте нужный ниже.</p>';
        if (!c.L.length) return c.futs.length ? '<p>Во фьючерсах доли не выравнивают: важнее обеспечение и срок.</p>' : '<p>Здесь появятся доли бумаг и цель: какую часть держать в облигациях или как выровнять выплаты.</p>';
        x = V.plan(p, S.how); g = V.gtype(p); k = V.stOf(p);
        h = '<button type="button" class="gt" data-p="pop" data-v="gt" aria-haspopup="true" title="Стратегия или своя цель"><small>' + (k ? 'По стратегии' : 'По-своему') + '</small><span>' + (k ? V.STR[k][0] : V.GT[g]) + I(CHV) + '</span></button>';
        if (k === 'work') return h + '<p>Только ОФЗ. Каждый купон сразу вкладываем в новую бумагу.</p>';
        if (g === 'cls') {
            var b = share(c.bond / c.val), t = V.goalOf(p);
            return h + '<div class="gl t"><div><span></span><em>сейчас</em><b>цель</b></div>' + ln('stk', 'Акции', 100 - b + '%', 100 - t + '%') + ln('bnd', 'Облигации', b + '%', t + '%') + '</div>' +
                '<div class="gs"><button type="button" data-p="gst" data-v="-5"' + (t <= 0 ? ' disabled' : '') + ' aria-label="Меньше облигаций">' + I('<path d="M5 12h14"/>') + '</button><span>облигаций ' + t + '%</span><button type="button" data-p="gst" data-v="5"' + (t >= 100 ? ' disabled' : '') + ' aria-label="Больше облигаций">' + I(PLUS) + '</button></div>';
        }
        if (g === 'pay') {
            if (x.wait) return h + '<p>Загружаем купоны, чтобы посчитать выплаты.</p>';
            var lo = Math.min.apply(0, x.M), ok = lo > x.T * .95, av = x.M.reduce(function (s, v) { return s + v; }, 0) / 12;
            return h + '<div class="gl t r"><div><span>Сейчас</span><b>' + m(ok ? rub(av) : 'от ' + rub(lo)) + '</b></div><div><span>Цель</span><b>' + m(rub(x.T)) + '</b></div></div><p>' + (ok ? 'Каждый месяц приходит поровну.' : 'Пунктиром то, чего не хватает до ровных выплат.') + '</p>';
        }
        if (g === 'eq') {
            var n = c.L.length, o = x.ops.filter(function (o) { return !o.sw; }).length;
            return h + '<p>' + (n < 2 ? 'Нужны хотя бы две бумаги.' : 'Каждой бумаге по ' + pc1(100 / n) + '. ' + (o ? 'Отклонились ' + o + ' из ' + n + '.' : 'Все на месте.')) + '</p>';
        }
        return h + '<p>Доли не проверяем. Выберите стратегию или свою цель, и появится план.</p>';
    }
    // эшелоны: сколько акций в каждом сейчас и сколько просит стратегия
    function tiers(p) {
        var c = X.calc([p]), E;
        if (V.stOf(p) !== 'grow' || !c.stock || !(E = V.tierV(c)).S) return '';
        return '<div class="p-tr"><div>' + ask('Акции по эшелонам') + '<em>сейчас</em><b>цель</b></div>' + V.TIER.map(function (e, i) {
            var v = E.V[i] / E.S * 100, w = e[3] * 100;
            return '<div class="' + (Math.abs(v - w) > 5 ? 'of' : '') + '"><i class="rm">' + e[0] + '</i><span>' + e[1] + '</span><u title="Сейчас ' + Math.round(v) + '%, цель ' + Math.round(w) + '%"><s style="width:' + Math.min(100, v * 2).toFixed(1) + '%"></s><q style="left:' + w * 2 + '%"></q></u><em class="num">' + Math.round(v) + '%</em><b class="num">' + Math.round(w) + '%</b></div>';
        }).join('') + '</div>';
    }
    function html(ps, full) {
        return '<div class="p-rw"><svg class="rg" aria-hidden="' + !full + '"></svg>' + (full ? '<div class="p-rs">' + side(ps) + '</div>' : '') + '</div>' + (full && ps.length === 1 ? tiers(ps[0]) : '');
    }
    // строка под составом: держится ли портфель стратегии. x — его план
    function line(p, x) {
        var k = V.stOf(p), n = k ? x.ops.filter(function (o) { return !o.sw; }).length : 0;
        return '<button type="button" class="stl ' + (k ? '' : 'no') + '" data-p="view" data-v="reb" title="' + (k ? 'Посмотреть, как портфель держится стратегии' : 'Выбрать стратегию или свою цель') + '">' + I(k ? LINK : FREE) + '<span>' + (k ? '<em>По стратегии </em>«' + V.STR[k][0] + '»' : 'По-своему, без стратегии') + '</span>' +
            (k ? '<small class="' + (n ? 'w' : '') + '">' + (x.wait ? 'считаем' : n ? 'есть отклонения' : 'всё по плану') + '</small>' : '') + I(NEXT) + '</button>';
    }

    // ---------- окошки ----------
    function ask(t) { return '<button type="button" class="ec" data-p="pop" data-v="ech" title="Что такое эшелоны и потенциал" aria-haspopup="true">' + (t || 'Эшелоны') + I(ASK) + '</button>'; }
    function popGoal(b) {
        var p = cur(), k = V.stOf(p), g = V.gtype(p), mix = !V.onlyB(p) && (p.holdings || []).length > 0, no = ' disabled title="Подходит портфелю из одних ОФЗ"';
        function row(a, v, n, d, on, off) { return '<button type="button" class="stg ' + (d ? '' : 'one') + '" data-p="' + a + '" data-v="' + v + '" aria-pressed="' + on + '"' + (off ? no : '') + '><span><b>' + n + '</b>' + (d ? '<small>' + d + '</small>' : '') + '</span>' + (on ? I(IC.tick) : '') + '</button>'; }
        window.sbPop.open('gt', b, '<h3>' + I(LINK) + 'По стратегии</h3>' + Object.keys(V.STR).map(function (v) { return row('str', v, V.STR[v][0], V.STR[v][1], k === v, v !== 'grow' && mix); }).join('') +
            '<h3>' + I(FREE) + 'По-своему</h3><p>Эшелоны не проверяем, цель выбираете сами</p>' + ['cls', 'eq', 'pay', 'none'].map(function (v) { return row('gt', v, V.GT[v], '', !k && g === v, v === 'pay' && mix); }).join(''));
    }
    function popTiers(b, me) {
        window.sbPop.open('ech', b, '<h3>Что такое эшелоны</h3><p>Группы акций по надёжности выплат и потенциалу роста</p>' + V.TIER.map(function (e, i) {
            return '<div class="er ' + (i === me ? 'on' : '') + '"><i>' + e[0] + '</i><span><b>' + e[1] + '</b><small>' + e[2] + '</small></span><em class="num">' + Math.round(e[3] * 100) + '%</em></div>';
        }).join('') + '<div class="ep">Справа доля эшелона в акциях, если вести портфель по стратегии «' + V.STR.grow[0] + '».</div><div class="ep"><b>Потенциал</b> показывает, насколько цена может вырасти за срок до 36 месяцев. Это не обещание доходности, а способ выбрать между бумагами одного эшелона.</div>');
    }
    // вернёт true, если действие было про цель
    function act(p, v) {
        var q = cur();
        if (p === 'str') { window.sbPop.close(true); change(q, V.pickSt(q, v)); }
        else if (p === 'gt') { window.sbPop.close(true); change(q, V.pickGt(q, v)); }
        else if (p === 'gst') step(+v);
        else if (p === 'gok') save();
        else if (p === 'gno') { drop(); PF.ovg.redraw(); }
        else return false;
        return true;
    }

    // ---------- ручка цели на кольце ----------
    var drag = null;
    document.addEventListener('pointerdown', function (e) {
        var h = e.target.closest && e.target.closest('.ovx .rg .hd');
        if (h && e.button === 0) { e.preventDefault(); drag = h.closest('.p-rw').parentNode; document.body.style.cursor = 'grabbing'; }
    });
    document.addEventListener('pointermove', function (e) {
        var w = drag && drag.querySelector('.p-rw'), p = w && cur();
        if (!w || !p) return;
        var r = w.getBoundingClientRect(), c = radius(w.clientWidth) + 25, a = Math.atan2(e.clientX - r.left - c, -(e.clientY - r.top - c)), v = 100 - (a / 2 / Math.PI + .5) * 100, was = V.goalOf(p) || 0;
        // через стык внизу ручка не перескакивает
        if (Math.abs(v - was) <= 50 && Math.round(v) !== was) change(p, V.pickGoal(p, v));
    });
    function stop() { if (drag) { drag = null; document.body.style.cursor = ''; } }
    document.addEventListener('pointerup', stop);
    document.addEventListener('pointercancel', stop);
    document.addEventListener('keydown', function (e) {
        var d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key], w;
        if (!d || !e.target.classList || !e.target.classList.contains('hd')) return;
        e.preventDefault();
        w = e.target.closest('.mk2') || X.N.comp;
        var p = cur();
        change(p, V.pickGoal(p, (V.goalOf(p) || 0) + d));
        // панель могла собраться заново: ручку ищем уже в новой
        w = (w.isConnected && w.classList.contains('mk2') ? w : document.querySelector('.ovx .mk2') || X.N.comp).querySelector('.hd'); if (w) w.focus();
    });

    PF.ovg = { edit: null, redraw: function () {}, over: over, drop: drop, dirty: function () { return !!draft; }, dragging: function () { return !!drag; }, act: act, run: run,
        still: function (el, ps) { if (el) draw(el, model(ps), 1, 1); }, html: html, side: side, tiers: tiers, line: line, ask: ask, classes: classes, popGoal: popGoal, popTiers: popTiers, LINK: LINK, CHV: CHV, PLUS: PLUS, NEXT: NEXT };
})();
