// ===== «ПОДБОР» · ПОКУПКА, РИСК-ПРОФИЛЬ, ПРОВЕРКА НА ИСТОРИИ =====
// PB.screens.buy(X)   список покупок с отметками и создание портфеля
// PB.screens.risk(X)  тест и его итог
// PB.screens.test(X)  портфель и индекс за 1, 3 или 5 лет (кривые считает podbor-history.js)
// Что такое X и как экран обновляется — см. podbor-view.js.

(function () {
    'use strict';
    var PB = window.PB, U = PB.ui;
    var NB = U.NB, on = U.on, ic = U.ic, esc = U.esc, rub = U.rub, dec = U.dec;

    // ==================== ПОКУПКА ====================
    // X.B — снимок состава на момент нажатия «Создать портфель»: цены на бирже идут дальше,
    // а количество в списке меняться под руками не должно.
    PB.screens.buy = function (X) {
        var B = X.B, S = X.S, items = B.items, n = items.length, done = items.filter(function (b) { return B.done[b.id]; });
        var sum = items.reduce(function (a, b) { return a + b.sum; }, 0), left = sum - done.reduce(function (a, b) { return a + b.sum; }, 0);
        var all = done.length === n, end = !!B.saved;
        var cur = items.filter(function (b) { return b.id === S.cur; })[0] || items.filter(function (b) { return !B.done[b.id]; })[0];
        var bg = all ? 'var(--acc)' : done.length ? 'conic-gradient(var(--acc) 0 ' + done.length / n * 100 + '%,var(--pale) 0)' : 'var(--pale)';
        var inner = end ? '<span class="pb-okr">' + ic('check', 64) + '</span>' : '<b>' + done.length + '</b><small>из ' + n + '</small>';
        var step = end ? created(B) : cur ? buyNow(X, cur, items.indexOf(cur), done.length === n - 1) : naming(X);
        return '<div class="pb-fr pb-by" data-key="buy"><section class="pb-pn pb-cal" aria-label="Ход покупки"><h2>Покупка портфеля</h2>' +
            '<div class="pb-prg">' + U.ring(bg, 'Куплено ' + done.length + ' из ' + n, inner) + '</div><div class="pb-now" role="group" aria-label="Текущая покупка" aria-live="polite">' + step + '</div></section>' +
            '<div class="pb-rgt pb-rgv"><section class="pb-pn pb-cd pb-lsb" aria-label="Список покупок"><div class="pb-th"><h2>Список покупок</h2>' +
            (end ? '' : '<small>нажмите на бумагу, подсказка откроется слева</small><button type="button" class="pb-ob pb-al"' + on('click', function () { X.do.markAll(!all); }) + '>' + (all ? 'Снять все отметки' : 'Отметить всё') + '</button>') + '</div>' +
            lists(X, cur, end) + bottom(X, { sum: sum, left: left, all: all, end: end, n: n }) + '</section></div></div>';
    };
    function buyNow(X, b, i, last) {
        var S = X.S, ok = X.B.done[b.id], lots = b.lot > 1 ? b.q / b.lot : 0;
        var size = lots ? 'это ' + U.int(lots) + ' ' + U.plural(lots, 'лот', 'лота', 'лотов') + ' по ' + U.int(b.lot) + ' ' + U.plural(b.lot, 'акции', 'акции', 'акций')
            : b.bond ? '1 лот = 1 облигация' : b.lot ? '1 лот = 1 акция' : 'размер лота смотрите у брокера';
        var tip = b.bond ? 'К цене добавится накопленный купон, ' + dec(b.k, 2) + ' ₽ за бумагу. Он вернётся с первой выплатой.'
            : 'Выберите лимитную заявку: дороже указанной цены бумагу не купят.';
        return '<div class="pb-nh"><h3>' + esc(b.n) + '</h3><strong>' + U.money(b.sum) + '<em class="pb-cu">₽</em></strong><small>' + (b.bond ? 'облигация' : 'акция') + ', ' + (i + 1) + ' из ' + X.B.items.length + '</small></div>' +
            '<ol class="pb-st3"><li><p>Найдите у брокера по коду</p>' + U.copyBtn(X, b.code, 'pb-cp2', 16) + '<small>' + (S.copied === b.code ? 'Скопировано, вставьте в поиск' : 'нажмите, чтобы скопировать') + '</small></li>' +
            '<li><p>Укажите количество</p><strong>' + U.qty(b.q) + ' шт.</strong><small>' + size + '</small></li>' +
            '<li><p>Сверьте цену</p><strong>' + dec(b.p, 2) + ' ₽</strong><small>' + (b.bond ? 'у брокера это ' + dec(b.p / b.face * 100, 2) + '%' : (X.B.at ? 'на ' + X.B.at + ', ' : '') + 'может меняться') + '</small></li></ol>' +
            '<div class="pb-nb"><p>' + tip + '</p><button type="button" class="' + (ok ? 'pb-ob' : 'pb-go') + '"' + on('click', function () { X.do.mark(b.id); }) + '>' + (ok ? 'Снять отметку' : ic('check', 17) + (last ? 'Куплено' : 'Куплено, дальше')) + '</button></div>';
    }
    function naming(X) {
        return '<div class="pb-fin"><h3>Всё куплено</h3><p>Назовите портфель и создайте его. Он появится в списке слева со всеми купленными бумагами.</p>' +
            '<div class="pb-fn"><label class="pb-lb" for="pbName">Название портфеля</label><input id="pbName" class="pb-fd" type="text" autocomplete="off" maxlength="24" value="' + esc(X.B.name) + '"' + on('input', function (e, el) { X.do.name(el.value); }) + '>' +
            (X.S.error ? '<p class="pb-warn" role="alert">' + esc(X.S.error) + '</p>' : '') + '</div></div>';
    }
    function created(B) {
        return '<div class="pb-fin" role="status"><h3>Портфель «' + esc(B.name.trim()) + '» создан</h3><p>Он уже в списке слева со всеми купленными бумагами.</p></div>';
    }
    function lists(X, cur, end) {
        var B = X.B, groups = [['Облигации', true, 'pb-g0'], ['Акции', false, 'pb-g1']].map(function (g) {
            return { n: g[0], cls: g[2], l: B.items.filter(function (b) { return b.bond === g[1]; }) };
        }).filter(function (g) { return g.l.length; });
        var html = groups.map(function (g) {
            return '<div class="pb-bg ' + g.cls + '" data-key="' + g.cls + '"><div class="pb-bgh"><b>' + g.n + '</b><span>' + g.l.filter(function (b) { return B.done[b.id]; }).length + ' из ' + g.l.length + '</span><strong>' +
                rub(g.l.reduce(function (a, b) { return a + b.sum; }, 0)) + '</strong></div><ul>' + g.l.map(function (b) {
                    var ok = !!B.done[b.id], off = end ? ' disabled' : '';
                    return '<li class="' + (b === cur && !end ? 'pb-cu2' : '') + (ok ? ' pb-dn2' : '') + '"><button type="button" class="pb-ck" role="checkbox"' + off + ' aria-checked="' + ok + '" aria-label="Куплено: ' + esc(b.n) + '"' + on('click', function () { X.do.mark(b.id); }) + '><i>' + (ok ? ic('check', 14) : '') + '</i></button>' +
                        '<button type="button" class="pb-bi"' + off + ' aria-current="' + (b === cur) + '"' + on('click', function () { X.do.current(b.id); }) + '><b>' + esc(b.n) + '</b><small>' + esc(b.code) + '</small><span class="pb-pp">' + dec(b.p, 2) + ' ₽</span><span class="pb-qq">' + U.qty(b.q) + NB + 'шт.</span><strong>' + U.money(b.sum) + '</strong></button></li>';
                }).join('') + '</ul></div>';
        }).join('');
        var tips = end ? ['Что дальше', [['calendar-days', B.next], ['wallet', 'Выплаты придут на счёт у брокера'], ['repeat', B.then]]]
            : ['Перед покупкой', [['smartphone', 'Откройте приложение брокера'], ['wallet', 'Пополните счёт на ' + rub(Math.ceil(B.items.reduce(function (a, b) { return a + b.sum; }, 0)))], ['clock', 'Торги в будни, 9:00–19:00 по Москве']]];
        return '<div class="pb-bgs' + (groups.length < 2 ? ' pb-solo' : '') + '">' + html + '<div class="pb-hw" data-key="tips"><h3>' + tips[0] + '</h3><ul>' +
            tips[1].map(function (x) { return '<li>' + ic(x[0], 18) + '<p>' + x[1] + '</p></li>'; }).join('') + '</ul></div></div>';
    }
    function bottom(X, t) {
        var bags = t.n + ' ' + U.plural(t.n, 'бумага', 'бумаги', 'бумаг');
        return '<div class="pb-ftb" role="group" aria-label="Итог покупки"><div class="pb-tot"><b>' + (t.end ? 'Портфель создан' : t.all ? rub(t.sum) : 'Осталось купить на ' + rub(t.left)) + '</b><div class="pb-sub">' +
            (t.end ? bags + ' на ' + rub(t.sum) : t.all ? 'Все ' + bags + ' отмечены' : 'Кнопка заработает, когда отметите всё') + '</div></div>' +
            (t.end ? '<button type="button" class="pb-ob" data-key="undo"' + on('click', X.do.undo) + '>Отменить</button><button type="button" class="pb-go" data-key="open"' + on('click', X.do.openPortfolio) + '>Открыть портфель' + ic('arrow-right', 16) + '</button>'
                : '<button type="button" class="pb-ob pb-xls" data-key="xls" aria-label="Скачать список в Excel" title="Скачать список в Excel"' + on('click', X.do.excel) + '>' + ic('download', 18) + '</button>' +
                  '<button type="button" class="pb-go" data-key="create"' + (!t.all || !X.B.name.trim() || X.S.saving ? ' disabled' : '') + on('click', X.do.create) + '>Создать портфель</button>') + '</div>';
    }

    // ==================== РИСК-ПРОФИЛЬ ====================
    PB.screens.risk = function (X) {
        var Q = X.quiz, A = X.P.ans, S = X.S, got = A.filter(function (a) { return a != null; }).length, full = got === Q.length;
        var first = A.findIndex(function (a) { return a == null; }), qi = S.step != null ? S.step : first < 0 ? 0 : first, asking = !full || S.review;
        var steps = Q.map(function (q, i) {
            var cur = asking && i === qi, ok = A[i] != null && !cur, off = A[i] == null && i !== first;
            return '<li><button type="button" class="' + (cur ? 'pb-cur' : ok ? 'pb-ok' : '') + '"' + (off ? ' disabled' : '') + ' aria-current="' + (cur ? 'step' : 'false') + '"' + on('click', function () { X.do.step(i); }) + '><i aria-hidden="true">' + (ok ? ic('check', 12) : '') + '</i><span>' + esc(q.s) + '</span></button></li>';
        }).join('');
        return '<div class="pb-fr" data-key="risk"><section class="pb-pn pb-cal" aria-label="Ход теста"><h2>Риск-профиль</h2><div class="pb-rgw pb-mid">' +
            U.ring('conic-gradient(var(--acc) 0 ' + got / Q.length * 100 + '%,var(--pale) 0)', 'Отвечено ' + got + ' из ' + Q.length, '<b>' + got + '</b><small>из ' + Q.length + '</small>') +
            '</div><ol class="pb-stl">' + steps + '</ol></section><section class="pb-pn pb-qz" aria-label="Тест">' + (asking ? question(X, qi, full) : result(X)) + '</section></div>';
    };
    function question(X, qi, full) {
        var Q = X.quiz[qi], A = X.P.ans, sum = X.P.sum || 1e6, scene = '';
        if (Q.drop) scene = '<div class="pb-scn"><div><span>Было</span><b>' + rub(sum) + '</b></div><svg viewBox="0 0 160 44" aria-hidden="true"><path d="' +
            (Q.drop > 0.1 ? 'M2 6L22 9L38 5L56 14L70 12L88 24L104 21L122 34L138 31L158 40' : 'M2 12L24 10L44 13L62 11L82 16L100 14L120 19L140 18L158 22') + '"></path></svg><div><span>Стало</span><b>' + rub(sum * (1 - Q.drop)) + '</b></div><em>−' + Q.drop * 100 + '%</em></div>';
        return '<div class="pb-qb" data-key="q' + qi + '"><p class="pb-lb">Вопрос ' + (qi + 1) + ' из ' + X.quiz.length + '</p><h1>' + esc(Q.t) + '</h1>' + scene +
            '<div role="group" aria-label="Варианты ответа" class="pb-qos">' + Q.o.map(function (o, i) {
                return '<button type="button" class="pb-qo' + (A[qi] === i ? ' pb-on' : '') + '" aria-pressed="' + (A[qi] === i) + '"' + on('click', function () { X.do.answer(qi, i); }) + '><i aria-hidden="true"></i><span>' + esc(o[0]) + '</span></button>';
            }).join('') + '</div><div class="pb-qn">' + (qi ? '<button type="button" class="pb-ob"' + on('click', function () { X.do.step(qi - 1); }) + '>' + ic('arrow-left', 16) + 'Назад</button>' : '') +
            (full ? '<button type="button" class="pb-go pb-right"' + on('click', X.do.result) + '>К результату</button>'
                : qi < X.quiz.length - 1 && A[qi] != null ? '<button type="button" class="pb-ob pb-right"' + on('click', function () { X.do.step(qi + 1); }) + '>Дальше' + ic('arrow-right', 16) + '</button>' : '') + '</div></div>';
    }
    function result(X) {
        var p = X.profile, A = X.P.ans, sum = X.P.sum >= 1e3 ? X.P.sum : 1e6, label = p.n + ' профиль, акции ' + p.e + '%';
        // вклад ответа: насколько он сдвинул итог от обычного уровня, с весом размаха баллов вопроса
        var why = X.quiz.map(function (q, i) {
            var v = q.o.map(function (o) { return o[1]; }), lo = Math.min.apply(null, v), hi = Math.max.apply(null, v), k = (v[A[i]] - lo) / (hi - lo) - 0.62;
            return { q: q.s, a: q.o[A[i]][0], more: k > 0, w: Math.abs(k) * (hi - lo) };
        }).sort(function (a, b) { return b.w - a.w; }).slice(0, 4);
        var facts = [['Подходящий срок', p.h], ['Сверять доли', p.r], ['Может временно просесть', 'на ' + U.short(sum * PB.drawdown(p.e) / 100) + ' ₽']];
        return '<div class="pb-rs" data-key="result"><div class="pb-rs1">' + U.ring(U.ringOf(p.e), label, '<b>' + p.e + '%</b><small>акции</small>', ' pb-xl') +
            '<div><p class="pb-lb">Вам подходит</p><h1>' + p.n + '</h1><p class="pb-rd1">' + p.d + '</p><div class="pb-rsb"><button type="button" class="pb-go"' + on('click', function () { X.do.useProfile(p.e, true); }) + '>Поставить ' + p.e + '% в подбор' + ic('arrow-right', 17) + '</button>' +
            '<button type="button" class="pb-ob"' + on('click', X.do.again) + '>' + ic('rotate-ccw', 15) + 'Заново</button></div></div></div>' +
            '<div><div class="pb-ldr" role="img" aria-label="' + label + '">' + PB.PROFILES.map(function (x, i) { return '<span class="' + (x === p ? 'pb-on' : '') + '"><s style="height:' + (16 + i * 6) + 'px"></s>' + x.e + '%</span>'; }).join('') + '</div><div class="pb-ldx"><span>Спокойнее</span><span>Рискованнее</span></div></div>' +
            '<div class="pb-fcs">' + facts.map(function (f) { return '<div><span class="pb-lb">' + f[0] + '</span><b>' + f[1] + '</b></div>'; }).join('') + '</div>' +
            '<div><div class="pb-wh"><h2>Что повлияло на результат</h2><span>меньше акций</span><span>больше акций</span></div>' + why.map(function (x) {
                var w = Math.max(5, x.w / why[0].w * 46);
                return '<div class="pb-wr"><span>' + esc(x.q) + '</span><b>' + esc(x.a) + '</b><div class="pb-dv" role="img" aria-label="' + (x.more ? 'больше акций' : 'меньше акций') + '"><u style="left:' + (x.more ? 50 : 50 - w) + '%;width:' + w + '%;background:' + (x.more ? 'var(--acc)' : 'var(--dot)') + '"></u></div></div>';
            }).join('') + '</div></div>';
    }

    // ==================== ПРОВЕРКА НА ИСТОРИИ ====================
    // события рынка по месяцам: подписываем те, что попали в срок
    var EVENTS = [['2022-02', 'Обвал и остановка торгов'], ['2022-09', 'Частичная мобилизация'], ['2024-10', 'Ключевая ставка 21%'], ['2025-06', 'Ставку начали снижать']];
    function pct(v) { v = Math.round(v * 100); return (v ? U.sign(v) : '') + dec(Math.abs(v), 0) + '%'; }
    function change(a, i) { return a[i] / a[i - 1] - 1; }
    function deepest(a) {   // самое глубокое падение от вершины: доля и где дно
        var top = a[0], d = 0, at = 0;
        a.forEach(function (v, i) { if (v > top) top = v; if (v / top - 1 < d) { d = v / top - 1; at = i; } });
        return { d: d, at: at };
    }
    function when(H, i) { var d = PB.util.parseDay(H.dates[i]); return U.MON_FULL[d.getMonth()] + ' ' + d.getFullYear(); }
    PB.moments = function (H) {
        var n = H.p.length - 1, out = EVENTS.map(function (e) { return [H.dates.findIndex(function (d) { return d.slice(0, 7) === e[0]; }), e[1]]; }).filter(function (e) { return e[0] >= 1; });
        var by = H.p.map(function (_, i) { return i; }).slice(1).sort(function (a, b) { return change(H.p, b) - change(H.p, a); });
        [[by[0], 'Лучший месяц'], [by[n - 1], 'Худший месяц'], [deepest(H.p).at, 'Самая низкая точка'], [by[1], 'Второй по росту месяц']].forEach(function (e) {
            if (out.length < 4 && e[0] > 0 && !out.some(function (x) { return x[0] === e[0]; })) out.push(e);
        });
        return out.sort(function (a, b) { return a[0] - b[0]; });
    };

    PB.screens.test = function (X) {
        var P = X.P, H = X.H && X.H.p ? X.H : null, sum = P.sum >= 1e3 ? P.sum : 1e6, grow = P.goal === 'grow';
        var title = grow ? PB.profileNear(P.eq).t : P.goal === 'month' ? 'Ежемесячный доход' : 'Купоны в дело', facts = '';
        if (H) {
            var n = H.p.length - 1, gap = (H.p[n] - H.x[n]) * sum;
            var fell = function (l) { var v = Math.round(-deepest(l).d * sum); return v > 0 ? '−' + rub(v) : 'не было'; };
            facts = [['Самое сильное падение', fell(H.p), deepest(H.p).d * sum <= -0.5 ? 'pb-down' : ''], ['Падение индекса', fell(H.x), ''],
                [gap >= 0 ? 'Обогнали индекс на' : 'Отстали от индекса на', rub(Math.abs(gap)), gap >= 0 ? 'pb-up' : 'pb-down']].map(function (r) {
                return '<div class="pb-ql"><dt>' + r[0] + '</dt><dd class="' + r[2] + '">' + r[1] + '</dd></div>';
            }).join('');
        } else facts = ['Самое сильное падение', 'Падение индекса', 'Разница с индексом'].map(function (t) { return '<div class="pb-ql"><dt>' + t + '</dt><dd>–</dd></div>'; }).join('');
        return U.notice(X) + '<div class="pb-fr" data-key="test"><section class="pb-pn pb-cal" aria-label="Что проверяем"><div><h2>' + title + '</h2><p class="pb-sub">Если бы вы вложили ' + U.int(sum) + ' ₽</p></div>' +
            '<div class="pb-fw"><span class="pb-lb">Сколько лет назад</span><div role="group" aria-label="Период" class="pb-sgr">' + [1, 3, 5].map(function (y) {
                return '<button type="button" class="pb-sg' + (P.period === y ? ' pb-on' : '') + '" aria-pressed="' + (P.period === y) + '"' + on('click', function () { X.do.period(y); }) + '>' + U.years(y) + '</button>';
            }).join('') + '</div></div>' + (grow ? U.share(X) : '') + '<dl class="pb-res">' + facts + '</dl>' +
            '<div class="pb-tb"><button type="button" class="pb-ob"' + on('click', function () { X.do.open('calc'); }) + '>' + ic('arrow-left', 16) + 'Изменить в подборе</button><button type="button" class="pb-lnk"' + on('click', X.do.manual) + '>Проверить свой список бумаг</button></div></section>' +
            '<div class="pb-rgt"><div class="pb-hsi">' + (H ? chart(X, H, sum) + moments(X, H) + byYears(H) : waiting(X)) + '</div></div></div>';
    };
    function waiting(X) {
        var bad = X.H && X.H.error;
        return '<section class="pb-pn pb-hc pb-wait" data-key="wait" role="status">' + (bad
            ? ic('triangle-alert', 26) + '<b>История не загрузилась</b><p>' + (X.M.demo ? 'Нужен настоящий список бумаг, а он сейчас недоступен.' : 'Биржа не ответила. Попробуйте ещё раз через минуту.') + '</p><button type="button" class="pb-ob"' + on('click', X.do.retry) + '>' + ic('refresh-cw', 15) + 'Повторить</button>'
            : '<span class="pb-spin">' + ic('refresh-cw', 26) + '</span><b>Собираем историю</b><p>Берём с биржи цены, купоны и дивиденды по каждой бумаге.</p>') + '</section>';
    }
    // точка под курсором, выбранное событие или проигрывание; без них — последняя
    function point(X, H) {
        var n = H.p.length - 1, S = X.S, k = S.at != null ? S.at : S.pin;
        return { live: k != null, i: k == null ? n : Math.max(0, Math.min(n, Math.round(k * n))) };
    }
    function scale(H, sum) {
        var all = H.p.concat(H.x), hi = Math.max.apply(null, all), lo = Math.min.apply(null, all), pad = (hi - lo) * 0.06;
        hi += pad; lo -= pad;
        var y = function (v) { return (hi - v) / (hi - lo); }, raw = (hi - lo) * sum / 4, p10 = Math.pow(10, Math.floor(Math.log10(raw))), ticks = [];
        var step = [1, 2, 2.5, 5, 10].map(function (k) { return k * p10; }).filter(function (k) { return k >= raw; })[0];
        for (var v = Math.ceil(lo * sum / step) * step; v < hi * sum; v += step) if (y(v / sum) > 0.05 && y(v / sum) < 0.97) ticks.push(v);
        return { y: y, ticks: ticks };
    }
    function chart(X, H, sum) {
        var S = X.S, n = H.p.length - 1, sc = scale(H, sum), at = point(X, H), i = at.i, one = X.P.period === 1;
        var path = function (a) { return 'M' + a.map(function (v, j) { return (j / n * 1000).toFixed(1) + ' ' + (sc.y(v) * 1000).toFixed(1); }).join('L'); };
        var p = path(H.p), x = path(H.x), mine = H.p[i] - 1, idx = H.x[i] - 1, area = function (cls, st, inner) { return '<div class="pb-ha' + cls + '" aria-hidden="true"' + st + '><svg viewBox="0 0 1000 1000" preserveAspectRatio="none">' + inner + '</svg></div>'; };
        var lines = '<path d="' + x + '" class="pb-lx"></path><path d="' + p + '" class="pb-lp"></path>';
        var labels = H.dates.map(function (d, j) {
            var m = +d.slice(5, 7) - 1;
            if (one ? j % 3 : m !== 11) return '';
            return '<span class="pb-xl1" style="left:' + j / n * 100 + '%;transform:translateX(' + (j === 0 ? '0' : n - j < 2 ? '-100%' : '-50%') + ')">' + U.MON[m] + ' ' + d.slice(0, 4) + '</span>';
        }).join('');
        var head = function (cls, name, v, ch) { return '<div' + cls + '><span class="pb-hk">' + name + '</span><div class="pb-hv"><b>' + U.int(v) + ' ₽</b><em class="' + (ch >= 0 ? 'pb-u' : 'pb-d') + '">' + pct(ch) + '</em></div></div>'; };
        return '<section class="pb-pn pb-hc" data-key="chart" aria-label="Портфель на истории"><div class="pb-hh">' + head('', 'Ваш портфель, ' + (at.live ? when(H, i) : 'сейчас'), H.p[i] * sum, mine) + head(' class="pb-hx"', 'Индекс Мосбиржи с дивидендами', H.x[i] * sum, idx) +
            '<button type="button" class="pb-go"' + on('click', X.do.play) + '>' + (S.playing ? ic('square', 14) + 'Стоп' : ic('play', 15) + 'Проиграть') + '</button></div>' +
            '<div class="pb-hp" role="img" aria-label="Портфель и индекс Мосбиржи за ' + U.years(X.P.period) + ': портфель ' + pct(H.p[n] - 1) + ', индекс ' + pct(H.x[n] - 1) + '"' + on('pointermove', X.do.track) + on('pointerout', X.do.untrack) + '>' +
            area('', ' style="opacity:' + (at.live ? '.28' : '0') + '"', lines) +
            area('', '', '<path d="' + sc.ticks.map(function (v) { return 'M0 ' + (sc.y(v / sum) * 1000).toFixed(1) + 'H1000'; }).join('') + '" class="pb-lg1"></path><path d="M0 ' + (sc.y(1) * 1000).toFixed(1) + 'H1000" class="pb-lb1"></path>') +
            area(' pb-clp', ' style="clip-path:inset(-12px ' + (100 - i / n * 100) + '% -12px 0)"', '<path d="' + p + 'L1000 1000L0 1000Z" class="pb-lf"></path>' + lines) +
            '<div class="pb-ha">' + sc.ticks.map(function (v) { return '<span class="pb-yl" style="top:' + sc.y(v / sum) * 100 + '%">' + U.short(v) + '</span>'; }).join('') + labels +
            (at.live ? '<span class="pb-crs" style="left:' + i / n * 100 + '%"></span><span class="pb-pt pb-i" style="left:' + i / n * 100 + '%;top:' + sc.y(H.x[i]) * 100 + '%"></span><span class="pb-pt" style="left:' + i / n * 100 + '%;top:' + sc.y(H.p[i]) * 100 + '%"></span>' : '') +
            PB.moments(H).map(function (e, k) {
                return '<button type="button" data-key="mk' + k + '" class="pb-mk' + (chosen(X, H, k) ? ' pb-on' : '') + '" aria-label="' + e[1] + ', ' + when(H, e[0]) + '" style="left:' + e[0] / n * 100 + '%;top:' + sc.y(H.p[e[0]]) * 100 + '%"' + on('click', function () { X.do.pin(e[0] / n); }) + '>' + (k + 1) + '</button>';
            }).join('') + '</div></div>' + remark(H) + '</section>';
    }
    // чего расчёт не учёл — одной строкой под графиком
    function remark(H) {
        var m = H.missing, tx = m.length ? (m.length > 3 ? m.slice(0, 2).join(', ') + ' и ещё ' + (m.length - 2) : m.join(', ')) + ': тогда ещё не торговались, их долю взяли остальные. ' : '';
        return '<p class="pb-rem">' + esc(tx) + (H.partial ? 'По части бумаг выплаты не загрузились.' : 'Выплаты вложены обратно, без налогов и комиссий.') + '</p>';
    }
    function chosen(X, H, k) {
        var at = point(X, H), list = PB.moments(H), i = list[k][0], next = list[k + 1] ? list[k + 1][0] : H.p.length;
        return at.live && (X.S.playing ? at.i >= i && at.i < Math.min(next, i + 5) : at.i === i);
    }
    function moments(X, H) {
        var n = H.p.length - 1;
        return '<section class="pb-pn pb-hb1" data-key="moments" aria-label="Что происходило"><div class="pb-h4"><h2>Что происходило</h2><span>портфель</span><span>индекс</span></div><ul>' + PB.moments(H).map(function (e, k) {
            var act = chosen(X, H, k);
            return '<li><button type="button" class="pb-ev' + (act ? ' pb-on' : '') + '" aria-pressed="' + act + '"' + on('click', function () { X.do.pin(e[0] / n); }) + '><i>' + (k + 1) + '</i><span><b>' + e[1] + '</b><small>' + when(H, e[0]) + '</small></span><strong>' + pct(change(H.p, e[0])) + '</strong><em>' + pct(change(H.x, e[0])) + '</em></button></li>';
        }).join('') + '</ul></section>';
    }
    function byYears(H) {
        var rows = [], n = H.p.length - 1, from = 0;
        H.dates.forEach(function (d, i) {   // год закрывает декабрь или последний месяц
            if (i && (i === n || d.slice(5, 7) === '12')) {
                rows.push({ y: d.slice(0, 4), p: H.p[i] / H.p[from] - 1, x: H.x[i] / H.x[from] - 1, tip: when(H, from) + ' – ' + when(H, i) });
                from = i;
            }
        });
        var all = [].concat.apply([], rows.map(function (r) { return [r.p, r.x]; })), dn = Math.max.apply(null, all.map(function (v) { return -v; }).concat(0)), up = Math.max.apply(null, all.concat(0.01)), zero = dn / (dn + up) * 100;
        var bar = function (v, cls) { var w = Math.max(1, Math.abs(v) / (dn + up) * 100); return '<u' + cls + ' style="left:' + (v < 0 ? zero - w : zero) + '%;width:' + w + '%"></u>'; };
        return '<section class="pb-pn pb-hb1" data-key="years" aria-label="По годам"><div class="pb-h4"><h2>По годам</h2><span>портфель</span><span>индекс</span></div><ul style="--n:' + Math.max(5, rows.length) + '">' + rows.map(function (r) {
            return '<li class="pb-yr" title="' + r.tip + '"><b>' + r.y + '</b><div class="pb-yb" aria-hidden="true"><s style="left:' + zero + '%"></s>' + bar(r.p, '') + bar(r.x, ' class="pb-i"') + '</div><strong>' + pct(r.p) + '</strong><em>' + pct(r.x) + '</em></li>';
        }).join('') + '</ul></section>';
    }
})();
