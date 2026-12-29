// =============================================
// ГЛАВНАЯ — вход на стартовой странице
// =============================================
// Один экран (#hlCover): гостю — способы входа, на их же месте форма почты;
// вошедшему — сумма портфелей; новому — «Готово, Имя». Окон и переходов нет.
//   · Supabase подключён (js/supabase-config.js) — настоящий вход через
//     window.supa: Яндекс ID, Google, почта, Telegram;
//   · ключей нет — демо-сохранение в localStorage.
// Вид формы 'recovery': человек пришёл по ссылке «сброс пароля» из письма.
//
// Снаружи зовут: homeAuthMode('all' | 'login' | 'register' | 'recovery'),
// homeRegisterSubmit и homeTelegramLogin (их оборачивает profile-menu.js).
// Бэкенд-регистрация (брокеры/планы) живёт отдельно в registration.js.
// Рынок (плитки заглушек и рельеф) — второй модуль этого файла.

(function () {
    'use strict';

    var root = document.getElementById('hlCover');
    if (!root) return;

    var NB = '\u00a0';
    var FRESH = 'home_fresh_v1';        // sessionStorage: аккаунт создан только что
    var mode = 'all';                   // 'all' | 'login' | 'register' | 'recovery'
    var shown = null;                   // что на экране: 'guest' | 'user' | 'new'
    var shownRec = false;               // …и не «Новый пароль» ли это
    var calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    var GUEST = { title: el('hlTitle').innerHTML, lead: el('hlLead').innerHTML };

    function el(id) { return document.getElementById(id); }
    function cloudOn() { return !!(window.supa && window.supa.enabled); }
    function authed() { return !!(window.supa && window.supa.isAuthed()); }

    function toast(msg, isError) {
        if (typeof window.showDashToast === 'function') window.showDashToast(msg, isError);
        else console[isError ? 'warn' : 'log']('[home-register] ' + msg);
    }
    function haptic(kind) {
        try {
            var h = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.HapticFeedback;
            if (!h) return;
            if (kind === 'success') h.notificationOccurred('success');
            else h.impactOccurred('medium');
        } catch (e) { /* no-op */ }
    }

    // Строка под кнопками или под формой — смотря что сейчас открыто
    function note(msg, isOk) {
        [el('hlMsgWays'), el('hlMsgForm')].forEach(function (box, i) {
            var mine = (i === 0) === (mode === 'all');
            box.textContent = mine ? (msg || '') : '';
            box.classList.toggle('is-ok', !!isOk);
        });
    }
    function busy(on) {
        [].forEach.call(root.querySelectorAll('.hl-btn, .hl-lk'), function (b) { b.disabled = !!on; });
    }
    // Вернулись кнопкой «Назад» со страницы Яндекса или Google: браузер достаёт
    // страницу из памяти как была, с погашенными кнопками
    addEventListener('pageshow', function (e) { if (e.persisted) { busy(false); note(''); } });

    // ---------- поля формы ----------
    var FIELDS = ['Name', 'Mail', 'Pass'];
    function mark(id, msg) {
        var f = el('hlF' + id);
        f.classList.toggle('is-bad', !!msg);
        el('hlH' + id).textContent = msg || (id === 'Pass' && mode !== 'login' ? 'от 6 символов' : '');
        el('hl' + id).setAttribute('aria-invalid', msg ? 'true' : 'false');
        return !!msg;
    }
    FIELDS.forEach(function (id) { el('hl' + id).addEventListener('input', function () { mark(id, ''); }); });
    function mailOk(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }

    function showPass(on) {
        el('hlPass').type = on ? 'text' : 'password';
        el('hlEye').classList.toggle('is-on', on);
        el('hlEye').setAttribute('aria-label', on ? 'Скрыть пароль' : 'Показать пароль');
    }
    window.hlTogglePass = function () { showPass(el('hlPass').type === 'password'); };

    // ---------- способы входа ↔ форма ----------
    function setMode(next, quiet) {
        mode = next;
        var ways = mode === 'all', reg = mode === 'register', rec = mode === 'recovery';
        el('hlWays').hidden = !ways;
        el('homeRegForm').hidden = ways;
        root.classList.toggle('is-form', !ways);
        busy(false);
        note('');
        if (ways) {
            el('hlPass').value = '';
            showPass(false);
        } else {
            el('hlFName').hidden = !reg;
            el('hlFMail').hidden = rec;
            el('hlSend').textContent = rec ? 'Сохранить пароль' : reg ? 'Зарегистрировать аккаунт' : 'Войти';
            el('hlPass').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
            el('hlForgot').hidden = mode !== 'login' || !cloudOn();
            el('hlSwitch').hidden = rec;
            el('hlSwitch').textContent = reg ? 'Уже есть аккаунт' : 'Регистрация';
            FIELDS.forEach(function (id) { mark(id, ''); });
        }
        if (!quiet) {
            var first = ways ? el('hlByMail') : reg ? el('hlName')
                : (rec || el('hlMail').value) ? el('hlPass') : el('hlMail');
            first.focus({ preventScroll: true });
        }
        if (window.hlSceneTouch) window.hlSceneTouch();     // подписи обходят форму
    }
    window.homeAuthMode = function (next) {
        if (['all', 'login', 'register', 'recovery'].indexOf(next) < 0) return;
        haptic('medium');
        setMode(next);
        updateView();       // recovery показывает форму даже при активной сессии
    };
    window.hlSwitchForm = function () { window.homeAuthMode(mode === 'register' ? 'login' : 'register'); };
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && mode !== 'all' && root.contains(document.activeElement)) window.homeAuthMode('all');
    });

    // =============================================
    // ЧТО НА ЭКРАНЕ: гость, вошедший, новый
    // =============================================
    function fresh() { try { return !!sessionStorage.getItem(FRESH); } catch (e) { return false; } }
    function setFresh(on) {
        try { if (on) sessionStorage.setItem(FRESH, '1'); else sessionStorage.removeItem(FRESH); } catch (e) {}
    }
    function who() {
        if (!authed() || mode === 'recovery') return 'guest';
        return fresh() ? 'new' : 'user';
    }
    function fullName() { return ((window.supa.profile && window.supa.profile.name) || '').trim(); }
    function firstName() { return fullName().split(/\s+/)[0].slice(0, 14); }

    // Первая отрисовка — молча, а НАСТОЯЩАЯ смена состояния — коротко через
    // ноль (.hl-swap): анимируем событие, а не каждую перерисовку.
    // В фоновой вкладке кадры не приходят и таймеры придушены: анимация не
    // доиграла бы и оставила пустой экран, поэтому там меняем сразу.
    var swapT = null;
    function held() { return document.documentElement.classList.contains('boot-authed'); }
    function swap(fn) {
        clearTimeout(swapT);
        if (document.hidden || calm || held()) { fn(); root.classList.remove('hl-swap'); return; }
        root.classList.add('hl-swap');
        swapT = setTimeout(function () { fn(); root.classList.remove('hl-swap'); }, 200);
    }
    function updateView(silent) {
        var next = who(), rec = mode === 'recovery';
        if (next === shown && rec === shownRec) {
            if (next === 'user') cap.refresh();
            renderAva();
            return;
        }
        var first = shown === null;
        shown = next;
        shownRec = rec;
        if (first || silent) render(next); else swap(function () { render(next); });
    }

    function setTitle(text, money) {
        var t = el('hlTitle');
        t.textContent = text;
        // сумма прячется тумблером «Скрывать суммы» (js/sums-privacy.js)
        if (money) t.setAttribute('data-money', '');
        else { t.removeAttribute('data-money'); t.classList.remove('sum-mask'); }
    }
    function renderAva() {
        var a = el('hlAva'), on = authed();
        a.hidden = !on;
        if (!on) return;
        var id = window.pmIdentity ? window.pmIdentity() : {};
        var name = fullName();
        a.style.backgroundImage = id.photo ? 'url("' + String(id.photo).replace(/["\\\n]/g, encodeURIComponent) + '")' : '';
        a.textContent = id.photo ? '' : (Array.from(name || id.ini || 'М')[0] || 'М').toUpperCase();
        a.setAttribute('aria-label', name ? 'Личный кабинет: ' + name : 'Личный кабинет');
    }
    function render(state) {
        var guest = state === 'guest', rec = mode === 'recovery';
        if (!guest && mode !== 'all') setMode('all', true);     // форма уходит вместе со сменой экрана
        busy(false);                                            // и вместе с ней ожидание ответа
        el('hlAuth').hidden = !guest;
        el('hlDo').hidden = guest;
        el('hlTgLink').hidden = !guest || rec;
        renderAva();
        if (guest) {
            if (rec) {
                setTitle('Новый пароль');
                el('hlLead').textContent = 'Придумайте пароль, которым будете входить.';
            } else {
                setTitle('');
                el('hlTitle').innerHTML = GUEST.title;
                el('hlLead').innerHTML = GUEST.lead;
            }
            cap.stop();
        } else if (state === 'new') {
            setTitle(firstName() ? 'Готово, ' + firstName() : 'Готово');
            el('hlLead').textContent = 'Аккаунт создан. Теперь можно собрать первый портфель.';
            setMain('calc');
        } else {
            greet();
            cap.start();
        }
        if (window.hlSceneTouch) window.hlSceneTouch();
    }

    var mainTab = 'portfolios';
    function setMain(tab) {
        mainTab = tab;
        el('hlMain').textContent = tab === 'calc' ? 'Собрать портфель' : 'Открыть портфели';
    }
    window.hlGoMain = function () { window.switchTab(mainTab); };

    // Личный кабинет — та же панель, что под аватаром остальных разделов.
    // Клик мимо закрывает её ещё на pointerdown, поэтому «была ли открыта»
    // запоминаем до этого: иначе повторный клик открывал бы её заново.
    var hubWasOpen = false;
    el('hlAva').addEventListener('pointerdown', function () {
        var hub = el('profileHub');
        hubWasOpen = !!(hub && hub.classList.contains('open'));
    });
    window.hlOpenHub = function () {
        if (!hubWasOpen && window.pmOpenHub) window.pmOpenHub();
        hubWasOpen = false;
    };

    // Приветствие, пока сумма не посчитана или считать нечего
    function greet() {
        var n = firstName();
        setTitle(n ? 'Здравствуйте, ' + n : 'Здравствуйте');
        var has = cap.count() !== 0;
        el('hlLead').textContent = has ? 'Считаем портфели по свежим ценам.'
            : 'Соберите первый портфель: подберём бумаги под вашу сумму по ценам Мосбиржи.';
        setMain(has ? 'portfolios' : 'calc');
    }

    // ---------- сумма портфелей ----------
    // Считает модуль «Портфелей» (window.PF): те же calcPf и dayDelta, что на
    // самой вкладке, своей арифметики здесь нет. Модуль ленивый, поднимаем его
    // в простое. Числа показываем только по реально пришедшим ценам: до них
    // calcPf отдаёт цену ПОКУПКИ, и это была бы неправда.
    var cap = (function () {
        var timer = null, anim = 0, onScreen = false, wait = null;

        function count() {                  // null — ещё не знаем
            if (window.PF && window.PF.store) return window.PF.store.items.length;
            try {
                var o = JSON.parse(localStorage.getItem('portfolios_v1'));
                return o && Array.isArray(o.items) ? o.items.length : 0;
            } catch (e) { return null; }
        }
        function model() {
            var PF = window.PF;
            if (!PF || !PF.calcPf || !PF.quotesOkTs) return null;
            var total = 0, day = 0, known = false, own = {};
            PF.store.items.forEach(function (p) {
                var v = PF.calcPf(p).value, d = PF.dayDelta(p, v);
                total += v;
                if (d != null) { day += d; known = true; }
                (p.holdings || []).forEach(function (h) { if (h.ticker) own[h.ticker] = 1; });
            });
            return total > 0 ? { total: Math.round(total), day: known ? Math.round(day) : null, own: own, n: PF.store.items.length } : null;
        }
        function rub(n) { return Math.round(n).toLocaleString('ru-RU') + NB + '₽'; }

        function lead(m) {
            var n = firstName(), many = m.n > 1, box = el('hlLead'), tx, sum = '';
            if (m.day == null) tx = many ? 'столько сейчас стоят ваши портфели' : 'столько сейчас стоит ваш портфель';
            else if (!m.day) tx = 'за' + NB + 'сегодня стоимость ' + (many ? 'портфелей' : 'портфеля') + ' не' + NB + 'изменилась';
            else {
                tx = 'за' + NB + 'сегодня ' + (many ? 'портфели ' : 'портфель ') +
                    (m.day > 0 ? (many ? 'выросли' : 'вырос') : (many ? 'снизились' : 'снизился')) + ' на' + NB;
                sum = rub(Math.abs(m.day));
            }
            box.textContent = n ? n + ', ' + tx : tx.charAt(0).toUpperCase() + tx.slice(1);
            if (sum) {
                var b = document.createElement('b');
                b.setAttribute('data-money', '');
                b.textContent = sum;
                box.appendChild(b);
            }
            box.appendChild(document.createTextNode('.'));
        }
        // Один раз сумма набегает от нуля, дальше просто обновляется
        function rise(total) {
            cancelAnimationFrame(anim);
            if (calm || document.hidden) { setTitle(rub(total), true); return; }
            var t0 = performance.now();
            (function step() {
                if (shown !== 'user') return;
                var k = Math.min(1, Math.max(0, (performance.now() - t0) / 1100));
                setTitle(rub(total * (1 - Math.pow(1 - k, 4))), true);
                if (k < 1) anim = requestAnimationFrame(step);
            })();
        }
        function paint() {
            if (shown !== 'user') return;
            var m = model();
            if (!m) return;
            clearInterval(wait); wait = null;
            if (window.hlSceneOwn) window.hlSceneOwn(m.own);
            if (onScreen) { cancelAnimationFrame(anim); setTitle(rub(m.total), true); lead(m); return; }
            onScreen = true;
            var put = function () {
                if (shown !== 'user') return;
                setMain('portfolios'); lead(m); rise(m.total);
                if (window.hlSceneTouch) window.hlSceneTouch();
            };
            var hidden = held();
            swap(put);
            if (hidden) reveal();
        }
        function active() { return el('panel-home').classList.contains('active') && !document.hidden; }
        function refresh() {
            if (shown !== 'user' || !active() || !window.PF || !window.PF.ensureQuotes) return;
            if (!count()) {                 // портфели удалили, пока Главная была закрыта
                if (onScreen) { onScreen = false; greet(); if (window.hlSceneOwn) window.hlSceneOwn(null); }
                return;
            }
            window.PF.ensureQuotes();
            paint();
        }
        function start() {
            onScreen = false;
            clearInterval(timer);
            timer = setInterval(refresh, 60000);
            if (count() === 0) { reveal(); return; }
            var go = function () {
                if (shown !== 'user' || typeof window.ensurePortfoliosJs !== 'function') return;
                window.ensurePortfoliosJs(function () {
                    if (shown !== 'user') return;
                    if (!count()) { greet(); reveal(); return; }
                    window.PF.ensureQuotes();
                    var tries = 0;
                    clearInterval(wait);
                    wait = setInterval(function () {
                        if (++tries <= 40) { paint(); return; }
                        clearInterval(wait);
                        if (shown === 'user' && !onScreen) el('hlLead').textContent =
                            'Биржа пока не ответила. Портфели можно открыть и без свежих цен.';
                    }, 250);
                    paint();
                });
            };
            if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 1500 }); else setTimeout(go, 200);
        }
        function stop() {
            clearInterval(timer); clearInterval(wait); cancelAnimationFrame(anim);
            timer = wait = null; onScreen = false;
            if (window.hlSceneOwn) window.hlSceneOwn(null);
        }
        return { start: start, stop: stop, refresh: refresh, count: count };
    })();

    // ---------- занавес середины ----------
    // Инлайн в <head> ставит html.boot-authed, если в браузере лежит сессия или
    // человек возвращается от Яндекса/Google: форма гостя не должна мелькать.
    // Снимаем, как только есть что показать, и в любом случае по таймеру.
    var holdT = setTimeout(reveal, 5000);
    function reveal() {
        clearTimeout(holdT);
        var c = document.documentElement.classList;
        if (!held()) return;
        c.remove('boot-authed');
        if (calm) return;
        root.classList.add('hl-swap');
        // таймер, а не кадр: в фоновой вкладке кадр не придёт
        setTimeout(function () { root.classList.remove('hl-swap'); }, 30);
    }
    setTimeout(function () { root.classList.remove('hl-in'); }, 2200);

    // =============================================
    // ДЕЙСТВИЯ
    // =============================================
    // Куда вести после успеха: «Раздел при запуске» из кабинета, если задан;
    // иначе остаёмся здесь, экран сам показывает сумму или «Готово, Имя».
    function landingTab() {
        try {
            var s = JSON.parse(localStorage.getItem('profile_settings_v1') || '{}');
            if (s && typeof s.startTab === 'string' && s.startTab) return s.startTab;
        } catch (e) {}
        return 'home';
    }
    function successAndGo(msg, isNew) {
        haptic('success');
        var dest = isNew ? 'home' : landingTab();
        setFresh(isNew && cloudOn());
        if (mode === 'recovery') mode = 'login';    // пароль сохранён, экран можно менять
        if (dest === 'home') {
            if (!cloudOn()) { setMode('all', true); toast(msg); return; }
            // Сессию и профиль supabase-client отдаёт чуть позже («signin»), экран
            // сменится тогда. До этого форма стоит занятой, а не мелькает заново.
            if (authed()) updateView();
            else {
                busy(true);
                setTimeout(function () { if (!authed()) setMode('all', true); }, 6000);
            }
            var t = el('hlTitle');
            t.tabIndex = -1;
            t.focus({ preventScroll: true });
            return;
        }
        toast(msg);
        // При облачном входе cloud-sync сам делает один мягкий reload, подтянув
        // данные. Целевой путь ставим заранее: route-hash откроет вкладку сразу.
        if (cloudOn()) { try { history.replaceState({ tab: dest }, '', '/' + dest); } catch (e) {} }
        // Фолбэк, если reload не случился (данные не изменились / 30-сек. гард)
        setTimeout(function () {
            if (typeof window.switchTab === 'function' &&
                typeof currentTab !== 'undefined' && currentTab !== dest) window.switchTab(dest);
        }, cloudOn() ? 1600 : 900);
    }

    // ---- Яндекс ID и Google: уходим на их страницу и возвращаемся ----
    window.homeOAuth = function (via) {
        haptic('medium');
        note('');
        if (!cloudOn()) { note('Вход через Яндекс и Google заработает, когда подключат облако.'); return; }
        busy(true);
        var go = via === 'google' ? window.supa.signInWithGoogle : window.supa.signInWithYandex;
        go().then(function (r) {
            if (r.ok) return;           // страница уже уходит, кнопки остаются погашенными
            busy(false);
            note(r.error);
        });
    };

    // ---- Отправка формы ----
    window.homeRegisterSubmit = function (event) {
        if (event) event.preventDefault();
        var reg = mode === 'register', rec = mode === 'recovery';
        var name = el('hlName').value.trim(), email = el('hlMail').value.trim(), pass = el('hlPass').value;

        note('');
        var bad = [
            reg && mark('Name', name.length < 2 ? 'напишите имя' : ''),
            !rec && mark('Mail', mailOk(email) ? '' : 'вида name@mail.ru'),
            mark('Pass', pass.length < 6 ? 'короче 6 символов' : '')
        ];
        if (bad.some(Boolean)) {
            root.querySelector('.hl-f.is-bad:not([hidden]) input').focus();
            return false;
        }

        // ===== Демо-режим (ключи Supabase не заданы) =====
        if (!cloudOn()) {
            try {
                var saved = {};
                if (!reg) { try { saved = JSON.parse(localStorage.getItem('home_profile_v1')) || {}; } catch (e) {} }
                localStorage.setItem('home_profile_v1', JSON.stringify({
                    name: reg ? name : (saved.name || null), email: email, createdAt: saved.createdAt || Date.now()
                }));
            } catch (e) { /* приватный режим — не критично */ }
            successAndGo(reg ? 'Аккаунт создан, ' + name : 'Вход выполнен', reg);
            return false;
        }

        busy(true);
        var job = rec ? window.supa.updatePassword(pass)
            : reg ? window.supa.signUp(name, email, pass)
            : window.supa.signIn(email, pass);
        job.then(function (r) {
            busy(false);
            if (!r.ok) { note(r.error); return; }
            if (reg && r.needConfirm) {
                haptic('success');
                setMode('login');
                note('Мы отправили письмо на ' + email + '. Подтвердите почту и войдите.', true);
                return;
            }
            successAndGo(rec ? 'Пароль обновлён' : reg ? 'Аккаунт создан' : 'Вход выполнен', reg);
        });
        return false;
    };

    // ---- «Забыли пароль?» ----
    window.homeForgotPassword = function () {
        if (!cloudOn()) return;
        var email = el('hlMail').value.trim();
        note('');
        if (mark('Mail', mailOk(email) ? '' : 'укажите почту')) { el('hlMail').focus(); return; }
        window.supa.resetPassword(email).then(function (r) {
            if (!r.ok) { note(r.error); return; }
            haptic('success');
            note('Ссылка для нового пароля отправлена на ' + email + '.', true);
        });
    };

    // ---- Вход через Telegram ----
    // Тихая ссылка внизу: есть аккаунты, у которых другого входа нет. Внутри
    // самого Telegram (initData) это главная кнопка, см. класс .is-tg.
    var tg = window.Telegram && window.Telegram.WebApp;
    if (tg && tg.initData) root.classList.add('is-tg');

    window.homeTelegramLogin = function () {
        haptic('medium');
        var waUser = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;

        // ===== Облако подключено — настоящий вход =====
        // (попап/initData захватывает и проверяет window.supa.signInWithTelegram —
        // проверка подписи на сервере, см. worker/index.js)
        if (cloudOn()) {
            note('Подтвердите вход в окне Telegram.', true);
            window.supa.signInWithTelegram().then(function (r) {
                note('');
                if (!r.ok) { note(r.error); return; }
                successAndGo('Вход выполнен через Telegram');
            });
            return;
        }

        // ===== Демо-режим (ключи Supabase не заданы) =====
        if (waUser) {
            try {
                localStorage.setItem('home_profile_v1', JSON.stringify({
                    name: [waUser.first_name, waUser.last_name].filter(Boolean).join(' '),
                    telegram_id: waUser.id,
                    username: waUser.username || null,
                    createdAt: Date.now()
                }));
            } catch (e) { /* no-op */ }
            successAndGo('Вход выполнен через Telegram');
            return;
        }
        // Открыто в обычном браузере: ведём в Telegram-бот для авторизации.
        var bot = window.TELEGRAM_BOT_USERNAME;
        if (!bot) { note('Откройте приложение через Telegram, чтобы войти.'); return; }
        var link = 'https://t.me/' + bot;
        if (tg && typeof tg.openTelegramLink === 'function') tg.openTelegramLink(link);
        else window.open(link, '_blank', 'noopener');
    };

    // =============================================
    // СОСТОЯНИЕ ОБЛАКА И ВОЗВРАТ ОТ ЯНДЕКСА / GOOGLE
    // =============================================
    // Пока меняем ответ Яндекса на сессию, 'init' приходит без неё — форму
    // гостя в эту щель не показываем
    var returning = /[?&]login=yandex/.test(location.search);

    // Обработчики DOMContentLoaded («Раздел при запуске», route-hash) должны
    // отработать раньше нас, иначе уведут с сообщения об ошибке
    var ready = false;
    document.addEventListener('DOMContentLoaded', function () { setTimeout(function () { ready = true; }, 0); }, { once: true });
    function afterReady(fn) {
        if (ready) { fn(); return; }
        document.addEventListener('DOMContentLoaded', function () { setTimeout(fn, 0); }, { once: true });
    }
    function goHomeTab() {
        if (typeof window.switchTab === 'function' &&
            typeof currentTab !== 'undefined' && currentTab !== 'home') window.switchTab('home');
    }
    if (window.supa) window.supa.onChange(function (kind) {
        if (kind === 'recovery') {              // ссылка «сброс пароля» из письма
            goHomeTab();
            setMode('recovery', true);
            updateView(true);
            reveal();
            el('hlPass').focus({ preventScroll: true });    // после reveal: скрытое поле фокус не берёт
            return;
        }
        if (!authed()) setFresh(false);
        // 'init' — не смена состояния, а первое знакомство с ним: ставим молча
        updateView(kind === 'init');
        if (shown !== 'user' && !(returning && !authed())) reveal();
        if (shown === 'user') setTimeout(function () {
            // цены не успели — показываем приветствие, сумма сменит его сама
            if (shown === 'user') reveal();
        }, 1600);
    });

    if (cloudOn()) {
        window.supa.finishOAuth().then(function (r) {
            returning = false;
            if (!r) return;
            afterReady(function () {
                if (r.ok) { successAndGo('Вход выполнен', r.isNew); return; }
                goHomeTab();
                if (r.link) {
                    el('hlMail').value = r.email;
                    setMode('login', true);
                    window.supa.awaitYandexLink(r.email);
                    note('Аккаунт с этой почтой уже есть. Введите пароль один раз, дальше хватит кнопки Яндекса.', true);
                } else {
                    setMode('all', true);
                    note(r.error);
                }
                updateView(true);
                reveal();
                if (r.link) el('hlPass').focus({ preventScroll: true });
            });
        });
    } else {
        reveal();
    }

    // Ушли с Главной — «Готово, Имя» своё отработало
    (function hook() {
        var prev = window.switchTab;
        if (typeof prev !== 'function') { setTimeout(hook, 300); return; }
        window.switchTab = function (tab) {
            var r = prev.apply(this, arguments);
            if (tab !== 'home' && shown === 'new') { setFresh(false); shown = null; }
            if (tab === 'home') updateView(true);
            return r;
        };
    })();
})();

// =============================================
// РЫНОК — плитки заглушек и рельеф Главной
// =============================================
// Веса индекса Мосбиржи и дневные изменения бумаг: те же два эндпоинта MOEX
// ISS кормят две сцены.
//   · .gx-heat — плитки .hg-tile под заглушками закрытых вкладок
//     (js/tab-gates.js зовёт window.hgHeatRepaint);
//   · #hlGl — 3D-рельеф за входом на Главной (js/home-scene.js). Только
//     десктоп, модули грузятся лениво из #hlLazySrc.
// Биржа недоступна или нет WebGL → на Главной стоит готовый кадр (.is-poster).
(function () {
    'use strict';

    var ISS = 'https://iss.moex.com/iss/';
    var A_URL = ISS + 'statistics/engines/stock/markets/index/analytics/IMOEX.json' +
        '?iss.meta=off&iss.only=analytics&analytics.columns=ticker,weight&limit=100';
    var M_URL = ISS + 'engines/stock/markets/shares/boards/TQBR/securities.json' +
        '?iss.meta=off&iss.only=marketdata&marketdata.columns=SECID,LAST,LASTTOPREVPRICE';

    var CAP = 3;         // ±3% — полная насыщенность цвета (период «день»)
    var MAX_TILES = 46;
    var weights = null;  // [{tk, value}] по убыванию веса (кэш на сессию)
    var changes = null;  // {TICKER: изм.% за день}
    var prices = {};     // {TICKER: последняя цена}

    function jget(url) {
        // через прокси (window.issUrl из core.js): прямой ISS у части пользователей режется
        return fetch(window.issUrl ? window.issUrl(url) : url, { cache: 'no-store' }).then(function (r) {
            if (!r.ok) throw new Error(url + ' ' + r.status);
            return r.json();
        });
    }

    // --- компактный squarified treemap (Bruls et al., как в market-heatmap.js) ---
    function worst(row, side) {
        var max = -Infinity, min = Infinity, sum = 0, i;
        for (i = 0; i < row.length; i++) { var a = row[i].area; sum += a; if (a > max) max = a; if (a < min) min = a; }
        if (sum === 0) return Infinity;
        var s2 = sum * sum, side2 = side * side;
        return Math.max((side2 * max) / s2, s2 / (side2 * min));
    }
    function layoutRow(row, free, out) {
        var rowArea = 0, i, seg;
        for (i = 0; i < row.length; i++) rowArea += row[i].area;
        if (free.w <= free.h) {
            var rh = rowArea / free.w, x = free.x;
            for (i = 0; i < row.length; i++) { seg = row[i].area / rh;
                out.push({ tk: row[i].tk, x: x, y: free.y, w: seg, h: rh }); x += seg; }
            return { x: free.x, y: free.y + rh, w: free.w, h: free.h - rh };
        }
        var rw = rowArea / free.h, y = free.y;
        for (i = 0; i < row.length; i++) { seg = row[i].area / rw;
            out.push({ tk: row[i].tk, x: free.x, y: y, w: rw, h: seg }); y += seg; }
        return { x: free.x + rw, y: free.y, w: free.w - rw, h: free.h };
    }
    function squarify(items, rect) {
        var out = [];
        if (rect.w <= 0 || rect.h <= 0) return out;
        var total = 0, i;
        for (i = 0; i < items.length; i++) total += items[i].value;
        if (total <= 0) return out;
        var scale = (rect.w * rect.h) / total;
        var scaled = items.map(function (n) { return { tk: n.tk, area: n.value * scale }; })
            .sort(function (a, b) { return b.area - a.area; });
        var free = { x: rect.x, y: rect.y, w: rect.w, h: rect.h }, row = [], idx = 0;
        while (idx < scaled.length) {
            var side = Math.min(free.w, free.h), item = scaled[idx];
            if (row.length === 0 || worst(row.concat(item), side) <= worst(row, side)) { row.push(item); idx++; }
            else { free = layoutRow(row, free, out); row = []; }
        }
        if (row.length) layoutRow(row, free, out);
        return out;
    }

    // Плитки заглушек вкладок (js/tab-gates.js), стили — css/tab-gates.css
    function drawInto(box) {
        if (!box || !weights) return;
        var W = box.clientWidth, H = box.clientHeight;
        if (W < 2 || H < 2) return;
        var tiles = squarify(weights.slice(0, MAX_TILES), { x: 0, y: 0, w: W, h: H });
        // Мелкие плитки (хвост индекса, кластер в углу) не должны спорить
        // с манифестом: до этой площади плитка растворяется в фон (--a)
        var FULL_AREA = W * H * 0.008;
        var html = '';
        tiles.forEach(function (t) {
            var chg = changes ? changes[t.tk] : null;
            var cls = (chg != null && chg > 0.02) ? 'up' : ((chg != null && chg < -0.02) ? 'dn' : 'flat');
            var x = t.x + 2, y = t.y + 2, w = Math.max(0, t.w - 4), h = Math.max(0, t.h - 4);
            var a = Math.min(1, (w * h) / FULL_AREA);
            var k = Math.min(1, Math.abs(chg || 0) / CAP) * (0.35 + 0.65 * a);
            var label = (w > 64 && h > 40) ? t.tk : '';
            html += '<div class="hg-tile ' + cls + '" style="left:' + x.toFixed(1) + 'px;top:' + y.toFixed(1) +
                'px;width:' + w.toFixed(1) + 'px;height:' + h.toFixed(1) + 'px;--k:' + k.toFixed(2) +
                ';--a:' + a.toFixed(2) + '">' + label + '</div>';
        });
        box.innerHTML = html;
    }

    function drawTiles() {
        [].forEach.call(document.querySelectorAll('.gx-heat'), drawInto);
    }
    // Публичный репейнт для tab-gates.js: данные уже есть — рисуем сразу,
    // нет — грузим (плитки нарисуются по приходу данных).
    window.hgHeatRepaint = function () {
        if (weights && changes) drawTiles(); else load();
    };

    // ---------- рельеф Главной ----------
    var cover = document.getElementById('hlCover');
    var wide = matchMedia('(min-width: 1024px)');
    var SCENE_MAX = 26;     // столько бумаг в рельефе: дальше блоки мельче подписи
    var scene = null;       // живой рельеф (window.homeScene.start)
    var asked = false;      // модули уже запрошены
    var items = null, own = null, act = -1;

    // Биржа отдаёт только тикеры, а на блоках читаются имена. Нет в списке
    // (бумагу добавили в индекс позже) — на блоке останется тикер.
    var NAMES = {
        SBER: 'Сбербанк', SBERP: 'Сбербанк-п', LKOH: 'ЛУКОЙЛ', GAZP: 'Газпром', YDEX: 'Яндекс', T: 'Т-Технологии',
        TATN: 'Татнефть', TATNP: 'Татнефть-п', OZON: 'Озон', GMKN: 'Норникель', NVTK: 'Новатэк', PLZL: 'Полюс',
        ROSN: 'Роснефть', CHMF: 'Северсталь', MOEX: 'Мосбиржа', X5: 'ИКС 5', HEAD: 'Хэдхантер', NLMK: 'НЛМК',
        VTBR: 'ВТБ', SNGS: 'Сургутнефтегаз', SNGSP: 'Сургутнефтегаз-п', RUAL: 'Русал', ALRS: 'Алроса', MAGN: 'ММК',
        PHOR: 'ФосАгро', MTSS: 'МТС', AFLT: 'Аэрофлот', IRAO: 'Интер РАО', PIKK: 'ПИК', VKCO: 'ВК', POSI: 'Позитив',
        SMLT: 'Самолёт', CBOM: 'МКБ', BSPB: 'БСП', TRNFP: 'Транснефть-п', RTKM: 'Ростелеком', UPRO: 'Юнипро',
        FLOT: 'Совкомфлот', HYDR: 'РусГидро', MSNG: 'Мосэнерго', AFKS: 'Система', ENPG: 'Эн+', SVCB: 'Совкомбанк',
        CNRU: 'Циан', LENT: 'Лента', MDMG: 'Мать и дитя', MTLR: 'Мечел', VSMO: 'ВСМПО-АВИСМА', FEES: 'Россети',
        DOMRF: 'ДОМ.РФ', RAGR: 'Русагро', ASTR: 'Астра', UGLD: 'ЮГК', SELG: 'Селигдар', LEAS: 'Европлан'
    };

    function homeOpen() {
        var p = document.getElementById('panel-home');
        return !!(p && p.classList.contains('active'));
    }
    function buildItems() {
        return weights.slice(0, SCENE_MAX).map(function (w) {
            var c = changes[w.tk];
            return { tk: w.tk, name: NAMES[w.tk] || w.tk, w: w.value, chg: c == null ? null : +c, price: +prices[w.tk] || 0 };
        });
    }
    function poster() { if (cover && wide.matches && !scene) cover.classList.add('is-poster'); }

    // Модули рельефа (~150 КБ gzip): не на телефоне, не в режиме экономии
    // трафика и не раньше, чем пришли данные биржи — без них рисовать нечего.
    function boot() {
        if (asked || !cover || !weights || !changes || !wide.matches || !homeOpen()) return;
        if (navigator.connection && navigator.connection.saveData) { poster(); return; }
        asked = true;
        var srcs = [];
        try { srcs = JSON.parse(document.getElementById('hlLazySrc').textContent).src; } catch (e) {}
        (function next(i) {
            if (i >= srcs.length) { run(); return; }
            var s = document.createElement('script');
            s.src = srcs[i];
            s.onload = function () { next(i + 1); };
            s.onerror = function () { asked = false; poster(); };   // следующий заход на Главную попробует снова
            document.head.appendChild(s);
        })(0);
    }
    function run() {
        if (!window.homeScene) { poster(); return; }
        // подписи рисуются на холсте, шрифт должен быть готов заранее
        var font = document.fonts && document.fonts.load
            ? document.fonts.load('500 40px Onest', 'Сбербанк +1') : Promise.resolve();
        Promise.race([font, new Promise(function (r) { setTimeout(r, 2500); })]).catch(function () {}).then(function () {
            var cv = document.getElementById('hlGl');
            items = buildItems();
            cv.hidden = false;
            try {
                scene = window.homeScene.start({
                    canvas: cv,
                    items: items,
                    calm: matchMedia('(prefers-reduced-motion: reduce)').matches,
                    active: function () { return wide.matches && homeOpen(); },
                    onPick: pick,
                    onLost: function () { scene = null; cover.classList.remove('is-gl'); poster(); }
                });
            } catch (e) {
                console.warn('[home-scene] без WebGL, показываем готовый кадр:', e && e.message);
                cv.hidden = true;
                poster();
                return;
            }
            cover.classList.add('is-gl');
            legend();
            if (own) scene.user(own);
        });
    }
    // «Высота блока показывает изменение» — правда, только когда изменения есть:
    // до открытия торгов биржа их не отдаёт и высота условная.
    function legend() {
        cover.classList.toggle('is-day', !!items && items.some(function (d) { return d.chg != null; }));
    }
    function pick(i, keep) {
        act = i === act && !keep ? -1 : i;
        if (scene) scene.pick(act);
        var d = items[act], hs = window.homeScene;
        document.getElementById('hlSr').textContent = !d ? '' :
            [d.name, d.price > 0 && hs.price(d.price), d.chg != null && hs.pct(d.chg)].filter(Boolean).join(', ');
    }
    // Зовёт первый модуль: бумаги вошедшего приподняты, остальные тише…
    window.hlSceneOwn = function (tickers) {
        var was = own ? Object.keys(own).join() : '', now = tickers ? Object.keys(tickers).join() : '';
        own = tickers;
        if (scene && was !== now) scene.user(own);
    };
    // …и на экране сменились блоки: подписи пересчитывают свободное место
    window.hlSceneTouch = function () { if (scene) scene.place(); };

    // ---------- данные ----------
    function load() {
        Promise.all([weights ? Promise.resolve(null) : jget(A_URL), jget(M_URL)])
            .then(function (res) {
                if (res[0]) {
                    var a = res[0].analytics, ti = a.columns.indexOf('ticker'), wi = a.columns.indexOf('weight');
                    weights = a.data.map(function (r) { return { tk: r[ti], value: +r[wi] || 0 }; })
                        .sort(function (x, y) { return y.value - x.value; });
                    if (!weights.length) weights = null;
                }
                var md = res[1].marketdata, si = md.columns.indexOf('SECID'),
                    ci = md.columns.indexOf('LASTTOPREVPRICE'), pi = md.columns.indexOf('LAST');
                var m = {};
                md.data.forEach(function (r) { m[r[si]] = r[ci]; prices[r[si]] = r[pi]; });
                changes = m;
                drawTiles();
                if (scene) { scene.data(buildItems()); legend(); } else boot();
            })
            .catch(function () { poster(); /* фон опционален */ });
    }

    load();
    // Долго нет ни данных, ни рельефа — не оставляем за входом пустоту
    setTimeout(poster, 5000);
    setInterval(function () {
        if (document.hidden) return;
        // живая карта видна и на заглушках: активная закрытая вкладка
        // или полноэкранная заглушка мобильной версии
        var gateVisible = !!document.querySelector('.tab-panel.active .gx-heat, #gxMobileCover .gx-heat');
        if (!(homeOpen() && wide.matches) && !gateVisible) return;
        load();
    }, 60000);

    var rsz = null;
    window.addEventListener('resize', function () {
        clearTimeout(rsz);
        rsz = setTimeout(function () { drawTiles(); boot(); }, 200);
    });

    (function hook() {
        var prev = window.switchTab;
        if (typeof prev !== 'function') { setTimeout(hook, 300); return; }
        window.switchTab = function (tab) {
            // Авто-тема по вкладке (Главная тёмная, остальные по выбору) — ДО
            // отрисовки, чтобы вкладка появлялась уже в своей теме.
            if (typeof window.applyAutoThemeForTab === 'function') window.applyAutoThemeForTab(tab);
            var r = prev.apply(this, arguments);
            if (tab === 'home') { if (scene) scene.place(); else boot(); }
            return r;
        };
    })();
})();
