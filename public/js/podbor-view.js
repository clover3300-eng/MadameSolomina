// ===== «ПОДБОР» · РАЗМЕТКА ГЛАВНОГО ЭКРАНА =====
// Общие помощники (числа, иконки, обработчики, обновление DOM) и сам экран выбора:
//   PB.ui                 fmt/money/ic/on/patch — ими же пользуется podbor-screens.js
//   PB.screens.calc(X)    цель и доля слева, акции (или выплаты) и облигации справа
// X собирает podbor.js: { P параметры, M рынок, R состав, S состояние экрана, do действия }.
// Экран — функция от X: рисуем строку целиком, а patch() переносит в DOM только отличия,
// поэтому фокус в поле суммы и захват ползунка переживают перерисовку.

(function () {
    'use strict';
    var PB = window.PB;
    var NB = '\u00a0';

    // ---------- числа и слова ----------
    function dec(n, d, dmax) {
        return n.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: dmax == null ? d : dmax }).replace(/\u202f/g, NB);
    }
    function int(n) { return dec(Math.round(n), 0); }
    // коротко: «1,25 млн», «320 тыс.»
    function short(v, d) {
        var a = Math.abs(v);
        if (a >= 1e9) return dec(v / 1e9, 2) + NB + 'млрд';
        if (a >= 1e6) return dec(v / 1e6, d || 0, 2) + NB + 'млн';
        if (a >= 1e3) return dec(v / 1e3, 0, a < 1e5 ? 1 : 0) + NB + 'тыс.';
        return int(v);
    }
    // полностью, пока помещается; от 10 млн — коротко
    function money(v) { return Math.abs(v) >= 1e7 ? short(v) : int(v); }
    function rub(v) { return money(v) + NB + '₽'; }
    function qty(q) { return q >= 1e5 ? short(q) : int(q); }
    function plural(n, one, few, many) {
        var d = n % 10, h = n % 100;
        return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
    }
    function years(n) { return n + NB + plural(n, 'год', 'года', 'лет'); }
    function sign(v) { return v >= 0 ? '+' : '−'; }
    var MON = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
    var MON_OF = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
    var MON_FULL = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

    // ---------- разметка ----------
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    // иконки Lucide, 24×24
    var ICONS = {
        minus: '<path d="M5 12h14"/>',
        plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
        info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
        x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
        copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
        check: '<path d="M20 6 9 17l-5-5"/>',
        'chart-line': '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="m19 9-5 5-4-4-3 3"/>',
        'chart-spline': '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M7 16c.5-2 1.5-7 4-7 2 0 2 3 4 3 2.5 0 4.5-5 5-7"/>',
        list: '<path d="M3 5h.01"/><path d="M3 12h.01"/><path d="M3 19h.01"/><path d="M8 5h13"/><path d="M8 12h13"/><path d="M8 19h13"/>',
        'chevron-right': '<path d="m9 18 6-6-6-6"/>',
        'chevron-down': '<path d="m6 9 6 6 6-6"/>',
        'list-checks': '<path d="M13 5h8"/><path d="M13 12h8"/><path d="M13 19h8"/><path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/>',
        'user-check': '<path d="m16 11 2 2 4-4"/><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>',
        download: '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
        'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
        'arrow-right': '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
        smartphone: '<rect x="6" y="2" width="12" height="20" rx="2" ry="2"/><path d="M12 18h.01"/>',
        wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
        clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
        'calendar-days': '<path d="M8 2v3"/><path d="M16 2v3"/><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M8 13h.01"/><path d="M12 13h.01"/><path d="M16 13h.01"/><path d="M8 17h.01"/><path d="M12 17h.01"/><path d="M16 17h.01"/>',
        repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
        'rotate-ccw': '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
        play: '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>',
        square: '<rect width="18" height="18" x="3" y="3" rx="2"/>',
        'refresh-cw': '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
        'triangle-alert': '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
        moon: '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>',
        sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>'
    };
    function ic(name, size) {
        return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"' +
            ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>';
    }
    // on('click', fn) — атрибут, по которому один слушатель на корне находит обработчик.
    // Список собирается заново на каждую отрисовку.
    var handlers = [];
    function on(type, fn) { return ' data-pb-' + type + '="' + (handlers.push(fn) - 1) + '"'; }
    function call(root, type, e) {
        var el = e.target.closest ? e.target.closest('[data-pb-' + type + ']') : null;
        if (el && root.contains(el) && !el.disabled) handlers[+el.getAttribute('data-pb-' + type)](e, el);
    }
    function bind(root) {
        ['click', 'input', 'change', 'focusout', 'pointermove'].forEach(function (t) {
            root.addEventListener(t, function (e) { call(root, t, e); });
        });
        // вход и выход мыши: через границу элемента, а не каждого его потомка
        ['pointerover', 'pointerout'].forEach(function (t) {
            root.addEventListener(t, function (e) {
                var el = e.target.closest('[data-pb-' + t + ']');
                if (el && !(e.relatedTarget && el.contains(e.relatedTarget))) call(root, t, e);
            });
        });
    }

    // ---------- обновление DOM ----------
    function patch(root, html) {
        var t = document.createElement('template');
        t.innerHTML = html;
        kids(root, t.content);
    }
    function same(a, b) {
        return a.nodeType === b.nodeType && a.nodeName === b.nodeName &&
            (a.nodeType !== 1 || a.getAttribute('data-key') === b.getAttribute('data-key'));
    }
    function kids(to, from) {
        var a = to.firstChild, b = from.firstChild;
        while (b) {
            var next = b.nextSibling;
            if (a && same(a, b)) { node(a, b); a = a.nextSibling; }
            else if (a && a.nextSibling && same(a.nextSibling, b) && !(next && same(a, next))) {   // один узел исчез
                var gone = a;
                a = a.nextSibling;
                to.removeChild(gone);
                node(a, b);
                a = a.nextSibling;
            } else to.insertBefore(b, a);
            b = next;
        }
        while (a) { var rest = a.nextSibling; to.removeChild(a); a = rest; }
    }
    function node(a, b) {
        if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
        var i, at;
        for (i = a.attributes.length - 1; i >= 0; i--) if (!b.hasAttribute(a.attributes[i].name)) a.removeAttribute(a.attributes[i].name);
        for (i = 0; i < b.attributes.length; i++) {
            at = b.attributes[i];
            if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
        }
        kids(a, b);
        if (a.nodeName === 'INPUT') value(a, b.getAttribute('value') || '');
        else if (a.nodeName === 'SELECT') value(a, a.getAttribute('data-value') || '');
    }
    // Значение поля; каретка остаётся у той же цифры, хотя пробелы тысяч переехали
    function value(el, v) {
        if (el.value === v) return;
        var tail = el.type === 'text' && el === document.activeElement ? digits(el.value.slice(el.selectionEnd)).length : -1;
        el.value = v;
        if (tail < 0) return;
        for (var i = v.length; i > 0 && digits(v.slice(i)).length < tail;) i--;
        el.setSelectionRange(i, i);
    }
    function digits(s) { return s.replace(/\D/g, ''); }

    // ---------- общие куски ----------
    // кольцо «акции / облигации» с просветами между дугами
    function ringOf(eq) {
        return eq <= 0 ? 'conic-gradient(var(--bar) 0 100%)'
            : 'conic-gradient(var(--acc) 0 ' + (eq - 0.7) + '%,transparent 0 ' + eq + '%,var(--bar) 0 99.3%,transparent 0)';
    }
    function ring(bg, label, inner, cls) {
        return '<div class="pb-ring' + (cls || '') + '" role="img" aria-label="' + label + '" style="--rg:' + bg + '">' + inner + '</div>';
    }
    // доля акций: кольцо, шаги по 5% и ползунок, его дорожка служит и подписью
    function share(X) {
        var eq = X.P.eq, label = 'Акции ' + eq + '%, облигации ' + (100 - eq) + '%';
        return '<div class="pb-share" data-key="share" role="group" aria-label="Доля акций"><div class="pb-rgw">' +
            '<button type="button" class="pb-ob"' + (eq <= 0 ? ' disabled' : '') + ' aria-label="Меньше акций"' + on('click', function () { X.do.share(Math.ceil(eq / 5) * 5 - 5); }) + '>' + ic('minus', 18) + '</button>' +
            ring(ringOf(eq), label, '<b>' + eq + '%</b><small>акции</small>') +
            '<button type="button" class="pb-ob"' + (eq >= 100 ? ' disabled' : '') + ' aria-label="Больше акций"' + on('click', function () { X.do.share(Math.floor(eq / 5) * 5 + 5); }) + '>' + ic('plus', 18) + '</button></div>' +
            '<div class="pb-shr"><input type="range" class="pb-shi" min="0" max="100" step="5" value="' + eq + '" style="--v:' + eq / 100 + '" aria-label="Доля акций" aria-valuetext="' + label + '"' +
            on('input', function (e, el) { X.do.share(+el.value); }) + '>' +
            '<div class="pb-shl" aria-hidden="true"><span class="pb-lr">Акции <b>' + eq + '%</b></span><span class="pb-lr">Облигации <b>' + (100 - eq) + '%</b></span></div>' +
            '<p class="pb-risky" role="status">' + (eq > 80 ? 'Больше, чем в самом рискованном профиле' : '') + '</p></div></div>';
    }
    function copyBtn(X, code, cls, size, done) {
        var ok = X.S.copied === code;
        return '<button type="button" class="' + cls + '" aria-label="Скопировать ' + esc(code) + '" title="Скопировать"' + on('click', function () { X.do.copy(code); }) + '><span>' + esc(code) + '</span>' +
            (ok ? '<span class="pb-ok" role="status">' + ic('check', size) + (done || '') + '</span>' : ic('copy', size)) + '</button>';
    }
    // детали бумаги: карточка справа от списка
    function details(X, d) {
        return '<div class="pb-dt" data-key="dt-' + esc(d.id) + '"' + (d.style ? ' style="' + d.style + '"' : '') + '><div class="pb-dh"><b>' + esc(d.name) + '</b><div class="pb-ds">' +
            copyBtn(X, d.code, 'pb-cp', 14, 'Скопировано') + (d.note ? '<small>' + esc(d.note) + '</small>' : '') + '</div></div>' +
            '<button type="button" class="pb-dx" aria-label="Закрыть"' + on('click', function () { X.do.select(d.id); }) + '>' + ic('x', 16) + '</button>' +
            '<dl>' + d.rows.filter(Boolean).map(function (r) { return '<div class="pb-pr"><dt>' + r[0] + '</dt><dd' + (r[2] ? ' class="pb-up"' : '') + '>' + r[1] + '</dd></div>'; }).join('') + '</dl>' +
            '<div class="pb-bt"><button type="button" class="pb-go"' + on('click', function () { X.do.chart(d.id); }) + '>' + ic('chart-line', 16) + 'График</button></div></div>';
    }
    // полоса над экраном: биржа или таблица молчит
    function notice(X) {
        var M = X.M;
        if (M.state !== 'stale' && M.state !== 'demo') return '';
        var tx = M.demo ? '<b>Список бумаг не загрузился.</b> Ниже пример с условными ценами, покупать по нему нельзя.'
            : '<b>Биржа не отвечает.</b> Считаем по ' + (M.at ? 'ценам от ' + X.feed.when : 'последним ценам из таблицы') + ', количество бумаг может немного сдвинуться.';
        return '<div class="pb-note" data-key="note" role="status"><span class="pb-note-ic">' + ic('triangle-alert', 17) + '</span><span class="pb-note-tx">' + tx + '</span>' +
            '<button type="button" class="pb-ob"' + (X.S.busy ? ' disabled' : '') + on('click', X.do.refresh) + '><span class="' + (X.S.busy ? 'pb-spin' : '') + '">' + ic('refresh-cw', 14) + '</span>' + (X.S.busy ? 'Обновляем' : 'Обновить') + '</button></div>';
    }

    // ---------- левый блок: цель, сумма, доля ----------
    var GOALS = [
        ['grow', 'Растить капитал', 'Накопить на большую цель'],
        ['month', 'Ежемесячный доход', 'Жить на купоны'],
        ['work', 'Купоны в дело', 'Докупать бумаги на выплаты']
    ];
    var FEES = [0.0001, 0.0003, 0.0005, 0.001, 0.003, 0.005];
    var TAXES = [[0, 'без налога'], [0.13, 'НДФЛ 13%'], [0.15, 'НДФЛ 15%']];

    function field(id, label, val, handlersHtml, bad, after) {
        return '<div class="pb-fw" data-key="' + id + '"><label class="pb-lb" for="' + id + '">' + label + '</label><div class="pb-fd pb-big' + (bad ? ' pb-bad' : '') + '">' +
            '<input id="' + id + '" type="text" inputmode="numeric" autocomplete="off" placeholder="0" value="' + val + '"' + handlersHtml + '><span aria-hidden="true">₽</span></div>' + (after || '') + '</div>';
    }
    function select(id, label, val, options, fn) {
        return '<div class="pb-ql"><label for="' + id + '">' + label + '</label><span class="pb-sw"><select id="' + id + '" class="pb-sl" data-value="' + val + '"' + on('change', fn) + '>' +
            options.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === val ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
            '</select><span aria-hidden="true">' + ic('chevron-down', 14) + '</span></span></div>';
    }
    function goalPanel(X) {
        var P = X.P, R = X.R, S = X.S, grow = P.goal === 'grow';
        var fees = FEES.indexOf(P.fee) < 0 ? FEES.concat(P.fee).sort(function (a, b) { return a - b; }) : FEES;
        var want = S.want != null ? S.want : R.payYear ? int(R.payYear / 12) : '';
        var y = couponRing(X);
        return '<section class="pb-pn pb-cal" aria-label="Расчёт">' +
            '<div class="pb-goals" role="group" aria-labelledby="pbGoal"><h2 id="pbGoal">Выберите цель</h2>' + GOALS.map(function (g) {
                return '<button type="button" class="pb-gl' + (P.goal === g[0] ? ' pb-on' : '') + '" aria-pressed="' + (P.goal === g[0]) + '"' + on('click', function () { X.do.goal(g[0]); }) + '>' +
                    '<span class="pb-rd" aria-hidden="true"></span><span><b>' + g[1] + '</b><small>' + g[2] + '</small></span></button>';
            }).join('') + '</div>' +
            field('pbSum', 'Сколько вложить', P.sum ? int(P.sum) : '', on('input', function (e, el) { X.do.sum(digits(el.value)); }), P.sum > 0 && P.sum < 1e5,
                P.sum < 1e5 ? '<p class="pb-min' + (P.sum ? ' pb-warn' : '') + '">Портфель создаётся от 100 000 ₽</p>' : '') +
            (P.goal === 'month' ? field('pbWant', 'Или сколько получать в месяц', want,
                on('input', function (e, el) { X.do.want(digits(el.value)); }) + on('focusout', X.do.wantDone)) : '') +
            (grow ? share(X) : '<div class="pb-yrw" data-key="yield"><div class="pb-rgw pb-mid">' + ring(y.bg, y.cap + ': ' + y.v + ' годовых', '<b>' + y.v + '</b><small>годовых</small>') + '</div><p class="pb-rcap">' + y.cap + '</p></div>') +
            '<div class="pb-qls" data-key="terms">' + select('pbFee', 'Комиссия брокера', P.fee, fees.map(function (f) { return [f, dec(f * 100, 0, 2) + '%']; }), function (e, el) { X.do.fee(+el.value); }) +
            select('pbTax', 'Налог на доход', P.tax, TAXES, function (e, el) { X.do.tax(+el.value); }) + '</div>' +
            quizButton(X) + '</section>';
    }
    function quizButton(X) {
        var p = X.profile, P = X.P;
        if (!p) return '<button type="button" class="pb-tst" data-key="quiz"' + on('click', function () { X.do.open('risk'); }) + '><span class="pb-gi">' + ic('list-checks', 18) + '</span><span><b>Подобрать под меня</b><small>Тест из ' + X.quiz.length + ' вопросов</small></span><span class="pb-gt">' + ic('chevron-right', 18) + '</span></button>';
        var tx = P.goal !== 'grow' ? 'Подобрать этот состав' : P.eq === p.e ? 'Состав уже такой' : 'Вернуть этот состав';
        return '<button type="button" class="pb-tst" data-key="quiz"' + on('click', function () { X.do.useProfile(p.e); }) + '><span class="pb-gi">' + ic('user-check', 18) + '</span><span><b>Ваш профиль: ' + p.e + '% акций</b><small>' + tx + '</small></span></button>';
    }
    // Купонная доходность: купоны за год к чистой цене, до налога. Сегмент кольца — выпуск;
    // подсвечен тот, что платит в выбранном месяце, или открытый в списке.
    function couponRing(X) {
        var R = X.R, held = R.bonds.filter(function (r) { return r.q; }).sort(function (a, b) {
            var x = a.o.pays[0] || { m: 0, day: 0 }, y = b.o.pays[0] || { m: 0, day: 0 };
            return x.m - y.m || x.day - y.day;
        });
        if (!held.length) return { v: '0%', cap: 'Купонная доходность', bg: 'var(--pale)' };
        var one = held.filter(function (r) { return r.o.t === X.S.sel; })[0], use = one ? [one] : held, m = payMonth(X);
        var coupons = use.reduce(function (a, r) { return a + r.q * r.o.year; }, 0), price = use.reduce(function (a, r) { return a + r.q * r.o.p; }, 0);
        var w = 100 / held.length, gap = held.length > 1 ? 0.9 : 0;
        return {
            v: dec(coupons / price * 100, 1) + '%',
            cap: (one ? 'Купоны ' + one.o.n : 'Купонная доходность') + (X.P.tax ? ', до налога' : ''),
            bg: 'conic-gradient(' + held.map(function (r, i) {
                var hi = one ? r === one : r.o.pays.some(function (d) { return d.m === m; });
                return (hi ? 'var(--acc)' : 'var(--bar)') + ' 0 ' + ((i + 1) * w - gap).toFixed(2) + '%,transparent 0 ' + ((i + 1) * w).toFixed(2) + '%';
            }).join(',') + ')'
        };
    }

    // ---------- акции ----------
    var TIER_INFO = [
        ['I', 'Надёжный', 'Платят дивиденды и стараются их повышать'],
        ['II', 'Стабильный', 'Платят дивиденды, но размер выплат меняется'],
        ['III', 'Рисковый', 'Могут платить, но реинвестируют прибыль в рост'],
        ['IV', 'Венчурный', 'Не платят дивидендов, но имеют большой потенциал']
    ];
    function stockPanel(X) {
        var R = X.R, P = X.P, S = X.S, has = P.sum > 0, open = null;
        R.tiers.forEach(function (x, t) { x.l.forEach(function (s, i) { if (s.t === S.sel) open = { s: s, t: t, i: i, q: x.q[s.t] || 0 }; }); });
        // места в сетке: широкая — эшелон строкой, узкая (≤600px) — одним столбцом
        var pos = function (t, i) {
            var w = t * 4 + i;
            return '--c:' + i + ';--r:' + (t + 1) + ';--r2:' + (w + (open && w > open.t * 4 + open.i + 2 ? 1 : 0));
        };
        var html = R.tiers.map(function (x, t) {
            return '<div class="pb-tx" style="' + pos(t, 1) + '"><h3>' + x.r + ' эшелон</h3><p>' + x.n + '</p></div>';
        }).join('') + R.tiers.map(function (x, t) {
            return x.l.map(function (s, i) {
                var q = x.q[s.t] || 0, on1 = S.sel === s.t;
                return '<button type="button" class="pb-rw pb-s' + (on1 ? ' pb-op' : '') + (has && !q ? ' pb-nil' : '') + '" aria-expanded="' + on1 + '" style="' + pos(t, i + 2) + '"' + on('click', function () { X.do.select(s.t); }) + '>' +
                    '<b>' + esc(s.n) + '</b><span class="pb-q">' + (q ? qty(q) + '<em>' + NB + 'шт.</em>' : '–') + '</span><small>' + esc(s.t) + '</small><i>' + (s.up == null ? '' : sign(s.up) + dec(Math.abs(s.up) * 100, 0) + '%') + '</i></button>';
            }).join('');
        }).join('');
        html += open ? stockDetails(X, open) : tierSplit(X);
        return '<section class="pb-pn pb-cd pb-top" data-key="stocks" aria-label="Акции"><div class="pb-th"><h2>Акции</h2><small>нажмите на компанию, чтобы увидеть детали</small>' +
            '<button type="button" class="pb-ei" aria-label="Что такое эшелоны" aria-expanded="' + !!S.tiers + '"' + on('click', X.do.tiers) + '>' + ic('info', 17) + '<span>Что такое эшелоны</span></button>' +
            '<strong>' + money(R.stockCost) + '<em class="pb-cu">₽</em></strong></div>' + (S.tiers ? tierHelp(X) : '') + '<div class="pb-tg">' + html + '</div></section>';
    }
    function tierHelp(X) {
        return '<div class="pb-ech" data-key="ech" role="dialog" aria-label="Эшелоны акций"><h3>Эшелоны акций</h3><p>Группы по надёжности выплат и потенциалу роста</p>' +
            '<button type="button" class="pb-dx" aria-label="Закрыть"' + on('click', X.do.tiers) + '>' + ic('x', 16) + '</button><ul>' +
            TIER_INFO.map(function (x) { return '<li><span>' + x[0] + '</span><div><b>' + x[1] + '</b><small>' + x[2] + '</small></div></li>'; }).join('') + '</ul></div>';
    }
    function stockDetails(X, o) {
        var s = o.s, sum = o.q * PB.unit(s, X.P.fee);
        return details(X, { id: s.t, code: s.t, name: s.n, note: s.sector, style: '--r2:' + (o.t * 4 + o.i + 3), rows: [
            ['Покупка', o.q ? qty(o.q) + NB + 'шт. на ' + rub(sum) : X.P.sum ? 'не хватает суммы' : '–'],
            ['Доля в портфеле', dec(X.P.sum ? sum / X.P.sum * 100 : 0, 1) + '%'],
            ['Цена сейчас', dec(s.p, 2) + ' ₽'],
            s.target > 0 && ['Целевая цена', dec(s.target, 0, 2) + ' ₽'],
            s.up != null && ['Потенциал роста', sign(s.up) + dec(Math.abs(s.up) * 100, 0) + '%', s.up >= 0],
            ['Горизонт', 'до 36 месяцев']
        ] });
    }
    // сколько денег в каждом эшелоне; проценты округляем так, чтобы в сумме было ровно 100
    function tierSplit(X) {
        var R = X.R, all = R.stockCost, raw = R.tiers.map(function (x) { return all ? x.sum / all * 100 : 0; }), pct = raw.map(Math.floor);
        var lack = all ? 100 - pct.reduce(function (a, b) { return a + b; }, 0) : 0;
        raw.map(function (v, i) { return [v - pct[i], i]; }).sort(function (a, b) { return b[0] - a[0]; }).slice(0, lack).forEach(function (x) { pct[x[1]]++; });
        return '<div class="pb-dt pb-su" data-key="split" role="group" aria-label="Распределение акций по эшелонам"><div class="pb-suh"><b>Распределение</b><span>по эшелонам</span></div>' +
            '<div class="pb-sbr' + (all ? '' : ' pb-no') + '" aria-hidden="true">' + pct.map(function (p, i) { return '<s style="flex:' + (p || 0.001) + ' 1 0px;background:var(--e' + (i + 1) + ')"></s>'; }).join('') + '</div>' +
            '<div class="pb-s2">' + R.tiers.map(function (x, i) {
                return '<div><q aria-hidden="true" style="background:var(--e' + (i + 1) + ')"></q><p>' + x.n + '</p><span>' + (all ? rub(x.sum) : '') + '</span><b>' + pct[i] + '%</b></div>';
            }).join('') + '</div></div>';
    }

    // ---------- выплаты за год ----------
    function payMonth(X) {
        var S = X.S, R = X.R;
        if (S.hover != null) return S.hover;
        if (S.month != null) return S.month;
        for (var i = 0; i < R.pays.length; i++) if (R.pays[i].o.t === S.sel) return R.pays[i].m;
        return R.first ? R.first.m : 0;
    }
    function payPanel(X) {
        var R = X.R, list = X.P.pay === 'list', net = R.payYear, tax = X.P.tax ? 'после налога' : 'без налога';
        var tab = function (k, icon, tx) {
            return '<button type="button" class="pb-sg' + (list === (k === 'list') ? ' pb-on' : '') + '" aria-label="' + tx + '" aria-pressed="' + (list === (k === 'list')) + '"' + on('click', function () { X.do.pay(k); }) + '>' + ic(icon, 15) + '<span class="pb-tw">' + tx + '</span></button>';
        };
        return '<section class="pb-pn pb-cd pb-top" data-key="pays" aria-label="Выплаты за год"><div class="pb-th"><h2>Выплаты за год</h2><small>' +
            (net ? 'в среднем ' + rub(net / 12) + ' в месяц<span class="pb-txn">, ' + tax + '</span>' : tax) + '</small><div role="group" aria-label="Вид выплат" class="pb-sgr">' + tab('graph', 'chart-spline', 'График') + tab('list', 'list', 'Список') +
            '</div><strong>' + money(net) + '<em class="pb-cu">₽</em></strong></div><div class="pb-pay">' + (list ? payList(X) : payGraph(X)) + '</div></section>';
    }
    function payGraph(X) {
        var R = X.R, sums = R.months, top = Math.max.apply(null, sums.concat(1)), now = payMonth(X);
        var x = function (m) { return 41.7 + m * 916.6 / 11; }, y = function (m) { return 1000 - sums[m] / top * 1000; };
        var line = sums.map(function (_, m) {
            var X1 = x(m).toFixed(1), Y1 = y(m).toFixed(1), c = m ? ((x(m - 1) + x(m)) / 2).toFixed(1) : 0;
            return m ? 'C' + c + ' ' + y(m - 1).toFixed(1) + ' ' + c + ' ' + Y1 + ' ' + X1 + ' ' + Y1 : 'M' + X1 + ' ' + Y1;
        }).join('');
        var at = R.pays.filter(function (p) { return p.m === now; });
        // крутой спуск рядом перечеркнул бы число: сдвигаем его в сторону, а соседа на той же высоте на полшага
        var side = sums.map(function (_, m) { return m && y(m) - y(m - 1) > 200 ? 1 : m < 11 && y(m) - y(m + 1) > 200 ? -1 : 0; });
        var near = function (a, b) { return Math.abs(y(a) - y(b)) < 90; };
        var html = sums.map(function (v, m) {
            var own = R.pays.filter(function (p) { return p.m === m; }), top1 = 'calc(30px + (100% - 54px)*' + (y(m) / 1000).toFixed(4) + ')';
            var cls = (m === now ? ' pb-on' : '') + (own.some(function (p) { return p.o.t === X.S.sel; }) ? ' pb-hit' : '') + (own.length ? '' : ' pb-no') + (m % 2 ? ' pb-alt' : '') +
                (side[m] ? (side[m] > 0 ? ' pb-sr' : ' pb-sl2') : m && side[m - 1] > 0 && near(m, m - 1) ? ' pb-sr3' : m < 11 && side[m + 1] < 0 && near(m, m + 1) ? ' pb-sl3' : '');
            return '<button type="button" class="pb-lm' + cls + '" aria-pressed="' + (m === now) + '" aria-label="' + MON_FULL[m] + ': ' + (own.length ? rub(v) : 'нет выплат') + '" style="left:' + x(m) / 10 + '%"' +
                on('click', function () { X.do.month(m); }) + on('pointerover', function () { X.do.hover(m); }) + on('pointerout', function () { X.do.hover(null); }) + '>' +
                '<i style="top:' + top1 + '"></i><b style="top:' + top1 + '">' + (!own.length ? '' : v >= 1e6 ? short(v, 1) : v >= 1e5 ? short(v) : int(v)) + '</b><s style="top:' + top1 + '"></s><u>' + MON[m] + '</u></button>';
        }).join('');
        var tip = '';
        if (at.length) {
            // подсказка ложится под кривую: ниже самой низкой точки участка, который накрывает
            var span = at.length > 1 ? [0, 12] : now < 6 ? [now, now + 5] : [now - 4, now + 1], low = 0;
            for (var m = span[0]; m < span[1]; m++) low = Math.max(low, y(m));
            tip = '<div class="pb-lt' + (at.length > 2 ? ' pb-lt3' : '') + '" aria-live="polite" style="' + (now < 6 ? 'left:max(0px,min(calc(' + x(now) / 10 + '% + 12px),calc(100% - var(--w))))' : 'right:min(calc(' + (100 - x(now) / 10) + '% + 12px),calc(100% - var(--w)))') + ';--n:' + at.length + ';--c:' + (at.length > 3 ? Math.ceil(at.length / 2) : 3) + ';--r:' + (at.length > 3 ? 2 : 1) + ';--y:' + (low / 10).toFixed(1) + '%">' +
                at.map(function (p) { return '<div><span>' + p.day + NB + MON_OF[p.m] + '</span><span>' + esc(p.o.n).replace(/^ОФЗ /, '<em>ОФЗ </em>') + '</span><b>' + rub(p.v) + '</b></div>'; }).join('') + '</div>';
        }
        return '<div class="pb-lc"><div class="pb-lp0"><svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="pbArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--acc)" stop-opacity=".24"></stop><stop offset="1" stop-color="var(--acc)" stop-opacity=".02"></stop></linearGradient></defs>' +
            '<path class="pb-g" d="M0 1000H1000"></path><path class="pb-a" d="' + line + 'L958.3 1000L41.7 1000Z"></path><path class="pb-l" d="' + line + '"></path></svg>' + html + tip + '</div></div>';
    }
    function payList(X) {
        var R = X.R;
        return '<div class="pb-pl2">' + [0, 6].map(function (k) {
            var own = R.pays.filter(function (p) { return p.m >= k && p.m < k + 6; });
            return '<div class="pb-plc"><div class="pb-plt"><b>' + (k ? 'Июль – декабрь' : 'Январь – июнь') + '</b><span>' + rub(own.reduce(function (a, p) { return a + p.v; }, 0)) + '</span></div><ul>' + own.map(function (p) {
                return '<li class="' + (X.S.sel === p.o.t ? 'pb-on' : '') + '"><button type="button"' + on('click', function () { X.do.select(p.o.t, p.m); }) + '><span class="pb-dd">' + p.day + '</span><span class="pb-mm">' + MON_OF[p.m] + '</span><span class="pb-oz">' + esc(p.o.n) + '</span><strong>' + money(p.v) + '</strong></button></li>';
            }).join('') + '</ul></div>';
        }).join('') + '</div>';
    }

    // ---------- облигации и итог ----------
    function bondPanel(X) {
        var R = X.R, P = X.P, S = X.S, tax = P.tax ? 'после налога' : 'без налога', n = R.bonds.length;
        var note = P.goal === 'grow' && R.payYear ? 'купоны ' + rub(R.payYear) + ' в год' + (P.tax ? ' после налога' : '') : n + ' ' + plural(n, 'выпуск', 'выпуска', 'выпусков') + ', купоны ' + tax;
        return '<section class="pb-pn pb-cd pb-bot" data-key="bonds" aria-label="Облигации"><div class="pb-th"><h2>Облигации</h2><small>' + note + '</small><strong>' + money(R.bondCost) + '<em class="pb-cu">₽</em></strong></div>' +
            '<div class="pb-bw"><div class="pb-bh"><span>Выпуск</span><span>К погашению</span><span>Штук</span><span>Сумма, ₽</span><span>Купоны в год, ₽</span></div><ul class="pb-bl">' + R.bonds.map(function (r) {
                var o = r.o, open = S.sel === o.t;
                return '<li class="' + (open ? 'pb-op' : '') + (r.q ? '' : ' pb-nil') + '"><button type="button" class="pb-rw pb-b" aria-expanded="' + open + '"' + on('click', function () { X.do.select(o.t, o.pays[0] && o.pays[0].m); }) + '>' +
                    '<b>' + (/^ОФЗ /.test(o.n) ? '<em>ОФЗ' + NB + '</em>' + esc(o.s) : esc(o.n)) + '</b><i>' + (o.y ? dec(o.y, 1) + '%' : '–') + '</i><span class="pb-k">' + (r.q ? qty(r.q) : '–') + '</span><span class="pb-sm">' + (r.q ? money(r.sum) : '–') + '</span>' +
                    '<span class="pb-k">' + (r.q ? money(r.year) : '–') + '</span><span class="pb-cv">' + ic('chevron-right', 14) + '</span></button>' + (open ? bondDetails(X, r) : '') + '</li>';
            }).join('') + '</ul></div>' + total(X) + '</section>';
    }
    function bondDetails(X, r) {
        var o = r.o, d = o.pays.slice().sort(function (a, b) { return a.at - b.at; })[0];
        return details(X, { id: o.t, code: o.code, name: o.n, rows: [
            ['Покупка', r.q ? qty(r.q) + NB + 'шт. на ' + rub(r.sum) : '–'],
            ['Доля в портфеле', dec(X.P.sum ? r.sum / X.P.sum * 100 : 0, 1) + '%'],
            ['Купонная доходность', dec(o.year / o.p * 100, 1) + '%'],
            d && ['Ближайший купон', dec(o.c, 2) + ' ₽, ' + d.day + ' ' + MON_OF[d.m]],
            o.till && ['Погашение', o.till.getDate() + ' ' + MON_OF[o.till.getMonth()] + ' ' + o.till.getFullYear()],
            ['Цена', dec(o.p, 2) + ' ₽'],
            ['Накопленный купон', dec(o.k, 2) + ' ₽']
        ] });
    }
    function total(X) {
        var R = X.R, P = X.P, nB = R.bonds.filter(function (r) { return r.q; }).length;
        var nS = R.tiers.reduce(function (a, x) { return a + x.l.filter(function (s) { return x.q[s.t]; }).length; }, 0);
        var parts = [nB && nB + ' ОФЗ', nS && nS + ' ' + plural(nS, 'акция', 'акции', 'акций')].filter(Boolean).join(' и ');
        var off = P.sum < 1e5 || R.cost <= 0 || X.M.demo;
        return '<div class="pb-ftb" role="group" aria-label="Итог"><div class="pb-tot"><b>' + rub(R.cost) + '</b><div class="pb-sub">' + (!P.sum ? 'Введите сумму слева' : (parts ? parts + ', останется ' : 'Останется ') + rub(R.rest)) + '</div></div>' +
            '<button type="button" class="pb-ob pb-xls"' + (off ? ' disabled' : '') + ' aria-label="Скачать в Excel" title="Скачать в Excel"' + on('click', X.do.excel) + '>' + ic('download', 18) + '</button>' +
            '<button type="button" class="pb-go"' + (off ? ' disabled' : '') + on('click', X.do.buy) + '>' + (X.guest ? 'Войти и сохранить' : X.started ? 'Продолжить покупку' : 'Создать портфель') + '</button></div>';
    }

    PB.screens = {
        calc: function (X) {
            var stocks = X.P.goal === 'grow' && X.P.eq > 0;
            return notice(X) + '<div class="pb-fr" data-key="calc">' + goalPanel(X) + '<div class="pb-rgt pb-rgv">' + (stocks ? stockPanel(X) : payPanel(X)) + bondPanel(X) + '</div></div>';
        }
    };
    PB.ui = { NB: NB, dec: dec, int: int, short: short, money: money, rub: rub, qty: qty, plural: plural, years: years, sign: sign, MON: MON, MON_OF: MON_OF, MON_FULL: MON_FULL,
        esc: esc, ic: ic, on: on, bind: bind, patch: patch, reset: function () { handlers = []; }, digits: digits, ring: ring, ringOf: ringOf, share: share, copyBtn: copyBtn, notice: notice };
})();
