// ===== «ПОРТФЕЛИ» · ТОРГОВЫЙ ТЕРМИНАЛ (модуль цепочки #pfLazySrc) =====
// Подвкладка «Торговля», этап 2: стакан + тикет заявки + «Мои заявки».
// Рендер зовёт pfxTradingHtml (portfolios-tabs.js) при подключении со
// scope='trade' и state='ok'; данные — T-Invest API через js/broker-api.js.
//
// Минимал-редизайн 2026-07-18: стакан «ось цены» (цена по центру, объёмы
// бидов влево, асков вправо), поиск свёрнут в лупу, лента сделок под
// шевроном; тикет — крупные цифры с референс-подписями («рынок», «доступно»)
// и суммой прямо в кнопке; «Мои заявки» — табы Активные/Стоп/История,
// заявка = две строки с тонкой цветной меткой. Счёт (имя + хвост id +
// песочница) виден в шапках тикета/заявок и в модалке подтверждения.
// Свои заявки видны и в САМОМ стакане (myOrdersByPx): на цене — пилюля с
// остатком лотов, вне глубины лестницы — полоска «выше/ниже стакана».
//
// СЛОТЫ БУМАГ (2026-07-18): терминал держит НЕСКОЛЬКО бумаг разом. Слот —
// это пара «стакан + тикет» с собственной бумагой; блоки конструктора
// зовутся trade:ob / trade:ob:2 / trade:ob:3 (и так же trade:ticket:N),
// номер слота = суффикс. Состояние слота живёт в SLOTS[n], общее по счёту
// (заявки, позиции, лимит частоты) — в T. Выбранные бумаги переживают
// перезагрузку страницы: bt_slots_v1 в localStorage (ЛОКАЛЬНО, не в облако —
// брокерское наружу не ходит). «Мои заявки» — один виджет на счёт: заявки
// приходят по всем бумагам сразу.
//
// Предохранители (мировая практика бирж, обсуждение 2026-07-17):
//   · каждая заявка — модалка подтверждения с полными деталями;
//   · сумма выше порога — подтверждение вводом суммы руками;
//   · idempotency: клиентский orderId (UUID) на попытку — двойной клик и
//     ретрай после таймаута не продублируют заявку;
//   · fat-finger: лимит-цена дальше 5% от середины стакана — жёлтый варн;
//   · velocity: больше 5 заявок за минуту — пауза (общая на счёт);
//   · вне торговой сессии — предупреждение в тикете;
//   · паник-кнопка «Отменить все заявки»;
//   · боевой контур (не песочница) — баннер до первого «понятно».
// Поллинг: стакан 2с (по каждому живому слоту), заявки 6с, позиции 15с,
// лента 4с только у РАЗВЁРНУТОЙ ленты — ТОЛЬКО на активной подвкладке и
// видимой вкладке браузера; таймеры гасятся при уходе (pftAfterRender).

(function () {
    'use strict';
    var PF = window.PF;
    var dq = PF.dq, esc = PF.esc, fmtRub = PF.fmtRub, jsArg = PF.jsArg, toast = PF.toast;

    var FF_DEV = 0.05;            // fat-finger: 5% от середины стакана
    var VEL_MAX = 5, VEL_WIN = 60000;   // velocity: 5 заявок в минуту
    var SUM_LIMIT_KEY = 'bt_sum_limit_v1';   // порог «подтвердить суммой», ₽
    // ставка комиссии, % от суммы сделки. Дефолт — тариф «Инвестор» Т-Инвестиций
    // (самый распространённый); у «Трейдера» 0,05 — правится прямо в тикете
    var FEE_KEY = 'bt_fee_pct_v1', FEE_DEF = 0.3;
    var LIVE_SEEN_KEY = 'bt_live_seen_v1';   // баннер боевого контура закрыт
    var SLOTS_KEY = 'bt_slots_v1';           // выбранные бумаги (переживают перезагрузку)
    var OB_DEPTH = 10;      // уровней на сторону в карточке натуральной высоты
    var OB_MAX = 20;        // ...и сколько просим у брокера: растянутой карточке есть что показать
    var OB_MIN = 1;         // самый тесный честный стакан: лучший бид, цена, лучший аск
    // ИНТЕРВАЛЫ ПОЛЛИНГА — одним конфигом (константы в startPolling разъезжались
    // с комментариями про «такты», которые молча ломались при смене цифры)
    var POLL_MS = {
        ob: 2000,       // стакан — самый частый: на нём считаются деньги
        tape: 4000,     // лента обезличенных сделок (только развёрнутая/фокус)
        orders: 6000,   // активные и стоп-заявки
        pos: 15000,     // позиции + лимиты + портфель (один такт на троих)
        status: 30000,  // статус торгов инструмента
        fresh: 1000     // такт свежести: без сети, только сверка часов
    };
    // СВЕЖЕСТЬ ДАННЫХ. fetch к брокеру идёт без таймаута (broker-api.js), то есть
    // зависший запрос не отклоняется НИКОГДА — по ошибкам обрыв не поймать вовсе.
    // Поэтому «живы ли цены» считается по времени последнего УСПЕШНОГО ответа
    // стакана: он самый частый и именно на нём считаются деньги.
    // Четыре пропущенных такта подряд: одиночный сетевой чих терминал
    // не глушит, а настоящий обрыв виден почти сразу.
    var LIVE_MS = POLL_MS.ob * 4;
    // ниже этой высоты карточка уходит в плотный режим (.btr-tight): цифры мельче,
    // воздух убран — иначе в ужатый блок не влезает даже кнопка тикета
    var TIGHT_H = 380;
    // потолок слотов НА ЭКРАНЕ: каждый живой стакан — свой запрос раз в 2с, а лимит
    // MarketData у брокера общий на токен; 4 бумаги = 120 запросов/мин с запасом.
    // Опрашиваются только слоты НА ЭКРАНЕ (liveSlots смотрит в DOM), поэтому с
    // приходом экранов («Торговля» держит их полосой внизу) лимит стал именно
    // экранным: бумаги соседнего экрана молчат, пока на него не переключились.
    var MAX_SLOTS_SCREEN = 4;
    // ...и сквозной потолок номеров на все экраны разом: состояние слота (SLOTS[n],
    // bt_slots_v1) общее по номеру, так что номера не должны кончиться на четвёртом
    var MAX_SLOTS = 16;
    // история сделок: окно и потолок строк. Месяц — компромисс между «вкладка
    // не пустует в тихую неделю» и «один запрос, а не окна по годам», как в
    // portfolios-broker-pf.js (там глубина 9 лет, но и синк там редкий)
    var HIST_DAYS = 30, HIST_MAX = 40;
    var HIST_TTL = 60000;   // повторный вход во вкладку не дёргает брокера заново
    // Срок жизни лимитной заявки. Раньше поле не передавалось вовсе, и заявка
    // жила «до отмены» — забытая лимитка могла сработать через неделю по цене,
    // которая давно не актуальна. Дефолт оставлен прежним (до отмены), чтобы
    // поведение у тех, кто ничего не трогает, не изменилось молча.
    var TIF_TABS = [['gtc', 'До отмены'], ['day', 'До конца дня'], ['fak', 'Снять остаток']];
    var TIF_API = {
        gtc: null,   // не передаём поле — прежнее поведение брокера по умолчанию
        day: 'TIME_IN_FORCE_DAY',
        fak: 'TIME_IN_FORCE_FILL_AND_KILL'
    };
    var TIF_NOTE = {
        gtc: 'Заявка стоит в стакане, пока её не исполнят или не снимут.',
        day: 'Неисполненный остаток снимется в конце торгового дня.',
        fak: 'Исполнится сразу, сколько получится, остаток снимется мгновенно.'
    };

    // ---------- состояние ----------
    // общее по СЧЁТУ (одно на терминал, от бумаги не зависит)
    var T = {
        orders: [], stops: [],        // активные заявки и стоп-заявки — по всем бумагам
        pos: { money: null, secs: {} },   // свободные ₽ и остатки бумаг (GetPositions)
        sent: [],                     // таймстемпы отправок (velocity — лимит счёта)
        otab: 'active',               // вкладка «Моих заявок»: active | stop | hist
        // история ИСПОЛНЕННЫХ сделок (GetOperations) — грузится по требованию,
        // не по таймеру: метод тяжёлый и лимитируется отдельно от MarketData
        hist: [], histTs: 0, histBusy: false, histErr: '', histJournal: false,
        // открытые позиции со средней ценой и P&L (GetPortfolio) — для виджета
        // «Позиции»; опрашивается, только пока виджет на экране
        port: { list: [], ts: 0 },
        // свежесть данных: с какого момента идёт поллинг (гвард ложной тревоги
        // при возврате на вкладку) и сказали ли уже про обрыв — см. freshTick
        pollSince: 0, linkWarned: false,
        // тихая протухлость (данные стоят при живом стакане): возраст снимка
        // заявок, был ли обрыв (второй шанс GetMaxLots) и что уже нарисовано
        ordTs: 0, ordErr: 0, wasStale: false, ageKey: '',
        acc: '',                      // чьи это данные: счёт, к которому относится всё выше
        obTimer: null, ordTimer: null, stTimer: null, tapeTimer: null, posTimer: null,
        freshTimer: null
    };
    // старше этого — считаем снимок заявок/позиций протухшим и говорим об этом
    var DATA_AGE_MS = 45000;
    // состояние ОДНОЙ бумаги (у каждого слота своё)
    function newSlot() {
        return {
            uid: null, meta: null,        // выбранный инструмент и его паспорт
            ob: null, status: null,       // стакан и статус торгов
            obTs: 0,                      // время последнего УСПЕШНОГО стакана (свежесть, см. LIVE_MS)
            obFail: 0, obErr: '',         // отказов подряд и причина последнего — в тултип метки связи
            linkKey: '',                  // что уже нарисовано про связь (freshTick не трогает DOM зря)
            depth: OB_DEPTH,              // уровней на сторону — по высоте карточки (fitOb)
            agg: 1,                       // склейка соседних цен: множитель шага инструмента
            side: 'buy', kind: 'limit', price: '', lots: 1,
            tif: 'gtc',                   // срок жизни лимитной заявки (см. TIF_TABS)
            stopKind: 'sl', stopPrice: '',// стоп-заявки: стоп-лосс/тейк-профит/стоп-лимит + цена активации
            stopLimit: '',                // цена ЛИМИТНОЙ заявки, выставляемой стоп-лимитом
            prot: false, protSl: '', protTp: '',   // брекет: защита позиции после исполнения
            pxSeed: true,                 // цены ещё не было: подставить рынок, когда он придёт (scnPxSeed)
            loading: false, back: null,   // паспорт новой бумаги ещё летит; back — откуда ушли
            tape: [],                     // лента обезличенных сделок
            search: [], searchQ: '',
            searchOpen: true,             // поиск виден, пока бумага не выбрана; дальше — лупой
            tapeOpen: false,              // лента сделок под шевроном, по умолчанию свёрнута
            orderId: null,                // idempotency-ключ текущего подтверждения
            orderFp: '',                  // параметры попытки, под которые выдан orderId
            gen: 0,                       // поколение бумаги: clearBook++, опоздавшие ответы отбрасываются
            metaStale: false,             // паспорт из localStorage — обновить с сервера
            max: null,                    // лимиты брокера (GetMaxLots): {buy, sell, ts}
            busy: false                   // идёт отправка заявки ИЗ ЭТОГО слота
        };
    }
    var SLOTS = {};
    function S(n) {
        n = slotNo(n);
        return SLOTS[n] || (SLOTS[n] = newSlot());
    }
    function slotNo(n) { n = Math.floor(+n || 1); return n >= 1 ? n : 1; }
    // id блоков конструктора: первый слот исторически без суффикса
    function obId(n) { return slotNo(n) === 1 ? 'trade:ob' : 'trade:ob:' + slotNo(n); }
    function tkId(n) { return slotNo(n) === 1 ? 'trade:ticket' : 'trade:ticket:' + slotNo(n); }
    // id элементов внутри карточки слота (btPrice_2 и т.д.)
    function eid(base, n) { return 'bt' + base + '_' + slotNo(n); }
    function dqs(base, n) { return dq(eid(base, n)); }

    // ---- слоты и ЭКРАНЫ ----
    // Экран «Торговли» — отдельная раскладка конструктора ('trading', 'trading:2'…,
    // см. pfxIsTradeTab в portfolios-dash.js), и слот принадлежит тому экрану, в
    // чьей раскладке лежат его блоки. Номера слотов при этом СКВОЗНЫЕ: состояние
    // SLOTS[n] общее, поэтому один и тот же номер на двух экранах показывал бы
    // одну бумагу дважды. Отсюда две разные выборки: slotNums — слоты ЭТОГО
    // экрана (рендер, пикер, «+»), slotNumsAll — занятые вообще (выдача номера).
    // Конфиг берём через dashCfgFor: у первого экрана записи в pf_dash_tabs_v1 может
    // не быть вовсе (его никто не правил), и «сырое» чтение показало бы пустую
    // раскладку — а его бумага тогда считалась бы бесхозной и всплыла бы на соседнем
    // экране. Рекурсии тут нет: dashCfgFor зовёт сид (а сид — nextFreeSlot) только
    // на НЕЗНАКОМОМ ключе, а tradeTabs перечисляет ровно уже существующие.
    function cfgSlots(cfg, out) {
        ((cfg && cfg.order) || []).forEach(function (id) {
            var m = /^trade:(?:ob|ticket)(?::(\d+))?$/.exec(id);
            if (m) out[slotNo(m[1] || 1)] = 1;
        });
        return out;
    }
    function tradeTabs() { return PF.pfxTradeTabs ? PF.pfxTradeTabs() : ['trading']; }
    function cfgOf(t) {
        if (t === PF.dashTab) return PF.dashCfg;
        try { return PF.dashCfgFor(t); } catch (e) { return null; }
    }
    // слоты, разложенные на ДРУГИХ экранах — на этом их показывать нельзя
    function slotsElsewhere() {
        var out = {};
        tradeTabs().forEach(function (t) { if (t !== PF.dashTab) cfgSlots(cfgOf(t), out); });
        return out;
    }
    // слоты ЭТОГО экрана: что записано в его раскладку + бесхозные бумаги
    // (раскладку почистили, а выбор бумаги остался в localStorage)
    function slotNums() {
        var set = cfgSlots(PF.dashCfg, {});
        var taken = slotsElsewhere();
        Object.keys(SLOTS).forEach(function (n) {
            if (SLOTS[n].uid && !taken[slotNo(n)]) set[slotNo(n)] = 1;
        });
        var out = Object.keys(set).map(Number).sort(function (a, b) { return a - b; });
        return out.length ? out : [1];   // терминал без единого слота не бывает
    }
    // все занятые номера — по всем экранам разом
    function slotNumsAll() {
        var set = {};
        tradeTabs().forEach(function (t) { cfgSlots(cfgOf(t), set); });
        Object.keys(SLOTS).forEach(function (n) { set[slotNo(n)] = 1; });
        return Object.keys(set).map(Number).sort(function (a, b) { return a - b; });
    }
    // какие слоты СЕЙЧАС на экране: только их и опрашиваем (скрытый блок молчит)
    function liveSlots() {
        // Сцена «Эволюции» рисует не карточки терминала, а один герой — но цена
        // ей нужна та же и берётся тем же стаканом, значит слот у неё живой.
        // Бумага на сцене одна: опрашивается только активный слот
        if (sceneLive()) {
            var one = sxSlot();
            return S(one).uid ? [one] : [];
        }
        var out = [], seen = {};
        var els = document.querySelectorAll('#panel-portfolios.active .btr-card[data-slot]');
        Array.prototype.forEach.call(els, function (el) {
            var n = slotNo(el.getAttribute('data-slot'));
            if (!seen[n]) { seen[n] = 1; out.push(n); }
        });
        return out;
    }
    function nextFreeSlot() {
        var used = slotNumsAll();
        for (var i = 1; i <= MAX_SLOTS; i++) if (used.indexOf(i) < 0) return i;
        return 0;
    }

    // ---------- персист выбранных бумаг ----------
    // Паспорт приходит из localStorage — значит, может быть подделан или протух:
    // приводим типы руками и не пускаем внутрь ничего сверх известных полей.
    // идентификаторы брокера — только буквы, цифры, дефис и подчёркивание:
    // «[object Object]» из битой записи не должен изображать figi
    function normId(v) {
        var s = String(v == null ? '' : v).slice(0, 64);
        return /^[A-Za-z0-9_-]*$/.test(s) ? s : '';
    }
    function normMeta(m) {
        if (!m || typeof m !== 'object') return null;
        var t = String(m.ticker || '').slice(0, 24);
        if (!t) return null;
        return {
            uid: normId(m.uid),
            ticker: t,
            name: String(m.name || '').slice(0, 160),
            figi: normId(m.figi),
            lot: Math.max(1, Math.floor(+m.lot || 1)),
            minInc: +m.minInc > 0 ? +m.minInc : 0.01,
            aci: +m.aci > 0 ? +m.aci : 0,
            nom: +m.nom > 0 ? +m.nom : 0,
            kind: String(m.kind || '').slice(0, 24)
        };
    }
    // ---- облигации: проценты от номинала ⇄ рубли (владелец 2026-07-23) ----
    // Брокер котирует облигации в ПРОЦЕНТАХ от номинала (ОФЗ: 60,4 = 604 ₽ при
    // номинале 1000). Сцена работает В РУБЛЯХ; конверсия строго на границах:
    // рыночные данные ×k при приёме (стакан, свечи, лента, стопы, minInc),
    // заявки ÷k при отправке. k = номинал/100 (ОФЗ — 10). У акций k = 1.
    function bondKOf(meta) {
        if (!meta || !/bond/i.test(String(meta.kind || ''))) return 1;
        var nom = +meta.nom > 0 ? +meta.nom : 1000;   // ОФЗ и почти весь корп — 1000
        return nom / 100;
    }
    function bondK(s) { return bondKOf(s && s.meta); }
    function bondKUid(uid) { return bondKOf(instrMem[uid]); }
    function saveSlots() {
        var out = {};
        Object.keys(SLOTS).forEach(function (n) {
            var s = SLOTS[n];
            if (!s.uid || !s.meta) return;
            out[n] = {
                uid: s.uid, meta: s.meta, side: s.side, kind: s.kind,
                price: String(s.price || '').slice(0, 24),
                stopKind: s.stopKind, stopPrice: String(s.stopPrice || '').slice(0, 24),
                stopLimit: String(s.stopLimit || '').slice(0, 24), tif: s.tif,
                prot: !!s.prot, protSl: String(s.protSl || '').slice(0, 24), protTp: String(s.protTp || '').slice(0, 24),
                agg: s.agg, lots: s.lots, tapeOpen: !!s.tapeOpen
            };
        });
        try { localStorage.setItem(SLOTS_KEY, JSON.stringify(out)); } catch (e) {}
    }
    var slotsLoaded = false;
    function loadSlots() {
        if (slotsLoaded) return;
        slotsLoaded = true;
        var o;
        try { o = JSON.parse(localStorage.getItem(SLOTS_KEY) || 'null'); } catch (e) { return; }
        if (!o || typeof o !== 'object') return;
        Object.keys(o).forEach(function (k) {
            // ключ — НОМЕР слота: без этой проверки битый ключ ('abc' → NaN → 1)
            // молча садился на первый слот и вытеснял настоящую бумагу
            if (!/^[1-9]\d*$/.test(k)) return;
            var n = slotNo(k), v = o[k];
            if (n > MAX_SLOTS || !v || typeof v !== 'object') return;
            var meta = normMeta(v.meta);
            var uid = normId(v.uid);
            if (!meta || !uid) return;
            var s = S(n);
            s.uid = uid;
            s.meta = meta;
            s.side = v.side === 'sell' ? 'sell' : 'buy';
            s.kind = ['limit', 'market', 'stop'].indexOf(v.kind) >= 0 ? v.kind : 'limit';
            s.stopKind = ['sl', 'tp', 'lim'].indexOf(v.stopKind) >= 0 ? v.stopKind : 'sl';
            // срок действия — только из известного списка: чужое значение уехало бы
            // в timeInForce и заявку отверг бы брокер
            s.tif = TIF_API.hasOwnProperty(v.tif) ? v.tif : 'gtc';
            s.price = numStr(v.price);
            s.stopPrice = numStr(v.stopPrice);
            s.stopLimit = numStr(v.stopLimit);
            s.prot = !!v.prot;
            s.protSl = numStr(v.protSl);
            s.protTp = numStr(v.protTp);
            s.agg = AGG_MULTS.indexOf(+v.agg) >= 0 ? +v.agg : 1;
            s.lots = Math.max(1, Math.floor(+v.lots || 1));
            s.tapeOpen = !!v.tapeOpen;
            s.searchOpen = false;      // бумага уже выбрана — поиск свёрнут в лупу
            s.metaStale = true;        // лотность/шаг могли смениться — обновим с сервера
            instrMem[s.uid] = meta;
        });
    }
    // в поле цены пускаем только число (из хранилища может прийти что угодно)
    function numStr(v) {
        var s = String(v == null ? '' : v).trim();
        return /^\d{0,12}(\.\d{0,6})?$/.test(s) ? s : '';
    }

    var instrMem = {};   // uid -> паспорт (lot, шаг цены, figi) на время сессии

    function A() { return window.brokerApi; }
    // СЧЁТ ТЕРМИНАЛА (владелец 2026-12-28: «непонятно, где происходит выбор портфеля»).
    // Подключение помнит основной счёт — им живут карточка в «Портфелях», виджеты и мастер
    // ребаланса. Терминал торгует со СВОЕГО: выбор лежит в conn.trade, а действует тот, что
    // в памяти вкладки. Иначе второе окно сайта сменило бы счёт под открытой заявкой в
    // первом. Весь терминал берёт счёт отсюда; основной нужен только pftPlaceOrders
    var tradeAcc = null;   // {key, id, name, type}; id '' — основной счёт подключения
    function conn() {
        var c = A() && A().getConn();
        if (!c) return c;
        var key = A().connKey(c), t = c.trade || {};
        if (!tradeAcc || tradeAcc.key !== key) {
            tradeAcc = { key: key, id: normId(t.id), name: String(t.name || 'Счёт').slice(0, 80), type: String(t.type || '') };
        }
        if (tradeAcc.id && tradeAcc.id !== c.accountId) {
            c.accountId = tradeAcc.id; c.accountName = tradeAcc.name; c.accountType = tradeAcc.type;
        }
        return c;
    }
    // Условие живёт в broker-api.js (canTrade): его спрашивает и «Рынок», где
    // ленивой цепочки «Портфелей» ещё нет. Здесь — только доступ к нему.
    function tradeReady() { return !!(A() && A().canTrade()); }
    function sumLimit() {
        var v = +localStorage.getItem(SUM_LIMIT_KEY);
        return v > 0 ? v : 100000;
    }
    // цену печатаем по шагу СВОЕЙ бумаги: у слотов он разный. Дешёвые ходят шагом
    // 0,00002: четырёх знаков им мало, и цена в поле показывала бы не то, что уйдёт
    function pxDec(s) {
        var st = (s && s.meta && s.meta.minInc) || 0.01;
        return st < 0.0001 ? 6 : (st < 0.01 ? 4 : 2);
    }
    function fmtPx(n, s) {
        var d = pxDec(s);
        return (+n || 0).toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
    }
    // хвост id счёта — маркировка «куда уходят заявки» в шапках и модалке
    function accTail() {
        var c = conn();
        return c && c.accountId ? String(c.accountId).slice(-4) : '';
    }

    // ---------- разметка ----------
    // баннер боевого контура (над сеткой конструктора и в fallback-раскладке)
    function bannerHtml() {
        var c = conn();
        var live = (c && !c.sandbox && !localStorage.getItem(LIVE_SEEN_KEY))
            ? '<div class="btr-live" id="btLive"><b>Боевой контур:</b> заявки уходят на настоящую биржу. ' +
              'Потренироваться без риска можно в песочнице (подключение брокера → песочница).' +
              '<button type="button" onclick="pftLiveOk()">Понятно</button></div>'
            : '';
        return acctBannerHtml() + live;
    }
    // ЧЕЙ ЭТО СЧЁТ. «Торговля» стоит в ряду подвкладок «Портфелей» рядом с
    // ручными портфелями, и легко решить, что сделки идут «в текущий портфель».
    // Это не так: терминал работает на БРОКЕРСКОМ счёте Т-Инвестиций, а портфели
    // слева — отдельный ручной учёт. Плашка говорит это прямо и постоянно (в
    // полноэкранном режиме то же самое несёт строка 44px, там баннер не нужен).
    function acctBannerHtml() {
        if (fsOn()) return '';
        var c = conn(); if (!c) return '';
        var tail = accTail() ? ' ····' + esc(accTail()) : '';
        return '<div class="btr-acctb">' +
            '<span class="btr-acctb-ic">' + IC_BROKER + '</span>' +
            '<span class="btr-acctb-t">Сделки идут на брокерский счёт <b>' +
                esc(c.accountName || 'Т-Инвестиции') + tail + '</b>' +
                (c.sandbox ? '<i class="btr-sand">песочница</i>' : '') + '</span>' +
            '<span class="btr-acctb-sub">Портфели слева — ваш ручной учёт, сюда сделки не попадают.</span>' +
        '</div>';
    }
    var IC_BROKER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18M4 21V10l8-5 8 5v11M9 21v-6h6v6"/></svg>';
    // карточки терминала — самостоятельные блоки дашборд-конструктора
    // (drag/resize/шестерёнка/корзина через .pfd-chrome, как у всех виджетов);
    // data-slot — якорь точечных перерисовок и опроса живых слотов
    function obCard(n) {
        n = slotNo(n);
        return '<div class="dash2-card pf-card2 btr-card btr-ob" data-slot="' + n + '">' + obCardHtml(n) + '</div>';
    }
    function ticketCard(n) {
        n = slotNo(n);
        return '<div class="dash2-card pf-card2 btr-card btr-ticket" data-slot="' + n + '">' + ticketHtml(n) + '</div>';
    }
    function ordersCard() { return '<div class="dash2-card pf-card2 btr-card btr-orders">' + ordersHtml() + '</div>'; }
    function posCard() { return '<div class="dash2-card pf-card2 btr-card btr-pos">' + posCardHtml() + '</div>'; }
    // fallback-раскладка (фиксированная сетка) — если конструктор недоступен;
    // основной путь рендерит карточки блоками через pfdBodyHtml (portfolios.js)
    function pftTerminalHtml() {
        loadSlots();
        var cards = slotNums().map(function (n) { return obCard(n) + ticketCard(n); }).join('');
        return '<div class="pfd-grid" id="pfdGrid"><div class="btr-wrap" style="grid-column: 1 / span 12">' +
            bannerHtml() +
            '<div class="btr-grid">' + cards + ordersCard() + '</div></div></div>';
    }

    var IC_LENS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>';
    var IC_CHEV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
    var IC_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
    var IC_PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
    var IC_STAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m12 3.6 2.6 5.3 5.8.85-4.2 4.1 1 5.75L12 16.9l-5.2 2.7 1-5.75-4.2-4.1 5.8-.85z"/></svg>';
    var IC_BELL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8.5a6 6 0 1 0-12 0c0 6-2.5 7.5-2.5 7.5h17S18 14.5 18 8.5"/><path d="M13.7 19.5a2 2 0 0 1-3.4 0"/></svg>';

    // ---------- избранные бумаги ----------
    // Тот же приём, что у ISIN-избранного облигаций (bnd_fav_v1): локальный
    // список, чтобы не искать один и тот же тикер каждый раз заново. Паспорт
    // храним целиком — тогда выбор из избранного не ждёт запроса к брокеру.
    var FAV_KEY = 'bt_fav_v1', FAV_MAX = 24;
    var FAVS = [];
    function loadFavs() {
        var o;
        try { o = JSON.parse(localStorage.getItem(FAV_KEY) || 'null'); } catch (e) { return; }
        if (!Array.isArray(o)) return;
        FAVS = o.map(normMeta).filter(Boolean).filter(function (m) { return m.uid; }).slice(0, FAV_MAX);
    }
    function saveFavs() {
        try { localStorage.setItem(FAV_KEY, JSON.stringify(FAVS.slice(0, FAV_MAX))); } catch (e) {}
    }
    function isFav(uid) { return !!uid && FAVS.some(function (m) { return m.uid === uid; }); }
    window.pftFavToggle = function (n) {
        var s = S(n);
        if (!s.uid || !s.meta) return;
        if (isFav(s.uid)) {
            FAVS = FAVS.filter(function (m) { return m.uid !== s.uid; });
            toast(s.meta.ticker + ' убран из избранного');
        } else {
            if (FAVS.length >= FAV_MAX) { toast('В избранном уже ' + FAV_MAX + ' бумаг — уберите лишние', true); return; }
            FAVS.unshift(normMeta(s.meta) || s.meta);
            toast(s.meta.ticker + ' в избранном');
        }
        saveFavs();
        repaintSlot(n);
    };
    // избранное показывается прямо в открытом поиске: пустое поле — не тупик,
    // а список того, чем торгуют чаще всего
    function favChips(n) {
        if (!FAVS.length) return '';
        return '<div class="btr-favs"><span class="btr-favs-k">Избранное</span>' +
            FAVS.map(function (m, i) {
                return '<button type="button" class="btr-fav" onclick="pftFavPick(' + n + ',' + i + ')">' +
                    esc(m.ticker) + '</button>';
            }).join('') + '</div>';
    }
    window.pftFavPick = function (n, i) {
        var m = FAVS[i];
        if (!m || !m.uid) return;
        var s = S(n);
        s.uid = m.uid; s.meta = m; clearBook(s); s.price = ''; s.tape = [];
        s.max = null; s.searchQ = ''; s.searchOpen = false; s.metaStale = true;
        instrMem[m.uid] = m;
        saveSlots(); repaintSlot(n); emitSlotChange(n);
        pollOb(); pollStatus(); pollTape(n); pollMaxLots(n);
    };

    // ---------- алерты по цене ----------
    // Смысл фичи — НЕ сидеть во вкладке. Но проверка идёт по тику стакана, то
    // есть работает, пока терминал открыт; обещать больше нельзя, и в модалке
    // это сказано прямо.
    var ALERT_KEY = 'bt_alerts_v1', ALERT_MAX = 20;
    var ALERTS = [];
    function loadAlerts() {
        var o;
        try { o = JSON.parse(localStorage.getItem(ALERT_KEY) || 'null'); } catch (e) { return; }
        if (!Array.isArray(o)) return;
        ALERTS = o.filter(function (a) {
            return a && typeof a === 'object' && normId(a.uid) && +a.px > 0 && (a.dir === 'up' || a.dir === 'down');
        }).slice(0, ALERT_MAX).map(function (a) {
            return { uid: normId(a.uid), ticker: String(a.ticker || '').slice(0, 24), px: +a.px, dir: a.dir };
        });
    }
    function saveAlerts() {
        try { localStorage.setItem(ALERT_KEY, JSON.stringify(ALERTS.slice(0, ALERT_MAX))); } catch (e) {}
    }
    function alertsFor(uid) { return ALERTS.filter(function (a) { return a.uid === uid; }); }
    // проверка на тике стакана: последняя цена пересекла порог — уведомляем и
    // ГАСИМ алерт (иначе он звенел бы каждые две секунды)
    // Ядро проверки принимает ЦЕНУ, а не слот: на экране её приносит стакан, а
    // в фоне — один общий GetLastPrices на все бумаги с алертами.
    function checkAlertsAt(uid, last) {
        if (!ALERTS.length || !uid || !(last > 0)) return;
        var hit = ALERTS.filter(function (a) {
            return a.uid === uid && (a.dir === 'up' ? last >= a.px : last <= a.px);
        });
        if (!hit.length) return;
        ALERTS = ALERTS.filter(function (a) { return hit.indexOf(a) < 0; });
        saveAlerts();
        var ms = { meta: instrMem[uid] || null };
        hit.forEach(function (a) {
            var txt = (a.ticker || '') + ' · цена ' + (a.dir === 'up' ? 'выше' : 'ниже') + ' ' +
                fmtPx(a.px, ms) + ' ₽ (сейчас ' + fmtPx(last, ms) + ')';
            announce('Сработал алерт', txt);
        });
    }
    function checkAlerts(s) {
        if (!s.uid || !s.ob) return;
        checkAlertsAt(s.uid, A().q2n(s.ob.lastPrice));
    }
    window.pftAlertDrop = function (i) {
        ALERTS.splice(i, 1); saveAlerts();
        closeModal('btConfirmOv');
        liveSlots().forEach(function (n) { var el = dqs('Instr', n); if (el && S(n).meta) el.innerHTML = instrHtml(S(n), n); });
    };
    // ---------- единый каркас модалок терминала ----------
    // Пять самодельных копий каркаса разошлись деталями, а паттерн
    // «old.remove()» не снимал document-keydown прежней копии — слушатели
    // копились и жевали Escape. Теперь: подложка, проявление через rAF,
    // Escape и клик мимо — в одном месте; замена старой копии честно
    // снимает её слушатель.
    var modalKeys = {};   // id оверлея -> его document-keydown
    function closeModal(id) {
        if (modalKeys[id]) { document.removeEventListener('keydown', modalKeys[id]); delete modalKeys[id]; }
        var old = dq(id); if (old) old.remove();
    }
    // opts: { id, className?, card (html .bk-card...), onClose? }
    // возвращает { el, close } — кнопки внутри карточки вешает вызывающий
    function openModal(opts) {
        closeModal(opts.id);
        var ov = document.createElement('div');
        ov.id = opts.id;
        // без класса семейства оверлей не попал бы ни под одно правило
        // позиционирования и лёг бы в поток (грабли броker.css:8)
        ov.className = opts.className || 'bk-ov';
        ov.innerHTML = '<div class="bk-back"></div>' + opts.card;
        document.body.appendChild(ov);
        requestAnimationFrame(function () { ov.classList.add('open'); });
        function close() {
            document.removeEventListener('keydown', onKey);
            delete modalKeys[opts.id];
            ov.remove();
            if (opts.onClose) opts.onClose();
        }
        function onKey(e) {
            if (e.key !== 'Escape') return;
            e.stopPropagation(); e.preventDefault();
            close();
        }
        document.addEventListener('keydown', onKey);
        modalKeys[opts.id] = onKey;
        ov.querySelector('.bk-back').addEventListener('click', close);
        return { el: ov, close: close };
    }
    window.pftAlertOpen = function (n) {
        var s = S(n);
        if (!s.meta) return;
        var last = s.ob ? A().q2n(s.ob.lastPrice) : 0;
        var mine = ALERTS.map(function (a, i) { return { a: a, i: i }; }).filter(function (x) { return x.a.uid === s.uid; });
        var m = openModal({ id: 'btConfirmOv', card: '<div class="bk-card bk-card-pin btr-cf" role="dialog" aria-modal="true">' +
            '<div class="bk-title">Алерт по цене · ' + esc(s.meta.ticker) + '</div>' +
            (last > 0 ? '<div class="bk-kv"><span>Сейчас</span><b class="bk-mono">' + fmtPx(last, s) + ' ₽</b></div>' : '') +
            '<div class="ph-field"><label class="ph-lab" for="btAlPx">Уведомить, когда цена дойдёт до</label>' +
            '<input class="ph-input" id="btAlPx" type="number" step="' + (s.meta.minInc || 0.01) + '" min="0" placeholder="0"></div>' +
            (mine.length
                ? '<div class="btr-allist">' + mine.map(function (x) {
                    return '<div class="btr-alrow"><span>' + (x.a.dir === 'up' ? 'выше' : 'ниже') + ' <b>' +
                        fmtPx(x.a.px, s) + ' ₽</b></span>' +
                        '<button type="button" onclick="pftAlertDrop(' + x.i + ')">убрать</button></div>';
                  }).join('') + '</div>'
                : '') +
            '<div class="btr-note">Направление определяется само: цена выше текущей — ждём роста, ниже — падения. Алерты проверяются, пока терминал открыт.</div>' +
            '<div class="bk-foot"><button type="button" class="bk-btn" id="btCfNo">Закрыть</button>' +
            '<button type="button" class="bk-btn bk-btn-pri" id="btCfYes">Поставить</button></div></div>' });
        var ov = m.el, closeCf = m.close;
        ov.querySelector('#btCfNo').addEventListener('click', closeCf);
        setTimeout(function () { var f = dq('btAlPx'); if (f) try { f.focus(); } catch (e) {} }, 30);
        ov.querySelector('#btCfYes').addEventListener('click', function () {
            var v = +((dq('btAlPx') || {}).value) || 0;
            if (!(v > 0)) { toast('Укажите цену алерта', true); return; }
            if (!(last > 0)) { toast('Текущая цена ещё не пришла — попробуйте через секунду', true); return; }
            if (Math.abs(v - last) < 1e-9) { toast('Эта цена уже достигнута', true); return; }
            if (ALERTS.length >= ALERT_MAX) { toast('Больше ' + ALERT_MAX + ' алертов терминал не держит', true); return; }
            ALERTS.push({ uid: s.uid, ticker: s.meta.ticker, px: v, dir: v > last ? 'up' : 'down' });
            saveAlerts();
            closeCf();
            toast('Алерт поставлен: ' + (v > last ? 'выше ' : 'ниже ') + fmtPx(v, s) + ' ₽');
            var el = dqs('Instr', n); if (el) el.innerHTML = instrHtml(s, n);
        });
    };

    // ---- свежесть данных: жива ли СВЯЗЬ ----
    // Статус сессии (statusDot ниже) и статус связи — РАЗНЫЕ факты, и путать их
    // опасно: при обрыве сети зелёная точка «торги идут» продолжала бы уверенно
    // светить над замершим стаканом, а по этой цене отправляется заявка.
    //   live — успешный ответ моложе LIVE_MS;
    //   wait — успеха ещё не было вовсе (первый заход, спящая вкладка проснулась);
    //   stale — успех был, но протух: цены на экране больше не цены рынка.
    // Возвращает и причину: у пустого catch её было негде взять.
    function linkState(s) {
        if (!s || !s.uid) return { state: 'live', ageMs: 0, msg: '' };
        if (!s.obTs) return { state: 'wait', ageMs: 0, msg: s.obErr || 'Ждём первые данные от брокера' };
        var age = Date.now() - s.obTs;
        if (age < LIVE_MS) return { state: 'live', ageMs: age, msg: '' };
        return { state: 'stale', ageMs: age, msg: s.obErr || 'Брокер перестал отвечать' };
    }
    // строка 44px полноэкранного режима возьмёт ТОТ ЖЕ факт, а не заведёт второй
    PF.pftLinkState = function (n) { return linkState(S(n)); };
    // Последняя цена и закрытие по бумаге — для шапки графика в фокусе. Берём из
    // УЖЕ опрашиваемого стакана: заводить графику свой запрос цены значило бы
    // дёргать брокера дважды за одним и тем же числом.
    PF.pftLastFor = function (uid) {
        if (!uid || !A()) return null;
        var q2n = A().q2n, out = null;
        slotNums().forEach(function (n) {
            var s = S(n);
            if (out || s.uid !== uid || !s.ob) return;
            var last = q2n(s.ob.lastPrice) || 0, close = q2n(s.ob.closePrice) || 0;
            if (last > 0) out = { last: last, close: close, minInc: (s.meta && s.meta.minInc) || 0.01 };
        });
        return out;
    };
    function ageTxt(ms) {
        var sec = Math.floor(ms / 1000);
        if (sec < 90) return sec + ' с';
        var m = Math.floor(sec / 60);
        return m < 60 ? m + ' мин' : Math.floor(m / 60) + ' ч';
    }
    // Метка связи МОЛЧИТ, пока всё живо: язык терминала — знак только на беду,
    // иначе ещё одна вечнозелёная лампочка, которую перестают замечать.
    function linkDot(s) {
        var l = linkState(s);
        if (l.state === 'live') return '';
        return '<span class="btr-link ' + l.state + '" title="' + esc(l.msg) + '"><i></i>' +
            (l.state === 'wait' ? 'ждём данные' : 'нет связи · ' + ageTxt(l.ageMs)) + '</span>';
    }
    // Смена бумаги: стакан прежней к делу больше не относится. Отметку свежести
    // обнуляем ВМЕСТЕ с ним, одним движением — иначе новая бумага стартует
    // «живой» с чужим временем последнего успеха, и кнопка разрешает заявку по
    // ещё пустому стакану (у рыночной заявки это цена вслепую).
    function clearBook(s) {
        s.ob = null; s.status = null;
        s.obTs = 0; s.obFail = 0; s.obErr = ''; s.linkKey = '';
        // поколение бумаги: каждый пуллер запоминает его при отправке запроса и
        // отбрасывает ответ, если бумага сменилась, пока запрос летел. Без этого
        // опоздавший ответ писал чужой стакан/ленту/лимиты, омолаживал obTs
        // (ломая гвард выше) и мог ложно сработать алертом по цене СТАРОЙ бумаги.
        s.gen = (s.gen || 0) + 1;
    }
    // Причина, по которой кнопку жать нельзя. Пусто — можно.
    // Блокируются ОБА вида заявок: у рыночной замершая цена бьёт по деньгам
    // прямо, а лимитную выставляют вслепую — не видно, что рынок ушёл.
    function submitBlock(s) {
        if (s.loading) return 'Ждём данные от брокера';   // см. loadInstrument
        var st = linkState(s).state;
        if (st === 'wait') return 'Ждём данные от брокера';
        if (st === 'stale') return 'Нет связи — цена устарела';
        return '';
    }

    // ---- карточка стакана ----
    // статус торгов — тихая точка с подписью (без пилюли)
    function statusDot(s) {
        if (!s.uid) return '';
        var st = s.status && s.status.tradingStatus;
        var open = st === 'SECURITY_TRADING_STATUS_NORMAL_TRADING';
        return '<span class="btr-st ' + (open ? 'ok' : 'off') + '"><i></i>' +
            (open ? 'торги идут' : 'сессия закрыта') + '</span>';
    }
    function instrHtml(s, n) {
        if (!s.meta) return '';
        var fav = isFav(s.uid);
        var al = alertsFor(s.uid).length;
        // звезда и колокольчик — тихие иконки в строке бумаги, а не ряд кнопок:
        // обе настройки редкие, а главное в карточке — лестница
        var tools = '<span class="btr-itools">' +
            '<button type="button" class="btr-itool' + (fav ? ' on' : '') + '" title="' +
                (fav ? 'Убрать из избранного' : 'В избранное') + '" aria-pressed="' + (fav ? 'true' : 'false') +
                '" onclick="pftFavToggle(' + n + ')">' + IC_STAR + '</button>' +
            '<button type="button" class="btr-itool' + (al ? ' on' : '') + '" title="Алерт по цене" ' +
                'onclick="pftAlertOpen(' + n + ')">' + IC_BELL + (al ? '<i>' + al + '</i>' : '') + '</button>' +
        '</span>';
        // метка связи — в СВОЁЙ обёртке с id: возраст данных тикает раз в секунду,
        // и обновлять её надо точечно, не перерисовывая строку бумаги целиком
        var link = '<span class="btr-linkw" id="' + eid('Link', n) + '">' + linkDot(s) + '</span>';
        return '<b>' + esc(s.meta.ticker) + '</b><span class="btr-iname">' + esc(s.meta.name) + '</span>' +
            link + statusDot(s) + tools;
    }
    // заголовок блока называет БУМАГУ: со вторым стаканом «Стакан» и «Стакан»
    // не различить, а карточки конструктора можно растащить по разным углам
    function slotTitle(base, n) {
        var s = S(n);
        return s.meta ? base + ' · ' + s.meta.ticker : (slotNums().length > 1 ? base + ' ' + n : base);
    }
    function obCardHtml(n) {
        n = slotNo(n);
        var s = S(n);
        // В ФОКУСЕ шапка панели несёт только шестерёнку (макет 01): поиск бумаги
        // уехал в строку 44px («Тикер или название» + «/»), вторая бумага — в
        // меню «Добавить виджет». Дублировать их в каждой карточке незачем.
        var fs = fsOn();
        var lens = fs ? '' :
            '<button type="button" class="btr-iconbtn' + (s.searchOpen ? ' on' : '') + '" id="' + eid('SearchTg', n) + '" ' +
            'title="Поиск бумаги" aria-label="Поиск бумаги" onclick="pftSearchToggle(' + n + ')">' + IC_LENS + '</button>';
        // «+» — быстрый путь ко второй бумаге, не заходя в «Добавить виджет»
        var add = (!fs && nextFreeSlot())
            ? '<button type="button" class="btr-iconbtn" title="Ещё одна бумага: стакан и заявка" ' +
              'aria-label="Добавить стакан по другой бумаге" onclick="pftAddSlot()">' + IC_PLUS + '</button>'
            : '';
        // кнопки конструктора — в потоке шапки ПЕРЕД лупой (PFD_OWN_CHROME, R9.2)
        var head = PF.pfCardHead('', slotTitle('Стакан', n), null, PF.pfdInChromeHtml(obId(n)) + add + lens);
        var search = '<div class="btr-search' + (s.searchOpen ? ' open' : '') + '" id="' + eid('SearchWrap', n) + '">' +
            '<input class="ph-input" id="' + eid('Search', n) + '" type="text" ' +
            'placeholder="Тикер или название — например, SBER" autocomplete="off" spellcheck="false" value="' + esc(s.searchQ) + '">' +
            '<div class="btr-search-drop" id="' + eid('SearchDrop', n) + '"></div>' + favChips(n) + '</div>';
        var title = s.meta ? '<div class="btr-instr" id="' + eid('Instr', n) + '">' + instrHtml(s, n) + '</div>' : '';
        // ЛЕНТА. В фокусе она ПОСТОЯННЫЙ блок у нижней кромки карточки (макет 01):
        // прижата margin-top:auto, заголовок капсом со счётчиком, шеврона нет —
        // сворачивать её тут нечем и незачем, места хватает. В дашборде остаётся
        // раскрывашкой: там карточка низкая и лента съела бы стакан.
        var tape = !s.uid ? ''
            : fs
            ? '<div class="btr-tape2">' +
                '<div class="btr-tape2-h"><span class="btr-tape2-l">Лента сделок</span>' +
                    '<span class="btr-tape2-c" id="' + eid('TapeCnt', n) + '">' + tapeCnt(s) + '</span></div>' +
                '<div class="btr-tape" id="' + eid('Tape', n) + '">' + tapeHtml(s) + '</div>' +
              '</div>'
            : '<div class="btr-fold' + (s.tapeOpen ? ' open' : '') + '" id="' + eid('TapeFold', n) + '">' +
                '<button type="button" class="btr-fold-btn" onclick="pftTapeToggle(' + n + ')">' +
                    '<span class="btr-fold-lab">Лента сделок</span>' +
                    '<span class="btr-fold-cnt" id="' + eid('TapeCnt', n) + '">' + tapeCnt(s) + '</span>' +
                    '<span class="btr-fold-ch">' + IC_CHEV + '</span>' +
                '</button>' +
                '<div class="btr-fold-body"><div class="btr-tape" id="' + eid('Tape', n) + '">' + tapeHtml(s) + '</div></div>' +
              '</div>';
        // .btr-obhost забирает всю свободную высоту карточки — по его боксу
        // считается глубина (fitOb), и замер не зависит от числа строк
        // гашение при рендере — той же меткой, что ставит freshTick: карточку
        // перерисовывают и во время обрыва (смена размера, конструктор)
        var stale = linkState(s).state !== 'live' ? ' btr-stale' : '';
        return head + search + title +
            '<div class="btr-obhost' + stale + '" id="' + eid('Ob', n) + '">' + obHtml(n) + '</div>' + tape;
    }
    function tapeCnt(s) { return s.tape.length ? s.tape.length + ' за 15 мин' : ''; }
    function tapeHtml(s) {
        // в фокусе лента постоянна — «раскройте ленту» там нечему предлагать
        if (!s.tapeOpen && !fsOn()) return '<div class="btr-tape-empty">Раскройте ленту — покажем сделки за последние 15 минут.</div>';
        if (!s.tape.length) return '<div class="btr-tape-empty">Сделок за последние минуты нет.</div>';
        var q2n = A().q2n;
        return s.tape.slice(0, 10).map(function (t) {
            var buy = t.direction === 'TRADE_DIRECTION_BUY';
            var tm = '';
            try { tm = new Date(t.time).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch (e) {}
            return '<div class="btr-tape-row"><i>' + tm + '</i>' +
                '<b class="' + (buy ? 'bid' : 'ask') + '">' + fmtPx(q2n(t.price), s) + '</b>' +
                '<span>' + (+t.quantity || 0).toLocaleString('ru-RU') + '</span></div>';
        }).join('');
    }
    // пустой стакан (закрытая сессия / неликвид) — не голый текст, а плашка со
    // статусом и последней/закрывающей ценой: пользователю есть на что смотреть
    var OB_EMPTY_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h8M4 12h13M4 17h6"/><circle cx="17" cy="8" r="3.2"/><path d="m19.4 10.4 2.1 2.1"/></svg>';
    function obEmptyHtml(s, q2n) {
        var lp = q2n(s.ob.lastPrice), cp = q2n(s.ob.closePrice);
        var closed = !!(s.status && s.status.tradingStatus &&
            s.status.tradingStatus !== 'SECURITY_TRADING_STATUS_NORMAL_TRADING');
        var px = (lp || cp)
            ? '<div class="btr-obempty-px">' +
                (lp ? '<div><span>Последняя</span><b>' + fmtPx(lp, s) + ' ₽</b></div>' : '') +
                (cp ? '<div><span>Закрытие</span><b>' + fmtPx(cp, s) + ' ₽</b></div>' : '') +
              '</div>' : '';
        return '<div class="btr-obempty">' +
            '<div class="btr-obempty-ic">' + OB_EMPTY_SVG + '</div>' +
            '<div class="btr-obempty-tt">' + (closed ? 'Сессия закрыта' : 'Заявок сейчас нет') + '</div>' +
            '<div class="btr-obempty-tx">' + (closed
                ? 'Стакан наполнится с открытием торгов. Лимитную заявку можно выставить заранее — она дождётся открытия.'
                : 'В стакане по этой бумаге сейчас нет активных заявок.') + '</div>' +
            px + '</div>';
    }

    // ---- свои заявки прямо в стакане ----
    // Своя лимитная заявка по бумаге СЛОТА отмечается на строке стакана: видно,
    // на какой цене она стоит и сколько лотов очереди — мои. Заявку вне глубины
    // стакана (далеко от рынка) строкой не покажешь — она уходит в отдельную
    // полоску над/под лестницей, иначе выставил и «потерял».
    // Ключ — цена в шагах инструмента: и стакан, и заявка приходят как units+nano,
    // сравнивать их напрямую нельзя (плавающая точка).
    function pxStep(s) { return (s.meta && s.meta.minInc) || 0.01; }
    function pxKey(p, s) { return String(Math.round(p / pxStep(s))); }
    // Цена заявки ЗА ШТУКУ. initialSecurityPrice приходит не всегда (у части
    // заявок брокер отдаёт 0 либо не отдаёт поле вовсе) — тогда считаем её из
    // суммы заявки: initialOrderPrice = цена × лотность × лоты. Без запасного
    // пути такая заявка молча пропадала из стакана: у брокера висит, а метки
    // нет — и это читалось как «во втором стакане заявка не показывается».
    function ordPx(o, s) {
        var q2n = A().q2n;
        var px = q2n(o.initialSecurityPrice);
        // облигации: цена заявки у брокера в процентах — наружу в рублях
        if (px > 0) return px * bondKOf(instrMem[o.instrumentUid] || (s && s.meta));
        var tot = q2n(o.initialOrderPrice) || q2n(o.totalOrderAmount);
        var req = +o.lotsRequested || 0;
        var lot = (s.meta && s.meta.lot) || 1;
        if (tot > 0 && req > 0) return tot / (req * lot);
        return q2n(o.averagePositionPrice) || 0;
    }
    // ---- свои заявки по цене ----
    // Лимитка СТОИТ В ОЧЕРЕДИ стакана, стоп ЖДЁТ АКТИВАЦИИ — это разные ответы
    // на «что здесь моего», поэтому считаем их врозь и метим разными знаками.
    // out.px — по цене в шагах инструмента; out.noPx — заявки, чью цену брокер
    // так и не дал: их всё равно показываем полоской, иначе «выставил и потерял».
    function myOrdersByPx(s) {
        var out = { px: {}, noPx: [] };
        if (!s.uid || !A()) return out;
        var figi = s.meta && s.meta.figi;
        function isMine(o) { return o.instrumentUid === s.uid || !!(figi && o.figi === figi); }
        function at(px) {
            var k = pxKey(px, s);
            return out.px[k] || (out.px[k] = { px: px, lots: 0, buy: 0, sell: 0, stopLots: 0, stopBuy: 0, stopSell: 0, tp: 0, sl: 0 });
        }
        T.orders.forEach(function (o) {
            if (!isMine(o)) return;
            if (o.orderType === 'ORDER_TYPE_MARKET') return;   // у рыночной цены в стакане нет
            // в очереди стоит только неисполненный остаток
            var left = Math.max(0, (+o.lotsRequested || 0) - (+o.lotsExecuted || 0));
            if (!left) return;
            var buy = o.direction === 'ORDER_DIRECTION_BUY';
            var px = ordPx(o, s);
            if (!(px > 0)) { out.noPx.push({ lots: left, buy: buy, stop: false }); return; }
            var e = at(px);
            e.lots += left;
            if (buy) e.buy += left; else e.sell += left;
        });
        T.stops.forEach(function (o) {
            if (!isMine(o)) return;
            var lots = Math.max(0, Math.floor(+o.lotsRequested || 0));
            if (!lots) return;
            var buy = o.direction === 'STOP_ORDER_DIRECTION_BUY';
            var tp = o.stopOrderType === 'STOP_ORDER_TYPE_TAKE_PROFIT';
            var px = A().q2n(o.stopPrice);
            if (!(px > 0)) { out.noPx.push({ lots: lots, buy: buy, stop: true, tp: tp }); return; }
            var e = at(px);
            e.stopLots += lots;
            if (buy) e.stopBuy += lots; else e.stopSell += lots;
            if (tp) e.tp += lots; else e.sl += lots;
        });
        return out;
    }
    function sideWord(buy, sell) {
        return (buy && sell) ? 'мои заявки' : buy ? 'моя покупка' : 'моя продажа';
    }
    function limTitle(m, s) {
        var side = (m.buy && m.sell) ? 'заявки' : (m.buy ? 'покупка' : 'продажа');
        return 'Ваша ' + side + ' · ' + m.lots + ' лот в очереди по ' + fmtPx(m.px, s) + ' ₽';
    }
    function stopTitle(m, s) {
        var both = m.tp && m.sl;
        return (both ? 'Ваши стоп-заявки' : 'Ваш ' + (m.tp ? 'тейк-профит' : 'стоп-лосс')) +
            ' · ' + m.stopLots + ' лот · активация по ' + fmtPx(m.px, s) + ' ₽';
    }
    // метки у центра оси: лимит — заливкой (уже в очереди), стоп — контуром
    // (цена ещё не наступила, в стакане этих лотов нет)
    function myMarks(m, s) {
        var h = '';
        if (m.lots) h += '<span class="btr-axmine" title="' + esc(limTitle(m, s)) + '">' + m.lots + '</span>';
        if (m.stopLots) h += '<span class="btr-axmine stop" title="' + esc(stopTitle(m, s)) + '">' + m.stopLots + '</span>';
        return h ? '<span class="btr-axmk">' + h + '</span>' : '';
    }
    // полоска «моя заявка вне лестницы»: цена далеко от рынка либо стакан пуст
    function myOutRow(m, where, s, n, stop) {
        var lots = stop ? m.stopLots : m.lots;
        var buy = stop ? m.stopBuy : m.buy, sell = stop ? m.stopSell : m.sell;
        var what = stop
            ? ((m.tp && m.sl) ? 'мои стопы' : m.tp ? 'мой тейк-профит' : 'мой стоп-лосс')
            : sideWord(buy, sell);
        return '<div class="btr-axout' + (stop ? ' stop' : '') + (where ? ' ' + where : '') + '" role="button" ' +
            'title="' + esc(stop ? stopTitle(m, s) : limTitle(m, s)) + '" onclick="pftPickPrice(' + n + ',\'' + jsArg(String(m.px)) + '\')">' +
            '<span class="btr-axout-d ' + (sell && !buy ? 'sell' : 'buy') + '"></span>' +
            '<b>' + fmtPx(m.px, s) + ' ₽</b>' +
            '<span>' + what + ' · ' + lots + ' лот</span>' +
            '<i>' + (stop ? 'активация' : where === 'up' ? 'выше стакана' : where === 'down' ? 'ниже стакана' : 'ждёт очереди') + '</i>' +
        '</div>';
    }
    // цену брокер не прислал — на ось заявку не поставить, но и потерять нельзя:
    // показываем без цены, чтобы «выставил и не вижу» не случалось вовсе
    function myNoPxRow(m) {
        var what = m.stop ? (m.tp ? 'мой тейк-профит' : 'мой стоп-лосс') : (m.buy ? 'моя покупка' : 'моя продажа');
        return '<div class="btr-axout nopx" title="Брокер не прислал цену этой заявки — она видна в карточке «Мои заявки»">' +
            '<span class="btr-axout-d ' + (m.buy ? 'buy' : 'sell') + '"></span>' +
            '<b>—</b><span>' + what + ' · ' + m.lots + ' лот</span>' +
            '<i>цена не пришла</i></div>';
    }
    function myOutList(mine, seen, hiPx, loPx, last, s, n) {
        var up = [], down = [];
        Object.keys(mine.px).forEach(function (k) {
            if (seen[k]) return;
            var m = mine.px[k];
            // между строками разреженного стакана — относим по последней цене
            var above = hiPx == null ? false : (m.px > hiPx || (m.px >= loPx && m.px > last));
            (above ? up : down).push(m);
        });
        // на одной цене могут стоять и лимитка, и стоп — тогда это две полоски:
        // очередь и активация живут по разным правилам, в одну строку не сводятся
        function rows(list, where) {
            list.sort(function (a, b) { return b.px - a.px; });
            return list.map(function (m) {
                return (m.lots ? myOutRow(m, where, s, n, false) : '') +
                       (m.stopLots ? myOutRow(m, where, s, n, true) : '');
            }).join('');
        }
        return {
            up: rows(up, hiPx == null ? '' : 'up'),
            down: rows(down, hiPx == null ? '' : 'down') + mine.noPx.map(myNoPxRow).join('')
        };
    }
    // Переключатель шага агрегации. Подписи — РЕЗУЛЬТИРУЮЩИЙ шаг в рублях, а не
    // множитель: «×10» ничего не говорит, «0,10 ₽» говорит всё. Тихая строка под
    // лестницей, а не ряд кнопок сверху: настройка редкая, стакан — главный.
    var AGG_MULTS = [1, 2, 5, 10, 25];
    function aggBar(n, s) {
        if (!s.meta) return '';
        var inc = s.meta.minInc || 0.01;
        var cur = Math.max(1, Math.floor(s.agg || 1));
        return '<div class="btr-agg"><span class="btr-agg-k">Шаг</span>' +
            AGG_MULTS.map(function (m) {
                return '<button type="button" class="btr-agg-b' + (m === cur ? ' on' : '') + '" ' +
                    'onclick="pftAgg(' + n + ',' + m + ')">' + fmtPx(inc * m, s) + '</button>';
            }).join('') + '</div>';
    }
    // стакан по оси цены: [объём спроса ←] цена [→ объём предложения];
    // клик по строке кладёт цену в активное ценовое поле тикета
    function obHtml(n) {
        n = slotNo(n);
        var s = S(n);
        if (!s.uid) return '<div class="pfal-empty">Найдите бумагу в поиске — стакан появится здесь. Подсказка: тикеры есть в виджете «Позиции у брокера».</div>';
        if (!s.ob) return '<div class="btr-obwait">Загружаем стакан…</div>';
        var q2n = A().q2n;
        // глубина — по высоте карточки: сколько уровней влезло вокруг центра оси
        var deep = s.depth || OB_DEPTH;
        // Агрегация по шагу цены: на бумаге с мелким шагом 20 уровней — узкая
        // полоска рынка. Склеиваем соседние цены в корзины и показываем ту же
        // высоту стакана, но заметно более широкий диапазон.
        // ВАЖНО: аск округляем ВВЕРХ, бид ВНИЗ. Округление «к ближайшему» сдвигало
        // бы уровень в сторону, выгодную глазу, — стакан обязан врать в свою пользу,
        // а не в пользу смотрящего.
        var mult = Math.max(1, Math.floor(s.agg || 1));
        var inc = (s.meta && s.meta.minInc) || 0.01;
        function levels(list, side) {
            var norm = (list || []).map(function (r) { return { px: q2n(r.price), q: +r.quantity || 0 }; });
            if (mult <= 1) return norm.slice(0, deep);
            var step = inc * mult, map = {}, order = [];
            norm.forEach(function (r) {
                var b = side === 'ask' ? Math.ceil(r.px / step) * step : Math.floor(r.px / step) * step;
                b = +b.toFixed(6);
                var k = Math.round(b / step);
                if (!map[k]) { map[k] = { px: b, q: 0, agg: true }; order.push(k); }
                map[k].q += r.q;
            });
            return order.map(function (k) { return map[k]; }).slice(0, deep);
        }
        var asks = levels(s.ob.asks, 'ask');
        var bids = levels(s.ob.bids, 'bid');
        var mine = myOrdersByPx(s), seen = {};
        // стакан пуст (закрытая сессия/неликвид) — заявка всё равно висит: показываем
        if (!asks.length && !bids.length) {
            var solo = myOutList(mine, seen, null, null, 0, s, n);
            return obEmptyHtml(s, q2n) + (solo.up + solo.down);
        }
        var maxQ = 1;
        asks.concat(bids).forEach(function (r) { maxQ = Math.max(maxQ, r.q); });
        // Накопленный объём: сколько лотов наберётся, если «съесть» стакан до
        // этого уровня включительно. Считается ОТ ЛУЧШЕЙ цены наружу, поэтому
        // итог у обеих сторон — полный объём своей половины стакана.
        var cumMax = 1;
        function withCum(list) {
            var acc = 0;
            list.forEach(function (r) { acc += r.q; r.cum = acc; });
            cumMax = Math.max(cumMax, acc);
            return list;
        }
        withCum(asks); withCum(bids);
        // best — лучшая цена (верх бидов / низ асков), примыкает к центру: акцент
        function row(r, side, best) {
            var p = r.px, q = r.q;
            var w = Math.max(4, Math.round(q / maxQ * 100));
            var cw = Math.max(2, Math.round((r.cum || q) / cumMax * 100));
            // своя заявка: в агрегированной строке — все, что попали в корзину
            var m = null;
            if (mult <= 1) {
                var k = pxKey(p, s);
                m = mine.px[k];
                if (m) seen[k] = 1;
            } else {
                var step = inc * mult;
                var lo = side === 'ask' ? p - step : p, hi = side === 'ask' ? p : p + step;
                Object.keys(mine.px).forEach(function (kk) {
                    var mm = mine.px[kk];
                    if (mm.px <= lo || mm.px > hi) return;
                    seen[kk] = 1;
                    if (!m) m = { px: p, lots: 0, stopLots: 0, buy: mm.buy, sell: mm.sell, sl: 0, tp: 0, stopBuy: 0, stopSell: 0 };
                    m.lots += mm.lots; m.stopLots += mm.stopLots;
                    m.sl += mm.sl; m.tp += mm.tp; m.stopBuy += mm.stopBuy; m.stopSell += mm.stopSell;
                });
            }
            // метка стоит у центра оси (рядом с ценой), где начинается полоса объёма
            var badge = m ? myMarks(m, s) : '';
            var half = '<span class="btr-axh"><u style="width:' + cw + '%"></u><i style="width:' + w + '%"></i>' +
                '<em>' + q.toLocaleString('ru-RU') + '</em>' + badge + '</span>';
            return '<div class="btr-axrow ' + side + (best ? ' best' : '') + (m ? ' mine' : '') + '" role="button" ' +
                'title="накоплено ' + (r.cum || q).toLocaleString('ru-RU') + ' лот" ' +
                'onclick="pftPickPrice(' + n + ',\'' + jsArg(String(p)) + '\')">' +
                (side === 'bid' ? half : '<span class="btr-axh"></span>') +
                '<b>' + fmtPx(p, s) + '</b>' +
                (side === 'ask' ? half : '<span class="btr-axh"></span>') +
            '</div>';
        }
        var bb = bids.length ? bids[0].px : 0, ba = asks.length ? asks[0].px : 0;
        // центр оси — последняя цена крупно (стрелка к закрытию) + спред,
        // между hairline-линиями; фокус, вокруг которого дышит стакан
        var last = q2n(s.ob.lastPrice) || ((bb && ba) ? (bb + ba) / 2 : 0);
        var close = q2n(s.ob.closePrice);
        var dir = (last && close) ? (last > close ? 'up' : last < close ? 'down' : '') : '';
        var mid = '<div class="btr-axmid ' + dir + '">' +
            (dir ? '<i class="ar">' + (dir === 'up' ? '▲' : '▼') + '</i>' : '') +
            '<b>' + fmtPx(last, s) + '</b><em>₽</em>' +
            ((bb && ba) ? '<span class="sp">спред <b>' + fmtPx(ba - bb, s) + '</b></span>' : '') +
        '</div>';
        var askArr = asks.slice().reverse();
        // строки собираем ДО myOutList: row() по ходу отмечает в seen цены,
        // на которых своя заявка уже показана внутри лестницы
        var askHtml = askArr.map(function (r, i) { return row(r, 'ask', i === askArr.length - 1); }).join('');
        var bidHtml = bids.map(function (r, i) { return row(r, 'bid', i === 0); }).join('');
        var hiPx = askArr.length ? askArr[0].px : bids[0].px;
        var loPx = bids.length ? bids[bids.length - 1].px : askArr[askArr.length - 1].px;
        var out = myOutList(mine, seen, hiPx, loPx, last, s, n);
        return '<div class="btr-ax">' +
            // «Покупка/Продажа» — как в стакане самих Т-Инвестиций; прежнее
            // «Предложение · лоты» клипалось в карточке обычной ширины
            '<div class="btr-ax-head"><span>Лоты · покупка</span><span>Цена</span><span>Продажа · лоты</span></div>' +
            out.up + askHtml + mid + bidHtml + out.down +
        '</div>' + aggBar(n, s);
    }

    // ---- карточка тикета ----
    // референс у цены: середина стакана — клик подставляет (по шагу)
    function pxRefBtn(n) {
        var s = S(n), m = midPrice(s);
        return m > 0
            ? '<button type="button" class="btr-ref" onclick="pftUseMarket(' + n + ')">рынок <b>' + fmtPx(m, s) + ' ₽</b></button>'
            : '';
    }
    // референс у лотов: «доступно» (покупка — от свободных денег,
    // продажа — остаток бумаги на счёте) — клик подставляет.
    // Истина — GetMaxLots: брокер знает про маржу, плечо, заблокированное под
    // уже выставленными заявками и лимиты по инструменту. Локальный расчёт
    // «свободные деньги ÷ цену» остаётся ЗАПАСНЫМ путём: он завышает лимит на
    // маржинальном счёте, но лучше приблизительной цифры, чем никакой (метод
    // может быть недоступен — см. maxLotsOff).
    function availLots(s) {
        if (!s.meta) return 0;
        if (s.max) return s.side === 'sell' ? s.max.sell : s.max.buy;
        var lot = s.meta.lot || 1;
        if (s.side === 'sell') {
            var units = T.pos.secs[s.uid];
            if (units == null && s.meta.figi) units = T.pos.secs[s.meta.figi];
            return units > 0 ? Math.floor(units / lot) : 0;
        }
        var price = estPrice(s) || midPrice(s);
        if (!(T.pos.money > 0) || !(price > 0)) return 0;
        return Math.floor(T.pos.money / (price * lot));
    }
    function lotsRefBtn(n) {
        var s = S(n);
        if (!s.meta) return '';
        if (s.side === 'sell') {
            var k = availLots(s);
            // 0 в позиции — тоже показываем: сразу видно, что продавать нечего.
            // Но только когда остаток ИЗВЕСТЕН: без ответа брокера «0 лот» — ложь
            var known = s.max || T.pos.secs[s.uid] != null || (s.meta.figi && T.pos.secs[s.meta.figi] != null);
            if (!known) return '';
            return '<button type="button" class="btr-ref" onclick="pftUseAvail(' + n + ')">в позиции <b>' + k + ' лот</b></button>';
        }
        var a = availLots(s);
        return a > 0 ? '<button type="button" class="btr-ref" onclick="pftUseAvail(' + n + ')">доступно <b>' + a.toLocaleString('ru-RU') + ' лот</b></button>' : '';
    }
    // Комиссия брокера. Точную ставку API не отдаёт (она в тарифе счёта), так
    // что это ПРИКИДКА по ставке, которую пользователь задаёт сам — но без неё
    // ИТОГО расходилось с выпиской на каждой сделке. Везде печатается со знаком
    // «≈», чтобы её не приняли за списанную сумму.
    function feePct() {
        var v;
        try { v = parseFloat(localStorage.getItem(FEE_KEY)); } catch (e) {}
        if (!isFinite(v) || v < 0) v = FEE_DEF;
        return Math.min(5, v);
    }
    function feeOf(sum) { return sum > 0 ? sum * feePct() / 100 : 0; }
    // сводка сделки над кнопкой: цена × штуки · комиссия · свободные деньги счёта
    function dealHtml(s) {
        if (!s.meta) return '';
        var shares = s.lots * (s.meta.lot || 1);
        var est = estPrice(s);
        var left = (est > 0 && shares > 0)
            ? '<span>' + fmtPx(est, s) + ' ₽ × ' + shares.toLocaleString('ru-RU') + ' шт</span>' : '<span></span>';
        var fee = feeOf(est * shares);
        var mid = fee > 0 ? '<span class="btr-deal-fee">комиссия ≈ <b>' + fmtRub(fee) + '</b></span>' : '';
        var right = T.pos.money != null
            ? '<span>свободно <b>' + fmtRub(T.pos.money) + '</b></span>' : '';
        return left + mid + right;
    }
    // чистый текст (без esc) — идёт и в textContent при точечном обновлении.
    // В ужатом тикете объём НЕ повторяем: он крупно стоит полем выше, а в кнопке
    // и так есть сумма — три экземпляра одного числа на карточку это перебор.
    function submitLbl(s) {
        return (s.side === 'buy' ? 'Купить ' : 'Продать ') + s.meta.ticker +
            (fsOn() ? '' : ' · ' + s.lots + ' лот');
    }
    // 1 лот · 2 лота · 5 лотов — иначе «максимум 34 лот» в референсе
    function lotsWord(k) {
        var a = Math.abs(k) % 100, b = a % 10;
        if (a > 10 && a < 20) return 'лотов';
        if (b > 1 && b < 5) return 'лота';
        return b === 1 ? 'лот' : 'лотов';
    }
    // пустая сумма (цена ещё не введена) → пустая строка: шов и цифра скрыты CSS-ом
    function submitSum(s) {
        var sum = estPrice(s) * s.lots * (s.meta.lot || 1);
        if (!(sum > 0)) return '';
        return (s.kind === 'limit' ? '' : '≈ ') + fmtRub(sum);
    }
    // ---- УЖАТЫЙ ТИКЕТ полноэкранного режима (макеты 01/02) ----
    // Девять групп обычного тикета в фокусе мешают: пока выставляешь заявку,
    // нужны цена, объём и кнопка, а всё остальное — справочно. Здесь пять групп:
    // цена (с типом заявки в строке лейбла и сроком тихой подписью), количество,
    // защита одной строкой, своя позиция одной строкой, кнопка.
    var KIND_NAMES = { limit: 'Лимитная', market: 'Рыночная', stop: 'Стоп' };
    function slimKindSel(n, s) {
        return '<select class="btr-slim-kind" aria-label="Тип заявки" onchange="pftKind(' + n + ', this.value)">' +
            ['limit', 'market', 'stop'].map(function (k) {
                return '<option value="' + k + '"' + (s.kind === k ? ' selected' : '') + '>' + KIND_NAMES[k] + '</option>';
            }).join('') + '</select>';
    }
    // «У вас 240 шт по 264,12 ₽ · +1 982 ₽» — позиция одной строкой вместо блока
    function slimHold(s) {
        var p = null;
        (T.port.list || []).forEach(function (x) { if (x.uid === s.uid) p = x; });
        if (!p || !(Math.abs(p.qty) > 0)) return '';
        var up = p.pnl >= 0;
        return '<div class="btr-slim-hold">У вас <b>' + Math.abs(p.qty).toLocaleString('ru-RU') + ' шт</b> по <b>' +
            fmtPx(p.avg, { meta: p.meta || null }) + ' ₽</b> · <b class="' + (up ? 'up' : 'dn') + '">' +
            (up ? '+' : '−') + fmtRub(Math.abs(p.pnl)) + '</b></div>';
    }
    function slimBody(n, s, inc, side, blk) {
        var lot = s.meta.lot || 1;
        var maxL = s.max ? (s.side === 'buy' ? s.max.buy : s.max.sell) : null;
        var maxRef = maxL != null ? '<span class="btr-slim-ref">максимум ' + maxL + ' ' + lotsWord(maxL) + '</span>' : '';
        // ЦЕНА. Тип заявки — в строке лейбла (был отдельный ряд табов),
        // срок — подписью под полем (был второй ряд табов).
        var priceRow;
        if (s.kind === 'market') {
            var m = midPrice(s);
            priceRow = '<div class="btr-slim-mkt">По лучшей цене стакана' +
                (m > 0 ? ' — сейчас ≈ ' + fmtPx(m, s) + ' ₽' : '') + '</div>';
        } else if (s.kind === 'stop') {
            priceRow = '<div class="btr-bigrow"><input class="btr-big" id="' + eid('Stop', n) + '" type="number" step="' + inc + '" ' +
                'min="0" placeholder="0" value="' + esc(s.stopPrice) + '"><span class="btr-big-suf">₽</span></div>' +
                (s.stopKind === 'lim'
                    ? '<div class="btr-bigrow"><input class="btr-big" id="' + eid('StopLim', n) + '" type="number" step="' + inc + '" ' +
                      'min="0" placeholder="0" value="' + esc(s.stopLimit) + '"><span class="btr-big-suf">₽ заявки</span></div>' : '');
        } else {
            priceRow = '<div class="btr-bigrow"><input class="btr-big" id="' + eid('Price', n) + '" type="number" step="' + inc + '" ' +
                'min="0" placeholder="0" value="' + esc(s.price) + '"><span class="btr-big-suf">₽</span></div>';
        }
        var tifSub = s.kind === 'limit'
            ? (s.tifOpen
                ? '<div class="btr-ttabs btr-slim-tif" id="' + eid('Tif', n) + '">' + TIF_TABS.map(function (it) {
                        return '<button type="button"' + (s.tif === it[0] ? ' class="active"' : '') +
                            ' onclick="pftTif(' + n + ',\'' + it[0] + '\')">' + it[1] + '</button>';
                  }).join('') + '</div>'
                : '<div class="btr-slim-sub">' + esc(TIF_TABS.filter(function (t) { return t[0] === s.tif; })[0][1]).toLowerCase() +
                  ' · <button type="button" class="btr-slim-edit" onclick="pftTifOpen(' + n + ')">изменить</button></div>')
            : '';
        var price = '<div class="btr-bf">' +
            '<div class="btr-bf-lab"><label for="' + eid(s.kind === 'stop' ? 'Stop' : 'Price', n) + '">' +
                (s.kind === 'stop' ? 'Стоп-цена' : 'Цена') + '</label>' + slimKindSel(n, s) +
                '<span id="' + eid('PxRef', n) + '">' + pxRefBtn(n) + '</span></div>' +
            priceRow + tifSub + '</div>';
        // КОЛИЧЕСТВО
        var shares = s.lots * lot;
        var qty = '<div class="btr-bf">' +
            '<div class="btr-bf-lab"><label for="' + eid('Lots', n) + '">Количество</label>' +
                '<span id="' + eid('LotsRef', n) + '">' + lotsRefBtn(n) + '</span>' + maxRef + '</div>' +
            '<div class="btr-bigrow"><input class="btr-big" id="' + eid('Lots', n) + '" type="number" step="1" min="1" value="' + s.lots + '">' +
                '<span class="btr-big-suf">лотов</span></div>' +
            '<div class="btr-slim-sub" id="' + eid('Shares', n) + '">= ' + shares.toLocaleString('ru-RU') +
                ' штук · шаг цены ' + fmtPx(inc, s) + ' ₽</div></div>';
        // ЗАЩИТА — одной строкой. Поля раскрываются, только когда её включили.
        var prot = '';
        if (s.kind !== 'stop') {
            prot = '<div class="btr-slim-opt' + (s.prot ? ' on' : '') + '">' +
                '<button type="button" onclick="pftProt(' + n + ')" aria-pressed="' + (s.prot ? 'true' : 'false') + '">' +
                    '<span class="btr-prot-box">' + (s.prot ? IC_CHECK : '') + '</span>' +
                    '<span class="btr-slim-opt-l">Защита позиции</span>' +
                    '<span class="btr-slim-opt-v">' + (s.prot ? 'вкл' : 'выкл') + '</span></button>' +
                (s.prot ? protFieldsHtml(n, s, inc) : '') +
            '</div>';
        }
        // Предупреждения ОСТАЮТСЯ: в макете их не видно, потому что там всё в
        // порядке. Это предохранители (цена далеко от рынка, сессия закрыта,
        // частота) — убирать их ради компактности нельзя.
        var est = estPrice(s) * shares;
        var fee = feeOf(est);
        return '<div class="btr-tk-body btr-slim">' + side + price + qty + prot + slimHold(s) +
            '<div class="btr-warns" id="' + eid('Warns', n) + '">' + warnsHtml(s) + '</div>' +
            '</div>' +
            '<div class="btr-tk-foot">' +
                '<button type="button" class="btr-submit ' + s.side + (blk ? ' blocked' : '') + '" id="' + eid('Submit', n) + '"' +
                    (blk ? ' disabled title="' + esc(linkState(s).msg) + '"' : '') + ' onclick="pftAsk(' + n + ')">' +
                    '<span class="btr-sb-l">' + esc(blk || submitLbl(s)) + '</span>' +
                    '<span class="btr-sb-s">' + (blk ? '' : submitSum(s)) + '</span></button>' +
                // Настройки порога и комиссии остались в обычном тикете: здесь они
                // фразой, потому что правят их раз в жизни, а место дорого.
                '<div class="btr-slim-note">' + (fee > 0 ? 'включая комиссию ' + fmtRub(fee) + ' · ' : '') +
                'подтверждение вводом суммы от ' + fmtRub(sumLimit()) + '</div>' +
            '</div>';
    }
    window.pftTifOpen = function (n) {
        S(n).tifOpen = true;
        repaintSlot(slotNo(n));
    };

    function ticketHtml(n) {
        n = slotNo(n);
        var s = S(n);
        var c = conn();
        // порядок в шапке: сперва СЧЁТ (куда уйдёт заявка), потом бумага с лотностью
        // (просьба 2026-07-18) — сам тикер вынесен в заголовок карточки
        var note = '<div class="btr-hd-note">' + accNoteHtml() +
            (s.meta ? '<span class="btr-hd-ins">' + esc(s.meta.ticker) + ' · лот ' + (s.meta.lot || 1) + '</span>' : '') +
        '</div>';
        var head = PF.pfCardHead('', slotTitle('Заявка', n), null, PF.pfdInChromeHtml(tkId(n)) + note);
        if (!s.meta) return head + '<div class="pfal-empty">Тикет откроется после выбора бумаги в стакане.</div>';
        var inc = s.meta.minInc || 0.01;
        var stepHint = '<i> · шаг ' + fmtPx(inc, s) + '</i>';
        var side = '<div class="btr-side" id="' + eid('Side', n) + '">' +
            '<button type="button" class="btr-side-b buy' + (s.side === 'buy' ? ' active' : '') + '" onclick="pftSide(' + n + ',\'buy\')">Купить</button>' +
            '<button type="button" class="btr-side-b sell' + (s.side === 'sell' ? ' active' : '') + '" onclick="pftSide(' + n + ',\'sell\')">Продать</button></div>';
        var tabs = function (id, items, cur, fn) {
            return '<div class="btr-ttabs" id="' + id + '">' + items.map(function (it) {
                return '<button type="button"' + (cur === it[0] ? ' class="active"' : '') + ' onclick="' + fn + '(' + n + ',\'' + it[0] + '\')">' + it[1] + '</button>';
            }).join('') + '</div>';
        };
        var kind = tabs(eid('Kind', n), [['limit', 'Лимитная'], ['market', 'Рыночная'], ['stop', 'Стоп']], s.kind, 'pftKind');
        var kindFields;
        if (s.kind === 'limit') {
            kindFields = '<div class="btr-bf"><div class="btr-bf-lab">' +
                '<label for="' + eid('Price', n) + '">Цена' + stepHint + '</label>' +
                '<span id="' + eid('PxRef', n) + '">' + pxRefBtn(n) + '</span></div>' +
                '<div class="btr-bigrow"><input class="btr-big" id="' + eid('Price', n) + '" type="number" step="' + inc + '" min="0" ' +
                'placeholder="0" value="' + esc(s.price) + '"><span class="btr-big-suf">₽</span></div></div>' +
                // срок действия: до этого заявка молча жила «до отмены» — то есть
                // забытая лимитка ждала неделями. Тот же компонент табов
                tabs(eid('Tif', n), TIF_TABS, s.tif, 'pftTif') +
                '<div class="btr-note">' + TIF_NOTE[s.tif] + '</div>';
        } else if (s.kind === 'stop') {
            var lim = s.stopKind === 'lim';
            kindFields = tabs(eid('StopKind', n), [['sl', 'Стоп-лосс'], ['tp', 'Тейк-профит'], ['lim', 'Стоп-лимит']], s.stopKind, 'pftStopKind') +
                '<div class="btr-bf"><div class="btr-bf-lab">' +
                '<label for="' + eid('Stop', n) + '">Стоп-цена' + stepHint + '</label>' +
                '<span id="' + eid('PxRef', n) + '">' + pxRefBtn(n) + '</span></div>' +
                '<div class="btr-bigrow"><input class="btr-big" id="' + eid('Stop', n) + '" type="number" step="' + inc + '" min="0" ' +
                'placeholder="0" value="' + esc(s.stopPrice) + '"><span class="btr-big-suf">₽</span></div>' +
                (lim ? '' : '<div class="btr-note">При достижении стоп-цены уйдёт РЫНОЧНАЯ заявка: на неликвиде цена исполнения может заметно отличаться. Действует до отмены.</div>') +
                '</div>' +
                // стоп-лимит: по достижении стопа выставляется ЛИМИТНАЯ заявка —
                // защита от проскальзывания ценой того, что она может не исполниться
                (lim
                    ? '<div class="btr-bf"><div class="btr-bf-lab">' +
                        '<label for="' + eid('StopLim', n) + '">Цена заявки' + stepHint + '</label></div>' +
                        '<div class="btr-bigrow"><input class="btr-big" id="' + eid('StopLim', n) + '" type="number" step="' + inc + '" min="0" ' +
                        'placeholder="0" value="' + esc(s.stopLimit) + '"><span class="btr-big-suf">₽</span></div>' +
                        '<div class="btr-note">По стоп-цене выставится лимитная заявка по этой цене. Проскальзывания не будет, но при быстром движении рынка заявка может не исполниться. Действует до отмены.</div></div>'
                    : '');
        } else {
            var m = midPrice(s);
            kindFields = '<div class="btr-note">Исполнится по лучшей цене стакана' +
                (m > 0 ? ' — сейчас ≈ ' + fmtPx(m, s) + ' ₽' : '') + '. Итог зависит от рынка.</div>';
        }
        // Брекет: стоп и тейк ставятся ПОСЛЕ исполнения основной заявки (родного
        // OCO у брокера нет — связку ведёт терминал, см. BRACKETS). Для стоповой
        // заявки защита бессмысленна: она сама и есть защита.
        var prot = '';
        if (s.kind !== 'stop') {
            prot = '<div class="btr-prot' + (s.prot ? ' on' : '') + '">' +
                '<button type="button" class="btr-prot-tg" onclick="pftProt(' + n + ')" aria-pressed="' + (s.prot ? 'true' : 'false') + '">' +
                    '<span class="btr-prot-box">' + (s.prot ? IC_CHECK : '') + '</span>' +
                    '<span class="btr-prot-lab">Защита позиции</span>' +
                    '<span class="btr-prot-hint">стоп и тейк после исполнения</span>' +
                '</button>' +
                (s.prot
                    ? protFieldsHtml(n, s, inc) +
                      '<div class="btr-note">Обе заявки уйдут, как только исполнится основная. Когда сработает одна, терминал снимет вторую — пока вкладка открыта. Достаточно заполнить любое одно поле.</div>'
                    : '') +
            '</div>';
        }
        var shares = s.lots * (s.meta.lot || 1);
        var lotsField = '<div class="btr-bf"><div class="btr-bf-lab">' +
            '<label for="' + eid('Lots', n) + '">Лоты<i> · 1 лот = ' + (s.meta.lot || 1) + ' шт</i></label>' +
            '<span id="' + eid('LotsRef', n) + '">' + lotsRefBtn(n) + '</span></div>' +
            '<div class="btr-bigrow"><input class="btr-big" id="' + eid('Lots', n) + '" type="number" step="1" min="1" value="' + s.lots + '">' +
            '<span class="btr-big-suf" id="' + eid('Shares', n) + '">· ' + shares.toLocaleString('ru-RU') + ' шт</span></div></div>';
        var blk = submitBlock(s);   // связь оборвалась — кнопка не нажимается
        // В полноэкранном режиме тикет ужат с девяти групп до пяти (макет 01/02):
        // тип заявки уехал в строку лейбла цены, срок — тихой подписью, защита —
        // одной строкой, разбивка суммы осталась только в подтверждении. Поля и
        // их id те же самые, поэтому обработчики (wireSlot) и точечные
        // перерисовки (repaintTicketBits) работают на обоих вариантах.
        if (fsOn()) return head + slimBody(n, s, inc, side, blk);
        // Тикет делится на ПОЛЯ и ПОДВАЛ: карточку могут ужать, а обрезать в
        // тикете можно что угодно, кроме кнопки. Поля скроллятся, подвал прибит
        // ко дну (CSS .pfd-hset .btr-ticket) — действие всегда на виду.
        return head +
            '<div class="btr-tk-body">' +
                side + kind + kindFields + lotsField + prot +
                '<div class="btr-deal" id="' + eid('Deal', n) + '">' + dealHtml(s) + '</div>' +
                '<div class="btr-warns" id="' + eid('Warns', n) + '">' + warnsHtml(s) + '</div>' +
            '</div>' +
            '<div class="btr-tk-foot">' +
                // рендер во время обрыва обязан отдать кнопку УЖЕ заблокированной:
                // repaintTicketBits придёт только следующим тактом
                '<button type="button" class="btr-submit ' + s.side + (blk ? ' blocked' : '') + '" id="' + eid('Submit', n) + '"' +
                    (blk ? ' disabled title="' + esc(linkState(s).msg) + '"' : '') + ' onclick="pftAsk(' + n + ')">' +
                    '<span class="btr-sb-l">' + esc(blk || submitLbl(s)) + '</span>' +
                    '<span class="btr-sb-s">' + (blk ? '' : submitSum(s)) + '</span></button>' +
                '<div class="btr-subnote">' + IC_SHIELD + '<span>Подтверждение вводом суммы от</span>' +
                '<input id="' + eid('SumLimit', n) + '" type="number" min="1000" step="1000" value="' + sumLimit() + '"><span>₽</span>' +
                '<span class="btr-subnote-sep">·</span><span>комиссия</span>' +
                '<input id="' + eid('Fee', n) + '" type="number" min="0" max="5" step="0.01" value="' + feePct() + '"><span>%</span></div>' +
            '</div>';
    }
    var IC_SHIELD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5 4.5 5.5v6c0 4.6 3.2 8.1 7.5 9.5 4.3-1.4 7.5-4.9 7.5-9.5v-6z"/></svg>';
    function estPrice(s) {
        var q2n = A().q2n;
        if (s.kind === 'limit') return +s.price || 0;
        // у стоп-лимита деньги считаются по цене ВЫСТАВЛЯЕМОЙ заявки, а не по
        // цене активации: по стоп-цене сделки не будет вовсе
        if (s.kind === 'stop') return s.stopKind === 'lim' ? (+s.stopLimit || 0) : (+s.stopPrice || 0);
        if (!s.ob) return 0;
        var best = s.side === 'buy' ? (s.ob.asks || [])[0] : (s.ob.bids || [])[0];
        return best ? q2n(best.price) : 0;
    }
    function midPrice(s) {
        if (!s.ob) return 0;
        var q2n = A().q2n;
        var b = (s.ob.bids || [])[0], a = (s.ob.asks || [])[0];
        if (b && a) return (q2n(b.price) + q2n(a.price)) / 2;
        return q2n((b || a || {}).price);
    }
    function warnsHtml(s) {
        var out = [];
        var st = s.status && s.status.tradingStatus;
        if (s.uid && st && st !== 'SECURITY_TRADING_STATUS_NORMAL_TRADING') {
            out.push('Торговая сессия закрыта: заявка будет ждать открытия, цена исполнения может отличаться.');
        }
        // fat-finger только для лимитных: стоп-цена по смыслу стоит поодаль от рынка
        if (s.kind === 'limit' && +s.price > 0) {
            var mid = midPrice(s);
            if (mid > 0 && Math.abs(+s.price - mid) / mid > FF_DEV) {
                out.push('Цена дальше 5% от рынка (' + fmtPx(mid, s) + ' сейчас) — проверьте, нет ли опечатки.');
            }
        }
        var vel = velLeft();
        if (vel > 0) out.push('Слишком часто: ' + VEL_MAX + ' заявок за минуту уже отправлено — пауза ' + Math.ceil(vel / 1000) + ' с.');
        return out.map(function (w) { return '<div class="btr-warn">' + w + '</div>'; }).join('');
    }
    function velLeft() {
        var now = Date.now();
        T.sent = T.sent.filter(function (t) { return now - t < VEL_WIN; });
        if (T.sent.length < VEL_MAX) return 0;
        return VEL_WIN - (now - T.sent[0]);
    }
    // velocity-гвард перед отправкой: один текст на все три пути
    // (тикет, перенос цены, «Просто») — копии уже начинали расходиться
    function velBlock() {
        var vel = velLeft();
        if (!(vel > 0)) return false;
        toast('Пауза после ' + VEL_MAX + ' заявок подряд — ещё ' + Math.ceil(vel / 1000) + ' с', true);
        return true;
    }
    // поля «Защиты позиции» — одни на оба тикета (обычный и слим): копии
    // одинаковые, но правка одной молча пропускала бы вторую
    function protFieldsHtml(n, s, inc) {
        return '<div class="btr-prot-fields">' +
            '<label class="btr-prot-f"><span>Стоп-лосс</span><span class="btr-prot-f-row">' +
            '<input id="' + eid('ProtSl', n) + '" type="number" step="' + inc + '" min="0" placeholder="0" value="' + esc(s.protSl) + '"><i>₽</i></span></label>' +
            '<label class="btr-prot-f"><span>Тейк-профит</span><span class="btr-prot-f-row">' +
            '<input id="' + eid('ProtTp', n) + '" type="number" step="' + inc + '" min="0" placeholder="0" value="' + esc(s.protTp) + '"><i>₽</i></span></label>' +
          '</div>';
    }
    // плашка счёта в шапке виджета (тикет, «Мои заявки», «Позиции») — одна на всех
    function accNoteHtml() {
        var c = conn();
        if (!c) return '';
        return '<span class="btr-hd-acc">' + esc(c.accountName || 'Счёт') +
            (accTail() ? ' <b>····' + accTail() + '</b>' : '') +
            (c.sandbox ? '<i class="btr-sand">песочница</i>' : '') + '</span>';
    }

    // ---- карточка заявок: табы Активные / Стоп / История ----
    // Виджет ОДИН на счёт: заявки приходят по всем бумагам сразу, дробить их по
    // слотам нечестно — часть заявок оказалась бы не видна ни в одном стакане.
    function ordTime(iso) {
        try { return new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); }
        catch (e) { return ''; }
    }
    // цена заявки печатается по шагу ЕЁ бумаги (у слотов он разный)
    function metaSlot(uid) {
        var m = instrMem[uid];
        return { meta: m || null };
    }
    // ---- ЗАЯВКИ ТАБЛИЦЕЙ (док полноэкранного режима, макет 01) ----
    // В дашборде заявка — две строки: карточка узкая, в ряд не помещается. В
    // доке ширина во весь экран, и таблица читается быстрее: глаз идёт по
    // колонке, а не собирает поля заново в каждой строке.
    var ORD_COLS = ['время', 'бумага', 'сторона', 'исполнение', 'лоты', 'цена', 'статус', ''];
    function ordHeadHtml() {
        return '<div class="btr-orh">' + ORD_COLS.map(function (c, i) {
            return '<span' + (i >= 4 && i <= 6 ? ' class="r"' : '') + '>' + c + '</span>';
        }).join('') + '</div>';
    }
    function ordTableRow(o) {
        var ins = instrMem[o.instrumentUid] || {};
        var buy = o.direction === 'ORDER_DIRECTION_BUY';
        var price = ordPx(o, metaSlot(o.instrumentUid));
        var req = +o.lotsRequested || 0, exec = +o.lotsExecuted || 0;
        var pct = req ? Math.round(exec / req * 100) : 0;
        var part = exec > 0;
        var canMove = o.orderType !== 'ORDER_TYPE_MARKET' && price > 0;
        var pxTxt = price > 0 ? fmtPx(price, metaSlot(o.instrumentUid)) : '—';
        return '<div class="btr-orr">' +
            '<span class="mut">' + (o.orderDate ? ordTime(o.orderDate) : '—') + '</span>' +
            '<span>' + esc(ins.ticker || (o.figi || '').slice(0, 8)) + '</span>' +
            '<span class="' + (buy ? 'buy' : 'sell') + '">' + (buy ? 'Купить' : 'Продать') + '</span>' +
            '<span>' + (part
                ? '<span class="btr-prog" title="исполнено ' + pct + '%"><i style="width:' + pct + '%"></i></span>'
                : '<span class="mut">—</span>') + '</span>' +
            '<span class="r">' + (part ? exec + ' / ' + req : req) + '</span>' +
            '<span class="r">' + (canMove
                ? '<button type="button" class="btr-ord-move" title="Перенести цену заявки" ' +
                  'onclick="pftMove(\'' + jsArg(o.orderId) + '\')">' + pxTxt + '</button>'
                : pxTxt) + '</span>' +
            '<span class="r nm">' + (part ? 'частично' : 'активна') + '</span>' +
            '<button type="button" class="btr-orx" title="Снять заявку" aria-label="Снять заявку" ' +
                'onclick="pftCancel(\'' + jsArg(o.orderId) + '\')">✕</button>' +
        '</div>';
    }
    function stopTableRow(o) {
        var ins = instrMem[o.instrumentUid] || {};
        var buy = o.direction === 'STOP_ORDER_DIRECTION_BUY';
        var px = A().q2n(o.stopPrice) || 0;
        var kind = o.orderType === 'STOP_ORDER_TYPE_TAKE_PROFIT' ? 'тейк'
            : (o.orderType === 'STOP_ORDER_TYPE_STOP_LIMIT' ? 'стоп-лимит' : 'стоп-лосс');
        return '<div class="btr-orr">' +
            '<span class="mut">' + (o.createDate ? ordTime(o.createDate) : '—') + '</span>' +
            '<span>' + esc(ins.ticker || (o.figi || '').slice(0, 8)) + '</span>' +
            '<span class="' + (buy ? 'buy' : 'sell') + '">' + (buy ? 'Купить' : 'Продать') + '</span>' +
            '<span class="mut">' + kind + '</span>' +
            '<span class="r">' + (+o.lotsRequested || 0) + '</span>' +
            '<span class="r">' + (px > 0 ? fmtPx(px, metaSlot(o.instrumentUid)) : '—') + '</span>' +
            '<span class="r nm">ждёт</span>' +
            '<button type="button" class="btr-orx" title="Снять заявку" aria-label="Снять заявку" ' +
                'onclick="pftCancelStop(\'' + jsArg(o.stopOrderId) + '\')">✕</button>' +
        '</div>';
    }
    function ordRow(o) {
        var ins = instrMem[o.instrumentUid] || {};
        var buy = o.direction === 'ORDER_DIRECTION_BUY';
        // цена — тем же запасным путём, что и метка в стакане (ordPx): иначе
        // заявка стоит в лестнице с ценой, а в списке у неё прочерк
        var price = ordPx(o, metaSlot(o.instrumentUid));
        var req = +o.lotsRequested || 0, exec = +o.lotsExecuted || 0;
        var pct = req ? Math.round(exec / req * 100) : 0;
        var part = o.executionReportStatus === 'EXECUTION_REPORT_STATUS_PARTIALLYFILL' || exec > 0;
        var kindTxt = o.orderType === 'ORDER_TYPE_MARKET' ? 'рыночная' : 'лимит';
        // Цену ЛИМИТНОЙ заявки можно перенести, не снимая её (ReplaceOrder):
        // отмена + новая заявка теряли очередь по этой цене. У рыночной очереди
        // нет — там цена не кликается.
        var canMove = o.orderType !== 'ORDER_TYPE_MARKET' && price > 0;
        var pxTxt = price > 0 ? fmtPx(price, metaSlot(o.instrumentUid)) + '&nbsp;₽' : '—';
        var pxEl = canMove
            ? '<button type="button" class="btr-ord-px btr-ord-move" title="Перенести цену заявки" ' +
                'onclick="pftMove(\'' + jsArg(o.orderId) + '\')">' + pxTxt + '</button>'
            : '<span class="btr-ord-px">' + pxTxt + '</span>';
        return '<div class="btr-ordrow ' + (buy ? 'buy' : 'sell') + '">' +
            '<div class="btr-ord1">' +
                '<b>' + esc(ins.ticker || (o.figi || '').slice(0, 8)) + '</b>' +
                '<span class="btr-ord-meta">' + (buy ? 'покупка' : 'продажа') + ' · ' + kindTxt + '</span>' +
                pxEl +
                '<button type="button" class="btr-ordx" title="Снять заявку" aria-label="Снять заявку" onclick="pftCancel(\'' + jsArg(o.orderId) + '\')">✕</button>' +
            '</div>' +
            '<div class="btr-ord2">' +
                (o.orderDate ? '<i>' + ordTime(o.orderDate) + '</i>' : '') +
                '<span class="btr-fill">' + exec + ' из ' + req + ' лот</span>' +
                '<span class="btr-ost ' + (part ? 'part' : 'queue') + '">' + (part ? 'частично ' + pct + '%' : 'в очереди') + '</span>' +
            '</div></div>';
    }
    function stopRow(o) {
        var ins = instrMem[o.instrumentUid] || {};
        var buy = o.direction === 'STOP_ORDER_DIRECTION_BUY';
        var q2n = A().q2n;
        // третий тип (стоп-лимит) появился вместе с полем «цена заявки»: без
        // отдельной подписи он был бы неотличим от обычного стоп-лосса
        var st = o.stopOrderType;
        var typeTxt = st === 'STOP_ORDER_TYPE_TAKE_PROFIT' ? 'тейк-профит'
            : (st === 'STOP_ORDER_TYPE_STOP_LIMIT' ? 'стоп-лимит' : 'стоп-лосс');
        var lim = st === 'STOP_ORDER_TYPE_STOP_LIMIT' ? q2n(o.price) : 0;
        return '<div class="btr-ordrow ' + (buy ? 'buy' : 'sell') + '">' +
            '<div class="btr-ord1">' +
                '<b>' + esc(ins.ticker || (o.figi || '').slice(0, 8)) + '</b>' +
                '<span class="btr-ord-meta">' + typeTxt + ' · ' + (buy ? 'покупка' : 'продажа') +
                    (lim > 0 ? ' · по ' + fmtPx(lim, metaSlot(o.instrumentUid)) : '') + '</span>' +
                '<span class="btr-ord-px">от ' + fmtPx(q2n(o.stopPrice), metaSlot(o.instrumentUid)) + '&nbsp;₽</span>' +
                '<button type="button" class="btr-ordx" title="Снять стоп-заявку" aria-label="Снять стоп-заявку" onclick="pftCancelStop(\'' + jsArg(o.stopOrderId) + '\')">✕</button>' +
            '</div>' +
            '<div class="btr-ord2">' +
                (o.createDate ? '<i>' + ordTime(o.createDate) + '</i>' : '') +
                '<span class="btr-fill">' + (o.lotsRequested || 0) + ' лот</span>' +
                '<span class="btr-ost queue">ждёт цены</span>' +
            '</div></div>';
    }
    // Дата сделки печатается по московскому торговому дню: операция приходит в
    // UTC, и вечерняя сделка при наивной обрезке уехала бы на день назад против
    // того, что показывает приложение брокера (тот же расчёт, что в
    // portfolios-broker-pf.js · mskDate).
    function histDay(ts) {
        var d = new Date(ts + 3 * 3600 * 1000);
        var dd = d.getUTCDate(), mm = d.getUTCMonth() + 1;
        return (dd < 10 ? '0' : '') + dd + '.' + (mm < 10 ? '0' : '') + mm;
    }
    function histTime(ts) {
        var d = new Date(ts + 3 * 3600 * 1000);
        var h = d.getUTCHours(), m = d.getUTCMinutes();
        return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
    }
    // одна исполненная сделка: тикер, направление, объём, цена, сумма, комиссия
    function histRow(r) {
        var ms = { meta: r.meta || null };
        // сумма приходит в валюте расчётов: печатать доллары рублёвым
        // форматтером — молча соврать, поэтому не-рубли идут с кодом валюты
        var rub = r.cur === 'rub';
        var sum = rub ? fmtRub(r.sum)
            : r.sum.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ' + esc(r.cur.toUpperCase());
        var fee = r.fee > 0 && rub
            ? '<span class="btr-hf">комиссия ' + fmtRub(r.fee) + '</span>' : '';
        return '<div class="btr-ordrow ' + (r.buy ? 'buy' : 'sell') + '">' +
            '<div class="btr-ord1">' +
                '<b>' + esc(r.ticker) + '</b>' +
                '<span class="btr-ord-meta">' + (r.buy ? 'куплено' : 'продано') + ' · ' + r.qty.toLocaleString('ru-RU') + ' шт</span>' +
                '<span class="btr-ord-px">' + fmtPx(r.price, ms) + (rub ? '&nbsp;₽' : '') + '</span>' +
            '</div>' +
            '<div class="btr-ord2">' +
                '<i>' + histDay(r.ts) + ' ' + histTime(r.ts) + '</i>' +
                '<span class="btr-fill">' + sum + '</span>' +
                fee +
            '</div></div>';
    }
    // журнал попыток (отправки, отказы брокера, отмены) — второстепенный слой
    // под шевроном: он объясняет, ПОЧЕМУ сделки нет, когда её нет
    function journalHtml() {
        var jr = (A() ? A().journal() : []).filter(function (e) { return e.ev.indexOf('order_') === 0; }).slice(0, 12)
            .map(function (e) {
                return '<div class="btr-jr"><span>' + esc(e.d || e.ev) + '</span><i>' +
                    new Date(e.t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) + '</i></div>';
            }).join('');
        // тот же компонент сворачивания, что у ленты сделок в стакане
        return '<div class="btr-fold' + (T.histJournal ? ' open' : '') + '">' +
            '<button type="button" class="btr-fold-btn" onclick="pftJournalFold()">' +
                '<span class="btr-fold-lab">Журнал заявок</span>' +
                '<span class="btr-fold-ch">' + IC_CHEV + '</span>' +
            '</button>' +
            '<div class="btr-fold-body">' +
                (jr || '<div class="btr-none">Событий пока нет.</div>') +
            '</div>' +
        '</div>';
    }
    function histRows() {
        var body;
        if (T.histBusy && !T.hist.length) body = '<div class="btr-none">Загружаем историю…</div>';
        else if (T.histErr && !T.hist.length) body = '<div class="btr-none">' + esc(T.histErr) + '</div>';
        else if (!T.hist.length) body = '<div class="btr-none">За ' + HIST_DAYS + ' дней исполненных сделок не было.</div>';
        else body = T.hist.map(histRow).join('');
        var upd = T.histTs
            ? '<i>обновлено ' + new Date(T.histTs).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) + '</i>'
            : '';
        var head = '<div class="btr-hbar"><span>Сделки за ' + HIST_DAYS + ' дней</span>' + upd +
            '<button type="button" class="btr-ref" onclick="pftHistReload()"' + (T.histBusy ? ' disabled' : '') + '>обновить</button></div>';
        return head + '<div class="btr-ords">' + body + '</div>' + journalHtml();
    }
    function ordersHtml() {
        var c = conn();
        var note = c
            ? '<div class="btr-hd-note">' + accNoteHtml() +
                (T.otab === 'pos' ? ageHint(T.port.ts, 'позиции')
                    : T.otab === 'hist' ? '' : ageHint(T.ordTs, 'заявки')) + '</div>'
            : '';
        // Шеврон сворачивает док: свёрнутый занимает одну строку, и высвободившееся
        // отдаётся верхнему ряду само — высоты в полноэкранном режиме доли, а не
        // пиксели (см. pfdFsFill). Только там он и нужен: в обычном дашборде блок
        // и так тянется мышью.
        // ПОДСКАЗКА ПО КЛАВИШАМ — прямо в шапке дока (макет 01), а не только в
        // модалке: клавиши были реализованы, но невидимы, и спрятать их за пункт
        // меню значило бы оставить ту же беду, только на этаж ближе.
        var keys = fsOn()
            ? '<span class="btr-dock-keys">' + [
                ['/', 'бумага'], ['B', ''], ['S', 'сторона'],
                ['↑', ''], ['↓', 'цена шагом'], ['Esc', 'выход']
              ].map(function (k) {
                  return '<kbd>' + k[0] + '</kbd>' + (k[1] ? '<span>' + k[1] + '</span>' : '');
              }).join('') + '</span>'
            : '';
        var chev = fsOn()
            ? '<button type="button" class="btr-dock-chev' + (dockOpen() ? '' : ' off') + '" ' +
                'onclick="pftDockToggle()" aria-expanded="' + dockOpen() + '" ' +
                'title="' + (dockOpen() ? 'Свернуть — место уйдёт стакану и графику' : 'Развернуть') + '" ' +
                'aria-label="Свернуть панель">' + IC_CHEV + '</button>'
            : '';
        var head = PF.pfCardHead('', 'Мои заявки', null, PF.pfdInChromeHtml('trade:orders') + note + keys + chev);
        // «Позиции» — вкладкой здесь: свой виджет trade:pos по умолчанию скрыт, и
        // открытых позиций было не видно вовсе. В доке они рядом с заявками —
        // один вопрос «что у меня сейчас», один блок.
        var tabs = '<div class="btr-ttabs" id="btOtabs">' +
            '<button type="button"' + (T.otab === 'active' ? ' class="active"' : '') + ' onclick="pftOtab(\'active\')">Активные<span class="btr-cnt">' + T.orders.length + '</span></button>' +
            '<button type="button"' + (T.otab === 'stop' ? ' class="active"' : '') + ' onclick="pftOtab(\'stop\')">Стоп<span class="btr-cnt">' + T.stops.length + '</span></button>' +
            '<button type="button"' + (T.otab === 'pos' ? ' class="active"' : '') + ' onclick="pftOtab(\'pos\')">Позиции<span class="btr-cnt">' + (T.port.list || []).length + '</span></button>' +
            '<button type="button"' + (T.otab === 'hist' ? ' class="active"' : '') + ' onclick="pftOtab(\'hist\')">История</button>' +
        '</div>';
        if (!dockOpen()) return head + tabs;   // свёрнут — только шапка и корешки вкладок
        var body;
        if (T.otab === 'pos') {
            // в доке — таблица с долей портфеля и итогом (макет 01),
            // в узкой карточке дашборда прежний двухстрочный список
            body = fsOn() ? posTableHtml() : posBodyHtml();
        } else if (T.otab === 'hist') {
            body = '<div class="btr-ords">' + histRows() + '</div>';
        } else if (T.otab === 'stop') {
            body = T.stops.length
                ? (fsOn()
                    ? ordHeadHtml() + '<div class="btr-ortab">' + T.stops.map(stopTableRow).join('') + '</div>'
                    : '<div class="btr-ords">' + T.stops.map(stopRow).join('') + '</div>')
                : '<div class="btr-none">Стоп-заявок нет. Выставить можно из тикета — тип «Стоп».</div>';
        } else {
            // в доке ширина во всю страницу — заявки таблицей (макет 01);
            // в узкой карточке дашборда та же заявка не влезет в ряд
            body = T.orders.length
                ? (fsOn()
                    ? ordHeadHtml() + '<div class="btr-ortab">' + T.orders.map(ordTableRow).join('') + '</div>'
                    : '<div class="btr-ords">' + T.orders.map(ordRow).join('') + '</div>')
                : '<div class="btr-none">Активных заявок нет — выставленные из тикета появятся здесь.</div>';
        }
        var panic = (T.otab !== 'hist' && T.otab !== 'pos' && T.orders.length + T.stops.length)
            ? '<button type="button" class="btr-panic" onclick="pftCancelAll()">Отменить все заявки</button>' : '';
        // Предложение включить уведомления показываем ТОЛЬКО когда есть чего
        // ждать (висят заявки) и они ещё не включены: иначе это реклама.
        // Без разрешения браузера фоновая слежка бесполезна — сделка случится,
        // а сказать о ней будет нечем.
        var ask = (T.otab !== 'hist' && T.otab !== 'pos' && (T.orders.length + T.stops.length) && !notifyOn() && ('Notification' in window))
            ? '<button type="button" class="btr-notify" onclick="pftNotifyOn()">' + IC_BELL +
                '<span>Уведомлять об исполнении</span>' +
                '<i>придёт, даже если уйти на другую вкладку</i></button>'
            : '';
        return head + tabs + body + ask + panic;
    }

    // ---------- карточка «Позиции»: что открыто и сколько на этом заработано ----------
    // Виджет ОДИН на счёт, как «Мои заявки». Источник — GetPortfolio: только он
    // отдаёт среднюю цену входа (в GetPositions её нет, там лишь остатки).
    // Клик по строке ставит бумагу в первый слот терминала, «закрыть» — заряжает
    // встречный тикет ПОЛНЫМ объёмом позиции, но НЕ отправляет: отправка всегда
    // остаётся явным действием с подтверждением.
    function posRow(p) {
        var ms = { meta: p.meta || null };
        var up = p.pnl >= 0;
        var pct = p.avg > 0 ? (p.last / p.avg - 1) * 100 : 0;
        var sign = up ? '+' : '−';
        var pnlTxt = sign + fmtRub(Math.abs(p.pnl));
        var pctTxt = sign + Math.abs(pct).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + '%';
        return '<div class="btr-posrow ' + (up ? 'up' : 'down') + '" role="button" tabindex="0" ' +
                'onclick="pftPosOpen(\'' + jsArg(p.uid) + '\')">' +
            '<div class="btr-ord1">' +
                '<b>' + esc(p.ticker) + '</b>' +
                '<span class="btr-ord-meta">' + p.qty.toLocaleString('ru-RU') + ' шт · средняя ' + fmtPx(p.avg, ms) + '</span>' +
                '<span class="btr-pos-pnl ' + (up ? 'pos' : 'neg') + '">' + pnlTxt + '</span>' +
            '</div>' +
            '<div class="btr-ord2">' +
                '<i>' + fmtPx(p.last, ms) + '&nbsp;₽</i>' +
                '<span class="btr-fill">' + fmtRub(p.val) + '</span>' +
                '<span class="btr-pos-pct ' + (up ? 'pos' : 'neg') + '">' + pctTxt + '</span>' +
                '<button type="button" class="btr-posx" onclick="event.stopPropagation();pftPosClose(\'' + jsArg(p.uid) + '\')">закрыть</button>' +
            '</div></div>';
    }
    // Метка тихой протухлости: стакан может жить, а заявки/позиции — стоять
    // (их пуллеры глотают ошибки молча). Возраст показываем ТОЛЬКО когда снимок
    // старше DATA_AGE_MS — вечнозелёная подпись «обновлено» стала бы шумом.
    function ageHint(ts, word) {
        if (!ts || Date.now() - ts < DATA_AGE_MS) return '';
        return '<i class="btr-hd-age" title="Данные не обновляются — показан последний успешный снимок">' +
            word + ' от ' + new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) + '</i>';
    }
    function posCardHtml() {
        var c = conn();
        var note = c
            ? '<div class="btr-hd-note">' + accNoteHtml() + ageHint(T.port.ts, 'позиции') + '</div>'
            : '';
        var head = PF.pfCardHead('', 'Позиции', null, PF.pfdInChromeHtml('trade:pos') + note);
        return head + posBodyHtml();
    }
    // ---- ПОЗИЦИИ ТАБЛИЦЕЙ (док полноэкранного режима, макет 01) ----
    // Прибыль ₽ и доходность % — РАЗНЫЕ колонки (одной строкой «+1 982 ₽ · +3,13%»
    // их приходилось разбирать глазом), доля портфеля отделена просветом и
    // волосяной линией, снизу — итог по всем позициям.
    var POS_COLS = [['бумага', ''], ['количество', ''], ['средняя', 'r'], ['текущая', 'r'],
        ['стоимость', 'r'], ['прибыль, ₽', 'r'], ['доходность', 'r'], ['доля портфеля', ''], ['', '']];
    function posTableHtml() {
        var list = T.port.list || [];
        if (!list.length) {
            return '<div class="btr-none">' +
                esc(T.port.ts ? 'Открытых позиций нет — купленное появится здесь.' : 'Загружаем позиции…') + '</div>';
        }
        var total = 0;
        list.forEach(function (p) { total += Math.abs(p.val); });
        var head = '<div class="btr-psh">' + POS_COLS.map(function (c) {
            return '<span' + (c[1] ? ' class="r"' : '') + '>' + c[0] + '</span>';
        }).join('') + '</div>';
        var rows = list.map(function (p) {
            var ms = { meta: p.meta || null };
            var up = p.pnl >= 0;
            var pct = p.avg > 0 ? (p.last / p.avg - 1) * 100 : 0;
            var lot = (p.meta && p.meta.lot) || 1;
            var share = total > 0 ? Math.round(Math.abs(p.val) / total * 100) : 0;
            return '<div class="btr-psr" role="button" tabindex="0" onclick="pftPosOpen(\'' + jsArg(p.uid) + '\')">' +
                '<span class="pstk">' + esc(p.ticker) + '</span>' +
                '<span class="mut">' + Math.abs(p.qty).toLocaleString('ru-RU') + ' шт' +
                    (lot > 1 ? ' · ' + Math.floor(Math.abs(p.qty) / lot) + ' ' + lotsWord(Math.floor(Math.abs(p.qty) / lot)) : '') + '</span>' +
                '<span class="r mut">' + fmtPx(p.avg, ms) + '</span>' +
                '<span class="r">' + fmtPx(p.last, ms) + '</span>' +
                '<span class="r">' + fmtRub(p.val) + '</span>' +
                '<span class="r ' + (up ? 'up' : 'dn') + '">' + (up ? '+' : '−') + fmtRub(Math.abs(p.pnl)) + '</span>' +
                '<span class="r ' + (up ? 'up' : 'dn') + '">' + (up ? '+' : '−') +
                    Math.abs(pct).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + '%</span>' +
                '<span class="btr-share"><span class="bar"><i style="width:' + share + '%"></i></span><b>' + share + '%</b></span>' +
                '<button type="button" class="btr-psx" title="Закрыть позицию" aria-label="Закрыть позицию" ' +
                    'onclick="event.stopPropagation();pftPosClose(\'' + jsArg(p.uid) + '\')">✕</button>' +
            '</div>';
        }).join('');
        var pnl = list.reduce(function (a, p) { return a + p.pnl; }, 0);
        var val = list.reduce(function (a, p) { return a + p.val; }, 0);
        var inv = val - pnl;
        var pu = pnl >= 0;
        var yld = inv > 0 ? pnl / inv * 100 : 0;
        var tot = '<div class="btr-pstot">' +
            '<span>Стоимость позиций <b>' + fmtRub(val) + '</b></span>' +
            '<span>Прибыль <b class="' + (pu ? 'up' : 'dn') + '">' + (pu ? '+' : '−') + fmtRub(Math.abs(pnl)) + '</b></span>' +
            '<span>Доходность <b class="' + (pu ? 'up' : 'dn') + '">' + (pu ? '+' : '−') +
                Math.abs(yld).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + '%</b></span>' +
        '</div>';
        return head + '<div class="btr-pstab">' + rows + '</div>' + tot;
    }
    // Тело «Позиций» отдельно от карточки: тот же список идёт вкладкой в нижний
    // док полноэкранного режима, где своей шапки у него нет
    function posBodyHtml() {
        var list = T.port.list;
        if (!list.length) {
            var txt = T.port.ts
                ? 'Открытых позиций нет — купленное появится здесь.'
                : 'Загружаем позиции…';
            return '<div class="btr-none">' + esc(txt) + '</div>';
        }
        var pnl = list.reduce(function (a, p) { return a + p.pnl; }, 0);
        var val = list.reduce(function (a, p) { return a + p.val; }, 0);
        var up = pnl >= 0;
        // итог — герой карточки, тем же приёмом, что ИТОГО в тикете
        var total = '<div class="btr-postot">' +
            '<span class="btr-postot-k">Стоимость</span>' +
            '<b class="btr-postot-v">' + fmtRub(val) + '</b>' +
            '<span class="btr-postot-p ' + (up ? 'pos' : 'neg') + '">' +
                (up ? '+' : '−') + fmtRub(Math.abs(pnl)) + '</span>' +
        '</div>';
        return '<div class="btr-ords btr-poss">' + list.map(posRow).join('') + '</div>' + total;
    }
    // бумаги счёта из ответа GetPortfolio — одна формула на терминал и на меню счетов
    function portList(d) {
        var q2n = A().q2n, out = [];
        ((d && d.positions) || []).forEach(function (p) {
            var qty = q2n(p.quantity);
            if (!(Math.abs(qty) > 0)) return;
            // валюта счёта — не позиция: рубли на балансе не «открытая сделка»
            if (String(p.instrumentType || '').toLowerCase() === 'currency') return;
            var avg = q2n(p.averagePositionPrice);
            var last = q2n(p.currentPrice) || avg;
            var uid = p.instrumentUid || p.figi || '';
            var pnl = q2n(p.expectedYield);
            // expectedYield брокер отдаёт не всегда — тогда считаем сами
            if (!isFinite(pnl) || (!pnl && avg > 0 && last !== avg)) pnl = (last - avg) * qty;
            out.push({
                uid: uid, iuid: p.instrumentUid || '', figi: p.figi || '', ticker: '', meta: instrMem[uid] || null,
                bond: /bond/i.test(String(p.instrumentType || '')),
                qty: qty, avg: avg, last: last, val: last * qty, pnl: pnl
            });
        });
        return out;
    }
    // GetPortfolio — только пока виджет на экране: без него эти данные никому не
    // нужны, а запрос стоит столько же, сколько остальные
    function posCardEl() { return document.querySelector('.btr-pos'); }
    function pollPortfolio() {
        // Позиции нужны в трёх случаях: открыт свой виджет, они выбраны вкладкой
        // дока, или живёт сцена «Эволюции» (чипы позиций и итог портфеля в полосе).
        // Иначе запрос никому не нужен — а стоит он столько же.
        if (!awake() || (!posCardEl() && T.otab !== 'pos' && !sceneLive())) return;
        var c = conn(); if (!c) return;
        var acc = c.accountId;
        A().call('GetPortfolio', { accountId: acc }, { interactive: false }).then(function (d) {
            var out = portList(d);
            return A().resolveInstruments(out.map(function (p) { return { instrumentUid: p.iuid, figi: p.figi }; })).then(function (cache) {
                if (accId() !== acc) return;   // пока летел ответ, выбрали другой счёт
                out.forEach(function (p) {
                    var ins = (cache && cache[p.uid]) || instrMem[p.uid] || null;
                    p.ticker = (ins && ins.ticker) || (p.uid || '').slice(0, 8) || '—';
                });
                // крупные позиции вверху: взгляд идёт по деньгам, а не по алфавиту
                out.sort(function (a, b) { return b.val - a.val; });
                T.port = { list: out, ts: Date.now() };
                scnFetchCloses(out);   // цены закрытия — дневная дельта чипов сцены
                bondMetas(out);
                repaintPos();
                fsRepaintBits();   // связь и свежесть в строке среды сцены
                sxTick();          // чипы позиций и итог портфеля в сцене
            });
        }).catch(function () {
            // прошлый снимок остаётся на экране; если его не было — так и говорим
            if (accId() === acc && !T.port.ts) { T.port.err = 1; scnDockPaint(); }
        });
    }
    // Номинал облигаций портфеля: без него цену закрытия в рубли не перевести (см. closeOf).
    // По одной и тихо — это уточнение, а не то, чего ждут
    function bondMetas(list) {
        var need = list.filter(function (p) { return p.bond && p.iuid && !instrMem[p.uid]; }).slice(0, 25);
        if (bondMetas.busy || !need.length || !sceneLive()) return;
        bondMetas.busy = 1;
        need.reduce(function (ch, p) {
            return ch.then(function () { return fetchMeta(p.uid, true).then(null, function () {}); });
        }, Promise.resolve()).then(function () { bondMetas.busy = 0; sxTick(); });
    }
    // Присваиваем innerHTML только когда разметка реально изменилась: пересборка
    // каждые 6/15 секунд рушила DOM (и фокус на кнопках дока) даже в тихом
    // рынке. Строку сравниваем целиком — это дешевле и надёжнее ключа по полям:
    // забытое поле в ключе означало бы «данные изменились, а экран нет».
    function setHtmlIfChanged(el, html) {
        if (el.__btHtml === html) return;
        el.__btHtml = html;
        el.innerHTML = html;
    }
    // позиции живут в двух местах: своим виджетом и вкладкой дока — обновляем оба
    function repaintPos() {
        var el = posCardEl(); if (el) setHtmlIfChanged(el, posCardHtml());
        if (T.otab === 'pos') repaintOrders();
    }
    // клик по позиции — поставить её бумагу в первый слот терминала
    function slotForInstrument(uid) {
        var nums = slotNums();
        for (var i = 0; i < nums.length; i++) if (S(nums[i]).uid === uid) return nums[i];
        return nums[0] || 1;
    }
    function loadInstrument(n, uid, then, fail) {
        var s = S(n);
        if (s.uid === uid && !s.loading) { if (then) then(s); return; }
        // Пока паспорт новой бумаги летит, в слоте её uid и СТАРОЕ название: заявку в
        // этот момент не пускаем (submitBlock, scnSubmitBlock), а если паспорт не
        // пришёл — возвращаем прежнюю бумагу. Иначе под вывеской одной бумаги
        // ушла бы заявка на другую (владелец 2026-12-28)
        if (!s.loading) s.back = s.uid;
        s.loading = true;
        s.uid = uid; clearBook(s); s.price = ''; s.tape = []; s.max = null;
        // уровни прежней бумаги к новой не относятся
        s.pxSeed = true; s.prot = false; s.protSl = s.protTp = s.stopPrice = s.stopLimit = '';
        s.searchOpen = false;
        fetchMeta(uid).then(function (m) {
            if (s.uid !== uid) return;   // пока летел ответ, выбрали уже другую
            s.loading = false;
            s.meta = m; s.metaStale = false;
            saveSlots(); repaintSlot(n); emitSlotChange(n);
            pollOb(); pollStatus(); pollMaxLots(n);
            if (then) then(s);
        }, function (e) {
            if (s.uid !== uid) return;
            s.loading = false; s.uid = s.back; clearBook(s);
            if (fail) fail();
            repaintSlot(n); pollOb();
            toast('Бумага не открылась' + (s.uid && s.meta ? ', остаёмся на ' + s.meta.ticker : '') + ': ' + e.message, true);
        });
    }
    window.pftPosOpen = function (uid) {
        if (!uid) return;
        loadInstrument(slotForInstrument(uid), uid);
    };
    // «закрыть» — встречная заявка на весь объём. Тикет ЗАРЯЖАЕТСЯ, но не
    // отправляется: подтверждение сделки всегда остаётся за пользователем.
    window.pftPosClose = function (uid) {
        var p = null;
        T.port.list.forEach(function (x) { if (x.uid === uid) p = x; });
        if (!p) return;
        var n = slotForInstrument(uid);
        loadInstrument(n, uid, function (s) {
            var lot = (s.meta && s.meta.lot) || 1;
            var lots = Math.floor(Math.abs(p.qty) / lot);
            if (!(lots > 0)) { toast('В позиции меньше лота — закрыть её через терминал нельзя', true); return; }
            // длинную позицию закрывают продажей, короткую — покупкой
            s.side = p.qty > 0 ? 'sell' : 'buy';
            s.kind = 'market';
            s.lots = lots;
            saveSlots(); repaintSlot(n); pollMaxLots(n);
            toast('Тикет заряжен: ' + (s.side === 'sell' ? 'продажа ' : 'покупка ') + lots + ' лот — проверьте и подтвердите');
        });
    };

    // ---------- точечные перерисовки ----------
    function obCardEl(n) { return document.querySelector('.btr-ob[data-slot="' + slotNo(n) + '"]'); }
    function tkCardEl(n) { return document.querySelector('.btr-ticket[data-slot="' + slotNo(n) + '"]'); }
    function repaintOb(n) { var el = dqs('Ob', n); if (el) { el.innerHTML = obHtml(n); fitSoon(); } }
    function repaintObAll() { liveSlots().forEach(repaintOb); }
    function repaintWarns(n) { var el = dqs('Warns', n); if (el) el.innerHTML = warnsHtml(S(n)); }
    // ---------- такт свежести ----------
    // Возраст данных растёт САМ, без единого ответа брокера. Если пересчитывать
    // состояние только в ответах, при полном обрыве оно бы и не поменялось
    // никогда: ответов-то больше нет. Отсюда отдельный таймер — он ничего не
    // спрашивает у сети, только сверяет часы.
    // Перерисовка идёт по КЛЮЧУ состояния, а не каждый такт: пока связь жива,
    // ключ не меняется и DOM никто не трогает.
    function freshTick() {
        // Спящая вкладка поллинг НЕ ведёт (awake в pollOb) — данные в ней стареют
        // законно, и кричать об этом некому и незачем.
        if (!awake()) return;
        var anyStale = false;
        liveSlots().forEach(function (n) {
            var s = S(n);
            if (!s.uid) return;
            var l = linkState(s);
            if (l.state === 'stale') anyStale = true;
            var key = l.state + '|' + (l.state === 'stale' ? ageTxt(l.ageMs) : '');
            if (key === s.linkKey) return;
            s.linkKey = key;
            var lw = dqs('Link', n); if (lw) lw.innerHTML = linkDot(s);
            var host = dqs('Ob', n);
            if (host) host.classList.toggle('btr-stale', l.state !== 'live');
            repaintTicketBits(n);   // кнопка называет причину и перестаёт нажиматься
            fsRepaintBits();        // и точка связи в полосе — из того же факта
        });
        // Связь вернулась после обрыва: GetMaxLots мог выключиться НАВСЕГДА из-за
        // двух сетевых чихов (maxLotsOff) — обрыв не приговор методу, даём второй
        // шанс. Отказы самого метода (права, песочница) сюда не попадают: без
        // обрыва wasStale не взводится, и off остаётся выключенным честно.
        if (anyStale) T.wasStale = true;
        else if (T.wasStale) {
            T.wasStale = false;
            if (maxLotsOff || maxLotsFails) { maxLotsOff = false; maxLotsFails = 0; pollMaxLots(); }
        }
        // Заявки/позиции могли протухнуть ТИХО при живом стакане (их пуллеры
        // глотают ошибки): следим за возрастом снимков и перерисовываем шапки
        // на переходах — там появляется метка «заявки от чч:мм».
        var ageKey = (T.ordTs && Date.now() - T.ordTs > DATA_AGE_MS ? 'o' : '') +
            (T.port.ts && Date.now() - T.port.ts > DATA_AGE_MS ? 'p' : '');
        if (ageKey !== T.ageKey) { T.ageKey = ageKey; repaintOrders(); repaintPos(); }
        // Обрыв связи — ОДНО событие, а не четыре по числу слотов: флаг общий.
        // Говорим по разу на переход, иначе тост повторялся бы каждую секунду.
        // Гвард pollSince: сразу после возврата на вкладку данные ЗАКОННО стары
        // (пока летит первый запрос), и тост «связь потеряна» был бы враньём.
        // Гасить стакан и держать кнопку в эти доли секунды всё равно правильно —
        // цена-то и правда старая, поэтому гвард стоит только на тосте.
        if (anyStale && Date.now() - T.pollSince < LIVE_MS) return;
        if (anyStale && !T.linkWarned) {
            T.linkWarned = true;
            toast('Связь с брокером потеряна: цены на экране замерли, заявку отправить нельзя', true);
        } else if (!anyStale && T.linkWarned) {
            T.linkWarned = false;
            toast('Связь с брокером восстановлена');
        }
    }
    // полная перерисовка карточек ОДНОГО слота без общего ре-рендера вкладки
    function repaintSlot(n) {
        var w = obCardEl(n); if (w) w.innerHTML = obCardHtml(n);
        var t = tkCardEl(n); if (t) t.innerHTML = ticketHtml(n);
        wire();
        fitSoon();
    }
    function repaintOrders() {
        var el = document.querySelector('.btr-orders'); if (el) setHtmlIfChanged(el, ordersHtml());
        // график рисует те же заявки линиями — обновляем их в одном такте с
        // лентой, иначе линии отстают от списка на целый цикл поллинга
        if (PF.pfcSyncLines) PF.pfcSyncLines();
        // свечи сцены рисуют заявки теми же линиями (одна сущность, два
        // представления — мокап 04): обновляем в такт поллеру заявок;
        // свои заявки и стопы — линиями на графике и строками в стакане
        if (sceneLive()) {
            scnKLv(); scnDepthRepaint();
            scnDockPaint(); scnSet('btScnPos', scnPosInner());
        }
    }

    // ---------- виджеты живут по размеру карточки ----------
    // Общее правило дашборда (у списочных виджетов — pfdRowsFor): контент
    // подстраивается под размер блока, а не клипуется молча. Здесь размер
    // ЗАМЕРЯЕТСЯ, а не читается из cfg.h — тогда карточка перестраивается прямо
    // во время жеста, а не прыгает после отпускания кромки. Кто как тянется:
    //   · стакан — меняет ГЛУБИНУ: столько уровней вокруг центра оси, сколько влезло;
    //   · тикет и «Мои заявки» — скроллят середину, оставляя кнопку на виду (CSS);
    //   · обе карточки ниже TIGHT_H — в плотном режиме (.btr-tight).
    // ЛОВУШКА: мерим только offsetHeight/clientHeight. На десктопе к оболочке
    // применён zoom 0.9 (css/desktop-zoom.css), и getBoundingClientRect отдаёт
    // ВИЗУАЛЬНЫЕ пиксели (строка 25px → 22.5), а clientHeight — layout-пиксели.
    // Смешаешь — бюджет делится на заниженную строку, влезает на 11% больше
    // уровней, чем на самом деле, и низ стакана всё-таки уезжает за кромку.
    function hOf(el, def) { return el ? el.offsetHeight : def; }
    // высота, ЗАДАННАЯ виджету (.pfd-hset). Ноль — карточка растёт по контенту:
    // подстраивать не подо что, да и замер зависел бы от собственного результата
    function boxH(card) {
        var item = card.closest ? card.closest('.pfd-item') : null;
        return (item && item.classList.contains('pfd-hset')) ? card.clientHeight : 0;
    }
    function fitCards() { return document.querySelectorAll('#panel-portfolios.active .btr-card'); }
    var fitRO = null, fitRaf = 0;
    function fitAll() { Array.prototype.forEach.call(fitCards(), fitCard); }
    // ресайз идёт непрерывно во время жеста — считаем раз в кадр, а не на пиксель
    function fitSoon() {
        if (fitRaf) return;
        fitRaf = requestAnimationFrame(function () { fitRaf = 0; fitAll(); });
    }
    // карточки пересоздаются каждым рендером — подписку обновляем целиком
    function fitObserve() {
        if (!window.ResizeObserver) return;
        if (!fitRO) fitRO = new ResizeObserver(fitSoon);
        fitRO.disconnect();
        Array.prototype.forEach.call(fitCards(), function (el) { fitRO.observe(el); });
    }
    function fitCard(card) {
        var h = boxH(card);
        card.classList.toggle('btr-tight', !!h && h < TIGHT_H);
        if (card.classList.contains('btr-ob')) fitOb(card, h);
    }
    function fitOb(card, h) {
        var n = slotNo(card.getAttribute('data-slot'));
        var s = S(n);
        var host = dqs('Ob', n);
        var ax = host && host.querySelector('.btr-ax');
        var want = OB_DEPTH;
        if (h && ax) {
            var rowH = hOf(ax.querySelector('.btr-axrow'), 25);
            // всё, что в лестнице НЕ строка: шапка колонок, центр оси и свои
            // заявки вне глубины — они остаются при любом размере (+ margin из CSS)
            var fixed = hOf(ax.querySelector('.btr-ax-head'), 0) + 6 +
                        hOf(ax.querySelector('.btr-axmid'), 0) + 14 +
                        // переключатель шага — СЕСТРА лестницы внутри того же
                        // хоста: не вычесть её высоту значит отдать лестнице
                        // чужие ~30px и уронить нижние уровни за кромку
                        hOf(host.querySelector('.btr-agg'), 0);
            Array.prototype.forEach.call(ax.querySelectorAll('.btr-axout'), function (el) {
                fixed += el.offsetHeight + 6;
            });
            var rows = Math.floor((host.clientHeight - fixed) / rowH);
            var nAsk = ((s.ob && s.ob.asks) || []).length, nBid = ((s.ob && s.ob.bids) || []).length;
            // стороны бывают разной длины (тонкая книга) — ищем самую глубокую,
            // которая ещё влезает, а не делим свободные строки пополам
            want = OB_MIN;
            for (var k = OB_MIN; k <= OB_MAX; k++) {
                if (Math.min(k, nAsk) + Math.min(k, nBid) <= rows) want = k; else break;
            }
        }
        if (want === s.depth) return;
        s.depth = want;
        repaintOb(n);
    }
    // живые кусочки тикета: суффикс штук, сводка, сумма в кнопке, референсы —
    // точечно, не трогая инпуты (фокус и ввод не сбиваются)
    function repaintTicketBits(n) {
        var s = S(n);
        if (!s.meta || s.busy) return;
        var sh = dqs('Shares', n);
        // подпись под количеством у обычного и ужатого тикета РАЗНАЯ — точечное
        // обновление должно писать ту, что там сейчас, а не свою единственную
        if (sh) {
            var shares = (s.lots * (s.meta.lot || 1)).toLocaleString('ru-RU');
            sh.textContent = fsOn()
                ? '= ' + shares + ' штук · шаг цены ' + fmtPx(s.meta.minInc || 0.01, s) + ' ₽'
                : '· ' + shares + ' шт';
        }
        var d = dqs('Deal', n); if (d) d.innerHTML = dealHtml(s);
        var btn = dqs('Submit', n);
        if (btn) {
            // Замершие цены — причина ПРЯМО В КНОПКЕ: серая кнопка без объяснения
            // читается как «сайт сломался», а тут дело в связи и это надо сказать.
            var blk = submitBlock(s);
            btn.disabled = !!blk;
            btn.classList.toggle('blocked', !!blk);
            btn.title = blk ? linkState(s).msg : '';
            var l = btn.querySelector('.btr-sb-l'); if (l) l.textContent = blk || submitLbl(s);
            var sm = btn.querySelector('.btr-sb-s'); if (sm) sm.textContent = blk ? '' : submitSum(s);
        }
        var pr = dqs('PxRef', n); if (pr) pr.innerHTML = pxRefBtn(n);
        var lr = dqs('LotsRef', n); if (lr) lr.innerHTML = lotsRefBtn(n);
    }

    // ---------- данные ----------
    // ушли с подвкладки/вкладки браузера — таймеры гасим прямо из тика
    // (рендер «Портфелей» при уходе на другой раздел не перезапускается)
    function stillHere() {
        // .btr-card есть у любой карточки терминала: стакан могли удалить,
        // а тикет и «Мои заявки» оставить — поллинг им всё ещё нужен.
        // #btScene — сцена «Эволюции»: карточек терминала там нет, а данные те же
        if (document.querySelector('#panel-portfolios.active .btr-card, #panel-portfolios.active #btScene')) return true;
        stopPolling();
        return false;
    }
    function awake() { return stillHere() && document.visibilityState === 'visible'; }
    // ФОНОВЫЙ РЕЖИМ. Всё, что рисуется (стакан, лента, статус, позиции), в
    // невидимой вкладке смысла не имеет и остаётся на awake(). Но исполнение
    // заявки и срабатывание алерта — ровно то, ради чего уходят на другую
    // вкладку: их проверяем и в фоне, только реже и дешевле.
    // Что тут важно знать: браузер сам троттлит таймеры скрытых вкладок (Chrome
    // — до одного тика в минуту после нескольких минут в фоне), поэтому
    // BG_MS — это «не чаще», а не «ровно». Для сделок такой точности достаточно.
    function alive() { return stillHere(); }
    var BG_MS = 20000;
    var obAsk = OB_MAX;   // сколько уровней просим у брокера (см. catch ниже)
    // опоздавший ответ пуллера принимаем только для ТОЙ ЖЕ бумаги того же
    // поколения (см. clearBook); pftDropSlot подменяет сам объект слота —
    // поэтому сверяем свежий S(n), а не замкнутый s
    function slotAlive(n, u0, g0) {
        var s = S(n);
        return s.uid === u0 && (s.gen || 0) === g0 ? s : null;
    }
    function pollOb() {
        if (!awake()) return;
        liveSlots().forEach(function (n) {
            var s = S(n);
            if (!s.uid) return;
            var u0 = s.uid, g0 = s.gen || 0;
            A().call('GetOrderBook', { instrumentId: s.uid, depth: obAsk }, { interactive: false }).then(function (d) {
                var s2 = slotAlive(n, u0, g0); if (!s2) return;   // бумага уже другая
                // облигации: книга приходит в процентах от номинала — в рубли
                // прямо на границе (см. bondKOf); гвард от двойной конверсии
                var bk = bondK(s2);
                if (bk !== 1 && d && !d.__btRub) {
                    d.__btRub = 1;
                    var q2n = A().q2n, n2q = A().n2q;
                    var cv = function (p) { return p == null ? p : n2q(q2n(p) * bk); };
                    (d.asks || []).forEach(function (l) { l.price = cv(l.price); });
                    (d.bids || []).forEach(function (l) { l.price = cv(l.price); });
                    d.lastPrice = cv(d.lastPrice); d.closePrice = cv(d.closePrice);
                    d.limitUp = cv(d.limitUp); d.limitDown = cv(d.limitDown);
                }
                s2.ob = d;
                s2.obTs = Date.now(); s2.obFail = 0; s2.obErr = '';   // отсчёт свежести — только отсюда
                checkAlerts(s2);   // цена пересекла порог — сказать об этом
                repaintOb(n);
                repaintWarns(n);
                repaintTicketBits(n);
                sxTick();         // в «Просто» цена и разбивка живут тем же тиком
                freshTick();      // связь вернулась — снять гашение сразу, не ждя такта
            }).catch(function (e) {
                // Глубину просим с запасом — но если брокер такую не отдаёт,
                // молчаливый catch оставил бы стакан пустым навсегда. Один раз
                // откатываемся на проверенные 10 и больше с запасом не просим.
                if (obAsk > OB_DEPTH) obAsk = OB_DEPTH;
                var s2 = slotAlive(n, u0, g0); if (!s2) return;   // отказ чужой бумаги не считаем
                // Отказ стакана — единственная ошибка поллинга, которую терминал
                // обязан ПОКАЗАТЬ: на этих ценах считаются деньги. Стакан при этом
                // не стираем (полезно видеть, какой была картина) — его пометит
                // freshTick, когда последний успех протухнет.
                s2.obFail++;
                s2.obErr = (e && e.message) || 'Брокер не ответил';
                freshTick();
            });
        });
    }
    function accId() { var c = conn(); return c ? String(c.accountId || '') : ''; }
    // Тип стоп-заявки брокер отдаёт полем orderType, а stopOrderType бывает только в
    // запросе. Терминал читал второе: каждый тейк назывался «стоп», а перенос стопа
    // снимал его и пробовал поставить заявку без типа (владелец 2026-12-28).
    // Выравниваем один раз на входе — дальше по коду поле одно
    function normStops(list) {
        return (list || []).filter(function (o) {
            return o && o.stopOrderId && (!o.status || /ACTIVE|UNSPECIFIED/.test(o.status));
        }).map(function (o) {
            var t = o.orderType || o.stopOrderType || '';
            o.orderType = o.stopOrderType = t;
            return o;
        });
    }
    // bg=true — такт из фона: те же данные, но без перерисовок (рисовать
    // некому) и без дорезолва тикеров пачкой запросов
    function pollOrders(bg) {
        if (bg ? !alive() : !awake()) { ovKick(); return; }   // терминал закрыт, но график на «Обзоре» может ждать
        if (!conn()) return;
        pollAcc(accId(), bg);
        dutyAccs().forEach(function (acc) { pollAcc(acc, bg); });
    }
    // СЧЕТА, НА КОТОРЫХ ТЕРМИНАЛ ЧТО-ТО ДОЛЖЕН: поставить стоп с тейком после исполнения,
    // снять вторую ногу пары, сказать, чем кончилась заявка. На экране один счёт, но
    // обязательства по остальным от этого не пропадают (владелец 2026-12-28). Чужие
    // счета — те, которых нет у этого токена, — не трогаем
    function accMine(acc) {
        return !!acc && (acc === accId() || (A().accountsKnown() || []).some(function (a) {
            return a.id === acc && a.level === 'trade';
        }));
    }
    function dutyAccs() {
        var cur = accId(), out = [];
        function add(x) { if (x && x.acc && x.acc !== cur && out.indexOf(x.acc) < 0 && accMine(x.acc)) out.push(x.acc); }
        Object.keys(ownSent).forEach(function (id) { add(ownSent[id]); });
        Object.keys(pendingProt).forEach(function (id) { add(pendingProt[id]); });
        BRACKETS.forEach(add);
        return out;
    }
    function pollAcc(acc, bg) {
        var at = Date.now(), stopsOk = true;
        Promise.all([
            A().call('GetOrders', { accountId: acc }, { interactive: false }),
            A().call('GetStopOrders', { accountId: acc }, { interactive: false })
                .catch(function () { stopsOk = false; return null; })
        ]).then(function (rs) {
            if (!accMine(acc)) return;       // пока летел ответ, сменили подключение
            var cur = accId() === acc;       // на экране этот счёт или уже другой
            var orders = (rs[0].orders || []).filter(function (o) {
                return ['EXECUTION_REPORT_STATUS_NEW', 'EXECUTION_REPORT_STATUS_PARTIALLYFILL'].indexOf(o.executionReportStatus) !== -1;
            });
            var stops = normStops(rs[1] && rs[1].stopOrders);
            if (cur) {
                T.orders = orders;
                if (stopsOk) T.stops = stops;
                T.ordTs = Date.now();   // возраст снимка — для метки протухлости в доке
                T.ordErr = 0;
            }
            // тикеры заявок — дорезолвим в память
            if (!bg) {
                orders.concat(stops).forEach(function (o) {
                    if (o.instrumentUid && !instrMem[o.instrumentUid]) fetchMeta(o.instrumentUid, true);
                });
            }
            traceOrders(acc, orders);     // что случилось с заявками, пропавшими из активных
            tracePartials(acc, orders);   // лимитка исполнилась частично — сказать один раз
            // сработала одна нога защиты — снять вторую. Только по СВЕЖЕМУ списку
            // стопов: без него живая пара выглядит сработавшей
            if (stopsOk) reconcileBrackets(at, acc, stops);
            if (stopsOk && cur) scnFlowStops();
            if (cur) ovTold();
            if (bg || !cur) return;       // вкладка или счёт не на экране — рисовать нечего
            repaintOrders();
            repaintObAll();   // метки своих заявок — сразу, не ждя тика стакана
        }).catch(function () {
            if (accId() === acc && !T.ordTs) { T.ordErr = 1; scnDockPaint(); }
            if (accId() === acc) { OV.err = 1; ovTold(); }
        });
    }
    // Цена для алертов в фоне берётся ОДНИМ запросом GetLastPrices на все
    // бумаги сразу, а не стаканом на каждую: стакан в невидимой вкладке никто
    // не смотрит, а лимит запросов брокера общий на токен.
    function pollAlertsBg() {
        if (!alive() || !ALERTS.length) return;
        var uids = [];
        ALERTS.forEach(function (a) { if (uids.indexOf(a.uid) < 0) uids.push(a.uid); });
        if (!uids.length) return;
        A().call('GetLastPrices', { instrumentId: uids }, { interactive: false }).then(function (d) {
            var q2n = A().q2n;
            (d.lastPrices || []).forEach(function (lp) {
                var uid = lp.instrumentUid || lp.figi;
                var px = q2n(lp.price) * bondKUid(uid);   // алерты живут в ₽
                if (!uid || !(px > 0)) return;
                checkAlertsAt(uid, px);
            });
        }).catch(function () {});
    }
    var bgTimer = null;
    function startBg() { if (!bgTimer) bgTimer = setInterval(bgTick, BG_MS); }
    function stopBg() { clearInterval(bgTimer); bgTimer = null; }
    function bgTick() {
        if (!alive()) { stopBg(); return; }
        if (document.visibilityState === 'visible') return;   // видимую вкладку ведут обычные таймеры
        pollOrders(true);
        pollAlertsBg();
    }
    // Переключение вкладки браузера: показали — возвращаем полный поллинг и
    // сразу подтягиваем данные (иначе первые секунды на экране висят цифры
    // минутной давности); спрятали — оставляем только фоновый такт.
    document.addEventListener('visibilitychange', function () {
        if (!alive()) { stopBg(); return; }
        if (document.visibilityState === 'visible') {
            // поллинг начинается ЗАНОВО: пока летит первый запрос, данные стары
            // законно — freshTick не должен принять это за обрыв связи
            T.pollSince = Date.now();
            pollOb(); pollOrders(); pollStatus(); pollPos(); pollMaxLots(); pollPortfolio();
        } else {
            startBg();
            bgTick();
        }
    });

    // ---------- судьба заявки: исполнилась или снята ----------
    // GetOrders отдаёт ТОЛЬКО активные, поэтому исполнение выглядит как
    // исчезновение строки — молча и незаметно. Пропавшую заявку дозапрашиваем
    // точечно (GetOrderState) и говорим пользователю, чем она кончилась.
    // Первый такт лишь ЗАПОМИНАЕТ картину: заявки, выставленные до открытия
    // терминала, не должны выстрелить очередью уведомлений.
    var seenOrders = {};   // счёт -> {id -> заявка}; счёта нет = первого такта ещё не было
    var FILL_ST = 'EXECUTION_REPORT_STATUS_FILL';
    var OFF_ST = 'EXECUTION_REPORT_STATUS_CANCELLED', REJ_ST = 'EXECUTION_REPORT_STATUS_REJECTED';
    // ОТПРАВЛЕННЫЕ ОТСЮДА помним отдельно (владелец 2026-12-28). Рыночная заявка
    // исполняется раньше, чем попадёт в список активных, и «пропасть» из него не
    // может: прежний разбор её не видел вовсе — ни метки на графике, ни стопа с
    // тейком. Здесь же живут заявки БЕЗ ОТВЕТА брокера: пока номера биржи нет,
    // искать их можно только по своему ключу (q: 1).
    var ownSent = {};    // id -> {uid, acc, px, lots, buy, at, q, tries}
    var fateBusy = {};   // запрос о судьбе уже летит
    var fateDone = {};   // судьба известна: второй раз не объявляем и не защищаем
    function trackOwn(id, x) { if (id && !fateDone[id]) ownSent[id] = x; }
    function traceOrders(acc, list) {
        var now = {}, ids = {};
        list.forEach(function (o) {
            if (!o.orderId) return;
            now[o.orderId] = o;
            // заявка жива при нас: её защита встанет сразу, без проверки «не поздно ли»
            if (pendingProt[o.orderId]) pendingProt[o.orderId].late = 0;
        });
        var was = seenOrders[acc] || {};   // снимок ДО подмены: в now пропавших заявок уже нет
        seenOrders[acc] = now;
        Object.keys(was).forEach(function (id) { ids[id] = was[id]; });
        Object.keys(ownSent).forEach(function (id) { if (ownSent[id].acc === acc && !ids[id]) ids[id] = null; });
        // защита, заказанная до перезагрузки страницы: заявка могла исполниться без нас
        Object.keys(pendingProt).forEach(function (id) {
            var p = pendingProt[id];
            if (p.acc !== acc || id in ids || now[id]) return;   // null в ids — тоже «уже следим»
            ownSent[id] = { uid: p.uid, acc: acc, px: 0, lots: 0, buy: p.side !== 'sell', q: p.q ? 1 : 0 };
            ids[id] = null;
        });
        Object.keys(ids).forEach(function (id) { if (!now[id]) resolveFate(id, ids[id], acc); });
    }
    // acc — счёт заявки: он мог перестать быть счётом терминала
    function resolveFate(id, was, acc) {
        if (!conn() || !accMine(acc) || fateDone[id] || fateBusy[id]) return;
        var own = ownSent[id];
        var body = { accountId: acc, orderId: id };
        if (own && own.q) body.orderIdType = 'ORDER_ID_TYPE_REQUEST';
        fateBusy[id] = 1;
        A().call('GetOrderState', body, { interactive: false }).then(function (o) {
            // после перезагрузки паспорта бумаги может не быть: без него сделка осталась
            // бы без названия, а лоты посчитались бы штуками
            var uid = (o && o.instrumentUid) || (was || {}).instrumentUid || (own || {}).uid || '';
            function same() { return o; }
            return uid && !instrMem[uid] ? fetchMeta(uid, true).then(same, same) : o;
        }).then(function (o) {
            delete fateBusy[id];
            if (accMine(acc) && o) settleFate(id, was, o, acc);
        }, function (e) {
            delete fateBusy[id];
            if (!accMine(acc)) return;
            // спросим ещё раз на следующем такте: раньше один сбой связи навсегда
            // терял судьбу заявки вместе с заказанной защитой
            var w = ownSent[id] || (ownSent[id] = {
                uid: (was || {}).instrumentUid || '', acc: acc, px: was ? ordPx(was, metaSlot(was.instrumentUid)) : 0,
                lots: +(was || {}).lotsRequested || 0, buy: !was || was.direction === 'ORDER_DIRECTION_BUY'
            });
            // считаем только ОТВЕТЫ брокера: обрыв связи и запертый токен — не ответ
            if (!e || e.locked || e.status === 429 || !(e.status >= 400 && e.status < 500)) return;
            w.tries = (w.tries || 0) + 1;
            // брокер такой заявки не знает: она до него не дошла. Не с первого раза —
            // свежая заявка могла ещё не лечь в его базу
            if (w.q && w.tries >= 2 && e.status === 404 && !e.ownCode && Date.now() - (w.at || 0) > 5000) {
                delete ownSent[id];
                protDrop(id);
                scnFlowNone(id);
            } else if (w.tries >= 12) {
                delete ownSent[id];
                if (pendingProt[id]) {
                    protDrop(id);
                    protLoud((instrMem[w.uid] || {}).ticker || '', 'брокер не ответил, чем кончилась заявка' + accWord(acc));
                }
            }
        });
    }
    // цена исполнения в ₽ за штуку. Брокер в разных ответах кладёт сюда разное:
    // среднюю за бумагу, её же умноженную на лоты, а у облигаций ещё и проценты от
    // номинала. Берём вариант, ближайший к цене самой заявки
    function fillPxRub(o, uid, ref) {
        var q2n = A().q2n, k = bondKUid(uid), list = [];
        var a = q2n(o.averagePositionPrice) || 0, e = q2n(o.executedOrderPrice) || 0;
        [a, e, e / Math.max(1, +o.lotsExecuted || 1)].forEach(function (p) {
            if (p > 0) { list.push(p); if (k !== 1) list.push(p * k); }
        });
        if (!list.length) return ref > 0 ? ref : 0;
        if (!(ref > 0)) return list[k !== 1 ? 1 : 0];
        return list.reduce(function (b, p) { return Math.abs(p - ref) < Math.abs(b - ref) ? p : b; });
    }
    // новость с другого счёта называет его: на экране сейчас не он
    function accWord(acc) { return acc === accId() ? '' : accName(acc); }
    // в журнале подключения счёт назван, если он не основной
    function accLog(acc) { return acc === (A().getConn() || {}).accountId ? '' : accName(acc); }
    function accName(acc) {
        var c = conn() || {}, a = (A().accountsKnown() || []).filter(function (x) { return x.id === acc; })[0];
        return a ? ' · ' + accShort(a) : acc === c.accountId ? ' · ' + accShort(c) : '';
    }
    // ответ о судьбе: из GetOrderState или прямо из ответа на отправку, если
    // заявка исполнилась сразу
    function settleFate(id, was, o, acc) {
        var own = ownSent[id] || {}, st = o.executionReportStatus, real = String(o.orderId || id);
        if (own.q && real !== id) {          // искали по своему ключу — теперь знаем номер биржи
            delete ownSent[id];
            ownSent[real] = own;
            protRekey(id, real);
            scnFlowRekey(id, real);
            id = real;
        }
        own.q = 0;
        var uid = o.instrumentUid || (was || {}).instrumentUid || own.uid || '';
        var lots = +o.lotsExecuted || 0;
        if (st !== FILL_ST && st !== OFF_ST && st !== REJ_ST) {   // жива — ждём дальше
            own.tries = 0;
            scnFlowLive(id, lots, fillPxRub(o, uid, own.px));
            return;
        }
        if (fateDone[id]) return;
        fateDone[id] = 1;
        delete ownSent[id];
        var ins = instrMem[uid] || {}, tk = ins.ticker || '';
        var buy = o.direction ? o.direction === 'ORDER_DIRECTION_BUY' : own.buy !== false;
        if (st === FILL_ST && !lots) lots = +o.lotsRequested || own.lots || 0;
        // карточка заявки уже показывает этот итог — второй раз тостом не говорим
        var quiet = scnFlowSees(id);
        if (lots > 0) {
            var px = fillPxRub(o, uid, own.px || (was ? ordPx(was, metaSlot(uid)) : 0));
            var txt = tk + ' · ' + (buy ? 'куплено ' : 'продано ') + nLots(lots) +
                (px > 0 ? ' по ' + fmtPx(px, { meta: ins }) + ' ₽' : '');
            A().logEvent('order_fill', txt + accLog(acc));
            announce((buy ? 'Покупка исполнена' : 'Продажа исполнена'), txt, quiet);
            // маркер «вы купили тут» на линии сцены — штуки, не лоты
            addFill(uid, px, lots * (ins.lot || 1), buy);
            scnFlowEnd(id, st, lots, px);
            armProtection(id, lots, tk);   // если к заявке заказывали защиту — ставим её
            // сделка появилась на счёте — история и лимиты устарели
            if (acc === accId()) { loadHist(true); pollPos(); pollPortfolio(); pollMaxLots(); }
            syncBrokerCard();
        } else {
            protDrop(id);   // заявка не исполнится — защита не понадобится
            if (st === OFF_ST) A().logEvent('order_cancel', tk + ' · заявка снята' + accLog(acc));
            else {
                A().logEvent('order_error', tk + ' · заявка отклонена биржей' + accLog(acc));
                announce('Заявка отклонена', tk + ' · биржа не приняла заявку' + accWord(acc), quiet);
            }
            scnFlowEnd(id, st, 0, 0, o.message);
        }
    }
    // ---------- отказ брокера словами (экран 11, карточка d) ----------
    // Причина — словами человека; код ошибки — в раскрываемой подсказке, для
    // письма в поддержку. Деньги при отказе не списываются — говорим прямо.
    var ERR_WORDS = [
        [/30042|недостаточно средств|insufficient/i, 'Недостаточно средств на счёте. Деньги не списаны.'],
        [/30079|не.?доступен для торг|instrument .*unavailable/i, 'Бумага сейчас недоступна для торгов.'],
        [/30027|торги.*приостановлен|not available for trading/i, 'Торги по бумаге приостановлены биржей.'],
        [/30081|аукцион/i, 'Идёт аукцион — рыночная заявка невозможна, поставьте лимитку.'],
        [/минимальн.*шаг|min.?price.?increment|30057/i, 'Цена не ложится на шаг инструмента — тикет подставит ближайшую.'],
        [/лот|lot|30063/i, 'Количество не кратно лоту этой бумаги.'],
        [/лимит.*заявок|too many|429/i, 'Слишком много заявок подряд — подождите минуту.'],
        [/токен|unauthorized|401|40003/i, 'Брокер не узнал токен — проверьте подключение в кабинете.']
    ];
    function humanErr(msg) {
        for (var i = 0; i < ERR_WORDS.length; i++) if (ERR_WORDS[i][0].test(msg)) return ERR_WORDS[i][1];
        return 'Брокер не принял заявку. Деньги не списаны — попробуйте ещё раз или уточните параметры.';
    }

    // ---------- частичное исполнение (экран 10, карточка 5) ----------
    // Лимитка стоит в стакане, а часть уже откушена: говорим ОДИН РАЗ на
    // изменение исполненного, не каждый тик. Купленное — в портфеле сразу.
    var partialSeen = {};   // счёт -> {orderId -> lotsExecuted, о которых уже сказали}; счёта нет = первого такта ещё не было
    function tracePartials(acc, list) {
        // исполненное до открытия терминала — не новость: первый такт только запоминает
        var now = {}, first = !partialSeen[acc], was0 = partialSeen[acc] || {};
        list.forEach(function (o) {
            if (!o.orderId) return;
            var done = +o.lotsExecuted || 0, req = +o.lotsRequested || 0;
            if (!(done > 0) || done >= req) return;
            now[o.orderId] = done;
            if (first || done <= (was0[o.orderId] || 0)) return;
            var tk = (instrMem[o.instrumentUid] || {}).ticker || '';
            announce('Частичное исполнение',
                tk + ': исполнено ' + done + ' из ' + req + ' лотов — остаток стоит в заявке' + accWord(acc), scnFlowSees(o.orderId));
            scnFlowLive(o.orderId, done, fillPxRub(o, o.instrumentUid, ordPx(o, metaSlot(o.instrumentUid))));
        });
        partialSeen[acc] = now;
    }
    // Отмена частично исполненной — свой диалог: разбивка по мокапу (комиссия
    // только с исполненного) и честный выбор «оставить / отменить остаток».
    // Отмена остатка не трогает купленное.
    window.pftScCancelPart = function (orderId) {
        var o = null;
        T.orders.forEach(function (x) { if (x.orderId === orderId) o = x; });
        if (!o) { toast('Заявка уже исполнена или снята', true); return; }
        var done = +o.lotsExecuted || 0, req = +o.lotsRequested || 0;
        if (!(done > 0)) { window.pftCancel(orderId); return; }   // чистая — прежний путь
        var ms = metaSlot(o.instrumentUid);
        var ins = instrMem[o.instrumentUid] || {};
        var lot = ins.lot || 1;
        var px = ordPx(o, ms);
        var buy = o.direction === 'ORDER_DIRECTION_BUY';
        var doneQty = done * lot, sum = px * doneQty;
        var fee = feeOf(sum);
        var m = openModal({ id: 'btConfirmOv', card: '<div class="bk-card bk-card-pin btr-cf" role="dialog" aria-modal="true">' +
            '<div class="bk-title">Исполнено ' + doneQty.toLocaleString('ru-RU') + ' из ' +
                (req * lot).toLocaleString('ru-RU') + ' × ' + esc(ins.ticker || '') + '</div>' +
            '<div class="btr-note">Лимитка ' + fmtPx(px, ms) + ' стоит в стакане; ' +
                (buy ? 'купленные' : 'проданные') + ' ' + doneQty.toLocaleString('ru-RU') +
                ' уже в портфеле. Остаток можно снять в любой момент.</div>' +
            '<div class="bk-kv"><span>Исполнено ' + doneQty.toLocaleString('ru-RU') + ' × ' + fmtPx(px, ms) + ' ₽</span><b class="bk-mono">' +
                fmtKop(sum) + '</b></div>' +
            '<div class="bk-kv"><span>Комиссия с исполненного</span><b class="bk-mono">≈ ' + fmtKop(fee) + '</b></div>' +
            '<div class="bk-kv"><span>Осталось в заявке</span><b class="bk-mono">' +
                ((req - done) * lot).toLocaleString('ru-RU') + ' шт</b></div>' +
            '<div class="bk-kv"><span>' + (buy ? 'Списано сейчас' : 'Пришло сейчас') + '</span><b class="bk-mono">' +
                fmtKop(buy ? sum + fee : sum - fee) + '</b></div>' +
            '<div class="btr-note">Отмена остатка не трогает ' + (buy ? 'купленное' : 'проданное') +
                ': комиссия — только с исполненной части.</div>' +
            '<div class="bk-foot"><button type="button" class="bk-btn bk-btn-pri" id="btCfNo">Оставить заявку</button>' +
            '<button type="button" class="bk-btn" id="btCfYes">Отменить остаток</button></div></div>' });
        m.el.querySelector('#btCfNo').addEventListener('click', m.close);
        m.el.querySelector('#btCfYes').addEventListener('click', function () {
            m.close();
            var c = conn(); if (!c) return;
            A().call('CancelOrder', { accountId: c.accountId, orderId: orderId }).then(function () {
                A().logEvent('order_cancel', 'остаток частично исполненной заявки снят' + accLog(c.accountId));
                toast('Остаток снят — исполненная часть в портфеле');
                pollOrders(); pollPos();
            }, function (e) { toast(e.message, true); });
        });
    };

    // ---------- брекет: защита позиции стопом и тейком ----------
    // У Т-Инвестиций НЕТ родного OCO: две стоп-заявки живут независимо, и после
    // срабатывания одной вторая осталась бы висеть — на продажу бумаг, которых
    // уже нет. Поэтому связку ведёт терминал:
    //   1) при отправке основной заявки запоминаем «что поставить после неё»;
    //   2) исполнилась (settleFate) → выставляем стоп и тейк на исполненный объём;
    //   3) одна из пары пропала из GetStopOrders → снимаем вторую.
    // И заказ, и пары переживают перезагрузку, но НЕ работают при закрытой
    // вкладке — об этом прямо сказано в проверке заявки, обещать больше нельзя.
    //
    // ЗАКАЗ ЖДЁТ БИРЖЕВОЙ НОМЕР ЗАЯВКИ (владелец 2026-12-28). Раньше он лежал под
    // нашим ключом идемпотентности, а искали его по номеру биржи — это разные
    // числа, и на живом счёте стоп с тейком не вставали никогда. Сейчас заказ
    // перекладывается на номер биржи, как только брокер его назвал (protRekey).
    var BRACKETS_KEY = 'bt_brackets_v1', PEND_KEY = 'bt_pend_prot_v1';
    // id заявки -> {uid, side, sl, tp, acc, q: 1 — id пока наш ключ, extra: лоты,
    // исполненные до переноса цены, late: 1 — заказ пережил перезагрузку}
    var pendingProt = {};
    var BRACKETS = [];      // выставленные пары: {uid, slId, tpId, ts, acc}
    function loadBrackets() {
        var o = null, p = null;
        try { o = JSON.parse(localStorage.getItem(BRACKETS_KEY) || 'null'); } catch (e) {}
        try { p = JSON.parse(localStorage.getItem(PEND_KEY) || 'null'); } catch (e) {}
        if (Array.isArray(o)) {
            BRACKETS = o.filter(function (b) {
                return b && typeof b === 'object' && normId(b.uid) && normId(b.slId) && normId(b.tpId);
            }).slice(0, 40).map(function (b) {
                // у пар прежнего формата счёт не записан — они заведены на текущем
                return { uid: normId(b.uid), slId: normId(b.slId), tpId: normId(b.tpId), ts: +b.ts || 0, acc: normId(b.acc) || accId() };
            });
        }
        if (p && typeof p === 'object') Object.keys(p).slice(0, 40).forEach(function (id) {
            var x = p[id];
            if (!normId(id) || !x || typeof x !== 'object' || !normId(x.uid) || !(+x.sl > 0 || +x.tp > 0)) return;
            pendingProt[id] = { uid: normId(x.uid), side: x.side === 'sell' ? 'sell' : 'buy', sl: +x.sl || 0, tp: +x.tp || 0,
                acc: normId(x.acc), q: x.q ? 1 : 0, extra: Math.max(0, Math.floor(+x.extra || 0)), late: 1 };
        });
    }
    function saveBrackets() {
        try { localStorage.setItem(BRACKETS_KEY, JSON.stringify(BRACKETS.slice(0, 40))); } catch (e) {}
    }
    function savePend() { try { localStorage.setItem(PEND_KEY, JSON.stringify(pendingProt)); } catch (e) {} }
    function protDrop(id) { if (id && pendingProt[id]) { delete pendingProt[id]; savePend(); if (sceneLive()) scnKLv(); } }
    function protRekey(from, to) {
        var p = pendingProt[from];
        if (!p || !to) return;
        delete pendingProt[from];
        p.q = 0;
        pendingProt[to] = p;
        savePend();
        if (sceneLive()) scnKLv();
    }
    // позиция осталась без защиты — это должно быть слышно
    function protLoud(tk, why) {
        A().logEvent('order_error', tk + ' · стоп и тейк не поставлены: ' + why);
        announce('Позиция без защиты', tk + ': стоп и тейк не поставлены — ' + why, false, true);
    }
    // Повис ответ — повторяем один раз с ТЕМ ЖЕ ключом: дубля брокер не создаст.
    // Отказ брокера повторять незачем, он уже дал ответ
    function postStop(body) {
        body.orderId = genOrderId();
        return A().call('PostStopOrder', body).catch(function (e) {
            if (!e || !(e.status === 0 || e.status >= 500)) throw e;
            return new Promise(function (ok) { setTimeout(ok, 1500); })
                .then(function () { return A().call('PostStopOrder', body); });
        });
    }
    // защита ставится на ИСПОЛНЕННЫЙ объём: заявка могла исполниться частично,
    // и защищать надо то, что реально куплено. Счёт — счёт ЗАЯВКИ (p.acc), какой бы ни
    // стоял сейчас на экране
    function armProtection(id, lots, tk) {
        var p = pendingProt[id];
        if (!p || !conn() || !accMine(p.acc)) return;
        delete pendingProt[id];
        savePend();
        lots = Math.max(0, Math.floor(lots || 0)) + (p.extra || 0);
        if (!lots) return;
        if (!p.late) { protPlace(id, p, lots, tk); return; }
        // ЗАЯВКА ИСПОЛНИЛАСЬ БЕЗ НАС: страница была закрыта. Цена могла уйти за
        // уровень (стоп сработал бы в ту же секунду), а бумаги — быть уже проданы.
        // Сначала смотрим, потом ставим; иначе говорим вслух и решает человек
        Promise.all([
            fetchMeta(p.uid, true),
            A().call('GetLastPrices', { instrumentId: [p.uid] }, { interactive: false }),
            A().call('GetPositions', { accountId: p.acc }, { interactive: false })
        ]).then(function (rs) {
            var lp = (rs[1].lastPrices || [])[0] || {}, k = bondKUid(p.uid);
            var px = (A().q2n(lp.price) || 0) * k, have = 0, m = { meta: instrMem[p.uid] || null };
            tk = tk || (m.meta || {}).ticker || '';
            (rs[2].securities || []).forEach(function (x) { if (x.instrumentUid === p.uid) have = +x.balance || 0; });
            var buy = p.side !== 'sell';
            var past = px > 0 && ((p.sl > 0 && (buy ? px <= p.sl : px >= p.sl)) || (p.tp > 0 && (buy ? px >= p.tp : px <= p.tp)));
            if (buy && have < lots * ((m.meta || {}).lot || 1)) protLoud(tk, 'этих бумаг на счёте уже нет' + accWord(p.acc));
            else if (past) protLoud(tk, 'пока терминал был закрыт, цена ушла за ваш уровень, сейчас ' + fmtPx(px, m) + ' ₽' + accWord(p.acc));
            else protPlace(id, p, lots, tk);
        }, function () { protLoud(tk, 'брокер не ответил, поставьте их из тикета' + accWord(p.acc)); });
    }
    function protPlace(id, p, lots, tk) {
        // защита закрывает позицию — значит, идёт ПРОТИВ основной сделки
        var dir = p.side === 'sell' ? 'STOP_ORDER_DIRECTION_BUY' : 'STOP_ORDER_DIRECTION_SELL';
        var pair = { uid: p.uid, slId: '', tpId: '', ts: 0, acc: p.acc };
        var bk = bondKUid(p.uid), jobs = [], done = [], bad = [];   // облигации: уровни в ₽ → брокеру в %
        function place(px, type, key, word) {
            if (!(px > 0)) return;
            var txt = word + ' ' + fmtPx(px, metaSlot(p.uid));
            jobs.push(postStop({
                accountId: p.acc, instrumentId: p.uid, quantity: String(lots),
                direction: dir, stopPrice: A().n2q(px / bk), stopOrderType: type,
                expirationType: 'STOP_ORDER_EXPIRATION_TYPE_GOOD_TILL_CANCEL'
            }).then(function (r) { pair[key] = String((r && r.stopOrderId) || ''); done.push(txt); },
                function (e) { bad.push(txt + (e && e.message ? ' (' + String(e.message).slice(0, 90) + ')' : '')); }));
        }
        place(p.sl, 'STOP_ORDER_TYPE_STOP_LOSS', 'slId', 'стоп');
        place(p.tp, 'STOP_ORDER_TYPE_TAKE_PROFIT', 'tpId', 'тейк');
        if (!jobs.length) return;
        scnFlowProt(id, 'wait');
        Promise.all(jobs).then(function () {
            // одна нога — связывать нечего, но заявка выставлена и это уже польза
            pair.ts = Date.now();   // судить о паре можно по спискам, запрошенным ПОСЛЕ этого
            if (pair.slId && pair.tpId) { BRACKETS.push(pair); saveBrackets(); }
            if (done.length) A().logEvent('order_submit', tk + ' · защита: ' + done.join(' / ') + accLog(p.acc));
            if (bad.length) {
                A().logEvent('order_error', tk + ' · защита не встала: ' + bad.join(' / ') + accLog(p.acc));
                announce('Позиция без защиты', tk + ': не удалось поставить ' + bad.join(' и ') + ' — поставьте вручную' + accWord(p.acc), scnFlowSees(id), true);
            } else if (!scnFlowSees(id)) toast('Защита выставлена: ' + done.join(' и ') + ', ' + nLots(lots) + accWord(p.acc));
            scnFlowProt(id, bad.length ? 'bad' : 'ok', !!pair.slId, !!pair.tpId);
            pollOrders();
        });
    }
    // одна нога пары исчезла (сработала или снята в приложении брокера) — снимаем
    // вторую. at — когда ЗАПРОСИЛИ список: ответ, улетевший раньше, чем встала
    // пара, её ещё не знает, и по нему она выглядела бы сработавшей
    function reconcileBrackets(at, acc, stops) {
        if (!BRACKETS.length || !conn()) return;
        var live = {};
        stops.forEach(function (o) { live[o.stopOrderId] = 1; });
        var keep = BRACKETS.filter(function (b) {
            if (b.acc !== acc || !(b.ts < at) || b.hold) return true;   // чужой счёт, рано судить или стоп переносят
            var sl = live[b.slId], tp = live[b.tpId];
            if (sl && tp) return true;                       // обе на месте — ждём
            if (!sl && !tp) return false;                    // обеих нет — пара отработала
            var orphan = sl ? b.slId : b.tpId;
            b.hold = 1;
            A().call('CancelStopOrder', { accountId: acc, stopOrderId: orphan }).then(function () {
                bracketDrop(b);
                A().logEvent('order_cancel', 'парная заявка снята (сработала защита)' + accLog(acc));
                toast('Сработал' + (sl ? ' тейк — стоп снят' : ' стоп — тейк снят') + accWord(acc));
                pollOrders();
            }, function () {
                // не сняли — пробуем на следующем такте; раньше пару забывали сразу, и
                // вторая заявка оставалась на бирже на продажу уже проданных бумаг
                b.hold = 0;
                b.tries = (b.tries || 0) + 1;
                if (b.tries < 6) return;
                bracketDrop(b);
                announce('Снимите заявку вручную', ((instrMem[b.uid] || {}).ticker || '') + ': сработал ' +
                    (sl ? 'тейк, а стоп' : 'стоп, а тейк') + ' снять не удалось — снимите его вручную' + accWord(acc), false, true);
            });
            return true;
        });
        if (keep.length !== BRACKETS.length) { BRACKETS = keep; saveBrackets(); }
    }
    function bracketDrop(b) {
        BRACKETS = BRACKETS.filter(function (x) { return x !== b; });
        saveBrackets();
    }
    function bracketOf(stopId) {
        return BRACKETS.filter(function (b) { return b.slId === stopId || b.tpId === stopId; })[0] || null;
    }

    // ---------- сделка → карточка портфеля ----------
    // Замыкает петлю «торгую в терминале → вижу в „Моих портфелях“»: без этого
    // купленное доезжало до трекера только следующим плановым синком.
    // ВАЖНО: свою запись о сделке мы НЕ пишем. У брокерской карточки жёсткое
    // разделение источников (см. portfolios-broker-pf.js): количество бумаг
    // всегда из GetPortfolio, лоты и журнал — из GetOperations. Ручная вставка
    // сделки продублировалась бы, как только разбор истории дойдёт до неё сам.
    // Поэтому мы лишь ТОРОПИМ оба штатных синка (force снимает их троттлы).
    // Биржа проводит сделку не мгновенно — даём ей секунду форы.
    function syncBrokerCard() {
        if (!PF.brokerPfAlive || !PF.brokerPfAlive()) return;
        setTimeout(function () {
            try {
                if (PF.brokerPfSync) PF.brokerPfSync(true);
                if (PF.brokerPfOpsSync) PF.brokerPfOpsSync(true);
            } catch (e) { /* тихо: штатный синк подберёт сделку сам */ }
        }, 1200);
    }

    // Уведомление о СВОЕЙ сделке — только локально. Брокерские данные в этом
    // проекте не покидают устройство (cloud-sync.LOCAL_ONLY), а модуль звоночка
    // раздаёт оповещения ЧЕРЕЗ СЕРВЕР (таблица notifications в Supabase) — писать
    // туда состав сделок значило бы отправить торговую активность в облако.
    // Поэтому: вкладка на глазах — тост, вкладка в фоне — браузерное уведомление
    // (тем же флагом notifyBrowser, которым пользователь уже управляет в профиле).
    var noticeSeq = 0;
    function notifyOn() {
        if (!('Notification' in window) || Notification.permission !== 'granted') return false;
        try { return !!(JSON.parse(localStorage.getItem('profile_settings_v1') || '{}') || {}).notifyBrowser; }
        catch (e) { return false; }
    }
    // Точка в заголовке вкладки: исполнение в фоне не должно пропасть, даже
    // если пуш выключен. Снимается при возврате на вкладку (мокап 10, пин 5).
    function titleDot() {
        if (!document.hidden) return;
        if (!/^● /.test(document.title)) document.title = '● ' + document.title;
    }
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden && /^● /.test(document.title)) {
            document.title = document.title.replace(/^● /, '');
        }
    });
    // quiet — итог уже стоит в карточке заявки, тост был бы вторым голосом об одном;
    // loud — плохая новость: тост красный, в звоночке — «внимание»
    function announce(title, body, quiet, loud) {
        // событие терминала — в звоночек сайта (локальный слой msNotify.local:
        // брокерский контур не уходит в облачную таблицу notifications)
        if (window.msNotify && window.msNotify.local) {
            window.msNotify.local(loud ? 'warn' : /исполнен|куплено|продано/i.test(title + body) ? 'success' : 'info', title, body);
        }
        titleDot();
        if (!document.hidden) { if (!quiet) toast(body, loud); return; }
        if (!notifyOn()) { toast(body, loud); return; }
        // tag РАЗНЫЙ у разных событий: с общим тегом второе уведомление молча
        // затирало бы первое, и две сделки подряд выглядели бы как одна.
        // Без icon: модуль звоночка тоже его не ставит, а битый путь дал бы
        // пустой квадрат вместо иконки сайта.
        try {
            var nt = new Notification(title, { body: body, tag: 'pft-' + (++noticeSeq) });
            // клик возвращает на вкладку терминала — иначе уведомление сообщает
            // о сделке и не даёт на неё посмотреть
            nt.onclick = function () {
                try { window.focus(); } catch (e2) {}
                try { nt.close(); } catch (e2) {}
            };
        } catch (e) { toast(body); }
    }
    // Свободные рубли из ответа GetPositions. Ответ пришёл, а рублей в нём нет — значит, на
    // счёте ноль, а не «неизвестно»: раньше терминал молчал о недостаче на пустом счёте
    function freeRub(d) {
        var rub = ((d && d.money) || []).filter(function (m) {
            return String(m.currency || '').toLowerCase() === 'rub';
        })[0];
        return rub ? A().q2n(rub) : 0;
    }
    // свободные деньги и остатки бумаг — для референсов «доступно» и «свободно»
    function pollPos() {
        if (!awake()) return;
        var c = conn(); if (!c) return;
        var acc = c.accountId;
        A().call('GetPositions', { accountId: acc }, { interactive: false }).then(function (d) {
            if (accId() !== acc) return;   // пока летел ответ, выбрали другой счёт
            var secs = {};
            (d.securities || []).forEach(function (s) {
                var units = +s.balance || 0;
                if (s.instrumentUid) secs[s.instrumentUid] = units;
                if (s.figi) secs[s.figi] = units;
            });
            T.pos = { money: freeRub(d), secs: secs };
            liveSlots().forEach(repaintTicketBits);
            fsRepaintBits();   // «свободно» в полосе полноэкранного режима
        }).catch(function () { /* тихо: рефы просто не покажутся */ });
    }
    // ---------- лимиты «сколько можно купить/продать» ----------
    // Считает брокер, а не мы: у него на руках маржа, плечо, заблокированное
    // под уже выставленными заявками и ограничения по инструменту. Для
    // лимитной заявки лимит зависит от ЦЕНЫ — передаём ту, что в тикете.
    // Метод могут не отдать (права, песочница) — после двух подряд отказов
    // перестаём спрашивать и живём на локальной прикидке (тот же приём, что с
    // глубиной стакана у obAsk).
    var maxLotsFails = 0, maxLotsOff = false;
    function pollMaxLots(only) {
        if (maxLotsOff || !awake()) return;
        var c = conn(); if (!c) return;
        var acc = c.accountId;
        var list = only ? [slotNo(only)] : liveSlots();
        list.forEach(function (n) {
            var s = S(n);
            if (!s.uid) return;
            var body = { accountId: acc, instrumentId: s.uid };
            var px = s.kind === 'limit' ? +s.price : 0;
            if (px > 0) body.price = A().n2q(px / bondK(s));   // облигации: ₽ → %
            var u0 = s.uid, g0 = s.gen || 0;
            A().call('GetMaxLots', body, { interactive: false }).then(function (d) {
                var s2 = slotAlive(n, u0, g0); if (!s2 || accId() !== acc) return;   // лимиты чужой бумаги или счёта
                maxLotsFails = 0;
                var bl = d.buyLimits || {}, sl = d.sellLimits || {};
                // берём лимиты СВОИХ средств, не маржинальные: «доступно» должно
                // означать «на свои», иначе кнопка молча предлагает влезть в долг
                s2.max = {
                    buy: Math.max(0, Math.floor(+bl.buyMaxLots || 0)),
                    sell: Math.max(0, Math.floor(+sl.sellMaxLots || 0)),
                    ts: Date.now()
                };
                repaintTicketBits(n);
            }).catch(function () {
                var s2 = slotAlive(n, u0, g0); if (!s2 || accId() !== acc) return;   // и отказ тоже не её
                if (++maxLotsFails >= 2) maxLotsOff = true;
                s2.max = null;
                repaintTicketBits(n);
            });
        });
    }
    // лента — только у РАЗВЁРНУТЫХ: свёрнутая никому не видна, а запрос стоит
    // столько же, сколько стакан (на четырёх слотах это заметная разница)
    function pollTape(only) {
        if (!awake()) return;
        var list = only ? [slotNo(only)] : liveSlots();
        list.forEach(function (n) {
            var s = S(n);
            // лента-пульс сцены: на «Разгоне»+ активной бумаге лента нужна всегда
            if (!s.uid || (!s.tapeOpen && !fsOn() && !scnTapeWants(n))) return;
            var now = Date.now();
            var u0 = s.uid, g0 = s.gen || 0;
            A().call('GetLastTrades', {
                instrumentId: s.uid,
                from: new Date(now - 15 * 60000).toISOString(),
                to: new Date(now).toISOString()
            }, { interactive: false }).then(function (d) {
                var s2 = slotAlive(n, u0, g0); if (!s2) return;
                // 20 — с запасом на раскрытый блок карточного стакана (16)
                s2.tape = (d.trades || []).slice(-20).reverse();
                var el = dqs('Tape', n);
                if (el) el.innerHTML = tapeHtml(s2);
                var cnt = dqs('TapeCnt', n);
                if (cnt) cnt.textContent = tapeCnt(s2);
            }).catch(function () {});
        });
    }
    // ---------- история исполненных сделок ----------
    // Не в поллинге: GetOperations тяжелее рыночных методов и лимитируется
    // отдельно. Грузим по входу во вкладку «История», по кнопке «обновить» и
    // после собственного исполнения — этого хватает, чтобы список не отставал.
    var BUY_OPS = { OPERATION_TYPE_BUY: 1, OPERATION_TYPE_BUY_CARD: 1, OPERATION_TYPE_BUY_MARGIN: 1 };
    var SELL_OPS = { OPERATION_TYPE_SELL: 1, OPERATION_TYPE_SELL_CARD: 1, OPERATION_TYPE_SELL_MARGIN: 1 };
    function loadHist(force) {
        if (!A() || !conn()) return;
        if (T.histBusy) return;
        if (!force && T.histTs && Date.now() - T.histTs < HIST_TTL) return;
        T.histBusy = true; T.histErr = '';
        repaintHist();
        var now = Date.now(), acc = accId();
        // не A().getOperations: тот всегда спрашивает основной счёт подключения
        A().call('GetOperations', {
            accountId: acc, state: 'OPERATION_STATE_EXECUTED',
            from: new Date(now - HIST_DAYS * 86400000).toISOString(), to: new Date(now).toISOString()
        }).then(function (res) {
            var ops = (res && res.operations) || [];
            var q2n = A().q2n;
            // комиссия приходит ОТДЕЛЬНОЙ операцией со ссылкой на родителя;
            // связь мягкая — не сошлась, просто не покажем комиссию
            var fees = {};
            ops.forEach(function (o) {
                if (o.operationType === 'OPERATION_TYPE_BROKER_FEE' && o.parentOperationId)
                    fees[o.parentOperationId] = (fees[o.parentOperationId] || 0) + Math.abs(q2n(o.payment));
            });
            var rows = [];
            ops.forEach(function (o) {
                var buy = BUY_OPS[o.operationType] === 1, sell = SELL_OPS[o.operationType] === 1;
                if (!buy && !sell) return;
                var qty = Math.abs(Number(o.quantity) || 0);
                var price = q2n(o.price);
                var ts = Date.parse(o.date) || 0;
                if (!(qty > 0) || !(price > 0) || !ts) return;
                rows.push({
                    key: o.instrumentUid || o.figi || '', instrumentUid: o.instrumentUid, figi: o.figi,
                    buy: buy, qty: qty, price: price, ts: ts,
                    sum: Math.abs(q2n(o.payment)) || price * qty,
                    fee: Math.round((fees[o.id] || 0) * 100) / 100,
                    cur: String((o.price && o.price.currency) || 'rub').toLowerCase(),
                    ticker: '', meta: null
                });
            });
            rows.sort(function (a, b) { return b.ts - a.ts; });
            rows = rows.slice(0, HIST_MAX);
            // названия спрашиваем только у показанных строк
            return A().resolveInstruments(rows).then(function (cache) {
                if (accId() !== acc) return;   // выбрали другой счёт: его история летит своим запросом
                rows.forEach(function (r) {
                    var ins = (cache && cache[r.key]) || instrMem[r.key] || null;
                    r.ticker = (ins && ins.ticker) || (r.key || '').slice(0, 8) || '—';
                    // шаг цены знаем только для бумаг, побывавших в слотах;
                    // для остальных fmtPx возьмёт свой разумный дефолт
                    r.meta = instrMem[r.key] || null;
                });
                T.hist = rows;
                T.histTs = Date.now();
                T.histBusy = false;
                repaintHist();
            });
        }).catch(function (e) {
            if (accId() !== acc) return;
            T.histBusy = false;
            T.histErr = (e && e.message) || 'Историю получить не удалось';
            repaintHist();
        });
    }
    function repaintHist() {
        if (T.otab === 'hist') repaintOrders();
        else if (dockTab === 'hist') scnDockPaint();
    }
    function pollStatus() {
        if (!stillHere()) return;
        liveSlots().forEach(function (n) {
            var s = S(n);
            if (!s.uid) return;
            var u0 = s.uid, g0 = s.gen || 0;
            A().call('GetTradingStatus', { instrumentId: s.uid }, { interactive: false }).then(function (d) {
                var s2 = slotAlive(n, u0, g0); if (!s2) return;
                s2.status = d;
                repaintWarns(n);
                var el = dqs('Instr', n);
                if (el && s2.meta) el.innerHTML = instrHtml(s2, n);
            }).catch(function () {});
        });
    }
    function fetchMeta(uid, quiet) {
        // quiet = дорезолв из пуллера заявок: PIN-модалку звать не имеет права
        return A().call('GetInstrumentBy', { idType: 'INSTRUMENT_ID_TYPE_UID', id: uid }, quiet ? { interactive: false } : undefined).then(function (d) {
            var i = d.instrument || {};
            var kind = String(i.instrumentType || i.instrumentKind || '');
            var nom = A().q2n(i.nominal) || 0;
            // шаг цены облигации приходит в процентах — храним СРАЗУ в рублях
            // (0,01 % × номинал/100), как и все цены сцены (см. bondKOf)
            var k = bondKOf({ kind: kind, nom: nom });
            instrMem[uid] = {
                uid: uid, ticker: i.ticker || '', name: i.name || '', figi: i.figi || '',
                lot: +i.lot || 1, minInc: (A().q2n(i.minPriceIncrement) || 0.01) * k,
                // для тикета: НКД за штуку (он в РУБЛЯХ и у API) и вид бумаги.
                // У акций НКД нет и поле не придёт — тогда 0, и формула полной
                // цены схлопывается до «цена + комиссия», как и должна
                aci: A().q2n(i.aciValue) || 0,
                nom: nom,
                kind: kind
            };
            if (!quiet) return instrMem[uid];
            repaintOrders();
            return instrMem[uid];
        });
    }
    // паспорт из localStorage мог протухнуть (сплит, смена лотности) — сверяем
    // с сервером на первом же живом такте и молча обновляем карточки слота
    function refreshStaleMeta() {
        liveSlots().forEach(function (n) {
            var s = S(n);
            if (!s.metaStale || !s.uid) return;
            s.metaStale = false;
            fetchMeta(s.uid).then(function (m) {
                if (!m || !m.ticker) return;
                var was = s.meta || {};
                s.meta = m;
                saveSlots();
                if (was.lot !== m.lot || was.minInc !== m.minInc || was.ticker !== m.ticker) repaintSlot(n);
            }, function () { /* тихо: работаем с сохранённым паспортом */ });
        });
    }

    // ---------- таймеры ----------
    function startPolling() {
        // Зовётся из КАЖДОГО цикла рендера (pftAfterRender), в том числе с
        // фонового тика котировок. Таймеры от повтора защищены, но «чистый
        // лист» и стартовый залп из 7 запросов — только когда поллинг реально
        // начинается: иначе каждый ре-рендер сбрасывал гвард тоста (и «связь
        // потеряна» повторялась заново), а залп дёргал брокера впустую.
        var fresh = !T.obTimer;
        if (!T.obTimer) T.obTimer = setInterval(pollOb, POLL_MS.ob);
        if (!T.ordTimer) T.ordTimer = setInterval(pollOrders, POLL_MS.orders);
        if (!T.stTimer) T.stTimer = setInterval(pollStatus, POLL_MS.status);
        if (!T.tapeTimer) T.tapeTimer = setInterval(function () { pollTape(); }, POLL_MS.tape);
        // лимиты идут в такт с позициями: обе цифры отвечают на один вопрос
        // «сколько я могу», и дёргать брокера отдельным таймером незачем
        if (!T.posTimer) T.posTimer = setInterval(function () { pollPos(); pollMaxLots(); pollPortfolio(); }, POLL_MS.pos);
        // такт свежести сети не касается — сверяет часы с последним успехом
        if (!T.freshTimer) T.freshTimer = setInterval(freshTick, POLL_MS.fresh);
        // каждый заход в терминал начинается с чистого листа: иначе тревога,
        // взведённая в прошлый раз, отзовётся «связь восстановлена» на пустом месте
        if (fresh) {
            T.pollSince = Date.now();
            T.linkWarned = false;
        }
        // фоновый такт живёт рядом с обычными и сам пропускает ходы, пока
        // вкладка на экране: так он уже на месте, когда с неё уходят
        startBg();
        refreshStaleMeta();
        acctSync();
        if (fresh) {
            pollOb(); pollOrders(); pollStatus(); pollTape(); pollPos(); pollMaxLots(); pollPortfolio();
            accLoad();
        }
    }
    function stopPolling() {
        clearInterval(T.obTimer); clearInterval(T.ordTimer); clearInterval(T.stTimer);
        clearInterval(T.tapeTimer); clearInterval(T.posTimer); clearInterval(T.freshTimer);
        T.obTimer = T.ordTimer = T.stTimer = T.tapeTimer = T.posTimer = T.freshTimer = null;
        stopBg();
    }
    // зовётся из цикла рендера portfolios.js: включает/гасит поллинг по месту
    function pftAfterRender() {
        // Сцена «Эволюции» живёт без карточек терминала (.btr-card), но данные
        // ей нужны те же — стакан для цены, портфель для чипов позиций
        if (sceneLive()) {
            sxWire(); scnFit(); scnHeroObserve(); startPolling();
            scnKMount();   // свечи сцены: движок и канвас переживают ре-рендер
            return;
        }
        var live = document.querySelector('#panel-portfolios.active .btr-card');
        if (live && tradeReady()) { wire(); fitObserve(); fitSoon(); startPolling(); }
        else { if (fitRO) fitRO.disconnect(); stopPolling(); }
    }

    // ---------- обработчики ----------
    // крупные инпуты тикета сидят в строке с суффиксом — ширина по содержимому
    function fitBig(inp) {
        if (!inp) return;
        var len = String(inp.value || inp.placeholder || '').length;
        inp.style.width = (Math.max(1, len) + 0.7) + 'ch';
    }
    var saveT = null;
    function saveSoon() { clearTimeout(saveT); saveT = setTimeout(saveSlots, 400); }
    // Слот у инпута берём из data-slot карточки, а не из замыкания: карточки
    // перерисовываются целиком, и старое замыкание указывало бы в пустоту.
    function wire() {
        liveSlots().forEach(function (n) { wireSlot(n); });
    }
    var searchT = {};
    // цену правят посимвольно, а GetMaxLots — запрос к брокеру: ждём паузы в
    // наборе, иначе на «312,45» уйдёт пять запросов вместо одного
    var maxT = {};
    function maxSoon(n) {
        clearTimeout(maxT[n]);
        maxT[n] = setTimeout(function () { pollMaxLots(n); }, 700);
    }
    function wireSlot(n) {
        var s = S(n);
        var se = dqs('Search', n);
        if (se && !se._wired) {
            se._wired = true;
            se.addEventListener('input', function () {
                s.searchQ = se.value.trim();
                clearTimeout(searchT[n]);
                if (s.searchQ.length < 2) { renderDrop(n, []); return; }
                searchT[n] = setTimeout(function () {
                    var q = s.searchQ;
                    A().call('FindInstrument', { query: q }).then(function (d) {
                        renderDrop(n, rankInstruments(d.instruments || [], q).slice(0, 8), q);
                    }).catch(function (e) { toast(e.message, true); });
                }, 350);
            });
        }
        var p = dqs('Price', n);
        if (p && !p._wired) {
            p._wired = true;
            fitBig(p);
            p.addEventListener('input', function () {
                s.price = p.value; fitBig(p); repaintWarns(n); repaintTicketBits(n); saveSoon();
                maxSoon(n);   // лимит зависит от цены — но не на каждый символ
            });
        }
        var sp = dqs('Stop', n);
        if (sp && !sp._wired) {
            sp._wired = true;
            fitBig(sp);
            sp.addEventListener('input', function () { s.stopPrice = sp.value; fitBig(sp); repaintTicketBits(n); saveSoon(); });
        }
        var slm = dqs('StopLim', n);
        if (slm && !slm._wired) {
            slm._wired = true;
            fitBig(slm);
            slm.addEventListener('input', function () { s.stopLimit = slm.value; fitBig(slm); repaintTicketBits(n); saveSoon(); });
        }
        // поля защиты — мелкие, без fitBig: они не «крупные цифры» тикета
        [['ProtSl', 'protSl'], ['ProtTp', 'protTp']].forEach(function (pair) {
            var el = dqs(pair[0], n);
            if (!el || el._wired) return;
            el._wired = true;
            el.addEventListener('input', function () { s[pair[1]] = el.value; saveSoon(); });
        });
        var l = dqs('Lots', n);
        if (l && !l._wired) {
            l._wired = true;
            fitBig(l);
            l.addEventListener('input', function () { s.lots = Math.max(1, Math.floor(+l.value || 1)); fitBig(l); repaintTicketBits(n); saveSoon(); });
        }
        var sl = dqs('SumLimit', n);
        if (sl && !sl._wired) {
            sl._wired = true;
            sl.addEventListener('change', function () {
                var v = Math.max(1000, Math.floor(+sl.value || 0));
                try { localStorage.setItem(SUM_LIMIT_KEY, String(v)); } catch (e) {}
                sl.value = v;
            });
        }
        var fe = dqs('Fee', n);
        if (fe && !fe._wired) {
            fe._wired = true;
            fe.addEventListener('change', function () {
                var v = parseFloat(fe.value);
                if (!isFinite(v) || v < 0) v = FEE_DEF;
                v = Math.min(5, v);
                try { localStorage.setItem(FEE_KEY, String(v)); } catch (e) {}
                fe.value = v;
                // ставка общая на терминал — пересчитываем прикидку во всех тикетах
                liveSlots().forEach(repaintTicketBits);
            });
        }
    }
    // Брокер отдаёт совпадения в своём порядке, а на короткий тикер их десятки:
    // на «sber» приезжают облигации Сбербанка, ноты и фонды, и сама акция в
    // первую восьмёрку не попадала — поиск выглядел сломанным. Ранжируем сами:
    // точное совпадение тикера — всегда первым.
    function rankInstruments(list, q) {
        var Q = String(q || '').trim().toUpperCase();
        function kind(i) { return String(i.instrumentType || i.instrumentKind || '').toLowerCase(); }
        function score(i) {
            var tk = String(i.ticker || '').toUpperCase();
            var nm = String(i.name || '').toUpperCase();
            var s = 0;
            if (tk === Q) s += 1000;                       // ровно тот тикер, что набрали
            else if (tk.indexOf(Q) === 0) s += 600;        // тикер начинается с запроса
            else if (nm.indexOf(Q) === 0) s += 300;        // название начинается с запроса
            else if (tk.indexOf(Q) > 0) s += 120;
            else if (nm.indexOf(Q) > 0) s += 60;
            if (i.apiTradeAvailableFlag === false) s -= 500;   // купить всё равно нельзя
            var k = kind(i);
            if (k.indexOf('share') >= 0) s += 40;          // акции выше облигаций и фондов
            else if (k.indexOf('etf') >= 0) s += 20;
            if (i.forQualInvestorFlag) s -= 30;            // только для квалов — ниже
            s -= Math.min(20, tk.length);                  // короткий тикер ближе к запросу
            return s;
        }
        // одна бумага приходит НЕСКОЛЬКИМИ инструментами (разные режимы торгов
        // и классы у брокера, у ОФЗ — особенно): после ранжирования оставляем
        // лучший на ISIN (владелец 2026-07-23 — «несколько ОФЗ 26233 в выдаче»)
        var seen = {};
        return list.slice().map(function (i, n) { return { i: i, n: n, s: score(i) }; })
            .sort(function (a, b) { return b.s - a.s || a.n - b.n; })
            .map(function (x) { return x.i; })
            .filter(function (i) {
                var key = String(i.isin || (i.ticker + '|' + kind(i))).toUpperCase();
                if (seen[key]) return false;
                seen[key] = 1;
                return true;
            });
    }
    function instrTag(i) {
        var k = String(i.instrumentType || i.instrumentKind || '').toLowerCase();
        if (k.indexOf('share') >= 0) return 'акция';
        if (k.indexOf('bond') >= 0) return 'облигация';
        if (k.indexOf('etf') >= 0) return 'фонд';
        if (k.indexOf('futures') >= 0) return 'фьючерс';
        if (k.indexOf('currency') >= 0) return 'валюта';
        return '';
    }
    function renderDrop(n, list, q) {
        var d = dqs('SearchDrop', n); if (!d) return;
        var s = S(n);
        if (!list.length) {
            // молчаливо пустой список читался как «поиск не работает»
            d.innerHTML = q ? '<div class="btr-search-none">Ничего не нашли по запросу «' + esc(q) + '»</div>' : '';
            d.classList.toggle('open', !!q);
            s.search = [];
            return;
        }
        d.innerHTML = list.map(function (i, k) {
            var tag = instrTag(i);
            return '<div class="btr-search-row" role="button" onclick="pftPick(' + n + ',' + k + ')">' +
                '<b>' + esc(i.ticker || '') + '</b><span>' + esc(i.name || '') + '</span>' +
                (tag ? '<i class="btr-search-tag">' + tag + '</i>' : '') + '</div>';
        }).join('');
        d.classList.add('open');
        s.search = list;
    }

    // ---------- публичные действия (onclick) ----------
    window.pftLiveOk = function () {
        try { localStorage.setItem(LIVE_SEEN_KEY, '1'); } catch (e) {}
        var b = dq('btLive'); if (b) b.remove();
    };
    // force=true — «открой», а не «переключи»: из полосы полноэкранного режима
    // повторное нажатие лупы закрывало бы уже открытый поиск
    window.pftSearchToggle = function (n, force) {
        var s = S(n);
        s.searchOpen = force ? true : !s.searchOpen;
        var w = dqs('SearchWrap', n); if (w) w.classList.toggle('open', s.searchOpen);
        var b = dqs('SearchTg', n); if (b) b.classList.toggle('on', s.searchOpen);
        if (s.searchOpen) { var i = dqs('Search', n); if (i) i.focus(); }
    };
    window.pftTapeToggle = function (n) {
        var s = S(n);
        s.tapeOpen = !s.tapeOpen;
        var f = dqs('TapeFold', n); if (f) f.classList.toggle('open', s.tapeOpen);
        var el = dqs('Tape', n); if (el) el.innerHTML = tapeHtml(s);
        if (s.tapeOpen) pollTape(n);   // развернули — не ждём общего тика
        saveSlots();
    };
    window.pftOtab = function (k) {
        T.otab = k;
        // Свёрнутый док вкладку не показывает — нажатие по корешку и означает
        // «покажи её», а не «переключи вслепую то, чего не видно»
        if (!dockOpen()) { dockState = true; try { localStorage.setItem(DOCK_KEY, '1'); } catch (e) {} }
        repaintOrders();
        if (PF.pfdRepackSoon) PF.pfdRepackSoon();
        if (k === 'hist') loadHist(false);   // TTL внутри: повторный вход брокера не дёргает
        if (k === 'pos') pollPortfolio();    // до этого позиции могли и не опрашиваться
    };
    // Включение уведомлений из терминала. Пишем в ТОТ ЖЕ ключ, которым управляет
    // переключатель в личном кабинете (profile_settings_v1.notifyBrowser), —
    // две независимые настройки одного и того же расходились бы.
    window.pftNotifyOn = function () {
        if (!('Notification' in window)) { toast('Этот браузер не поддерживает уведомления', true); return; }
        Notification.requestPermission().then(function (perm) {
            if (perm !== 'granted') {
                toast('Браузер не дал разрешение — включите уведомления для сайта в его настройках', true);
                return;
            }
            var s = {};
            try { s = JSON.parse(localStorage.getItem('profile_settings_v1') || '{}') || {}; } catch (e) {}
            s.notifyBrowser = true;
            try { localStorage.setItem('profile_settings_v1', JSON.stringify(s)); } catch (e) {}
            toast('Уведомления включены — сообщим об исполнении заявки');
            repaintOrders();
        });
    };
    window.pftHistReload = function () { loadHist(true); };
    window.pftJournalFold = function () { T.histJournal = !T.histJournal; repaintOrders(); };
    window.pftPick = function (n, k) {
        var s = S(n);
        var i = s.search[k]; if (!i) return;
        s.uid = i.uid; clearBook(s); s.price = ''; s.searchQ = ''; s.tape = [];
        s.max = null;           // лимиты были посчитаны по ПРЕЖНЕЙ бумаге
        s.searchOpen = false;   // бумага выбрана — поиск сворачивается в лупу
        fetchMeta(i.uid).then(function (m) {
            s.meta = m;
            s.metaStale = false;
            saveSlots();
            repaintSlot(n);
            emitSlotChange(n);
            pollOb(); pollStatus(); pollTape(n); pollPos(); pollMaxLots(n);
        }, function (e) { toast(e.message, true); });
    };
    window.pftPickPrice = function (n, p) {
        // клик по цене стакана заполняет активное ценовое поле тикета
        var s = S(n);
        if (s.kind === 'limit') {
            s.price = String(p);
            var inp = dqs('Price', n); if (inp) { inp.value = s.price; fitBig(inp); }
        } else if (s.kind === 'stop') {
            s.stopPrice = String(p);
            var sp = dqs('Stop', n); if (sp) { sp.value = s.stopPrice; fitBig(sp); }
        } else return;
        repaintWarns(n); repaintTicketBits(n); saveSoon();
        maxSoon(n);   // цена сменилась — лимит покупки вместе с ней
    };
    // референс «рынок» — середина стакана, округлённая до шага инструмента
    window.pftUseMarket = function (n) {
        var s = S(n), m = midPrice(s);
        if (!(m > 0) || !s.meta) return;
        var inc = s.meta.minInc || 0.01;
        window.pftPickPrice(n, String(+(Math.round(m / inc) * inc).toFixed(6)));
    };
    // референс «доступно / в позиции» — подставляет максимум лотов
    window.pftUseAvail = function (n) {
        var s = S(n), k = availLots(s);
        if (!(k > 0)) return;
        s.lots = k;
        var l = dqs('Lots', n); if (l) { l.value = k; fitBig(l); }
        repaintTicketBits(n); saveSlots();
    };
    // смена стороны/типа меняет и ответ на «сколько можно»: у покупки и продажи
    // лимиты разные, а у лимитной заявки он ещё и зависит от цены
    window.pftSide = function (n, v) { S(n).side = v; saveSlots(); repaintSlot(n); pollMaxLots(n); };
    window.pftKind = function (n, k) { S(n).kind = k; saveSlots(); repaintSlot(n); pollMaxLots(n); };
    window.pftStopKind = function (n, k) { S(n).stopKind = k; saveSlots(); repaintSlot(n); };
    window.pftTif = function (n, k) { S(n).tif = TIF_API.hasOwnProperty(k) ? k : 'gtc'; saveSlots(); repaintSlot(n); };
    window.pftProt = function (n) { var s = S(n); s.prot = !s.prot; saveSlots(); repaintSlot(n); };
    window.pftAgg = function (n, m) {
        var s = S(n);
        s.agg = AGG_MULTS.indexOf(+m) >= 0 ? +m : 1;
        saveSlots(); repaintOb(n);
    };

    // ---- слоты: добавить бумагу / убрать её состояние ----
    // «+» в шапке стакана: заводим следующий свободный слот и показываем ОБА
    // его блока — стакан без тикета торговать не даёт, а тикет без стакана
    // слеп; поодиночке их всё равно можно убрать корзиной.
    window.pftAddSlot = function (quiet) {
        // потолок теперь ЭКРАННЫЙ: упёрлись — предлагаем новый экран, а не тупик
        if (slotNums().length >= MAX_SLOTS_SCREEN) {
            toast('На одном экране больше ' + MAX_SLOTS_SCREEN + ' бумаг терминал не держит — заведите новый экран внизу', true);
            return false;
        }
        var n = nextFreeSlot();
        if (!n) { toast('Больше ' + MAX_SLOTS + ' бумаг разом терминал не держит — лимит запросов брокера', true); return false; }
        if (!PF.pfdAddTradeSlot) { toast('Конструктор не готов — обновите страницу', true); return false; }
        PF.pfdAddTradeSlot(n, quiet);
        // фокус в поиск новой карточки: добавили — сразу набираем тикер
        var tries = 0;
        (function poll() {
            var i = dqs('Search', n);
            if (i) { try { i.focus(); } catch (e) {} return; }
            if (tries++ < 45) requestAnimationFrame(poll);
        })();
        return true;
    };
    // конструктор снёс оба блока слота — забываем бумагу, чтобы она не всплыла
    // при следующем добавлении и не считалась «занятым» номером
    PF.pftDropSlot = function (n) {
        n = slotNo(n);
        if (n === 1) { SLOTS[1] = newSlot(); } else { delete SLOTS[n]; }
        saveSlots();
    };
    PF.pftSlotNums = slotNums;
    PF.pftSlotLabel = function (kind, n) {
        return slotTitle(kind === 'ob' ? 'Стакан' : kind === 'chart' ? 'График' : 'Заявка', n);
    };
    // Паспорт выбранной бумаги слота для СОСЕДНИХ блоков (график свечей —
    // js/portfolios-chart.js): копия, а не сам s.meta, чтобы чужой блок не мог
    // испортить состояние терминала.
    PF.pftSlotInstr = function (n) {
        var s = S(n);
        if (!s.uid || !s.meta) return null;
        return {
            uid: s.uid, ticker: s.meta.ticker, name: s.meta.name,
            figi: s.meta.figi, lot: s.meta.lot, minInc: s.meta.minInc
        };
    };
    // Поиск бумаги и её паспорт — общие с графиком свечей (js/portfolios-chart.js):
    // у него свой выбор тикера, но ранжирование выдачи и подписи типов должны быть
    // теми же, что в стакане, иначе один и тот же запрос даёт разный порядок.
    PF.pftFindInstruments = function (q) {
        if (!A()) return Promise.reject(new Error('Брокер не подключён'));
        return A().call('FindInstrument', { query: q }).then(function (d) {
            return rankInstruments(d.instruments || [], q);
        });
    };
    PF.pftInstrTag = instrTag;
    PF.pftInstrMeta = function (uid) { return fetchMeta(uid); };

    // бумага слота сменилась — соседние блоки перезагружают свои данные
    function emitSlotChange(n) {
        try { window.dispatchEvent(new CustomEvent('pft-slot-change', { detail: { slot: slotNo(n) } })); } catch (e) {}
    }

    // подтверждение заявки: своя модалка (pfConfirm не умеет ввод суммы)
    function genOrderId() {
        return crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
    }
    // Idempotency-ключ живёт, пока не изменились ПАРАМЕТРЫ попытки. Повис
    // запрос (fetch у брокера без таймаута) → пользователь жмёт ещё раз →
    // та же заявка уходит с ТЕМ ЖЕ ключом, и брокер сам гасит дубль. Новый
    // ключ — только под новые параметры; успех обнуляет (submitOrder).
    function ensureOrderId(s, fp) {
        if (!s.orderId || s.orderFp !== fp) { s.orderId = genOrderId(); s.orderFp = fp; }
    }
    window.pftAsk = function (n) {
        n = slotNo(n);
        var s = S(n);
        // Молчаливый выход здесь читался как «кнопка не работает»: каждый отказ
        // должен называть причину, иначе пользователь жмёт в пустоту.
        if (s.busy) { toast('Заявка уже отправляется — подождите ответа брокера'); return; }
        if (!s.meta) { toast('Сначала выберите бумагу — найдите её в поиске над стаканом', true); return; }
        if (!tradeReady()) {
            var c0 = conn();
            if (!c0) toast('Брокер не подключён', true);
            else if (A().isLocked()) { toast('Токен заперт PIN-кодом — разблокируйте его', true); if (window.pfBrokerUnlock) window.pfBrokerUnlock(); }
            else if (A().isSessionGone()) toast('Сессия токена закончилась — введите токен заново', true);
            else if (c0.scope !== 'trade') toast('Подключение в режиме «Только чтение» — торговать им нельзя', true);
            else if (c0.state === 'revoked') toast('Брокер не принял токен — обновите его в подключении', true);
            else if (c0.state === 'downgraded') toast('Права токена урезали до чтения — выпустите токен с полным доступом', true);
            else toast('Торговля сейчас недоступна', true);
            return;
        }
        // ЗАМЕРШИЕ ЦЕНЫ. Кнопка на этот случай уже заблокирована, но клавиатура,
        // старая разметка и гонка с тактом свежести мимо неё проходят — а цена
        // отсюда идёт в деньги. Гвард дублируется на отправке (см. ниже).
        var stop = submitBlock(s);
        if (stop) { toast(stop + ': отправлять заявку по замершей цене нельзя', true); return; }
        if (velBlock()) return;
        var lots = Math.max(1, Math.floor(+s.lots || 1));
        var inc = s.meta.minInc || 0.01;
        // цены — по шагу инструмента, иначе брокер отклонит заявку
        function snap(v, base, label) {
            var x = +(Math.round(v / inc) * inc).toFixed(6);
            if (Math.abs(x - v) > 1e-9) {
                var inp = dqs(base, n); if (inp) { inp.value = String(x); fitBig(inp); }
                toast(label + ' округлена до шага ' + fmtPx(inc, s));
            }
            return x;
        }
        var price = +s.price || 0;
        var stopPrice = +s.stopPrice || 0;
        if (s.kind === 'limit') {
            if (!(price > 0)) { toast('Укажите цену лимитной заявки', true); return; }
            price = snap(price, 'Price', 'Цена');
            s.price = String(price);
        }
        var stopLimit = 0;
        if (s.kind === 'stop') {
            if (!(stopPrice > 0)) { toast('Укажите стоп-цену активации', true); return; }
            stopPrice = snap(stopPrice, 'Stop', 'Стоп-цена');
            s.stopPrice = String(stopPrice);
            if (s.stopKind === 'lim') {
                stopLimit = +s.stopLimit || 0;
                if (!(stopLimit > 0)) { toast('Укажите цену заявки, которая выставится по стоп-цене', true); return; }
                stopLimit = snap(stopLimit, 'StopLim', 'Цена заявки');
                s.stopLimit = String(stopLimit);
            }
        }
        // Защита: стоп ниже входа, тейк выше (для покупки; для продажи наоборот).
        // Перепутанные местами цены — самая частая ошибка в брекете, и брокер её
        // не ловит: он примет стоп-лосс выше рынка и тот сработает мгновенно.
        var protSl = 0, protTp = 0;
        if (s.kind !== 'stop' && s.prot) {
            protSl = +s.protSl || 0;
            protTp = +s.protTp || 0;
            if (!(protSl > 0) && !(protTp > 0)) {
                toast('Заполните стоп-лосс или тейк-профит — либо снимите «Защиту позиции»', true); return;
            }
            var entry = s.kind === 'limit' ? price : (estPrice(s) || midPrice(s));
            if (protSl > 0) protSl = snap(protSl, 'ProtSl', 'Стоп-лосс');
            if (protTp > 0) protTp = snap(protTp, 'ProtTp', 'Тейк-профит');
            if (entry > 0) {
                var bad = s.side === 'buy'
                    ? (protSl > 0 && protSl >= entry) || (protTp > 0 && protTp <= entry)
                    : (protSl > 0 && protSl <= entry) || (protTp > 0 && protTp >= entry);
                if (bad) {
                    toast(s.side === 'buy'
                        ? 'Для покупки стоп-лосс должен быть НИЖЕ цены входа, а тейк-профит — выше'
                        : 'Для продажи стоп-лосс должен быть ВЫШЕ цены входа, а тейк-профит — ниже', true);
                    return;
                }
            }
            s.protSl = protSl > 0 ? String(protSl) : '';
            s.protTp = protTp > 0 ? String(protTp) : '';
        }
        var shares = lots * (s.meta.lot || 1);
        // стоп-лимит исполнится по цене заявки, а не по цене активации
        var est = s.kind === 'limit' ? price
            : (s.kind === 'stop' ? (stopLimit > 0 ? stopLimit : stopPrice) : estPrice(s));
        var sum = est * shares;
        ensureOrderId(s, [accId(), s.uid, s.side, s.kind, s.stopKind, s.tif, lots, price, stopPrice, stopLimit, protSl, protTp].join('|'));
        var needType = sum >= sumLimit();
        var typed = Math.round(sum);
        var c = conn();
        var accStr = c ? (c.accountName || 'Счёт') + (accTail() ? ' ····' + accTail() : '') + (c.sandbox ? ' · песочница' : '') : '';
        var STOP_NAME = { tp: 'Тейк-профит', lim: 'Стоп-лимит', sl: 'Стоп-лосс' };
        var kindName = s.kind === 'limit' ? 'Лимитная'
            : (s.kind === 'stop' ? (STOP_NAME[s.stopKind] || 'Стоп-лосс') : 'Рыночная');
        var m = openModal({ id: 'btConfirmOv', card: '<div class="bk-card bk-card-pin btr-cf" role="alertdialog" aria-modal="true">' +
            '<div class="bk-title">' + (s.side === 'buy' ? 'Покупка' : 'Продажа') + ' ' + esc(s.meta.ticker) + '</div>' +
            '<div class="bk-kv"><span>Тип</span><b>' + kindName + '</b></div>' +
            (s.kind === 'limit' ? '<div class="bk-kv"><span>Цена</span><b class="bk-mono">' + fmtPx(price, s) + ' ₽</b></div>' : '') +
            // срок действия называем только когда он НЕ «до отмены»: подтверждение
            // должно перечислять то, что пользователь выбрал сам
            (s.kind === 'limit' && s.tif !== 'gtc'
                ? '<div class="bk-kv"><span>Срок</span><b>' + esc((TIF_TABS.filter(function (t) { return t[0] === s.tif; })[0] || ['', ''])[1]) + '</b></div>' : '') +
            (s.kind === 'stop' ? '<div class="bk-kv"><span>Стоп-цена</span><b class="bk-mono">' + fmtPx(stopPrice, s) + ' ₽</b></div>' : '') +
            (s.kind === 'stop' && stopLimit > 0
                ? '<div class="bk-kv"><span>Цена заявки</span><b class="bk-mono">' + fmtPx(stopLimit, s) + ' ₽</b></div>' : '') +
            '<div class="bk-kv"><span>Количество</span><b>' + lots + ' лот = ' + shares.toLocaleString('ru-RU') + ' шт</b></div>' +
            '<div class="bk-kv"><span>' + (s.kind === 'limit' ? 'Сумма' : 'Сумма ≈') + '</span><b class="bk-mono">' + fmtRub(sum) + '</b></div>' +
            (feeOf(sum) > 0
                ? '<div class="bk-kv"><span>Комиссия ≈</span><b class="bk-mono">' + fmtRub(feeOf(sum)) + '</b></div>' : '') +
            (accStr ? '<div class="bk-kv"><span>Счёт</span><b>' + esc(accStr) + '</b></div>' : '') +
            // защиту называем явно: она поставит ЕЩЁ ДВЕ заявки после исполнения
            (protSl > 0 || protTp > 0
                ? '<div class="bk-kv"><span>Защита</span><b class="bk-mono">' +
                    (protSl > 0 ? 'стоп ' + fmtPx(protSl, s) : '') +
                    (protSl > 0 && protTp > 0 ? ' · ' : '') +
                    (protTp > 0 ? 'тейк ' + fmtPx(protTp, s) : '') + '</b></div>' : '') +
            warnsHtml(s) +
            (needType
                ? '<div class="ph-field"><label class="ph-lab" for="btCfSum">Крупная заявка — введите сумму цифрами (' + typed.toLocaleString('ru-RU') + ')</label>' +
                  '<input class="ph-input" id="btCfSum" type="text" inputmode="numeric" autocomplete="off" placeholder="' + typed.toLocaleString('ru-RU') + '"></div>'
                : '') +
            '<div class="bk-foot"><button type="button" class="bk-btn" id="btCfNo">Отмена</button>' +
            '<button type="button" class="bk-btn bk-btn-pri" id="btCfYes">Подтвердить</button></div></div>' });
        var ov = m.el, closeCf = m.close;
        ov.querySelector('#btCfNo').addEventListener('click', closeCf);
        // фокус сразу в модалку: крупную заявку подтверждают вводом суммы,
        // обычную — Enter'ом по кнопке
        setTimeout(function () {
            var f = dq('btCfSum') || dq('btCfYes');
            if (f) try { f.focus(); } catch (e) {}
        }, 30);
        ov.querySelector('#btCfYes').addEventListener('click', function () {
            if (needType) {
                var got = String((dq('btCfSum') || {}).value || '').replace(/[\s ]/g, '');
                if (got !== String(typed)) {
                    toast('Сумма не совпала — проверьте ещё раз', true);
                    return;
                }
            }
            // ГЛАВНАЯ ПРОВЕРКА свежести. Диалог читают неспешно — сумму сверяют,
            // детали перечитывают, — и связь умирает именно здесь, между показом
            // цифр и нажатием «Отправить». Цифры в диалоге к этому моменту уже
            // ложь: пересчитать их молча нельзя, поэтому закрываем и объясняем.
            var late = submitBlock(s);
            if (late) {
                closeCf();
                toast(late + ': проверьте цену заново, заявка не отправлена', true);
                return;
            }
            closeCf();
            submitOrder(n, lots, s.kind === 'stop' ? stopPrice : price, sum);
        });
    };

    // scn — вызов из сцены: уровни защиты { sl, tp } (0 — нет). У обычного тикета их
    // несёт сам слот (s.prot)
    function submitOrder(n, lots, price, sum, scn) {
        var s = S(n);
        var c = conn(); if (!c || s.busy) return;
        s.busy = true;
        var btn = dqs('Submit', n);
        if (btn) {
            btn.disabled = true;
            var bl = btn.querySelector('.btr-sb-l'); if (bl) bl.textContent = 'Отправляем…';
        }
        var isStop = s.kind === 'stop', buy = s.side === 'buy';
        // снимок попытки: пока летит ответ, в слот могут поставить другую бумагу
        var uid = s.uid, tk = s.meta.ticker, ck = s.orderId;
        var prot = isStop ? null : (scn || (s.prot ? { sl: +s.protSl || 0, tp: +s.protTp || 0 } : null));
        if (prot && !(prot.sl > 0) && !(prot.tp > 0)) prot = null;
        // облигации: сцена живёт в рублях, брокер ждёт проценты от номинала —
        // обратная конверсия ровно на этой границе (см. bondKOf)
        var bk = bondK(s);
        var method, body;
        if (isStop) {
            var lim = s.stopKind === 'lim';
            method = 'PostStopOrder';
            body = {
                accountId: c.accountId,
                instrumentId: s.uid,
                quantity: String(lots),
                direction: buy ? 'STOP_ORDER_DIRECTION_BUY' : 'STOP_ORDER_DIRECTION_SELL',
                stopPrice: A().n2q(price / bk),
                stopOrderType: lim ? 'STOP_ORDER_TYPE_STOP_LIMIT'
                    : (s.stopKind === 'tp' ? 'STOP_ORDER_TYPE_TAKE_PROFIT' : 'STOP_ORDER_TYPE_STOP_LOSS'),
                expirationType: 'STOP_ORDER_EXPIRATION_TYPE_GOOD_TILL_CANCEL',
                orderId: ck   // ключ идемпотентности: повтор той же попытки не даст второго стопа
            };
            // у стоп-лимита price — цена ВЫСТАВЛЯЕМОЙ заявки, а не активации
            if (lim) body.price = A().n2q((+s.stopLimit || 0) / bk);
        } else {
            method = 'PostOrder';
            body = {
                accountId: c.accountId,
                instrumentId: s.uid,
                quantity: String(lots),
                direction: buy ? 'ORDER_DIRECTION_BUY' : 'ORDER_DIRECTION_SELL',
                orderType: s.kind === 'limit' ? 'ORDER_TYPE_LIMIT' : 'ORDER_TYPE_MARKET',
                orderId: ck
            };
            if (s.kind === 'limit') {
                body.price = A().n2q(price / bk);
                // 'gtc' — поле не передаём вовсе: это прежнее поведение брокера
                // по умолчанию, и молча менять его на явное значение не нужно
                var tif = TIF_API[s.tif];
                if (tif) body.timeInForce = tif;
            }
        }
        var kindTxt = isStop ? (s.stopKind === 'tp' ? 'тейк-профит от ' : 'стоп-лосс от ') + fmtPx(price, s) + ' ₽'
            : (s.kind === 'limit' ? fmtPx(price, s) + ' ₽' : 'рыночная');
        // синхронный бросок здесь оставил бы busy навсегда взведённым, а с ним
        // и мёртвую кнопку до перезагрузки страницы
        var req;
        try { req = A().call(method, body); }
        catch (e) {
            s.busy = false;
            if (scn) scnFlowFail(ck, e);
            else toast((e && e.message) || 'Не удалось отправить заявку', true);
            var b0 = dqs('Submit', n); if (b0) b0.disabled = false;
            repaintTicketBits(n);
            return;
        }
        // защиту заказываем ДО ответа брокера, пока под своим ключом: сработает она
        // только когда заявка реально исполнится (settleFate → armProtection)
        if (prot && ck) {
            pendingProt[ck] = { uid: uid, side: s.side, sl: prot.sl || 0, tp: prot.tp || 0, acc: accId(), q: 1 };
            savePend();
        }
        var own = { uid: uid, acc: accId(), lots: lots, buy: buy, at: Date.now(), px: isStop ? 0 : (+price || sxPrice(s) || 0) };
        req.then(function (resp) {
            resp = resp || {};
            s.busy = false;
            s.orderId = null;   // принятый ключ не переиспользуем
            T.sent.push(Date.now());
            var oid = String((isStop ? resp.stopOrderId : resp.orderId) || '');
            // тейк/стоп уехали снимком в pendingProt — черновик тикета чистим
            // под следующую заявку (владелец 2026-07-23); на графике уровень
            // живёт дальше: «ждёт исполнения» → биржевая стоп-заявка
            if (prot && s.uid === uid) {
                s.prot = false; s.protTp = ''; s.protSl = '';
                saveSlots();
                if (scn) scnProtReset(n);
            }
            A().logEvent('order_submit', (buy ? 'покупка ' : 'продажа ') + tk + ' · ' + lots + ' лот · ' + kindTxt + accLog(own.acc));
            if (!isStop && oid) { protRekey(ck, oid); trackOwn(oid, own); }
            // карточка заявки сама говорит, что стало с заявкой; тост был бы вторым
            // голосом об одном событии
            if (scn) scnFlowSent(ck, oid);
            else toast((isStop ? 'Стоп-заявка' : 'Заявка') + ' выставлена: ' + tk);
            // исполнилась или отклонена прямо в ответе — в активных её не будет
            var st = resp.executionReportStatus;
            if (!isStop && oid && (st === FILL_ST || st === REJ_ST || st === OFF_ST)) settleFate(oid, null, resp, own.acc);
            // выставленная заявка блокирует деньги/бумаги — «доступно» изменилось
            pollOrders(); pollPos(); pollMaxLots(n);
            repaintSlot(n);
        }, function (e) {
            s.busy = false;
            A().logEvent('order_error', tk + ' · ' + ((e && e.message) || '').slice(0, 120) + accLog(own.acc));
            // ОБРЫВ СВЯЗИ — НЕ ОТКАЗ: заявка могла дойти. Ключ сохраняем (повтор той же
            // попытки дубля не даст), защиту держим, а судьбу ищем по ключу.
            // Отказ брокера — ответ окончательный: заявки нет, ключ и защита не нужны
            var lost = !!e && (e.status === 0 || e.status >= 500);
            if (!lost) { s.orderId = null; protDrop(ck); }
            else if (!isStop) { own.q = 1; trackOwn(ck, own); }
            if (scn) scnFlowFail(ck, e, lost);
            else toast((e && e.message) || 'Заявка не прошла', true);
            var b = dqs('Submit', n); if (b) b.disabled = false;
            repaintTicketBits(n);
            repaintOrders();
            if (lost) pollOrders();
        });
    }

    window.pftCancel = function (orderId) {
        var c = conn(); if (!c) return;
        PF.pfConfirm({ danger: true, title: 'Снять заявку?', text: 'Заявка будет отменена на бирже.', ok: 'Снять' }, function () {
            A().call('CancelOrder', { accountId: c.accountId, orderId: orderId }).then(function () {
                A().logEvent('order_cancel', 'заявка ' + orderId.slice(0, 8) + '…' + accLog(c.accountId));
                toast('Заявка снята');
                pollOrders(); pollPos();
            }, function (e) { toast(e.message, true); });
        });
    };
    window.pftCancelStop = function (stopOrderId) {
        var c = conn(); if (!c) return;
        // стоп и тейк одной покупки связаны: снимая один, человек оставляет второй.
        // Пару разрываем, иначе терминал принял бы это за сработавшую защиту
        var pair = bracketOf(stopOrderId);
        PF.pfConfirm({ danger: true, title: 'Снять стоп-заявку?', text: pair
            ? 'Вторая заявка этой пары останется на бирже и будет ждать своей цены.'
            : 'Стоп-заявка будет отменена.', ok: 'Снять' }, function () {
            if (pair) pair.hold = 1;
            A().call('CancelStopOrder', { accountId: c.accountId, stopOrderId: stopOrderId }).then(function () {
                if (pair) bracketDrop(pair);
                A().logEvent('order_cancel', 'стоп-заявка снята' + accLog(c.accountId));
                toast('Стоп-заявка снята');
                scnFlowStopOff(stopOrderId);
                pollOrders();
            }, function (e) { if (pair) pair.hold = 0; toast(e.message, true); });
        });
    };

    // ---------- перенос цены заявки (ReplaceOrder) ----------
    // Зачем отдельный метод, а не «снять и выставить заново»: заявка теряет
    // очередь по своей цене, а на два действия уходит два слота velocity-лимита.
    // Предохранители те же, что у отправки: своя модалка с полными деталями,
    // fat-finger на новую цену, снап к шагу инструмента, idempotency-ключ.
    // Осознанно НЕ сделано перетаскивание метки в стакане: случайный драг по
    // живой заявке двигал бы реальные деньги без подтверждения.
    // presetPx (владелец 2026-07-23) — цена, принесённая драгом линии на
    // графике: диалог открывается с ней вместо текущей, деньги двигает кнопка
    window.pftMove = function (orderId, presetPx) {
        var c = conn(); if (!c) return;
        if (!tradeReady()) { toast('Торговля сейчас недоступна', true); return; }
        var o = null;
        T.orders.forEach(function (x) { if (x.orderId === orderId) o = x; });
        if (!o) { toast('Заявка уже исполнена или снята', true); return; }
        var ms = metaSlot(o.instrumentUid);
        var inc = (ms.meta && ms.meta.minInc) || 0.01;
        var cur = ordPx(o, ms);
        var left = Math.max(0, (+o.lotsRequested || 0) - (+o.lotsExecuted || 0));
        var buy = o.direction === 'ORDER_DIRECTION_BUY';
        var tk = (instrMem[o.instrumentUid] || {}).ticker || '';
        var m = openModal({ id: 'btConfirmOv', card: '<div class="bk-card bk-card-pin btr-cf" role="alertdialog" aria-modal="true">' +
            '<div class="bk-title">Перенести цену · ' + esc(tk) + '</div>' +
            '<div class="bk-kv"><span>Заявка</span><b>' + (buy ? 'покупка' : 'продажа') + ' ' + left + ' лот</b></div>' +
            '<div class="bk-kv"><span>Сейчас</span><b class="bk-mono">' + fmtPx(cur, ms) + ' ₽</b></div>' +
            '<div class="ph-field"><label class="ph-lab" for="btMvPx">Новая цена · шаг ' + fmtPx(inc, ms) + '</label>' +
            '<input class="ph-input" id="btMvPx" type="number" step="' + inc + '" min="0" value="' +
                esc(String(presetPx > 0 ? presetPx : cur)) + '"></div>' +
            '<div class="btr-warns" id="btMvWarn"></div>' +
            '<div class="bk-foot"><button type="button" class="bk-btn" id="btCfNo">Отмена</button>' +
            '<button type="button" class="bk-btn bk-btn-pri" id="btCfYes">Перенести</button></div></div>' });
        var ov = m.el, closeCf = m.close;
        ov.querySelector('#btCfNo').addEventListener('click', closeCf);
        var inp = dq('btMvPx');
        // тот же fat-finger, что в тикете: 5% от середины стакана по этой бумаге
        var slot = 0;
        // бумага заявки может стоять на ДРУГОМ экране — ищем по всем слотам:
        // проверка «цена дальше 5% от рынка» не должна молчать из-за этого
        slotNumsAll().forEach(function (k) { if (S(k).uid === o.instrumentUid) slot = k; });
        function recheck() {
            var w = dq('btMvWarn'); if (!w) return;
            var v = +inp.value || 0;
            var mid = slot ? midPrice(S(slot)) : 0;
            w.innerHTML = (mid > 0 && v > 0 && Math.abs(v - mid) / mid > FF_DEV)
                ? '<div class="btr-warn">Цена дальше 5% от рынка (' + fmtPx(mid, ms) + ' сейчас) — проверьте, нет ли опечатки.</div>' : '';
        }
        inp.addEventListener('input', recheck);
        recheck();
        setTimeout(function () { try { inp.focus(); inp.select(); } catch (e) {} }, 30);
        ov.querySelector('#btCfYes').addEventListener('click', function () {
            var v = +inp.value || 0;
            if (!(v > 0)) { toast('Укажите новую цену', true); return; }
            var snapped = +(Math.round(v / inc) * inc).toFixed(6);
            if (Math.abs(snapped - v) > 1e-9) toast('Цена округлена до шага ' + fmtPx(inc, ms));
            if (Math.abs(snapped - cur) < 1e-9) { toast('Цена та же — переносить нечего', true); return; }
            if (velBlock()) return;
            closeCf();
            // облигации: цена в ₽ на сцене → брокеру в процентах (POINT)
            var bk = bondKOf(instrMem[o.instrumentUid] || (ms && ms.meta));
            A().call('ReplaceOrder', {
                accountId: c.accountId,
                orderId: orderId,
                idempotencyKey: genOrderId(),
                quantity: String(left),
                price: A().n2q(snapped / bk),
                priceType: bk !== 1 ? 'PRICE_TYPE_POINT' : 'PRICE_TYPE_CURRENCY'
            }).then(function (r) {
                T.sent.push(Date.now());
                var nid = String((r && r.orderId) || '');
                // Старый номер исчез из списка не потому, что заявка исполнилась:
                // разбирать его судьбу нельзя. Защита и слежка — на новом номере,
                // а уже исполненные лоты запоминаем, их защищать тоже надо
                fateDone[orderId] = 1;
                if (seenOrders[c.accountId]) delete seenOrders[c.accountId][orderId];
                delete ownSent[orderId];
                if (nid) {
                    trackOwn(nid, { uid: o.instrumentUid, acc: c.accountId, px: snapped, lots: left, buy: buy, at: Date.now() });
                    if (pendingProt[orderId]) pendingProt[orderId].extra = (pendingProt[orderId].extra || 0) + (+o.lotsExecuted || 0);
                    protRekey(orderId, nid);
                    scnFlowMove(orderId, nid, snapped, left);
                }
                A().logEvent('order_replace', tk + ' · цена ' + fmtPx(cur, ms) + ' → ' + fmtPx(snapped, ms) + accLog(c.accountId));
                toast('Заявка перенесена на ' + fmtPx(snapped, ms) + ' ₽');
                pollOrders(); pollMaxLots();
            }, function (e) {
                A().logEvent('order_error', tk + ' · перенос: ' + (e.message || '').slice(0, 120));
                toast(e.message || 'Перенести заявку не удалось', true);
            });
        });
    };

    // ---------- перенос стоп-заявки (владелец 2026-07-23) ----------
    // ReplaceOrder для стопов у брокера нет — переносим парой «снять + выставить
    // заново» (очередь стоп не держит, терять нечего). Диалог тот же, что у
    // лимиток: детали, поле цены, снап к шагу; открывает его драг линии на
    // графике. Если стоп — нога пары BRACKETS, id в паре обновляется, иначе
    // reconcileBrackets принял бы перенос за сработавшую защиту и снял бы парную
    window.pftMoveStop = function (stopOrderId, presetPx) {
        var c = conn(); if (!c) return;
        if (!tradeReady()) { toast('Торговля сейчас недоступна', true); return; }
        var o = null;
        T.stops.forEach(function (x) { if (x.stopOrderId === stopOrderId) o = x; });
        if (!o) { toast('Стоп-заявка уже сработала или снята', true); return; }
        var ms = metaSlot(o.instrumentUid);
        var inc = (ms.meta && ms.meta.minInc) || 0.01;
        var bk = bondKUid(o.instrumentUid);   // облигации: % ⇄ ₽
        var cur = A().q2n(o.stopPrice) * bk;
        var lots = +o.lotsRequested || 0;
        var buy = o.direction === 'STOP_ORDER_DIRECTION_BUY';
        var tp = o.stopOrderType === 'STOP_ORDER_TYPE_TAKE_PROFIT';
        var lim = o.stopOrderType === 'STOP_ORDER_TYPE_STOP_LIMIT';
        var tk = (instrMem[o.instrumentUid] || {}).ticker || '';
        var m = openModal({ id: 'btConfirmOv', card: '<div class="bk-card bk-card-pin btr-cf" role="alertdialog" aria-modal="true">' +
            '<div class="bk-title">Перенести ' + (tp ? 'тейк' : 'стоп') + ' · ' + esc(tk) + '</div>' +
            '<div class="bk-kv"><span>Заявка</span><b>' + (buy ? 'покупка' : 'продажа') + ' ' + lots + ' ' +
                PF.plural(lots, 'лот', 'лота', 'лотов') + '</b></div>' +
            '<div class="bk-kv"><span>Сейчас</span><b class="bk-mono">' + fmtPx(cur, ms) + ' ₽</b></div>' +
            '<div class="ph-field"><label class="ph-lab" for="btMvSPx">Новая цена · шаг ' + fmtPx(inc, ms) + '</label>' +
            '<input class="ph-input" id="btMvSPx" type="number" step="' + inc + '" min="0" value="' +
                esc(String(presetPx > 0 ? presetPx : cur)) + '"></div>' +
            '<div class="btr-warns"><div class="btr-note">Стоп пересоздаётся: снимем и сразу выставим на новой цене.</div></div>' +
            '<div class="bk-foot"><button type="button" class="bk-btn" id="btCfNo">Отмена</button>' +
            '<button type="button" class="bk-btn bk-btn-pri" id="btCfYes">Перенести</button></div></div>' });
        var ov = m.el, closeCf = m.close;
        ov.querySelector('#btCfNo').addEventListener('click', closeCf);
        var inp = dq('btMvSPx');
        setTimeout(function () { try { inp.focus(); inp.select(); } catch (e) {} }, 30);
        ov.querySelector('#btCfYes').addEventListener('click', function () {
            var v = +inp.value || 0;
            if (!(v > 0)) { toast('Укажите новую цену', true); return; }
            var snapped = +(Math.round(v / inc) * inc).toFixed(6);
            if (Math.abs(snapped - cur) < 1e-9) { toast('Цена та же — переносить нечего', true); return; }
            if (velBlock()) return;
            closeCf();
            var body = {
                accountId: c.accountId, instrumentId: o.instrumentUid,
                quantity: String(lots), direction: o.direction,
                stopPrice: A().n2q(snapped / bk), stopOrderType: o.stopOrderType,
                expirationType: 'STOP_ORDER_EXPIRATION_TYPE_GOOD_TILL_CANCEL'
            };
            // у стоп-лимита цена заявки сдвигается на ту же величину, что и активация
            if (lim) body.price = A().n2q((A().q2n(o.price) * bk + (snapped - cur)) / bk);
            // нога пары: пока старый стоп снят, а новый не встал, пара выглядела бы
            // сработавшей — reconcileBrackets её в это время не трогает (hold)
            var pair = bracketOf(stopOrderId);
            if (pair) pair.hold = 1;
            A().call('CancelStopOrder', { accountId: c.accountId, stopOrderId: stopOrderId }).then(function () {
                return postStop(body).then(function (r) {
                    T.sent.push(Date.now());
                    var nid = String((r && r.stopOrderId) || '');
                    if (pair) {
                        pair[pair.slId === stopOrderId ? 'slId' : 'tpId'] = nid;
                        pair.ts = Date.now(); pair.hold = 0;
                        saveBrackets();
                    }
                    scnFlowMove(stopOrderId, nid, snapped, lots);
                    A().logEvent('order_replace', tk + ' · ' + (tp ? 'тейк' : 'стоп') + ' ' +
                        fmtPx(cur, ms) + ' → ' + fmtPx(snapped, ms));
                    toast((tp ? 'Тейк' : 'Стоп') + ' перенесён на ' + fmtPx(snapped, ms) + ' ₽');
                    pollOrders();
                }, function (e) {
                    // снятый, но не выставленный стоп — позиция БЕЗ защиты: кричим.
                    // Вторую ногу пары не снимаем: пусть защищает хотя бы она
                    if (pair) bracketDrop(pair);
                    A().logEvent('order_error', tk + ' · перенос стопа: ' + (e.message || '').slice(0, 120));
                    toast((tp ? 'Тейк' : 'Стоп') + ' снят, но выставить на новой цене не удалось — позиция без защиты! ' +
                        'Поставьте заново из тикета. ' + (e.message || ''), true);
                    pollOrders();
                });
            }, function (e) {
                if (pair) pair.hold = 0;
                A().logEvent('order_error', tk + ' · перенос стопа: ' + (e.message || '').slice(0, 120));
                toast(e.message || 'Снять стоп-заявку не удалось — перенос отменён', true);
            });
        });
    };

    window.pftCancelAll = function () {
        var c = conn(); if (!c) return;
        var total = T.orders.length + T.stops.length;
        if (!total) return;
        PF.pfConfirm({ danger: true, title: 'Отменить все заявки?',
            text: 'Будут сняты все активные заявки (' + T.orders.length + ') и стоп-заявки (' + T.stops.length + ').', ok: 'Отменить все' }, function () {
            var chain = Promise.resolve(), ok = 0, failed = [];
            // снимаем всё сразу — пары больше не связаны: иначе вторую ногу терминал
            // снимал бы сам, будто сработала первая
            BRACKETS = BRACKETS.filter(function (b) { return b.acc !== c.accountId; });
            saveBrackets();
            // «снято N из M» не говорит, ЧТО осталось висеть — а висящая заявка
            // это заблокированные деньги/бумаги; называем несниёмные поимённо
            function tkOf(o) {
                var m = instrMem[o.instrumentUid];
                return (m && m.ticker) || 'заявка ' + String(o.orderId || o.stopOrderId || '?').slice(0, 6) + '…';
            }
            T.orders.forEach(function (o) {
                chain = chain.then(function () {
                    return A().call('CancelOrder', { accountId: c.accountId, orderId: o.orderId })
                        .then(function () { ok++; }, function () { failed.push(tkOf(o)); });
                });
            });
            T.stops.forEach(function (o) {
                chain = chain.then(function () {
                    return A().call('CancelStopOrder', { accountId: c.accountId, stopOrderId: o.stopOrderId })
                        .then(function () { ok++; }, function () { failed.push(tkOf(o)); });
                });
            });
            chain.then(function () {
                A().logEvent('order_cancel', 'паник-отмена: снято ' + ok + ' из ' + total +
                    (failed.length ? ', не снялись: ' + failed.join(', ') : ''));
                if (failed.length) {
                    toast('Снято ' + ok + ' из ' + total + '. Не снялись: ' + failed.join(', ') +
                        ' — попробуйте снять их по одной', true);
                } else {
                    toast('Снято заявок: ' + ok);
                }
                pollOrders();
            });
        });
    };

    // подключение сменилось (подключили/отключили/заблокировали) — гасим
    // таймеры при уходе и СРАЗУ перерисовываем вкладку «Торговля», чтобы гейт
    // сменился терминалом (и наоборот) без ручной перезагрузки страницы
    window.addEventListener('broker-conn-change', function () {
        if (!tradeReady()) stopPolling();
        else {
            acctSync();                              // подключили другой счёт — данные прежнего долой
            if (!A().accountsKnown()) accLoad();
            else accCheck();                         // счёт терминала мог пропасть из токена
        }
        // тихая проверка подключения отвечает через пару секунд после загрузки. Сцена уже
        // на экране и счёт тот же — менять в ней нечего
        if (PF.pftSceneStays()) return;
        if (document.querySelector('#panel-portfolios.active') &&
            PF.pfxEffTab && PF.pfxEffTab() === 'trading') {
            PF.pfdRerender();
        }
    });

    // ---------- мост «Ребаланс» → терминал ----------
    // Движок ребаланса уже посчитал, ЧТО и СКОЛЬКО менять, — но исполнять это
    // приходилось руками, набирая тикеры в поиске заново. Здесь план заряжается
    // в заявку терминала, строка за строкой.
    // Заявка только ЗАПОЛНЯЕТСЯ. Ни одна отсюда не уходит — подтверждение
    // остаётся отдельным осознанным действием пользователя.
    // Тикер → инструмент брокера: у ребаланса на руках только тикер, а слоту
    // нужен uid с паспортом. Берём лучшее совпадение тем же ранжированием,
    // что и поиск, и только среди доступных к торговле.
    function findByTicker(ticker) {
        return A().call('FindInstrument', { query: ticker }).then(function (d) {
            var list = rankInstruments(d.instruments || [], ticker).filter(function (i) {
                return i.uid && i.apiTradeAvailableFlag !== false;
            });
            var exact = list.filter(function (i) {
                return String(i.ticker || '').toUpperCase() === String(ticker || '').toUpperCase();
            });
            return (exact[0] || list[0]) || null;
        });
    }
    // План приходит из ребаланса (продажа и покупка) или с «Рынка» (одна бумага). На
    // экране терминала бумага одна, поэтому открываем первую строку, а остальные ждут
    // над заявкой: «Дальше по плану: купить LKOH» (scnPlanInner). Раньше бумаги
    // ложились в слоты, которых сцена не показывает: тост обещал «LKOH в терминале», а
    // под кнопкой «Купить» оставалась прежняя бумага (владелец 2026-12-29)
    var planRest = [];   // {uid, tk, sell, qty в ШТУКАХ, lot}
    function planTake() {
        var l = planRest.shift();
        if (!l) return;
        if (RP) window.pftScRpExit();
        loadInstrument(sxSlot(), l.uid, function (s) {
            var k = Math.floor(l.qty / lotOf(s) + 1e-9);
            s.side = l.sell ? 'sell' : 'buy'; s.kind = 'limit';
            // цена, стоп и тейк прежней заявки к плану не относятся; цену подставит рынок
            s.price = ''; s.pxSeed = true;
            s.prot = false; s.protSl = s.protTp = s.stopPrice = s.stopLimit = '';
            // план считает в штуках, заявка — в лотах
            scnUnit = k ? 'lot' : ''; simpleSum = k ? String(k) : '';
            scnSweep = null;
            saveSlots();
            if (PF.renderNoAnim) PF.renderNoAnim();
            if (l.qty > 0 && !k) {
                toast('По плану ' + l.tk + ' — ' + l.qty + ' шт, это меньше лота (' + lotOf(s) + ' шт). Объём выберите сами', true);
            }
        }, function () { planRest.unshift(l); scnTicketBits(); });   // не открылась — остаётся в плане, можно повторить
    }
    function planSay(l) { return (l.sell ? 'продать ' : 'купить ') + l.tk; }
    function scnPlanInner() {
        var l = planRest[0];
        if (!l || RP) return '';
        return '<div class="wn info"><span class="ic">' + IC_KINFO + '</span>' +
            '<span><b>Дальше по плану:</b> ' + esc(planSay(l)) +
                (l.qty > 0 ? ', ' + l.qty.toLocaleString('ru-RU') + ' шт' : '') + '</span>' +
            '<u role="button" tabindex="0" onclick="pftScPlanNext()">Открыть</u>' +
            '<button type="button" class="wn-x" onclick="pftScPlanOff()" title="Убрать план" aria-label="Убрать план">' + svgI(ICP.x, 13, 2) + '</button></div>';
    }
    window.pftScPlanNext = planTake;
    window.pftScPlanOff = function () { planRest = []; scnSet('btScnPlan', ''); };
    // legs: [{ticker, side:'buy'|'sell', qty (в ШТУКАХ)}]; acc — счёт, по которому план
    // считали (портфель-зеркало): терминал переходит на него, иначе продавали бы бумаги,
    // которых на выбранном счёте нет
    PF.pftLoadPlan = function (legs, acc) {
        if (!tradeReady()) {
            toast('Подключите брокера в режиме «Торговля» — тогда план можно будет исполнить', true);
            return;
        }
        var base = A().getConn();
        if (acc && acc === base.accountId && acc !== accId() &&
            acctSet({ id: base.accountId, name: base.accountName, type: base.accountType })) {
            toast('План посчитан по счёту «' + accShort(conn()) + '». Терминал перешёл на него');
        }
        legs = (legs || []).filter(function (l) { return l && l.ticker; });
        if (!legs.length) return;
        // одна бумага — не «план»: приходим сюда и из строки «Рынок · Акции»,
        // где слово «план» ничего не значит (см. pftBuyTicker)
        var solo = legs.length === 1 ? String(legs[0].ticker).toUpperCase() : '';
        toast(solo ? 'Ищем ' + solo + ' у брокера…' : 'Ищем бумаги плана у брокера…');
        Promise.all(legs.map(function (l) {
            return findByTicker(l.ticker).then(function (i) { return { leg: l, ins: i }; },
                function () { return { leg: l, ins: null }; });
        })).then(function (res) {
            var got = res.filter(function (r) { return r.ins; }).map(function (r) {
                return { uid: r.ins.uid, tk: String(r.ins.ticker || r.leg.ticker).toUpperCase(),
                    sell: r.leg.side === 'sell', qty: Math.max(0, Math.floor(+r.leg.qty || 0)) };
            });
            var miss = res.filter(function (r) { return !r.ins; }).map(function (r) { return r.leg.ticker; });
            // В терминал уводим, ТОЛЬКО если там что-то появится. Из «Рынка» это прыжок
            // через весь сайт: утащить человека от таблицы в пустой терминал из-за
            // бумаги, которой у брокера нет, — обмен плохой.
            if (!got.length) {
                toast(solo ? solo + ' у брокера не нашлась' : 'Ни одну бумагу плана не удалось найти у брокера', true);
                return;
            }
            // Зовут и с ДРУГОЙ вкладки сайта («Рынок · Акции»), поэтому сперва вкладка,
            // потом подвкладка. Гвард обязателен: switchTab не проверяет, что вкладка
            // уже открыта, и повторный вызов заново перерисовал бы «Портфели» под
            // своим же вызовом.
            if (!document.querySelector('#panel-portfolios.active') && window.switchTab) window.switchTab('portfolios');
            if (window.pfxGoTab) window.pfxGoTab('trading');
            else if (PF.pfdRerender) PF.pfdRerender();
            planRest = got;
            var say = got.length > 1
                ? 'План в терминале: сначала ' + got.map(planSay).join(', потом ')
                : got[0].tk + ' в терминале: ' + (got[0].qty > 0 ? 'проверьте цену и объём' : 'укажите сумму');
            planTake();
            toast(say + '. Заявка ещё не отправлена' + (miss.length ? '. Не нашлись: ' + miss.join(', ') : ''), miss.length > 0);
        }).catch(function (e) {
            toast((e && e.message) || 'Не удалось загрузить план в терминал', true);
        });
    };

    // БОЕВАЯ постановка заявок ПРЯМО из мастера ребаланса, минуя сцену терминала.
    // legs: [{ticker, side:'buy'|'sell', qty (в ШТУКАХ), orderType:'market'|'limit', price (₽, для лимитной)}]
    // Переиспользует протестированные findByTicker/fetchMeta/brokerApi.call, каждая
    // заявка со своим idempotency-ключом. Возвращает промис массива результатов
    // {leg, ok, lots, meta, resp|error}. Резолв цены/лотов/облигационного % — как в submitOrder.
    // ВНИМАНИЕ: это реальные сделки на счёте — вызывающий обязан спросить подтверждение.
    PF.pftPlaceOrders = function (legs) {
        if (!tradeReady()) return Promise.reject(new Error('Брокер не подключён или торговля недоступна'));
        // ОСНОВНОЙ счёт подключения, а не счёт терминала: ребаланс считан по портфелю,
        // который зеркалит именно его
        var c = A().getConn(); if (!c || !c.accountId) return Promise.reject(new Error('Нет счёта брокера'));
        legs = (legs || []).filter(function (l) { return l && l.ticker && (+l.qty) > 0; });
        if (!legs.length) return Promise.resolve([]);
        var results = [], chain = Promise.resolve();
        legs.forEach(function (l) {
            chain = chain.then(function () {
                return findByTicker(l.ticker).then(function (ins) {
                    if (!ins || !ins.uid) { results.push({ leg: l, ok: false, error: 'не найдена у брокера' }); return; }
                    return fetchMeta(ins.uid).then(function (m) {
                        var lot = (m && m.lot) || 1;
                        var lots = Math.max(1, Math.floor((+l.qty || 0) / lot));
                        var bk = bondKOf(m);
                        var isLimit = l.orderType === 'limit' && (+l.price) > 0;
                        var body = {
                            accountId: c.accountId, instrumentId: ins.uid, quantity: String(lots),
                            direction: l.side === 'sell' ? 'ORDER_DIRECTION_SELL' : 'ORDER_DIRECTION_BUY',
                            orderType: isLimit ? 'ORDER_TYPE_LIMIT' : 'ORDER_TYPE_MARKET',
                            orderId: genOrderId()
                        };
                        if (isLimit) {
                            var step = (m && m.minInc) || 0.01;
                            var px = Math.round((+l.price) / step) * step;   // снап к шагу цены
                            body.price = A().n2q(px / bk);                    // облигации: ₽ → % номинала
                        }
                        return A().call('PostOrder', body).then(function (resp) {
                            T.sent.push(Date.now());
                            try { A().logEvent('order_submit', l.ticker + ' ' + l.side + ' ' + lots + ' лот (мастер ребаланса)'); } catch (e) {}
                            results.push({ leg: l, ok: true, uid: ins.uid, lot: lot, lots: lots, meta: m, resp: resp || {} });
                        }, function (e) {
                            try { A().logEvent('order_error', l.ticker + ': ' + (e && e.message)); } catch (e2) {}
                            results.push({ leg: l, ok: false, error: (e && e.message) || 'заявка не прошла' });
                        });
                    }, function () { results.push({ leg: l, ok: false, error: 'нет паспорта бумаги' }); });
                }, function () { results.push({ leg: l, ok: false, error: 'не найдена у брокера' }); });
            });
        });
        return chain.then(function () { return results; });
    };

    // Короткий путь к сделке из «Рынок · Акции» и из «Избранного»: до этого от
    // акции в таблице до тикета было четыре шага (запомнить тикер → «Портфели»
    // → «Торговля» → лупа → набрать → выбрать). Объём НЕ подставляем — сделку
    // назначает человек; тикет открывается с одним лотом и лимитной ценой.
    PF.pftBuyTicker = function (ticker, side) {
        if (!ticker) return;
        PF.pftLoadPlan([{ ticker: String(ticker), side: side === 'sell' ? 'sell' : 'buy', qty: 0 }]);
    };

    // ================= СЦЕНА «ЭВОЛЮЦИЯ» · СОСТОЯНИЕ И ТЕМА (раунд 2) =================
    // Раунд 1 (полноэкранная сетка bt_fs_v1 + отдельный режим «Просто»
    // bt_simple_v1) отвергнут владельцем: два мира вместо одного. Ступени
    // насыщенности (Старт → Разгон → Контроль) тоже прожили недолго: «Старт»
    // дорос до полноценного терминала, остальные владелец 2026-07-23 удалил.
    // Сцена всегда полноэкранная; конструктор .pfd-grid на «Торговле» больше
    // не используется. Гейт CSS остался прежним — body:has(#pftBar), id несёт
    // строка среды (см. envRowHtml ниже).
    var STAGE_KEY = 'bt_stage_v1';
    var stageState = null;   // {stage:'start', layers}; layers — ручные флаги слоёв сцены
    function saveStageRaw(o) { try { localStorage.setItem(STAGE_KEY, JSON.stringify(o)); } catch (e) {} }
    // Ступеней больше нет (владелец 2026-07-23): «Старт» дорос до полноценного
    // терминала, «Разгон» и «Контроль» удалены вместе с переходами. Ключ живёт
    // ради layers; чужой stage из старых сессий молча приводится к start.
    function stageObj() {
        if (stageState) return stageState;
        var o = null;
        try { o = JSON.parse(localStorage.getItem(STAGE_KEY) || 'null'); } catch (e) {}
        if (!o || typeof o !== 'object') o = { stage: 'start', layers: {} };
        if (!o.layers || typeof o.layers !== 'object') o.layers = {};
        if (o.layers.acct) o.layers.deck = 1;   // «Счёт» стоит рядом со списками, один не открывается
        if (o.stage !== 'start') { o.stage = 'start'; saveStageRaw(o); }
        try { localStorage.removeItem('bt_simple_v1'); localStorage.removeItem('bt_fs_v1'); } catch (e) {}
        stageState = o;
        return o;
    }
    // ТЕМА СЦЕНЫ — свой ключ, независимый от темы сайта (решение набора):
    // светлая по умолчанию, тёмная — вторая полноценная тема, не инверсия.
    var THEME_KEY = 'bt_theme_v1';
    function sceneNight() {
        try { return localStorage.getItem(THEME_KEY) === 'dark'; } catch (e) { return false; }
    }
    window.pftSceneTheme = function () {
        var night = !sceneNight();
        try { localStorage.setItem(THEME_KEY, night ? 'dark' : 'light'); } catch (e) {}
        var el = dq('btScene'); if (el) el.classList.toggle('night', night);
        document.querySelectorAll('#btScene .bts-th').forEach(function (b) { b.outerHTML = scnThemeHtml(); });
        // свечи движка перекрашиваются своими стилями — токены сцены, не сайта
        scnKMount(); scnKLv(); scnKFills();
    };
    // Раунд 1 умер, но его вопросы задают соседние модули (portfolios-dash,
    // portfolios-chart) — отвечаем «нет»: полноэкранной СЕТКИ больше не бывает
    // (сцена — не сетка), режима «Просто» тоже.
    function fsOn() { return false; }
    function simpleOn() { return false; }
    // сцена на экране: единственный признак, по которому живут пуллеры и тики
    function sceneLive() { return !!document.querySelector('#panel-portfolios.active #btScene'); }
    // Кнопка «Терминал» в шапке «Портфелей» (pfxHeroHtml) зовёт по-прежнему её:
    // теперь это просто переход на «Торговлю» — сцена включена всегда.
    window.pftEnterTerminal = function () {
        if (!tradeReady()) { toast('Подключите брокера в режиме «Торговля»', true); return; }
        if (window.pfxGoTrading) window.pfxGoTrading();
        else if (window.pfxGoTab) window.pfxGoTab('trading');
    };
    // «← Портфели» строки среды: сцена — сама подвкладка, выходить из режима
    // нечего — уходим на «Обзор»
    window.pftSceneBack = function () {
        if (window.pfxGoTab) window.pfxGoTab('overview');
    };

    // Нижний док (блок «Мои заявки») сворачивается шевроном — высвободившееся
    // уходит наверх само, потому что высоты в этом режиме доли, а не пиксели.
    var DOCK_KEY = 'bt_dock_v1';
    var dockState = null;
    function dockOpen() {
        if (dockState === null) {
            try { dockState = localStorage.getItem(DOCK_KEY) !== '0'; } catch (e) { dockState = true; }
        }
        return dockState;
    }
    window.pftDockToggle = function () {
        dockState = !dockOpen();
        try { localStorage.setItem(DOCK_KEY, dockState ? '1' : '0'); } catch (e) {}
        repaintOrders();
        if (PF.pfdRepackSoon) PF.pfdRepackSoon();   // высота блока изменилась — пересобрать сетку
    };

    // ---------- строка среды (52px) ----------
    // Только среда: выход, омнибокс, связь, песочница, тумблер темы, «⋯», аватар.
    // Денег здесь НЕТ (решение набора): «свободно» живёт у поля суммы тикета,
    // «портфель» — итогом полосы позиций. id="pftBar" несёт прежний гейт CSS
    // body:has(#pftBar): шапка сайта и боковая колонка прячутся, пока сцена жива.
    function portValue() {
        var v = 0, any = false;
        (T.port.list || []).forEach(function (p) { v += p.val || 0; any = true; });
        return any ? v : null;
    }
    // Связь — тот же linkState, что гасит кнопку тикета. В отличие от раунда 1
    // зелёное состояние ВИДНО («связь» с точкой): так решено мокапом строки среды.
    function scnLinkHtml() {
        var nums = liveSlots(), worst = null;
        for (var i = 0; i < nums.length; i++) {
            var l = linkState(S(nums[i]));
            if (l.state === 'stale') { worst = l; break; }
            if (l.state === 'wait' && !worst) worst = l;
        }
        if (!worst) return '<span class="bts-link ok" title="Данные приходят"><i></i>связь</span>';
        return '<span class="bts-link ' + worst.state + '" title="' + esc(worst.msg) + '"><i></i>' +
            (worst.state === 'wait' ? 'ждём данные' : 'нет связи · ' + ageTxt(worst.ageMs)) + '</span>';
    }
    // ================= СЧЁТ ДЛЯ СДЕЛОК =================
    // Кнопка стоит в верхней строке, рядом с «Портфели» (владелец 2026-12-28:
    // «непонятно, где происходит выбор портфеля»): с какого счёта уйдёт заявка, видно
    // всегда, а не только в проверке. Смена счёта ничего у брокера не отправляет и не
    // снимает — меняется то, что показывает и чем торгует терминал.
    // Копилки, фонды и карты в список не попадают: биржевых заявок с них не бывает
    var ACC_NOT_EX = /INVEST_BOX|INVEST_FUND|DEBIT|SAVING|DFA/;
    var IC_PF = svgI('<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M8.5 7V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V7M3 12.5h18"/>', 15, 1.8);
    var accSum = {};        // счёт -> {key, free, total, err, ts, busy}: суммы меню, живут минуту
    var accListErr = '';    // почему не пришёл список счетов
    var accFresh = false;   // счёт только что сменили: первую рыночную заявку проверяем всегда
    // Деньги счёта на экране. Пока не пришли ОБА ответа, итога нет: половина суммы,
    // которая через секунду вырастет втрое, хуже прочерка
    function acctNow() {
        var free = T.pos.money, val = T.port.ts ? portValue() || 0 : null;
        return { free: free, val: val, total: free != null && val != null ? free + val : null };
    }
    function accMoney(id) {
        var m = id === accId() ? acctNow() : null, z = accSum[id];
        if (m && m.total != null) return m;
        return z && z.key === A().connKey(conn()) ? z : { total: null, free: null };
    }
    function accKind(a) {
        if ((conn() || {}).sandbox) return 'Деньги не настоящие';
        if (a.type === 'ACCOUNT_TYPE_TINKOFF_IIS') return 'Инвестиционный счёт';
        return a.type === 'ACCOUNT_TYPE_TINKOFF' ? 'Обычный счёт' : 'Счёт';
    }
    function accBtnInner() {
        var c = conn(), t = accMoney(accId()).total;
        // «песочница» уже написано справа в этой же строке
        return IC_PF + '<span>' + esc(accShort({ name: c.accountName, id: c.accountId })) + '</span>' +
            '<em>' + (t != null ? fmtRub(t) : '—') + '</em>' + svgI(ICP.down, 13, 2);
    }
    function accHtml() {
        // в реплее счёт виртуальный: выбирать нечего
        if (RP || !conn()) return '';
        return '<span class="n-pfw"><button type="button" class="n-pf" id="btScnAccBtn" aria-haspopup="menu" aria-expanded="false" ' +
            'title="Счёт, с которого уходят заявки" onclick="pftScAccMenu()">' + accBtnInner() + '</button></span>';
    }
    // счета для меню: текущий виден всегда, даже пока список летит
    function accList() {
        var cur = accId(), c = conn(), list = (A().accountsKnown() || []).filter(function (a) {
            return a.id === cur || !ACC_NOT_EX.test(a.type);
        });
        if (list.some(function (a) { return a.id === cur; })) return list;
        return [{ id: cur, name: c.accountName, type: c.accountType, level: 'trade' }].concat(list);
    }
    function accMenuInner() {
        var cur = accId(), list = accList(), known = A().accountsKnown(), sand = !!conn().sandbox;
        var rows = list.map(function (a) {
            var on = a.id === cur, can = a.level === 'trade', m = accMoney(a.id);
            return '<button type="button" role="menuitemradio" aria-checked="' + on + '"' + (on ? ' class="on"' : '') +
                (can ? '' : ' disabled') + ' onclick="pftScAcc(\'' + jsArg(a.id) + '\')">' +
                '<span class="ck">' + (on ? svgI(ICP.tick, 15, 2.4) : '') + '</span>' +
                '<span>' + esc(accShort({ name: a.name, id: a.id })) + '<small>' + (can ? accKind(a)
                    : a.level === 'read' ? 'Токен разрешает здесь только просмотр' : 'Токену этот счёт закрыт') + '</small></span>' +
                (can ? '<span class="m"><b>' + (m.total != null ? fmtRub(m.total) : m.err ? 'нет ответа' : '—') + '</b><small>' +
                    (m.free != null ? 'свободно ' + fmtRub(m.free) : '&nbsp;') + '</small></span>' : '') + '</button>';
        }).join('');
        var hint = accListErr ? 'Остальные счета не загрузились: ' + esc(accListErr) + ' <u role="button" tabindex="0" onclick="pftScAccAgain()">Повторить</u>'
            : !known ? 'Спрашиваем у брокера остальные счета…'
            : known.length < 2 && !sand ? 'Токен видит один счёт. Остальные появятся здесь, если выпустить токен на все счета.' : '';
        return rows + (hint ? '<p>' + hint + '</p>' : '') +
            '<p>Портфелей с ручным учётом здесь нет: с них нельзя отправить заявку.</p>';
    }
    function accPaint() {
        if (!conn()) return;
        scnSet('btScnAccBtn', accBtnInner());
        if (scnPopIs('btScnAccM')) scnSet('btScnAccM', accMenuInner());
    }
    window.pftScAccMenu = function () {
        if (scnPopIs('btScnAccM')) { scnPopClose(); return; }
        var btn = dq('btScnAccBtn');
        if (!btn) return;
        btn.insertAdjacentHTML('afterend', '<div class="n-menu" id="btScnAccM" role="menu" aria-label="Счёт для сделок">' +
            accMenuInner() + '</div>');
        scnPopOpen(btn, dq('btScnAccM'));
        accLoad(!!accListErr).then(accSums);
    };
    window.pftScAccAgain = function () { accLoad(1).then(accSums); };
    // список счетов токена. Нужен не только меню: без него терминал не знает, чьи это
    // счета в памяти о недоделанной защите (см. dutyAccs)
    function accLoad(force) {
        if (!tradeReady()) return Promise.resolve();
        accListErr = '';
        accPaint();
        return A().accounts(force).then(function () {
            accCheck();
            if (dutyAccs().length) pollOrders(document.hidden);
            accPaint();
        }, function (e) {
            accListErr = String((e && e.message) || 'брокер не ответил').replace(/\.$/, '') + '.';
            accPaint();
        });
    }
    // суммы остальных счетов — только когда меню открыли: два запроса на счёт
    function accSums() {
        var key = A().connKey(conn());
        accList().forEach(function (a) {
            var z = accSum[a.id];
            if (a.id === accId() || a.level !== 'trade') return;
            if (z && z.key === key && (z.busy || (z.total != null && Date.now() - z.ts < 60000))) return;
            z = accSum[a.id] = { key: key, ts: Date.now(), busy: 1, total: z && z.key === key ? z.total : null, free: z && z.key === key ? z.free : null };
            Promise.all([
                A().call('GetPortfolio', { accountId: a.id }, { interactive: false }),
                A().call('GetPositions', { accountId: a.id }, { interactive: false })
            ]).then(function (r) {
                var val = portList(r[0]).reduce(function (x, p) { return x + p.val; }, 0), free = freeRub(r[1]);
                if (accSum[a.id] === z) accSum[a.id] = { key: key, ts: Date.now(), free: free, total: free + val };
                accPaint();
            }, function () {
                if (accSum[a.id] === z) accSum[a.id] = { key: key, ts: 0, free: null, total: null, err: 1 };
                accPaint();
            });
        });
    }
    // счёт терминала закрыли или отобрали у токена — торговать с него нечем
    function accCheck() {
        var list = A().accountsKnown(), c = conn(), base = A().getConn();
        if (!list || !list.length || !c || c.accountId === base.accountId) return;
        if (list.some(function (a) { return a.id === c.accountId && a.level === 'trade'; })) return;
        var gone = accShort(c);
        acctSet({ id: base.accountId, name: base.accountName, type: base.accountType });
        toast(gone + ' больше не доступен этому токену. Терминал вернулся на ' + accShort(conn()), true);
    }
    // Всё, что на экране относится к счёту. Чужие деньги и заявки не должны провисеть ни
    // секунды: до первого ответа нового счёта честнее прочерк. Бумага, сторона, тип и цена
    // остаются — их выбирали не под счёт; сумма, стоп и тейк набраны под него и уходят
    function acctReset() {
        T.orders = []; T.stops = []; T.ordTs = T.ordErr = 0;
        T.pos = { money: null, secs: {} };
        T.port = { list: [], ts: 0 };
        T.hist = []; T.histTs = 0; T.histBusy = false; T.histErr = '';
        maxLotsFails = 0; maxLotsOff = false; scnClosesTs = 0;
        Object.keys(SLOTS).forEach(function (n) {
            var s = SLOTS[n];
            s.max = null; s.prot = false; s.protSl = s.protTp = '';
        });
        saveSlots();
        simpleSum = ''; scnUnit = '';
        scnCf = null;
        if (scnFlow) scnFlow.on = 0;   // чем кончится прежняя заявка, доскажет тост
    }
    // Данные в T принадлежат счёту T.acc. Сменилось подключение или счёт — старое долой
    function acctSync() {
        var cur = accId();
        if (T.acc && cur && T.acc !== cur) acctReset();
        if (cur) T.acc = cur;
    }
    function acctSet(a) {
        var c = conn(), old = accId(), id = normId(a && a.id), was = acctNow();
        if (!c || !id || id === old) return false;
        // За этим счётом терминал не следил: его старые заявки — не новость, а снимок
        // прошлого раза выдал бы снятое без нас за свежее событие
        if (dutyAccs().indexOf(id) < 0) { delete seenOrders[id]; delete partialSeen[id]; }
        if (was.total != null) accSum[old] = { key: A().connKey(c), ts: Date.now(), free: was.free, total: was.total };
        tradeAcc = { key: A().connKey(c), id: id, name: String(a.name || 'Счёт').slice(0, 80), type: a.type || '' };
        A().setTradeAccount(tradeAcc);
        A().logEvent('account_pick', accShort(conn()));
        accFresh = true;
        acctSync();
        scnPopClose();
        if (sceneLive() && PF.renderNoAnim) PF.renderNoAnim();
        pollOrders(); pollPos(); pollMaxLots(); pollPortfolio();
        if (T.otab === 'hist' || dockTab === 'hist') loadHist(true);
        return true;
    }
    window.pftScAcc = function (id) {
        var a = accList().filter(function (x) { return x.id === id; })[0];
        if (!a || a.level !== 'trade') return;
        if (id === accId()) { scnPopClose(); return; }
        // ответ на заявку ещё летит — пусть сначала придёт туда, откуда она ушла
        if (Object.keys(SLOTS).some(function (n) { return SLOTS[n].busy; })) {
            toast('Заявка ещё отправляется. Счёт можно сменить через секунду', true);
            return;
        }
        if (acctSet(a)) toast('Заявки теперь уходят с «' + accShort(conn()) + '»');
    };

    // тумблер ☀⇄☾ — видимый, в строке среды: тема сцены не следует за темой сайта
    function scnThemeHtml() {
        var night = sceneNight();
        return '<button type="button" class="bts-th" onclick="pftSceneTheme()" ' +
            'title="Тема сцены — светлая или тёмная" aria-label="Переключить тему сцены">' +
            '<i class="' + (night ? '' : 'on') + '">' + svgI(ICP.sun, 14, 1.8) + '</i><i class="' + (night ? 'on' : '') + '">' + svgI(ICP.moon, 14, 1.8) + '</i></button>';
    }
    function envRowHtml() {
        var c = conn();
        // экраны trading:N — вкладки строки среды (механика и хранилище
        // раунда 1); омнибокс справа (bts-omni-s) — середину держат вкладки
        // РАЗМЕТКА МОКАПА: .bts-b «Портфели» · .sc-tabs · .bts-omni
        // (по центру, flex:1 max 420) · .bts-right (связь · песочница · .bts-th ·
        // ⋯ той же .bts-b · аватар). Прежние .bts-back/.bts-wlb/.bts-omni-s ушли
        return '<div class="bts-top" id="pftBar">' +
            '<button type="button" class="bts-b" onclick="pftSceneBack()">' + IC_BACK + '<span>Портфели</span></button>' +
            accHtml() +
            '<span class="sc-tabs" id="btScnScr">' + scnScreensHtml() + '</span>' +
            // омнибокс ⌘K (этап 6) пока открывает готовый поиск бумаг раунда 1
            '<button type="button" class="bts-omni" onclick="pftFsSearch()" title="Найти бумагу">' + IC_LENS +
                '<span>Бумага или команда</span><kbd>⌘K</kbd></button>' +
            '<span class="bts-right">' +
                scnLinkHtml() +
                (RP ? '<span class="bts-sand rp">Реплей · ' + esc(RP.label) + '</span>'
                    : (c && c.sandbox ? '<span class="bts-sand">Песочница</span>' : '')) +
                // тема живёт внизу у «Счёта»; в реплее нижней полосы нет — она здесь
                (RP ? scnThemeHtml() : '') +
                '<button type="button" class="bts-b bts-dots" onclick="pftFsMenu(event)" ' +
                    'aria-label="Меню сцены" aria-haspopup="true">' + IC_DOTS3 + '</button>' +
                '<button type="button" class="bts-av" onclick="pftFsProfile()" ' +
                    'aria-label="Личный кабинет" title="Личный кабинет">' + fsAvaHtml() + '</button>' +
            '</span>' +
        '</div>';
    }
    // меню «⋯» — словами, не рядом безымянных иконок (решение живёт с раунда 1)
    var fsMenuOpen = false;
    function fsMenuHtml() {
        var hid = !!(window.sumsPrivacy && window.sumsPrivacy.isOn && window.sumsPrivacy.isOn());
        function item(fn, ic, label, key, on) {
            return '<button type="button" class="bts-mi' + (on ? ' on' : '') + '" onclick="' + fn + '">' +
                ic + '<span>' + label + '</span>' + (key ? '<i>' + key + '</i>' : '') + '</button>';
        }
        return '<div class="bts-menu" id="pftbMenu">' +
            item('pftFsSums()', IC_EYE, 'Скрывать суммы', '', hid) +
            item('pftScAskMode()', IC_SHIELD, 'Проверять рыночные заявки', '', !noAsk()) +
            item('pftFsKeys()', IC_KEYS, 'Клавиши терминала', '?') +
            item('pftScScreenRenCur()', IC_PEN, 'Переименовать экран', '') +
            '<div class="bts-msep"></div>' +
            // терминал закрывает сайдбар и вкладки страницы, а «Операции» живут
            // с «Торговлей» в одном разделе «Сделки» — отсюда к ним прямой ход
            item('pfxGoTab(\'ops\')', IC_OPS, 'Операции', '') +
            item('pftSceneBack()', IC_OUT, 'В «Портфели»', '') +
        '</div>';
    }
    function fsMenuClose() {
        if (!fsMenuOpen) return;
        fsMenuOpen = false;
        var m = dq('pftbMenu'); if (m) m.remove();
        var b = document.querySelector('.bts-dots'); if (b) b.classList.remove('on');
    }
    window.pftFsMenu = function (ev) {
        if (ev) ev.stopPropagation();
        if (fsMenuOpen) { fsMenuClose(); return; }
        fsMenuOpen = true;
        var bar = dq('pftBar'); if (!bar) return;
        bar.insertAdjacentHTML('beforeend', fsMenuHtml());
        var b = bar.querySelector('.bts-dots'); if (b) b.classList.add('on');
        // закрытие по клику мимо — на СЛЕДУЮЩИЙ тик, иначе этот же клик долетит
        // до документа и закроет меню в момент открытия
        setTimeout(function () {
            document.addEventListener('click', function once(e) {
                if (e.target.closest && e.target.closest('#pftbMenu')) return;
                document.removeEventListener('click', once);
                fsMenuClose();
            });
        }, 0);
    };
    window.pftFsSums = function () {
        fsMenuClose();
        if (!window.sumsPrivacy) { toast('Скрытие сумм недоступно', true); return; }
        var next = !window.sumsPrivacy.isOn();
        window.sumsPrivacy.set(next);
        toast(next ? 'Суммы скрыты' : 'Суммы показаны');
    };
    // аватар строки среды берёт личность у profile-menu.js — второй копии профиля нет
    function fsAvaHtml() {
        var id = window.pmIdentity ? window.pmIdentity() : null;
        if (!id || id.guest) return '';
        return esc(id.ini || '') + (id.photo
            ? '<img src="' + PF.attr(id.photo) + '" alt="" onerror="this.remove()">' : '');
    }
    window.pftFsProfile = function () {
        if (window.pmOpenHub) window.pmOpenHub();
        else toast('Личный кабинет недоступен', true);
    };
    var IC_DOTS3 = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
    var IC_EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7"/><circle cx="12" cy="12" r="3"/></svg>';
    var IC_KEYS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10"/></svg>';
    var IC_OPS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/></svg>';
    var IC_OUT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 17l5-5-5-5M20 12H9M11 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5"/></svg>';
    var IC_PEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.8 2.8 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5z"/></svg>';
    var IC_BACK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>';

    // ---------- ОМНИБОКС ⌘K (этап 6, экран 07) ----------
    // Одна строка на всё: поиск бумаги, команды сцены, намерение «сбер 30к».
    // Парсер собирает из фразы черновик сделки — Enter лишь ПОДСТАВЛЯЕТ его в
    // тикет, отправляет всегда человек кнопкой (закон «ни одна клавиша не
    // отправляет заявку» действует и здесь).
    var omni = { open: false, q: '', busy: false, sel: 0, papers: [], intent: null };
    var omniPx = {};   // uid -> последняя цена для intent-карточки (GetLastPrices)
    window.pftFsSearch = function () { omniToggle(); };
    function omniToggle() {
        if (omni.open) { omniClose(); return; }
        if (!sceneLive()) return;
        omni.open = true; omni.q = ''; omni.sel = 0; omni.papers = []; omni.intent = null;
        var host = dq('btScene');
        if (!host) { omni.open = false; return; }
        host.insertAdjacentHTML('beforeend',
            '<div class="veil" id="btOmniVeil"></div>' +
            '<div class="pal" id="btOmni" role="dialog" aria-modal="true" aria-label="Омнибокс">' +
                '<div class="pal-in">' + svgI('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>', 17, 1.9) + '<input id="btOmniIn" type="text" autocomplete="off" spellcheck="false" ' +
                    'placeholder="Бумага, команда или «сбер 30к»" aria-label="Поиск и команды">' +
                    '<kbd>esc</kbd></div>' +
                '<div class="pal-body" id="btOmniBody">' + omniBodyHtml() + '</div>' +
                '<div class="pal-foot"><span><kbd>↑↓</kbd>выбрать</span><span><kbd>Enter</kbd>подставить</span>' +
                '<span><kbd>Esc</kbd>закрыть</span>' +
                '<span class="pf-r">отправка — только кнопкой в тикете</span></div>' +
            '</div>');
        var omniEl = dq('btOmni');
        var b = document.querySelector('.bts-omni'); if (b) b.classList.add('on');
        dq('btOmniVeil').addEventListener('click', omniClose);
        var i = dq('btOmniIn');
        i.addEventListener('input', function () { omniInput(i.value); });
        i.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!scnPopClose()) omniClose(); return; }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                var max = omniRows().length - 1;
                if (max < 0) return;
                omni.sel = Math.max(0, Math.min(max, omni.sel + (e.key === 'ArrowDown' ? 1 : -1)));
                omniPaint();
                return;
            }
            if (e.key === 'Enter') { e.preventDefault(); omniGo(omni.sel); }
        });
        try { i.focus(); } catch (e) {}
        // клик по строке — мышь равноправна клавишам
        omniEl.addEventListener('click', function (e) {
            if (e.target.closest && e.target.closest('[data-a]')) { window.pftFv(e); return; }
            var row = e.target.closest && e.target.closest('[data-omni]');
            if (row) omniGo(+row.getAttribute('data-omni'));
        });
    }
    function omniClose() {
        omni.open = false;
        if (scnPopIs('btFvPop')) scnPopClose();
        var v = dq('btOmniVeil'); if (v) v.remove();
        var p = dq('btOmni'); if (p) p.remove();
        var b = document.querySelector('.bts-omni'); if (b) b.classList.remove('on');
        scnFindTarget = 0;
    }
    var omniT = null;
    function omniInput(v) {
        omni.q = v; omni.sel = 0;
        omni.intent = omniParse(v);
        omniPaint();
        clearTimeout(omniT);
        var word = omni.intent ? omni.intent.word : String(v).trim();
        if (word.length < 2) { omni.papers = []; omni.busy = false; omniPaint(); return; }
        omni.busy = true;
        omniT = setTimeout(function () {
            var q = omni.q;
            PF.pftFindInstruments(word).then(function (list) {
                if (omni.q !== q || !omni.open) return;   // ответ на устаревший ввод
                omni.busy = false;
                omni.papers = (list || []).slice(0, 6);
                omni.papers.forEach(function (p) { fvMetaPut(p.ticker, p); });
                omniFetchPx();
                omniPaint();
            }, function () {
                if (omni.q !== q) return;
                omni.busy = false; omni.papers = [];
                omniPaint();
            });
        }, 250);
    }
    // цены выдачи — одним GetLastPrices: у FindInstrument цен нет, а intent
    // обещает «≈ 110 акций по 271,45 ₽» и дельту в строках бумаг
    function omniFetchPx() {
        var need = omni.papers.filter(function (p) { return p.uid && omniPx[p.uid] == null; })
            .map(function (p) { return p.uid; });
        if (!need.length) return;
        A().call('GetLastPrices', { instrumentId: need }, { interactive: false }).then(function (d) {
            var q2n = A().q2n;
            ((d && d.lastPrices) || []).forEach(function (lp) {
                var uid = lp.instrumentUid || lp.figi, px = q2n(lp.price);
                if (!uid || !(px > 0)) return;
                // облигация в выдаче: цена в % от номинала — в ₽ по паспорту
                // строки (номинала у выдачи нет — берём дефолт 1000 из bondKOf)
                var p0 = null;
                omni.papers.forEach(function (p) { if (p.uid === uid) p0 = p; });
                if (p0 && /bond/i.test(String(p0.instrumentType || p0.instrumentKind || ''))) {
                    px *= bondKOf({ kind: 'bond', nom: 0 });
                }
                omniPx[uid] = px;
            });
            if (omni.open) omniPaint();
        }).catch(function () {});
    }
    // ---- парсер намерения: [купить|продать] <слово> <сумма>[к|k|тыс] ----
    // Сумма обязательна — без неё это обычный поиск. «30к» → 30 000.
    function omniParse(v) {
        var s = String(v || '').trim().toLowerCase();
        if (!s) return null;
        var m = /^(купить\s+|продать\s+)?(.+?)\s+(?:на\s+)?(\d+(?:[.,]\d+)?)\s*(к|k|тыс\.?)?\s*(?:₽|р|руб\.?|рублей)?$/.exec(s);
        if (!m || !m[2]) return null;
        var rub = parseFloat(m[3].replace(',', '.'));
        if (m[4]) rub *= 1000;
        rub = Math.floor(rub);
        if (!(rub >= 100)) return null;   // «сбер 5» — скорее опечатка, чем сделка
        return { side: (m[1] || '').indexOf('продать') === 0 ? 'sell' : 'buy', word: m[2].trim(), rub: rub };
    }
    // ---- реестр команд сцены: фильтр по вводу, полный список при пустом ----
    function omniCmds() {
        var out = [];
        out.push(candlesOn()
            ? { ic: '<path d="m3 17 5.5-6 4 3.5L21 6"/>', t: 'Линия вместо свечей', em: 'вид графика', go: function () { window.pftScMode(0); } }
            : { ic: '<path d="M8 3v4M8 15v6M16 3v6M16 17v4"/><rect x="5.5" y="7" width="5" height="8" rx="1"/><rect x="13.5" y="9" width="5" height="8" rx="1"/>',
                t: 'Свечи вместо линии', em: 'вид графика', go: function () { window.pftScMode(1); } });
        out.push({ ic: sceneNight() ? ICP.sun : ICP.moon, t: sceneNight() ? 'Светлая сцена' : 'Тёмная сцена',
            em: 'кнопка есть и внизу справа', go: function () { window.pftSceneTheme(); } });
        out.push({ ic: ICP.plus, t: 'Новый экран', em: 'свои бумаги и раскладка', go: function () { window.pftScScreenAdd(); } });
        out.push(scnCmpGet().length
            ? { ic: ICP.cmp, t: 'Убрать сравнение', em: 'снять все линии с графика', go: function () { window.pftScCmpOff(); } }
            : { ic: ICP.cmp, t: 'Сравнить с индексом', em: 'IMOEX поверх свечей, до девяти линий',
                go: function () { window.pftScCmpSet('index', 'IMOEX', 'IMOEX'); } });
        out.push({ ic: ICP.star, t: fvOn() ? 'Закрыть избранное' : 'Избранное',
            em: 'клавиша F, бумаги на цифрах 1–9', go: function () { window.pftScWl(); } });
        out.push(RP
            ? { ic: ICP.play, t: 'Выйти из реплея', em: 'вернуть живую сцену', go: function () { window.pftScRpExit(); } }
            : { ic: ICP.play, t: 'Реплей: неделя из прошлого', em: 'тренажёр — настоящая история, виртуальные деньги',
                go: function () { window.pftScReplay(); } });
        var word = (omni.intent ? '' : String(omni.q).trim().toLowerCase());
        if (!word) return out;
        var hit = out.filter(function (c) { return c.t.toLowerCase().indexOf(word) >= 0; });
        return hit.length ? hit : out;   // не совпало — полный список, как в мокапе
    }
    // плоский список строк: intent → бумаги → команды (индекс = data-omni)
    function omniRows() {
        var rows = [];
        if (omni.intent) rows.push({ kind: 'intent' });
        omni.papers.forEach(function (p) { rows.push({ kind: 'paper', p: p }); });
        omniCmds().forEach(function (c) { rows.push({ kind: 'cmd', c: c }); });
        return rows;
    }
    function omniBodyHtml() {
        var rows = omniRows();
        var html = '', idx = 0, sect = '';
        if (!rows.length) {
            return '<div class="pal-note">' + (omni.busy ? 'Ищем…' :
                'Начните вводить название, тикер или «сбер 30к».') + '</div>';
        }
        rows.forEach(function (r) {
            var on = idx === omni.sel;
            if (r.kind === 'intent') {
                var it = omni.intent;
                var tk = omni.papers[0];
                var px = tk && omniPx[tk.uid];
                var sub;
                if (tk && px > 0) {
                    var lot = Math.max(1, Math.floor(+tk.lot || 1));
                    var qty = Math.floor(it.rub / (px * (1 + feePct() / 100) * lot)) * lot;
                    sub = qty > 0
                        ? '≈ ' + qty.toLocaleString('ru-RU') + ' ' + PF.plural(qty, 'акция', 'акции', 'акций') +
                          ' по ' + fmtPx(px, { meta: tk }) + ' ₽ · комиссия включена'
                        : 'меньше одного лота — тикет подскажет минимум';
                } else sub = tk ? 'считаем цену…' : (omni.busy ? 'ищем бумагу…' : 'бумага не нашлась — уточните');
                html += '<div class="intent' + (on ? ' on' : '') + '" data-omni="' + idx + '"><span class="iic">₽</span><div>' +
                    '<h5>' + (it.side === 'sell' ? 'Продать' : 'Купить') + ' ' +
                        esc(tk ? tk.ticker : it.word.toUpperCase()) + ' на ' + it.rub.toLocaleString('ru-RU') + ' ₽</h5>' +
                    '<p>' + sub + '</p></div><kbd>Enter — в тикет</kbd></div>';
                idx++;
                return;
            }
            if (r.kind === 'paper') {
                if (sect !== 'p') { sect = 'p'; html += '<div class="pal-sec">Бумаги</div>'; }
                var p = r.p, ppx = omniPx[p.uid];
                html += '<div class="pal-row' + (on ? ' on' : '') + '" data-omni="' + idx + '">' +
                    '<span class="pm" style="background:' + scnHue(p.ticker) + '">' +
                        esc(String(p.ticker).slice(0, 2).toUpperCase()) + '</span>' +
                    '<span><b>' + esc(p.name || p.ticker) + '</b> <em>' + esc(p.ticker) + '</em></span>' +
                    '<span class="pr">' + (ppx > 0 ? fmtPx(ppx, { meta: p }) + ' ₽' : '') + '</span>' + (fvTkOk(p.ticker) ? fvAdHtml(p.ticker, 'o') : '') +
                '</div>';
                idx++;
                return;
            }
            if (sect !== 'c') { sect = 'c'; html += '<div class="pal-sec">Команды сцены</div>'; }
            html += '<div class="pal-row' + (on ? ' on' : '') + '" data-omni="' + idx + '">' +
                '<span class="cic">' + svgI(r.c.ic, 14, 1.9) + '</span>' +
                '<span><b>' + esc(r.c.t) + '</b>' + (r.c.em ? ' <em>' + esc(r.c.em) + '</em>' : '') + '</span></div>';
            idx++;
        });
        return html;
    }
    function omniPaint() {
        var el = dq('btOmniBody');
        if (el) el.innerHTML = omniBodyHtml();
    }
    // действие строки. Intent и бумага ЗАПОЛНЯЮТ тикет — не отправляют.
    function omniGo(i) {
        var rows = omniRows();
        var r = rows[i];
        if (!r) return;
        if (r.kind === 'cmd') { omniClose(); r.c.go(); return; }
        var target = scnFindTarget || sxSlot();
        if (r.kind === 'intent') {
            var it = omni.intent, tk = omni.papers[0];
            if (!tk || !tk.uid) { toast('Бумага ещё ищется — секунду', true); return; }
            omniClose();
            fvShut(1);
            loadInstrument(target, tk.uid, function (s) {
                s.side = it.side;
                // черновик намерения — РЫНОЧНЫЙ: лимитка, оставшаяся в слоте с
                // прошлой сессии, молча пересчитала бы «30к» по чужой цене
                s.kind = 'market'; s.price = '';
                simpleSum = String(it.rub);
                scnUnit = 'rub'; scnActive = target;
                saveSlots();
                if (PF.renderNoAnim) PF.renderNoAnim();
            });
            return;
        }
        // бумага: в сцену (слот-цель «＋» вкладок уважаем)
        omniClose();
        simpleSum = ''; scnUnit = '';
        loadInstrument(target, r.p.uid, function () {
            scnActive = target;
            if (PF.renderNoAnim) PF.renderNoAnim();
        });
    }
    // ⌘K / Ctrl+K — из любого места сцены; слушатель один, на документ
    document.addEventListener('keydown', function (e) {
        if ((e.metaKey || e.ctrlKey) && e.code === 'KeyK' && sceneLive()) {
            e.preventDefault();
            // на ⌘K отвечает и общий поиск сайта (top-search.js): открывался под сценой
            // и забирал курсор себе. Пока открыт терминал, клавиша только его
            e.stopImmediatePropagation();
            omniToggle();
        }
    }, true);

    // живые куски строки среды и тикета — в такт данным (freshTick, pollOb)
    function fsRepaintBits() {
        if (!sceneLive()) return;
        var st = document.querySelector('#pftBar .bts-link');
        if (st) st.outerHTML = scnLinkHtml();
        scnTicketBits();
    }

    // ================= РЕЖИМ «ПРОСТО» =================
    // Новичок считает не в лотах, а в рублях: «вложу 30 000». Интерфейс сам
    // переводит это в бумаги и честно объясняет, почему не ровно.
    //
    // ГЛАВНОЕ ПРАВИЛО СЧЁТА: количество делится на ПОЛНУЮ цену покупки —
    // цена + НКД + комиссия. Считать по одной цене — самая частая ловушка:
    // в «вложу 30 000 ₽» влезет 48 облигаций, а спишется 30 830 ₽. Человек
    // воспримет это как обман, а заявка может и вовсе не пройти по деньгам.
    // Из этого же правила само собой получается «Всё»: если делитель включает
    // комиссию, сумма никогда не вылезает за свободные деньги.
    var simpleSum = '';   // что человек ввёл (рубли при покупке, штуки при продаже)
    // ДЕНЬГИ ЗДЕСЬ — С КОПЕЙКАМИ. Общий fmtRub округляет до рубля, и в терминале
    // это правильно: там смотрят на порядок. Но «Просто» обещает «спишется
    // ровно столько» — а кнопка «Купить на 29 974 ₽» при списании 29 973,78
    // это обещание не держит. Ради одного этого экрана берём копейки.
    function fmtKop(n) {
        if (n == null || !isFinite(n)) return '—';
        var neg = n < 0;
        return (neg ? '−' : '') + Math.abs(n).toLocaleString('ru-RU',
            { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₽';
    }
    function aciOf(s) { return (s.meta && +s.meta.aci) || 0; }   // НКД за штуку, 0 у акций
    // ЦЕНА ДЛЯ «ПРОСТО» — всегда РЫНОЧНАЯ, а не estPrice. estPrice у лимитной
    // заявки отдаёт цену, введённую в терминале: если человек оставил там свою
    // лимитку и переключился в «Просто», расчёт шёл бы по чужому старому числу.
    // Берём последнюю цену — ту же, что крупно стоит в шапке карточки, чтобы в
    // разбивке и в заголовке было ОДНО число (спред покрыт предупреждением
    // «цена может немного отличаться»).
    function sxPrice(s) {
        // реплей: цена сцены — цена плёнки, не живого стакана
        if (RP && s && s.uid === RP.uid) return rpPx();
        if (s.ob) {
            var last = A().q2n(s.ob.lastPrice) || 0;
            if (last > 0) return last;
        }
        return midPrice(s) || 0;
    }
    function isBond(s) { return !!(s.meta && /bond/i.test(String(s.meta.kind || ''))); }
    // словоформы бумаги для тикета: облигации перестали быть «акциями»
    function unitWord(s, qty) {
        return isBond(s) ? PF.plural(qty, 'облигация', 'облигации', 'облигаций')
            : PF.plural(qty, 'акция', 'акции', 'акций');
    }
    // Покупка: сколько бумаг влезает в сумму. Возвращает всё, что нужно разбивке.
    function simpleBuyCalc(s, rub, pxOver) {
        // pxOver — цена исполнения от сцены (аск при широком спреде, лимитка);
        // без неё — прежнее поведение: последняя цена, одно число с шапкой
        var px = pxOver > 0 ? pxOver : sxPrice(s);
        var lot = (s.meta && s.meta.lot) || 1;
        var aci = aciOf(s);
        var fee = feePct() / 100;
        var perOne = (px + aci) * (1 + fee);           // полная цена ОДНОЙ бумаги
        if (!(px > 0) || !(perOne > 0) || !(rub > 0)) return null;
        // 1e-9 — защита от двоичных дробей: ровно 199 лотов не должны стать 198
        var lots = Math.floor(rub / (perOne * lot) + 1e-9);
        if (lots < 1) return { lots: 0, px: px, lot: lot, need: perOne * lot };
        var qty = lots * lot;
        var gross = px * qty;
        var aciSum = aci * qty;
        var feeSum = (gross + aciSum) * fee;
        return {
            lots: lots, qty: qty, px: px, lot: lot, aci: aciSum,
            gross: gross, fee: feeSum, total: gross + aciSum + feeSum,
            // «следующая пачка уже не влезет» — объяснение лотности числом
            nextNeed: perOne * lot * (lots + 1)
        };
    }
    // Продажа: считаем от ШТУК (человек мыслит долями позиции, не рублями)
    function simpleSellCalc(s, qty, pxOver) {
        var px = pxOver > 0 ? pxOver : sxPrice(s);
        var lot = (s.meta && s.meta.lot) || 1;
        var aci = aciOf(s);
        var fee = feePct() / 100;
        if (!(px > 0) || !(qty > 0)) return null;
        var lots = Math.floor(qty / lot);
        if (lots < 1) return { lots: 0, px: px, lot: lot };
        var q = lots * lot;
        var gross = px * q;
        var aciSum = aci * q;                          // при продаже НКД ПОЛУЧАЮТ
        var feeSum = (gross + aciSum) * fee;
        return { lots: lots, qty: q, px: px, lot: lot, aci: aciSum,
                 gross: gross, fee: feeSum, total: gross + aciSum - feeSum };
    }
    // сколько этих бумаг у человека на руках (для продажи и долей)
    function haveQty(s) {
        if (RP && s && s.uid === RP.uid) return RP.qty;   // позиция реплея
        var secs = (T.pos && T.pos.secs) || {};
        var v = secs[s.uid];
        if (v == null && s.meta && s.meta.figi) v = secs[s.meta.figi];
        return Math.max(0, +v || 0);
    }

    // активная вкладка бумаг сцены (0 = первый слот экрана); через liveSlots
    // выражать нельзя — liveSlots сам спрашивает активный слот
    var scnActive = 0;
    function sxSlot() {
        var nums = slotNums();
        if (scnActive && nums.indexOf(scnActive) >= 0 && S(scnActive).uid) return scnActive;
        return nums[0] || 1;
    }
    function scnTapeWants(n) {
        if (!sceneLive() || slotNo(n) !== sxSlot()) return false;
        // стакан всегда несёт мини-ленту снизу (владелец 2026-07-24: один
        // вид — лесенка; отдельные «Лента»/«Кривая» убраны как бесполезные)
        return scnTktView() !== 'deal';
    }

    // ---- всплывающие меню сцены: свеча, сравнение, индикаторы, алерт ----
    // Открыто всегда одно. Закрывают его щелчок мимо, Esc и повторное нажатие кнопки.
    // Слушаем в фазе захвата: щелчки по холсту движок графика гасит
    var scnPop = null;   // {el, btn}
    function scnPopIs(id) { return !!scnPop && scnPop.el.isConnected && scnPop.el.id === id; }
    function scnPopClose() {
        var p = scnPop;
        scnPop = null;
        if (!p) return false;
        if (p.btn) p.btn.setAttribute('aria-expanded', 'false');
        if (!p.el.isConnected) return false;   // ушло само, вместе с перерисованной шапкой
        p.el.remove();
        return true;
    }
    function scnPopOpen(btn, el) {
        scnPopClose();
        scnPop = { el: el, btn: btn };
        if (btn) btn.setAttribute('aria-expanded', 'true');
    }
    document.addEventListener('click', function (e) {
        var t = e.target;
        if (!scnPop || !t || t.nodeType !== 1 || scnPop.el.contains(t)) return;
        if (scnPop.btn && scnPop.btn.contains(t)) return;   // своя кнопка закроет сама
        scnPopClose();
    }, true);

    // ---- график сцены: период и свеча ----
    // ПЕРИОД — сколько времени видно, СВЕЧА — сколько времени в одной (владелец
    // 2026-12-28: «сделать так, чтобы можно было выбрать интервал свечи»). У периода
    // есть привычная свеча; выбранная руками живёт, пока период ей подходит.
    var DAY_MS = 86400000;
    // ключ · кнопка · дней на экране · привычная свеча · «показать…»
    var SX_PERIODS = [
        ['day', 'Д', 1, 'm15', 'день'],
        ['week', 'Н', 7, 'h1', 'неделю'],
        ['month', 'М', 31, 'd1', 'месяц'],
        ['year', 'Г', 365, 'd1', 'год'],
        ['all', 'Всё', 1825, 'w1', 'пять лет']
    ];
    // t — подпись; api — имя у брокера; per — период движка; ms — длина свечи;
    // on — каким периодам подходит; days — окно запроса, max — больше дней брокер за
    // раз не отдаёт; gap — сколько пустых окон подряд ещё не конец истории (праздники);
    // live — как часто перечитывать последнюю свечу; iss — свеча Мосбиржи у индексов
    var SX_IV = {
        m1: { t: '1 мин', api: '1_MIN', per: ['minute', 1], ms: 60000, on: ['day'], days: 1, max: 1, gap: 10, live: 10000, iss: 1 },
        m5: { t: '5 мин', api: '5_MIN', per: ['minute', 5], ms: 300000, on: ['day'], days: 3, max: 7, gap: 5, live: 15000, iss: 10 },
        m10: { t: '10 мин', api: '10_MIN', per: ['minute', 10], ms: 600000, on: ['day', 'week'], days: 5, max: 7, gap: 3, live: 15000, iss: 10 },
        m15: { t: '15 мин', api: '15_MIN', per: ['minute', 15], ms: 900000, on: ['day', 'week'], days: 7, max: 21, gap: 3, live: 15000, iss: 10 },
        h1: { t: '1 час', api: 'HOUR', per: ['hour', 1], ms: 3600000, on: ['week', 'month'], days: 31, max: 90, gap: 2, live: 30000, iss: 60 },
        d1: { t: '1 день', api: 'DAY', per: ['day', 1], ms: DAY_MS, on: ['month', 'year', 'all'], days: 400, max: 2190, gap: 1, live: 60000, iss: 24 },
        w1: { t: '1 неделя', api: 'WEEK', per: ['week', 1], ms: 7 * DAY_MS, on: ['year', 'all'], days: 1825, max: 1825, gap: 1, live: 60000, iss: 7 }
    };
    function sxPer(k) {
        k = k || stageObj().layers.per;
        for (var i = 0; i < SX_PERIODS.length; i++) if (SX_PERIODS[i][0] === k) return SX_PERIODS[i];
        return SX_PERIODS[0];
    }
    function sxIvKey() {
        var k = stageObj().layers.iv, p = sxPer();
        return typeof k === 'string' && SX_IV.hasOwnProperty(k) && SX_IV[k].on.indexOf(p[0]) >= 0 ? k : p[3];
    }
    function sxIv() { return SX_IV[sxIvKey()]; }
    // свечи одного окна. Облигации брокер отдаёт в процентах — переводим в рубли
    function sxFetch(uid, iv, from, to) {
        return A().call('GetCandles', {
            instrumentId: uid,
            from: new Date(from).toISOString(),
            to: new Date(to).toISOString(),
            interval: 'CANDLE_INTERVAL_' + iv.api
        }, { interactive: false }).then(function (d) {
            var q2n = A().q2n, k = bondKUid(uid);
            return ((d && d.candles) || []).map(function (c) {
                return { timestamp: Date.parse(c.time), open: q2n(c.open) * k, high: q2n(c.high) * k,
                         low: q2n(c.low) * k, close: q2n(c.close) * k, volume: +c.volume || 0 };
            }).filter(function (r) { return r.timestamp && r.close > 0; })
                .sort(function (a, b) { return a.timestamp - b.timestamp; });
        });
    }
    // История назад от to, пока не наберётся want свечей. Пустое окно — ещё не конец:
    // в выходные и праздники день без единой свечи обычное дело, и прежде график в
    // понедельник утром оставался пустым, а прокрутка в прошлое обрывалась на выходных
    function sxHist(uid, iv, to, days, want) {
        var out = [], empty = 0, tries = 0;
        function step(t) {
            var from = t - days * DAY_MS;
            return sxFetch(uid, iv, from, t).then(function (rows) {
                var edge = out.length ? out[0].timestamp : to;
                rows = rows.filter(function (r) { return r.timestamp < edge; });
                out = rows.concat(out);
                empty = rows.length ? 0 : empty + 1;
                return out.length >= want || empty >= iv.gap || ++tries >= 10 ? out : step(from);
            }, function (e) {
                if (out.length) return out;   // сорвался не первый запрос: показываем, что есть
                throw e;
            });
        }
        return step(to);
    }
    function perPillsHtml() {
        var cur = sxPer()[0];
        return '<span class="ih-per" id="btScnPer">' + SX_PERIODS.map(function (x) {
            return '<span class="' + (x[0] === cur ? 'on' : '') + '" role="button" tabindex="0" ' +
                'aria-pressed="' + (x[0] === cur) + '" title="Показать ' + x[4] + '" ' +
                'onclick="pftSxPeriod(\'' + x[0] + '\')">' + x[1] + '</span>';
        }).join('') + '</span>';
    }
    function ivBtnHtml() {
        return '<span class="n-ivw" id="btScnIv"><button type="button" class="ih-ind n-iv" id="btScnIvBtn" aria-haspopup="true" ' +
            'aria-expanded="false" title="Сколько времени в одной свече" onclick="pftScIvMenu()">' +
            SX_IV[sxIvKey()].t + svgI(ICP.down, 12, 2.2) + '</button></span>';
    }
    window.pftScIvMenu = function () {
        if (scnPopIs('btScnIvMenu')) { scnPopClose(); return; }
        var btn = dq('btScnIvBtn'), cur = sxIvKey();
        if (!btn) return;
        btn.insertAdjacentHTML('afterend', '<div class="n-ivm" id="btScnIvMenu"><p>' + (candlesOn() ? 'Одна свеча' : 'Одна точка') + '</p>' +
            Object.keys(SX_IV).map(function (k) {
                return '<button type="button" class="' + (k === cur ? 'on' : '') + '" aria-pressed="' + (k === cur) + '" ' +
                    'onclick="pftScIv(\'' + k + '\')">' + SX_IV[k].t + '</button>';
            }).join('') + '</div>');
        scnPopOpen(btn, dq('btScnIvMenu'));
    };
    // свеча, которой у этого периода не бывает, приводит период за собой
    window.pftScIv = function (k) {
        if (!SX_IV.hasOwnProperty(k)) return;
        var la = stageObj().layers;
        if (SX_IV[k].on.indexOf(sxPer()[0]) < 0) la.per = SX_IV[k].on[0];
        la.iv = k;
        sxPerSet();
    };
    window.pftSxPeriod = function (k) {
        var la = stageObj().layers;
        la.per = sxPer(k)[0];
        delete la.iv;
        sxPerSet();
    };
    function sxPerSet() {
        saveStageRaw(stageObj());
        scnPopClose();
        var a = dq('btScnPer'), b = dq('btScnIv');
        if (a) a.outerHTML = perPillsHtml();
        if (b) b.outerHTML = ivBtnHtml();
        K.touched = 0;   // новый период показываем целиком: прежний сдвиг к нему не относится
        scnKSync();
        sxTick();
    }
    // ---- свои сделки на графике ----
    // Сегодняшние исполнения — из ответов заявок (resolveFate зовёт addFill);
    // история за годы придёт со вторым этапом брокера (GetOperations).
    // Ключ локальный, в облако не ходит (как всё брокерское).
    var FILLS_KEY = 'bt_fills_v1', FILLS = [];
    function sameDay(a, b) { return new Date(a).toDateString() === new Date(b).toDateString(); }
    function loadFills() {
        var o;
        try { o = JSON.parse(localStorage.getItem(FILLS_KEY) || 'null'); } catch (e) { return; }
        if (!Array.isArray(o)) return;
        var now = Date.now();
        FILLS = o.filter(function (f) {
            return f && normId(f.uid) && +f.px > 0 && +f.qty > 0 && +f.ts > 0 && sameDay(+f.ts, now);
        }).slice(-30).map(function (f) {
            return { uid: normId(f.uid), px: +f.px, qty: Math.floor(+f.qty), buy: !!f.buy, ts: +f.ts };
        });
    }
    function addFill(uid, px, qty, buy) {
        if (!uid || !(px > 0) || !(qty > 0)) return;
        FILLS.push({ uid: normId(uid), px: px, qty: Math.floor(qty), buy: !!buy, ts: Date.now() });
        FILLS = FILLS.slice(-30);
        try { localStorage.setItem(FILLS_KEY, JSON.stringify(FILLS)); } catch (e) {}
        // счётчик исполнений — топливо порогов-предложений («стакан после 3
        // сделок»); GetOperations этапа 2 брокера уточнит задним числом
        try { localStorage.setItem(DEALS_KEY, String(dealsCount() + 1)); } catch (e) {}
        sxTick();
    }
    var DEALS_KEY = 'bt_deals_v1';
    function dealsCount() {
        var v = 0;
        try { v = Math.floor(+localStorage.getItem(DEALS_KEY) || 0); } catch (e) {}
        return Math.max(0, v);
    }

    // ---- сравнение (раунд 3): линии ПОВЕРХ живых свечей героя ----
    // Владелец 2026-07-24: отдельный %-холст «открывал что-то другое» —
    // сравнение обязано ложиться на текущий график. Каждая серия
    // масштабируется к цене героя на общем начале окна (та же идея, что
    // «Compare» TradingView): относительный ход виден прямо на свечах,
    // ось остаётся в рублях героя. Серий — до девяти, каждая своим цветом.
    var CMP_IDX = [
        ['IMOEX', 'IMOEX', 'индекс МосБиржи'],
        ['RTSI', 'РТС', 'долларовый индекс'],
        ['MOEX10', 'MOEX10', 'десять самых ликвидных']
    ];
    var CMP_COLORS = ['#f59e0b', '#8b5cf6', '#0ea5e9', '#ef4444', '#10b981',
        '#ec4899', '#84cc16', '#14b8a6', '#f97316'];
    function scnCmpGet() {
        var c = stageObj().layers.cmp;
        if (!c) return [];
        if (!Array.isArray(c)) c = [c];   // наследие первой версии: одиночный объект
        return c.filter(function (x) { return x && x.key; });
    }
    var cmpCache = {};   // вид:ключ|свеча -> {rows: [{t, v}], from, ts, busy, err, wait}
    function cmpKey(c) { return c.kind + ':' + c.key + '|' + sxIvKey(); }
    // время ISS без зоны — всегда московское: без +03:00 свечи уехали бы на 3 часа
    function cmpMoexTime(v) {
        var t = Date.parse(String(v || '').replace(' ', 'T') + '+03:00');
        return isNaN(t) ? 0 : t;
    }
    function cmpFetch(c, iv, from, to) {
        var out = [];
        if (c.kind !== 'index') {
            // бумага — свечи брокера, тем же методом, что и герой; окнами назад: за раз
            // он отдаёт не больше iv.max дней
            var step = function (t) {
                var f = Math.max(from, t - iv.max * DAY_MS);
                return sxFetch(c.key, iv, f, t).then(function (rows) {
                    out = rows.map(function (r) { return { t: r.timestamp, v: r.close }; }).concat(out);
                    return f > from ? step(f) : out;
                });
            };
            return step(to);
        }
        // индексы — MOEX ISS (карта рынка уже ходит туда же, CORS открыт); отдаёт
        // страницами по 500. Через прокси (window.issUrl из core.js): прямой ISS у части
        // пользователей режется
        var page = function (start) {
            var u = 'https://iss.moex.com/iss/engines/stock/markets/index/securities/' + encodeURIComponent(c.key) +
                '/candles.json?iss.meta=off&interval=' + iv.iss + '&from=' + new Date(from + 10800000).toISOString().slice(0, 10) +
                '&till=' + new Date(to + 10800000).toISOString().slice(0, 10) + (start ? '&start=' + start : '');
            return fetch(window.issUrl ? window.issUrl(u) : u, { credentials: 'omit' })
                .then(function (r) { if (!r.ok) throw new Error('iss'); return r.json(); })
                .then(function (j) {
                    var cd = (j && j.candles) || {}, cols = cd.columns || [], data = cd.data || [];
                    var iB = cols.indexOf('begin'), iC = cols.indexOf('close');
                    if (iB < 0 || iC < 0) throw new Error('iss');
                    data.forEach(function (r) { out.push({ t: cmpMoexTime(r[iB]), v: +r[iC] || 0 }); });
                    if (data.length >= 500 && start < 5000) return page(start + data.length);
                    return out.filter(function (x) { return x.t && x.v > 0; }).sort(function (a, b) { return a.t - b.t; });
                });
        };
        return page(0);
    }
    // Ряд сравнения держится рядом со свечами героя: пролистали в прошлое — добираем
    // начало, прошла минута — хвост. Раньше он грузился один раз и к вечеру замирал
    // на утренней точке
    var CMP_LIVE = 60000;
    function cmpLoad(c) {
        var key = cmpKey(c), e = cmpCache[key] || (cmpCache[key] = { rows: [], from: 0, ts: 0, wait: 0 });
        var now = Date.now(), from, to = now;
        if (e.busy || !K.from || K.iv !== sxIvKey() || now < e.wait) return e;
        if (!e.from) from = K.from;
        else if (K.from < e.from) { from = K.from; to = e.from; }
        else if (now - e.ts > CMP_LIVE) from = e.rows.length ? e.rows[e.rows.length - 1].t : e.from;
        else return e;
        e.busy = 1;
        cmpFetch(c, sxIv(), from, to).then(function (rows) {
            var a = rows.length ? rows[0].t : Infinity, b = rows.length ? rows[rows.length - 1].t : -Infinity;
            e.rows = e.rows.filter(function (x) { return x.t < a; }).concat(rows, e.rows.filter(function (x) { return x.t > b && x.t > a; }));
            e.busy = e.err = 0;
            e.from = Math.min(e.from || from, from);
            if (to === now) e.ts = now;
            scnKAxis();   // линии может понадобиться другая шкала
        }).catch(function () { e.busy = 0; e.err = 1; e.wait = Date.now() + 30000; scnKTouch(); });
        return e;
    }
    // Кнопка-счётчик шапки: число линий и подсветка — без пересборки, под ней может
    // быть открыто её же меню
    function scnCntSet(id, n) {
        var b = dq(id);
        if (!b) return;
        b.classList.toggle('on', n > 0);
        var i = b.querySelector('i');
        if (!n) { if (i) i.remove(); return; }
        if (!i) { i = document.createElement('i'); b.appendChild(i); }
        i.textContent = n;
    }
    // строка меню отмечена галочкой — по состоянию, а не по нажатию
    function scnRowsSet(menu, attr, isOn) {
        menu.querySelectorAll('[' + attr + ']').forEach(function (b) {
            var on = isOn(b.getAttribute(attr));
            b.classList.toggle('on', on);
            b.setAttribute('aria-pressed', String(on));
        });
    }
    // клик по строке меню ДОБАВЛЯЕТ или УБИРАЕТ линию (тумблер): меню остаётся
    // открытым — линии добираются одна за другой без лишних кликов
    window.pftScCmpSet = function (kind, key, label) {
        var o = stageObj(), list = scnCmpGet().slice(), at = -1;
        list.forEach(function (x, k) { if (x.kind === kind && x.key === key) at = k; });
        if (at >= 0) list.splice(at, 1);
        else {
            if (list.length >= 9) { toast('Сравнивать можно до девяти линий разом', true); return; }
            list.push({ kind: kind, key: key, label: label });
        }
        if (list.length) o.layers.cmp = list; else delete o.layers.cmp;
        saveStageRaw(o);
        scnCmpPaint();
    };
    window.pftScCmpOff = function () {
        var o = stageObj();
        delete o.layers.cmp;
        saveStageRaw(o);
        scnCmpPaint();
    };
    function scnCmpPaint() {
        var n = scnCmpGet().length, m = dq('btScnCmpMenu');
        scnCntSet('btScnCmpBtn', n);
        if (m) {
            scnRowsSet(m, 'data-cmp', scnCmpHas);
            var off = m.querySelector('.cmp-off');
            if (off) { off.hidden = !n; off.textContent = 'Убрать все линии (' + n + ')'; }
        }
        scnKAxis();
    }
    function scnCmpHas(id) {
        return scnCmpGet().some(function (x) { return x.kind + ':' + x.key === id; });
    }
    function scnCmpRow(kind, key, name, sub) {
        var on = scnCmpHas(kind + ':' + key);
        return '<button type="button" class="' + (on ? 'on' : '') + '" aria-pressed="' + on + '" data-cmp="' + esc(kind + ':' + key) + '" ' +
            'onclick="pftScCmpSet(\'' + kind + '\',\'' + jsArg(key) + '\',\'' + jsArg(name) + '\')">' +
            '<b>' + esc(name) + '</b><em>' + esc(sub) + '</em><i>' + svgI(ICP.tick, 14, 2.4) + '</i></button>';
    }
    // меню «Сравнить с…»: индексы списком + поиск любой бумаги брокера
    window.pftScCmpMenu = function () {
        if (scnPopIs('btScnCmpMenu')) { scnPopClose(); return; }
        var btn = dq('btScnCmpBtn'), n = scnCmpGet().length;
        if (!btn) return;
        btn.insertAdjacentHTML('afterend',
            '<div class="bts-indmenu bts-cmpmenu" id="btScnCmpMenu">' +
            '<div class="im-sec"><span class="im-cap">Индексы</span>' +
                CMP_IDX.map(function (x) { return scnCmpRow('index', x[0], x[1], x[2]); }).join('') + '</div>' +
            '<div class="im-sec"><span class="im-cap">Бумага</span>' +
            '<div class="cmp-find"><input id="btScnCmpQ" type="text" autocomplete="off" spellcheck="false" ' +
                'placeholder="Тикер или название…" aria-label="Бумага для сравнения"></div>' +
            '<div id="btScnCmpRes"></div></div>' +
            '<button type="button" class="cmp-off" onclick="pftScCmpOff()"' + (n ? '' : ' hidden') + '>Убрать все линии (' + n + ')</button>' +
            '</div>');
        scnPopOpen(btn, dq('btScnCmpMenu'));
        var q = dq('btScnCmpQ'), tt = null;
        q.addEventListener('input', function () {
            clearTimeout(tt);
            var v = q.value.trim();
            tt = setTimeout(function () {
                if (v.length < 2) { var r0 = dq('btScnCmpRes'); if (r0) r0.innerHTML = ''; return; }
                PF.pftFindInstruments(v).then(function (list) {
                    var box = dq('btScnCmpRes');
                    if (!box || q.value.trim() !== v) return;   // ответ на старые буквы
                    box.innerHTML = (list || []).slice(0, 5).map(function (p) {
                        return scnCmpRow('paper', p.uid, p.ticker, p.name || '');
                    }).join('') || '<div class="bts-cnote">Не нашлось</div>';
                }).catch(function () {});
            }, 250);
        });
        try { q.focus(); } catch (e) {}
    };
    function cmpDeltaTxt(v) {
        return (v >= 0 ? '+' : '−') + Math.abs(v).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' %';
    }
    // холст-слой поверх свечей: размер по коробке графика, начало координат — левый
    // край СВЕЧЕЙ. Движок считает x от него же, а ось цены занимает слева свои пиксели:
    // без сдвига линии сравнения уезжали бы на её ширину влево
    function scnKCanvas(cv, ax) {
        var box = cv.parentElement, W = box.clientWidth, H = box.clientHeight, r = window.devicePixelRatio || 1;
        var ctx = cv.getContext('2d');
        if (cv.width !== Math.round(W * r) || cv.height !== Math.round(H * r)) {
            cv.width = Math.round(W * r); cv.height = Math.round(H * r);
        }
        ctx.setTransform(r, 0, 0, r, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.translate(ax.L, 0);
        return ctx;
    }
    // Ряд сравнения в ценах героя: от базы на левом крае видимого окна. Один проход и для
    // шкалы (scnKRange: линия обязана поместиться), и для самой линии
    function scnCmpWalk(bars, from, to, rows, fn) {
        var i = from, k = 0;
        while (i < to - 1 && rows.length && bars[i].timestamp < rows[0].t) i++;   // ряд начался позже героя
        if (rows.length < 2 || to - i < 2) return null;
        while (k < rows.length - 1 && rows[k + 1].t <= bars[i].timestamp) k++;
        var base = rows[k].v, hero = bars[i].close, last = base;
        for (; i < to; i++) {
            while (k < rows.length - 1 && rows[k + 1].t <= bars[i].timestamp) k++;
            last = rows[k].v;
            fn(i, hero * last / base);
        }
        return { px: hero * last / base, pct: (last / base - 1) * 100 };
    }
    // ЛИНИИ СРАВНЕНИЯ. y — цена героя, приведённая как база героя · ряд/его база.
    // База — ЛЕВЫЙ КРАЙ ВИДИМОГО окна (владелец 2026-07-24): сдвинули график — базы
    // пересчитались, как в TradingView. Подпись ряда встаёт в общую колонку справа
    function scnKCmp(ax) {
        var cv = dq('btScnCmpCv'), leg = dq('btScnCmpLeg'), list = scnCmpGet();
        K.cmpLv = [];
        K.cmpCtx = null;
        if (!cv) return;
        var bars = ax.bars, html = '';
        cv.style.display = list.length ? '' : 'none';
        if (list.length && bars.length > 1) {
            var ctx = K.cmpCtx = scnKCanvas(cv, ax), s = S(sxSlot());
            var chip = function (cls, col, name, val, off) {
                return '<span class="cmp-chip ' + cls + '"><i' + (col ? ' style="background:' + col + '"' : '') + '></i><b>' + esc(name) + '</b>' + val + off + '</span>';
            };
            var pctTxt = function (v) { return '<u class="' + (v >= 0 ? 'g' : 'r') + '">' + cmpDeltaTxt(v) + '</u>'; };
            if (s.meta && ax.to - ax.from > 1) {
                html += chip('hero', '', s.meta.ticker, pctTxt((bars[ax.to - 1].close / bars[ax.from].close - 1) * 100), '');
            }
            ctx.save();
            ctx.beginPath(); ctx.rect(0, 0, ax.W, ax.H); ctx.clip();   // под панель объёма линии не уходят
            list.forEach(function (c, ci) {
                var col = CMP_COLORS[ci % CMP_COLORS.length], e = cmpLoad(c), rows = e.rows;
                var off = '<button type="button" aria-label="Убрать линию ' + esc(c.label) + '" title="Убрать линию" ' +
                    'onclick="pftScCmpSet(\'' + c.kind + '\',\'' + jsArg(c.key) + '\',\'' + jsArg(c.label) + '\')">' + svgI(ICP.x, 10, 2.6) + '</button>';
                var on = false;
                ctx.beginPath();
                var end = scnCmpWalk(bars, ax.from, ax.to, rows, function (i, px) {
                    ctx[on ? 'lineTo' : 'moveTo'](ax.x(i), ax.y(px));
                    on = true;
                });
                if (!end) {
                    html += chip('', col, c.label, '<em>' + (e.err ? 'не загрузилось' : e.busy || !e.from ? 'считаем…' : 'нет данных') + '</em>', off);
                    return;
                }
                ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
                ctx.stroke();
                html += chip('', col, c.label, pctTxt(end.pct), off);
                K.cmpLv.push({ key: 'c:' + c.kind + ':' + c.key, cls: 'cmp-tag', px: end.px, c: col, x0: ax.x(ax.to - 1),
                    txt: c.label + ' ' + cmpDeltaTxt(end.pct), title: 'Рост от левого края графика. Сдвиньте график — пересчитается' });
            });
            ctx.restore();
        }
        if (leg && leg.__btHtml !== html) { leg.__btHtml = html; leg.innerHTML = html; }
    }
    // ---- шапка бумаги: имя, вид графика, период, свеча, инструменты ----
    // Кнопки в одну строку (владелец 2026-12-28). На узком графике слова у «Сравнить»
    // и «Реплей» прячутся (CSS), остаются значки
    var IC_CMP = '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>';
    var IC_IND = '<path d="M3 17l5-7 4 4 4-8 5 6"/>';
    var IC_PLAY = '<svg aria-hidden="true" width="9" height="10" viewBox="0 0 9 10"><path d="M1 0 9 5 1 10Z" fill="currentColor"/></svg>';
    var IC_PAUSE = '<svg aria-hidden="true" width="9" height="10" viewBox="0 0 9 10"><path d="M0.8 0h2.6v10H0.8zM5.6 0h2.6v10H5.6z" fill="currentColor"/></svg>';
    var IC_FAV = '<path d="m12 3.4 2.65 5.4 5.95.86-4.3 4.2 1 5.93L12 17l-5.3 2.8 1-5.93-4.3-4.2 5.95-.87Z"/>';
    function modePillsHtml() {
        var c = candlesOn();
        function b(on, v, lab) {
            return '<span class="' + (on ? 'on' : '') + '" role="button" tabindex="0" aria-pressed="' + on + '" ' +
                'onclick="pftScMode(' + v + ')">' + lab + '</span>';
        }
        return '<span class="ih-per" id="btScnMode">' + b(!c, 0, 'Линия') + b(c, 1, 'Свечи') + '</span>';
    }
    function scnPillsHtml() {
        // в реплее кнопки молчат: периодом и сравнением правит плёнка
        if (RP) return '';
        function btn(id, act, title, cls, menu, body) {
            return '<button type="button" class="ih-ind' + cls + '"' + (id ? ' id="' + id + '"' : '') + ' onclick="' + act + '" title="' + title + '"' +
                (menu ? ' aria-haspopup="true" aria-expanded="false"' : '') + '>' + body + '</button>';
        }
        var nc = scnCmpGet().length, ni = scnInds().length;
        return modePillsHtml() + perPillsHtml() + ivBtnHtml() +
            btn('btScnCmpBtn', 'pftScCmpMenu()', 'Сравнить с индексом или другой бумагой, до девяти линий', nc ? ' on' : '', 1,
                svgI(IC_CMP, 13, 1.9) + '<span class="lb">Сравнить</span>' + (nc ? '<i>' + nc + '</i>' : '')) +
            btn('btScnIndBtn', 'pftScIndMenu()', 'Линии и панели поверх графика', ni ? ' on' : '', 1,
                '<span class="ic">' + svgI(IC_IND, 14, 2) + '</span><span class="lbi">Индикаторы</span>' + (ni ? '<i>' + ni + '</i>' : '')) +
            // видимый вход в реплей (владелец 2026-07-24: команда омнибокса — слишком
            // глубоко, в тренажёр не попасть, если о нём не знать)
            btn('', 'pftScReplay()', 'Тренажёр: неделя настоящей истории этой бумаги, деньги виртуальные', '', 0,
                IC_PLAY + '<span class="lb">Реплей</span>');
    }
    function scnHeadHtml(s) {
        var m = s.meta;
        var al = alertsFor(s.uid).length;
        // звезда у имени: то же избранное (stk_fav_v1), что в «Портфелях» и на «Рынке»
        var fav = wlList().indexOf(m.ticker) !== -1;
        var star = '<button type="button" class="ih-fav' + (fav ? ' on' : '') + '" onclick="pftScFavTgl()" ' +
            'title="' + (fav ? 'Убрать из избранного' : 'Добавить в избранное') + '" ' +
            'aria-pressed="' + fav + '" aria-label="Избранное">' + svgI(IC_FAV, 17, 1.8) + '</button>';
        // строки «SBER · MOEX · лот 1 шт» под именем больше нет (владелец 2026-12-28):
        // тикер есть в «Позициях», лот — в расчёте; полностью — в подсказке имени
        return '<span class="ih-nm"><h3 title="' + esc((m.name || m.ticker) + ' · ' + m.ticker + ' · лот ' + (+m.lot || 1).toLocaleString('ru-RU') + ' шт') + '">' +
                '<span>' + esc(m.name || m.ticker) + '</span>' + star + '</h3></span>' +
            '<span class="ih-r">' + scnPillsHtml() +
            '<button type="button" class="ih-bell' + (al ? ' on' : '') + '" id="btScnBellBtn" onclick="pftScBell()" ' +
                'title="Уведомить о цене" aria-label="Алерт по цене" aria-haspopup="true" aria-expanded="false">' + IC_BELL + '</button></span>';
    }
    // стрелка дня — рисунком: ▲▼ в каждой системе выглядят по-своему
    var IC_UPF = '<svg aria-hidden="true" width="9" height="8" viewBox="0 0 9 8"><path d="M4.5 0 9 8H0Z" fill="currentColor"/></svg>';
    var IC_DNF = '<svg aria-hidden="true" width="9" height="8" viewBox="0 0 9 8"><path d="M4.5 8 0 0h9Z" fill="currentColor"/></svg>';
    function scnPriceHtml(s) {
        var last = sxPrice(s);
        // реплей: дельта — от начала плёнки, не от вчерашнего живого закрытия
        var close = RP && s.uid === RP.uid ? RP.rows[0].v : (s.ob ? A().q2n(s.ob.closePrice) : 0);
        var chip = '';
        if (last > 0 && close > 0 && Math.abs(last - close) > 1e-9) {
            var d = last - close, up = d >= 0, sg = up ? '+' : '−';
            chip = '<span class="day-chip' + (up ? '' : ' dn') + '">' + (up ? IC_UPF : IC_DNF) +
                '<b>' + sg + fmtPx(Math.abs(d), s) + ' · ' + sg + fmtN(d / close * 100, 2) + ' %</b><em>' +
                (RP && s.uid === RP.uid ? 'с начала плёнки' : 'сегодня') + '</em></span>';
        }
        return '<span class="price-big">' + (last > 0 ? fmtPx(last, s) : '—') + '<small> ₽</small></span>' + chip;
    }
    function scnHeroHtml(n, s) {
        // фактов дня больше нет (владелец 2026-07-23): открытие, диапазон
        // и объём видны на самих свечах, отдельная строка только шумела
        return '<div class="bts-hero">' +
            '<div class="ih" id="btScnHead">' + scnHeadHtml(s) + '</div>' +
            // легенда сравнения — на свободном месте справа от цены: на самом графике
            // она закрывала свечи
            '<div class="ih-px"><div class="price-row" id="btScnPrice">' + scnPriceHtml(s) + '</div>' +
                '<div class="bts-cmpleg" id="btScnCmpLeg" title="Рост от левого края графика. Сдвиньте график — пересчитается"></div></div>' +
            '<div class="bts-chart" id="btScnChart">' + scnChartBody(s) + '</div>' +
        '</div>';
    }
    // Тело холста: движок и слои над ним. «Линия» — тот же движок другим стилем
    // (владелец 2026-12-28): уровни, индикаторы и сравнение работают в обоих видах
    function scnChartBody(s) {
        if (RP) return rpChartHtml(s);
        return '<div class="bts-kmount" id="btScnK"></div>' +
            '<canvas class="bts-prof" id="btScnProf"></canvas>' +
            '<canvas class="bts-prof" id="btScnGapCv"></canvas>' +
            '<canvas class="bts-prof" id="btScnAxCv"></canvas>' +
            '<canvas class="bts-cmp" id="btScnCmpCv"></canvas>' +
            '<div class="bts-ordt" id="btScnOrdT" onclick="pftScLv(event)"></div>' +
            '<div class="bts-ordt" id="btScnCrossT"></div>' +
            '<div class="bts-ohlc" id="btScnOhlc"></div>' +
            '<div class="n-gapb" id="btScnGapB"></div>' +
            '<div class="bts-kmsg" id="btScnKMsg" role="status"></div>';
    }
    // ---- тикет-колонка: сумма в рублях, «что нужно знать» свёрнуто ----
    // ---- состояние рынка: торги / аукцион / закрыто (экран 11) ----
    // GetTradingStatus уже опрашивается (pollStatus, s.status). Аукцион —
    // четвёртое состояние связи: не торги, не закрытие и не обрыв.
    function scnMktState(s) {
        var st = s.status && s.status.tradingStatus;
        if (!st) return null;   // статус ещё не пришёл — не пугаем зря
        if (st === 'SECURITY_TRADING_STATUS_NORMAL_TRADING' ||
            st === 'SECURITY_TRADING_STATUS_DEALER_NORMAL_TRADING') return 'open';
        if (/AUCTION/.test(st)) return 'auction';
        return 'closed';
    }
    // маркер «цена живая»/«аукцион» из шапок карточек удалён (владелец
    // 2026-07-31): о связи говорит точка в строке среды, о закрытой бирже и
    // несвежих данных — кнопка (scnSubmitBlock) и баннер (scnStaleInner)
    // причина, по которой кнопку сцены жать нельзя (поверх гварда свежести)
    function scnSubmitBlock(n) {
        var s = S(n);
        // реплей: биржа и связь настоящего мира не при чём — плёнка сама решает
        if (RP && s.uid === RP.uid) {
            if (RP.load) return 'Собираем плёнку…';
            return RP.done ? 'Неделя закончилась — итог на экране' : '';
        }
        var l = linkState(s).state;
        if (l === 'wait' || s.loading) return 'Ждём данные от брокера';
        if (l === 'stale') return 'Ждём связь…';
        var mkt = scnMktState(s);
        if (mkt === 'closed') return 'Биржа закрыта — откроется в 10:00';
        // рыночной заявке нужна противоположная сторона стакана (неликвид);
        // лимитная и стоп ждут своей цены и встанут без неё
        if (s.kind === 'market' && mkt === 'open' && s.ob) {
            var opp = s.side === 'sell' ? s.ob.bids : s.ob.asks;
            if (!opp || !opp.length) return 'Рыночной цены нет — поставьте лимитку';
        }
        return '';
    }
    function feeTxt() { return String(feePct()).replace('.', ','); }
    function posOf(uid) {
        var out = null;
        (T.port.list || []).forEach(function (p) { if (p.uid === uid) out = p; });
        return out;
    }
    // ---- мелочи заявки ----
    // значки — SVG одним набором: прежние ✕ и ⇄ были буквами шрифта и в каждой
    // системе выглядели по-своему
    function svgI(d, sz, w) {
        return '<svg aria-hidden="true" width="' + sz + '" height="' + sz + '" viewBox="0 0 24 24" fill="none" ' +
            'stroke="currentColor" stroke-width="' + (w || 1.8) + '" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
    }
    var ICP = {
        minus: '<path d="M5 12h14"/>',
        plus: '<path d="M12 5v14M5 12h14"/>',
        swap: '<path d="M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7"/>',
        down: '<path d="m6 9 6 6 6-6"/>',
        up: '<path d="m6 15 6-6 6 6"/>',
        go: '<path d="M5 12h14M13 6l6 6-6 6"/>',
        sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"/>',
        moon: '<path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.2 8.2 0 1 0 10.2 10.2Z"/>',
        star: '<path d="m12 3.6 2.6 5.3 5.8.85-4.2 4.1 1 5.75L12 16.9l-5.2 2.7 1-5.75-4.2-4.1 5.8-.85z"/>',
        cmp: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
        play: '<path d="M6.5 4.5v15l12-7.5Z"/>',
        tick: '<path d="M5 12.5 10 17.5 19.5 7"/>',
        x: '<path d="M6 6l12 12M18 6 6 18"/>',
        warn: '<circle cx="12" cy="12" r="9.5"/><path d="M12 7v6M12 16.8h.01"/>',
        wait: '<path d="M12 3a9 9 0 1 1-9 9"/>'
    };
    function lotOf(s) { return (s.meta && s.meta.lot) || 1; }
    function inRp(s) { return !!(RP && s && s.uid === RP.uid); }
    // в реплее типов заявок нет: сделка проходит сразу по цене плёнки, какой бы тип
    // ни остался в настоящей заявке этой бумаги
    function kindOf(s) { return !inRp(s) && (s.kind === 'limit' || s.kind === 'stop') ? s.kind : 'market'; }
    // «199 лотов» — так объём сделки называют и кнопка, и строка под суммой
    function nLots(k) { return k.toLocaleString('ru-RU') + ' ' + PF.plural(k, 'лот', 'лота', 'лотов'); }
    function lotsTxt(c) { return nLots(c.lots); }
    function fmtN(v, d) {
        return Math.abs(v).toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
    }
    // деньги со знаком: плюс у прибыли обязателен — одного цвета мало, его
    // не различают люди с цветослепотой
    function fmtSgn(v) { return Math.abs(v) < 0.005 ? fmtKop(0) : (v > 0 ? '+' : '') + fmtKop(v); }
    function fmtSgnPct(v, d) { return (Math.abs(v) < 0.5 / Math.pow(10, d) ? '' : v > 0 ? '+' : '−') + fmtN(v, d) + ' %'; }
    // «Брокерский ··2287»: куда уйдёт заявка. Слово «счёт» рядом с «··2287» лишнее
    function accShort(a) {
        if (!a) return '';
        var nm = String(a.accountName || a.name || 'Счёт').replace(/\s+сч[её]т$/i, '').slice(0, 24);
        var id = String(a.accountId || a.id || '');
        return nm + (id ? ' ··' + id.slice(-4) : '') + (a.sandbox ? ' · песочница' : '');
    }
    // ---- цена сделки и единый расчёт: ₽ ⇄ лоты (этап 3, экраны 08–09) ----
    // Рыночная покупка снимает ЛУЧШУЮ ПРОДАЖУ (аск), продажа отдаёт по биду — и
    // карточка «Цена» показывает, и расчёт считает РОВНО её (владелец 2026-12-28).
    // Раньше при узком спреде деньги считались по последней сделке: число в поле
    // и число в итоге расходились на шаг. Широкий спред (порог ~1 %) по-прежнему
    // объясняет спред-гвард: он предупреждает о переплате и предлагает лимитку.
    // Это предупреждение, не замок: пороги — предложения.
    var SPREAD_WARN = 0.01;
    function bestPx(s, side) {
        if (!s.ob) return 0;
        var arr = side === 'ask' ? s.ob.asks : s.ob.bids;
        return (arr && arr.length) ? A().q2n(arr[0].price) : 0;
    }
    function spreadInfo(s) {
        // в реплее живой книги нет: исполнение по цене плёнки, гвард молчит
        if (inRp(s)) return null;
        var ask = bestPx(s, 'ask'), bid = bestPx(s, 'bid');
        if (!(ask > 0) || !(bid > 0) || ask <= bid) return null;
        return { ask: ask, bid: bid, pct: (ask - bid) / ((ask + bid) / 2) };
    }
    // Цена, по которой считается заявка. У лимитной и стопа — СВОЯ, из поля;
    // пустое поле значит «цены нет» (0), а не «тогда по рынку»: раньше лимит со
    // стёртой ценой молча уходил рыночной заявкой.
    // В РЕПЛЕЕ ЛИМИТОК НЕТ: исполнение всегда по цене плёнки. Иначе старая
    // лимитная цена слота считала бы сделку тренажёра по числу из настоящего
    // (владелец 2026-07-29 «расчёты неправильные»).
    function scnDealPx(s) {
        if (inRp(s)) return rpPx();
        if (s.kind !== 'market') return +s.price > 0 ? +s.price : 0;
        // в аукционе рыночной заявки не бывает — уйдёт лимитка по индикативной
        if (scnMktState(s) === 'auction') return sxPrice(s);
        return bestPx(s, s.side === 'sell' ? 'bid' : 'ask') || sxPrice(s);
    }
    // цена в лимитку ложится на шаг инструмента — иначе брокер отвергнет
    function scnSnap(v, s) {
        var st = (s.meta && s.meta.minInc) || 0.01;
        var r = Math.round(v / st) * st;
        var dec = String(st).indexOf('.') >= 0 ? String(st).split('.')[1].length : 0;
        return +r.toFixed(Math.min(9, dec));
    }
    // расчёт от ШТУК — режим «в лотах» покупки (продажа так считала всегда)
    function buyFromQty(s, qty, px) {
        var lot = lotOf(s);
        var aci = aciOf(s), fee = feePct() / 100;
        if (!(px > 0) || !(qty > 0)) return null;
        var lots = Math.floor(qty / lot);
        if (lots < 1) return { lots: 0, px: px, lot: lot, need: (px + aci) * (1 + fee) * lot };
        var q = lots * lot, gross = px * q, aciSum = aci * q;
        var feeSum = (gross + aciSum) * fee;
        return { lots: lots, qty: q, px: px, lot: lot, aci: aciSum,
                 gross: gross, fee: feeSum, total: gross + aciSum + feeSum };
    }
    // Единица ввода: '' = дефолт (покупка — рубли, продажа и стоп — лоты).
    // Вторая единица — ЛОТЫ, а не штуки: лотами говорят кнопка, стакан и заявка,
    // и «Лоты 199» над «Купить 199 лотов» — одно и то же число.
    var scnUnit = '';
    function unitOf(s) {
        if (scnUnit === 'rub' || scnUnit === 'lot') return scnUnit;
        return (s.side === 'sell' || kindOf(s) === 'stop') ? 'lot' : 'rub';
    }
    // полная цена ОДНОГО лота: у покупки — с НКД и комиссией (столько реально
    // уйдёт со счёта), у продажи — голая цена бумаги
    function scnPerLot(s, px) {
        return s.side === 'sell' ? px * lotOf(s)
            : (px + aciOf(s)) * (1 + feePct() / 100) * lotOf(s);
    }
    // сколько лотов доступно: покупка — на свободные деньги, продажа — из позиции
    function scnMaxLots(n) {
        var s = S(n), px = scnDealPx(s);
        if (s.side === 'sell') return Math.floor(haveQty(s) / lotOf(s));
        var free = scnFree(), one = px > 0 ? scnPerLot(s, px) : 0;
        return free > 0 && one > 0 ? Math.floor(free / one + 1e-9) : 0;
    }
    function scnCalc(n) {
        var s = S(n), buy = s.side !== 'sell', lot = lotOf(s);
        // стоп: деньги считаются по цене СРАБАТЫВАНИЯ — она и станет ценой сделки
        var px = scnDealPx(s), v = +simpleSum || 0;
        if (!(px > 0) || !(v > 0)) return null;
        if (unitOf(s) === 'lot') return buy ? buyFromQty(s, v * lot, px) : simpleSellCalc(s, v * lot, px);
        if (buy) return simpleBuyCalc(s, v, px);
        // продажа «на сумму»: сколько целых лотов набирает выручку, не больше позиции
        var lots = Math.floor(v / (px * lot) + 1e-9);
        lots = Math.min(lots, Math.floor(haveQty(s) / lot));
        return simpleSellCalc(s, Math.max(0, lots) * lot, px);
    }
    // записать в поле ровно N лотов в той единице, что сейчас выбрана
    function scnPutLots(n, k) {
        var s = S(n), px = scnDealPx(s);
        k = Math.max(0, Math.floor(k || 0));
        if (!k || (unitOf(s) === 'rub' && !(px > 0))) { simpleSum = ''; return; }
        simpleSum = unitOf(s) === 'lot' ? String(k)
            : String(Math.ceil(k * scnPerLot(s, px) - 1e-6));
    }
    // ₽ ⇄ лоты: число ПЕРЕСЧИТЫВАЕТСЯ, а не стирается (владелец 2026-12-28) —
    // «62 400 ₽» и «199 лотов» это одна и та же заявка с двух сторон
    window.pftScUnit = function () {
        var n = sxSlot(), s = S(n), c = scnCalc(n), k = c && c.lots ? c.lots : 0;
        scnUnit = unitOf(s) === 'rub' ? 'lot' : 'rub';
        scnPutLots(n, k);
        if (scnFlow && k) scnFlow.fp = scnFlow.on ? scnFormFp(n) : scnFlow.fp;
        scnTicketRedraw(n);
    };
    // свободные деньги сцены: в реплее — виртуальный счёт, вне его — брокер.
    // ЕДИНСТВЕННАЯ точка правды для тикета: все строки денег ходят сюда
    function scnFree() { return RP ? RP.money : T.pos.money; }
    // Недостача: ИТОГ покупки против свободных денег. Раньше в рублях сравнивали
    // введённое число, и «184 700 ₽» при свободных 184 620 гасило кнопку, хотя
    // купленные на эту сумму целые лоты стоили меньше. Стоп сейчас ничего не
    // списывает — недостачи у него нет.
    function scnShortfall(n, c) {
        var s = S(n), free = scnFree();
        if (s.side === 'sell' || kindOf(s) === 'stop' || free == null || !c || !c.lots) return 0;
        return c.total - free > 0.005 ? c.total - free : 0;
    }
    // заявка посчитана и её есть чем обеспечить
    function scnFits(n, c) {
        var s = S(n);
        return !!(c && c.lots) && !(scnShortfall(n, c) > 0) && (s.side !== 'sell' || c.qty <= haveQty(s));
    }

    // ---- карточка расчёта: цена · комиссия · итог ----
    // Стоит СРАЗУ ПОСЛЕ суммы и держит высоту в любом состоянии: пока сумма не
    // названа, вместо чисел прочерки, и ничего ниже не прыгает
    function tkRow(lab, val) { return '<div class="tk-row"><span>' + lab + '</span><b>' + val + '</b></div>'; }
    // результат продажи: к вашей средней и уже за вычетом комиссии
    function scnSellPnl(s, c) {
        var h = scnOwnInfo(s);
        if (!(h.avg > 0)) return null;
        // база позиции реплея уже включает комиссию покупки (см. rpTrade)
        return inRp(s) ? c.total - h.avg * c.qty : (c.px - h.avg) * c.qty - c.fee;
    }
    function scnCalcRows(n, c, chk) {
        var s = S(n), buy = s.side !== 'sell', k = kindOf(s), stop = k === 'stop';
        var px = c ? c.px : scnDealPx(s), dash = '—';
        var pxLab = stop ? 'Сработает при'
            : (k === 'market' ? (chk ? 'Цена около' : 'Исполнится около') : (chk ? 'Цена' : 'Заявка исполнится по'));
        var pnl = !buy && c ? scnSellPnl(s, c) : null;
        return tkRow(pxLab, px > 0 ? fmtPx(px, s) + ' ₽' : dash) +
            // стоп-заявка: чем исполнить после срабатывания — рынком или лимитом
            (stop ? tkRow('Затем ' + (buy ? 'купить' : 'продать'), chk ? scnStopHow(s)
                : '<button type="button" class="n-how" onclick="pftScStopKind()" title="Чем исполнить, когда цена дойдёт до уровня">' +
                    scnStopHow(s) + svgI(ICP.swap, 12, 2) + '</button>') : '') +
            // НКД облигации — на глазах ДО подтверждения, а не сюрпризом в проверке
            (isBond(s) && aciOf(s) > 0 ? tkRow('Накопленный купон', c ? (buy ? '' : '+') + fmtKop(c.aci) : dash) : '') +
            tkRow('Комиссия ≈', c ? fmtKop(c.fee) : dash) +
            tkRow(buy ? 'Спишется до' : 'Придёт около', c ? fmtKop(c.total) : dash) +
            (buy ? '' : tkRow((pnl < 0 ? 'Убыток' : 'Прибыль') + ' по сделке', pnl != null ? fmtSgn(pnl) : dash));
    }
    // сколько строк в расчёте — столько места держит и карточка результата
    function scnCalcN(s) {
        return 3 + (kindOf(s) === 'stop' ? 1 : 0) + (isBond(s) && aciOf(s) > 0 ? 1 : 0) + (s.side === 'sell' ? 1 : 0);
    }
    function scnStopHow(s) { return s.stopKind === 'lim' ? 'лимитной' : 'по рынку'; }
    function scnSumHtml(n) {
        // на месте расчёта после отправки — судьба заявки (см. scnFlowCard)
        if (scnFlowOn(n)) return scnFlowCard();
        var c = scnCalc(n);
        return '<div class="tk-zone n-sum">' + scnCalcRows(n, c && c.lots ? c : null, 0) + '</div>';
    }

    // ---- «У вас в портфеле»: сейчас и станет (владелец 2026-12-28) ----
    // Что уже есть по бумаге: в реплее — виртуальный счёт, вне его — брокер
    function scnOwnInfo(s) {
        if (inRp(s)) return { qty: RP.qty, avg: RP.qty > 0 ? RP.cost / RP.qty : 0, last: rpPx(),
            total: rpEquity(), free: RP.money };
        var p = posOf(s.uid), free = T.pos.money, val = portValue();
        return { qty: p ? p.qty : haveQty(s), avg: p && p.avg > 0 ? p.avg : 0,
            last: sxPrice(s) || (p && p.last) || 0,
            total: free != null || val != null ? (free || 0) + (val || 0) : 0, free: free };
    }
    function scnOwnRows(n, c, chk) {
        var s = S(n), buy = s.side !== 'sell', h = scnOwnInfo(s), dash = '—';
        var ok = scnFits(n, c), q = ok ? c.qty : 0;
        var q1 = buy ? h.qty + q : h.qty - q;
        // средняя меняется только докупкой: продажа списывает бумаги по той же.
        // У короткой позиции и у позиции без средней «станет» честно неизвестно
        var a1 = !buy ? h.avg : (h.qty < 0 || (h.qty > 0 && !(h.avg > 0)) || !(q1 > 0)) ? 0
            : (h.qty * h.avg + (ok ? (inRp(s) ? c.total : c.px * q) : 0)) / q1;
        function qt(v) { return v.toLocaleString('ru-RU') + ' шт'; }
        function sh(v) { return h.total > 0 && h.last > 0 ? fmtN(Math.max(0, v * h.last / h.total * 100), 1) + ' %' : dash; }
        function r(lab, a, b, ca, cb) {
            return '<div class="n-r3"><span>' + lab + '</span><b' + (ca ? ' class="' + ca + '"' : '') + '>' + a +
                '</b><b class="n-to' + (cb ? ' ' + cb : '') + '">' + (ok ? b : dash) + '</b></div>';
        }
        var out = r('Количество', qt(h.qty), qt(q1)) +
            r('Средняя цена', h.qty && h.avg > 0 ? fmtPx(h.avg, s) + ' ₽' : dash, q1 && a1 > 0 ? fmtPx(a1, s) + ' ₽' : dash) +
            r('Доля в портфеле', sh(h.qty), sh(q1));
        if (chk) {
            if (h.free != null) out += r('Свободные деньги', fmtRub(h.free),
                ok ? fmtRub(buy ? h.free - c.total : h.free + c.total) : dash);
        } else if (buy && h.qty > 0 && h.avg > 0 && h.last > 0) {
            var p0 = (h.last - h.avg) * h.qty, p1 = (h.last - a1) * q1;
            out += r('Прибыль', fmtSgn(p0), fmtSgn(p1), p0 < 0 ? 'r' : 'g', ok ? (p1 < 0 ? 'r' : 'g') : '');
        }
        return out;
    }
    var scnOwnWide = false;   // портфель раскрыли руками, хотя рядом плашка
    window.pftScOwnShow = function () {
        scnOwnWide = true;
        scnTicketBits();
        var sc = document.querySelector('#btScnDeal .n-scr');
        if (sc) sc.scrollTop = sc.scrollHeight;
    };
    function scnOwnHtml(n, c, chk) {
        var s = S(n), h = scnOwnInfo(s), ttl = inRp(s) ? 'У вас в реплее' : 'У вас в портфеле';
        // раскрыли «Стоп и тейк» — портфель складывается в строку: кнопка внизу
        // стоит на месте при любом сочетании карточек. Так же уступает место плашке
        // (нет связи, спред, план), если экран невысокий
        var prot = !chk && scnProtOpen && scnProtOn(s);
        var note = !chk && !prot && window.innerHeight < 940 && !!(scnStaleInner(n) || scnPlanInner() || scnWarnHtml(n));
        if (!chk && !note) scnOwnWide = false;
        if (prot || (note && !scnOwnWide)) {
            var ok = scnFits(n, c), q1 = h.qty + (ok ? c.qty : 0);
            return '<div class="tk-zone n-pos shut"><button type="button" class="n-hd n-fold" onclick="' + (prot ? 'pftScProtFold()' : 'pftScOwnShow()') + '" ' +
                'aria-expanded="false"><b>' + ttl + '</b><span class="n-fr"><em>' + h.qty.toLocaleString('ru-RU') +
                (ok ? ' → ' + q1.toLocaleString('ru-RU') : '') + ' шт</em>' + svgI(ICP.down, 14, 2.2) + '</span></button></div>';
        }
        return '<div class="tk-zone n-pos"><div class="n-hd n-r3"><b>' + ttl + '</b><em>сейчас</em><em>станет</em></div>' +
            '<div class="n-rs">' + scnOwnRows(n, c, chk) + '</div></div>';
    }

    // ---- доля от доступного: дорожка и чипы ----
    function scnShareOf(n) {   // 0…1 — где сейчас стоит бегунок
        var s = S(n), v = +simpleSum || 0;
        if (!(v > 0)) return 0;
        if (unitOf(s) === 'rub' && s.side !== 'sell') {
            var free = scnFree();
            return free > 0 ? Math.min(1, v / free) : 0;
        }
        var mx = scnMaxLots(n), c = scnCalc(n);
        return mx > 0 && c ? Math.min(1, c.lots / mx) : 0;
    }
    // Доля от доступного. В рублях — ровно доля ДЕНЕГ (а не ближайший лот): цена
    // тикает, и «Всё» обязано оставаться «всё», а не терять лот на каждом шаге
    function scnShareVal(n, k) {
        var s = S(n), mx = scnMaxLots(n);
        if (unitOf(s) === 'rub' && s.side !== 'sell') {
            var free = scnFree();
            return free > 0 ? Math.floor(free * k) : 0;
        }
        var lots = Math.floor(mx * k + 1e-9);
        return unitOf(s) === 'lot' ? lots : Math.ceil(lots * scnPerLot(s, scnDealPx(s)) - 1e-6);
    }
    window.pftScShare = function (k) {
        var n = sxSlot();
        if (S(n).side !== 'sell' && scnFree() == null) { toast('Свободные деньги ещё не пришли от брокера — секунду', true); return; }
        var v = scnShareVal(n, Math.max(0, Math.min(1, +k || 0)));
        simpleSum = v > 0 ? String(v) : '';
        scnFields(n, 1);
        scnTicketBits();
    };
    // ДОЛИ, А НЕ СУММЫ (мокап «Витража»): доля честнее круглых рублей — она про
    // ваши деньги, а не про абстрактную сумму, и помещается в узкую колонку
    function scnPresetsHtml(n) {
        return [[0.1, '10 %'], [0.25, '25 %'], [0.5, '50 %'], [1, 'Всё']].map(function (p) {
            var v = scnShareVal(n, p[0]), off = !(v > 0);
            return '<b class="' + (!off && +simpleSum === v ? 'on' : '') + (off ? ' off' : '') +
                '" role="button" tabindex="' + (off ? -1 : 0) + '"' + (off ? ' aria-disabled="true"' : '') +
                ' onclick="' + (off ? '' : 'pftScShare(' + p[0] + ')') + '">' + p[1] + '</b>';
        }).join('');
    }
    // переплату называем круглым числом: 469 ₽ точности не добавляет, а «≈» честнее
    function scnTen(v) { return v >= 100 ? Math.round(v / 10) * 10 : Math.round(v); }
    // спред-гвард: предупреждение о переплате в рублях + «лимитка у спреда».
    // Родной брат гварда свежести, но НЕ замок — отправить по рынку можно.
    function scnWarnHtml(n) {
        var s = S(n), buy = s.side !== 'sell';
        if (kindOf(s) !== 'market') return '';   // у лимитной и стопа цена своя
        var sp = spreadInfo(s);
        var c = scnCalc(n);
        if (!sp || sp.pct < SPREAD_WARN || !scnFits(n, c)) return '';
        var inc = (s.meta && s.meta.minInc) || 0.01;
        var lim = buy ? sp.bid + inc : sp.ask - inc;
        var over = c.qty * (buy ? sp.ask - lim : lim - sp.bid);
        if (!(over > 0)) return '';
        var pct = (sp.pct * 100).toLocaleString('ru-RU', { maximumFractionDigits: 1 });
        // ПРЕДУПРЕЖДЕНИЕ = .wn.warn мокапа: кружок-значок, фраза с жирным числом
        return '<div class="wn warn"><span class="ic">' + svgI(ICP.warn, 13, 2) + '</span>' +
            '<span title="Столько потеряет заявка по рынку против лимитной у спреда"><b>Спред ' + pct + ' %:</b> ' +
            (buy ? 'переплата' : 'недобор') + ' ≈ ' + fmtRub(scnTen(over)) + '</span>' +
            '<u role="button" tabindex="0" onclick="pftScLimit(' + lim.toFixed(6) + ')">Лимитка ' + fmtPx(lim, s) + ' ₽</u></div>';
    }
    window.pftScLimit = function (px) {
        if (!(px > 0)) return;
        var n = sxSlot(), s = S(n);
        // лимитка встаёт в видимую строку цены тикета (теперь она везде)
        s.kind = 'limit';
        s.price = String(scnSnap(+px, s));
        saveSlots();
        scnTicketRedraw(n);
        toast('Лимитка у спреда: заявка встанет по вашей цене — отправка всё равно только кнопкой');
    };
    // Полная пересборка заявки (строки добавились/ушли) + привязка полей.
    // Обычная перерисовка трогает ТОЛЬКО карточку сделки (#btScnDeal): стакан
    // рядом не моргает от кнопок сделки (владелец 2026-07-24). Целиком карточка
    // собирается, лишь когда меняется её состав: появился или ушёл стакан.
    // scnWipe — «узлы сейчас меняем мы»: часть браузеров шлёт blur полю в момент
    // удаления, и обработчик полез бы править уже снятую разметку.
    var scnWipe = 0;
    function scnTicketRedraw(n) {
        var el = dq('btScnTicket');
        if (!el) return;
        var vw = RP ? 'deal' : scnTktView();
        var deal = dq('btScnDeal'), book = dq('btScnTkDepth');
        scnWipe++;
        if (deal && vw !== 'depth' && !!book === (vw === 'split')) {
            // прокрутка карточек переживает пересборку: на низком экране клик по
            // чипу внизу иначе отбрасывал бы к началу
            var sc = deal.querySelector('.n-scr'), top = sc ? sc.scrollTop : 0;
            // избранное обновляет себя само: пересборка унесла бы курсор из поиска
            if (fvOn() && dq('btFv')) { scnWipe--; fvPaint(); return; }
            deal.innerHTML = scnDealHtml(n);
            if (top && (sc = deal.querySelector('.n-scr'))) sc.scrollTop = top;
        } else {
            el.innerHTML = scnTicketHtml(n);
            scnDepthRepaint();   // высоту колонки знаем только теперь — число цен сразу верное
        }
        scnWipe--;
        sxWire();
        scnTicketBits();
    }
    // ---- кнопка «Купить» ----
    // Гаснет С ПРИЧИНОЙ, не серым молчанием (экран 09): что мешает — прямо в
    // кнопке. В счастливом пути она называет количество («Купить 199 лотов»),
    // а подписи под ней больше нет: комиссия и итог стоят карточкой выше
    // (владелец 2026-12-28), подробность причины — во всплывающей подсказке.
    // Состояние отдельно от разметки: тик сцены ПРАВИТ живую кнопку, а не
    // пересобирает её (scnCtaPatch) — иначе на быстрой плёнке реплея узел
    // умирал между нажатием и отпусканием (владелец 2026-07-29)
    // fix — расчёт из проверки заявки: лоты там уже зафиксированы, меняется только цена
    function scnCtaState(n, fix) {
        var s = S(n), buy = s.side !== 'sell', k = kindOf(s), stop = k === 'stop';
        var c = fix || scnCalc(n), blk = scnSubmitBlock(n), have = haveQty(s), short = scnShortfall(n, c);
        var px = scnDealPx(s), last = sxPrice(s), v = protVals(s);
        var can = false, label, note = '';
        if (blk) {
            label = blk;
            if (blk.indexOf('Биржа закрыта') === 0) note = 'Заполненная заявка останется здесь до утра, цена к открытию обновится';
        } else if (s.busy) label = 'Отправляем…';
        else if (!buy && !(have > 0)) { label = 'Продавать нечего'; note = 'Этой бумаги у вас нет'; }
        else if (!(px > 0)) label = k === 'market' ? 'Ждём цену от брокера' : 'Укажите цену';
        // Стоп по ту сторону рынка сработал бы в ту же секунду: стоп на продажу
        // стоит НИЖЕ рынка, на покупку — выше. Брокер такую ошибку не ловит
        else if (stop && last > 0 && (buy ? px <= last : px >= last)) label = 'Стоп должен быть ' + (buy ? 'выше' : 'ниже') + ' рынка';
        else if (!fix && !(+simpleSum > 0)) label = stop ? 'Поставить стоп' : (buy ? 'Купить' : 'Продать');
        else if (!c || !c.lots) {
            label = 'Меньше одного лота';
            if (c && c.need > 0) note = 'Один лот стоит ' + fmtKop(c.need) + ' с комиссией';
        } else if (short > 0) {
            label = 'Не хватает ' + fmtRub(Math.ceil(short));
            note = '«Всё» подставит сумму, на которую хватает денег';
        } else if (!buy && c.qty > have) {
            label = 'У вас только ' + have.toLocaleString('ru-RU') + ' шт';
            note = '«Всё» подставит всю позицию';
        } else if (v.sl > 0 && v.sl >= px) label = 'Стоп должен быть ниже цены';
        else if (v.tp > 0 && v.tp <= px) label = 'Тейк должен быть выше цены';
        else {
            can = true;
            label = stop ? 'Поставить стоп на ' + lotsTxt(c) : (buy ? 'Купить ' : 'Продать ') + lotsTxt(c);
            if (inRp(s)) { label += ' в реплее'; note = 'Деньги виртуальные, комиссия считается как настоящая'; }
            else if (scnCfAuction(s)) {
                // рыночной заявки в аукционе не существует: уйдёт лимитка по
                // предварительной цене, исполнение лучше лимита возможно
                label += ' в аукционе';
                note = 'Идёт аукцион: уйдёт лимитная заявка по предварительной цене';
            } else if (stop) note = 'Пока цена не дойдёт до уровня, деньги и бумаги остаются как есть';
        }
        return { label: label, note: note, can: can, sell: !buy };
    }
    function scnCtaHtml(n) {
        var v = scnCtaState(n);
        return '<button type="button" class="tk-go' + (v.sell ? ' sell' : '') + (v.can ? '' : ' dis') + '" ' +
            (v.can ? '' : 'disabled ') + 'title="' + PF.attr(v.note) + '" onclick="pftSxGo(event)">' + esc(v.label) + '</button>';
    }
    // тик сцены: правим ЖИВУЮ кнопку — текст, класс, disabled. Узел переживает
    // любую частоту тиков, ховер не сбрасывается, нажатие не теряется
    function scnCtaPut(btn, v) {
        if (!btn) return;
        if (btn.textContent !== v.label) btn.textContent = v.label;
        if (btn.title !== v.note) btn.title = v.note;
        btn.classList.toggle('sell', v.sell);
        btn.classList.toggle('dis', !v.can);
        if (btn.disabled !== !v.can) btn.disabled = !v.can;
    }
    function scnCtaPatch(n) {
        var box = dq('btScnCta');
        scnCtaPut(box && box.querySelector('.tk-go'), scnCtaState(n));
    }
    // ---- вид карточки тикета «Старта»: Сделка / Стакан / Сплит ----
    // (владелец 2026-07-23): стакан приходит прямо в карточку, сплит
    // раздваивает её на стакан + заявку и поджимает герой слева
    function scnTktView() {
        var v = stageObj().layers.tktView;
        return v === 'depth' || v === 'split' ? v : 'deal';
    }
    // иконки переключателя (владелец 2026-07-24: три слова были шумом → значки,
    // активный залит акцентом, стакан — зелёным). Заголовок слева называет режим:
    // «Заявка» для сделки И сплита, «Стакан» только когда книга во всю карточку —
    // слова «Сплит» заголовком нет
    var IC_FORM = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3.2" width="12" height="13.6" rx="2.6"/><line x1="6.8" y1="7.3" x2="13.2" y2="7.3"/><line x1="6.8" y1="9.9" x2="11" y2="9.9"/><rect x="6.6" y="12.3" width="6.8" height="2.1" rx="1.05" fill="currentColor" stroke="none"/></svg>';
    var IC_BOOK = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><line x1="6" y1="4.6" x2="15" y2="4.6"/><line x1="9.6" y1="7.3" x2="15" y2="7.3"/><line x1="9.6" y1="12.7" x2="15" y2="12.7"/><line x1="5" y1="15.4" x2="15" y2="15.4"/></svg>';
    var IC_SPLIT = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.4" y="3.4" width="13.2" height="13.2" rx="2.8"/><line x1="9.7" y1="3.6" x2="9.7" y2="16.4"/><line x1="5.6" y1="7.2" x2="7.9" y2="7.2"/><line x1="5.6" y1="10" x2="7.9" y2="10"/><line x1="5.6" y1="12.8" x2="7.9" y2="12.8"/><line x1="11.6" y1="8" x2="14.6" y2="8"/><line x1="11.6" y1="11.4" x2="13.8" y2="11.4"/></svg>';
    // IC_KINFO — кружок-инфо: живёт в баннере несвежих данных (.wn.info)
    var IC_KINFO = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="10" cy="10" r="7"/><line x1="10" y1="9.4" x2="10" y2="13.4"/><circle cx="10" cy="6.7" r="0.5" fill="currentColor" stroke="currentColor" stroke-width="1.3"/></svg>';
    // ПЕРЕКЛЮЧАТЕЛЬ ВИДА = .tkt-tabs мокапа: три <i> в рамке, активный залит
    // стеклом. Значки наши (мокап рисует их символами ▤▥▦)
    function scnTktTabsHtml() {
        var v = scnTktView();
        if (fvOn()) v = '';   // открыто избранное: ни один вид не выбран, любой вернёт к заявке
        function it(k, icon, tip) {
            return '<i class="' + (v === k ? 'on' : '') + '" role="tab" tabindex="0" ' +
                'aria-selected="' + (v === k) + '" title="' + tip + '" onclick="pftScTkt(\'' + k + '\')">' +
                icon + '</i>';
        }
        // сплит-тумблер ПЕРВЫМ (владелец 2026-07-31): он раскрывает стакан
        // рядом с заявкой, повторное нажатие прячет стакан обратно
        return '<span class="tkt-tabs" role="tablist">' +
            it('split', IC_SPLIT, 'Стакан рядом с заявкой — повторное нажатие прячет') +
            it('deal', IC_FORM, 'Заявка') +
            it('depth', IC_BOOK, 'Стакан — книга во всю карточку') + '</span>' + fvBtnHtml();
    }
    window.pftScTkt = function (k) {
        var o = stageObj();
        if (RP && k !== 'deal') { toast('В реплее стакана нет — только цена плёнки', true); return; }
        if (fvOn()) {
            fvShut(1);
            if (scnTktView() === k) { scnTicketRedraw(sxSlot()); return; }
        }
        // повторное нажатие активного вида-со-стаканом прячет стакан — назад
        // к чистой заявке (владелец 2026-07-31: сплит-иконка это тумблер)
        if (scnTktView() === k) {
            if (k === 'deal') return;
            k = 'deal';
        }
        o.layers.tktView = k;
        saveStageRaw(o);
        // класс и атрибут — ДО перерисовки: ширину карточки и сжатие героя
        // ведёт CSS-transition, содержимое меняется мгновенно
        var sc = dq('btScene');
        if (sc) sc.setAttribute('data-tkt', k);
        var el = dq('btScnTicket');
        if (el) el.classList.toggle('tkt-x2', k === 'split');
        scnTicketRedraw(sxSlot());
    };
    // ================= КАРТОЧКИ ЗАЯВКИ =================
    // Макет «Было и стало» (владелец 2026-12-28). Сверху вниз: сторона · тип ·
    // «Цена» · «Сумма» · расчёт · «Стоп и тейк» · «У вас в портфеле» · кнопка.
    // Подписи слева, числа карточек по центру, деньги в одной колонке по знаку ₽.
    // Кнопка ВСЕГДА у нижнего края: карточки живут в своём списке (.n-scr), и если
    // экран низкий, прокручивается он, а не кнопка.
    // Тело карточки отдельной функцией (владелец 2026-07-24): в сплите перерисовка
    // сделки не трогает стакан рядом — scnTicketRedraw патчит #btScnDeal
    // чья это заявка — прямо в её заголовке (владелец 2026-12-29)
    function scnTktName(s) {
        return s.meta ? '<em title="' + esc(s.meta.name || s.meta.ticker) + '">' + esc(s.meta.name || s.meta.ticker) + '</em>' : '';
    }
    // «Стереть» у цены и суммы: набрать число заново — одно нажатие, а не выделение.
    // Пустому полю кнопка не нужна, это решает CSS по самому полю
    function scnClrHtml(k, lab) {
        return '<button type="button" class="n-clr" onclick="pftScClr(event,\'' + k + '\')" aria-label="' + lab + '" title="Стереть">' + svgI(ICP.x, 13, 2) + '</button>';
    }
    window.pftScClr = function (ev, k) {
        if (ev) ev.preventDefault();
        if (k === 'px') scnSetPx('');
        else { simpleSum = ''; scnPutVal(dq('btSxSum'), '', 1, 1); scnTicketBits(); }
        var i = dq(k === 'px' ? 'btScnLimIn' : 'btSxSum');
        if (i) try { i.focus(); } catch (e) {}
    };
    function scnDealHtml(n) {
        var s = S(n);
        if (fvOn()) return fvHeadRow() + fvShellHtml();
        // маркер свежести из шапки снят (владелец 2026-07-31): заголовок и
        // переключатель вида, больше в шапке ничего
        var head = '<div class="tkt-h"><b class="tkt-title">Заявка' + scnTktName(s) + '</b>' + scnTktTabsHtml() + '</div>';
        if (scnCfOn(n)) return head + scnCheckHtml(n);
        scnPxSeed(n);
        var buy = s.side !== 'sell', c = scnCalc(n);
        function side(k, lab, key, on) {
            return '<b class="' + (on ? 'on' + (k === 'sell' ? ' sell' : '') : '') + '" role="button" tabindex="0" ' +
                'aria-pressed="' + on + '" onclick="pftSxSide(\'' + k + '\')">' + lab + '<kbd class="n-k">' + key + '</kbd></b>';
        }
        return head + '<div class="n-form"><div class="n-scr">' +
            '<div class="tk-side">' + side('buy', 'Купить', 'B', buy) + side('sell', 'Продать', 'S', !buy) + '</div>' +
            // в реплее типов нет: сделка проходит сразу по цене плёнки
            (inRp(s) ? '' : '<div class="tk-types" id="btScnTypes">' + scnTypesHtml(n) + '</div>') +
            '<div class="tk-warnw" id="btScnStale">' + scnStaleInner(n) + '</div>' +
            '<div class="tk-warnw" id="btScnPlan">' + scnPlanInner() + '</div>' +
            '<div class="tk-zone">' + scnPriceInner(n) + '</div>' +
            '<div class="tk-zone" id="btScnFld">' + scnAmountInner(n) + '</div>' +
            '<div class="tk-sumw" id="btScnSum">' + scnSumHtml(n) + '</div>' +
            '<div class="tk-warnw" id="btScnWarn">' + scnWarnHtml(n) + '</div>' +
            '<div class="tk-sumw" id="btScnPrz">' + scnProtHtml(n) + '</div>' +
            '<div class="tk-sumw" id="btScnOwn">' + scnOwnHtml(n, c, 0) + '</div>' +
        '</div><div class="ctaw" id="btScnCta">' + scnCtaHtml(n) + '</div></div>';
    }
    function scnTicketHtml(n) {
        var s = S(n);
        var vw = RP ? 'deal' : scnTktView();   // в реплее только «Сделка»
        // стакан на всю карточку — заголовок «Стакан» в шапке (слова «Сплит» нет)
        if (vw === 'depth') {
            var head = '<div class="tkt-h"><b class="tkt-title">Стакан' + scnTktName(s) + '</b>' + scnTktTabsHtml() + '</div>';
            return head + '<div class="tkt-depth" id="btScnTkDepth" onmouseover="pftScDepthHov(event)" onpointerdown="pftScDepDown(event)" ' +
                'onmouseleave="pftScDepthHovOff()">' + scnDepthHtml(s, 1, scnDepthDeep()) + '</div>';
        }
        // сплит: стакан слева (своя карточка), заявка справа. #btScnDeal — именно
        // её точечно перерисовывает scnTicketRedraw, стакан не моргает
        return (vw === 'split' ? '<div class="tkt-sub tkt-sub-depth"><div class="tkt-depth" id="btScnTkDepth" ' +
                'onmouseover="pftScDepthHov(event)" onpointerdown="pftScDepDown(event)" onmouseleave="pftScDepthHovOff()">' +
                scnDepthHtml(s, 0, scnDepthDeep()) + '</div></div>' : '') +
            '<div class="tkt-sub tkt-sub-deal" id="btScnDeal">' + scnDealHtml(n) + '</div>';
    }

    // ---- карточка «Цена» ----
    function numIn(v) { return numStr(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.')); }
    // ширина поля = длина числа: число стоит ровно по центру, знак ₽ — сразу за
    // ним. Длинные цены (бумаги с шагом 0,0001 и дорогие) — кеглем помельче
    function inW(txt, min) { return Math.max(min, txt.length) + 'ch'; }
    function scnPutVal(el, txt, min, force) {
        if (!el) return;
        var act = document.activeElement === el;
        if (act && !force) return;             // в поле печатают — не трогаем
        if (el.value !== txt) {
            var a = act ? el.selectionStart : 0, b = act ? el.selectionEnd : 0;
            el.value = txt;
            if (act) try { el.setSelectionRange(a, b); } catch (e) {}
        }
        scnFitIn(el, min);
    }
    function scnFitIn(el, min) {
        el.style.width = inW(el.value, min);
        if (el.parentNode) el.parentNode.classList.toggle('lng', el.value.length > 9);
    }
    // что стоит в поле: у рыночной — живая лучшая цена стакана, иначе своя
    function scnPxTxt(s) { var px = scnDealPx(s); return px > 0 ? fmtPx(px, s) : ''; }
    function scnSumTxt() { return +simpleSum > 0 ? (+simpleSum).toLocaleString('ru-RU') : ''; }
    function scnPxNow(s) {
        var last = sxPrice(s);
        return inRp(s) ? 'по плёнке' : (last > 0 ? 'сейчас ' + fmtPx(last, s) : '');
    }
    // насколько цена отстоит от рынка — словами, а не голым минусом
    function scnPxGap(s) {
        if (inRp(s)) return 'сделка пройдёт сразу по этой цене';
        var px = scnDealPx(s), last = sxPrice(s);
        if (s.kind === 'market') {
            if (scnMktState(s) === 'auction') return 'идёт аукцион, цена предварительная';
            return !(px > 0) ? 'ждём цену от брокера'
                : bestPx(s, s.side === 'sell' ? 'bid' : 'ask') > 0 ? 'лучшая цена в стакане' : 'цена последней сделки';
        }
        if (!(px > 0)) return 'укажите цену';
        if (!(last > 0)) return 'рыночной цены пока нет';
        var d = (px - last) / last * 100;
        return Math.abs(d) < 0.005 ? 'вровень с рынком' : fmtN(d, 2) + ' % ' + (d < 0 ? 'ниже' : 'выше') + ' рынка';
    }
    // промах мимо рынка в невыгодную сторону дальше 5 % — подпись краснеет: такую
    // цену чаще всего даёт опечатка (тот же порог, что у обычного тикета)
    function scnPxFar(s) {
        var px = scnDealPx(s), last = sxPrice(s);
        if (inRp(s) || s.kind !== 'limit' || !(px > 0) || !(last > 0)) return false;
        return (s.side === 'sell' ? last - px : px - last) / last > FF_DEV;
    }
    function scnPriceInner(n) {
        var s = S(n), rp = inRp(s), v = scnPxTxt(s), lab = !rp && s.kind === 'stop' ? 'Сработает при' : 'Цена';
        function step(d, ic, tip) {
            return '<button type="button" class="n-st" onclick="pftScStep(' + d + ')" aria-label="' + tip + '" title="' + tip + '">' +
                svgI(ic, 17, 1.8) + '</button>';
        }
        return '<div class="n-hd"><b>' + lab + '</b><em id="btScnPxNow">' + scnPxNow(s) + '</em></div>' +
            '<div class="n-cell"><div class="n-big' + (rp ? ' n-mid' : '') + '">' +
                (rp ? '' : step(-1, ICP.minus, 'Дешевле на шаг цены')) +
                '<label class="n-val' + (v.length > 9 ? ' lng' : '') + '"><input id="btScnLimIn" type="text" inputmode="decimal" ' +
                    'autocomplete="off" spellcheck="false" value="' + esc(v) + '" style="width:' + inW(v, 2) + '" placeholder="0" ' +
                    (rp ? 'readonly tabindex="-1" ' : '') + 'aria-label="' + lab + ', рублей за штуку"><small>₽' + (rp ? '' : scnClrHtml('px', 'Стереть цену')) + '</small></label>' +
                (rp ? '' : step(1, ICP.plus, 'Дороже на шаг цены')) + '</div>' +
            '<div class="n-sub' + (scnPxFar(s) ? ' r' : '') + '" id="btScnGap">' + scnPxGap(s) + '</div>' +
            (rp ? '' : '<div class="tk-pre" id="btScnOff">' + scnOffHtml(n) + '</div>') + '</div>';
    }
    // Новая бумага: у лимитной и стопа цены ещё нет. Как только придут котировки,
    // ставим отправную точку: лимит вровень с рынком, стоп на 3 % в сторону убытка.
    // Один раз на бумагу: стёртую цену сами не возвращаем
    function scnPxSeed(n) {
        var s = S(n), last = sxPrice(s);
        if (!s.pxSeed || inRp(s) || s.loading || !(last > 0)) return;
        s.pxSeed = false;
        if (s.kind !== 'market' && !(+s.price > 0)) s.price = scnPxDef(s, last);
    }
    function scnPxDef(s, last) {
        return String(scnSnap(s.kind === 'stop' ? last * (s.side === 'sell' ? 0.97 : 1.03) : last, s));
    }
    // Цена заявки меняется ОДНОЙ дорогой: поле, шаг, чип, стрелки, клик по
    // стакану. Правка рыночной цены делает заявку лимитной: своя цена и есть лимит
    function scnSetPx(str, typing) {
        var n = sxSlot(), s = S(n);
        if (inRp(s)) return;
        s.pxSeed = false;
        if (s.kind === 'market') s.kind = 'limit';
        s.price = str;
        saveSoon();
        if (!typing) scnPutVal(dq('btScnLimIn'), scnPxTxt(s), 2, 1);
        scnTicketBits();
    }
    window.pftScStep = function (d) {
        var s = S(sxSlot());
        if (inRp(s)) return;
        var px = scnDealPx(s) || sxPrice(s), v = scnSnap(px + d * pxStep(s), s);
        if (px > 0 && v > 0) scnSetPx(String(v));
    };
    window.pftScOff = function (o) {
        var s = S(sxSlot()), last = sxPrice(s);
        if (last > 0) scnSetPx(String(scnSnap(last * (1 + o / 100), s)));
    };

    // ---- карточка «Сумма» / «Лоты» ----
    // справа в шапке — из чего тратим: свободные деньги или своя позиция
    function scnCapInner(n) {
        var s = S(n);
        if (s.side === 'sell') return 'у вас ' + haveQty(s).toLocaleString('ru-RU') + ' шт';
        var free = scnFree();
        return free != null ? (inRp(s) ? 'виртуально ' : 'свободно ') + fmtRub(free) : '';
    }
    // под числом — та же заявка в другой единице; нажатие меняет их местами
    function scnSwapInner(n) {
        var s = S(n), c = scnCalc(n), rub = unitOf(s) === 'rub', lot = lotOf(s), t;
        if (!c) t = rub ? 'в лотах' : 'в рублях';
        else if (!c.lots) t = c.need > 0 ? 'один лот стоит ' + fmtRub(Math.ceil(c.need)) : 'меньше одного лота';
        else t = (rub ? lotsTxt(c) : '≈ ' + fmtRub(c.gross)) + (lot > 1 ? ' · ' + c.qty.toLocaleString('ru-RU') + ' шт' : '');
        return '<span>' + t + '</span>' + svgI(ICP.swap, 12, 2);
    }
    function scnAmountInner(n) {
        var s = S(n), rub = unitOf(s) === 'rub', v = scnSumTxt(), pct = (scnShareOf(n) * 100).toFixed(1);
        return '<div class="n-hd"><b>' + (rub ? 'Сумма' : 'Лоты') + '</b><em id="btScnCap">' + scnCapInner(n) + '</em></div>' +
            '<div class="n-cell"><div class="n-big n-mid"><label class="n-val' + (v.length > 9 ? ' lng' : '') + '">' +
                '<input id="btSxSum" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" value="' + esc(v) + '" ' +
                    'style="width:' + inW(v, 1) + '" placeholder="0" aria-label="' + (rub ? 'Сумма в рублях' : 'Количество лотов') + '">' +
                '<small>' + (rub ? '₽' : '') + scnClrHtml('sum', 'Стереть сумму') + '</small></label></div>' +
            '<button type="button" class="n-sub" id="btScnSwap" onclick="pftScUnit()" title="' +
                (rub ? 'Указать в лотах' : 'Указать в рублях') + '">' + scnSwapInner(n) + '</button>' +
            // дорожка мокапа (.tk-sl): заливка <i>, бегунок <u>; двигает её
            // настоящий <input type="range"> сверху — мышь, палец и стрелки даром
            '<div class="tk-sl" id="btScnSlider"><i style="width:' + pct + '%"></i><u style="left:calc(' + pct + '% - 6px)"></u>' +
                '<input type="range" id="btScnRng" min="0" max="100" step="1" value="' + Math.round(pct) + '" ' +
                    'aria-label="Доля от доступного" oninput="pftScShare(this.value / 100, 1)"></div>' +
            '<div class="tk-pre" id="btScnPre">' + scnPresetsHtml(n) + '</div></div>';
    }

    // ---- «Стоп и тейк»: защита покупки (владелец 2026-12-28) ----
    // Только у обычной покупки: у продажи защищать нечего, стоп-заявка сама и есть
    // защита, а в реплее стопов нет. Уровни уйдут на биржу ПОСЛЕ исполнения
    // основной заявки (armProtection), до этого живут черновиком здесь и на графике.
    var scnProtOpen = false;
    function scnProtOn(s) { return s.side !== 'sell' && kindOf(s) !== 'stop' && !inRp(s); }
    function protVals(s) {
        return scnProtOn(s) ? { tp: +s.protTp || 0, sl: +s.protSl || 0 } : { tp: 0, sl: 0 };
    }
    function scnProtCap(s) {
        var v = protVals(s);
        return (v.sl > 0 ? '<em class="r">стоп ' + fmtPx(v.sl, s) + '</em>' : '') +
            (v.tp > 0 ? '<em class="g">тейк ' + fmtPx(v.tp, s) + '</em>' : '') ||
            '<em>не заданы</em>';
    }
    // чем кончится сделка, если сработает этот уровень: с комиссией туда и обратно
    function scnProtPnl(k, px, c) {
        var back = px * c.qty * feePct() / 100;
        return k === 'sl' ? -((c.px - px) * c.qty + c.fee + back) : (px - c.px) * c.qty - c.fee - back;
    }
    function scnProtBad(k, v, px) { return v > 0 && px > 0 && (k === 'sl' ? v >= px : v <= px); }
    // полоса под полем: слева слово, справа сумма. Полосы стопа и тейка одной
    // ширины, знак ₽ — ровно под знаком ₽ поля
    function scnProtStrip(n, k) {
        var s = S(n), v = protVals(s)[k], px = scnDealPx(s), c = scnCalc(n), has = !!(c && c.lots);
        if (scnProtBad(k, v, px)) return { cls: 'r', lab: k === 'sl' ? 'Нужно ниже' : 'Нужно выше', val: fmtPx(px, s) + ' ₽' };
        if (!(v > 0) || !has || !(px > 0)) return { cls: '', lab: k === 'sl' ? 'Потеря ≈' : 'Прибыль ≈', val: '—' };
        var p = Math.round(scnProtPnl(k, v, c));
        return { cls: p < 0 ? 'r' : 'g', lab: p < 0 ? 'Потеря ≈' : 'Прибыль ≈',
            val: (p < 0 ? '−' : '+') + Math.abs(p).toLocaleString('ru-RU') + ' ₽' };
    }
    function scnProtGap(n, k) {
        var s = S(n), v = protVals(s)[k], px = scnDealPx(s);
        return v > 0 && px > 0 ? (v < px ? '−' : '+') + fmtN((v / px - 1) * 100, 1) + ' %' : '';
    }
    var SCN_PROT_OFF = { sl: [-2, -3, -5], tp: [3, 5, 10] };
    function scnProtChips(n, k) {
        var s = S(n), v = protVals(s)[k], px = scnDealPx(s);
        return SCN_PROT_OFF[k].map(function (o) {
            var on = px > 0 && v > 0 && Math.abs(scnSnap(px * (1 + o / 100), s) - v) < 1e-9;
            return '<b class="' + (on ? 'on' : '') + '" role="button" tabindex="0" onclick="pftScProtSet(\'' + k + '\',' + o + ')">' +
                (o < 0 ? '−' : '+') + Math.abs(o) + ' %</b>';
        }).join('');
    }
    function scnProtHtml(n) {
        var s = S(n);
        if (!scnProtOn(s)) return '';
        function leg(k, lab) {
            var v = protVals(s)[k], st = scnProtStrip(n, k), up = k === 'sl' ? 'Sl' : 'Tp';
            return '<div class="n-prc"><div class="n-prh"><span>' + lab + '</span><em id="btScnPrG' + up + '">' + scnProtGap(n, k) + '</em></div>' +
                '<label class="n-prv"><input id="btScnProt' + up + '" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" ' +
                    'value="' + (v > 0 ? esc(fmtPx(v, s)) : '') + '" placeholder="цена" aria-label="' + lab + ', цена">' +
                '<button type="button" id="btScnPrX' + up + '"' + (v > 0 ? '' : ' hidden') + ' onclick="pftScProtClr(\'' + k + '\')" ' +
                    'aria-label="Убрать" title="Убрать">' + svgI(ICP.x, 13, 2.2) + '</button><small>₽</small></label>' +
                '<div class="n-prk" id="btScnPrC' + up + '">' + scnProtChips(n, k) + '</div>' +
                '<div class="n-prm ' + st.cls + '" id="btScnPrM' + up + '"><span>' + st.lab + '</span><b>' + st.val + '</b></div></div>';
        }
        return '<div class="tk-zone n-prz' + (scnProtOpen ? ' on' : '') + '">' +
            '<button type="button" class="n-hd n-fold" onclick="pftScProtFold()" aria-expanded="' + scnProtOpen + '">' +
                '<b>Стоп и тейк</b><span class="n-fr"><span id="btScnPrCap">' + scnProtCap(s) + '</span>' + svgI(ICP.down, 14, 2.2) + '</span></button>' +
            (scnProtOpen ? '<div class="n-prw">' + leg('sl', 'Стоп-лосс') + leg('tp', 'Тейк-профит') + '</div>' : '') + '</div>';
    }
    // тик: числа карточки правим точечно, сами поля не пересобираем
    function scnProtBits(n) {
        var s = S(n);
        scnSet('btScnPrCap', scnProtCap(s));
        if (!scnProtOpen || !dq('btScnProtSl')) return;
        [['sl', 'Sl'], ['tp', 'Tp']].forEach(function (z) {
            var k = z[0], up = z[1], v = protVals(s)[k], st = scnProtStrip(n, k);
            var el = dq('btScnProt' + up), t = v > 0 ? fmtPx(v, s) : '';
            if (el && document.activeElement !== el && el.value !== t) el.value = t;
            scnSet('btScnPrG' + up, scnProtGap(n, k));
            scnSet('btScnPrC' + up, scnProtChips(n, k));
            scnSet('btScnPrM' + up, '<span>' + st.lab + '</span><b>' + st.val + '</b>');
            var m = dq('btScnPrM' + up); if (m) m.className = 'n-prm ' + st.cls;
            var x = dq('btScnPrX' + up); if (x) x.hidden = !(v > 0);
        });
    }
    window.pftScProtFold = function () {
        scnProtOpen = !scnProtOpen;
        scnTicketRedraw(sxSlot());
        // на низком экране раскрытая строка может уйти под кнопку — подводим её
        var sc = scnProtOpen && document.querySelector('#btScnDeal .n-scr');
        if (sc) sc.scrollTop = sc.scrollHeight;
    };
    // с плашки черновика на графике — сразу в поле этого уровня
    function scnProtShow(k) {
        fvShut();
        if (scnTktView() === 'depth') window.pftScTkt('split');
        if (scnCf) { scnCf = null; scnTicketRedraw(sxSlot()); }
        if (!scnProtOpen) window.pftScProtFold();
        var i = dq(k === 'tp' ? 'btScnProtTp' : 'btScnProtSl');
        if (i) try { i.focus(); i.select(); } catch (e) {}
    }
    // Уровни уехали вместе с заявкой: строка сворачивается и ждёт следующую. Правим
    // только её — в поле суммы человек мог уже начать печатать
    function scnProtReset(n) {
        var box = dq('btScnPrz');
        scnProtOpen = false;
        if (box && sxSlot() === n) {
            scnWipe++;
            box.innerHTML = scnProtHtml(n);
            scnWipe--;
        }
        scnTicketBits();
    }
    // записать уровень: '' — убрать. Поле обновляем, только если печатает не человек
    function scnProtPut(k, str, typing) {
        var n = sxSlot(), s = S(n);
        s[k === 'tp' ? 'protTp' : 'protSl'] = str;
        s.prot = +s.protTp > 0 || +s.protSl > 0;
        saveSoon();
        var el = dq('btScnProt' + (k === 'tp' ? 'Tp' : 'Sl'));
        if (el && !typing) el.value = +str > 0 ? fmtPx(+str, s) : '';
        scnTicketBits();
        scnKLv();
    }
    window.pftScProtSet = function (k, o) {
        var s = S(sxSlot()), px = scnDealPx(s);
        if (px > 0) scnProtPut(k, String(scnSnap(px * (1 + o / 100), s)));
    };
    // крестик: в поле карточки и на плашке черновика прямо на графике
    window.pftScProtClr = function (k) { scnProtPut(k, ''); };
    // «ждёт исполнения»: защита ещё не на бирже (встанет из pendingProt после
    // исполнения заявки) — снять её можно у нас, без брокера
    window.pftScPendClr = function (oid, k) {
        var p = pendingProt[oid];
        if (!p) return;
        p[k] = 0;
        if (!(p.tp > 0) && !(p.sl > 0)) delete pendingProt[oid];
        savePend();
        if (scnFlow && scnFlow.orderId === oid) { scnFlow[k] = 0; scnFlowPaint(); }
        toast((k === 'tp' ? 'Тейк' : 'Стоп') + ' по этой заявке не выставится');
        scnKLv();
    };

    // ---- полоса позиций: чипы вместо таблицы (мокап 03, пины 6–7) ----
    var scnClosesTs = 0;
    // цены закрытия для дневной дельты чипов — одним запросом на все позиции
    function scnFetchCloses(list) {
        if (!list || !list.length || Date.now() - scnClosesTs < 60000) return;
        scnClosesTs = Date.now();
        var ins = [];
        list.slice(0, 40).forEach(function (p) { if (p.uid) ins.push({ instrumentId: p.uid }); });
        if (!ins.length) return;
        A().call('GetClosePrices', { instruments: ins }, { interactive: false }).then(function (d) {
            var q2n = A().q2n, map = {};
            ((d && d.closePrices) || []).forEach(function (x) {
                var uid = x.instrumentUid || x.figi, px = q2n(x.price);
                if (uid && px > 0) map[uid] = px;
            });
            T.closes = Object.assign(T.closes || {}, map);   // опоздавший ответ прежнего счёта не стирает нынешний
            sxTick();
        }).catch(function () { /* тихо: чипы просто без дневной дельты */ });
    }
    var POS_CHIPS = 5;
    function scnPosInner() {
        var list = T.port.list || [];
        var nOrd = T.orders.length + T.stops.length;
        // полоса — свёрнутое состояние ростка (вариант А): ряд пилюль-ручек
        // (раунд 3, мокап 03 понравился владельцу) раскрывает панель вверх
        // сразу на нужной вкладке; повторный клик по активной — закрывает
        var open = !!stageObj().layers.deck;
        // итог портфеля живёт в пилюле «Позиции» (владелец 2026-07-23:
        // одинокая сумма у правого нижнего угла смотрелась не к месту)
        var val = portValue();
        function pill(k, lab2, extra, title) {
            var on = open && dockTab === k;
            return '<button type="button" class="ps-pill' + (on ? ' on' : '') + '" ' +
                'aria-expanded="' + on + '" title="' + title + '" ' +
                'onclick="pftScDeck(\'' + k + '\')">' + lab2 + (extra || '') + '</button>';
        }
        var pills = '<span class="ps-pills">' +
            pill('pos', 'Позиции', val != null ? ' <b>' + fmtRub(val) + '</b>' : '', 'Позиции панелью') +
            pill('orders', 'Заявки', nOrd ? ' <em>' + nOrd + '</em>' : '', 'Заявки и стопы панелью') +
            pill('hist', 'История', '', 'Исполненные сделки') +
            pill('alerts', 'Алерты', ALERTS.length ? ' <em>' + ALERTS.length + '</em>' : '', 'Подписки на цену') +
            '</span>';
        // «Счёт» — пилюля того же ряда, у правого края полосы; тема рядом с ней
        // (владелец 2026-12-29)
        var acctW = '<span class="ps-pills ps-end">' +
            (S(sxSlot()).meta ? '<span id="btScnAcctW">' + scnAcctBtnHtml() + '</span>' : '') + scnThemeHtml() + '</span>';
        if (!list.length) {
            // позиций ещё нет, но росток должен быть достижим — полоса-минимум
            return pills + '<em class="ps-none">пока пусто</em>' + acctW;
        }
        var chips = list.slice(0, POS_CHIPS).map(function (p) {
            var cl = closeOf(p);
            var d = (cl > 0 && p.last > 0) ? (p.last / cl - 1) * 100 : null;
            // знак обязателен: один цвет не различают люди с цветослепотой
            var em = d == null ? '' :
                '<em class="' + (Math.abs(d) < 0.05 ? '' : d > 0 ? 'up' : 'dn') + '">' + fmtSgnPct(d, 1) + '</em>';
            var uid = jsArg(p.uid);
            // клик всей плитки грузит бумагу; ховер раскрывает два действия
            // плитка мокапа: тикер голым текстом (моно 700 у самой плитки),
            // дельта — <em> в цвет; действия по ховеру — наша добавка
            return '<span class="ps-chip" role="button" tabindex="0" onclick="pftScChip(\'' + uid + '\')">' +
                esc(p.ticker) + em +
                '<span class="ps-acts"><u class="act" onclick="event.stopPropagation();pftScChip(\'' + uid + '\')">в сцену</u>' +
                '<u class="act sell" onclick="event.stopPropagation();pftScChipSell(\'' + uid + '\')">продать</u></span></span>';
        }).join('');
        var more = list.length > POS_CHIPS
            ? '<button type="button" class="ps-more" onclick="pftSceneBack()" ' +
              'title="Полный разбор позиций — в «Портфелях»">ещё ' + (list.length - POS_CHIPS) + svgI(ICP.go, 13, 2) + '</button>'
            : '';
        // обёртка .ps-chips — из мокапа: она держит свой зазор между плитками
        // и отступ от ряда пилюль, а не наследует общий gap полосы
        return pills + '<span class="ps-chips">' + chips + more + '</span>' + acctW;
    }
    // Кнопка «Счёт N ₽». Число — свободные деньги: это то, чем можно торговать прямо сейчас, а стоимость позиций уже
    // называет соседняя пилюля «Позиции»
    function scnAcctBtnHtml() {
        var free = T.pos.money;
        var acctOn = !!stageObj().layers.acct;
        return '<button type="button" class="ps-pill' + (acctOn ? ' on' : '') + '" onclick="pftScAcct()" aria-expanded="' + acctOn + '" ' +
            'title="Деньги и итог счёта' + (free != null ? ' · свободно ' + fmtRub(free) : '') + '">' +
            'Счёт' + (free != null ? ' <b>' + fmtRub(free) + '</b>' : '') + '</button>';
    }
    window.pftScChip = function (uid) {
        loadInstrument(sxSlot(), uid, function () {
            simpleSum = ''; scnUnit = '';
            if (PF.renderNoAnim) PF.renderNoAnim();
        });
    };
    // продажа с чипа: тикет открывается сразу с долями позиции — путь
    // «увидел минус → продал» в два клика (мокап 03, пин 7)
    window.pftScChipSell = function (uid) {
        fvShut(1);
        loadInstrument(sxSlot(), uid, function (s) {
            s.side = 'sell'; simpleSum = ''; scnUnit = '';
            saveSlots();
            if (PF.renderNoAnim) PF.renderNoAnim();
        });
    };

    // ================= РЕПЛЕЙ (раунд 3): песочница-тренажёр =================
    // Сцена уезжает в прошлое: настоящие пятиминутки случайной недели, будущее
    // скрыто, счёт виртуальный. Тот же тикет и та же кнопка — тренируется рука.
    // Состояние живёт ТОЛЬКО в сессии (никакого localStorage: тренировка — не
    // данные); выход одной кнопкой возвращает живую сцену нетронутой.
    // RP = {uid, rows[{t,o,h,l,v}], i0, i, speed, playing, timer, money, qty,
    //       cost, real, feeSum, fills[], label, done, intro, hide, lot, aci}
    // Деньги считаются одним инвариантом: money + cost = RP_START + real,
    // где cost — полный расход на удерживаемые бумаги (с комиссией и НКД).
    // Отсюда счёт = money + qty×цена = RP_START + зафиксированное + бумажное.
    var RP = null;
    var RP_START = 1000000;
    var RP_SPEED = { 1: 1400, 5: 320, 20: 80, 50: 32 };
    var rpBusy = 0;             // плёнка уже грузится — второй клик не нужен
    function rpPx() { return RP ? RP.rows[Math.min(RP.i, RP.rows.length - 1)].v : 0; }
    window.pftScReplay = function () {
        var n = sxSlot(), s = S(n);
        if (!s.uid || !s.meta) { toast('Сначала выберите бумагу — реплей идёт по ней', true); return; }
        if (rpBusy) return;
        rpBusy = 1;
        // ТЕКУЩУЮ ПЛЁНКУ НЕ УБИВАЕМ: раньше rpHalt() шёл до загрузки, и когда
        // новая неделя не приходила, сцена оставалась с мёртвым RP=null под
        // живой вуалью — «в реплей не войти снова» (владелец 2026-07-29).
        // Сейчас старая плёнка просто встаёт на паузу и ждёт исхода.
        if (RP) {
            if (RP.timer) clearInterval(RP.timer);
            RP.timer = null; RP.playing = false; RP.load = 1;
            scnSet('btScnRpDone', rpOverHtml());
            rpBarPatch();
        }
        // случайная неделя: 60–560 дней назад, от понедельника; пятиминутки
        // брокер отдаёт максимум сутками — неделя собирается пятью запросами
        var back = 60 + Math.floor(Math.random() * 500);
        var d0 = new Date(Date.now() - back * 86400000);
        while (d0.getDay() !== 1) d0 = new Date(d0.getTime() - 86400000);
        d0.setHours(3, 0, 0, 0);
        var days = [];
        for (var k = 0; k < 5; k++) days.push(new Date(d0.getTime() + k * 86400000));
        toast('Собираем плёнку недели…');
        var uid = s.uid, bk = bondK(s), q2n = A().q2n, lastErr = null;
        var chain = Promise.resolve([]);
        days.forEach(function (day) {
            chain = chain.then(function (acc) {
                // interactive — НЕ false: после перезагрузки страницы токен под
                // PIN/биометрией заперт, а тихий отказ выглядел как «плёнки нет»
                // и реплей не открывался вообще (владелец 2026-07-29). Спросить
                // PIN тут законно: реплей — действие пользователя, не пуллер.
                // Модалка одна на все пять запросов (single-flight getToken).
                return A().call('GetCandles', {
                    instrumentId: uid,
                    from: day.toISOString(),
                    to: new Date(day.getTime() + 86400000).toISOString(),
                    interval: 'CANDLE_INTERVAL_5_MIN'
                }).then(function (d) {
                    return acc.concat(((d && d.candles) || []).map(function (c) {
                        // полный OHLC: плёнка рисуется свечами (владелец 2026-07-24)
                        return { t: Date.parse(c.time), v: q2n(c.close) * bk,
                                 o: q2n(c.open) * bk, h: q2n(c.high) * bk, l: q2n(c.low) * bk };
                    }).filter(function (x) { return x.t && x.v > 0; }));
                }, function (e) { lastErr = e; return acc; });
            });
        });
        chain.then(function (rows) {
            rpBusy = 0;
            if (S(sxSlot()).uid !== uid) { rpLoadFail(''); return; }   // бумагу уже сменили
            if (rows.length < 60) {
                rpLoadFail(lastErr && lastErr.locked
                    ? 'Брокер заперт — введите PIN и нажмите «Реплей» ещё раз'
                    : (lastErr && lastErr.message)
                        ? 'Брокер не отдал плёнку: ' + lastErr.message
                        : 'За выпавшую неделю плёнки не нашлось — нажмите «Реплей» ещё раз');
                return;
            }
            if (RP && RP.timer) clearInterval(RP.timer);
            var lbl = days[0].toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) + ' — ' +
                days[4].toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
            // старт — с интро-карточки на паузе (владелец 2026-07-24: «не понял,
            // что даёт режим» — тренажёр обязан представиться до первой свечи)
            rows.sort(function (a, b) { return a.t - b.t; });   // страховка порядка
            var i0 = Math.min(24, rows.length - 1);
            RP = { uid: uid, rows: rows, i0: i0, i: i0, speed: 5, playing: false,
                   timer: null, money: RP_START, qty: 0, cost: 0, real: 0, feeSum: 0,
                   fills: [], label: lbl, done: false, intro: true, hide: 0, load: 0,
                   // лот и НКД замораживаем: «просто держал» считается ими и
                   // после того, как слот сцены уедет на другую бумагу
                   lot: (s.meta && s.meta.lot) || 1, aci: aciOf(s) };
            rpBuckets();   // сетка получасовых свечей плёнки — один раз
            rpRun();
            if (PF.renderNoAnim) PF.renderNoAnim();
        }, function (e) { rpBusy = 0; rpLoadFail((e && e.message) || 'Плёнка не загрузилась'); });
    };
    // плёнка не пришла: старая (если была) оживает на паузе, сцена цела
    function rpLoadFail(msg) {
        rpBusy = 0;
        if (RP) {
            RP.load = 0;
            scnSet('btScnRpDone', rpOverHtml());
            rpRun();
            rpBarPatch();
        }
        if (msg) toast(msg, true);
    }
    // интро, «грузим» и итог живут в одном узле-вуали (btScnRpDone)
    window.pftScRpGo = function () {
        if (!RP) return;
        RP.intro = false; RP.playing = true;
        scnSet('btScnRpDone', rpOverHtml());
        rpRun();
        rpBarPatch();
    };
    function rpHalt() {
        if (RP && RP.timer) clearInterval(RP.timer);
        RP = null;
    }
    window.pftScRpExit = function () {
        rpHalt();
        if (PF.renderNoAnim) PF.renderNoAnim();
    };
    window.pftScRpAgain = function () {
        if (!RP) return;
        RP.i = RP.i0;
        RP.money = RP_START; RP.qty = 0; RP.cost = 0; RP.real = 0; RP.feeSum = 0;
        RP.fills = [];
        RP.done = false; RP.playing = true; RP.intro = false; RP.hide = 0; RP.load = 0;
        rpRun();
        if (PF.renderNoAnim) PF.renderNoAnim();
    };
    // итог убирается с глаз и возвращается кнопкой планки: после недели надо
    // дать посмотреть на график со своими сделками (владелец 2026-07-29)
    window.pftScRpChart = function () {
        if (!RP) return;
        RP.hide = 1;
        scnSet('btScnRpDone', rpOverHtml());
        rpBarPatch();
    };
    window.pftScRpTotal = function () {
        if (!RP || !RP.done) return;
        RP.hide = 0;
        scnSet('btScnRpDone', rpOverHtml());
        rpBarPatch();
    };
    window.pftScRpPlay = function () {
        if (!RP || RP.done || RP.load) return;
        RP.playing = !RP.playing;
        RP.lastT = 0;   // после паузы догон не должен глотать плёнку скачком
        rpBarPatch();
    };
    window.pftScRpSpeed = function (k) {
        if (!RP) return;
        RP.speed = RP_SPEED[k] ? k : 5;
        rpRun();
        rpBarPatch();
    };
    function rpRun() {
        if (!RP) return;
        if (RP.timer) clearInterval(RP.timer);
        RP.lastT = 0;
        RP.timer = setInterval(rpStep, RP_SPEED[RP.speed] || 320);
    }
    function rpStep() {
        if (!RP || !RP.playing || RP.done || RP.load) return;
        if (!sceneLive() || document.visibilityState !== 'visible') { RP.lastT = 0; return; }   // плёнка ждёт зрителя
        // темп — по настенным часам: браузер душит таймеры фоновых вкладок до
        // секунды, без догона ×50 полз бы как ×1 (найдено на прогоне 2026-07-24)
        var ms = RP_SPEED[RP.speed] || 320;
        var now = Date.now(), n = 1;
        if (RP.lastT) n = Math.max(1, Math.min(60, Math.round((now - RP.lastT) / ms)));
        RP.lastT = now;
        RP.i += n;
        var end = 0;
        if (RP.i >= RP.rows.length - 1) {
            RP.i = RP.rows.length - 1;
            RP.done = true; RP.playing = false; end = 1;
            scnSet('btScnRpDone', rpOverHtml());
        }
        // планка живёт КАЖДЫЙ кадр (её узлы правятся точечно и клики не ест),
        // холст и тикет — не чаще 8 раз в секунду: на ×50 пересборка свечей и
        // кнопки «Купить» каждые 32 мс и тормозила, и съедала нажатия
        if (end || now - (rpStep._paint || 0) >= 120) {
            rpStep._paint = now;
            var s = S(sxSlot());
            scnSet('btScnChart', rpChartHtml(s));
            scnSet('btScnPrice', scnPriceHtml(s));
            scnTicketBits();
        }
        rpBarPatch();
    }
    // покупка/продажа в реплее: исполняется мгновенно по цене плёнки, деньги
    // виртуальные — но комиссия и лотность считаются как настоящие (scnCalc)
    function rpTrade(n, c, buy) {
        if (!RP || RP.done) return;
        var real = 0;
        if (buy) {
            RP.money -= c.total;
            // база позиции — ПОЛНЫЙ расход (цена + НКД + комиссия): иначе
            // зафиксированный результат врал на комиссию каждой сделки
            RP.cost += c.total;
            RP.qty += c.qty;
        } else {
            var q = Math.min(c.qty, RP.qty);
            var base = RP.qty > 0 ? RP.cost / RP.qty * q : 0;
            RP.money += c.total;
            real = c.total - base;          // выручка за вычетом комиссии минус база
            RP.real += real;
            RP.cost = Math.max(0, RP.cost - base);
            RP.qty = Math.max(0, RP.qty - c.qty);
        }
        RP.feeSum += c.fee || 0;
        RP.fills.push({ i: RP.i, t: RP.rows[RP.i].t, px: c.px, qty: c.qty, buy: buy, real: real });
        simpleSum = '';
        scnFields(n, 1);
        rpFlash(buy, c, S(n));
        sxTick();
        rpBarPatch();
    }
    // квитанция сделки плёнки — крупной карточкой над графиком (владелец
    // 2026-07-24: тост снизу «вообще непонятно и не видно»)
    function rpFlash(buy, c, s) {
        var sc = dq('btScene');
        if (!sc) return;
        var el = dq('btScnRpFlash');
        if (!el) {
            el = document.createElement('div');
            el.id = 'btScnRpFlash';
            sc.appendChild(el);
        }
        el.className = 'rp-flash ' + (buy ? 'b' : 's');
        el.innerHTML = '<i>' + (buy ? IC_UPF : IC_DNF) + '</i><span><b>' +
            (buy ? 'Куплено' : 'Продано') + ' ' + c.qty.toLocaleString('ru-RU') + ' шт × ' +
            fmtPx(c.px, s) + ' ₽</b><em>' + (buy ? 'списано ' : 'на счёт ') + fmtKop(c.total) +
            ' · комиссия настоящая, деньги виртуальные</em></span>';
        el.classList.remove('show');
        void el.offsetWidth;   // рестарт анимации
        el.classList.add('show');
        clearTimeout(rpFlash._t);
        rpFlash._t = setTimeout(function () { el.classList.remove('show'); }, 3200);
    }
    // итог: свой результат против «просто держал бумагу всю неделю»
    function rpEquity() { return RP ? RP.money + RP.qty * rpPx() : 0; }
    // бумажный результат открытой позиции: рынок минус полный расход на неё
    function rpUnreal() { return RP ? RP.qty * rpPx() - RP.cost : 0; }
    // «просто держал бумагу всю неделю» — ЧЕСТНО, теми же деньгами и лотами:
    // на старте плёнки все виртуальные деньги ушли в бумагу целыми лотами с
    // настоящей комиссией, позиция дожила до текущей свечи. Раньше сравнивали
    // с ростом цены от rows[0] — то есть от свечи за два часа ДО того, как
    // человеку дали торговать; расхождение с его результатом было ложным
    // (владелец 2026-07-29)
    function rpHoldEquity() {
        if (!RP) return RP_START;
        var px0 = RP.rows[RP.i0].v, px1 = rpPx();
        var fee = feePct() / 100, lot = RP.lot || 1, aci = RP.aci || 0;
        var perOne = (px0 + aci) * (1 + fee);
        if (!(perOne > 0) || !(px1 > 0)) return RP_START;
        var lots = Math.floor(RP_START / (perOne * lot));
        if (lots < 1) return RP_START;
        var qty = lots * lot, out = (px0 + aci) * qty;
        out += out * fee;
        return RP_START - out + qty * px1;
    }
    function rpBuys() {
        var b = 0;
        (RP ? RP.fills : []).forEach(function (f) { if (f.buy) b++; });
        return b;
    }
    function rpSign(v) { return v >= 0 ? '+' : '−'; }
    function rpRubTxt(v) { return rpSign(v) + fmtRub(Math.abs(v)); }
    function rpPctTxt(v) {
        return rpSign(v) + Math.abs(v).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' %';
    }
    // вуаль поверх сцены: интро при входе, «грузим» при смене недели, итог в конце
    function rpOverHtml() {
        if (!RP) return '';
        if (RP.load) return rpLoadHtml();
        if (RP.intro) return rpIntroHtml();
        return rpDoneHtml();
    }
    function rpLoadHtml() {
        return '<div class="rp-veil"></div><div class="rp-done">' +
            '<h4>Собираем плёнку…</h4>' +
            '<p>Брокер отдаёт пятиминутки сутками — неделя приходит пятью запросами. ' +
            'Если токен под PIN, брокер спросит его один раз.</p>' +
            '<div class="rp-row">' +
            '<button type="button" class="ub gh" onclick="pftScRpExit()">Выйти</button>' +
            '</div></div>';
    }
    function rpIntroHtml() {
        return '<div class="rp-veil"></div><div class="rp-done rp-hello">' +
            '<h4>Реплей · ' + esc(RP.label) + '</h4>' +
            '<p>Тренажёр на настоящей истории: сцена уехала в случайную неделю прошлого. ' +
            'Свечи приходят в темпе плёнки, будущее скрыто. Счёт виртуальный — <b>' +
            fmtRub(RP_START) + '</b>, но комиссия и лоты настоящие.</p>' +
            '<div class="rp-how">' +
            '<div><i>1</i><span>Смотрите плёнку — скорость ×1…×50 на планке снизу</span></div>' +
            '<div><i>2</i><span>Увидели момент — жмите <b>' + IC_PAUSE + ' паузу</b> и делайте сделку той же кнопкой, что и всегда: тренируются и <b>покупка</b>, и <b>продажа</b></span></div>' +
            '<div><i>3</i><span>Снова <b>' + IC_PLAY + '</b> — плёнка покажет, чем обернулось; результат считается на планке по ходу</span></div>' +
            '</div>' +
            '<p><em>в конце недели — итог против «просто держать бумагу»</em></p>' +
            '<div class="rp-row">' +
            '<button type="button" class="ub pri" onclick="pftScRpGo()">Поехали</button>' +
            '<button type="button" class="ub gh" onclick="pftScReplay()">Другая неделя</button>' +
            '<button type="button" class="ub gh" onclick="pftScRpExit()">Выйти</button>' +
            '</div></div>';
    }
    // Итог недели — ДЕНЬГАМИ (владелец 2026-07-29: «нужно показывать сумму в
    // рублях»). Разложен так, чтобы сходилось арифметически на глазах:
    // 1 000 000 + зафиксировано + бумажное = счёт. Комиссии названы отдельно —
    // они уже сидят в обеих строках, это не четвёртое слагаемое.
    function rpDoneHtml() {
        if (!RP || !RP.done || RP.hide) return '';
        var s = S(sxSlot());
        var eq = rpEquity(), pnl = eq - RP_START;
        var res = pnl / RP_START * 100;
        var hEq = rpHoldEquity(), hPnl = hEq - RP_START, hold = hPnl / RP_START * 100;
        var diff = pnl - hPnl;
        var nb = rpBuys(), ns = RP.fills.length - nb;
        var un = rpUnreal();
        function row(lab, val, cls, sub) {
            return '<div class="rp-tr"><span>' + lab + (sub ? '<em>' + sub + '</em>' : '') +
                '</span><b' + (cls ? ' class="' + cls + '"' : '') + '>' + val + '</b></div>';
        }
        var trades = RP.fills.length
            ? row('Сделок', RP.fills.length.toLocaleString('ru-RU'), '',
                  nb + ' ' + PF.plural(nb, 'покупка', 'покупки', 'покупок') + ' · ' +
                  ns + ' ' + PF.plural(ns, 'продажа', 'продажи', 'продаж')) +
              row('Зафиксировано продажами', rpRubTxt(RP.real), RP.real >= 0 ? 'g' : 'r') +
              (RP.qty > 0
                  ? row('Осталось в бумаге', rpRubTxt(un), un >= 0 ? 'g' : 'r',
                        RP.qty.toLocaleString('ru-RU') + ' ' + unitWord(s, RP.qty) +
                        ' по ' + fmtPx(rpPx(), s) + ' ₽')
                  : '') +
              row('Комиссия брокера', fmtKop(RP.feeSum), '', 'настоящая ставка ' + feeTxt() + ' %')
            : '<div class="rp-tr rp-none"><span>Сделок не было — плёнка просто прошла мимо</span></div>';
        return '<div class="rp-veil"></div><div class="rp-done rp-fin">' +
            '<h4>Неделя пройдена</h4>' +
            '<div class="rp-big"><span>Счёт стал</span><b>' + fmtRub(eq) + '</b>' +
                '<u class="' + (pnl >= 0 ? 'g' : 'r') + '">' + rpRubTxt(pnl) + ' · ' + rpPctTxt(res) + '</u>' +
                '<em>было ' + fmtRub(RP_START) + '</em></div>' +
            '<div class="rp-tbl">' + trades +
                row('Просто держали бы бумагу', rpRubTxt(hPnl), hPnl >= 0 ? 'g' : 'r',
                    rpPctTxt(hold) + ' · все деньги в бумагу на старте плёнки') +
                row(diff >= 0 ? 'Торговля выиграла' : 'Торговля проиграла', rpRubTxt(diff),
                    diff >= 0 ? 'g' : 'r', 'ваш результат минус «просто держал»') +
            '</div>' +
            '<p><em>деньги виртуальные · комиссия и лоты считались как настоящие</em></p>' +
            '<div class="rp-row">' +
            '<button type="button" class="ub pri" onclick="pftScRpChart()">Посмотреть график</button>' +
            '<button type="button" class="ub gh" onclick="pftScRpAgain()">Ещё раз эту неделю</button>' +
            '<button type="button" class="ub gh" onclick="pftScReplay()">Другая неделя</button>' +
            '<button type="button" class="ub gh" onclick="pftScRpExit()">Выйти</button>' +
            '</div></div>';
    }
    // сетка плёнки: пятиминутки складываются в ПОЛУЧАСОВЫЕ свечи (владелец
    // 2026-07-24: «в реплее нужны свечи, а не линия»). Ординаты корзин — один
    // раз на плёнку: released-часть растёт по ним слева направо, будущие
    // корзины держат место (будущее скрыто, но ось не прыгает)
    var RP_BSTEP = 30 * 60000;
    function rpBuckets() {
        if (!RP) return;
        var map = {}, ord = 0;
        RP.rows.forEach(function (r) {
            var k = Math.floor(r.t / RP_BSTEP);
            if (!(k in map)) map[k] = ord++;
        });
        RP.bmap = map;
        RP.totalB = ord;
    }
    function rpBucketX(t) { return RP.bmap[Math.floor(t / RP_BSTEP)] || 0; }
    // плёнка: получасовые свечи released-части своим svg (движок ни при чём);
    // последняя свеча дорастает на глазах с каждой пятиминуткой
    function rpChartHtml(s) {
        if (!RP) return '';
        var rows = RP.rows, i = RP.i;
        var W = 1000, H = 520;
        var min = Infinity, max = -Infinity;
        // масштаб — по УЖЕ ПОКАЗАННОЙ части: будущее не подглядывает даже осью
        for (var k = 0; k <= i; k++) {
            if (rows[k].l > 0 && rows[k].l < min) min = rows[k].l;
            if (rows[k].h > max) max = rows[k].h;
            if (rows[k].v < min) min = rows[k].v;
            if (rows[k].v > max) max = rows[k].v;
        }
        if (!(max > min)) max = min + 0.01;
        var span0 = max - min;
        min -= span0 * 0.08; max += span0 * 0.08;
        var span = max - min;
        var totalB = Math.max(2, RP.totalB || 2);
        var bw = W / totalB;                         // шаг корзины
        var cw = Math.max(3, bw * 0.62);             // тело свечи
        function XB(b) { return b * bw + bw / 2; }   // центр корзины
        function Y(v) { return H - (v - min) / span * H; }
        // released-часть → свечи корзин
        var buckets = [];
        var cur = null, curKey = null;
        for (var k3 = 0; k3 <= i; k3++) {
            var r = rows[k3], bk2 = Math.floor(r.t / RP_BSTEP);
            if (bk2 !== curKey) {
                curKey = bk2;
                cur = { b: RP.bmap[bk2] || 0, o: r.o || r.v, h: r.h || r.v, l: r.l || r.v, c: r.v };
                buckets.push(cur);
            } else {
                if ((r.h || r.v) > cur.h) cur.h = r.h || r.v;
                if ((r.l || r.v) < cur.l && (r.l || r.v) > 0) cur.l = r.l || r.v;
                cur.c = r.v;
            }
        }
        var cnds = '';
        buckets.forEach(function (b) {
            var up = b.c >= b.o;
            var x = XB(b.b), yO = Y(b.o), yC = Y(b.c);
            var top = Math.min(yO, yC), hh = Math.max(1.6, Math.abs(yO - yC));
            cnds += '<line x1="' + x.toFixed(1) + '" y1="' + Y(b.h).toFixed(1) + '" x2="' + x.toFixed(1) +
                '" y2="' + Y(b.l).toFixed(1) + '" class="rp-wick ' + (up ? 'g' : 'r') + '"/>' +
                '<rect x="' + (x - cw / 2).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + cw.toFixed(1) +
                '" height="' + hh.toFixed(1) + '" class="rp-cnd ' + (up ? 'g' : 'r') + '"/>';
        });
        var nowX = XB(rpBucketX(rows[i].t));
        // ЦЕНОВАЯ ОСЬ: сетка + подписи справа (владелец 2026-07-29 «на графике
        // нет цен»). Текст — обычными span поверх холста, а не в svg: холст
        // растянут preserveAspectRatio="none" и буквы в нём поехали бы
        var grid = '', axp = '';
        PF.niceTicks(min, max, 4).forEach(function (v) {
            var yp = (max - v) / span * 100;
            if (yp < 4 || yp > 96) return;
            grid += '<line x1="0" y1="' + Y(v).toFixed(1) + '" x2="' + W + '" y2="' + Y(v).toFixed(1) +
                '" class="rp-grid"/>';
            axp += '<span class="rp-axp" style="top:' + yp.toFixed(1) + '%">' + fmtPx(v, s) + '</span>';
        });
        var marks = '', mtags = '';
        RP.fills.forEach(function (f, fi) {
            var fx = XB(rpBucketX(rows[f.i].t)), fy = Y(f.px);
            marks += '<circle cx="' + fx.toFixed(1) + '" cy="' + fy.toFixed(1) +
                '" r="5" class="rp-fill ' + (f.buy ? 'g' : 'r') + '"/>';
            // ценники своих сделок — у последних шести: дальше холст зарастает
            if (fi < RP.fills.length - 6) return;
            mtags += '<span class="rp-ftag' + (f.buy ? '' : ' s') + '" style="left:' +
                Math.min(88, fx / W * 100).toFixed(1) + '%;top:' +
                Math.min(94, Math.max(3, fy / H * 100)).toFixed(1) + '%">' +
                (f.buy ? '+' : '−') + f.qty.toLocaleString('ru-RU') + ' × ' + fmtPx(f.px, s) + '</span>';
        });
        var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" ' +
            'aria-label="Плёнка реплея">' + grid +
            '<line x1="' + nowX.toFixed(1) + '" y1="0" x2="' + nowX.toFixed(1) + '" y2="' + H + '" class="rp-now"/>' +
            cnds + marks +
        '</svg>';
        var ptag = '<span class="ptag" style="top:' +
            Math.min(97, Math.max(2, (max - rpPx()) / span * 100)).toFixed(1) + '%">' + fmtPx(rpPx(), s) + '</span>';
        // средняя цена открытой позиции — линией: видно, в плюсе она или в минусе
        var avgTag = '';
        if (RP.qty > 0 && RP.cost > 0) {
            var avg = RP.cost / RP.qty, ay = (max - avg) / span * 100;
            if (ay > 1 && ay < 99) {
                avgTag = '<span class="rp-avgl" style="top:' + ay.toFixed(1) + '%"></span>' +
                    '<span class="rp-avgt" style="top:' + ay.toFixed(1) + '%">ваша средняя ' + fmtPx(avg, s) + '</span>';
            }
        }
        var voidNote = i < rows.length - 6
            ? '<span class="rp-void" style="left:' + Math.min(86, nowX / W * 100 + 4).toFixed(1) + '%">' +
              'будущее скрыто — свечи приходят в темпе плёнки</span>'
            : '';
        var dts = '';
        for (var k4 = 0; k4 < 5; k4++) {
            var idx = Math.round(k4 * (rows.length - 1) / 4);
            dts += '<span>' + new Date(rows[idx].t).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric' }) + '</span>';
        }
        return '<div class="bts-canvas">' + svg + axp + avgTag + mtags + ptag + voidNote +
            '</div><div class="ax-dates">' + dts + '</div>';
    }
    // плёнка-бар: play/пауза, скорость, прогресс, выход — низ сцены вместо
    // полосы позиций (позиции и счёт в реплее — виртуальные, живой брокер спит)
    function rpPct() {
        if (!RP) return 0;
        var full = Math.max(1, RP.rows.length - 1 - RP.i0);
        return Math.max(0, Math.min(100, Math.round((RP.i - RP.i0) / full * 100)));
    }
    function rpBarHtml() {
        if (!RP) return '';
        function sp(k) {
            return '<span class="' + (RP.speed === k ? 'on' : '') + '" data-sp="' + k + '" ' +
                'role="button" tabindex="0" onclick="pftScRpSpeed(' + k + ')">×' + k + '</span>';
        }
        var pnlRub = rpEquity() - RP_START;
        return '<button type="button" class="rp-play" id="btScnRpPlay" onclick="pftScRpPlay()" ' +
                'aria-label="' + (RP.playing ? 'Пауза' : 'Дальше') + '">' + (RP.playing ? IC_PAUSE : IC_PLAY) + '</button>' +
            '<span class="rp-sp" id="btScnRpSp">' + sp(1) + sp(5) + sp(20) + sp(50) + '</span>' +
            '<span class="rp-tl"><i id="btScnRpTl" style="width:' + rpPct() + '%"></i></span>' +
            // счётчик сделок прямо на планке (владелец 2026-07-29)
            '<span class="rp-info">сделок <b id="btScnRpN">' + RP.fills.length + '</b>' +
                '<span class="rp-gap"></span>счёт <b id="btScnRpEq">' + fmtRub(rpEquity()) + '</b>' +
                '<u class="rp-res ' + (pnlRub >= 0 ? 'g' : 'r') + '" id="btScnRpPnl">' + rpBarPnlTxt() + '</u></span>' +
            (RP.done ? '<button type="button" class="rp-tot" onclick="pftScRpTotal()">итог недели</button>' : '') +
            '<span class="rp-dt">' + esc(RP.label) + '</span>' +
            '<button type="button" class="rp-exit" onclick="pftScRpExit()">выйти из реплея</button>';
    }
    // результат — онлайн, деньгами И процентом (владелец 2026-07-24)
    function rpBarPnlTxt() {
        var pnlRub = rpEquity() - RP_START;
        return rpRubTxt(pnlRub) + ' · ' + rpPctTxt(pnlRub / RP_START * 100);
    }
    // ПЛАНКА ПРАВИТСЯ ТОЧЕЧНО, а не innerHTML: пересборка каждый кадр убивала
    // клики по паузе и скоростям на ×20/×50 (владелец 2026-07-29). Полная
    // сборка — только когда меняется состав планки (появилась кнопка «итог»).
    function rpBarPatch() {
        var bar = dq('btScnRp');
        if (!bar) return;
        var sig = RP ? (RP.done ? 'done' : 'run') : 'off';
        if (bar.__rpSig !== sig) {
            bar.__rpSig = sig;
            bar.__btHtml = null;
            bar.innerHTML = rpBarHtml();
        }
        if (!RP) return;
        var pl = dq('btScnRpPlay');
        if (pl) {
            var g = RP.playing ? 'Пауза' : 'Дальше';
            if (pl.getAttribute('aria-label') !== g) {
                pl.innerHTML = RP.playing ? IC_PAUSE : IC_PLAY;
                pl.setAttribute('aria-label', g);
            }
        }
        var sp = dq('btScnRpSp');
        if (sp) [].forEach.call(sp.children, function (el) {
            el.classList.toggle('on', +el.getAttribute('data-sp') === RP.speed);
        });
        var tl = dq('btScnRpTl');
        if (tl) tl.style.width = rpPct() + '%';
        rpTxt('btScnRpN', String(RP.fills.length));
        rpTxt('btScnRpEq', fmtRub(rpEquity()));
        var pnlEl = dq('btScnRpPnl');
        if (pnlEl) {
            rpTxt('btScnRpPnl', rpBarPnlTxt());
            var up = rpEquity() - RP_START >= 0;
            pnlEl.classList.toggle('g', up);
            pnlEl.classList.toggle('r', !up);
        }
    }
    function rpTxt(id, v) {
        var el = dq(id);
        if (el && el.textContent !== v) el.textContent = v;
    }

    // ================= ИЗБРАННОЕ =================
    // Макет «Было и стало» (владелец 2026-12-29). Живёт в поле заявки: звезда рядом с
    // видами карточки или клавиша F. «Общий» — прежнее избранное сайта (stk_fav_v1), в нём
    // есть всё: добавили бумагу в любой свой список — она и в общем, убрали из общего —
    // убралась отовсюду. Свои списки, метки и их названия — в stk_lists_v1, он едет в
    // облако вместе с избранным. Цвет метки — на самом тикере, подписи под тикером
    // только о цене: до заявки, стопа, тейка или алерта меньше пяти процентов.
    function wlList() {
        try {
            return ((typeof window.stkGetFavorites === 'function')
                ? window.stkGetFavorites()
                : (JSON.parse(localStorage.getItem('stk_fav_v1')) || [])).filter(fvTkOk);
        } catch (e) { return []; }
    }
    function fvTkOk(t) { return typeof t === 'string' && /^[\w.@+-]{1,24}$/.test(t); }
    function fvSetAll(arr) {
        if (typeof window.stkSetFavorites === 'function') { window.stkSetFavorites(arr); return; }
        try { localStorage.setItem('stk_fav_v1', JSON.stringify(arr)); } catch (e) {}
    }
    var FV_DB = 'stk_lists_v1', FV_META = 'bt_fv_meta_v1', FV_MAX = 20;
    var FV_MK = ['b', 'a', 'r', 'v'], FV_MN = { b: 'Куплю', a: 'Слежу', r: 'Продам', v: 'Надолго' };
    var FV_MC = { b: 'синей', a: 'жёлтой', r: 'красной', v: 'фиолетовой' };
    var FV_COL = { day: 'За день', week: 'За неделю', year: 'За год', my: 'Моя прибыль' };
    //   on      открыто; q, res, busy — поиск и его выдача
    //   mp      у какой бумаги выбирают метку ('*' — в карточке внизу), mr — правят названия
    //   ed      поле названия списка {v, id, add}; un — что вернёт «Вернуть»
    //   to      в какой список добавлять; ff, fk — показаны только метки, какая именно
    //   pk, pt  какое меню открыто и о какой бумаге; drag — строка в руке
    var FV = { on: 0, q: '', res: [], busy: 0, mp: '', mr: 0, ed: null, un: null, to: '', ff: 0, fk: '', pk: '', pt: '', drag: null, top: 0 };
    var fvDbO = null, fvDbRaw = null;
    function fvDb() {
        var raw = null, o = null;
        try { raw = localStorage.getItem(FV_DB); } catch (e) {}
        if (fvDbO && raw === fvDbRaw) return fvDbO;
        try { o = JSON.parse(raw || 'null'); } catch (e) {}
        o = o && typeof o === 'object' ? o : {};
        var out = { v: 1, lists: [], marks: {}, names: {} }, ids = {};
        (Array.isArray(o.lists) ? o.lists : []).slice(0, FV_MAX).forEach(function (l) {
            if (!l || !/^l[\w]{1,20}$/.test(l.id) || ids[l.id]) return;
            ids[l.id] = 1;
            out.lists.push({ id: l.id, n: String(l.n || 'Список').slice(0, 24),
                t: (Array.isArray(l.t) ? l.t : []).filter(function (t, i, a) { return fvTkOk(t) && a.indexOf(t) === i; }).slice(0, 300) });
        });
        Object.keys(o.marks || {}).forEach(function (t) { if (fvTkOk(t) && FV_MK.indexOf(o.marks[t]) >= 0) out.marks[t] = o.marks[t]; });
        FV_MK.forEach(function (k) { var n = o.names && String(o.names[k] || '').trim().slice(0, 10); if (n) out.names[k] = n; });
        fvDbO = out; fvDbRaw = raw;
        return out;
    }
    function fvSave() {
        try { localStorage.setItem(FV_DB, JSON.stringify(fvDb())); } catch (e) {}
        try { fvDbRaw = localStorage.getItem(FV_DB); } catch (e) {}
    }
    function fvName(k) { return fvDb().names[k] || FV_MN[k]; }
    function fvMark(t) { var m = fvDb().marks; return m.hasOwnProperty(t) ? m[t] : ''; }
    function fvLists() {
        var all = wlList();
        return [{ id: 'all', n: 'Общий', t: all }].concat(fvDb().lists.map(function (l) {
            return { id: l.id, n: l.n, t: l.t.filter(function (t) { return all.indexOf(t) >= 0; }) };
        }));
    }
    function fvById(id) { var L = fvLists(); return L.filter(function (l) { return l.id === id; })[0] || L[0]; }
    function fvCalc() { return stageObj().layers.fvL === 'calc'; }
    function fvCur() { return fvById(stageObj().layers.fvL); }
    function fvTo() { return FV.to ? fvById(FV.to) : fvCur(); }
    function fvCol() { var c = stageObj().layers.fvC; return FV_COL.hasOwnProperty(c) ? c : 'day'; }
    function fvSort() { var v = +stageObj().layers.fvS; return v > 0 ? 1 : v < 0 ? -1 : 0; }
    function fvKeep(k, v) { var o = stageObj(); o.layers[k] = v; saveStageRaw(o); }
    function fvOn() { return !!FV.on && !RP; }

    // ---- списки и метки ----
    function fvSnap(t) { FV.un = { t: t, all: wlList(), db: JSON.stringify(fvDb()), ls: stageObj().layers.fvL }; }
    function fvAdd(t, id) {
        var all = wlList(), l = fvDb().lists.filter(function (x) { return x.id === id; })[0];
        if (!fvTkOk(t)) return;
        FV.un = null;
        if (all.indexOf(t) < 0) { all.push(t); fvSetAll(all); }
        if (l && l.t.indexOf(t) < 0) { l.t.push(t); fvSave(); }
        fvChanged();
    }
    function fvDel(t, id) {
        var own = id !== 'all', d = fvDb();
        fvSnap(t + (own ? ' убрали из «' + fvById(id).n + '»' : ' больше не в избранном'));
        d.lists.forEach(function (l) { if (!own || l.id === id) l.t = l.t.filter(function (x) { return x !== t; }); });
        fvSave();
        if (!own) fvSetAll(wlList().filter(function (x) { return x !== t; }));
        fvChanged();
    }
    function fvUndo() {
        var u = FV.un;
        if (!u) return;
        FV.un = null;
        fvSetAll(u.all);
        try { fvDbO = JSON.parse(u.db); fvSave(); } catch (e) {}
        fvKeep('fvL', u.ls);
        fvChanged();
    }
    // новый порядок списка. Общий хранится в избранном сайта, свой — у себя
    function fvOrder(id, arr) {
        if (id === 'all') { fvSetAll(arr); return; }
        var l = fvDb().lists.filter(function (x) { return x.id === id; })[0];
        if (l) { l.t = arr; fvSave(); }
    }
    function fvChanged() {
        var s = S(sxSlot());
        if (s.meta) scnSet('btScnHead', scnHeadHtml(s));
        if (omni.open) omniPaint();
        fvPaint(1);
        fvPopPaint();
    }
    // звезда у имени бумаги — «Общий»
    window.pftScFavTgl = function () {
        var s = S(sxSlot()), tk = s.meta && s.meta.ticker;
        if (!tk) return;
        fvMetaPut(tk, s.meta);
        if (wlList().indexOf(tk) >= 0) { fvDel(tk, 'all'); toast(tk + ' больше не в избранном'); }
        else { fvAdd(tk, 'all'); toast(tk + ' в избранном'); }
    };

    // ---- данные: паспорт, цены, дневки ----
    // Паспорт бумаги нужен один раз: по тикеру узнаём её номер у брокера, шаг цены и
    // номинал. Только для показа: лотность заявки отсюда не берётся
    var fvM = (function () {
        var o = null, out = {};
        try { o = JSON.parse(localStorage.getItem(FV_META) || 'null'); } catch (e) {}
        Object.keys(o || {}).forEach(function (t) {
            var m = o[t], u = m && normId(m.uid);
            if (fvTkOk(t) && u) out[t] = { uid: u, name: String(m.name || '').slice(0, 80), kind: String(m.kind || ''), minInc: +m.minInc || 0, nom: +m.nom || 0 };
        });
        return out;
    })();
    var fvWait = [], fvWork = 0, fvBad = {}, fvP = {}, fvPxAt = 0, fvClAt = 0, fvPxKey = '', fvH = {}, fvHWait = [], fvHWork = 0;
    function fvMetaPut(t, m) {
        if (!fvTkOk(t) || !m || !m.uid) return;
        var was = fvM[t] || {};
        fvM[t] = { uid: m.uid, name: m.name || was.name || '', kind: String(m.kind || m.instrumentType || m.instrumentKind || was.kind || ''),
            minInc: +m.minInc || (was.uid === m.uid ? was.minInc : 0) || 0, nom: +m.nom || (was.uid === m.uid ? was.nom : 0) || 0 };
        clearTimeout(fvMetaPut.t);
        fvMetaPut.t = setTimeout(function () { try { localStorage.setItem(FV_META, JSON.stringify(fvM)); } catch (e) {} }, 300);
    }
    function fvNeed(t) {
        var m = fvM[t];
        if (m && m.minInc || fvBad[t] > Date.now() || fvWait.indexOf(t) >= 0) return;
        fvWait.push(t);
        fvPump();
    }
    function fvPump() {
        if (fvWork || !fvWait.length || !conn()) return;
        var t = fvWait.shift(), m = fvM[t];
        fvWork = 1;
        (m && m.uid ? Promise.resolve(m.uid) : A().call('FindInstrument', { query: t }, { interactive: false }).then(function (d) {
            var hit = rankInstruments((d && d.instruments) || [], t).filter(function (i) { return String(i.ticker).toUpperCase() === t.toUpperCase(); })[0];
            if (!hit) { fvBad[t] = Infinity; return ''; }
            fvMetaPut(t, hit);
            return hit.uid;
        })).then(function (uid) {
            if (!uid) return;
            return (instrMem[uid] ? Promise.resolve() : fetchMeta(uid, true)).then(function () { fvMetaPut(t, instrMem[uid]); });
        }).then(null, function () { fvBad[t] = Date.now() + 60000; }).then(function () {
            fvWork = 0;
            fvPaintSoon();
            fvPump();
        });
    }
    function fvK(uid) {
        if (instrMem[uid]) return bondKUid(uid);
        var k = 1;
        Object.keys(fvM).forEach(function (t) { if (fvM[t].uid === uid) k = bondKOf(fvM[t]); });
        return k;
    }
    function fvIsCur(t) { var m = S(sxSlot()).meta; return !!m && m.ticker === t; }
    function fvPos(t) {
        var u = fvIsCur(t) ? S(sxSlot()).uid : (fvM[t] || {}).uid;
        return u && (T.port.list || []).filter(function (p) { return p.uid === u || p.iuid === u; })[0] || null;
    }
    function fvPx(t) {
        if (fvIsCur(t) && sxPrice(S(sxSlot())) > 0) return sxPrice(S(sxSlot()));
        var p = fvP[(fvM[t] || {}).uid], h = fvPos(t);
        return p && p.px || h && h.last || 0;
    }
    function fvClose(t) {
        var s = S(sxSlot()), c = fvIsCur(t) && s.ob ? A().q2n(s.ob.closePrice) : 0;
        return c > 0 ? c : (fvP[(fvM[t] || {}).uid] || {}).cl || 0;
    }
    function fvFmt(px, t) {
        var m = fvIsCur(t) ? S(sxSlot()).meta : fvM[t];
        return m && m.minInc ? fmtPx(px, { meta: m }) : px < 1 ? px.toLocaleString('ru-RU', { maximumSignificantDigits: 4 }) : fmtN(px, 2);
    }
    // число последнего столбца; null — ещё не знаем или его нет
    function fvVal(t, col) {
        var px = fvPx(t), h, b;
        if (col === 'my') { h = fvPos(t); return h ? h.pnl : null; }
        if (!(px > 0)) return null;
        if (col === 'day') { b = fvClose(t); return b > 0 ? (px / b - 1) * 100 : null; }
        h = fvH[(fvM[t] || {}).uid];
        b = h && h.rows ? fvAgo(h.rows, col === 'week' ? 7 : 365) : 0;
        return b > 0 ? (px / b - 1) * 100 : null;
    }
    // закрытие последнего дня не позже чем n дней назад
    function fvAgo(rows, n) {
        var t = Date.now() - n * DAY_MS, v = 0;
        rows.forEach(function (r) { if (r.t <= t) v = r.c; });
        return v;
    }
    // котировки одним запросом на всё, что видно; закрытие вчерашнего дня — раз в минуту
    function fvFetch() {
        var tks = {}, uids = [], now = Date.now();
        if (!awake() || !sceneLive() || !conn()) return;
        if (fvOn()) {
            fvRows().forEach(function (t) { tks[t] = 1; });
            if (S(sxSlot()).meta) { fvMetaPut(S(sxSlot()).meta.ticker, S(sxSlot()).meta); tks[S(sxSlot()).meta.ticker] = 1; }
        }
        Object.keys(tks).forEach(function (t) {
            fvNeed(t);
            var u = (fvM[t] || {}).uid;
            if (u && uids.indexOf(u) < 0) uids.push(u);
            if (u && (fvCol() === 'week' || fvCol() === 'year' || fvIsCur(t))) fvHist(u);
        });
        if (dockTab === 'alerts' && stageObj().layers.deck) ALERTS.forEach(function (a) { if (uids.indexOf(a.uid) < 0) uids.push(a.uid); });
        if (!uids.length) return;
        var key = uids.slice().sort().join();
        if (now - fvPxAt < (key === fvPxKey ? 8000 : 700)) return;
        var old = key !== fvPxKey || now - fvClAt > 60000;
        fvPxAt = now; fvPxKey = key;
        A().call('GetLastPrices', { instrumentId: uids }, { interactive: false }).then(function (d) {
            fvTake((d && d.lastPrices) || [], 'px');
        }).catch(function () { fvPxAt = 0; });
        if (!old) return;
        fvClAt = now;
        A().call('GetClosePrices', { instruments: uids.map(function (u) { return { instrumentId: u }; }) }, { interactive: false }).then(function (d) {
            fvTake((d && d.closePrices) || [], 'cl');
        }).catch(function () { fvClAt = 0; });
    }
    function fvTake(list, k) {
        list.forEach(function (x) {
            var u = x.instrumentUid || x.figi, v = A().q2n(x.price) * fvK(u);
            if (u && v > 0) (fvP[u] = fvP[u] || {})[k] = v;
        });
        fvPaintSoon();
        if (dockTab === 'alerts') scnDockPaint();
    }
    // год дневных свечей: «за неделю», «за год» и ползунки карточки. Не больше двух сразу
    function fvHist(u) {
        var h = fvH[u], now = Date.now();
        if (h && (h.wait || now - h.at < 300000) || fvHWait.indexOf(u) >= 0) return;
        fvHWait.push(u);
        fvHPump();
    }
    function fvHPump() {
        while (fvHWork < 2 && fvHWait.length) (function (u) {
            var was = fvH[u];
            fvH[u] = { at: Date.now(), wait: 1, rows: was && was.rows };
            fvHWork++;
            A().call('GetCandles', { instrumentId: u, from: new Date(Date.now() - 380 * DAY_MS).toISOString(),
                to: new Date().toISOString(), interval: 'CANDLE_INTERVAL_DAY' }, { interactive: false }).then(function (d) {
                var q = A().q2n, k = fvK(u);
                fvH[u] = { at: Date.now(), rows: ((d && d.candles) || []).map(function (c) {
                    return { t: Date.parse(c.time), h: q(c.high) * k, l: q(c.low) * k, c: q(c.close) * k };
                }).filter(function (r) { return r.t && r.c > 0; }).sort(function (a, b) { return a.t - b.t; }) };
            }, function () { fvH[u] = { at: Date.now() - 240000, rows: was && was.rows }; }).then(function () {
                fvHWork--;
                fvPaintSoon();
                fvHPump();
            });
        })(fvHWait.shift());
    }
    // что ближе всего к цене: своя заявка, стоп, тейк или алерт
    function fvNear(t) {
        var u = fvIsCur(t) ? S(sxSlot()).uid : (fvM[t] || {}).uid, px = fvPx(t), best = null;
        if (!u || !(px > 0)) return null;
        function put(v, n) {
            var d = Math.abs(v / px - 1) * 100;
            if (v > 0 && d < 5 && (!best || d < best.d)) best = { d: d, n: n };
        }
        T.orders.forEach(function (o) { if (o.instrumentUid === u && o.orderType !== 'ORDER_TYPE_MARKET') put(ordPx(o, metaSlot(u)), 'заявки'); });
        T.stops.forEach(function (o) {
            if (o.instrumentUid === u) put(A().q2n(o.stopPrice) * fvK(u), /TAKE_PROFIT/.test(o.stopOrderType || o.orderType || '') ? 'тейка' : 'стопа');
        });
        ALERTS.forEach(function (a) { if (a.uid === u) put(a.px, 'алерта'); });
        return best;
    }

    // ---- поиск: своё находим сразу, остальное — у брокера ----
    var fvQT = null;
    function fvQ() { return FV.q.trim(); }
    function fvSearch(v) {
        FV.q = String(v).slice(0, 40);
        FV.mp = ''; FV.res = [];
        clearTimeout(fvQT);
        var q = fvQ();
        FV.busy = q.length > 1 ? 1 : 0;
        if (FV.busy) fvQT = setTimeout(function () {
            PF.pftFindInstruments(q).then(function (list) {
                if (fvQ() !== q) return;
                FV.busy = 0;
                (list || []).slice(0, 12).forEach(function (i) {
                    if (!fvTkOk(i.ticker) || !i.uid || FV.res.indexOf(i.ticker) >= 0) return;
                    fvMetaPut(i.ticker, i);
                    FV.res.push(i.ticker);
                });
                fvPxAt = 0;
                fvPaint();
            }, function () { if (fvQ() === q) { FV.busy = 0; fvPaint(); } });
        }, 250);
        fvPaint();
        var l = dq('btFvLs'); if (l) l.scrollTop = 0;
    }
    function fvRows() {
        var q = fvQ().toLowerCase(), out;
        if (q) {
            out = wlList().filter(function (t) { return (t + ' ' + ((fvM[t] || {}).name || '')).toLowerCase().indexOf(q) >= 0; });
            FV.res.forEach(function (t) { if (out.indexOf(t) < 0) out.push(t); });
            return out.slice(0, 16);
        }
        if (fvCalc()) return [];
        out = fvCur().t.slice();
        if (FV.ff) out = out.filter(function (t) { return FV.fk ? fvMark(t) === FV.fk : fvMark(t); });
        var dir = fvSort(), col = fvCol();
        if (dir) {
            var val = {};
            out.forEach(function (t) { val[t] = fvVal(t, col); });
            // у кого числа нет — всегда внизу
            out.sort(function (a, b) { return val[a] === null ? (val[b] === null ? 0 : 1) : val[b] === null ? -1 : (val[b] - val[a]) * dir; });
        }
        return out;
    }
    function fvLock() { return !!(fvQ() || FV.ff || fvSort() || fvCalc()); }

    // ---- разметка ----
    var IC_FVM = '<path d="M7 4h10v16l-5-4-5 4z"/>', IC_FVL = '<path d="M4 6.5h12M4 11.5h12M4 16.5h6M17.5 13.5v6M14.5 16.5h6"/>',
        IC_FVP = '<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>', IC_FVD = '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7"/>';
    var IC_GRIP = '<svg aria-hidden="true" width="14" height="16" viewBox="0 0 14 16" fill="currentColor"><circle cx="4.5" cy="3" r="1.4"/><circle cx="9.5" cy="3" r="1.4"/><circle cx="4.5" cy="8" r="1.4"/><circle cx="9.5" cy="8" r="1.4"/><circle cx="4.5" cy="13" r="1.4"/><circle cx="9.5" cy="13" r="1.4"/></svg>';
    function fvBtnHtml() {
        return RP ? '' : '<button type="button" class="n-fav' + (fvOn() ? ' on' : '') + '" onclick="pftScWl()" aria-pressed="' + fvOn() + '" ' +
            'title="Избранное, клавиша F" aria-label="Избранное">' + svgI(ICP.star, 15, 1.8) + '</button>';
    }
    // кнопка: действие — в data-a, бумага или ключ — в data-t. Слушатель один, pftFv
    function fvB(cls, a, t, lab, inner, more) {
        return '<button type="button" class="' + cls + '" data-a="' + a + '"' + (t ? ' data-t="' + esc(t) + '"' : '') +
            (lab ? ' title="' + esc(lab) + '" aria-label="' + esc(lab) + '"' : '') + (more || '') + '>' + inner + '</button>';
    }
    function fvPk(k) { return ' data-pk="' + esc(k) + '" aria-haspopup="true" aria-expanded="' + (FV.pk === k && scnPopIs('btFvPop')) + '"'; }
    function fvTabsHtml() {
        var e = FV.ed;
        if (e) return '<div class="fv-new"><input id="btFvEd" type="text" maxlength="24" autocomplete="off" aria-label="Название списка" placeholder="Название, например «Облигации»" value="' + esc(e.v) + '">' +
            fvB('ok' + (e.v.trim() ? '' : ' dis'), 'edok', '', '', e.id ? 'Сохранить' : 'Создать') + fvB('fv-ic', 'edno', '', 'Отмена', svgI(ICP.x, 15, 1.9)) + '</div>';
        var calc = fvCalc(), cur = fvCur();
        return '<div class="fv-tl">' + fvLists().map(function (l) {
                var on = !calc && l.id === cur.id;
                return fvB('fv-tab' + (on ? ' on' : ''), 'tab', l.id, '', esc(l.n) + '<em>' + l.t.length + '</em>', ' aria-pressed="' + on + '"');
            }).join('') + fvB('fv-tab' + (calc ? ' on' : ''), 'tab', 'calc', 'Бумаги из таблицы «Расчёт»', 'Расчёт', ' aria-pressed="' + calc + '"') + '</div>' +
            (fvDb().lists.length < FV_MAX ? fvB('fv-ic', 'new', '', 'Новый список', svgI(ICP.plus, 16, 1.9)) : '') +
            (!calc && cur.id !== 'all' ? fvB('fv-ic end', 'more', '', 'Изменить список', IC_DOTS3, fvPk('more')) : '');
    }
    function fvToHtml() {
        return fvQ() ? fvB('fv-to', 'to', '', 'В какой список добавлять', '<span>в «' + esc(fvTo().n) + '»</span>' + svgI(ICP.down, 12, 2.2), fvPk('to')) : '';
    }
    function fvStripHtml(t) {
        var m = fvMark(t);
        if (FV.mr) return '<div class="sg" role="group" aria-label="Названия меток">' + FV_MK.map(function (k) {
                return '<input class="f-' + k + '" data-n="' + k + '" type="text" maxlength="10" aria-label="Название ' + FV_MC[k] + ' метки" value="' + esc(fvName(k)) + '">';
            }).join('') + fvB('x', 'mrok', '', 'Готово', svgI(ICP.tick, 14, 2.2)) + '</div>';
        return '<div class="sg" role="group" aria-label="Метка">' + FV_MK.map(function (k, i) {
                var on = m === k, l = on ? 'Снять метку «' + fvName(k) + '»' : fvName(k) + ', клавиша ' + (i + 1);
                return fvB('f-' + k + (on ? ' on' : ''), 'mkset', k, l, esc(fvName(k)), ' aria-pressed="' + on + '"');
            }).join('') + fvB('x', 'mkren', '', 'Изменить названия', svgI(IC_FVP, 13, 1.9)) + fvB('x', 'mkx', '', 'Закрыть', svgI(ICP.x, 13, 1.9)) + '</div>';
    }
    function fvHeadHtml() {
        var q = fvQ(), dir = fvSort(), col = fvCol(), h = '';
        if (fvCalc() && !q) return '<div class="fv-hd c"><span></span><span class="nm">Бумага</span><span>Потенциал</span></div>';
        if (FV.ff && !q) h = '<div class="fv-sg"><div class="sg" role="group" aria-label="Показать с меткой">' +
            fvB('al' + (FV.fk ? '' : ' on'), 'fk', '', '', 'Все', ' aria-pressed="' + !FV.fk + '"') + FV_MK.map(function (k) {
                var n = fvCur().t.filter(function (t) { return fvMark(t) === k; }).length;
                return fvB('f-' + k + (FV.fk === k ? ' on' : ''), 'fk', k, fvName(k) + ': ' + n, esc(fvName(k)), ' aria-pressed="' + (FV.fk === k) + '"');
            }).join('') + '</div></div>';
        return h + '<div class="fv-hd"><span></span><span class="nm">Бумага' + (q ? '' :
                fvB('fv-ff' + (FV.ff ? ' on' : ''), 'flt', '', FV.ff ? 'Показать все бумаги' : 'Показать только с меткой', svgI(IC_FVM, 14, 1.9), ' aria-pressed="' + !!FV.ff + '"')) + '</span>' +
            '<span>Цена</span>' + fvB('fv-cl' + (dir || col !== 'day' ? ' on' : ''), 'col', '', '', (dir ? '<i class="ar' + (dir < 0 ? ' u' : '') + '"></i>' : '') +
                FV_COL[col].replace('Моя прибыль', 'Прибыль') + svgI(ICP.down, 11, 1.9), ' title="Что показывать и как упорядочить"' + fvPk('col')) + '</div>';
    }
    // «плюс» с выбором списка — в поиске избранного и в верхнем поиске
    function fvAdHtml(t, where) {
        var to = fvTo(), y = to.t.indexOf(t) >= 0;
        return '<span class="fv-ad">' + fvB(y ? 'y' : '', 'add', t, y ? 'Убрать из «' + to.n + '»' : 'Добавить в «' + to.n + '»', svgI(y ? ICP.tick : ICP.plus, 15, y ? 2.6 : 2)) +
            fvB('', 'ls', t, t + ': в какие списки', svgI(ICP.down, 12, 2.2), fvPk(where + ':' + t)) + '</span>';
    }
    function fvMoney(v) { return (v < 0 ? '−' : v > 0 ? '+' : '') + (Math.abs(v) < 999999.5 ? fmtN(v, 0) : fmtN(v / 1e6, 2) + ' млн') + ' ₽'; }
    function fvRowHtml(t, i, col) {
        var q = fvQ(), m = fvM[t] || {}, px = fvPx(t), v = fvVal(t, col), mk = fvMark(t), nr = q ? null : fvNear(t);
        var cur = fvIsCur(t), key = 'r:' + t, open = FV.mp === t || FV.pk === key && scnPopIs('btFvPop'), nm = m.name || t;
        var sub = q ? (m.name ? '<small><u>' + esc(m.name) + '</u></small>' : '')
            : nr ? '<small class="' + (nr.d < 0.5 ? 'nr' : '') + '">до ' + nr.n + ' ' + fmtN(nr.d, 1) + ' %</small>' : '';
        var c = 'fv-r' + (v === null ? '' : v < 0 ? ' dn' : v > 0 ? ' up' : '') + (cur ? ' on' : '') + (q ? ' sq' : '') + (open ? ' op' : '') + (fvLock() ? ' lock' : '') + (mk ? ' m f-' + mk : '');
        var grip = '<button type="button" class="fv-g" data-g="' + esc(t) + '" aria-label="Переместить ' + esc(t) + '" title="' +
            (fvLock() ? '' : 'Потяните, чтобы переставить. С клавиатуры — стрелки вверх и вниз') + '"><kbd>' + (!q && i < 9 ? i + 1 : '') + '</kbd>' + IC_GRIP + '</button>';
        if (FV.mp === t && !q) return '<div class="' + c + '" data-r="' + esc(t) + '">' + grip +
            '<div class="fv-sr">' + fvB('fv-tk', 'mkx', '', 'Закрыть', esc(t)) + fvStripHtml(t) + '</div></div>';
        return '<div class="' + c + '" data-r="' + esc(t) + '">' + grip +
            fvB('fv-b', 'go', t, '', '<span class="fv-n"><b>' + esc(t) + '</b>' + sub + '</span>' +
                '<span class="fv-p">' + (px > 0 ? fvFmt(px, t) : fvBad[t] === Infinity ? '—' : '…') + '</span>' +
                '<span class="fv-d">' + (v === null ? '—' : col === 'my' ? fvMoney(v) : fmtSgnPct(v, 2)) + '</span>', ' title="' + esc(nm) + '" aria-pressed="' + cur + '"') +
            (q ? fvAdHtml(t, 'r') : '<span class="fv-act">' +
                fvB(mk ? 'set f-' + mk : '', 'mk', t, mk ? 'Метка: ' + fvName(mk) : 'Поставить метку', svgI(IC_FVM, 15, 1.9)) +
                fvB('', 'ls', t, 'В какие списки', svgI(IC_FVL, 16, 1.9), fvPk(key)) +
                fvB('', 'x', t, fvCur().id === 'all' ? 'Убрать из избранного' : 'Убрать из списка', svgI(ICP.x, 14, 2)) + '</span>') + '</div>';
    }
    function fvListHtml() {
        var q = fvQ(), rows = fvRows(), col = fvCol();
        if (fvCalc() && !q) return fvCalcHtml();
        if (rows.length) return rows.map(function (t, i) { return fvRowHtml(t, i, col); }).join('') + (FV.busy ? '<p class="fv-no s">Ищем ещё…</p>' : '');
        return '<p class="fv-no">' + (q ? (FV.busy ? 'Ищем…' : q.length < 2 ? 'Наберите хотя бы две буквы.' : 'Ничего не нашлось. Попробуйте тикер или название.')
            : FV.ff ? 'В этом списке нет бумаг с такой меткой.'
            : 'Здесь пока пусто. Найдите бумагу в поле выше и нажмите плюс' + (fvCur().id !== 'all' ? ' или перетащите её сюда из общего списка.' : '.')) + '</p>';
    }
    // «Расчёт»: акции таблицы по эшелонам с потенциалом и облигации с доходностью.
    // Таблица грузится сама по себе (data.js) — пока её нет, спрашиваем ещё раз
    var FV_ECH = ['Надёжные', 'Стабильные', 'Рисковые', 'Венчурные'], fvTries = 0;
    function fvCalcHtml() {
        var st = typeof echelonTableData !== 'undefined' && echelonTableData || [], bd = typeof bonds !== 'undefined' && bonds || [], h = '';
        function row(t, name, v, i) {
            if (!fvTkOk(t)) return '';
            var val = String(v == null ? '' : v).trim(), mk = fvMark(t);
            return '<div class="fv-r c' + (fvIsCur(t) ? ' on' : '') + (mk ? ' m f-' + mk : '') + '"><span></span>' +
                fvB('fv-b', 'go', t, '', '<span class="fv-n"><b>' + esc(t) + '</b></span><span class="fv-d">' + (val && val !== '—' ? esc(val) : '—') + '</span>', ' title="' + esc(name || t) + '"') +
                fvAdHtml(t, 'c') + '</div>';
        }
        st.forEach(function (g, i) {
            if (g && g.length) h += '<p class="fv-cap">' + ['I', 'II', 'III', 'IV'][i] + ' эшелон, ' + (FV_ECH[i] || '').toLowerCase() + '</p>' + g.map(function (a) { return a ? row(a.t, a.n, a.target) : ''; }).join('');
        });
        if (bd.length) h += '<p class="fv-cap">Облигации, доходность</p>' + bd.map(function (b) { return b ? row(b.t, b.n, b.y) : ''; }).join('');
        if (h) { fvTries = 0; return h; }
        if (fvTries++ < 8) setTimeout(function () { if (fvOn() && fvCalc()) fvPaint(); }, 900);
        return '<p class="fv-no">' + (fvTries > 8 ? 'Таблица «Расчёт» не загрузилась. Обновите страницу.' : 'Загружаем таблицу «Расчёт»…') + '</p>';
    }
    function fvCardHtml() {
        var s = S(sxSlot()), m = s.meta;
        if (!m) return '';
        var t = m.ticker, px = sxPrice(s), cl = fvClose(t), mk = fvMark(t), fav = wlList().indexOf(t) >= 0, h = fvPos(t), rows = (fvH[s.uid] || {}).rows || [];
        var d = px > 0 && cl > 0 ? px - cl : null, sg = d === null ? '' : d < 0 ? 'r' : d > 0 ? 'g' : '';
        function rng(n, a) {
            var lo = Infinity, hi = 0;
            a.forEach(function (r) { lo = Math.min(lo, r.l); hi = Math.max(hi, r.h); });
            if (px > 0 && hi) { lo = Math.min(lo, px); hi = Math.max(hi, px); }
            var at = hi > lo && px > 0 ? (px - lo) / (hi - lo) * 100 : 50;
            return '<div class="fv-rg"><em>' + n + '</em><span>' + (hi ? fmtPx(lo, s) : '—') + '</span><i>' + (hi ? '<u style="left:' + at.toFixed(1) + '%"></u>' : '') + '</i><span>' + (hi ? fmtPx(hi, s) : '—') + '</span></div>';
        }
        return '<div class="fv-dh' + (mk ? ' m f-' + mk : '') + '"><b title="' + esc(m.name || t) + '">' + esc(t) + '</b>' +
                (FV.mp === '*' ? fvStripHtml(t) : '<div>' + fvB('fv-mb' + (mk ? ' f-' + mk : ''), 'mk', '*', '', esc(mk ? fvName(mk) : 'Метка')) +
                    fvB('fv-st' + (fav ? ' on' : ''), 'star', t, fav ? 'Убрать из избранного' : 'Добавить в избранное', svgI(ICP.star, 16, 1.8), ' aria-pressed="' + fav + '"') + '</div>') + '</div>' +
            '<div class="fv-pr"><b>' + (px > 0 ? fmtPx(px, s) + ' ₽' : '—') + '</b>' + (d === null ? '' : '<span class="' + sg + '">' + (d < 0 ? '−' : d > 0 ? '+' : '') + fmtPx(Math.abs(d), s) + ' ₽ · ' + fmtSgnPct(d / cl * 100, 2) + '</span>') + '</div>' +
            rng('День', rows.slice(-1)) + rng('Год', rows.filter(function (r) { return r.t > Date.now() - 366 * DAY_MS; })) +
            '<div class="fv-ow"><span>' + (h ? 'У вас ' + h.qty.toLocaleString('ru-RU') + ' шт по ' + fmtPx(h.avg, s) + ' ₽' : 'Этой бумаги у вас нет') + '</span>' +
                (h ? '<b class="' + (h.pnl < 0 ? 'r' : 'g') + '">' + fmtSgn(h.pnl) + '</b>' : '') + '</div>' +
            '<div class="fv-go">' + fvB('g', 'deal', 'buy', '', 'Купить') + fvB('r', 'deal', 'sell', '', 'Продать') + '</div>';
    }
    function fvShellHtml() {
        return '<div class="fv" id="btFv" onclick="pftFv(event)" oninput="pftFvIn(event)" onkeydown="pftFvKey(event)" onpointerdown="pftFvGrab(event)">' +
            '<div class="fv-tabs" id="btFvTabs">' + fvTabsHtml() + '</div>' +
            '<label class="fv-q">' + svgI('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>', 15, 1.9) +
                '<input id="btFvQ" type="text" autocomplete="off" spellcheck="false" placeholder="Найти или добавить бумагу" aria-label="Найти или добавить бумагу" value="' + esc(FV.q) + '">' +
                '<span id="btFvTo">' + fvToHtml() + '</span></label>' +
            '<div class="fv-hw" id="btFvHd">' + fvHeadHtml() + '</div>' +
            '<div class="fv-ls" id="btFvLs" onscroll="pftFvTop(this)">' + fvListHtml() + '</div>' +
            '<div id="btFvUn">' + fvUnHtml() + '</div>' +
            (S(sxSlot()).meta ? '<div class="tk-zone fv-det" id="btFvCard">' + fvCardHtml() + '</div>' : '') + '</div>';
    }
    function fvUnHtml() { return FV.un ? '<div class="fv-un" role="status"><span>' + esc(FV.un.t) + '</span>' + fvB('', 'un', '', '', 'Вернуть') + '</div>' : ''; }
    function fvHeadRow() { return '<div class="tkt-h"><b class="tkt-title">Избранное</b>' + scnTktTabsHtml() + '</div>'; }
    window.pftFvTop = function (el) { FV.top = el.scrollTop; };

    // ---- перерисовка ----
    // Каждый кусок — сам по себе: поле поиска не трогаем никогда, кусок с полем, в
    // котором печатают, — пока не закончат (force — наше же действие)
    function fvPaint(force) {
        var box = dq('btFv'), ls = dq('btFvLs');
        if (!fvOn() || !box || FV.drag) return;
        fvFetch();
        function set(id, html) {
            var el = dq(id), a = document.activeElement;
            if (!el || !force && a && a.tagName === 'INPUT' && el.contains(a)) return;
            scnSet(id, html);
        }
        set('btFvTabs', fvTabsHtml()); set('btFvTo', fvToHtml()); set('btFvHd', fvHeadHtml());
        set('btFvLs', fvListHtml()); set('btFvUn', fvUnHtml()); set('btFvCard', fvCardHtml());
        if (ls && !ls._fv) { ls._fv = 1; ls.scrollTop = FV.top; }
        // строку пересобрали вместе с кнопкой открытого меню — меню знает новую
        if (scnPopIs('btFvPop')) {
            var b = document.querySelector('#btScene [data-pk="' + FV.pk + '"]');
            if (b) scnPop.btn = b;
        }
    }
    function fvPaintSoon() {
        if (fvPaintSoon.t) return;
        fvPaintSoon.t = setTimeout(function () { fvPaintSoon.t = 0; fvPaint(); }, 60);
    }
    function fvFocus(id, sel) {
        var i = typeof id === 'string' ? dq(id) : id;
        if (i) try { i.focus(); if (sel) i.select(); } catch (e) {}
    }

    // ---- открыть, закрыть, выбрать бумагу ----
    window.pftScWl = function () {
        if (RP) { toast('В реплее одна бумага. Избранное вернётся после выхода', true); return; }
        if (fvOn()) { fvShut(); return; }
        var n = sxSlot();
        if (scnCf && S(n).busy) return;   // заявка уже уходит — не прячем её
        if (scnTktView() === 'depth') window.pftScTkt('split');
        scnCf = null;
        FV.on = 1; FV.q = ''; FV.res = []; FV.busy = 0; FV.mp = ''; FV.mr = 0; FV.ed = null; FV.un = null; FV.ff = 0; FV.fk = ''; FV.to = ''; FV.top = 0;
        if (dq('btScnTicket')) scnTicketRedraw(n);
        else if (PF.renderNoAnim) PF.renderNoAnim();
        fvPaint();
    };
    // quiet — карточку сейчас перерисует тот, кто нас закрывает
    function fvShut(quiet) {
        if (!FV.on) return;
        FV.on = 0;
        if (scnPopIs('btFvPop')) scnPopClose();
        if (quiet) return;
        if (dq('btScnTicket')) scnTicketRedraw(sxSlot());
        else if (sceneLive() && PF.renderNoAnim) PF.renderNoAnim();
    }
    // Esc: сначала меню и метка, потом поиск, последним — само избранное
    function fvEsc() {
        if (!fvOn()) return false;
        if (FV.ed || FV.mp || FV.mr) { FV.ed = null; FV.mp = ''; FV.mr = 0; fvPaint(1); }
        else if (fvQ()) { var i = dq('btFvQ'); if (i) i.value = ''; fvSearch(''); }
        else fvShut();
        return true;
    }
    // Строка или цифра открывает бумагу на графике; избранное остаётся открытым
    window.pftScWlGo = function (tk) {
        if (fvIsCur(tk)) return;
        function go(uid) {
            loadInstrument(sxSlot(), uid, function () {
                simpleSum = ''; scnUnit = '';
                scnActive = sxSlot();
                if (PF.renderNoAnim) PF.renderNoAnim();
                fvPaint();
            });
        }
        if (fvM[tk]) { go(fvM[tk].uid); return; }
        PF.pftFindInstruments(tk).then(function (list) {
            var hit = (list || []).filter(function (p) { return String(p.ticker).toUpperCase() === String(tk).toUpperCase(); })[0];
            if (!hit || !hit.uid) { toast('Бумаги ' + tk + ' у брокера нет', true); return; }
            fvMetaPut(tk, hit);
            go(hit.uid);
        }).catch(function () { toast('Бумагу ' + tk + ' открыть не получилось, попробуйте ещё раз', true); });
    };
    function fvDeal(side) {
        fvShut(1);
        var s = S(sxSlot());
        if (s.side !== side) window.pftSxSide(side);
        else scnTicketRedraw(sxSlot());
    }

    // ---- меню: списки бумаги, куда добавлять, столбец, свой список ----
    function fvPopHtml() {
        var k = FV.pk, L = fvLists();
        function it(a, t, on, label, small, cls) {
            return fvB((on ? 'on ' : '') + (cls || ''), a, t, '', '<i class="bx">' + (on ? svgI(ICP.tick, 12, 3) : '') + '</i><span>' + esc(label) + '</span>' + (small != null ? '<small>' + small + '</small>' : ''), ' aria-pressed="' + !!on + '"');
        }
        if (k === 'more') return fvB('', 'ren', '', '', svgI(IC_FVP, 15, 1.9) + '<span>Переименовать</span>') + fvB('r', 'dell', '', '', svgI(IC_FVD, 15, 1.9) + '<span>Удалить список</span>');
        if (k === 'to') return '<p>Куда добавлять</p>' + L.map(function (l) { return it('toset', l.id, l.id === fvTo().id, l.n, l.t.length); }).join('');
        if (k === 'col') {
            var c = fvCol(), s = fvSort();
            return '<p>Показывать</p>' + Object.keys(FV_COL).map(function (z) { return it('colset', z, z === c, FV_COL[z]); }).join('') +
                '<p class="ln">Порядок</p>' + [[0, 'Как я расставил'], [1, 'Сначала выше'], [-1, 'Сначала ниже']].map(function (z) { return it('srt', String(z[0]), z[0] === s, z[1]); }).join('');
        }
        return '<p>' + esc(FV.pt) + ': в каких списках</p>' + L.map(function (l) { return it('lt', l.id, l.t.indexOf(FV.pt) >= 0, l.n, l.t.length); }).join('') +
            (L.length <= FV_MAX ? fvB('nw', 'lnew', '', '', '<i class="bx">' + svgI(ICP.plus, 15, 2) + '</i><span>Новый список</span>') : '');
    }
    function fvPopPaint() { if (scnPopIs('btFvPop')) scnPop.el.innerHTML = fvPopHtml(); }
    function fvPop(btn, t) {
        var k = btn.getAttribute('data-pk'), host = dq('btScene');
        if (scnPopIs('btFvPop') && FV.pk === k) { scnPopClose(); return; }
        FV.pk = k; FV.pt = t || '';
        var el = document.createElement('div');
        el.id = 'btFvPop';
        el.className = 'fv-m' + (k === 'to' || k === 'col' ? ' rd' : '');
        el.innerHTML = fvPopHtml();
        el.onclick = window.pftFv;
        host.appendChild(el);
        // открывается под кнопкой, а не хватает места — над ней. Сцена бывает показана в
        // масштабе: размеры с экрана переводим в её собственные
        var H = host.getBoundingClientRect(), b = btn.getBoundingClientRect(), z = H.width / host.offsetWidth || 1, h = el.offsetHeight, y = (b.bottom - H.top) / z + 5;
        if (y + h > host.offsetHeight - 8) y = Math.max(8, (b.top - H.top) / z - h - 5);
        el.style.top = Math.round(y) + 'px';
        el.style.right = Math.max(8, Math.round((H.right - b.right) / z)) + 'px';
        scnPopOpen(btn, el);
    }

    // ---- нажатия ----
    window.pftFv = function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('[data-a]') : null;
        if (!b) return;
        // нажатие уже состоялось: перерисовку своего куска ждать незачем (см. scnSet)
        scnHoldEl = scnHoldQ = null;
        var a = b.getAttribute('data-a'), t = b.getAttribute('data-t') || '', cur = fvCur();
        // меню закрывается само, кроме галочек списков
        function shut() { scnPopClose(); }
        if (a === 'go') { window.pftScWlGo(t); return; }
        if (a === 'deal') { fvDeal(t); return; }
        if (a === 'ls' || a === 'to' || a === 'col' || a === 'more') {
            FV.mp = ''; FV.mr = 0;
            fvPop(b, t);
            fvPaint();
            return;
        }
        if (a === 'lt') { if (fvById(t).t.indexOf(FV.pt) >= 0) fvDel(FV.pt, t); else fvAdd(FV.pt, t); return; }
        if (a === 'add') { if (fvTo().t.indexOf(t) >= 0) fvDel(t, fvTo().id); else fvAdd(t, fvTo().id); return; }
        if (a === 'x') { fvDel(t, cur.id); return; }
        if (a === 'star') { if (wlList().indexOf(t) >= 0) fvDel(t, 'all'); else fvAdd(t, cur.id); return; }
        if (a === 'un') { fvUndo(); return; }
        if (a === 'tab') {
            fvKeep('fvL', t);
            FV.to = ''; FV.un = null; FV.mp = ''; FV.ff = 0; FV.fk = ''; FV.top = 0;
            var i = dq('btFvQ'), l = dq('btFvLs');
            if (i) i.value = '';
            if (l) l.scrollTop = 0;
            fvSearch('');
            return;
        }
        if (a === 'new' || a === 'ren' || a === 'lnew') {
            var add = a === 'lnew' ? FV.pt : '';
            shut();
            if (omni.open) omniClose();
            if (!fvOn()) window.pftScWl();
            FV.ed = a === 'ren' ? { v: cur.n, id: cur.id } : { v: '', add: add };
            FV.mp = ''; FV.un = null;
            fvPaint(1);
            fvFocus('btFvEd', 1);
            return;
        }
        if (a === 'edok') { fvEdOk(); return; }
        if (a === 'edno') { FV.ed = null; fvPaint(1); return; }
        if (a === 'dell') {
            shut();
            fvSnap('Список «' + cur.n + '» удалён');
            fvDb().lists = fvDb().lists.filter(function (x) { return x.id !== cur.id; });
            fvSave();
            fvKeep('fvL', 'all');
            fvChanged();
            return;
        }
        if (a === 'toset') { FV.to = t; shut(); }
        if (a === 'colset') { fvKeep('fvC', t); shut(); }
        if (a === 'srt') { fvKeep('fvS', +t); shut(); }
        if (a === 'flt') { FV.ff = FV.ff ? 0 : 1; FV.fk = ''; FV.mp = ''; }
        if (a === 'fk') FV.fk = FV.fk === t ? '' : t;
        if (a === 'mk') { FV.mp = FV.mp === t ? '' : t; FV.mr = 0; }
        if (a === 'mkset') { fvMkSet(t); return; }
        if (a === 'mkren') { FV.mr = 1; fvPaint(1); fvFocus(document.querySelector('#btFv .sg input'), 1); return; }
        if (a === 'mrok') FV.mr = 0;
        if (a === 'mkx') { FV.mp = ''; FV.mr = 0; }
        fvPaint(1);
    };
    function fvMkSet(k) {
        var t = FV.mp === '*' ? (S(sxSlot()).meta || {}).ticker : FV.mp, m = fvDb().marks;
        if (!t || FV_MK.indexOf(k) < 0) return;
        if (fvMark(t) === k) delete m[t]; else m[t] = k;
        fvSave();
        FV.mp = '';
        fvPaint(1);
    }
    function fvEdOk() {
        var e = FV.ed, n = e && e.v.trim(), d = fvDb();
        if (!n) return;
        FV.ed = null;
        if (e.id) d.lists.forEach(function (l) { if (l.id === e.id) l.n = n; });
        else {
            var id = 'l' + Date.now().toString(36);
            d.lists.push({ id: id, n: n, t: [] });
            fvKeep('fvL', id);
            FV.to = ''; FV.ff = 0; FV.top = 0;
            var i = dq('btFvQ'); if (i) i.value = '';
            FV.q = ''; FV.res = [];
            fvSave();
            if (e.add) { fvAdd(e.add, id); return; }
        }
        fvSave();
        fvChanged();
    }
    window.pftFvIn = function (ev) {
        var i = ev.target;
        if (i.id === 'btFvQ') { fvSearch(i.value); return; }
        if (i.id === 'btFvEd' && FV.ed) {
            FV.ed.v = i.value;
            var ok = document.querySelector('#btFv .fv-new .ok'); if (ok) ok.classList.toggle('dis', !i.value.trim());
            return;
        }
        var k = i.getAttribute && i.getAttribute('data-n');
        if (k) { var v = i.value.trim().slice(0, 10); if (v) fvDb().names[k] = v; else delete fvDb().names[k]; fvSave(); }
    };
    window.pftFvKey = function (ev) {
        var t = ev.target, ent = ev.key === 'Enter', esc0 = ev.key === 'Escape';
        function mine() { ev.preventDefault(); ev.stopPropagation(); }
        if (t.tagName === 'INPUT') {
            if (scnPop && esc0) return;   // сначала закроется меню
            if (t.id === 'btFvQ' && ent) { mine(); var r = fvRows()[0]; if (fvQ() && r) window.pftScWlGo(r); }
            if (t.id === 'btFvEd' && (ent || esc0)) { mine(); if (ent) fvEdOk(); else { FV.ed = null; fvPaint(1); } }
            if (t.getAttribute('data-n') && (ent || esc0)) { mine(); FV.mr = 0; fvPaint(1); }
            return;
        }
        var g = t.getAttribute && t.getAttribute('data-g'), up = ev.key === 'ArrowUp';
        if (up || ev.key === 'ArrowDown') {
            ev.stopPropagation();   // цену заявки стрелки здесь не двигают
            if (!g || fvLock()) return;
            ev.preventDefault();
            var cur = fvCur(), a = cur.t.slice(), i = a.indexOf(g), j = Math.max(0, Math.min(a.length - 1, i + (up ? -1 : 1)));
            if (i < 0 || i === j) return;
            a.splice(i, 1); a.splice(j, 0, g);
            fvOrder(cur.id, a);
            fvPaint(1);
            var b = document.querySelector('#btFvLs [data-g="' + g + '"]');
            if (b) { fvFocus(b); b.scrollIntoView({ block: 'nearest' }); }
        }
    };
    // Перетаскивание за точки слева. Над вкладкой другого списка строка ложится в него,
    // а порядок здесь остаётся прежним. Пока тащим, список не перерисовывается
    window.pftFvGrab = function (ev) {
        var g = ev.target && ev.target.closest ? ev.target.closest('.fv-g') : null, ls = dq('btFvLs');
        if (!g || !ls || ev.button || fvLock() || FV.mp) return;
        ev.preventDefault();
        var t = g.getAttribute('data-g'), cur = fvCur(), row = g.closest('.fv-r'), first = row.nextSibling, over = null, moved = 0;
        FV.drag = t;
        function tabAt(x, y) {
            var hit = null;
            Array.prototype.forEach.call(document.querySelectorAll('#btFvTabs .fv-tab'), function (b) {
                var r = b.getBoundingClientRect(), id = b.getAttribute('data-t');
                if (x >= r.left && x <= r.right && y >= r.top - 4 && y <= r.bottom + 4 && id !== cur.id && id !== 'all' && id !== 'calc') hit = b;
            });
            return hit;
        }
        function move(e) {
            var r = ls.getBoundingClientRect(), tab = tabAt(e.clientX, e.clientY);
            if (!moved && Math.abs(e.clientY - ev.clientY) < 4 && !tab) return;
            if (!moved) { moved = 1; ls.classList.add('mv'); row.classList.add('drag'); }
            if (over && over !== tab) over.classList.remove('over');
            over = tab;
            if (tab) { tab.classList.add('over'); ls.insertBefore(row, first); return; }
            if (e.clientY < r.top + 18) ls.scrollTop -= 9; else if (e.clientY > r.bottom - 18) ls.scrollTop += 9;
            if (e.clientY < r.top - 10) return;
            var rest = Array.prototype.filter.call(ls.children, function (x) { return x !== row; });
            var j = Math.max(0, Math.min(rest.length, Math.floor(((e.clientY - r.top) / (r.height / ls.offsetHeight || 1) + ls.scrollTop) / row.offsetHeight)));
            if (rest[j] !== row.nextSibling) ls.insertBefore(row, rest[j] || null);
        }
        function done(e) {
            ['pointermove', 'pointerup', 'pointercancel'].forEach(function (n) { document.removeEventListener(n, n === 'pointermove' ? move : done); });
            FV.drag = null;
            ls.classList.remove('mv'); row.classList.remove('drag');
            if (over) over.classList.remove('over');
            ls.__btHtml = null;   // строки стоят не так, как их ставили мы
            if (moved && e.type === 'pointerup') {
                if (over) { fvAdd(t, over.getAttribute('data-t')); return; }
                fvOrder(cur.id, Array.prototype.map.call(ls.querySelectorAll('.fv-r'), function (x) { return x.getAttribute('data-r'); }));
                FV.un = null;
            }
            fvPaint(1);
        }
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', done);
        document.addEventListener('pointercancel', done);
    };

    // списки и вид карточки меняют размер графика (CSS-transition): движку свечей нужен
    // resize ПОСЛЕ переезда, иначе холст остаётся сдвинутым (владелец
    // 2026-07-24, скрин со смещённым графиком)
    function scnKResizeSoon() {
        clearTimeout(scnKResizeSoon._t);
        scnKResizeSoon._t = setTimeout(function () {
            try { if (K.chart) K.chart.resize(); } catch (e) {}
        }, 520);
    }
    var scnFindTarget = 0;   // слот, куда поиск положит бумагу (0 = активный)
    // свечи — дефолт сцены; линия — тот же график другим стилем
    function candlesOn() {
        return stageObj().layers.candles !== 0;
    }
    window.pftScMode = function (candles) {
        var o = stageObj(), el = dq('btScnMode');
        o.layers.candles = candles ? 1 : 0;
        saveStageRaw(o);
        if (el) el.outerHTML = modePillsHtml();
        scnKMount();
    };
    // ---- свечи сцены: KLineChart (движок и патчи — экспорт portfolios-chart) ----
    //   uid, iv   чья история на холсте и какой свечой; gen — номер загрузки
    //   last      последняя свеча; from — самая старая загруженная; seen — докуда дочитали
    //   wait      грузим: 1 — та же бумага, 2 — новая (прежней шкалы больше нет)
    //   gap       ширина колонки плашек справа, по самой широкой из них
    //   touched   человек сам сдвинул или растянул график — вид больше не трогаем
    //   home      последняя свеча на своём месте, а не пролистана
    //   lv, at    уровни справа и их места в текущем кадре; drag — линия в руке
    var K = { chart: null, host: null, uid: '', iv: '', per: '', gen: 0, last: null, from: 0, wait: 0,
        gap: 90, sc: 0, home: 1, touched: 0, lv: [], cmpLv: [], at: {}, els: {}, rev: 0, n: 0 };
    // Цена от тысячи рублей: ширину плашки на оси движок меряет без пробела между
    // разрядами, и «6 842,50» вылезала на свечи. Добавляем этот пробел сами
    function scnKWide() { return sxPrice(S(sxSlot())) >= 1000; }
    function scnKStyleKey() { return (sceneNight() ? 'n' : 'd') + (candlesOn() ? 'c' : 'l') + (scnKWide() ? 'w' : ''); }
    // стили движка — от ТОКЕНОВ СЦЕНЫ (не темы сайта): рост — заливка,
    // падение — полый контур (candle_down_stroke), два носителя смысла
    function scnKStyles() {
        var night = sceneNight();
        var up = night ? '#34d399' : '#16a34a', down = night ? '#f87171' : '#dc2626';
        var txt = night ? '#9aa7bb' : '#5f6d84', ink = night ? '#e9eef7' : '#101828';
        var grid = night ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.05)';
        var line = night ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.08)';
        var cross = night ? 'rgba(147,161,184,0.45)' : 'rgba(100,116,139,0.45)';
        var sc = dq('btScene'), fam = sc && getComputedStyle(sc).getPropertyValue('--font-ui').trim() || 'sans-serif';
        var axis = { color: txt, size: 13, family: fam, weight: 'normal' };
        var plate = { backgroundColor: night ? '#121722' : '#ffffff', color: ink, size: 12, family: fam, weight: 600,
            borderColor: night ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.14)', borderSize: 1, borderRadius: 6,
            paddingLeft: 7, paddingRight: 7, paddingTop: 4, paddingBottom: 4 };
        return {
            grid: { horizontal: { color: grid }, vertical: { color: grid } },
            candle: {
                type: candlesOn() ? 'candle_down_stroke' : 'area',
                area: { lineSize: 1.8, lineColor: ink, smooth: false, value: 'close',
                    backgroundColor: 'transparent', point: { show: false } },
                bar: {
                    upColor: up, downColor: down, noChangeColor: txt,
                    upBorderColor: up, downBorderColor: down, noChangeBorderColor: txt,
                    upWickColor: up, downWickColor: down, noChangeWickColor: txt
                },
                // цену ведут свои линия и плашки (scnKPlace), метки «максимум» и
                // «минимум» движка в макете убраны
                priceMark: { show: false },
                // легенда движка ВЫКЛЮЧЕНА (владелец 2026-07-23: она прыгала на сторону,
                // противоположную курсору). Строку свечи рисует #btScnOhlc (scnKOhlc)
                tooltip: { showRule: 'none' }
            },
            indicator: {
                // легенды индикаторов — слева у своих панелей, но НИЖЕ строки
                // OHLC (#btScnOhlc, DOM в верхнем левом углу): offsetTop разводит
                // их по этажам — накладывались друг на друга (владелец 2026-07-31)
                tooltip: { showRule: 'follow_cross', offsetTop: 26,
                    title: { color: txt, size: 12, family: fam }, legend: { color: ink, size: 12, family: fam } },
                ohlc: { upColor: up, downColor: down, noChangeColor: txt },
                bars: [{ upColor: 'rgba(22,163,74,0.45)', downColor: 'rgba(220,38,38,0.45)', noChangeColor: cross }],
                lines: [{ color: night ? '#7c8cff' : '#7f8af3' }],
                lastValueMark: { show: false }
            },
            xAxis: { axisLine: { color: line }, tickLine: { show: false }, tickText: axis },
            // ось цены — слева: правый край занят плашками и тикетом
            yAxis: { show: true, axisLine: { color: line }, tickLine: { show: false },
                tickText: Object.assign({ marginStart: scnKWide() ? 13 : 2, marginEnd: 10 }, axis) },
            separator: { color: line },
            // цену курсора на оси пишет движок (слева), на другом краю — scnKCross.
            // Линии пунктиром полутоном (владелец 2026-07-23: сплошные мешали читать)
            crosshair: { show: true,
                horizontal: { line: { style: 'dashed', dashedValue: [3, 4], color: cross }, text: plate },
                vertical: { line: { style: 'dashed', dashedValue: [3, 4], color: cross },
                    text: Object.assign({}, plate, { backgroundColor: ink, color: night ? '#0d141b' : '#ffffff', borderColor: ink }) }
            }
        };
    }
    // --- подписи осей ---
    // время Москвы: +3 часа круглый год, часовой пояс компьютера ни при чём
    function kTime(ts) {
        var d = new Date(ts + 10800000), z = function (n) { return (n < 10 ? '0' : '') + n; };
        return { day: z(d.getUTCDate()) + '.' + z(d.getUTCMonth() + 1), hm: z(d.getUTCHours()) + ':' + z(d.getUTCMinutes()),
            y: d.getUTCFullYear(), m: d.getUTCMonth() };
    }
    var K_MON = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
    // внизу: минуты — временем, а первая метка нового дня — датой; часы и дни — датой;
    // недели — месяцем. Правее последней свечи меток нет: этого времени ещё не было
    function scnKTicksX(p) {
        var iv = SX_IV[K.iv], end = K.last ? K.last.timestamp : 0, prev = '';
        return (p.defaultTicks || []).filter(function (t) { return +t.value <= end; }).map(function (t) {
            var d = kTime(+t.value), txt = d.day;
            if (iv && iv.ms < 3600000) txt = prev && prev !== d.day ? d.day : d.hm;
            else if (K.iv === 'w1') txt = K_MON[d.m] + ' ' + String(d.y).slice(2);
            prev = d.day;
            return { coord: t.coord, value: t.value, text: txt };
        });
    }
    // слева: подпись рядом с плашкой последней цены гаснет — числа не толкаются
    function scnKTickHid(y, coord) { return y != null && Math.abs(coord - y) < 20; }
    function scnKTicksY(p) {
        var r = p.range, px = K.last && K.last.close;
        var y = px >= r.from && px <= r.to && r.to > r.from ? (1 - (px - r.from) / (r.to - r.from)) * p.bounding.height : null;
        K.hid = [];
        return (p.defaultTicks || []).map(function (t) {
            var h = scnKTickHid(y, t.coord);
            if (h) K.hid.push(Math.round(t.coord));
            return { coord: t.coord, value: t.value, text: h ? '' : t.text };
        });
    }
    // ШКАЛА ЦЕНЫ. Кроме свечей в неё входят свои лимитки и тейки, если до них недалеко:
    // линия видна целиком, а не стрелкой у края. Далёкий уровень сплющил бы свечи —
    // он остаётся стрелкой. Стоп не в счёт: ради него свечи не ужимаем
    function scnKRange(p) {
        var d = p.defaultRange, lo = d.realFrom, hi = d.realTo, h = hi - lo, last = K.last && K.last.close, under = 0;
        if (!(h > 0) || !(last > 0) || K.wait === 2) return d;
        var l0 = lo - h * 0.6, h0 = hi + h * 0.6;
        K.lv.forEach(function (l) {
            if (l.fit && Math.abs(l.px / last - 1) < 0.05 && l.px > l0 && l.px < h0) { lo = Math.min(lo, l.px); hi = Math.max(hi, l.px); }
        });
        K.lv.forEach(function (l) { if (l.px < lo) under = 1; });
        // линии сравнения обязаны поместиться целиком — ради них их и включили
        var cmp = scnCmpGet(), bars = cmp.length ? K.chart.getDataList() || [] : [], vis = cmp.length ? K.chart.getVisibleRange() : null;
        cmp.forEach(function (c) {
            scnCmpWalk(bars, Math.max(0, Math.floor(vis.from)), Math.min(bars.length, Math.ceil(vis.to)), cmpLoad(c).rows, function (i, px) {
                lo = Math.min(lo, px); hi = Math.max(hi, px);
            });
        });
        var pad = (hi - lo) * 0.075;
        hi += pad;
        lo -= under ? pad * 2.8 : pad;   // снизу место под плашку «стоп … ↓»
        return { from: lo, to: hi, range: hi - lo, realFrom: lo, realTo: hi, realRange: hi - lo,
            displayFrom: lo, displayTo: hi, displayRange: hi - lo };
    }
    // --- загрузка ---
    function scnKMsg(k) {
        var el = dq('btScnKMsg'), h = k === 'err' ? '<span>График не загрузился</span><button type="button" onclick="pftScKRetry()">Повторить</button>'
            : k === 'none' ? '<span>Сделок за это время не было</span>'
            : k === 'wait' ? '<span class="w">Загружаем график…</span>' : '';
        K.msg = k;
        if (el && el.__btHtml !== h) { el.__btHtml = h; el.innerHTML = h; }
        if (K.host) K.host.classList.toggle('wait', k === 'wait');
        var lay = dq('btScnOrdT');
        if (lay) lay.classList.toggle('wait', K.wait === 2);
    }
    window.pftScKRetry = function () { if (K.chart) scnKReset(); else scnKMount(); };
    function scnKReset() { if (K.chart && K.uid) try { K.chart.resetData(); } catch (e) {} }
    // Загрузчик в модели движка: init — первое окно, forward — история ВЛЕВО (имена у
    // движка контринтуитивные), backward — вправо, где свечей ещё не бывает
    function scnKLoader() {
        return {
            getBars: function (p) {
                if (p.type === 'backward' || !K.uid) { p.callback([], { forward: false, backward: false }); return; }
                var init = p.type === 'init', iv = SX_IV[K.iv], now = Date.now(), uid = K.uid;
                var g = init ? ++K.gen : K.gen;
                if (init) { K.wait = K.wait || 1; scnKMsg('wait'); }
                var days = Math.min(iv.max, Math.max(iv.days, init ? sxPer()[2] : 0));
                sxHist(uid, iv, init ? now : p.timestamp, days, init ? 60 : 1).then(function (rows) {
                    // ОТВЕТ ОПОЗДАЛ: бумагу или свечу уже сменили. Движку его не отдаём
                    // вовсе — принял бы и стёр новый график
                    if (g !== K.gen || !K.chart) return;
                    if (rows.length) K.from = rows[0].timestamp;
                    if (init) {
                        K.wait = 0;
                        K.last = rows[rows.length - 1] || null;
                        K.seen = now;
                        if (!rows.length) K.from = 0;
                        scnKMsg(rows.length ? '' : 'none');
                        scnKFit(rows);
                    }
                    p.callback(rows, { forward: rows.length > 0, backward: false });
                    if (init) { scnKLv(); scnKFills(); } else scnKTouch();
                }, function () {
                    if (g !== K.gen || !K.chart) return;
                    // история не догрузилась — оставляем дверь открытой: следующая
                    // прокрутка попросит снова
                    if (!init) { p.callback([], { forward: true, backward: false }); return; }
                    K.wait = 0; K.last = null; K.from = 0;
                    p.callback([], { forward: false, backward: false });
                    scnKMsg('err');
                });
            },
            subscribeBar: function (p) { K.liveCb = p.callback; },
            unsubscribeBar: function () { K.liveCb = null; }
        };
    }
    // Живая последняя свеча: перечитываем от неё до «сейчас», новые движок клеит сам.
    // Вкладка долго спала — окно больше, чем брокер отдаёт за раз: грузим заново.
    // Первая загрузка сорвалась — этот же такт пробует ещё раз
    function scnKPoll() {
        if (!K.chart || !K.uid || K.wait || K.polling || RP || !sceneLive() || document.visibilityState !== 'visible') return;
        if (!K.last || !K.liveCb) { scnKReset(); return; }
        var g = K.gen, iv = SX_IV[K.iv], now = Date.now();
        // биржа стояла — читаем только хвост после последней проверки, а не выходные целиком
        var from = Math.max(K.last.timestamp - 1000, K.seen - 2 * iv.ms - 60000);
        if (now - from > iv.max * DAY_MS) { scnKReset(); return; }
        K.polling = 1;
        sxFetch(K.uid, iv, from, now).then(function (rows) {
            K.polling = 0;
            if (g !== K.gen || !K.liveCb || !K.last) return;
            K.seen = now;
            rows.forEach(function (b) { if (b.timestamp >= K.last.timestamp) scnKBar(b); });
        }, function () { K.polling = 0; });
    }
    function scnKBar(b) { K.last = b; K.liveCb(b); }
    // Между запросами свечу ведёт цена последней сделки из стакана: линия, плашки и
    // крупная цена в шапке показывают одно число. Только если сделка прошла внутри этой
    // свечи; началась следующая — сразу спрашиваем свечи, а не выдумываем её
    function scnKNow(s) {
        if (!K.last || !K.liveCb || K.wait || K.drag || !s.ob || s.uid !== K.uid) return;
        var px = A().q2n(s.ob.lastPrice) || 0, ts = Date.parse(s.ob.lastPriceTs || ''), b = K.last;
        if (!(px > 0) || !(ts >= b.timestamp)) return;
        if (ts >= b.timestamp + SX_IV[K.iv].ms) {
            if (Date.now() - (K.asked || 0) > 3000) { K.asked = Date.now(); scnKPoll(); }
            return;
        }
        if (Math.abs(px - b.close) < 1e-9) return;
        scnKBar({ timestamp: b.timestamp, open: b.open, high: Math.max(b.high, px), low: Math.min(b.low, px), close: px, volume: b.volume });
    }
    // --- вид: сколько свечей помещаем и где стоит последняя ---
    // Свечи кончаются ПЕРЕД колонкой плашек (владелец 2026-12-28: «плашки не на
    // свечах»). Период виден целиком, пока свеча не тоньше читаемой
    function scnKFit(rows) {
        rows = rows || (K.chart && K.chart.getDataList()) || [];
        var box = K.chart && K.chart.getSize('candle_pane', 'main');
        if (!box || !rows.length) return;
        var t0 = rows[rows.length - 1].timestamp - sxPer()[2] * DAY_MS, n = 0;
        for (var i = rows.length - 1; i >= 0 && rows[i].timestamp > t0; i--) n++;
        // меньше стольких свечей не показываем: редкие и толстые читаются хуже, чем
        // кусочек прошлого периода слева
        var sp = (box.width - K.gap - 16) / Math.max(SX_IV[K.iv].ms < DAY_MS ? 60 : 36, n);
        K.fitW = box.width;
        K.touched = 0;
        K.chart.setBarSpace(Math.max(K.iv === 'm1' ? 3 : 1.6, Math.min(16, sp)));
        scnKHome();
    }
    function scnKHome() {
        K.off = K.gap + 4;
        K.home = 1;
        K.chart.setOffsetRightDistance(K.off);
        K.chart.setZoomAnchor('last_bar');
    }
    function scnKFitSoon() {
        if (!K.fitRaf) K.fitRaf = requestAnimationFrame(function () { K.fitRaf = 0; if (K.chart && !K.touched) scnKFit(); });
    }
    // перерисовать слои, даже если сам график не изменился
    function scnKTouch() {
        K.sig = '';
        if (K.chart) try { K.chart.overrideOverlay({ id: 'btHook', extendData: ++K.n }); } catch (e) {}
    }
    // Сцену пересобрали (другая бумага или экран, выход из реплея, возврат с соседней
    // вкладки): живой холст ПЕРЕЕЗЖАЕТ в новый якорь вместе с масштабом и историей.
    // Раньше график на этом месте создавали заново — вид сбрасывался, свечи мигали.
    // Плашки и подписи вокруг холста новые, их рисуем с нуля
    function scnKMove(mount) {
        mount.appendChild(K.host);
        K.els = {};
        scnKMsg(K.msg);
        try { K.chart.resize(); } catch (e) {}
        scnKTouch();
        scnKPoll();   // пока сцены не было, свечи не читали
    }
    function scnKMount() {
        var mount = dq('btScnK'), s = S(sxSlot());
        if (!mount || !s.uid || !s.meta) return;
        if (K.chart && K.host.parentNode !== mount) scnKMove(mount);
        if (K.chart) {
            // тема и «Линия/Свечи» меняют стили — но не каждый тик: setStyles дорог
            var sk = scnKStyleKey();
            if (K.styleKey !== sk) {
                K.styleKey = sk;
                try { K.chart.setStyles(scnKStyles()); } catch (e) {}
                scnKTouch();
            }
            scnKSync();
            return;
        }
        if (!PF.pfcEngineReady || K.boot) return;
        K.boot = 1;
        PF.pfcEngineReady().then(function (ok) {
            var m2 = dq('btScnK');
            K.boot = 0;
            if (!m2 || K.chart) return;
            if (!ok) { scnKMsg('err'); return; }
            scnKBoot(m2);
        });
    }
    function scnKBoot(mount) {
        scnKRegLevel();
        var host = document.createElement('div');
        host.className = 'bts-khost';
        mount.appendChild(host);
        var chart = window.klinecharts.init(host, {
            locale: 'ru-RU', timezone: 'Europe/Moscow', styles: scnKStyles(),
            // клавиши терминала свои: у движка стрелки листали бы график, пока человек
            // двигает ими цену заявки
            hotkey: { enabled: false }, zoomAnchor: 'last_bar',
            // «7 120,50», а не «7120.50»
            thousandsSeparator: { sign: ' ', format: function (v) {
                var a = String(v).split('.');
                return a[0].replace(/\B(?=(\d{3})+$)/g, ' ') + (a[1] ? ',' + a[1] : '');
            } },
            formatter: { formatDate: function (f) {
                var d = kTime(f.timestamp);
                return SX_IV[K.iv] && SX_IV[K.iv].ms < DAY_MS ? d.day + ' ' + d.hm : d.day + '.' + d.y;
            } },
            layout: { yAxis: { position: 'left', gap: { top: 0, bottom: 0 } } }
        });
        if (!chart) { host.remove(); return; }
        if (PF.pfcZoomFix) PF.pfcZoomFix(chart);
        K.chart = chart; K.host = host;
        K.styleKey = scnKStyleKey();
        try { chart.overrideYAxis({ paneId: 'candle_pane', createRange: scnKRange, createTicks: scnKTicksY }); } catch (e) {}
        try { chart.overrideXAxis({ createTicks: scnKTicksX }); } catch (e) {}
        chart.setDataLoader(scnKLoader());
        chart.createOverlay({ name: 'btHook', id: 'btHook', lock: true, zLevel: -10, points: [{ value: 1 }] });
        function on(act, fn) { try { chart.subscribeAction(act, fn); } catch (e) {} }
        // клик по свече кладёт её закрытие в цену заявки — жест раунда 1
        on('onCandleBarClick', function (d) {
            var b = d && (d.close ? d : d.data && d.data.current);
            if (b && b.close) window.pftScPickPx(b.close);
        });
        on('onZoom', function () { K.touched = 1; });
        // У последней свечи колесо растягивает график от неё — она не уезжает под
        // плашки. Пролистали в прошлое — вокруг курсора, как привычно
        on('onScroll', function () {
            var home = Math.abs(chart.getOffsetRightDistance() - K.off) < 4 ? 1 : 0;
            K.touched = 1;
            if (home !== K.home) { K.home = home; chart.setZoomAnchor(home ? 'last_bar' : 'cursor'); }
        });
        on('onCrosshairChange', function (d) { scnKCross(d); scnKOhlc(d); scnKFillHover(d); });
        // (под неподвижным курсором то же повторяет scnKPaint: шкала и свеча меняются сами)
        // курсор УШЁЛ с холста: «пусто» движок не шлёт — плашки зависали бы. Чистим
        // руками (владелец 2026-07-24)
        host.addEventListener('mouseleave', function () { scnKCross({}); scnKOhlc({}); scnKFillHover({}); });
        try {
            K.ro = new ResizeObserver(function () {
                if (!K.roRaf) K.roRaf = requestAnimationFrame(function () { K.roRaf = 0; try { chart.resize(); } catch (e) {} });
            });
            K.ro.observe(host);
        } catch (e) {}
        scnKSync();
        scnKApplyInds();
    }
    // Сменилась бумага или свеча — грузим заново, и ровно один раз: setSymbol и setPeriod
    // каждый сбрасывают данные. Та же свеча при другом периоде — только другой масштаб,
    // если истории для него уже хватает
    function scnKSync() {
        var s = S(sxSlot());
        if (!K.chart || !s.uid || !s.meta) return;
        var ivk = sxIvKey(), per = sxPer(), iv = SX_IV[ivk], sym = K.uid !== s.uid, cnd = K.iv !== ivk;
        if (!sym && !cnd) {
            if (K.per === per[0]) return;
            K.per = per[0];
            if (!K.last || K.wait) return;
            if (K.from > K.last.timestamp - (per[2] - 2.5) * DAY_MS) scnKReset(); else scnKFit();
            return;
        }
        K.uid = s.uid; K.iv = ivk; K.per = per[0];
        K.touched = K.polling = 0; K.drag = null;
        if (sym) { K.wait = 2; K.lv = []; }
        if (K.timer) clearInterval(K.timer);
        K.timer = setInterval(scnKPoll, iv.live);
        try {
            if (cnd) K.chart.setPeriod({ type: iv.per[0], span: iv.per[1] });
            if (sym) K.chart.setSymbol({ ticker: s.meta.ticker, pricePrecision: pxDec(s), volumePrecision: 0 });
        } catch (e) {}
    }
    // ---- индикаторы: кнопка у пилюль шапки, реестр в попапе двумя группами ----
    // (чипы с холста ушли — владелец 2026-07-23: «нелепо смотрелись»)
    var SCN_IND_OVER = { MA: 1, EMA: 1, BOLL: 1, SAR: 1 };
    var SCN_IND_ON_CANDLE = [
        ['MA', 'MA 20', 'скользящая средняя'],
        ['EMA', 'EMA', 'экспоненциальная средняя'],
        ['BOLL', 'Боллинджер', 'полосы волатильности'],
        // «Профиль» — не индикатор движка, а свой канвас-слой (scnKProfile):
        // горизонтальная тень у левого края — где наторговано больше всего
        ['PROFILE', 'Профиль объёма', 'где наторговано больше всего'],
        // «Гэпы» — тоже свой слой (scnGapPaint): разрывы цены на выбранной свече
        ['GAPS', 'Гэпы', 'незакрытые разрывы · клавиша G']
    ];
    var SCN_IND_PANE = [
        ['VOL', 'Объём', 'гистограмма сделок'],
        ['OBV', 'Балансовый объём', 'объём со знаком движения'],
        ['RSI', 'RSI', 'перекупленность 0–100'],
        ['MACD', 'MACD', 'схождение-расхождение средних'],
        ['KDJ', 'KDJ', 'стохастик']
    ];
    // знаков после запятой: движок по умолчанию пишет четыре («50,0000» у шкалы 0–100)
    var SCN_IND_DEC = { RSI: 0, KDJ: 0, OBV: 0, MACD: 2 };
    function scnInds() {
        var o = stageObj();
        if (!Array.isArray(o.layers.inds)) o.layers.inds = ['VOL', 'MA'];
        return o.layers.inds;
    }
    window.pftScInd = function (name) {
        var o = stageObj(), inds = scnInds(), at = inds.indexOf(name), m = dq('btScnIndMenu');
        if (at >= 0) inds.splice(at, 1); else inds.push(name);
        saveStageRaw(o);
        scnKApplyInds();
        // правим точечно: пересборка шапки убила бы открытое меню под курсором
        scnCntSet('btScnIndBtn', inds.length);
        if (m) scnRowsSet(m, 'data-ind', function (k) { return inds.indexOf(k) >= 0; });
    };
    // пиктограммы групп меню: линия ЛОЖИТСЯ на свечи / осциллятор занимает
    // СВОЮ полосу под свечами — глазами видно, куда встанет индикатор
    var IM_IC_OVER = '<svg viewBox="0 0 14 14" aria-hidden="true">' +
        '<rect x="2.4" y="4.4" width="2.6" height="6.4" rx="0.8" class="c"/>' +
        '<rect x="9" y="2.6" width="2.6" height="6.4" rx="0.8" class="c"/>' +
        '<path d="M1 8.8 C4 3.4, 10 11.4, 13 5.2" class="a"/></svg>';
    var IM_IC_PANE = '<svg viewBox="0 0 14 14" aria-hidden="true">' +
        '<rect x="1.4" y="1.4" width="11.2" height="6.6" rx="1.4" class="c"/>' +
        '<rect x="1.4" y="10" width="11.2" height="2.8" rx="1.2" class="af"/></svg>';
    function scnIndMenuHtml() {
        var inds = scnInds();
        function item(x) {
            var on = inds.indexOf(x[0]) >= 0;
            return '<button type="button" class="' + (on ? 'on' : '') + '" aria-pressed="' + on + '" data-ind="' + x[0] + '" ' +
                'onclick="pftScInd(\'' + x[0] + '\')"><b>' + x[1] + '</b><em>' + x[2] + '</em><i>' + svgI(ICP.tick, 14, 2.4) + '</i></button>';
        }
        // группы — двумя карточками с пиктограммами (владелец 2026-07-23:
        // голые подписи сливались со строками индикаторов)
        function sec(ic, cap, arr) {
            return '<div class="im-sec"><span class="im-cap">' + ic + cap + '</span>' + arr.map(item).join('') + '</div>';
        }
        return '<div class="bts-indmenu" id="btScnIndMenu">' +
            sec(IM_IC_OVER, 'На свечах', SCN_IND_ON_CANDLE) +
            sec(IM_IC_PANE, 'Отдельной панелью', SCN_IND_PANE) +
        '</div>';
    }
    window.pftScIndMenu = function () {
        var btn = dq('btScnIndBtn');
        if (scnPopIs('btScnIndMenu')) { scnPopClose(); return; }
        if (!btn) return;
        // меню живёт в .ih-r рядом с кнопкой: позиционируется от правого края шапки
        btn.insertAdjacentHTML('afterend', scnIndMenuHtml());
        scnPopOpen(btn, dq('btScnIndMenu'));
    };
    function scnKApplyInds() {
        if (!K.chart) return;
        var want = scnInds(), have = K.chart.getIndicators() || [];
        have.forEach(function (ind) {
            if (want.indexOf(ind.name) < 0) try { K.chart.removeIndicator({ paneId: ind.paneId, name: ind.name }); } catch (e) {}
        });
        var haveN = have.map(function (i) { return i.name; });
        want.forEach(function (name) {
            if (haveN.indexOf(name) >= 0) return;
            if (name === 'PROFILE' || name === 'GAPS') return;   // свои слои, движку не знакомы
            var mk = { name: name };
            // голая гистограмма: без своих MA и без подписи — объём стоит в строке свечи
            if (name === 'VOL') {
                mk.calcParams = [];
                mk.createTooltipDataSource = function () { return { name: '', calcParamsText: '', features: [], legends: [] }; };
            }
            if (name === 'MA') mk.calcParams = [20];     // меню и обещает «MA 20»
            if (SCN_IND_DEC[name] != null) mk.precision = SCN_IND_DEC[name];
            if (SCN_IND_OVER[name]) mk.paneId = 'candle_pane';
            try {
                K.chart.createIndicator(mk, true);
                // у объёма шкала без подписей: столбики сравнивают между собой, а
                // точное число — в строке над графиком
                if (name === 'VOL') K.chart.overrideYAxis({ paneId: K.chart.getIndicators({ name: name })[0].paneId,
                    createTicks: function () { return []; } });
            } catch (e) {}
        });
        // осцилляторам — небольшая доля холста, свечам всегда большая часть
        try {
            var each = Math.max(34, Math.min(92, Math.round(K.host.clientHeight * 0.16)));
            (K.chart.getPaneOptions() || []).forEach(function (p) {
                if (p.id !== 'candle_pane' && p.id !== 'x_axis_pane') K.chart.setPaneOptions({ id: p.id, height: each, minHeight: 28 });
            });
        } catch (e) {}
        scnKTouch();
    }
    // ---- профиль объёма (раунд 3): слой поверх графика ----
    // Горизонтальная тень у левого края: на каких ценах наторговано больше всего.
    // Считается из ВИДИМЫХ свечей (двигаешь график — профиль пересчитывается), пик
    // подписан. Рисуется в том же кадре, что и свечи (scnKPaint)
    function scnKProfile(ax) {
        var cv = dq('btScnProf'), on = scnInds().indexOf('PROFILE') >= 0, i;
        if (!cv) return;
        cv.style.display = on ? '' : 'none';
        if (!on) return;
        var ctx = scnKCanvas(cv, ax), bars = ax.bars.slice(ax.from, ax.to), min = Infinity, max = 0, top = 0, poc = 0, vols = [];
        bars.forEach(function (b) { min = Math.min(min, b.low); max = Math.max(max, b.high); });
        if (bars.length < 4 || !(max > min)) return;
        var BINS = Math.max(14, Math.min(28, Math.floor(ax.H / 22))), step = (max - min) / BINS;
        for (i = 0; i < BINS; i++) vols.push(0);
        bars.forEach(function (b) {
            vols[Math.min(BINS - 1, Math.floor(((b.high + b.low + b.close) / 3 - min) / step))] += +b.volume || 0;
        });
        vols.forEach(function (v, k) { if (v > top) { top = v; poc = k; } });
        if (!(top > 0)) return;
        var night = sceneNight(), maxW = Math.min(220, ax.W * 0.2);
        ctx.fillStyle = night ? '#7c8cff' : '#4453ef';
        vols.forEach(function (v, k) {
            if (!(v > 0)) return;
            var y = ax.y(min + (k + 1) * step), h = ax.y(min + k * step) - y;
            ctx.globalAlpha = k === poc ? 0.26 : 0.11;
            scnRoundRect(ctx, 0, y + 1.5, Math.max(3, v / top * maxW), Math.max(2, h - 3), 2);
            ctx.fill();
        });
        ctx.globalAlpha = 1;
        // пик объёма: пунктир до колонки плашек и подпись на своей карточке (владелец
        // 2026-07-24: голый текст поверх свечей не читался)
        var px = min + (poc + 0.5) * step, py = ax.y(px);
        ctx.strokeStyle = night ? 'rgba(147,161,184,0.5)' : 'rgba(100,116,139,0.5)';
        ctx.setLineDash([2, 5]);
        ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(ax.W - K.gap, py); ctx.stroke();
        ctx.setLineDash([]);
        var txt = fmtPx(px, S(sxSlot())) + ' — пик объёма', tx = maxW + 16, ty = Math.max(12, Math.min(ax.H - 12, py));
        ctx.font = '600 12px ' + (getComputedStyle(dq('btScene')).getPropertyValue('--font-ui') || 'sans-serif');
        var tw = ctx.measureText(txt).width;
        ctx.fillStyle = night ? 'rgba(24,32,48,0.94)' : 'rgba(255,255,255,0.94)';
        ctx.strokeStyle = night ? 'rgba(124,140,255,0.5)' : 'rgba(68,83,239,0.4)';
        scnRoundRect(ctx, tx - 8, ty - 11, tw + 16, 22, 7);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = night ? '#e7ecf5' : '#0f172a';
        ctx.fillText(txt, tx, ty + 4.2);
    }
    // ================= ГЭПЫ (владелец 2026-12-29) =================
    // «Показывать все незакрытые гэпы на том таймфрейме, который выбран». Гэп — разрыв
    // между тенями соседних свечей: цена перескочила уровни, на которых никто не
    // торговал. Закрыт, когда цена дошла до его дальнего края; до тех пор показываем
    // только НЕПРОЙДЕННЫЙ остаток — от ближнего края его отъедают поздние свечи.
    // История нужна глубже, чем на экране: старый гэп так же не закрыт. Поэтому слой
    // дочитывает её сам, окнами, и помнит по паре «бумага и свеча».
    var GAP_DAYS = { m1: 5, m5: 28, m10: 28, m15: 84, h1: 360, d1: 2190, w1: 3650 };
    var GAP_AGO = { m1: '5 дней', m5: '4 недели', m10: '4 недели', m15: '3 месяца', h1: 'год', d1: '6 лет', w1: '10 лет' };
    var gapMem = {}, gapQ = [], gapNow = { sig: '', all: [], big: [], small: 0 }, gapHot = 0;
    function scnGapOn() { return scnInds().indexOf('GAPS') >= 0; }
    function scnGapAll() { return !!stageObj().layers.gapAll; }
    function scnGapMem() { return gapMem[K.uid + '|' + K.iv]; }
    function scnGapLoad() {
        if (!K.chart || !K.uid || !K.last || K.wait || !scnGapOn()) return;
        var key = K.uid + '|' + K.iv, uid = K.uid, iv = SX_IV[K.iv], m = gapMem[key], now = Date.now();
        // сорвалось — спросим снова, но не чаще раза в полминуты; через полдня перечитываем
        if (m && (m.busy || (m.err ? now - m.ts < 30000 : now - m.ts < DAY_MS / 2))) return;
        if (!m) { gapQ.push(key); if (gapQ.length > 16) delete gapMem[gapQ.shift()]; }
        m = gapMem[key] = { rows: m ? m.rows : [], busy: 1, err: 0, ts: now };
        var end = now - GAP_DAYS[K.iv] * DAY_MS, got = [];
        (function step(to) {
            var from = Math.max(end, to - iv.max * DAY_MS);
            sxFetch(uid, iv, from, to).then(function (rows) {
                var edge = got.length ? got[0].timestamp : Infinity;
                got = rows.filter(function (b) { return b.timestamp < edge; }).concat(got);
                // бумагу или свечу сменили — дальше в прошлое не идём, прочитанное пригодится
                var on = K.uid + '|' + K.iv === key && scnGapOn();
                if (got.length >= m.rows.length) m.rows = got;
                if (from > end && on) { scnGapNew(key); step(from); return; }
                m.busy = 0; m.ts = from > end ? 0 : Date.now();
                scnGapNew(key);
            }, function () { m.busy = 0; m.err = 1; m.ts = Date.now(); scnGapNew(key); });
        })(now);
    }
    function scnGapNew(key) { if (K.uid + '|' + K.iv === key) { K.rev++; scnKTouch(); } }
    // Один проход справа налево: у гэпа вверх остаток сверху ограничен самым низким
    // из минимумов после него, у гэпа вниз снизу — самым высоким из максимумов
    function scnGapFind(rows) {
        var out = [], lo = Infinity, hi = 0, i, a, b;
        for (i = rows.length - 1; i > 0; i--) {
            b = rows[i]; a = rows[i - 1];
            lo = Math.min(lo, b.low); hi = Math.max(hi, b.high);
            if (b.low > a.high && lo > a.high) out.push({ t: b.timestamp, up: 1, lo: a.high, hi: lo, full: b.low - a.high });
            else if (b.high < a.low && hi < a.low) out.push({ t: b.timestamp, up: 0, lo: hi, hi: a.low, full: a.low - b.high });
        }
        return out;
    }
    // Мелочь в пару шагов цены — не гэп, а редкие сделки: на минутках её сотни, и за ней
    // не видно настоящих. Порог — пятая часть обычной свечи; показать всё можно в списке
    function scnGapCalc(bars) {
        var m = scnGapMem(), l = bars[bars.length - 1], s = S(sxSlot()), old = m ? m.rows : [];
        var sig = [K.uid, K.iv, bars.length, bars[0].timestamp, l.timestamp, l.low, l.high, old.length, old.length ? old[0].timestamp : 0].join();
        if (sig !== gapNow.sig) {
            var t0 = bars[0].timestamp, rows = old.filter(function (b) { return b.timestamp < t0; }).concat(bars);
            var h = rows.slice(-300).map(function (b) { return b.high - b.low; }).sort(function (a, b) { return a - b; });
            var min = Math.max(pxStep(s) * 2.5, (h[h.length >> 1] || 0) * 0.2), all = scnGapFind(rows);
            gapNow = { sig: sig, all: all, big: all.filter(function (g) { return g.full >= min; }) };
            gapNow.small = all.length - gapNow.big.length;
        }
        var list = scnGapAll() ? gapNow.all : gapNow.big, px = l.close;
        list.forEach(function (g) {
            g.side = g.lo > px ? 1 : g.hi < px ? -1 : 0;
            g.dist = g.side > 0 ? g.lo - px : g.side < 0 ? px - g.hi : 0;
        });
        return list.slice().sort(function (a, b) { return a.dist - b.dist; });
    }
    function scnGapPaint(ax) {
        var cv = dq('btScnGapCv'), on = scnGapOn(), bar = dq('btScnGapB');
        if (!cv) return;
        cv.style.display = on ? '' : 'none';
        if (!on) { scnSet('btScnGapB', ''); return; }
        scnGapLoad();
        var ctx = scnKCanvas(cv, ax);
        if (K.wait === 2 || ax.bars.length < 2) return;
        var list = scnGapCalc(ax.bars), night = sceneNight(), R = ax.W - K.gap - 4, s = S(sxSlot());
        var near = {}, busy = [], c = night ? '#e2b04a' : '#c88512', ink = night ? '#f3d38f' : '#7a4c00';
        list.forEach(function (g) { if (g.side && !near[g.side]) near[g.side] = g; });
        ctx.save();
        ctx.beginPath(); ctx.rect(0, 0, Math.max(0, R), ax.H); ctx.clip();
        ctx.font = '600 12px ' + (getComputedStyle(dq('btScene')).getPropertyValue('--font-ui') || 'sans-serif');
        ctx.textBaseline = 'middle';
        list.forEach(function (g) {
            if (g.lo > ax.hi || g.hi < ax.lo) return;
            var i = scnGapAt(ax.bars, g.t), x = i < 0 ? 0 : Math.max(0, ax.x(i)), top = ax.y(g.hi), h = Math.max(2, ax.y(g.lo) - top);
            if (x >= R) return;
            var key = !g.side || near[g.side] === g || gapHot === g.t;
            ctx.fillStyle = c;
            ctx.globalAlpha = gapHot === g.t ? 0.34 : key ? 0.2 : 0.1;
            ctx.fillRect(x, top, R - x, h);
            // дальний край — цена, на которой гэп закроется
            var ye = Math.round(g.up ? top + h : top) + (g.up ? -0.5 : 0.5);
            ctx.globalAlpha = key ? 0.95 : 0.45;
            ctx.strokeStyle = c; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(x, ye); ctx.lineTo(R, ye); ctx.stroke();
            // подпись у правого конца полосы; ближние гэпы первыми, на занятое место не лезем
            var y = Math.max(9, Math.min(ax.H - 9, top + h / 2));
            if (busy.some(function (b) { return Math.abs(b - y) < 17; }) || (!key && h < 13)) return;
            var txt = key ? 'гэп ' + fmtPx(g.lo, s) + '–' + fmtPx(g.hi, s) : scnGapPct(g), w = ctx.measureText(txt).width;
            if (R - x < w + 18) return;
            busy.push(y);
            ctx.globalAlpha = 0.92;
            ctx.fillStyle = night ? '#2c2718' : '#fff6e2';
            scnRoundRect(ctx, R - w - 16, y - 8.5, w + 12, 17, 5); ctx.fill();
            ctx.globalAlpha = 1;
            ctx.fillStyle = ink;
            ctx.fillText(txt, R - w - 10, y + 0.5);
        });
        ctx.restore();
        // плашка со счётом живёт в углу поля свечей, а не всего графика с объёмом
        if (bar) { bar.style.left = (ax.L + 10) + 'px'; bar.style.top = (ax.H - 38) + 'px'; }
        scnGapBar(list);
    }
    function scnGapAt(bars, t) {
        var a = 0, b = bars.length - 1, m;
        if (t < bars[0].timestamp) return -1;
        while (a < b) { m = (a + b) >> 1; if (bars[m].timestamp < t) a = m + 1; else b = m; }
        return a;
    }
    function scnGapPct(g) { return fmtN((g.hi / g.lo - 1) * 100, 2) + ' %'; }
    function scnGapBar(list) {
        var m = scnGapMem() || {}, up = 0, dn = 0;
        list.forEach(function (g) { if (g.side > 0) up++; else if (g.side < 0) dn++; });
        scnSet('btScnGapB', '<button type="button" id="btScnGapBtn" onclick="pftScGapMenu()" aria-haspopup="true" ' +
            'title="Незакрытые гэпы на свечах «' + SX_IV[K.iv].t + '»">Гэпы · ' + SX_IV[K.iv].t + ' <b>' + list.length + '</b>' +
            (up ? '<span>' + svgI(ICA.up, 11, 2.4) + up + '</span>' : '') + (dn ? '<span>' + svgI(ICA.down, 11, 2.4) + dn + '</span>' : '') +
            (m.busy ? '<i title="Дочитываем историю"></i>' : '') + '</button>');
        if (dq('btScnGapL')) scnSet('btScnGapL', scnGapListHtml(list));
    }
    // Список: ближайшие к цене сверху. Наведение подсвечивает полосу на графике, щелчок
    // ставит цену закрытия гэпа в заявку — тот же жест, что щелчок по свече
    function scnGapListHtml(list) {
        var m = scnGapMem() || {}, s = S(sxSlot()), px = K.last ? K.last.close : 0, day = SX_IV[K.iv].ms >= DAY_MS;
        var rows = list.slice(0, 60).map(function (g) {
            var d = kTime(g.t), tgt = g.up ? g.lo : g.hi;
            return '<button type="button" class="gr" data-t="' + g.t + '" onclick="pftScGapPx(' + tgt + ')" ' +
                'title="Поставить ' + fmtPx(tgt, s) + ' ₽ в заявку: на этой цене гэп закроется">' +
                svgI(g.side > 0 ? ICA.up : g.side < 0 ? ICA.down : ICP.minus, 13, 2.2) + '<b>' + fmtPx(g.lo, s) + '–' + fmtPx(g.hi, s) + '</b><em>' + scnGapPct(g) + '</em>' +
                '<small>' + d.day + (day ? '.' + String(d.y).slice(2) : ' ' + d.hm) + '</small>' +
                '<u>' + (g.side && px > 0 ? 'до него ' + fmtN(g.dist / px * 100, 1) + ' %' : 'цена внутри') + '</u></button>';
        }).join('');
        var note = m.busy ? 'Дочитываем историю…' : m.err ? 'История прочитана не вся, пробуем ещё раз' : 'Просмотрено: ' + GAP_AGO[K.iv];
        return (rows ? '<div class="gl">' + rows + '</div>' : '<p>' + (m.busy ? 'Ищем гэпы…' : 'На этих свечах незакрытых гэпов нет') + '</p>') +
            '<div class="gf"><span>' + note + '</span>' + (gapNow.small ? '<button type="button" aria-pressed="' + scnGapAll() + '" onclick="pftScGapAll()">' +
                (scnGapAll() ? 'Скрыть мелкие' : 'Мелкие: ' + gapNow.small) + '</button>' : '') + '</div>';
    }
    function scnGapHot(t) { if (gapHot !== t) { gapHot = t; K.rev++; scnKTouch(); } }
    window.pftScGapMenu = function () {
        var btn = dq('btScnGapBtn'), box = dq('btScnGapB');
        if (scnPopIs('btScnGapM')) { scnPopClose(); return; }
        if (!btn || !K.chart) return;
        box.insertAdjacentHTML('afterend', '<div class="n-gapm" id="btScnGapM" role="dialog" aria-label="Незакрытые гэпы"><b class="gh">Незакрытые гэпы</b><div id="btScnGapL"></div></div>');
        var m = dq('btScnGapM');
        m.style.left = box.style.left;
        m.style.bottom = (box.parentNode.clientHeight - parseFloat(box.style.top) + 6) + 'px';
        m.style.maxHeight = Math.max(160, parseFloat(box.style.top) - 14) + 'px';
        scnSet('btScnGapL', scnGapListHtml(scnGapCalc(K.chart.getDataList())));
        function hot(e) { var b = e.target.closest && e.target.closest('.gr'); scnGapHot(b ? +b.getAttribute('data-t') : 0); }
        m.addEventListener('mouseover', hot);
        m.addEventListener('focusin', hot);
        m.addEventListener('mouseleave', function () { scnGapHot(0); });
        scnPopOpen(btn, m);
    };
    window.pftScGapPx = function (px) { gapHot = 0; scnPopClose(); window.pftScPickPx(px); };
    window.pftScGapAll = function () {
        var o = stageObj();
        o.layers.gapAll = o.layers.gapAll ? 0 : 1;
        saveStageRaw(o);
        K.rev++; scnKTouch();
    };
    function scnRoundRect(ctx, x, y, w, h, r) {
        if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); return; }
        ctx.beginPath(); ctx.rect(x, y, w, h);
    }
    // ================= УРОВНИ НА ГРАФИКЕ =================
    // Последняя цена, свои заявки, стопы и тейки, ряды сравнения — ОДИН список и одна
    // раскладка (макет «Было и стало», владелец 2026-12-28). Подписи стоят колонкой
    // справа, свечи кончаются перед ней. Близкие цены раздвигаются, и от каждой подписи
    // к своей цене идёт линия. Уровень за краем шкалы — стрелкой у этого края.
    //   K.lv  — что показать (scnKLv, по данным);  K.at — где это стоит (scnKPlace,
    //   в каждом кадре: внутри отрисовки движка, по его же готовой шкале)
    function scnKLevels(s) {
        var out = [], lot = lotOf(s), night = sceneNight(), c = K.last;
        if (!c || K.wait === 2 || s.uid !== K.uid) return out;
        var ORD = night ? '#5a6ec9' : '#8fb4f3', TP = night ? '#3f9a75' : '#8fd3b2', SL = night ? '#b0604f' : '#eba99d';
        function pcs(lots) { return ' · ' + (lots * lot).toLocaleString('ru-RU') + ' шт'; }
        // линия последней цены — цветом последней свечи, плашки — цветом дня
        var day = s.ob ? A().q2n(s.ob.closePrice) || 0 : 0;
        out.push({ key: 'last', px: c.close, w: 1.2, dash: 1, cls: 'px-tag r acc' + (day > 0 ? (c.close >= day ? ' up' : ' dn') : ''),
            c: c.close >= c.open ? (night ? '#34d399' : '#16a34a') : (night ? '#f87171' : '#dc2626') });
        T.orders.forEach(function (o) {
            if (o.instrumentUid !== s.uid || o.orderType === 'ORDER_TYPE_MARKET') return;
            var px = ordPx(o, s), left = Math.max(0, (+o.lotsRequested || 0) - (+o.lotsExecuted || 0));
            if (!(px > 0) || !left) return;
            out.push({ key: 'o:' + o.orderId, px: px, w: 1.6, c: ORD, cls: 'ord-tag', off: 'n-off', fit: 1, drag: 1, act: 'ord', id: o.orderId,
                a: o.direction === 'ORDER_DIRECTION_BUY' ? 'покупка ' : 'продажа ', b: pcs(left), x: 'Снять заявку',
                title: 'Ваша заявка. Линию можно тащить: новую цену подтвердите в окне' });
        });
        scnProtLevels(s).forEach(function (w) {
            var word = w.buy ? (w.tp ? 'тейк-покупка ' : 'стоп-покупка ') : (w.tp ? 'тейк ' : 'стоп ');
            var l = { key: w.key, px: w.px, c: w.tp ? TP : SL, a: word, b: '', id: w.id, k: w.tp ? 'tp' : 'sl', act: w.kind };
            if (w.kind === 'live') {
                l.w = 1.6; l.drag = 1; l.fit = w.tp; l.b = w.lots ? pcs(w.lots) : ''; l.x = 'Снять стоп-заявку';
                l.cls = w.tp ? 'prot-tag tp live' : 'ord-tag n-sl'; l.off = w.tp ? 'n-off tp' : 'n-off sl';
                l.title = 'Стоит на бирже. Линию можно тащить: новую цену подтвердите в окне';
            } else {
                // пунктир — ещё не заявка: черновик уйдёт со следующей, «ждёт» встанет сам
                l.w = 1.4; l.dash = 2; l.cls = 'prot-tag ' + (w.tp ? 'tp' : 'sl'); l.off = 'n-off n-dr ' + (w.tp ? 'tp' : 'sl');
                if (w.kind === 'draft') {
                    l.a = 'новый ' + word; l.drag = 1; l.x = 'Убрать';
                    l.title = 'Встанет, когда исполнится следующая заявка. Линию можно тащить';
                } else {
                    l.b = ' · ждёт'; l.x = 'Не ставить'; l.oid = w.oid;
                    l.title = 'Встанет, когда заявка исполнится';
                }
            }
            out.push(l);
        });
        return out;
    }
    // Все уровни защиты по бумаге в одном реестре (владелец 2026-07-23: «должно быть
    // понятно, по какой заявке эти тейк и стоп»):
    //   draft — черновик заявки (перетаскивается, уедет со СЛЕДУЮЩЕЙ),
    //   pend  — заявка отправлена, защита ждёт исполнения (pendingProt),
    //   live  — стоп-заявки, уже живущие на бирже (GetStopOrders)
    function scnProtLevels(s) {
        var out = [], v = protVals(s);
        if (v.tp > 0) out.push({ key: 'd:tp', px: v.tp, tp: 1, kind: 'draft' });
        if (v.sl > 0) out.push({ key: 'd:sl', px: v.sl, tp: 0, kind: 'draft' });
        Object.keys(pendingProt).forEach(function (oid) {
            var p = pendingProt[oid];
            if (p.uid !== s.uid || p.acc !== accId()) return;   // защита другого счёта здесь ни при чём
            if (p.tp > 0) out.push({ key: 'pt:' + oid, px: p.tp, tp: 1, kind: 'pend', oid: oid });
            if (p.sl > 0) out.push({ key: 'ps:' + oid, px: p.sl, tp: 0, kind: 'pend', oid: oid });
        });
        T.stops.forEach(function (o) {
            var px = o.instrumentUid === s.uid ? A().q2n(o.stopPrice) * bondK(s) : 0;   // облигации: % → ₽
            if (!(px > 0)) return;
            out.push({ key: 'st:' + o.stopOrderId, px: px, tp: o.stopOrderType === 'STOP_ORDER_TYPE_TAKE_PROFIT' ? 1 : 0,
                kind: 'live', lots: +o.lotsRequested || 0, id: o.stopOrderId, buy: o.direction === 'STOP_ORDER_DIRECTION_BUY' ? 1 : 0 });
        });
        return out;
    }
    // СВЕРКА: список уровней → линии движка. Новую создаём, сдвинутую правим, лишнюю
    // снимаем; ничего не изменилось — график не трогаем вовсе. force — вернуть линию,
    // которую только что тащили, на место её заявки
    function scnKLv(force) {
        if (!K.chart || (scnKDragging() && !force)) return;
        var s = S(sxSlot()), lv = scnKLevels(s), sig = JSON.stringify(lv), have = {}, keep = {};
        if (!force && sig === K.lvSig && K.chart.getOverlays({ name: 'btLevel' }).length === lv.length) return;
        K.lvSig = sig;
        var axis = JSON.stringify(lv.map(function (l) { return l.key === 'last' ? '' : l.px; })) !== K.lvPx;
        K.lvPx = JSON.stringify(lv.map(function (l) { return l.key === 'last' ? '' : l.px; }));
        K.lv = lv;
        K.rev++;
        K.chart.getOverlays({ name: 'btLevel' }).forEach(function (v) { have[v.id] = v; });
        lv.forEach(function (l) {
            var id = 'lv:' + l.key, v = have[id], sg = l.c + l.w + (l.dash || 0);
            keep[id] = 1;
            var o = { id: id, points: [{ value: l.px }], extendData: l.key, lock: !l.drag, styles: { line: {
                color: l.c, size: l.w, style: l.dash ? 'dashed' : 'solid', dashedValue: l.dash === 1 ? [3, 4] : [5, 4] } } };
            try {
                if (!v) {
                    o.name = 'btLevel';
                    if (l.drag) Object.assign(o, scnKGrab(l.key));
                    K.chart.createOverlay(o);
                } else if (force || v._btSg !== sg || !v.points[0] || v.points[0].value !== l.px) K.chart.overrideOverlay(o);
                v = v || K.chart.getOverlays({ id: id })[0];
                if (v) v._btSg = sg;
            } catch (e) {}
        });
        Object.keys(have).forEach(function (id) { if (!keep[id]) try { K.chart.removeOverlay({ id: id }); } catch (e) {} });
        // уровень мог потребовать другой шкалы (scnKRange) — пересчитать ось
        if (axis) scnKAxis(); else scnKTouch();
    }
    function scnKAxis() {
        K.sig = '';
        if (K.chart) try { K.chart.overrideYAxis({ paneId: 'candle_pane' }); } catch (e) {}
    }
    // Линию можно тащить: заявку и стоп — к новой цене в окне переноса (деньги двигает
    // только кнопка в нём, ReplaceOrder уйдёт по «Перенести»), черновик — сразу в поле.
    // Пока линия в руке, подпись едет следом и показывает будущую цену по шагу бумаги
    function scnKDragging() { return !!K.drag && Date.now() - K.drag.at < 15000; }
    function scnKGrab(key) {
        function px(e) {
            var p = e && e.overlay && e.overlay.points && e.overlay.points[0], v = p ? +p.value : 0;
            return v > 0 ? scnSnap(v, S(sxSlot())) : 0;
        }
        return {
            onPressedMoveStart: function () { K.drag = { key: key, px: 0, at: Date.now() }; return false; },
            onPressedMoving: function (e) {
                var v = px(e);
                if (v > 0) K.drag = { key: key, px: v, at: Date.now() };
                return false;
            },
            onPressedMoveEnd: function () {
                var d = K.drag, l = K.lv.filter(function (x) { return x.key === key; })[0];
                K.drag = null;
                scnKLv(1);
                if (!d || !l || !(d.px > 0) || Math.abs(d.px - l.px) < 1e-9) return false;
                if (l.act === 'ord') window.pftMove(l.id, d.px);
                else if (l.act === 'live') window.pftMoveStop(l.id, d.px);
                else scnProtPut(l.k, String(d.px));
                return false;
            }
        };
    }
    // щелчок по плашке: крестик снимает уровень, сама плашка ведёт туда, где он живёт
    window.pftScLv = function (ev) {
        var b = ev.target.closest && ev.target.closest('button'), box = b && b.closest('[data-k]');
        var l = box && K.lv.filter(function (x) { return x.key === box.getAttribute('data-k'); })[0];
        if (!l) return;
        if (!b.classList.contains('x')) {
            if (l.act === 'draft') scnProtShow(l.k); else window.pftScDeckShow('orders', l.id);
        } else if (l.act === 'ord') window.pftScCancelPart(l.id);
        else if (l.act === 'live') window.pftCancelStop(l.id);
        else if (l.act === 'pend') window.pftScPendClr(l.oid, l.k);
        else window.pftScProtClr(l.k);
    };
    // ОДИН КАДР. Движок зовёт это из своей отрисовки, когда шкала уже посчитана: плашки,
    // линии, сравнение и профиль двигаются вместе со свечами. Раньше слои слушали
    // прокрутку, а она приходит ДО пересчёта шкалы — подписи отставали на кадр
    function scnKPaint(o) {
        var r = o.yAxis.getRange(), v = o.chart.getVisibleRange(), b = o.bounding, d = K.drag;
        var sig = [b.width, b.height, r.from, r.to, v.realFrom, v.realTo, o.chart.getBarSpace().bar, K.last && K.last.close, K.rev, d ? d.px : 0, K.gap].join();
        if (sig === K.sig || !K.last) return;
        K.sig = sig;
        var bars = o.chart.getDataList() || [], root = o.chart.getSize('candle_pane', 'main') || {};
        var ax = { L: root.left || 0, W: b.width, H: b.height, bars: bars, lo: r.from, hi: r.to,
            from: Math.max(0, Math.floor(v.from)), to: Math.min(bars.length, Math.ceil(v.to)),
            x: function (i) { return o.xAxis.convertToPixel(i); },
            // точнее движка: он округляет до пикселя, и у раздвинутых линий дрожал бы излом
            y: function (px) { return (1 - (px - r.from) / (r.to - r.from)) * b.height; } };
        K.ax = ax;
        scnKProfile(ax);
        scnGapPaint(ax);
        scnKCmp(ax);
        scnKPlace(ax);
        scnKAxR(ax);
        if (K.cr) { scnKOhlc(K.cr); scnKCross(K.cr); }   // курсор стоит, а шкала сменилась
        if (!K.touched && Math.abs(b.width - K.fitW) > 5) scnKFitSoon();   // колонка стала шире или уже
    }
    // ШКАЛА СПРАВА (владелец 2026-12-29): те же числа, что слева, — у того края, где
    // стоят последние свечи. Последняя цена живёт на ней, плашки заявок — левее.
    // Узкому графику вторая шкала не по карману: там всё как раньше
    function scnKSc(W) { return W < 560 ? 0 : scnKWide() ? 74 : 62; }
    function scnKAxR(ax) {
        var cv = dq('btScnAxCv'), mask = K.sc ? 'linear-gradient(to left, transparent ' + K.sc + 'px, #000 ' + K.sc + 'px)' : '';
        if (!cv) return;
        // под числами ни сетки, ни свечей: холст движка там прозрачен
        if (K.maskSc !== mask) { K.maskSc = mask; K.host.style.webkitMaskImage = K.host.style.maskImage = mask; }
        cv.style.display = K.sc ? '' : 'none';
        if (!K.sc) return;
        var ctx = scnKCanvas(cv, ax), night = sceneNight(), x = ax.W - K.sc;
        ctx.fillStyle = night ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.08)';
        ctx.fillRect(x, 0, 1, cv.clientHeight - 26);
        ctx.fillStyle = night ? '#9aa7bb' : '#5f6d84';
        ctx.font = '13px ' + (getComputedStyle(dq('btScene')).getPropertyValue('--font-ui') || 'sans-serif');
        ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        K.chart.getYAxes({ paneId: 'candle_pane' })[0].getTicks().forEach(function (t) {
            var y = ax.y(+t.value);
            if (t.text && y > 8 && y < ax.H - 6) ctx.fillText(t.text, ax.W - 6, y);
        });
    }
    // РАСКЛАДКА ПЛАШЕК. Последняя цена стоит ровно на своей линии: на шкале справа, а
    // если шкалы нет — в общей колонке, и остальные раздвигаются от неё вверх и вниз,
    // не ближе 26 px. Не помещаются — шаг меньше
    var K_STEP = 26;
    function scnKPlace(ax) {
        var layer = dq('btScnOrdT'), s = S(sxSlot()), d = K.drag, changed = false, seen = {};
        if (!layer) return;
        var T0 = 13, B0 = ax.H - 12, i, n, at = 0, own = null, sc = scnKSc(ax.W);
        if (sc !== K.sc) { K.sc = sc; layer.style.setProperty('--sc', sc ? sc + 6 + 'px' : '0px'); requestAnimationFrame(scnKGap); }
        var lv = K.lv.concat(K.cmpLv).map(function (l) {
            var px = d && d.px > 0 && d.key === l.key ? d.px : l.px;
            return { l: l, px: px, off: px > ax.hi ? -1 : (px < ax.lo ? 1 : 0) };
        }).sort(function (a, b) { return b.px - a.px; });
        lv.forEach(function (z) {
            z.y = z.off ? (z.off < 0 ? T0 + 3 : B0) : ax.y(z.px);
            z.ty = z.y;
            if (z.l.key === 'last') own = z;
        });
        // на своей шкале последняя цена соседей не двигает
        if (sc && own) lv = lv.filter(function (z) { return z !== own; });
        n = lv.length;
        at = own && !sc ? lv.indexOf(own) : n >> 1;
        var step = Math.min(K_STEP, n > 1 ? (B0 - T0) / (n - 1) : K_STEP), m = B0;
        for (i = at + 1; i < n; i++) lv[i].ty = Math.max(lv[i].ty, lv[i - 1].ty + step);
        for (i = at - 1; i >= 0; i--) lv[i].ty = Math.min(lv[i].ty, lv[i + 1].ty - step);
        for (i = n - 1; i >= 0; i--) { lv[i].ty = Math.min(lv[i].ty, m); m = lv[i].ty - step; }
        for (i = 0, m = T0; i < n; i++) { lv[i].ty = Math.max(lv[i].ty, m); m = lv[i].ty + step; }
        if (sc && own) lv.push(own);
        K.at = {};
        var slim = ax.W < 560;   // узкий график: подписи без количества
        lv.forEach(function (z) {
            var l = z.l, el = K.els[l.key], off = z.off;
            K.at[l.key] = z;
            seen[l.key] = 1;
            var txt = l.txt || (l.a || '') + fmtPx(z.px, s) + (off || slim ? '' : l.b || '');
            var cls = off ? 'ord-off ' + (l.off || (l.key === 'last' ? 'last' : '')) : l.cls;
            var sg = cls + '|' + txt + '|' + off;
            if (!el || el.parentNode !== layer) {
                el = K.els[l.key] = document.createElement('div');
                el.setAttribute('data-k', l.key);
                layer.appendChild(el);
            }
            if (el._btSg !== sg) {
                el._btSg = sg;
                changed = true;
                el.className = cls;
                el.title = l.title || '';
                if (l.key.charAt(0) === 'c') el.style.background = l.c;
                var arr = off ? svgI(off < 0 ? ICA.up : ICA.down, 11, 2.6) : '';
                el.innerHTML = (l.act ? '<button type="button" class="t">' + esc(txt) + arr + '</button>' : '<span class="t">' + esc(txt) + arr + '</span>') +
                    (l.x && !off ? '<button type="button" class="x" title="' + l.x + '" aria-label="' + l.x + ': ' + esc(txt) + '">' + svgI(ICP.x, 11, 2.6) + '</button>' : '');
            }
            var top = z.ty.toFixed(1) + 'px';
            if (el.style.top !== top) el.style.top = top;
        });
        Object.keys(K.els).forEach(function (k) {
            if (!seen[k]) { K.els[k].remove(); delete K.els[k]; changed = true; }
        });
        // левая плашка последней цены — на оси, ровно у линии
        var z0 = K.at.last, lt = layer.querySelector('.px-tag.l');
        if (z0 && !z0.off) {
            if (!lt) { lt = document.createElement('span'); layer.appendChild(lt); }
            var lc = z0.l.cls.replace('px-tag r acc', 'px-tag l'), lx = fmtPx(z0.px, s);
            if (lt.className !== lc) lt.className = lc;
            if (lt.textContent !== lx) lt.textContent = lx;
            lt.style.top = z0.y.toFixed(1) + 'px';
        } else if (lt) lt.remove();
        scnKCmpEnds(ax);
        if (changed) requestAnimationFrame(scnKGap);
        // подпись оси, к которой подошла плашка, должна погаснуть (и вернуться)
        var hid = z0 && !z0.off ? z0.y : null, ticks = K.chart.getYAxes({ paneId: 'candle_pane' })[0].getTicks();
        var want = ticks.filter(function (t) { return scnKTickHid(hid, t.coord); }).map(function (t) { return Math.round(t.coord); });
        if (want.join() !== (K.hid || []).join() && !K.axRaf) {
            K.axRaf = requestAnimationFrame(function () { K.axRaf = 0; scnKAxis(); });
        }
    }
    // Ширина колонки — по самой широкой плашке. Шире — раздвигаем сразу, уже — только
    // заметно: иначе график ёрзал бы за каждой цифрой
    function scnKGap() {
        var layer = dq('btScnOrdT'), w = 0;
        if (!layer || !K.chart) return;
        Object.keys(K.els).forEach(function (k) { if (k !== 'last' || !K.sc) w = Math.max(w, K.els[k].offsetWidth); });
        if (!Object.keys(K.els).length) return;
        var g = Math.ceil(((w ? w + 30 : 8) + (K.sc ? K.sc + 6 : 0)) / 10) * 10;
        if ((g <= K.gap && g > K.gap - 20)) return;
        K.gap = g;
        if (!K.touched) scnKFit(); else if (K.home) scnKHome();
        scnKTouch();
    }
    // хвостик ряда сравнения: от последней свечи к своей плашке
    function scnKCmpEnds(ax) {
        var c = K.cmpCtx;
        if (!c) return;
        c.save();
        c.lineWidth = 1.2; c.globalAlpha = 0.55; c.setLineDash([2, 3]);
        K.cmpLv.forEach(function (l) {
            var z = K.at[l.key], R0 = ax.W - K.gap;
            if (!z || z.off || !(l.x0 < R0 + 12)) return;
            c.strokeStyle = l.c;
            c.beginPath(); c.moveTo(l.x0, z.y); c.lineTo(R0, z.y); c.lineTo(R0 + 12, z.ty); c.lineTo(ax.W - K.sc - 6, z.ty); c.stroke();
        });
        c.restore();
    }
    var ICA = { up: '<path d="M12 19V5M6 11l6-6 6 6"/>', down: '<path d="M12 5v14M6 13l6 6 6-6"/>' };
    // Свои фигуры движка: уровень — горизонталь до колонки плашек, излом и подход к
    // своей; «крючок» ничего не рисует, он только будит раскладку в каждом кадре
    function scnKRegLevel() {
        if (scnKRegLevel.done || !window.klinecharts || !window.klinecharts.registerOverlay) return;
        scnKRegLevel.done = true;
        function reg(name, fig) {
            window.klinecharts.registerOverlay({
                name: name, totalStep: 2,
                needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
                createPointFigures: function (o) {
                    // сбой в подписи не должен ронять сам график
                    try { if (name !== 'btFillMark') scnKPaint(o); return fig ? fig(o) : []; }
                    catch (e) { if (window.console) console.warn('график:', e); return []; }
                }
            });
        }
        reg('btHook');
        reg('btLevel', function (o) {
            var z = K.at[o.overlay.extendData], W = o.bounding.width, R0 = W - K.gap;
            if (!z || z.off) return [];
            if (K.sc && o.overlay.extendData === 'last') return [{ type: 'line', attrs: { coordinates: [{ x: 0, y: z.y }, { x: W - K.sc, y: z.y }] } }];
            return [{ type: 'line', attrs: { coordinates: [{ x: 0, y: z.y }, { x: R0, y: z.y }, { x: R0 + 12, y: z.ty }, { x: W - K.sc - 6, y: z.ty }] } }];
        });
        // метка своего исполнения (владелец 2026-07-23, мокап «сделки на
        // графике»): покупка — ▲ под точкой сделки, продажа — ▼ над ней,
        // цвет в extendData (посчитан от темы при создании)
        reg('btFillMark', function (o) {
            var c = o.coordinates && o.coordinates[0], x = o.overlay.extendData;
            if (!c || !isFinite(c.y) || !x) return [];
            var h = 5.2, d = x.buy ? 1 : -1;   // полуширина треугольника и куда он смотрит
            return [{ type: 'polygon',
                attrs: { coordinates: [{ x: c.x, y: c.y + 4 * d }, { x: c.x - h, y: c.y + (4 + h * 1.6) * d }, { x: c.x + h, y: c.y + (4 + h * 1.6) * d }] },
                styles: { style: 'stroke_fill', color: x.color, borderColor: x.ring, borderSize: 1 } }];
        });
    }
    // ---- свои исполнения на свечах (владелец 2026-07-23): ▲ купил / ▼ продал ----
    // Данные — журнал FILLS (сегодняшние сделки). Время исполнения снапится к свече
    // слева: точку между свечами движок не понимает. Пересобираем, только когда что-то
    // изменилось: свечи, сделки, тема — или движок сам снёс метки
    function scnKFills() {
        if (!K.chart || !K.last || K.wait) return;
        var list = K.chart.getDataList() || [], night = sceneNight();
        var want = FILLS.filter(function (f) { return f.uid === K.uid; });
        var sig = [K.gen, list.length, night, want.map(function (f) { return f.ts + ':' + f.px; }).join()].join('|');
        if (sig === K.fillSig && K.chart.getOverlays({ name: 'btFillMark' }).length === want.length) return;
        K.fillSig = sig;
        K.fillPts = [];
        try { K.chart.removeOverlay({ name: 'btFillMark' }); } catch (e) {}
        want.forEach(function (f) {
            var i = list.length - 1;
            while (i > 0 && list[i].timestamp > f.ts) i--;
            K.fillPts.push({ idx: i, px: f.px, buy: f.buy, qty: f.qty, ts: f.ts });
            try {
                K.chart.createOverlay({
                    name: 'btFillMark', lock: true,
                    points: [{ timestamp: list[i].timestamp, value: f.px }],
                    extendData: {
                        buy: f.buy,
                        color: f.buy ? (night ? '#34d399' : '#16a34a') : (night ? '#f87171' : '#dc2626'),
                        ring: night ? '#0b1220' : '#ffffff'
                    }
                });
            } catch (e) {}
        });
    }
    // подсказка метки — по близости кроссхейра (lock-оверлей событий мыши не
    // отдаёт): зовётся из onCrosshairChange, сравнивает курсор с точками сделок
    function scnKFillHover(d) {
        var anchor = dq('btScnOrdT'), el = dq('btScnFillTip'), pts = K.fillPts || [], ax = K.ax, hit = null, x = 0, y = 0;
        if (anchor && ax && d && d.paneId === 'candle_pane' && isFinite(d.x) && isFinite(d.y)) {
            pts.forEach(function (f) {
                if (hit || f.idx < ax.from || f.idx >= ax.to) return;
                x = ax.x(f.idx); y = ax.y(f.px);
                if (Math.abs(x - d.x) < 14 && Math.abs(y - d.y) < 18) hit = f;
            });
        }
        if (!hit) { if (el) el.remove(); return; }
        if (!el) {
            el = document.createElement('div');
            el.id = 'btScnFillTip'; el.className = 'bts-filltip';
            anchor.parentNode.appendChild(el);
        }
        var s = S(sxSlot());
        el.innerHTML = 'вы ' + (hit.buy ? 'купили' : 'продали') + ' · <b>' + fmtPx(hit.px, s) + ' ₽</b> × ' +
            (+hit.qty).toLocaleString('ru-RU') + ' · ' +
            new Date(hit.ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
        el.classList.toggle('sell', !hit.buy);
        el.style.left = Math.round(x + ax.L) + 'px';
        el.style.top = Math.round(y + (hit.buy ? 20 : -36)) + 'px';
    }
    // чип кроссхейра на оси рисует движок; противоположный край — DOM.
    // d — сырой кроссхейр из onCrosshairChange ({x,y,paneId}; пустой объект =
    // курсор ушёл): getCrosshair есть только у стора, наружу он не торчит
    function scnKCross(d) {
        var el = dq('btScnCrossT'), ax = K.ax, html = '';
        K.cr = d && isFinite(d.x) ? d : null;
        if (!el || !K.chart) return;
        // у чужой плашки свою не рисуем: из-под неё торчал бы краешек. Цена курсора
        // при этом видна слева, на оси
        var busy = d && Object.keys(K.at).some(function (k) { return (!K.sc || k === 'last') && Math.abs(K.at[k].ty - d.y) < 23; });
        if (ax && !busy && !K.wait && d && d.paneId === 'candle_pane' && isFinite(d.y)) {
            var v = ax.hi - d.y / ax.H * (ax.hi - ax.lo);
            if (v > 0) html = '<span class="px-tag r acc-ink" style="top:' + Math.round(d.y) + 'px">' + fmtPx(v, S(sxSlot())) + '</span>';
        }
        if (el.__btHtml !== html) { el.__btHtml = html; el.innerHTML = html; }
    }
    // OHLC-строка кроссхейра — ВСЕГДА слева вверху холста (владелец 2026-07-23)
    function volTxt(v) {
        v = +v || 0;
        if (v >= 1e6) return (v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' млн';
        if (v >= 1e3) return (v / 1e3).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' тыс';
        return v.toLocaleString('ru-RU');
    }
    function scnKOhlc(d) {
        var el = dq('btScnOhlc'), c = null, html = '';
        if (!el) return;
        // ЛОВУШКА движка: onCrosshairChange отдаёт СЫРОЙ кроссхейр ({x,y,paneId})
        // без kLineData — свечу достаём сами по x
        if (d && isFinite(d.x) && K.chart && !K.wait) {
            try {
                var pt = K.chart.convertFromPixel({ x: d.x }, { paneId: 'candle_pane' });
                c = pt && pt.dataIndex != null && K.chart.getDataList()[pt.dataIndex] || null;
            } catch (e) {}
        }
        if (c && isFinite(c.close)) {
            // даты в строке нет (владелец 2026-07-31): она дублирует ось X
            var s = S(sxSlot());
            html = '<span>откр <b>' + fmtPx(c.open, s) + '</b></span>' +
                '<span>макс <b>' + fmtPx(c.high, s) + '</b></span>' +
                '<span>мин <b>' + fmtPx(c.low, s) + '</b></span>' +
                '<span>закр <b class="' + (c.close >= c.open ? 'g' : 'r') + '">' + fmtPx(c.close, s) + '</b></span>' +
                (+c.volume > 0 ? '<span>объём <b>' + volTxt(c.volume) + '</b></span>' : '');
        }
        if (K.ax) el.style.left = (K.ax.L + 10) + 'px';
        if (el.__btHtml !== html) { el.__btHtml = html; el.innerHTML = html; }
    }
    // Цена с графика или из стакана — в заявку. Рыночная становится лимитной, у стопа
    // это цена срабатывания: тип, выбранный человеком, сам не меняется
    window.pftScPickPx = function (px) {
        px = +px;
        var n = sxSlot(), s = S(n);
        if (!(px > 0) || !s.meta || inRp(s)) return;
        fvShut(1);
        if (kindOf(s) === 'market') s.kind = 'limit';
        s.price = String(scnSnap(px, s));
        s.pxSeed = false;
        saveSlots();
        if (scnTktView() === 'depth') { window.pftScTkt('split'); return; }   // перерисует сам
        scnTicketRedraw(n);
    };
    // клик по СТРОКЕ стакана = ВЫБОР УРОВНЯ «до сюда» (владелец 2026-07-24):
    // не одна цена, а весь путь книги от спреда до уровня. Подсветка держится
    // (scnSweep), а общая сумма выкупа/продажи сразу падает в заявку — сторона,
    // лимит по краю и сумма-нетто. Клик по тому же краю снимает выбор.
    // scnSweep = { uid, side:'ask'|'bid', px } — закреплённый край книги
    var scnSweep = null;
    // ховер-подсветка «до сюда» закреплена по ГЛУБИНЕ (число уровней от спреда),
    // а не по цене: цены тикают, но «первые N уровней» остаются теми же — сумма
    // пересчитывается сама, подсветка не сбрасывается (владелец 2026-07-24)
    // scnHov = { uid, side:'ask'|'bid', depth:N }
    var scnHov = null;
    // деньги и лоты пути «от спреда до px» по одной стороне книги
    function scnSweepCalc(s, side, px) {
        var q2n = A().q2n, lot = (s.meta && s.meta.lot) || 1;
        var arr = (s.ob && (side === 'ask' ? s.ob.asks : s.ob.bids)) || [];
        var money = 0, lots = 0, edge = 0, eps = ((s.meta && s.meta.minInc) || 0.01) / 2;
        arr.forEach(function (l) {
            var p = q2n(l.price), q = +l.quantity || 0;
            if (!(p > 0) || !(q > 0)) return;
            // аски дорожают от лучшего — берём всё ДО px; биды дешевеют — от px
            if (side === 'ask' ? p <= px + eps : p >= px - eps) {
                money += p * q * lot; lots += q; if (side === 'ask' ? p > edge : (!edge || p < edge)) edge = p;
            }
        });
        return { money: money, lots: lots, edge: edge || px, lot: lot };
    }
    // ---- жесты лесенки (владелец 2026-07-31) ----
    // ПРОСТОЙ КЛИК по строке = своя лимитка ПО ЦЕНЕ СТРОКИ: зелёная (спрос) —
    // покупка, красная (предложение) — продажа. СВИП «скупить/продать до
    // уровня» — только ЗАЖАТЬ И ПРОТЯНУТЬ по строкам своей стороны.
    window.pftScRowOrder = function (side, px) {
        var n = sxSlot(), s = S(n);
        fvShut(1);
        scnSweepClear();
        // число в поле относилось к другой стороне: рубли покупки не лоты продажи
        if (s.side !== (side === 'bid' ? 'buy' : 'sell')) { simpleSum = ''; scnUnit = ''; }
        s.side = side === 'bid' ? 'buy' : 'sell';
        s.kind = 'limit';
        s.price = String(scnSnap(px, s));
        saveSlots();
        if (scnTktView() === 'depth') { window.pftScTkt('split'); return; }  // redraw внутри
        scnTicketRedraw(n);
        scnDepthRepaint();
        var i = dq('btScnLimIn'); if (i) try { i.focus(); } catch (e) {}
    };
    window.pftScSweepTo = function (side, px) {
        var n = sxSlot(), s = S(n);
        var sw = scnSweepCalc(s, side, px);
        fvShut(1);
        scnSweep = { uid: s.uid, side: side, px: px };
        // сторона + лимит по краю пути + объём ЛОТАМИ пути, в той единице, что сейчас
        // выбрана (владелец 2026-12-28): сумма-нетто без комиссии теряла лот-другой,
        // а продажа могла взять больше, чем есть
        var to = side === 'ask' ? 'buy' : 'sell';
        if (s.side !== to) scnUnit = '';
        s.side = to;
        s.kind = 'limit';
        s.price = String(scnSnap(sw.edge, s));
        scnPutLots(n, to === 'sell' ? Math.min(sw.lots, scnMaxLots(n)) : sw.lots);
        saveSlots();
        if (scnTktView() === 'depth') { window.pftScTkt('split'); return; }  // redraw внутри
        scnTicketRedraw(n);
        scnDepthRepaint();
    };
    // разводка клик/драг: pointerdown запоминает строку, pointermove по СВОЕЙ
    // стороне тянет свип с живой подсветкой, pointerup без движения = лимитка
    var scnDrag = null;
    window.pftScDepDown = function (ev) {
        if (ev.button != null && ev.button !== 0) return;
        var box = dq('btScnTkDepth');
        var r = ev.target && ev.target.closest ? ev.target.closest('.dep-r') : null;
        if (!r || !box || !box.contains(r)) return;
        ev.preventDefault();
        var side = r.classList.contains('a') ? 'ask' : 'bid';
        scnDrag = { side: side, startPx: +r.dataset.px, lastPx: +r.dataset.px, moved: false };
        function mv(e) {
            if (!scnDrag) return;
            var el = document.elementFromPoint(e.clientX, e.clientY);
            var row = el && el.closest ? el.closest('.dep-r') : null;
            if (!row || !box.contains(row)) return;
            if ((row.classList.contains('a') ? 'ask' : 'bid') !== scnDrag.side) return;
            var px = +row.dataset.px;
            if (Math.abs(px - scnDrag.startPx) > 1e-9) scnDrag.moved = true;
            if (Math.abs(px - scnDrag.lastPx) > 1e-9) {
                scnDrag.lastPx = px;
                scnSweep = { uid: S(sxSlot()).uid, side: scnDrag.side, px: px };
                scnDepthRepaint();
            }
        }
        function up() {
            document.removeEventListener('pointermove', mv);
            document.removeEventListener('pointerup', up);
            var d = scnDrag; scnDrag = null;
            if (!d) return;
            if (d.moved) window.pftScSweepTo(d.side, d.lastPx);
            else window.pftScRowOrder(d.side, d.startPx);
        }
        document.addEventListener('pointermove', mv);
        document.addEventListener('pointerup', up);
    };
    function scnSweepClear() {
        if (!scnSweep) return;
        scnSweep = null;
        scnDepthRepaint();
    }
    // перерисовать стакан по текущему тику (после смены выбора/стороны)
    function scnDepthRepaint() {
        if (dq('btScnTkDepth')) scnDepthSet('btScnTkDepth', S(sxSlot()), scnTktView() === 'depth', scnDepthDeep());
    }

    // ================= СТАКАН =================
    // Лучшая продажа стоит У СПРЕДА, дорогие — сверху. Брокер отдаёт продажи от
    // лучшей, на экран они идут в ОБРАТНОМ порядке.
    // Сколько цен показать, решает высота (владелец 2026-12-28: «стакан в полную
    // высоту»): на 1440×900 — 13 на сторону вместо прежних восьми, остальное берёт
    // лента. Мерки — CSS-пиксели, ТЕ ЖЕ, что в trading-scene.css, блок «СТАКАН»:
    // меняете там — меняйте здесь. ЛОВУШКА десктопа: getBoundingClientRect отдаёт
    // экранные px (zoom .9), с clientHeight их сравнивать нельзя
    var DEP_HEAD = 30, DEP_BAL = 15, DEP_PIN = 29, DEP_ROW = 21, DEP_MID = 50, TAPE_HEAD = 34, TAPE_ROW = 18;
    var DEP_MIN = 5, DEP_MAX = 20, TAPE_MIN = 6;   // глубже двадцати брокеру не заказываем (obAsk)
    var scnBookH = 830;   // высота без заголовка; пока не меряли — как на 1440×900
    function scnDepthFree() {
        var el = dq('btScnTkDepth');
        if (el && el.clientHeight) scnBookH = el.clientHeight - (el.querySelector('.dep-hd') ? DEP_HEAD : 0);
        return scnBookH - DEP_BAL - DEP_MID - 2 * DEP_PIN - TAPE_HEAD;
    }
    // цен на сторону
    function scnDepthDeep() {
        return Math.max(DEP_MIN, Math.min(DEP_MAX, Math.floor((scnDepthFree() - TAPE_MIN * TAPE_ROW) / 2 / DEP_ROW)));
    }
    // строк ленты: всё, что осталось под лесенкой. Обрезанная строка хуже непоказанной
    function scnTapeN(rows) {
        return Math.max(1, Math.min(DEP_MAX, Math.floor((scnDepthFree() - rows * DEP_ROW) / TAPE_ROW)));
    }
    // данные стакана — и для полной отрисовки, и для точечной правки (scnDepthSet)
    function scnDepthData(s, lim) {
        var q2n = A().q2n, eps = ((s.meta && s.meta.minInc) || 0.01) / 2, last = sxPrice(s), top = 1, mine = [];
        function take(arr) {
            return (arr || []).slice(0, lim).map(function (l) {
                return { px: q2n(l.price), lots: +l.quantity || 0 };
            }).filter(function (l) { return l.px > 0; });
        }
        function vol(arr) { return arr.reduce(function (a, l) { return a + l.lots; }, 0); }
        var asks = take(s.ob.asks), bids = take(s.ob.bids);
        asks.concat(bids).forEach(function (l) { top = Math.max(top, l.lots); });
        // свои лимитки, ОСТАТОК: исполняется заявка — число тает (владелец 2026-07-23)
        T.orders.forEach(function (o) {
            if (o.instrumentUid !== s.uid || o.orderType === 'ORDER_TYPE_MARKET') return;
            var px = ordPx(o, s), left = Math.max(0, (+o.lotsRequested || 0) - (+o.lotsExecuted || 0));
            if (px > 0 && left > 0) mine.push({ px: px, lots: left });
        });
        // закреплённый выбор: уровень попал в путь «от спреда до края»
        var sw = scnSweep && scnSweep.uid === s.uid ? scnSweep : null;
        function dress(l, ask) {
            l.w = Math.max(6, Math.round(Math.sqrt(l.lots / top) * 100));   // корень: видны и средние, не только «стена»
            l.my = vol(mine.filter(function (m) { return Math.abs(m.px - l.px) <= eps; }));
            l.cls = 'dep-r ' + (ask ? 'a' : 'b') + (sw && (sw.side === 'ask') === ask &&
                (ask ? l.px <= sw.px + eps : l.px >= sw.px - eps) ? ' d-sel' : '');
            return l;
        }
        return {
            // края видимых цен: свои заявки за ними прижаты к краю (scnPinHtml)
            hi: asks.length ? asks[asks.length - 1].px + eps : Math.max(last, bids.length ? bids[0].px : 0) + eps,
            lo: bids.length ? bids[bids.length - 1].px - eps : (asks.length ? Math.min(asks[0].px, last || asks[0].px) : last) - eps,
            askVol: vol(asks), bidVol: vol(bids), mine: mine, sp: spreadInfo(s),
            asks: asks.slice().reverse().map(function (l) { return dress(l, true); }),
            bids: bids.map(function (l) { return dress(l, false); })
        };
    }
    // «спред 0,20» — коротко; процент — в подсказке: нужен редко, а места стоил всегда
    function scnSpreadTxt(s, sp) { return sp ? 'спред ' + fmtPx(sp.ask - sp.bid, s) : 'спред —'; }
    function scnSpreadTitle(s, sp) {
        var pct = sp ? sp.pct * 100 : 0;
        return sp ? 'спред ' + fmtPx(sp.ask - sp.bid, s) + ' · ' +
            (pct < 0.005 ? '<0,01' : pct.toLocaleString('ru-RU', { maximumFractionDigits: 2 })) + ' %' : '';
    }
    // Порядок узлов НЕСУЩИЙ: scnDepthSet идёт по цепочке firstChild, без пробелов между
    // тегами: полоса → цена → свои лоты → объём
    // свои заявки — в штуках, как на графике и у краёв лесенки
    function scnMyTxt(l, s) { return l.my ? (l.my * lotOf(s)).toLocaleString('ru-RU') + ' шт' : ''; }
    function scnDepthRow(l, s) {
        return '<div class="' + l.cls + '" data-px="' + l.px + '" data-v="' + l.lots + '">' +
            '<i class="d-fill" style="width:' + l.w + '%"></i><b>' + fmtPx(l.px, s) + '</b>' +
            '<u class="d-my">' + scnMyTxt(l, s) + '</u><span>' + l.lots.toLocaleString('ru-RU') + '</span></div>';
    }
    // СВОИ ЗАЯВКИ МИМО ВИДИМЫХ ЦЕН прижаты к краю (владелец 2026-12-28: «ваша 70 штук»
    // у краёв). Ближняя к рынку — целиком, остальные — счётчиком, весь список — в
    // подсказке. Место под плашку есть всегда: строки не прыгают под рукой, когда
    // заявка появилась или исполнилась. Без неё сверху — тихие подписи колонок
    function scnPinHtml(s, d, up) {
        var lot = lotOf(s), list = d.mine.filter(function (m) { return up ? m.px > d.hi : m.px < d.lo; })
            .sort(function (a, b) { return up ? a.px - b.px : b.px - a.px; });
        function q(m) { return (m.lots * lot).toLocaleString('ru-RU') + ' шт'; }
        if (!list.length) return up ? '<div class="n-pin cap"><span>Цена</span><span>Лоты</span></div>' : '';
        return '<button type="button" class="n-pin" onclick="pftScDeckShow(\'orders\')" title="' +
            esc((list.length > 1 ? 'Ваши заявки ' : 'Ваша заявка ') + (up ? 'выше' : 'ниже') + ' видимых цен: ' +
                list.map(function (m) { return q(m) + ' по ' + fmtPx(m.px, s) + ' ₽'; }).join(', ')) + '">' +
            '<span>Ваша ' + q(list[0]) + (list.length > 1 ? '<em>+' + (list.length - 1) + '</em>' : '') + '</span>' +
            '<b>' + fmtPx(list[0].px, s) + svgI(up ? ICA.up : ICA.down, 11, 2.6) + '</b></button>';
    }
    // доли спроса и предложения по объёму видимых цен — длиной двух полос
    function scnBalTxt(d) {
        var tot = d.askVol + d.bidVol, bp = tot > 0 ? Math.round(d.bidVol / tot * 100) : 50;
        return { bid: bp, ask: 100 - bp };
    }
    // середина: последняя цена крупно, спред мелко (владелец 2026-07-24: «раньше был
    // только спред, непонятно какая цена»)
    function scnMidBandInner(s, d) {
        var last = sxPrice(s);
        return '<b>' + (last > 0 ? fmtPx(last, s) : '—') + ' ₽</b>' +
            '<span title="' + esc(scnSpreadTitle(s, d.sp)) + '">' + scnSpreadTxt(s, d.sp) + '</span>';
    }
    // выбранный путь: «Купить до X ₽ — N лотов ≈ M ₽», уже в заявке. Лежит НАД лентой:
    // раньше плашка вставала сверху и сдвигала все цены под рукой
    function scnSweepBar(s) {
        var sw = scnSweep && scnSweep.uid === s.uid && s.ob ? scnSweepCalc(s, scnSweep.side, scnSweep.px) : null;
        if (!sw || !(sw.lots > 0)) return '';
        var buy = scnSweep.side === 'ask', k = Math.round(sw.lots);
        return '<div class="d-sweep ' + (buy ? 'buy' : 'sell') + '"><span>' + (buy ? 'Купить до ' : 'Продать до ') +
            '<b>' + fmtPx(sw.edge, s) + ' ₽</b><br>' + k.toLocaleString('ru-RU') + ' ' + PF.plural(k, 'лот', 'лота', 'лотов') +
            ' ≈ <b>' + scnMoneyShort(sw.money) + '</b></span>' +
            '<button type="button" onclick="pftScSweepOff()" title="Убрать выбор" aria-label="Убрать выбор">' + svgI(ICP.x, 12, 2.2) + '</button></div>';
    }
    window.pftScSweepOff = function () { scnSweepClear(); };
    // slim — стакан во всю карточку: слово «Стакан» уже в её шапке
    function scnDepthHtml(s, slim, deep) {
        var head = slim ? '' : '<div class="tkt-h dep-hd"><b class="tkt-title">Стакан</b></div>';
        if (!s.ob) return head + '<div class="bts-cnote">Ждём стакан…</div>';
        var d = scnDepthData(s, deep), bal = scnBalTxt(d);
        // пустую сторону неликвида показываем, а не прячем: рыночной цены без неё
        // не бывает, и кнопку заявки гасит scnSubmitBlock
        function side(list, who) {
            return list.length ? list.map(function (l) { return scnDepthRow(l, s); }).join('')
                : '<div class="eg-empty">' + who + ' сейчас нет — спред не определён</div>';
        }
        return head +
            '<div class="d-bal" id="btScnBalBar" title="' + scnBalTitle(bal) + '">' +
                '<i class="d-bal-a" style="width:' + bal.ask + '%"></i><i class="d-bal-b" style="width:' + bal.bid + '%"></i></div>' +
            '<div class="n-pinw" id="btScnPinA">' + scnPinHtml(s, d, true) + '</div>' +
            '<div class="dep-ladder">' + side(d.asks, 'продавцов') +
                '<div class="dep-mid" id="btScnMid">' + scnMidBandInner(s, d) + '</div>' + side(d.bids, 'покупателей') + '</div>' +
            '<div class="n-pinw" id="btScnPinB">' + scnPinHtml(s, d, false) + '</div>' +
            '<div class="dep-tape"><div class="d-sweepw" id="btScnSweep">' + scnSweepBar(s) + '</div>' +
                '<b class="n-th"><span>Лента</span><span>лоты</span></b>' +
                '<div class="d-tape-b">' + scnTkTapeRows(s, scnTapeN(d.asks.length + d.bids.length)) + '</div></div>';
    }
    function scnBalTitle(bal) { return 'спрос ' + bal.bid + ' % · предложение ' + bal.ask + ' %'; }
    // Тик стакана: та же структура — правим ЖИВЫЕ узлы (цены, лоты, ширины полос), а не
    // innerHTML: css-переход ширины даёт стакану «дышать». Сменилось число цен — рисуем
    // заново
    function scnDepthSet(id, s, slim, deep) {
        var el = dq(id);
        if (!el) return;
        var d = s.ob ? scnDepthData(s, deep) : null, list = d ? d.asks.concat(d.bids) : [];
        var sig = [s.uid, slim ? 1 : 0, d ? d.asks.length : -1, d ? d.bids.length : -1].join('|');
        var rows = el.querySelectorAll('.dep-r');
        if (el.__btDSig !== sig || rows.length !== list.length) {
            el.__btDSig = sig;
            el.innerHTML = scnDepthHtml(s, slim, deep);
            scnApplyHov(el, s);
            return;
        }
        if (!d) return;
        list.forEach(function (l, i) {
            var r = rows[i], samePx = r.dataset.px === String(l.px);
            if (r.className !== l.cls) r.className = l.cls;
            if (!samePx) r.dataset.px = l.px;
            if (r.dataset.v !== String(l.lots)) r.dataset.v = l.lots;
            var fill = r.firstChild, pr = fill.nextSibling, my = pr.nextSibling, vol = my.nextSibling;
            var pt = fmtPx(l.px, s), vt = l.lots.toLocaleString('ru-RU'), mt = scnMyTxt(l, s), w = l.w + '%';
            if (pr.textContent !== pt) pr.textContent = pt;
            if (vol.textContent !== vt) vol.textContent = vt;
            if (fill.style.width !== w) fill.style.width = w;
            if (my.textContent !== mt) {
                // на той же цене своих лотов стало меньше — исполнилось: короткая вспышка
                var hit = samePx && r._btMy > 0 && l.my < r._btMy;
                my.textContent = mt;
                if (hit) { void r.offsetWidth; r.classList.add('d-hit'); }
            }
            r._btMy = l.my;
        });
        function put(q, html) {
            var x = el.querySelector(q);
            if (x && x.__btHtml !== html) { x.__btHtml = html; x.innerHTML = html; }
        }
        put('#btScnMid', scnMidBandInner(s, d));
        put('#btScnPinA', scnPinHtml(s, d, true));
        put('#btScnPinB', scnPinHtml(s, d, false));
        put('#btScnSweep', scnSweepBar(s));
        put('.d-tape-b', scnTkTapeRows(s, scnTapeN(list.length)));
        var bal = scnBalTxt(d), bar = el.querySelector('#btScnBalBar');
        if (bar) {
            bar.firstChild.style.width = bal.ask + '%';
            bar.lastChild.style.width = bal.bid + '%';
            bar.title = scnBalTitle(bal);
        }
        scnApplyHov(el, s);   // правка строк выше стёрла подсветку — вернуть и пересчитать
    }
    // СТРОКА ЛЕНТЫ: время · цена · объём со знаком направления
    function scnTkTapeRows(s, lim) {
        var rows = (s.tape || []).slice(0, lim);
        if (!rows.length) return '<div class="bts-cnote">Сделки подтянутся через секунду…</div>';
        var q2n = A().q2n, bk = bondK(s);   // облигации: % → ₽
        return rows.map(function (t) {
            return '<div class="dep-t">' +
                '<span class="tt">' + (t.time ? new Date(t.time).toLocaleTimeString('ru-RU') : '') + '</span>' +
                '<span class="pr">' + fmtPx(q2n(t.price) * bk, s) + '</span>' +
                '<span class="d-vol">' + (t.direction === 'TRADE_DIRECTION_BUY' ? '+' : '−') +
                    (+t.quantity || 0).toLocaleString('ru-RU') + '</span></div>';
        }).join('');
    }
    function scnMoneyShort(v) {
        if (v >= 1e6) return (v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' млн ₽';
        if (v >= 1e3) return Math.round(v / 1e3).toLocaleString('ru-RU') + ' тыс ₽';
        return Math.round(v).toLocaleString('ru-RU') + ' ₽';
    }
    // ---- «сколько денег до этой цены» по наведению (владелец 2026-07-23) ----
    // Навели на уровень — подсвечены все от спреда до него, чип называет сумму
    window.pftScDepthHov = function (ev) {
        var box = dq('btScnTkDepth'), r = ev && ev.target && ev.target.closest ? ev.target.closest('.dep-r') : null;
        if (!box) return;
        if (!r || !box.contains(r)) { window.pftScDepthHovOff(); return; }
        var ask = r.classList.contains('a'), rows = box.querySelectorAll(ask ? '.dep-r.a' : '.dep-r.b');
        var i = Array.prototype.indexOf.call(rows, r), s = S(sxSlot());
        // закреплено по ГЛУБИНЕ (сколько уровней от спреда), а не по цене: цены тикают,
        // «первые N» остаются. Продажи на экране в обратном порядке: у спреда последняя
        scnHov = { uid: s.uid, side: ask ? 'ask' : 'bid', depth: ask ? rows.length - i : i + 1 };
        scnApplyHov(box, s);
    };
    window.pftScDepthHovOff = function () {
        scnHov = null;
        scnApplyHov(dq('btScnTkDepth'), S(sxSlot()));
    };
    function scnApplyHov(box, s) {
        var tip = dq('btScnCumTip');
        if (!box) return;
        box.querySelectorAll('.d-cum').forEach(function (x) { x.classList.remove('d-cum'); });
        var ask = !!scnHov && scnHov.side === 'ask';
        var rows = scnHov && scnHov.uid === s.uid ? Array.prototype.slice.call(box.querySelectorAll(ask ? '.dep-r.a' : '.dep-r.b')) : [];
        if (!rows.length) { if (tip) tip.remove(); return; }
        if (ask) rows.reverse();   // теперь от спреда
        rows = rows.slice(0, scnHov.depth);
        var edge = rows[rows.length - 1], money = 0;
        rows.forEach(function (x) {
            x.classList.add('d-cum');
            money += (+x.dataset.px || 0) * (+x.dataset.v || 0) * lotOf(s);
        });
        if (!tip) {
            tip = document.createElement('div');
            tip.id = 'btScnCumTip'; tip.className = 'd-cumtip';
            box.appendChild(tip);
        }
        tip.textContent = 'до ' + fmtPx(+edge.dataset.px || 0, s) + ' ≈ ' + scnMoneyShort(money);
        tip.style.top = Math.max(2, edge.offsetTop - 25) + 'px';
    }
    // ---- поповер звоночка: подписка на достижение цены ----
    // Хранение — прежний bt_alerts_v1, проверка — в идущем поллере стакана.
    // Доставка в звоночек сайта и пуш — этап уведомлений; пока announce().
    function bellPopHtml(s) {
        var last = sxPrice(s);
        var mine = ALERTS.map(function (a, i) { return { a: a, i: i }; })
            .filter(function (x) { return x.a.uid === s.uid; });
        return '<div class="bellpop" id="btScnBellPop">' +
            '<em>Уведомить о цене</em>' +
            '<div class="bp-in"><input id="btScnBellPx" type="text" inputmode="decimal" autocomplete="off" ' +
                'onkeydown="if(event.key===\'Enter\'){event.preventDefault();pftScBellGo()}" ' +
                'placeholder="' + (last > 0 ? fmtPx(last, s) : '0') + '" aria-label="Цена алерта"><u>₽</u></div>' +
            '<div class="bp-pre">' +
                '<span>' + (last > 0 ? 'сейчас ' + fmtPx(last, s) : 'ждём цену') + '</span>' +
                '<span role="button" tabindex="0" onclick="pftScBellPre(-1)">−1 %</span>' +
                '<span role="button" tabindex="0" onclick="pftScBellPre(-3)">−3 %</span>' +
            '</div>' +
            (mine.length ? '<div class="bp-list">' + mine.map(function (x) {
                return '<div class="bp-row"><span>' + (x.a.dir === 'up' ? 'выше' : 'ниже') + ' <b>' +
                    fmtPx(x.a.px, s) + ' ₽</b></span><u onclick="pftScBellDrop(' + x.i + ')">убрать</u></div>';
            }).join('') + '</div>' : '') +
            '<button type="button" class="bp-cta" onclick="pftScBellGo()">Следить</button>' +
            // с этапа 7 обещание честное: announce кладёт событие в звоночек
            // сайта (msNotify.local) и шлёт пуш при включённом notifyBrowser
            '<span class="bp-note">Придёт пушем и в звоночек сайта. Сработает один раз — алерт гаснет, не спамит.</span>' +
        '</div>';
    }
    function scnBellClose() { if (scnPopIs('btScnBellPop')) scnPopClose(); }
    window.pftScBell = function () {
        var s = S(sxSlot()), btn = dq('btScnBellBtn'), host = document.querySelector('#btScene .bts-hero');
        if (scnPopIs('btScnBellPop')) { scnPopClose(); return; }
        if (!s.meta || !btn || !host) return;
        host.insertAdjacentHTML('beforeend', bellPopHtml(s));
        scnPopOpen(btn, dq('btScnBellPop'));
        var i = dq('btScnBellPx'); if (i) try { i.focus(); } catch (e) {}
    };
    window.pftScBellPre = function (pct) {
        var s = S(sxSlot());
        var last = sxPrice(s);
        if (!(last > 0)) return;
        var i = dq('btScnBellPx');
        if (i) i.value = String(scnSnap(last * (1 + pct / 100), s));
    };
    window.pftScBellDrop = function (i) {
        ALERTS.splice(i, 1);
        saveAlerts();
        scnBellClose();
        scnSet('btScnHead', scnHeadHtml(S(sxSlot())));
    };
    window.pftScBellGo = function () {
        var s = S(sxSlot());
        var last = sxPrice(s);
        var v = +String((dq('btScnBellPx') || {}).value || '').replace(',', '.') || 0;
        if (!(v > 0)) { toast('Укажите цену алерта', true); return; }
        if (!(last > 0)) { toast('Текущая цена ещё не пришла — попробуйте через секунду', true); return; }
        if (Math.abs(v - last) < 1e-9) { toast('Эта цена уже достигнута', true); return; }
        if (ALERTS.length >= ALERT_MAX) { toast('Больше ' + ALERT_MAX + ' алертов терминал не держит', true); return; }
        ALERTS.push({ uid: s.uid, ticker: s.meta.ticker, px: v, dir: v > last ? 'up' : 'down' });
        saveAlerts();
        scnBellClose();
        toast('Алерт поставлен: ' + (v > last ? 'выше ' : 'ниже ') + fmtPx(v, s) + ' ₽');
        scnSet('btScnHead', scnHeadHtml(S(sxSlot())));
    };

    // ---- тип заявки и отступы цены ----
    // ТИП ЗАЯВКИ — ОТДЕЛЬНЫЙ РЯД (мокап overview3, экран 23, п. 1): от него зависит,
    // что вообще показывать, поэтому прятать его сегментом внутри поля цены нельзя
    function scnTypesHtml(n) {
        var s = S(n), k = s.kind === 'stop' ? 'stop' : (s.kind === 'limit' ? 'limit' : 'market');
        // РЯД ТИПОВ = .tk-types мокапа: три <b> в равных долях
        function t(key, lab) {
            return '<b class="' + (k === key ? 'on' : '') + '" role="button" tabindex="0" aria-pressed="' + (k === key) + '" ' +
                'onclick="pftScType(\'' + key + '\')">' + lab + '</b>';
        }
        return t('market', 'По рынку') + t('limit', 'Лимит') + t('stop', 'Стоп');
    }
    // отступы от рынка. У стопа — в сторону срабатывания: продажа ниже рынка,
    // покупка выше
    var SCN_OFF = [-1, -0.5, 0, 0.5], SCN_STOP_OFF = [1, 3, 5];
    function scnOffHtml(n) {
        var s = S(n), last = sxPrice(s);
        if (!(last > 0)) return '';
        var cur = s.kind === 'market' ? 0 : +s.price || 0;
        var list = s.kind !== 'stop' ? SCN_OFF
            : SCN_STOP_OFF.map(function (o) { return s.side === 'sell' ? -o : o; });
        return list.map(function (o) {
            var px = scnSnap(last * (1 + o / 100), s);
            var lab = o === 0 ? 'рынок' : (o > 0 ? '+' : '−') + String(Math.abs(o)).replace('.', ',') + ' %';
            return '<b class="' + (cur > 0 && Math.abs(cur - px) < 1e-9 ? 'on' : '') + '" role="button" tabindex="0" ' +
                'onclick="pftScOff(' + o + ')">' + lab + '</b>';
        }).join('');
    }
    window.pftScType = function (kind) {
        var n = sxSlot(), s = S(n), from = s.kind;
        kind = kind === 'stop' || kind === 'limit' ? kind : 'market';
        if (inRp(s) || from === kind) return;
        var c = scnCalc(n), k = c && c.lots ? c.lots : 0, unit = unitOf(s), last = sxPrice(s);
        s.kind = kind;
        if (kind === 'stop') {
            // срабатывание по умолчанию — 3 % в сторону убытка, дальше продать по
            // рынку; «лимитной» — переключателем в карточке расчёта
            s.stopKind = s.stopKind === 'lim' ? 'lim' : 'sl';
            s.price = last > 0 ? scnPxDef(s, last) : '';
        } else if (kind === 'limit' && (from === 'stop' || !(+s.price > 0))) {
            s.price = last > 0 ? scnPxDef(s, last) : '';   // уровень стопа лимитке не годится
        }
        s.pxSeed = !s.price;
        // объём переживает смену типа: меняется только единица, в которой он назван
        if (unitOf(s) !== unit) scnPutLots(n, k);
        saveSlots();
        scnTicketRedraw(n);
    };
    // короткая дорога для старых вызовов (пустые заявки, отказ биржи): лимит сразу
    // с курсором в поле цены
    window.pftScKind = function (toLim) {
        window.pftScType(toLim ? 'limit' : 'market');
        var i = toLim && dq('btScnLimIn');
        if (i) try { i.focus(); i.select(); } catch (e) {}
    };
    // «Затем продать: по рынку ⇄ лимитной». Лимитная встанет по цене срабатывания
    window.pftScStopKind = function () {
        var n = sxSlot(), s = S(n);
        s.stopKind = s.stopKind === 'lim' ? 'sl' : 'lim';
        saveSlots();
        scnTicketRedraw(n);
    };

    // ================= СТУПЕНЬ «КОНТРОЛЬ» (экран 06) =================
    // Максимальная насыщенность — и всё ещё сцена, не сетка: панели плавают
    // на холсте с воздухом между ними. Сплит на две бумаги, стакан в одной
    // плоскости с главным графиком, лента — рядом со вторым, док
    // Заявки/Позиции/История/Алерты, экраны-вкладки в строке среды.
    // цвет монограммы — детерминированный от тикера (панели сплита — списки,
    // цветные метки живут именно там)
    var SCN_HUES = ['#1d9a55', '#b3452e', '#3b6fd4', '#8b5cf6', '#b98207', '#0891b2'];
    function scnHue(tk) {
        var h = 0, str = String(tk || '');
        for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 997;
        return SCN_HUES[h % SCN_HUES.length];
    }
    // ================= НИЖНИЙ ЭТАЖ: СПИСКИ И «СЧЁТ» =================
    // Стоят под графиком рядом и одной высоты (владелец 2026-12-28: «при открытом счёте
    // он должен быть вместе с блоком, под графиком»). Заявке со стаканом остаётся вся
    // высота экрана, кнопка «Купить» не сдвигается, что бы внизу ни открыли. Открывают
    // этаж кнопки нижней полосы и щелчок по плашке заявки на графике.
    var DOCK_TABS = [['orders', 'Заявки'], ['pos', 'Позиции'], ['hist', 'История'], ['alerts', 'Алерты']];
    var dockTab = 'orders';
    window.pftScDeck = function (k) {
        var la = stageObj().layers;
        // повторное нажатие закрывает этаж целиком: «Счёт» один под графиком не стоит
        if (la.deck && (!k || dockTab === k)) la.deck = la.acct = 0;
        else { la.deck = 1; if (k) dockTab = k; }
        scnLowSet();
    };
    window.pftScAcct = function () {
        var la = stageObj().layers;
        la.acct = la.acct ? 0 : 1;
        if (la.acct) la.deck = 1;
        scnLowSet();
    };
    // «показать»: открытую вкладку не закрывает. id — чью строку подсветить
    window.pftScDeckShow = function (k, id) {
        if (!stageObj().layers.deck || dockTab !== k) window.pftScDeck(k);
        dockHit = id ? { id: id, at: Date.now() } : null;
        var row = dockFlash();
        if (row) try { row.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    };
    // Подсветка живёт 1,6 с, а список за это время могут перерисовать котировки: помним,
    // чья строка и с какого мига, и продолжаем с того же места
    var dockHit = null;
    function dockFlash() {
        var box = dq('btScnDkB'), ago = dockHit ? Date.now() - dockHit.at : 1600, hit = null;
        if (!box || ago >= 1600) return null;
        Array.prototype.forEach.call(box.querySelectorAll('tr[data-id]'), function (r) {
            var on = r.getAttribute('data-id') === dockHit.id;
            if (on) hit = r;
            if (on && !r.classList.contains('fl')) r.style.setProperty('--ago', -ago + 'ms');
            r.classList.toggle('fl', on);
        });
        return hit;
    }
    window.pftScDockTab = function (k) {
        dockTab = k;
        if (k === 'hist') loadHist();   // тяжёлый метод — только по требованию
        scnDockPaint();
        scnSet('btScnPos', scnPosInner());   // кнопка нижней полосы ходит за вкладкой
    };
    window.pftScAlertDrop = function (i) {
        ALERTS.splice(i, 1);
        saveAlerts();
        sxTick();
        scnDockPaint();
    };
    function scnLowSet() {
        var la = stageObj().layers, sc = dq('btScene');
        saveStageRaw(stageObj());
        if (la.deck && dockTab === 'hist') loadHist();
        if (sc) { sc.dataset.deck = la.deck ? '1' : '0'; sc.dataset.acct = la.acct ? '1' : '0'; }
        scnDockPaint();
        scnSet('btScnAcct', scnAcctHtml());
        scnSet('btScnPos', scnPosInner());
        scnKResizeSoon();   // графику досталась другая высота
    }
    // Вкладки и список обновляются порознь: прокрутка и фокус переживают любые котировки
    function scnDockPaint() {
        if (!sceneLive()) return;
        var b = dq('btScnDkB');
        if (!stageObj().layers.deck || !b) { scnSet('btScnDock', scnDockHtml()); return; }
        Array.prototype.forEach.call(dq('btScnDkT').querySelectorAll('[role="tab"]'), function (t) {
            var k = t.getAttribute('data-k'), on = k === dockTab, em = t.querySelector('em'), n = dockCount(k);
            t.classList.toggle('on', on);
            t.setAttribute('aria-selected', String(on));
            if (em.textContent !== String(n || '')) em.textContent = n || '';
        });
        if (b.getAttribute('data-k') !== dockTab) { b.setAttribute('data-k', dockTab); b.scrollTop = 0; }
        scnSet('btScnDkB', dockBodyHtml());
        dockFlash();
    }
    function dockCount(k) {
        return k === 'orders' ? T.orders.length + T.stops.length : k === 'pos' ? (T.port.list || []).length
            : k === 'alerts' ? ALERTS.length : 0;
    }
    function scnDockHtml() {
        if (!stageObj().layers.deck) return '';
        return '<div class="dock-tabs"><span role="tablist" id="btScnDkT" aria-label="Списки терминала">' + DOCK_TABS.map(function (t) {
                return '<button type="button" role="tab" data-k="' + t[0] + '" aria-controls="btScnDkB" class="' + (t[0] === dockTab ? 'on' : '') + '" ' +
                    'aria-selected="' + (t[0] === dockTab) + '" onclick="pftScDockTab(\'' + t[0] + '\')">' + t[1] +
                    '<em>' + (dockCount(t[0]) || '') + '</em></button>';
            }).join('') + '</span>' +
            '<button type="button" class="keys" onclick="pftFsKeys()">? клавиши</button>' +
            '<button type="button" class="shev" onclick="pftScDeck()" aria-label="Свернуть списки">' + svgI(ICP.down, 14, 2) + '</button></div>' +
            '<div class="dk-body" id="btScnDkB" role="tabpanel" tabindex="0" data-k="' + dockTab + '">' + dockBodyHtml() + '</div>';
    }
    function dockBodyHtml() {
        return dockTab === 'orders' ? dockOrders() : dockTab === 'pos' ? dockPos() : dockTab === 'hist' ? dockHist() : dockAlerts();
    }
    // ТАБЛИЦЫ. Настоящий <table>: столбцы шапки и строк совпадают сами, числа стоят по
    // правому краю знак ₽ под знаком ₽, а на узком экране столбец сжимается до своего
    // содержимого, но не обрезается (владелец 2026-12-28: «цены не выровнены по значку ₽»).
    // heads: [подпись, 'n' у числовых]
    function dkTable(kind, heads, rows) {
        return '<table class="dk-t dk-' + kind + '"><thead><tr>' + heads.map(function (h) {
            return '<th scope="col"' + (h[1] ? ' class="' + h[1] + '"' : '') + '>' + h[0] + '</th>';
        }).join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
    }
    // пусто, загрузка, отказ: слово и, если есть что сделать, кнопка
    function dkNote(txt, act, fn) {
        return '<div class="dk-empty"><p>' + txt + '</p>' +
            (act ? '<button type="button" onclick="' + fn + '">' + act + '</button>' : '') + '</div>';
    }
    function dkTk(uid, tk) { return '<b>' + esc(tk || (instrMem[uid] || {}).ticker || '—') + '</b>'; }
    // шаг цены знаем не у каждой бумаги портфеля: дешёвую без паспорта не превращаем в «0,02»
    function dkPx(px, uid) {
        var m = instrMem[uid];
        return (m || !(px < 1) ? fmtPx(px, { meta: m || null })
            : px.toLocaleString('ru-RU', { maximumSignificantDigits: 4 })) + ' ₽';
    }
    function dkSide(buy) { return '<td class="' + (buy ? 'g' : 'r') + '">' + (buy ? 'Покупка' : 'Продажа') + '</td>'; }
    // o: {id, uid, buy, kind, px, req, done, stop, off}. Количество — ОСТАТОК в штуках:
    // сколько ещё может купиться; исполненное рядом, «30 из 100»
    function dkOrder(o) {
        var ins = instrMem[o.uid];
        function q(l) { return ins ? (l * (ins.lot || 1)).toLocaleString('ru-RU') : '…'; }
        return '<tr data-id="' + esc(o.id) + '"><td>' + dkTk(o.uid) + '</td>' + dkSide(o.buy) +
            '<td>' + o.kind + '</td><td class="n"><b>' + (o.px > 0 ? dkPx(o.px, o.uid) : '—') + '</b></td>' +
            '<td class="n"><b>' + q(o.req - o.done) + '</b></td>' +
            '<td class="o">' + (o.stop ? 'ждёт цены' : q(o.done) + ' из ' + q(o.req)) + '</td>' +
            '<td><span class="dk-st' + (o.done > 0 ? ' part' : '') + '">' + (o.done > 0 ? 'Частично' : 'Активна') + '</span></td>' +
            '<td class="n"><button type="button" class="dk-x" onclick="' + o.off + '">Отменить</button></td></tr>';
    }
    function dockOrders() {
        // после смены счёта «заявок нет» до первого ответа было бы неправдой
        if (!T.ordTs) return dkNote(T.ordErr ? 'Брокер не ответил. Через несколько секунд спросим ещё раз.' : 'Загружаем заявки…');
        var rows = T.orders.map(function (o) {
            var lim = o.orderType === 'ORDER_TYPE_LIMIT';
            return dkOrder({
                id: o.orderId, uid: o.instrumentUid, buy: o.direction === 'ORDER_DIRECTION_BUY',
                kind: lim ? 'Лимит' : 'По рынку', px: lim ? ordPx(o, metaSlot(o.instrumentUid)) : 0,
                req: +o.lotsRequested || 0, done: +o.lotsExecuted || 0,
                // частично исполненную снимает свой диалог (разбивка и выбор)
                off: 'pftScCancelPart(\'' + jsArg(o.orderId) + '\')'
            });
        }).concat(T.stops.map(function (o) {
            var t = String(o.stopOrderType || '');
            return dkOrder({
                id: o.stopOrderId, uid: o.instrumentUid, buy: o.direction === 'STOP_ORDER_DIRECTION_BUY',
                kind: /TAKE_PROFIT/.test(t) ? 'Тейк' : /STOP_LIMIT/.test(t) ? 'Стоп-лимит' : 'Стоп',
                px: A().q2n(o.stopPrice) * bondKUid(o.instrumentUid),   // облигации: проценты в рубли
                req: +o.lotsRequested || 0, done: 0, stop: 1,
                off: 'pftCancelStop(\'' + jsArg(o.stopOrderId) + '\')'
            });
        }));
        if (!rows.length) return dkNote('Активных заявок нет. Поставите лимитную — она появится здесь и в стакане.', 'Поставить лимитную', 'pftScDockLim()');
        return dkTable('ord', [['Бумага'], ['Сторона'], ['Тип'], ['Цена', 'n'], ['Кол-во', 'n'], ['Исполнено', 'o'], ['Статус'], ['<span class="n-sr">Действие</span>']], rows);
    }
    function dockPos() {
        var list = T.port.list || [];
        if (!T.port.ts) return dkNote(T.port.err ? 'Брокер не ответил. Через несколько секунд спросим ещё раз.' : 'Загружаем позиции…');
        if (!list.length) return dkNote('Позиций нет. Купленное появится здесь.', 'К покупке', 'pftScDockBuy()');
        return dkTable('pos', [['Бумага'], ['Кол-во', 'n'], ['Средняя', 'n'], ['Текущая', 'n'], ['Прибыль', 'n'], ['Доходность', 'n'], ['<span class="n-sr">Действие</span>', 'go']],
            list.map(function (p) {
                // процент — от тех же денег, что в «Прибыли»: знаки не разойдутся
                var pct = p.avg > 0 && p.qty ? p.pnl / (p.avg * Math.abs(p.qty)) * 100 : null;
                var c = Math.abs(p.pnl) < 0.005 ? '' : p.pnl > 0 ? ' g' : ' r';
                // нажимают всю строку, клавиатуре достаётся кнопка-тикер
                return '<tr class="dk-hit" onclick="pftScChip(\'' + jsArg(p.uid) + '\')">' +
                    '<td><button type="button" class="dk-tk" title="Открыть бумагу на графике">' + dkTk(p.uid, p.ticker) + '</button></td>' +
                    '<td class="n">' + p.qty.toLocaleString('ru-RU') + '</td>' +
                    '<td class="n"><b>' + dkPx(p.avg, p.uid) + '</b></td><td class="n"><b>' + dkPx(p.last, p.uid) + '</b></td>' +
                    '<td class="n' + c + '">' + fmtSgn(p.pnl) + '</td>' +
                    '<td class="n' + c + '">' + (pct == null ? '—' : fmtSgnPct(pct, 2)) + '</td>' +
                    '<td class="n go"><span class="dk-go">на график' + svgI(ICP.go, 13, 2) + '</span></td></tr>';
            }));
    }
    function dockHist() {
        if (T.histErr) return dkNote(esc(T.histErr), 'Повторить', 'pftHistReload()');
        if (!T.histTs) return dkNote('Загружаем историю…');
        if (!T.hist.length) return dkNote('За последний месяц исполненных сделок нет.');
        var today = new Date().toDateString();
        return dkTable('hist', [['Когда'], ['Бумага'], ['Сделка'], ['Кол-во', 'n'], ['Цена', 'n'], ['Сумма', 'n']], T.hist.map(function (r) {
            var d = new Date(r.ts);
            return '<tr><td>' + (d.toDateString() === today ? 'сегодня' : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '')) + ', ' +
                d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) + '</td>' +
                '<td>' + dkTk(r.key, r.ticker) + '</td>' + dkSide(r.buy) +
                '<td class="n">' + r.qty.toLocaleString('ru-RU') + '</td>' +
                '<td class="n"><b>' + dkPx(r.price, r.key) + '</b></td>' +
                '<td class="n"' + (r.fee > 0 ? ' title="Комиссия ' + fmtKop(r.fee) + '"' : '') + '>' + fmtKop(r.sum) + '</td></tr>';
        }));
    }
    function dockAlerts() {
        if (!ALERTS.length) return dkNote('Алертов нет. Колокольчик в шапке бумаги следит за ценой.', 'Поставить алерт', 'event.stopPropagation(); pftScBell()');
        return dkTable('al', [['Бумага'], ['Сообщить, когда'], ['Сейчас', 'n'], ['Осталось', 'n'], ['<span class="n-sr">Действие</span>']], ALERTS.map(function (a, i) {
            var now = a.uid === S(sxSlot()).uid ? sxPrice(S(sxSlot())) : (fvP[a.uid] || {}).px || 0, d = now > 0 ? Math.abs(a.px / now - 1) * 100 : null;
            return '<tr><td>' + dkTk(a.uid, a.ticker) + '</td><td title="Сработает один раз">цена ' + (a.dir === 'up' ? 'поднимется до ' : 'опустится до ') + '<b>' + dkPx(a.px, a.uid) + '</b></td>' +
                '<td class="n">' + (now > 0 ? dkPx(now, a.uid) : '…') + '</td>' +
                '<td class="n' + (d !== null && d < 0.5 ? ' nr' : '') + '">' + (d === null ? '…' : fmtN(d, 1) + ' %') + '</td>' +
                '<td class="n"><button type="button" class="dk-x" onclick="pftScAlertDrop(' + i + ')">Убрать</button></td></tr>';
        }));
    }
    // из пустого списка — сразу к делу: лимитная заявка или поле суммы
    window.pftScDockLim = function () {
        fvShut();
        if (scnTktView() === 'depth') window.pftScTkt('deal');
        window.pftScKind(1);   // переключит на лимит и сфокусирует поле цены
    };
    window.pftScDockBuy = function () {
        fvShut();
        if (scnTktView() === 'depth') window.pftScTkt('deal');
        var i = dq('btSxSum'); if (i) try { i.focus(); } catch (e) {}
    };

    // ---- «Счёт»: деньги выбранного счёта, справа от списка ----
    function acctBlocked() {
        var sum = 0;
        T.orders.forEach(function (o) {
            if (o.direction !== 'ORDER_DIRECTION_BUY') return;
            var left = Math.max(0, (+o.lotsRequested || 0) - (+o.lotsExecuted || 0));
            var lot = (instrMem[o.instrumentUid] || {}).lot || 1;
            var px = ordPx(o, metaSlot(o.instrumentUid));
            if (px > 0 && left > 0) sum += px * left * lot;
        });
        return sum;
    }
    // Цена закрытия в рублях. У облигаций биржа отдаёт её в процентах от номинала, а
    // «текущая» приходит в рублях: без перевода дневной итог был бы выдуман. Нет паспорта
    // с номиналом — нет и ответа (0)
    function closeOf(p) {
        var cl = (T.closes || {})[p.uid];
        if (!(cl > 0)) return 0;
        return !p.bond ? cl : instrMem[p.uid] ? cl * bondKUid(p.uid) : 0;
    }
    function acctDayPnl() {
        var sum = 0, have = false, wait = false;
        (T.port.list || []).forEach(function (p) {
            var cl = closeOf(p);
            if (p.bond && !instrMem[p.uid]) wait = true;
            if (!(cl > 0) || !(p.last > 0)) return;
            sum += (p.last - cl) * p.qty;
            have = true;
        });
        return have && !wait ? sum : null;
    }
    function scnAcctHtml() {
        if (!stageObj().layers.acct) return '';
        var m = acctNow(), day = acctDayPnl(), c = conn() || {};
        function rub(v) { return v != null ? fmtRub(v) : '—'; }
        function row(lab, v, cls) { return '<div class="ac-r' + (cls || '') + '"><span>' + lab + '</span><b>' + v + '</b></div>'; }
        // строк всегда пять: карточка одной высоты со списком и не прыгает
        return '<div class="ac-h"><b>Счёт</b><em>' + esc(accShort({ name: c.accountName, id: c.accountId })) + '</em>' +
            '<button type="button" class="shev" onclick="pftScAcct()" aria-label="Свернуть счёт">' + svgI(ICP.down, 14, 2) + '</button></div>' +
            row('Свободные деньги', rub(m.free)) +
            row('Ждут в заявках', T.ordTs ? fmtRub(acctBlocked()) : '—') +
            row('Портфель', rub(m.val)) +
            row('Итог дня', day == null ? '—' : (day >= 0.5 ? '+' : '') + fmtRub(day), day == null || Math.abs(day) < 0.5 ? '' : day > 0 ? ' g' : ' r') +
            row('Всего средств', rub(m.total), ' sum');
    }

    // ---- экраны trading:N — вкладки в строке среды (механика раунда 1) ----
    var SCN_SCREENS_MAX = 8;
    function scnScreensHtml() {
        var tabs = PF.pfxTradeTabs ? PF.pfxTradeTabs() : ['trading'];
        var cur = PF.pfxTab;
        var html = tabs.map(function (t) {
            var name = (PF.pfxTradeName && PF.pfxTradeName(t)) || 'Основной';
            var on = t === cur;
            // переименование — двойным кликом, но только на АКТИВНОЙ вкладке:
            // клик по чужой переключает экран с полной перерисовкой, и второй
            // клик двойного пришёлся бы в мёртвый узел (владелец 2026-07-23).
            // Перетаскивание — механика pfxReorderTrade полосы раунда 1; ✕ на
            // ховере удаляет ЛЮБОЙ экран, включая первый (владелец 2026-07-31) —
            // ✕ нет только у последнего оставшегося
            var x = tabs.length > 1
                ? '<i class="sct-x" role="button" tabindex="0" aria-label="Удалить экран" ' +
                  'onclick="pftScScreenDel(event,\'' + jsArg(t) + '\')">' + svgI(ICP.x, 10, 2.6) + '</i>'
                : '';
            // ВКЛАДКА МОКАПА — сам <b> в .sc-tabs (был <span> с <b> внутри:
            // правило мокапа .sc-tabs b попадало во вложенную подпись, и вкладка
            // оставалась строчной, без своих отступов и радиуса)
            return '<b class="sct' + (on ? ' on' : '') + '" role="tab" tabindex="0" draggable="true" ' +
                'aria-selected="' + on + '" onclick="pftScScreenGo(\'' + jsArg(t) + '\')" ' +
                'ondragstart="pftScScreenDrag(event,\'' + jsArg(t) + '\')" ' +
                'ondragover="event.preventDefault()" ' +
                'ondrop="pftScScreenDrop(event,\'' + jsArg(t) + '\')"' +
                (on ? ' ondblclick="pftScScreenRen(event,\'' + jsArg(t) + '\')" title="Двойной клик — переименовать экран"' : '') +
                '><span class="sct-l">' + esc(name) + '</span>' + x + '</b>';
        }).join('');
        if (tabs.length < SCN_SCREENS_MAX) {
            html += '<b class="sct add" role="button" tabindex="0" onclick="pftScScreenAdd()" ' +
                'title="Новый экран со своими бумагами" aria-label="Новый экран">' + svgI(ICP.plus, 12, 2) + '</b>';
        }
        return html;
    }
    window.pftScScreenGo = function (t) {
        if (window.pfxGoTab) window.pfxGoTab(t);
    };
    // ход «завести экран» — как в полосе раунда 1: сид собирает раскладку по
    // свободной бумаге (dashCfgFor на незнакомом ключе), потом переход и
    // сохранение — экран переживает перезагрузку и уезжает в облако
    window.pftScScreenAdd = function () {
        var tabs = PF.pfxTradeTabs ? PF.pfxTradeTabs() : ['trading'];
        if (tabs.length >= SCN_SCREENS_MAX) {
            toast('Экранов уже ' + SCN_SCREENS_MAX + ' — удалите ненужный', true);
            return;
        }
        var used = tabs.map(function (t) { return PF.pfxTradeNo ? PF.pfxTradeNo(t) : 1; });
        for (var i = 2; i <= SCN_SCREENS_MAX; i++) {
            if (used.indexOf(i) >= 0) continue;
            var key = 'trading:' + i;
            try { PF.dashCfgFor(key); } catch (e) {}
            if (window.pfxGoTab) window.pfxGoTab(key);
            if (PF.saveDashCfg) PF.saveDashCfg();
            toast('Новый экран — найдите бумагу через ⌘K');
            return;
        }
    };
    // инлайн-переименование активного экрана (владелец 2026-07-23): вкладка
    // на время ввода становится полем, Enter/уход сохраняет, Esc отменяет.
    // Имя живёт в конфиге раскладки и едет в облако (PF.pfxRenameTrade)
    window.pftScScreenRen = function (ev, t) {
        if (ev && ev.preventDefault) { ev.preventDefault(); ev.stopPropagation(); }
        var tab = ev && ev.target && ev.target.closest ? ev.target.closest('.sct') : null;
        if (!tab || tab.querySelector('input')) return;
        var was = (PF.pfxTradeName && PF.pfxTradeName(t)) || '';
        tab.classList.add('ren');
        tab.innerHTML = '<input maxlength="40" value="' + esc(was) + '" aria-label="Имя экрана">';
        var inp = tab.querySelector('input');
        inp.focus(); inp.select();
        var did = false;
        function done(save) {
            if (did) return; did = true;
            if (save && PF.pfxRenameTrade) PF.pfxRenameTrade(t, inp.value);
            // мимо кэша scnSet: innerHTML вкладки правился руками, кэш врёт
            var el = dq('btScnScr');
            if (el) { el.__btHtml = null; el.innerHTML = scnScreensHtml(); }
        }
        // стоп всплытию: пока имя набирается, клавиши сцены (⌘K и др.) молчат
        inp.addEventListener('keydown', function (e) {
            e.stopPropagation();
            if (e.key === 'Enter') done(true);
            else if (e.key === 'Escape') done(false);
        });
        inp.addEventListener('blur', function () { done(true); });
    };
    // тот же ввод из меню «⋯» — для тех, кто не догадается о двойном клике
    window.pftScScreenRenCur = function () {
        var el = document.querySelector('#btScnScr .sct.on');
        if (!el) return;
        window.pftScScreenRen({ target: el }, PF.pfxTab);
    };
    // перестановка вкладок — жест drag поверх механики pfxReorderTrade
    // (владелец 2026-07-23): порядок общий с полосой раунда 1 (pf_trade_order_v1)
    var scnScrDrag = '';
    window.pftScScreenDrag = function (ev, t) {
        scnScrDrag = t;
        try { ev.dataTransfer.setData('text/plain', t); ev.dataTransfer.effectAllowed = 'move'; } catch (e) {}
    };
    window.pftScScreenDrop = function (ev, t) {
        if (ev) ev.preventDefault();
        var d = scnScrDrag; scnScrDrag = '';
        if (!d || d === t || !PF.pfxReorderTrade) return;
        if (PF.pfxReorderTrade(d, t)) {
            var el = dq('btScnScr');
            if (el) { el.__btHtml = null; el.innerHTML = scnScreensHtml(); }
        }
    };
    // удаление экрана — в два клика (владелец 2026-07-23): первый клик по ✕
    // взводит «удалить?», второй в течение 3 секунд удаляет раскладку экрана
    // (pfxDropTabCfg). Первый экран не удаляется — он и есть «Торговля»
    window.pftScScreenDel = function (ev, t) {
        if (ev) ev.stopPropagation();
        var x = ev && ev.target && ev.target.closest ? ev.target.closest('.sct-x') : null;
        // удалять можно ЛЮБОЙ экран, включая первый (владелец 2026-07-31) —
        // не удаляется только последний оставшийся (✕ на нём и не рисуется)
        var tabs = PF.pfxTradeTabs ? PF.pfxTradeTabs() : ['trading'];
        if (!x || tabs.length < 2) return;
        if (!x.classList.contains('arm')) {
            x.classList.add('arm');
            x.textContent = 'удалить?';
            setTimeout(function () {
                if (x.isConnected) { x.classList.remove('arm'); x.innerHTML = svgI(ICP.x, 10, 2.6); }
            }, 3000);
            return;
        }
        var wasCur = PF.pfxTab === t;
        // базовый 'trading' модель всегда возрождает — его «удаление» = флаг
        // скрытия (pfxTradeBaseHide); настоящие trading:N сносятся конфигом
        if (t === 'trading') { if (PF.pfxTradeBaseHide) PF.pfxTradeBaseHide(true); }
        else if (PF.pfxDropTabCfg) PF.pfxDropTabCfg(t);
        toast('Экран удалён — бумаги остались в слотах');
        var left = PF.pfxTradeTabs ? PF.pfxTradeTabs() : ['trading'];
        if (wasCur && window.pfxGoTab) window.pfxGoTab(left[0] || 'trading');
        else {
            var el = dq('btScnScr');
            if (el) { el.__btHtml = null; el.innerHTML = scnScreensHtml(); }
        }
    };

    // ---- сцена целиком ----
    // пустая сцена: токен есть, бумага ещё не выбрана (онбординг этапа «край
    // сцены» доскажет остальное — пока одно действие, как решено мокапом 11)
    // онбординг первого входа (экран 11): токен есть, бумаги нет. Полоса
    // позиций у новичка и так пуста (scnPosInner молчит) — приглашение одно
    function scnHelloHtml() {
        return '<div class="bts-hello">' +
            '<h3>Одна бумага — в центре сцены</h3>' +
            '<p>Найдите её по названию или тикеру: цена встанет крупно, график займёт весь холст. ' +
            'Остальное появится по мере опыта.</p>' +
            // ниже кнопки — ничего: приглашение заканчивается действием
            // (владелец 2026-07-23, шпаргалка из трёх строк удалена)
            '<button type="button" onclick="pftFsSearch()">' + IC_LENS + '<span>Найти первую бумагу</span><kbd>⌘K</kbd></button>' +
            '<button type="button" onclick="pftScWl()">' + IC_STAR + '<span>Выбрать из избранного</span><kbd>F</kbd></button>' +
        '</div>';
    }
    // ФОНОВЫЙ рендер «Портфелей» (пришли котировки избранного, новости, выплаты) сцену
    // не пересобирает: свои числа она обновляет сама, тактом sxTick. Полная замена
    // разметки раз в несколько секунд закрывала открытое меню, уносила фокус из поля
    // цены и сбрасывала вид графика (владелец 2026-12-28). Пересобрать всё же надо, если
    // сменился счёт или бумага только что загрузилась
    var sceneFor = '';
    function sceneKey() {
        var c = conn();
        return c ? [c.accountId, c.sandbox ? 1 : 0, c.scope].join('|') : '';
    }
    PF.pftSceneStays = function () {
        return sceneLive() && tradeReady() && sceneFor === sceneKey() &&
            !!S(sxSlot()).meta === !!dq('btScnTicket');
    };
    PF.pftSceneHtml = function () {
        loadSlots();
        sceneFor = sceneKey();
        var st = stageObj();
        var n = sxSlot(), s = S(n);
        var tktVw = RP ? 'deal' : scnTktView();
        // РАСКЛАДКА: сцена — ПОТОК, а не слои друг на друге. Верхняя строка · тело (график |
        // стакан с заявкой) · нижняя полоса. Списки и «Счёт» открываются
        // этажом под графиком и поджимают только его; колонка стакана и заявки держит
        // полную высоту тела, кнопка сделки не сдвигается
        // избранное занимает место заявки в той же колонке (владелец 2026-12-29)
        var body = s.meta
            ? '<div class="bts-body">' +
                  '<div class="bts-main">' +
                      scnHeroHtml(n, s) +
                      // реплей: на месте ростка — планка плёнки
                      (RP ? '<div class="rp-bar" id="btScnRp">' + rpBarHtml() + '</div>'
                          : '<div class="n-low"><div class="dock" id="btScnDock">' + scnDockHtml() + '</div>' +
                            '<div class="acct" id="btScnAcct">' + scnAcctHtml() + '</div></div>') +
                  '</div>' +
                  '<div class="tkt-col">' +
                      '<aside class="tkt' + (tktVw === 'split' ? ' tkt-x2' : '') + '" id="btScnTicket">' +
                          scnTicketHtml(n) + '</aside>' +
                  '</div>' +
              '</div>'
            : '<div class="bts-body">' +
                  scnHelloHtml() +
                  // бумаги ещё нет — её можно выбрать и из избранного
                  (fvOn() ? '<div class="tkt-col"><aside class="tkt"><div class="tkt-sub tkt-sub-deal">' +
                      '<div class="tkt-h"><b class="tkt-title">Избранное</b>' + fvBtnHtml() + '</div>' + fvShellHtml() + '</div></aside></div>' : '') +
              '</div>';
        // реплей: полосы позиций нет (живой брокер спит), вместо ростка планка плёнки,
        // «Счёт» закрыт — его данные из настоящего, не из прошлого
        return '<div class="bts' + (sceneNight() ? ' night' : '') + '" id="btScene" data-stage="start" ' +
            'data-tkt="' + tktVw + '" data-deck="' + (!RP && st.layers.deck ? 1 : 0) + '" ' +
            'data-acct="' + (!RP && st.layers.acct ? 1 : 0) + '">' +
            envRowHtml() +
            body +
            (RP
                ? '<div class="rp-donew" id="btScnRpDone">' + rpOverHtml() + '</div>'
                : '<div class="pos-strip" id="btScnPos">' + scnPosInner() + '</div>') +
        '</div>';
    };

    // ---- точечные перерисовки сцены ----
    // Клик — это mousedown И mouseup по ОДНОМУ узлу. Перерисовка innerHTML
    // между ними клик съедает: узел под пальцем умирает, mouseup приходит в
    // новый, события click не будет. На быстрых скоростях реплея сцена
    // перерисовывалась каждые 32–80 мс, и кнопки «пауза», «×20» и «Купить»
    // просто переставали нажиматься (владелец 2026-07-29). Пока палец нажат,
    // перерисовку узла под ним откладываем до отпускания.
    var scnHoldEl = null, scnHoldAt = 0, scnHoldQ = null;
    function scnHoldFlush() {
        scnHoldEl = null;
        var q = scnHoldQ; scnHoldQ = null;
        if (q) Object.keys(q).forEach(function (id) { scnSet(id, q[id]); });
    }
    document.addEventListener('pointerdown', function (e) {
        scnHoldEl = (e.target && e.target.nodeType === 1) ? e.target : null;
        scnHoldAt = Date.now();
    }, true);
    // отпускание — через таймаут: click рассылается ТЕМ ЖЕ тактом, что mouseup,
    // и досрочная пересборка снова убила бы его
    function scnHoldUp() { setTimeout(scnHoldFlush, 0); }
    document.addEventListener('pointerup', scnHoldUp, true);
    document.addEventListener('pointercancel', scnHoldUp, true);
    function scnSet(id, html) {
        var el = dq(id);
        if (!el || el.__btHtml === html) return;
        // страховка от залипшего hold (палец отпустили вне окна — pointerup не пришёл)
        if (scnHoldEl && (!scnHoldEl.isConnected || Date.now() - scnHoldAt > 2000)) scnHoldEl = null;
        if (scnHoldEl && el.contains(scnHoldEl)) {
            if (!scnHoldQ) scnHoldQ = {};
            scnHoldQ[id] = html;
            return;
        }
        // фокус клавиатуры стоит на кнопке внутри узла — вернём его на то же место
        var act = document.activeElement, at = -1, sel = 'button, [tabindex]';
        if (act && act !== el && act.tagName !== 'INPUT' && el.contains(act)) at = Array.prototype.indexOf.call(el.querySelectorAll(sel), act);
        el.__btHtml = html; el.innerHTML = html;
        if (at >= 0 && (act = el.querySelectorAll(sel)[at])) try { act.focus({ preventScroll: true }); } catch (e) {}
    }
    // тик данных: цена, факты, график, тикет и чипы — точечно, поле ввода не трогаем
    function sxTick() {
        if (!sceneLive()) return;
        var n = sxSlot(), s = S(n);
        // бумагу сцены сменили под живым реплеем — плёнка честно выключается.
        // ВМЕСТЕ СО СЦЕНОЙ: без пересборки на экране оставался хром реплея над
        // мёртвым RP=null, и «Реплей» уже некуда было нажимать (владелец 2026-07-29)
        if (RP && s.uid !== RP.uid) {
            rpHalt();
            if (PF.renderNoAnim) PF.renderNoAnim();
            return;
        }
        if (s.meta) {
            scnTicketBits();
            scnSet('btScnPrice', scnPriceHtml(s));
            // график живёт своим холстом (движок), innerHTML его убил бы
            if (RP) scnSet('btScnChart', rpChartHtml(s));
            else { scnKMount(); scnKNow(s); scnKLv(); scnKFills(); }
            scnDepthRepaint();
            scnDockPaint();
            scnSet('btScnAcct', scnAcctHtml());
        }
        accPaint();
        scnSet('btScnPos', scnPosInner());
        scnSet('btScnAcctW', scnAcctBtnHtml());
        if (fvOn()) fvPaint(); else fvFetch();   // без избранного цены нужны лишь списку алертов
    }
    // баннер обрыва (экран 11): честно называем возраст данных на экране.
    // Уже отправленные заявки живут на бирже и от нашей связи не зависят.
    function scnStaleInner(n) {
        var l = linkState(S(n));
        if (l.state !== 'stale') return '';
        // тот же .wn мокапа, что у спред-гварда — одна идиома предупреждений
        return '<div class="wn info" title="Уже отправленные заявки живут на бирже и не зависят ' +
            'от вашей связи — их статус обновится при восстановлении. Ничего не отменяется молча.">' +
            '<span class="ic">' + IC_KINFO + '</span>' +
            '<span><b>Данные не свежие:</b> цены ' + ageTxt(l.ageMs) + ' назад</span></div>';
    }
    // Тик заявки: правим числа, а поля ввода НИКОГДА не пересобираем — каретка и
    // фокус переживают любые котировки
    function scnTicketBits() {
        if (!sceneLive()) return;
        var n = sxSlot(), s = S(n);
        if (!s.meta) return;
        if (scnCf) {
            if (scnCfOn(n)) { scnCheckBits(n); return; }
            // бумагу, цену или тип сменили из-под проверки (стакан, график, поиск):
            // проверять уже нечего — возвращаемся к заявке
            scnCf = null;
            scnTicketRedraw(n);
            return;
        }
        if (!dq('btSxSum')) return;   // стакан во всю карточку — заявки на экране нет
        scnPxSeed(n);
        var c = scnCalc(n);
        // деньги уже ушли в эту заявку: «Не хватает…» рядом с «Заявка отправлена»
        // читалось бы как отказ. Поле очищаем, карточка результата остаётся
        if (scnFlowOn(n) && !scnFlowBad() && c && c.lots && !s.busy && !scnFits(n, c)) {
            simpleSum = ''; c = null;
            scnFlow.fp = scnFormFp(n);
            scnFields(n, 1);
        }
        scnSet('btScnTypes', scnTypesHtml(n));
        scnSet('btScnStale', scnStaleInner(n));   // возраст данных в баннере тикает
        scnSet('btScnPlan', scnPlanInner());
        scnSet('btScnPxNow', scnPxNow(s));
        scnSet('btScnGap', scnPxGap(s));
        var gap = dq('btScnGap'); if (gap) gap.classList.toggle('r', scnPxFar(s));
        scnSet('btScnOff', scnOffHtml(n));
        scnSet('btScnCap', scnCapInner(n));
        scnSet('btScnSwap', scnSwapInner(n));
        scnSet('btScnPre', scnPresetsHtml(n));
        var sl = dq('btScnSlider');
        if (sl) {
            var pct = (scnShareOf(n) * 100).toFixed(1), rg = sl.querySelector('input');
            sl.querySelector('i').style.width = pct + '%';
            sl.querySelector('u').style.left = 'calc(' + pct + '% - 6px)';
            // пока бегунок в руках, его положение ведёт человек
            if (rg && document.activeElement !== rg) rg.value = Math.round(pct);
        }
        scnFields(n);
        scnSet('btScnSum', scnSumHtml(n));
        scnSet('btScnWarn', scnWarnHtml(n));
        scnProtBits(n);
        scnSet('btScnOwn', scnOwnHtml(n, c, 0));
        scnCtaPatch(n);
        // число краснеет вместе с недостачей (мокап 08, состояние «не хватает»)
        var fld = dq('btScnFld');
        if (fld) fld.classList.toggle('err', !!(c && c.lots) && !scnFits(n, c));
    }
    // числа в полях — из состояния. Поле, в котором печатают, не трогаем; force —
    // когда число поставила сама заявка (чип, шаг, бегунок). Рыночная цена живая
    // всегда: пока её не правят, она не чья-то, а стакана
    function scnFields(n, force) {
        var s = S(n);
        scnPutVal(dq('btScnLimIn'), scnPxTxt(s), 2, force || s.kind === 'market' || inRp(s));
        scnPutVal(dq('btSxSum'), scnSumTxt(), 1, force);
    }
    // высота сцены — по факту, как sxFit раунда 1: сверху набегает переменный
    // хром, а zoom 0.9 отдаёт rect в экранных пикселях (делим на zoom)
    function scnFit() {
        var el = dq('btScene');
        if (!el) return;
        var z = parseFloat(getComputedStyle(document.body).zoom) || 1;
        var h = (window.innerHeight - el.getBoundingClientRect().top) / z;
        if (h > 480) el.style.height = h + 'px';
        // Сцена стала ПОТОКОМ (раскладка мокапа): открытый «Счёт» или
        // росток теперь МЕНЯЮТ ширину и высоту героя, а движок графика сам
        // такого не замечает — холст остался бы прежнего размера в новом окне.
        scnKResizeSoon();
        scnDepthRepaint();   // окно выше или ниже — цен в стакане больше или меньше
    }
    // размер героя меняют не только окно, но и панели: следим за ним напрямую,
    // иначе после каждого раскрытия график висит обрезанным до следующего тика
    var scnHeroRO = null;
    function scnHeroObserve() {
        var hero = document.querySelector('#btScene .bts-hero');
        if (!hero || !window.ResizeObserver) return;
        if (scnHeroRO) scnHeroRO.disconnect();
        scnHeroRO = new ResizeObserver(function () { scnKResizeSoon(); });
        scnHeroRO.observe(hero);
    }
    window.addEventListener('resize', scnFit);
    // ---- поля заявки ----
    // Поля правят только числа состояния, а перерисовка полей не касается: каретка
    // и фокус переживают любые котировки. Привязка — один раз на узел (_wired)
    var sxT = 0;
    // расчёт идёт за каждой цифрой, в ближайшем кадре: задержка тут читалась бы как
    // «терминал думает»
    function scnBitsSoon() {
        if (!sxT) sxT = requestAnimationFrame(function () { sxT = 0; scnTicketBits(); });
    }
    // лишние символы в поле не задерживаются, а каретка остаётся у своей цифры:
    // считаем цифры слева от неё, пробелы тысяч не в счёт
    function inKeep(i, txt) {
        if (i.value === txt) return;
        var at = i.selectionStart == null ? i.value.length : i.selectionStart, p = 0;
        var left = i.value.slice(0, at).replace(/\./g, ',').replace(/[^\d,]/g, '').length;
        i.value = txt;
        while (p < txt.length && left > 0) { if (/[\d,]/.test(txt.charAt(p))) left--; p++; }
        try { i.setSelectionRange(p, p); } catch (e) {}
    }
    // «311.9» и «311,9» — одно число; вставленное «12 345,50 ₽» тоже понимаем
    function pxTyped(raw) {
        var t = String(raw).replace(/[^\d.,]/g, ''), two = t.indexOf('.') >= 0 && t.indexOf(',') >= 0;
        var k = two ? Math.max(t.lastIndexOf('.'), t.lastIndexOf(',')) : t.search(/[.,]/);
        if (k < 0) return t.slice(0, 9);
        return t.slice(0, k).replace(/\D/g, '').slice(0, 9) + ',' + t.slice(k + 1).replace(/\D/g, '').slice(0, 6);
    }
    function sumTyped(raw) {
        // копейки вставленной суммы отбрасываем, а не приклеиваем к рублям
        var d = String(raw).replace(/[.,]\d{0,2}\s*(₽|руб\.?|р\.?)?\s*$/i, '').replace(/\D/g, '');
        return d.replace(/^0+/, '').slice(0, 10);
    }
    function sxWire() {
        function on(id, input, leave) {
            var i = dq(id);
            if (!i || i._wired || i.readOnly) return;
            i._wired = true;
            i.addEventListener('input', function () { input(i); });
            // ушли из поля — число встаёт по шагу цены и с пробелами тысяч.
            // Во время нашей же пересборки браузер тоже шлёт blur: тогда молчим
            i.addEventListener('blur', function () {
                if (scnWipe) return;
                if (leave) leave();
                scnTicketBits();
            });
        }
        on('btSxSum', function (i) {
            simpleSum = sumTyped(i.value);
            inKeep(i, scnSumTxt());
            scnFitIn(i, 1);
            scnBitsSoon();
        });
        on('btScnLimIn', function (i) {
            inKeep(i, pxTyped(i.value));
            scnFitIn(i, 2);
            scnSetPx(numIn(i.value), 1);
        }, function () {
            var s = S(sxSlot());
            if (s.kind !== 'market' && +s.price > 0) { s.price = String(scnSnap(+s.price, s)); saveSoon(); }
        });
        [['btScnProtSl', 'sl'], ['btScnProtTp', 'tp']].forEach(function (z) {
            on(z[0], function (i) {
                inKeep(i, pxTyped(i.value));
                scnProtPut(z[1], numIn(i.value), 1);
            }, function () {
                var s = S(sxSlot()), f = z[1] === 'tp' ? 'protTp' : 'protSl';
                if (+s[f] > 0) { s[f] = String(scnSnap(+s[f], s)); saveSoon(); scnKLv(); }
            });
        });
    }
    window.pftSxSide = function (side) {
        var n = sxSlot(), s = S(n), to = side === 'sell' ? 'sell' : 'buy';
        if (s.side === to) { fvShut(); return; }
        fvShut(1);
        s.side = to;
        // единица счёта меняется вместе с задачей — прежнее число тут бессмысленно
        simpleSum = ''; scnUnit = '';
        scnSweep = null;   // ручная смена стороны отменяет выбранный свип
        if (s.kind === 'stop' && !inRp(s)) {
            // уровень переезжает на свою сторону рынка: стоп на продажу стоит ниже
            // него, на покупку — выше
            var last = sxPrice(s);
            s.price = last > 0 ? scnPxDef(s, last) : '';
            s.pxSeed = !s.price;
        }
        saveSlots();
        scnTicketRedraw(n);
    };

    // ================= ПРОВЕРКА ЗАЯВКИ =================
    // «Всё верно?» спрашивает САМА КАРТОЧКА ЗАЯВКИ, а не окно поверх экрана (владелец
    // 2026-12-28): стакан и график остаются на виду, «Изменить» возвращает ровно туда,
    // где были. Лоты в проверке зафиксированы, цена живая — рыночная заявка
    // показывает ту, по которой уйдёт в эту секунду.
    // Двойной щелчок по «Купить» заявку не отправит (CF_GUARD), клавиша тоже:
    // подтверждение принимается только мышью или касанием.
    var CF_GUARD = 400;
    var scnCf = null;   // {n, acc, lots, fp, t0}
    // отпечаток заявки: изменилось хоть что-то — проверять уже нечего, а карточка
    // результата прежней заявки уступает место расчёту
    function scnFormFp(n) {
        var s = S(n), k = kindOf(s);
        return [s.uid, s.side, k, k === 'market' ? '' : +s.price || 0, k === 'stop' ? s.stopKind : '',
            simpleSum, unitOf(s)].join('|');
    }
    function scnCfFp(n) { var v = protVals(S(n)); return [scnFormFp(n), v.sl, v.tp].join('|'); }
    function scnCfOn(n) { return !!scnCf && !RP && scnCf.n === n && scnCf.acc === accId() && scnCf.fp === scnCfFp(n); }
    function scnCfCalc(n) {
        var s = S(n), px = scnDealPx(s), q = scnCf.lots * lotOf(s);
        if (!(px > 0)) return null;
        return s.side === 'sell' ? simpleSellCalc(s, q, px) : buyFromQty(s, q, px);
    }
    function scnCfAuction(s) { return kindOf(s) === 'market' && scnMktState(s) === 'auction'; }
    function scnCfHow(n) {
        var s = S(n), k = kindOf(s), px = scnDealPx(s), lot = lotOf(s);
        var nm = String((s.meta && s.meta.name) || ''); if (!nm || nm.length > 34) nm = s.meta.ticker;
        return esc(nm) + (lot > 1 ? ', ' + (scnCf.lots * lot).toLocaleString('ru-RU') + ' шт' : '') +
            (k === 'market' && !scnCfAuction(s) ? ' по рынку' : (k === 'stop' ? ' при цене ' : ' по ') + fmtPx(px, s) + ' ₽');
    }
    function scnCfGap(n) {
        var s = S(n), last = sxPrice(s), px = scnDealPx(s);
        if (!(last > 0)) return '';
        var d = (px - last) / last * 100, now = 'сейчас ' + fmtPx(last, s) + ' ₽';
        if (kindOf(s) === 'market' || !(px > 0) || Math.abs(d) < 0.005) return now;
        return 'на ' + fmtN(d, 2) + ' % ' + (d < 0 ? 'ниже' : 'выше') + ' рынка, ' + now;
    }
    function scnCfRows(n, c) {
        var s = S(n), v = protVals(s);
        function leg(k, word) {
            if (!(v[k] > 0)) return '';
            var p = c ? scnProtPnl(k, v[k], c) : null, loss = p == null ? k === 'sl' : p < 0;
            return tkRow(word + ' ' + fmtPx(v[k], s) + ', ' + (loss ? 'потеря' : 'прибыль') + ' ≈', p == null ? '—' : fmtSgn(p));
        }
        return scnCalcRows(n, c, 1) + leg('sl', 'Стоп') + leg('tp', 'Тейк');
    }
    // что будет дальше — одной-двумя фразами, без «внимание» и «важно»
    function scnCfNote(n) {
        var s = S(n), buy = s.side !== 'sell', k = kindOf(s), v = protVals(s), px = scnDealPx(s);
        if (v.sl > 0 || v.tp > 0) {
            var two = v.sl > 0 && v.tp > 0;
            return (two ? 'Стоп и тейк встанут' : (v.sl > 0 ? 'Стоп' : 'Тейк') + ' встанет') + ', как только заявка исполнится. ' +
                (two ? 'Когда сработает один, второй снимется сам. ' : '') + 'Для этого терминал должен быть открыт.';
        }
        if (k === 'stop') {
            return s.stopKind === 'lim'
                ? 'Когда цена дойдёт до уровня, встанет лимитная заявка по этой же цене. Если рынок её проскочит, заявка останется ждать.'
                : 'Ждёт на бирже, пока цена не дойдёт до уровня. До этого ' + (buy ? 'ничего не спишется' : 'бумаги остаются у вас') +
                    ', снять можно в любой момент.';
        }
        if (scnCfAuction(s)) return 'Идёт аукцион: уйдёт лимитная заявка по предварительной цене. Исполнится, когда он закончится.';
        if (k === 'market') return 'Исполнится сразу по лучшим ценам стакана.';
        var opp = bestPx(s, buy ? 'ask' : 'bid');
        if (opp > 0 && (buy ? px >= opp : px <= opp)) return 'Исполнится сразу, но не ' + (buy ? 'дороже' : 'дешевле') + ' вашей цены.';
        return 'Исполнится, когда рынок дойдёт до цены. Действует до конца торгового дня, снять можно в любой момент.';
    }
    function scnCfState(n) {
        var s = S(n), v = scnCtaState(n, scnCfCalc(n) || { lots: 0 });
        if (v.can) { v.label = kindOf(s) === 'stop' ? 'Поставить стоп' : 'Подтвердить ' + (v.sell ? 'продажу' : 'покупку'); v.note = ''; }
        return v;
    }
    function scnCheckHtml(n) {
        var s = S(n), buy = s.side !== 'sell', c = scnCfCalc(n), v = scnCfState(n);
        return '<div class="n-form n-chk" id="btScnChk" tabindex="-1" role="group" aria-label="Проверьте заявку"><div class="n-scr">' +
            '<div class="tk-zone n-cf"><div class="n-hd"><b>Проверьте заявку</b><em>' + esc(accShort(conn())) + '</em></div>' +
                '<div class="n-cell"><span class="n-cfs ' + (buy ? 'g' : 'r') + '">' + (buy ? 'Купить' : 'Продать') +
                    (kindOf(s) === 'stop' ? ' по стопу' : '') + '</span><span class="n-val">' + nLots(scnCf.lots) + '</span>' +
                '<div class="n-sub" id="btScnCfHow">' + scnCfHow(n) + '</div>' +
                '<div class="n-sub" id="btScnCfGap">' + scnCfGap(n) + '</div></div></div>' +
            '<div class="tk-zone n-sum" id="btScnCfRows">' + scnCfRows(n, c) + '</div>' +
            '<div class="tk-sumw" id="btScnCfHold">' + scnOwnHtml(n, c, 1) + '</div>' +
            '<p class="n-note" id="btScnCfNote">' + scnCfNote(n) + '</p>' +
            // согласие пропускать вопрос — ТОЛЬКО для рыночных: у лимитной, стопа и
            // аукциона цена это решение, и его подтверждают всегда
            (kindOf(s) === 'market' && !scnCfAuction(s)
                ? '<label class="n-ask"><input type="checkbox" id="btScnCfAsk"><span>Больше не спрашивать для рыночных заявок</span></label>' : '') +
        '</div><div class="ctaw n-two" id="btScnCta">' +
            '<button type="button" class="n-back" onclick="pftScCfNo()">Изменить<kbd class="n-k">Esc</kbd></button>' +
            '<button type="button" class="tk-go' + (v.sell ? ' sell' : '') + (v.can ? '' : ' dis') + '" id="btScnCfYes" ' +
                (v.can ? '' : 'disabled ') + 'onclick="pftScCfYes(event)">' + esc(v.label) + '</button></div></div>';
    }
    // тик: цена в проверке живая, кнопка называет причину, если связь или биржа
    // пропали, пока заявку читали
    function scnCheckBits(n) {
        var c = scnCfCalc(n);
        scnSet('btScnCfHow', scnCfHow(n));
        scnSet('btScnCfGap', scnCfGap(n));
        scnSet('btScnCfRows', scnCfRows(n, c));
        scnSet('btScnCfHold', scnOwnHtml(n, c, 1));
        scnSet('btScnCfNote', scnCfNote(n));
        scnCtaPut(dq('btScnCfYes'), scnCfState(n));
    }
    // у щелчка мышью есть счётчик нажатий, у касания — тип указателя; у «щелчка»
    // клавишей Enter или пробелом нет ни того, ни другого
    function byHand(ev) { return !!ev && (ev.detail > 0 || !!ev.pointerType); }
    // «Больше не спрашивать» живёт локально: это привычка человека за этим экраном,
    // а не настройка аккаунта — в облако ей незачем. Вернуть вопрос — в меню «⋯»
    function noAsk() { try { return localStorage.getItem('bt_noask_v1') === '1'; } catch (e) { return false; } }
    function noAskSet(v) {
        try { if (v) localStorage.setItem('bt_noask_v1', '1'); else localStorage.removeItem('bt_noask_v1'); } catch (e) {}
    }
    window.pftScAskMode = function () {
        fsMenuClose();
        noAskSet(!noAsk());
        toast(noAsk() ? 'Рыночные заявки уходят сразу, без проверки' : 'Рыночные заявки снова проверяем перед отправкой');
    };
    // кнопка «Купить»: дальше — проверка в этой же карточке
    window.pftSxGo = function (ev) {
        var n = sxSlot(), s = S(n);
        if (s.busy || !scnCtaState(n).can) return;   // причина стоит прямо в кнопке
        var c = scnCalc(n);
        // реплей: сделка виртуальная и мгновенная — по цене плёнки, без брокера
        if (RP) { rpTrade(n, c, s.side !== 'sell'); return; }
        if (velBlock()) return;
        // после смены счёта первую заявку показываем всегда: «не спрашивать» человек
        // разрешал, глядя на другой счёт
        if (kindOf(s) === 'market' && !scnCfAuction(s) && noAsk() && !accFresh && byHand(ev)) { scnSend(n, c); return; }
        scnCf = { n: n, acc: accId(), lots: c.lots, fp: scnCfFp(n), t0: Date.now() };
        scnTicketRedraw(n);
        var box = dq('btScnChk'); if (box) try { box.focus({ preventScroll: true }); } catch (e) {}
    };
    window.pftScCfNo = function () {
        if (!scnCf || Date.now() - scnCf.t0 < CF_GUARD) return;
        scnCf = null;
        scnTicketRedraw(sxSlot());
    };
    window.pftScCfYes = function (ev) {
        var n = sxSlot();
        if (!scnCfOn(n) || Date.now() - scnCf.t0 < CF_GUARD) return;
        if (!byHand(ev)) { toast('Клавиши заявку не отправляют: подтвердите мышью или касанием', true); return; }
        if (!scnCfState(n).can || velBlock()) return;
        var c = scnCfCalc(n), ask = dq('btScnCfAsk');
        if (ask && ask.checked) noAskSet(1);
        scnCf = null;
        accFresh = false;
        scnSend(n, c);
    };
    // Единственная дверь, через которую заявка сцены уходит брокеру
    function scnSend(n, c) {
        var s = S(n), was = s.kind, k = kindOf(s), v = protVals(s);
        // в аукционе рыночной заявки не бывает: уходит лимитная по предварительной цене
        var auc = scnCfAuction(s), px = k === 'market' && !auc ? c.px : scnSnap(c.px, s);
        var sl = v.sl > 0 ? scnSnap(v.sl, s) : 0, tp = v.tp > 0 ? scnSnap(v.tp, s) : 0;
        s.lots = c.lots;
        s.tif = 'gtc';   // срок сцена не спрашивает: выбор из обычного тикета уехал бы молча
        if (k !== 'market') s.price = String(px);
        if (k === 'stop') { s.stopKind = s.stopKind === 'lim' ? 'lim' : 'sl'; s.stopLimit = s.price; }
        ensureOrderId(s, ['sx', accId(), s.uid, s.side, auc ? 'auction' : k, k === 'stop' ? s.stopKind : '', c.lots,
            k === 'market' ? '' : px, sl, tp].join('|'));
        saveSlots();
        scnFlowStart(n, c, px, k, auc, sl, tp);
        if (auc) s.kind = 'limit';
        submitOrder(n, c.lots, px, c.total, { sl: sl, tp: tp });
        s.kind = was;
        scnTicketRedraw(n);
    }

    // ================= ЧТО СТАЛО С ЗАЯВКОЙ =================
    // Ответ стоит ТАМ ЖЕ, где был расчёт, той же высоты: отправляем → отправлена →
    // исполнена · частично · снята · не принята. Раньше это жило в четырёх местах —
    // надписью на кнопке, тостом, окном и звоночком (владелец 2026-12-28).
    // Карточка держится, пока заявку не начнут менять; после этого судьба
    // досказывается тостом и звоночком (scnFlowSees решает, кому говорить).
    var scnFlow = null;
    function scnFlowStart(n, c, px, k, auc, sl, tp) {
        var s = S(n);
        if (scnFlow) clearTimeout(scnFlow.timer);
        scnFlow = { n: n, uid: s.uid, tk: s.meta.ticker, buy: s.side !== 'sell', kind: k, auc: auc, lots: c.lots, lot: c.lot, px: px,
            sl: sl, tp: tp, state: 'sending', on: 1, fp: scnFormFp(n), orderId: s.orderId, acc: accId(), done: 0, dpx: 0, prot: '', tries: 0, timer: null };
    }
    function scnFlowOn(n) {
        var f = scnFlow;
        if (!f || !f.on || RP || f.n !== n || S(n).uid !== f.uid) return false;
        if (f.fp !== scnFormFp(n)) { f.on = 0; return false; }
        return true;
    }
    function scnFlowMine(id) { return scnFlow && scnFlow.orderId === id ? scnFlow : null; }
    // видит ли человек эту заявку в карточке прямо сейчас
    function scnFlowSees(id) {
        var f = scnFlowMine(id);
        return !!f && sceneLive() && sxSlot() === f.n && !!dq('btScnSum') && scnFlowOn(f.n);
    }
    function scnFlowBad() { return !!scnFlow && /^(fail|none|lost)$/.test(scnFlow.state); }
    function scnFlowPaint() { if (scnFlow && scnFlow.on) scnTicketBits(); }
    function scnFlowRekey(from, to) { var f = scnFlowMine(from); if (f) f.orderId = to; }
    // заявку перенесли на другую цену: у биржи это новая заявка на остаток
    function scnFlowMove(from, to, px, left) {
        var f = scnFlowMine(from);
        if (!f) return;
        f.orderId = to; f.px = px;
        if (f.kind !== 'stop') { f.lots = left; f.done = 0; f.state = 'queued'; }
        scnFlowPaint();
    }
    // брокер принял заявку
    function scnFlowSent(ck, id) {
        var f = scnFlowMine(ck);
        if (!f) { toast('Заявка отправлена'); return; }
        f.orderId = id || ck;
        f.state = 'queued';
        if (!scnFlowSees(f.orderId)) toast(f.tk + ': заявка отправлена');
        // открытый нижний список переключаем на «Заявки»: новая строка уже там
        if (f.kind !== 'market' && stageObj().layers.deck && dockTab !== 'orders') window.pftScDockTab('orders');
        if (f.kind !== 'stop') scnFlowPoll(f);
        scnFlowPaint();
    }
    // Общий такт заявок — раз в 6 секунд, а рыночная исполняется за долю секунды:
    // первое время спрашиваем о своей заявке чаще
    function scnFlowPoll(f) {
        f.timer = setTimeout(function () {
            if (scnFlow !== f || fateDone[f.orderId] || !awake() || !f.on) return;
            resolveFate(f.orderId, null, f.acc);
            if (++f.tries < (f.kind === 'market' ? 12 : 4)) scnFlowPoll(f);
            else scnFlowPaint();   // рыночная застряла в очереди — её тоже можно снять
        }, 1000);
    }
    function scnFlowLive(id, lots, px) {
        var f = scnFlowMine(id);
        if (!f || /^(done|off|fail)$/.test(f.state)) return;
        f.state = lots > 0 ? 'part' : 'queued';
        if (lots > 0) { f.done = lots; f.dpx = px || f.px; }
        scnFlowPaint();
    }
    function scnFlowEnd(id, st, lots, px, msg) {
        var f = scnFlowMine(id);
        if (!f) return;
        clearTimeout(f.timer);
        f.done = lots; f.dpx = px || f.px;
        f.state = st === REJ_ST ? 'fail' : (st === FILL_ST ? 'done' : 'off');
        if (f.state === 'fail') { f.raw = String(msg || '').slice(0, 200); f.msg = humanErr(f.raw); }
        scnFlowPaint();
    }
    // отказ брокера или оборванный ответ (lost): второе — ещё не отказ
    function scnFlowFail(ck, e, lost) {
        var f = scnFlowMine(ck), raw = String((e && e.message) || '').slice(0, 200);
        var msg = lost ? 'ответ брокера не пришёл, заявка могла дойти' : humanErr(raw);
        if (!f) { toast(msg, true); return; }
        f.state = lost ? 'lost' : 'fail';
        f.raw = raw; f.msg = msg;
        if (!scnFlowSees(ck)) toast(f.tk + ': ' + msg, true);
        scnFlowPaint();
    }
    // спросили брокера — такой заявки у него нет: она не дошла
    function scnFlowNone(id) {
        var f = scnFlowMine(id);
        if (f) f.state = 'none';
        if (!scnFlowSees(id)) toast((f ? f.tk + ': ' : '') + 'заявка не дошла до брокера, деньги не списаны', true);
        scnFlowPaint();
    }
    function scnFlowProt(id, st, okSl, okTp) {
        var f = scnFlowMine(id);
        if (!f) return;
        f.prot = st; f.okSl = !!okSl; f.okTp = !!okTp;
        scnFlowPaint();
    }
    // стоп-заявка пропала из списка: сработала или снята — карточка уступает расчёту
    function scnFlowStops() {
        var f = scnFlow;
        if (!f || f.kind !== 'stop' || f.state !== 'queued') return;
        if (T.stops.some(function (o) { return o.stopOrderId === f.orderId; })) f.seen = 1;
        else if (f.seen) { f.on = 0; scnTicketBits(); }
    }
    function scnFlowStopOff(id) { var f = scnFlowMine(id); if (f) { f.state = 'off'; scnFlowPaint(); } }
    // строка о защите: заказана → ставится → стоит на бирже
    function scnFlowProtTxt(f, s) {
        var l = [], sl = 'стоп ' + fmtPx(f.sl, s), tp = 'тейк ' + fmtPx(f.tp, s);
        if (f.sl > 0) l.push(sl);
        if (f.tp > 0) l.push(tp);
        if (!l.length || (f.state === 'off' && !f.done)) return '';
        function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
        var two = l.length > 1, t = l.join(' и ');
        if (f.prot === 'wait') return 'Ставим ' + t;
        // встала только одна нога — называем обе: какая стоит, а какую ставить самому
        if (f.prot === 'bad' && two && f.okSl !== f.okTp) {
            return cap(f.okSl ? sl : tp) + ' стоит, а ' + (f.okSl ? tp : sl) + ' не встал: поставьте его вручную';
        }
        return cap(t) + (f.prot === 'ok' ? (two ? ' поставлены' : ' поставлен')
            : f.prot === 'bad' ? (two ? ' не встали: поставьте их' : ' не встал: поставьте его') + ' вручную'
            : (two ? ' встанут' : ' встанет') + ' после исполнения');
    }
    function scnFlowCard() {
        var f = scnFlow, s = S(f.n), st = f.state, ic = ICP.tick, cls = '', head = '', act = '', t1 = '', t2 = scnFlowProtTxt(f, s), raw = '';
        var own = (f.buy ? 'Купить ' : 'Продать ') + nLots(f.lots) +
            (f.kind === 'market' && !f.auc ? ' по рынку' : (f.kind === 'stop' ? ' при ' : ' по ') + fmtPx(f.px, s) + ' ₽');
        // красным — только то, что снимает заявку; переходы обычным цветом
        function btn(k, lab) {
            return '<button type="button"' + (k === 'cancel' ? '' : ' class="n-lk"') + ' onclick="pftScFlowAct(\'' + k + '\')">' + lab + '</button>';
        }
        if (st === 'sending') { head = 'Отправляем заявку'; ic = ICP.wait; cls = ' wait'; t1 = own; }
        else if (st === 'queued') {
            head = f.kind === 'stop' ? 'Стоп поставлен' : 'Заявка отправлена';
            t1 = own;
            if (f.kind === 'stop') t2 = 'Сработает, когда цена дойдёт до уровня';
            if (f.kind !== 'market' || f.tries >= 12) act = btn('cancel', 'Снять');
        } else if (st === 'part') {
            head = 'Исполнено ' + f.done.toLocaleString('ru-RU') + ' из ' + f.lots.toLocaleString('ru-RU') + ' ' + PF.plural(f.lots, 'лота', 'лотов', 'лотов');
            t1 = 'Остаток ждёт своей цены, ' + fmtPx(f.px, s) + ' ₽';
            act = btn('cancel', 'Снять остаток');
        } else if (st === 'done') {
            var c = f.buy ? buyFromQty(s, f.done * f.lot, f.dpx) : simpleSellCalc(s, f.done * f.lot, f.dpx);
            head = (f.buy ? 'Куплено ' : 'Продано ') + nLots(f.done);
            t1 = 'По ' + fmtPx(f.dpx, s) + ' ₽, ' + (f.buy ? 'списано' : 'получено') + ' ≈ ' + fmtKop(c && c.total);
            act = btn('hist', 'В историю');
        } else if (st === 'off') {
            cls = ' off'; ic = ICP.x;
            head = f.kind === 'stop' ? 'Стоп снят' : (f.done ? 'Остаток снят' : 'Заявка снята');
            t1 = f.done ? 'Успело исполниться ' + f.done.toLocaleString('ru-RU') + ' из ' + nLots(f.lots) : 'Деньги и бумаги на месте';
        } else {
            cls = ' n-bad'; ic = ICP.warn;
            if (st === 'lost') {
                head = 'Ответ брокера не пришёл';
                t1 = f.kind === 'stop' ? 'Стоп мог встать: проверьте «Заявки». Если его там нет, отправьте ещё раз, дубля не будет'
                    : 'Заявка могла дойти. Спрашиваем брокера, повторять пока не нужно';
                t2 = ''; act = btn('orders', 'Заявки');
            } else if (st === 'none') {
                head = 'Заявка не дошла'; t2 = '';
                t1 = 'Брокер её не видел, деньги не списаны. Можно отправить ещё раз';
            } else {
                head = 'Заявка не принята'; t2 = ''; t1 = esc(f.msg || humanErr(''));
                if (f.kind === 'market') act = btn('limit', 'Поставить лимитную');
                if (f.raw) raw = '<details class="n-raw"><summary>Ответ брокера</summary><code>' + esc(f.raw) + '</code></details>';
            }
        }
        // высота — как у расчёта, на месте которого стоит: карточки ниже не прыгают
        return '<div class="tk-zone n-sent' + cls + '" style="--k:' + scnCalcN(s) + '" role="status">' +
            '<div class="n-hd"><b>' + svgI(ic, 15, cls === ' n-bad' ? 2 : 2.4) + ' ' + head + '</b>' + act + '</div>' +
            '<div class="n-pt">' + t1 + '</div>' + (t2 ? '<div class="n-pt n-t2' + (f.prot === 'bad' ? ' r' : '') + '">' + t2 + '</div>' : '') + raw + '</div>';
    }
    window.pftScFlowAct = function (k) {
        var f = scnFlow;
        if (!f) return;
        if (k === 'limit') { window.pftScKind(1); return; }
        if (k === 'cancel') {
            if (f.kind === 'stop') window.pftCancelStop(f.orderId);
            else if (f.done > 0) window.pftScCancelPart(f.orderId);
            else window.pftCancel(f.orderId);
            return;
        }
        // «В историю» и «Заявки»: открыть вкладку, а повторным нажатием не закрывать
        var tab = k === 'hist' ? 'hist' : 'orders';
        if (!stageObj().layers.deck) window.pftScDeck(tab);
        else window.pftScDockTab(tab);
    };
    loadFills();

    // ПОДСКАЗКА ПО КЛАВИШАМ. Клавиши были реализованы давно, но не названы нигде —
    // то есть их не существовало ни для кого, кроме автора. Список тут ЗЕРКАЛИТ
    // обработчик ниже: добавляя клавишу туда, добавляй строку сюда.
    var KEYS = [
        ['B', 'Купить'],
        ['S', 'Продать'],
        ['↑ ↓', 'Цена заявки на один шаг'],
        ['Enter', 'Открыть проверку заявки'],
        ['Esc', 'Вернуться из проверки, выйти из поля'],
        ['/', 'Найти бумагу'],
        ['F', 'Избранное'],
        ['G', 'Незакрытые гэпы на графике'],
        ['1–9', 'Бумага из избранного по номеру'],
        ['?', 'Эта подсказка']
    ];
    window.pftFsKeys = function () {
        fsMenuClose();
        // крестик — именно .bk-x: класс .bk-back здесь был бы подложкой во всю карточку
        var m = openModal({ id: 'btKeysOv', card: '<div class="bk-card btr-keys">' +
            '<button type="button" class="bk-x" aria-label="Закрыть">' + svgI(ICP.x, 16, 2) + '</button>' +
            '<h3>Клавиши терминала</h3>' +
            '<div class="btr-keys-list">' + KEYS.map(function (k) {
                return '<div class="btr-keys-row"><kbd>' + esc(k[0]) + '</kbd><span>' + esc(k[1]) + '</span></div>';
            }).join('') + '</div>' +
            // это не мелкий шрифт внизу, а главное свойство: в терминале с
            // деньгами случайное нажатие не должно совершать сделку
            '<div class="btr-keys-note">Ни одна клавиша не отправляет заявку. Они заполняют её и открывают проверку, ' +
            'а подтвердить можно только мышью или касанием.</div>' +
        '</div>' });
        m.el.querySelector('.bk-x').addEventListener('click', m.close);
    };

    // ---------- горячие клавиши ----------
    // ЖЁСТКОЕ ПРАВИЛО: ни одна клавиша не отправляет заявку. Терминал с деньгами
    // не должен позволять случайному нажатию совершить сделку — клавиши
    // заполняют заявку и открывают проверку, подтверждает только рука (byHand).
    // Раскладка читается по e.code (KeyB/KeyS), а не по e.key: на кириллице
    // те же клавиши дают «и» и «ы», и терминал переставал слушаться.
    var hotSlot = 1;   // слот, с которым последним работали
    document.addEventListener('focusin', function (e) {
        var card = e.target && e.target.closest && e.target.closest('.btr-card[data-slot]');
        if (card) hotSlot = slotNo(card.getAttribute('data-slot'));
    });
    document.addEventListener('pointerdown', function (e) {
        var card = e.target && e.target.closest && e.target.closest('.btr-card[data-slot]');
        if (card) hotSlot = slotNo(card.getAttribute('data-slot'));
    }, { passive: true });
    // Чипы и вкладки сцены — это <b role="button">, сам браузер их с клавиатуры не
    // нажимает. Нажатие часто перерисовывает ряд — возвращаем фокус на то же место
    function scnKeyClick(t) {
        var box = t.closest('[id]'), id = box && box.id;
        var i = box ? Array.prototype.indexOf.call(box.querySelectorAll('[role="button"]'), t) : -1;
        t.click();
        if (t.isConnected || i < 0) return;
        var b = dq(id), el = b && b.querySelectorAll('[role="button"]')[i];
        if (el) try { el.focus({ preventScroll: true }); } catch (e) {}
    }
    document.addEventListener('keydown', function (e) {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        // гейт: старые карточки терминала ИЛИ сцена «Эволюции» — набор клавиш
        // раунда 1 работает на сцене без изменений (мокап 06, пин 3)
        var scene = sceneLive();
        if (!scene && !document.querySelector('#panel-portfolios.active .btr-ob')) return;
        if (document.querySelector('.bk-ov, #pfConfirmOv')) return;   // открыт диалог — клавиши его
        var t = e.target, tag = (t && t.tagName) || '';
        var typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable);
        // меню графика: Esc закрывает его и возвращает на его же кнопку
        if (e.key === 'Escape' && scnPop) {
            var pb = scnPop.btn;
            if (scnPopClose()) {
                e.preventDefault();
                if (pb && pb.isConnected) try { pb.focus(); } catch (x) {}
                return;
            }
        }
        // идёт проверка заявки: Esc возвращает назад, остальные клавиши молчат —
        // под чужими руками заявка не должна поменяться
        if (scene && scnCf && dq('btScnChk')) {
            if (e.key === 'Escape') { e.preventDefault(); scnCf = null; scnTicketRedraw(sxSlot()); }
            return;
        }
        if (e.key === 'Escape' && scene && !(typing && !t.closest('#btFv')) && fvEsc()) { e.preventDefault(); return; }
        if (e.key === 'Escape') {
            if (typing && t.blur) { t.blur(); e.preventDefault(); }
            return;
        }
        if (scene) {
            var inTk = !!(t && t.closest && t.closest('#btScnDeal'));
            // Enter открывает проверку: из поля заявки или когда ничего не выбрано.
            // Удержанная клавиша не в счёт, а в реплее сделка мгновенная — там молчим
            if (e.key === 'Enter' && (t === document.body || (inTk && typing && t.type === 'text'))) {
                e.preventDefault();
                if (!e.repeat && !RP && dq('btScnCta')) window.pftSxGo();
                return;
            }
            if ((e.key === 'Enter' || e.key === ' ') && t && t.getAttribute && t.getAttribute('role') === 'button' &&
                tag !== 'BUTTON' && t.closest('#btScene')) {
                e.preventDefault();
                if (!e.repeat) scnKeyClick(t);
                return;
            }
        }
        // стрелки двигают цену на шаг инструмента — привычный жест терминалов.
        // В нижнем списке и в меню счетов они прокручивают, а не меняют заявку
        var arrow = e.code === 'ArrowUp' ? 1 : (e.code === 'ArrowDown' ? -1 : 0);
        if (scene && arrow && t && t.closest && t.closest('.dk-body, .n-menu')) return;
        if (scene && arrow) {
            var leg = t && t.id === 'btScnProtSl' ? 'sl' : (t && t.id === 'btScnProtTp' ? 'tp' : '');
            var ss = S(sxSlot());
            if (leg) {   // в поле стопа или тейка — двигаем этот уровень
                e.preventDefault();
                var lv = protVals(ss)[leg] || scnDealPx(ss), nl = scnSnap(lv + arrow * pxStep(ss), ss);
                if (lv > 0 && nl > 0) scnProtPut(leg, String(nl));
            } else if ((!typing || (t && t.id === 'btScnLimIn')) && kindOf(ss) !== 'market') {
                e.preventDefault();
                window.pftScStep(arrow);
            }
            return;
        }
        if (typing) return;                        // в поле клавиши принадлежат полю
        // F — избранное, цифры 1–9 — бумага по номеру строки, и при закрытом избранном
        // тоже. Пока выбирают метку, цифры 1–4 ставят её
        if (scene && e.code === 'KeyF' && !e.shiftKey) {
            e.preventDefault(); window.pftScWl(); return;
        }
        if (scene && e.code === 'KeyG' && !e.shiftKey && !RP) {
            e.preventDefault(); window.pftScInd('GAPS'); return;
        }
        if (scene && /^Digit[1-9]$/.test(e.code)) {
            var fi = +e.code.slice(5) - 1;
            if (fvOn() && FV.mp && !FV.mr) { e.preventDefault(); fvMkSet(FV_MK[fi]); return; }
            var favs = RP ? [] : fvRows();
            if (favs[fi]) { e.preventDefault(); fvNeed(favs[fi]); window.pftScWlGo(favs[fi]); }
            return;
        }
        var n = scene ? sxSlot() : hotSlot, s = S(n);
        if (!s.uid) return;
        if (e.code === 'KeyB' || e.code === 'KeyS') {
            e.preventDefault();
            if (scene) window.pftSxSide(e.code === 'KeyB' ? 'buy' : 'sell');
            else window.pftSide(n, e.code === 'KeyB' ? 'buy' : 'sell');
            return;
        }
        if (e.code === 'Slash') {                  // «/» — открыть поиск бумаги
            e.preventDefault();
            // «?» — это Shift+«/»: та же клавиша, но вопрос про клавиши, а не поиск
            if (e.shiftKey) { window.pftFsKeys(); return; }
            if (scene) { window.pftFsSearch(); return; }
            if (window.pftSearchToggle) window.pftSearchToggle(n);
            return;
        }
        if (arrow) {   // обычный тикет вне сцены: у стопа своя строка цены
            var field = s.kind === 'limit' ? 'price' : (s.kind === 'stop' ? 'stopPrice' : '');
            if (!field) return;
            var cur = +s[field] || 0;
            if (!(cur > 0)) return;
            e.preventDefault();
            var next = Math.max(0, +(cur + arrow * pxStep(s)).toFixed(6));
            if (!(next > 0)) return;
            s[field] = String(next);
            var inp = dqs(field === 'price' ? 'Price' : 'Stop', n);
            if (inp) { inp.value = s[field]; fitBig(inp); }
            repaintWarns(n); repaintTicketBits(n); saveSoon(); maxSoon(n);
        }
    });

    loadSlots();
    loadBrackets();   // пары «стоп + тейк» переживают перезагрузку страницы
    loadFavs();
    loadAlerts();


    // ================= МОСТ ДЛЯ «ОБЗОРА» (portfolios-overview.js) =================
    // На «Обзоре» бумага открывается графиком на месте, и заявку можно выставить прямо
    // там. Вся работа с деньгами остаётся ЗДЕСЬ: тот же счёт, те же защита, слежка за
    // судьбой заявки и ограничение частоты, что у терминала. Наружу — только данные и
    // обещания, никаких ссылок на внутреннее состояние.
    // Опрос терминала живёт, пока его сцена на экране (stillHere). «Обзору» нужен свой
    // такт: без него стоп с тейком, заказанные отсюда, не встали бы после исполнения.
    var OV = { on: 0, next: 0, hot: 0, err: 0, cb: null, ask: {}, meta: {}, px: {}, pos: null };
    function ovDuty() {
        return Object.keys(ownSent).length || Object.keys(pendingProt).length || BRACKETS.length;
    }
    function ovTold() { if (OV.on && !sceneLive()) ovNames(); if (OV.cb && !sceneLive()) try { OV.cb(); } catch (e) {} }
    function ovKick() { if (!sceneLive() && (OV.on || ovDuty())) { OV.next = 0; setTimeout(ovTick, 0); } }
    function ovTick() {
        var now = Date.now();
        if (now < OV.next || sceneLive() || !tradeReady() || !conn()) return;
        if (!OV.on && !ovDuty()) return;
        // сразу после отправки спрашиваем чаще: рыночная исполняется за секунду
        OV.next = now + (document.hidden ? 20000 : now < OV.hot ? 2500 : OV.on ? 8000 : 20000);
        OV.err = 0;
        pollAcc(accId(), true);
        dutyAccs().forEach(function (acc) { pollAcc(acc, true); });
        ovNames();
    }
    // Пакетный режим паспортов не спрашивает, а без паспорта заявка безымянна. Берём
    // недостающие тихо и сразу пачкой: пока их нет, «Избранное» пишет «загружаем»
    function ovNames() {
        var seen = {};
        T.orders.concat(T.stops).forEach(function (o) {
            var u = o.instrumentUid;
            if (!u || instrMem[u] || seen[u] || OV.ask[u] > Date.now() || Object.keys(seen).length > 7) return;
            seen[u] = 1; OV.ask[u] = Date.now() + 30000;
            fetchMeta(u, true).then(ovTold, function () {});
        });
    }
    setInterval(ovTick, 1000);
    // почему торговать отсюда нельзя: '' — можно
    function ovWhy() {
        var c = A() && A().getConn();
        if (!c) return 'none';
        if (tradeReady()) return '';
        return c.scope !== 'trade' ? 'read' : A().isLocked() ? 'lock' : 'off';
    }
    // Паспорт бумаги. Совпадение тикера обязано быть ТОЧНЫМ: на «похожую» бумагу
    // заявку ставить нельзя, поэтому findByTicker (он отдаёт лучшую из похожих) не годится
    function ovMeta(tk) {
        if (OV.meta[tk]) return OV.meta[tk];
        var up = String(tk).toUpperCase();
        var p = A().call('FindInstrument', { query: tk }, { interactive: false }).then(function (d) {
            var list = rankInstruments(d.instruments || [], tk).filter(function (i) {
                return i.uid && i.apiTradeAvailableFlag !== false &&
                    (String(i.ticker || '').toUpperCase() === up || String(i.isin || '').toUpperCase() === up);
            });
            if (!list.length) throw new Error('У брокера нет такой бумаги');
            return fetchMeta(list[0].uid, true);
        });
        OV.meta[tk] = p;
        p.catch(function () { delete OV.meta[tk]; });   // сеть моргнула — спросим в следующий раз
        return p;
    }
    // цена за штуку в рублях; fresh — «не старше стольких мс»
    function ovPx(uid, fresh) {
        var h = OV.px[uid];
        if (h && Date.now() - h.ts < (fresh || 5000)) return Promise.resolve(h);
        return A().call('GetLastPrices', { instrumentId: [uid] }, { interactive: false }).then(function (d) {
            var lp = (d.lastPrices || [])[0], v = lp ? A().q2n(lp.price) * bondKUid(uid) : 0;
            if (!(v > 0)) throw new Error('Брокер не прислал цену');
            return (OV.px[uid] = { v: v, ts: Date.now() });
        });
    }
    function ovPos(fresh) {
        var acc = accId(), h = OV.pos;
        if (h && h.acc === acc && Date.now() - h.ts < (fresh || 10000)) return Promise.resolve(h);
        return A().call('GetPositions', { accountId: acc }, { interactive: false }).then(function (d) {
            var secs = {};
            (d.securities || []).forEach(function (s) { if (s.instrumentUid) secs[s.instrumentUid] = +s.balance || 0; });
            return (OV.pos = { acc: acc, ts: Date.now(), money: freeRub(d), secs: secs });
        });
    }
    function ovOrders() {
        if (!tradeReady() || !T.ordTs) return null;   // null — ещё не знаем, [] — заявок нет
        var out = [];
        // part — у части заявок ещё нет названия: «заявок нет» говорить рано
        out.part = T.orders.concat(T.stops).some(function (o) { return !instrMem[o.instrumentUid]; });
        T.orders.forEach(function (o) {
            var m = instrMem[o.instrumentUid];
            if (!m || o.orderType === 'ORDER_TYPE_MARKET') return;
            var px = ordPx(o, { meta: m }), l = Math.max(0, (+o.lotsRequested || 0) - (+o.lotsExecuted || 0));
            if (px > 0) out.push({ id: o.orderId, uid: m.uid, tk: m.ticker, k: 'lim', buy: o.direction === 'ORDER_DIRECTION_BUY', px: px, q: l * (m.lot || 1) });
        });
        T.stops.forEach(function (o) {
            var m = instrMem[o.instrumentUid];
            if (!m) return;
            var px = A().q2n(o.stopPrice) * bondKOf(m);
            if (px > 0) out.push({ id: o.stopOrderId, stop: 1, uid: m.uid, tk: m.ticker,
                k: o.stopOrderType === 'STOP_ORDER_TYPE_TAKE_PROFIT' ? 'tp' : 'sl',
                buy: o.direction === 'STOP_ORDER_DIRECTION_BUY', px: px, q: (+o.lotsRequested || 0) * (m.lot || 1) });
        });
        return out;
    }
    // Отправка. По шагам повторяет submitOrder; отличия — без слота и тикета сцены.
    // o: {uid, acc, buy, kind:'lim'|'mkt'|'sl'|'tp', lots, px, sl, tp, key}
    function ovSend(o) {
        var c = conn(), m = instrMem[o.uid];
        function no(t) { return Promise.reject(new Error(t)); }
        if (!c || !tradeReady()) return no('Торговля сейчас недоступна');
        if (!m || !o.key) return no('Бумага ещё не загрузилась, попробуйте ещё раз');
        // счёт могли сменить в терминале, пока форма была открыта
        if (o.acc !== accId()) return no('Счёт сменился. Проверьте заявку заново');
        var lots = Math.floor(+o.lots || 0), isStop = o.kind === 'sl' || o.kind === 'tp';
        if (!(lots >= 1)) return no('Укажите количество');
        if (o.kind !== 'mkt' && !(+o.px > 0)) return no('Укажите цену');
        var vel = velLeft();
        if (vel > 0) return no('Слишком часто. Подождите ' + Math.ceil(vel / 1000) + ' с');
        var bk = bondKOf(m), inc = m.minInc || 0.01, ck = o.key, acc = accId();
        function snap(v) { return +(Math.round(v / inc) * inc).toFixed(6); }
        var body = { accountId: acc, instrumentId: o.uid, quantity: String(lots), orderId: ck };
        if (isStop) {
            body.direction = o.buy ? 'STOP_ORDER_DIRECTION_BUY' : 'STOP_ORDER_DIRECTION_SELL';
            body.stopPrice = A().n2q(snap(+o.px) / bk);
            body.stopOrderType = o.kind === 'tp' ? 'STOP_ORDER_TYPE_TAKE_PROFIT' : 'STOP_ORDER_TYPE_STOP_LOSS';
            body.expirationType = 'STOP_ORDER_EXPIRATION_TYPE_GOOD_TILL_CANCEL';
        } else {
            body.direction = o.buy ? 'ORDER_DIRECTION_BUY' : 'ORDER_DIRECTION_SELL';
            body.orderType = o.kind === 'lim' ? 'ORDER_TYPE_LIMIT' : 'ORDER_TYPE_MARKET';
            if (o.kind === 'lim') body.price = A().n2q(snap(+o.px) / bk);
        }
        var req;
        try { req = A().call(isStop ? 'PostStopOrder' : 'PostOrder', body); }
        catch (e) { return Promise.reject(e); }
        // защиту заказываем до ответа брокера, пока под своим ключом (см. submitOrder)
        var prot = !isStop && (+o.sl > 0 || +o.tp > 0);
        if (prot) {
            pendingProt[ck] = { uid: o.uid, side: o.buy ? 'buy' : 'sell', sl: +o.sl > 0 ? snap(+o.sl) : 0, tp: +o.tp > 0 ? snap(+o.tp) : 0, acc: acc, q: 1 };
            savePend();
        }
        var own = { uid: o.uid, acc: acc, lots: lots, buy: !!o.buy, at: Date.now(), px: isStop ? 0 : (+o.px || (OV.px[o.uid] || {}).v || 0) };
        var txt = (o.buy ? 'покупка ' : 'продажа ') + m.ticker + ' · ' + lots + ' лот · с «Обзора»';
        return req.then(function (r) {
            r = r || {};
            T.sent.push(Date.now());
            var oid = String((isStop ? r.stopOrderId : r.orderId) || ''), st = r.executionReportStatus;
            A().logEvent('order_submit', txt + accLog(acc));
            if (!isStop && oid) {
                delete ownSent[ck];   // ключ прошлой попытки больше не ищем: номер биржи известен
                protRekey(ck, oid);
                trackOwn(oid, own);
                if (st === FILL_ST || st === REJ_ST || st === OFF_ST) settleFate(oid, null, r, acc);
            }
            OV.pos = null; OV.hot = Date.now() + 20000;
            ovKick();
            return { id: oid, filled: st === FILL_ST, rejected: st === REJ_ST };
        }, function (e) {
            A().logEvent('order_error', m.ticker + ' · ' + ((e && e.message) || '').slice(0, 120) + accLog(acc));
            // обрыв связи — не отказ: заявка могла дойти (см. submitOrder). Ключ остаётся
            // у формы, повтор с ним дубля не даст, а судьбу ищем по нему же
            var lost = !!e && (e.status === 0 || e.status >= 500);
            if (!lost) { protDrop(ck); delete ownSent[ck]; }
            else if (!isStop) { own.q = 1; trackOwn(ck, own); }
            OV.hot = Date.now() + 20000;
            ovKick();
            var err = new Error(humanErr((e && e.message) || '') || 'Заявка не прошла');
            err.lost = lost;
            throw err;
        });
    }
    PF.pftOv = {
        why: ovWhy, meta: ovMeta, px: ovPx, pos: ovPos, orders: ovOrders, send: ovSend, key: genOrderId,
        acc: accId, accName: function () { return accShort(conn()); }, sandbox: function () { var c = conn(); return !!(c && c.sandbox); },
        limit: sumLimit, stale: function () { return !!OV.err; },
        cancel: function (o) { if (o.stop) window.pftCancelStop(o.id); else window.pftCancel(o.id); },
        // on — график или «Избранное» на экране; cb — «список заявок обновился»
        watch: function (on, cb) { on = on ? 1 : 0; OV.cb = cb || null; if (on && !OV.on) OV.next = 0; OV.on = on; if (on) ovTick(); },
        // lists — «Общий» первым, за ним свои; add, del, setMark, newList, rename и drop меняют
        // то же хранилище, что и сам терминал
        marks: { list: wlList, mark: fvMark, name: fvName, kinds: FV_MK, max: FV_MAX, lists: fvLists,
            add: fvAdd, del: function (t, id) { fvDel(t, id); FV.un = null; },
            setMark: function (t, k) {
                var d = fvDb();
                if (!fvTkOk(t) || (k && FV_MK.indexOf(k) < 0)) return;
                if (k) d.marks[t] = k; else delete d.marks[t];
                fvSave();
                if (k && wlList().indexOf(t) < 0) fvAdd(t, 'all'); else fvChanged();
            },
            newList: function (n) {
                var d = fvDb(), id = 'l' + Date.now().toString(36);
                n = String(n || '').trim().slice(0, 24);
                if (!n || d.lists.length >= FV_MAX) return '';
                d.lists.push({ id: id, n: n, t: [] }); fvSave(); fvChanged();
                return id;
            },
            rename: function (id, n) {
                var l = fvDb().lists.filter(function (x) { return x.id === id; })[0];
                n = String(n || '').trim().slice(0, 24);
                if (l && n) { l.n = n; fvSave(); fvChanged(); }
            },
            drop: function (id) {
                var d = fvDb();
                d.lists = d.lists.filter(function (x) { return x.id !== id; }); fvSave(); fvChanged();
            },
            toggle: function (t) {
                var a = wlList(), i = a.indexOf(t);
                if (i < 0) { if (!fvTkOk(t)) return false; a.push(t); } else a.splice(i, 1);
                fvSetAll(a);
                return i < 0;
            } }
    };

    PF.pftTerminalHtml = pftTerminalHtml;
    PF.pftAfterRender = pftAfterRender;
    // карточки-блоки для дашборд-конструктора «Торговли» (см. portfolios-dash.js)
    PF.pftObCard = obCard;
    PF.pftTicketCard = ticketCard;
    PF.pftOrdersCard = ordersCard;
    PF.pftPosCard = posCard;
    // Для графика (portfolios-chart.js): активные заявки и средняя цена позиции
    // по бумаге — он рисует их горизонтальными линиями поверх свечей.
    PF.pftLinesFor = function (uid) {
        if (!uid) return [];
        var out = [];
        function px(o) { return ordPx(o, metaSlot(uid)); }
        T.orders.forEach(function (o) {
            if (o.instrumentUid !== uid || o.orderType === 'ORDER_TYPE_MARKET') return;
            var p = px(o);
            if (p > 0) out.push({ px: p, kind: 'order', buy: o.direction === 'ORDER_DIRECTION_BUY',
                lots: Math.max(0, (+o.lotsRequested || 0) - (+o.lotsExecuted || 0)) });
        });
        T.stops.forEach(function (o) {
            if (o.instrumentUid !== uid) return;
            var p = A().q2n(o.stopPrice);
            if (p > 0) out.push({ px: p, kind: 'stop', buy: o.direction === 'STOP_ORDER_DIRECTION_BUY',
                lots: +o.lotsRequested || 0,
                tp: o.stopOrderType === 'STOP_ORDER_TYPE_TAKE_PROFIT' });
        });
        T.port.list.forEach(function (p) {
            if (p.uid === uid && p.avg > 0) out.push({ px: p.avg, kind: 'avg', qty: p.qty });
        });
        return out;
    };
    PF.pftLiveBanner = bannerHtml;
    PF.pftTradeReady = tradeReady;
    // пикер конструктора считает слоты ЭТОГО экрана (PF.pftSlotNums) — и лимит
    // ему нужен экранный; сквозной MAX_SLOTS сторожит только выдачу номеров
    PF.pftMaxSlots = MAX_SLOTS_SCREEN;
    // новому экрану нужен свободный номер слота (см. pfxTabSeed в portfolios-dash.js)
    PF.pftNextFreeSlot = nextFreeSlot;
    PF.pftSlotNumsAll = slotNumsAll;
    // Поставить бумагу в слот извне: поиском графика (он ведёт за собой стакан и
    // тикет — см. связку ниже) и лупой полосы экранов, заводящей экран сразу по тикеру
    PF.pftLoadInstrument = function (n, uid, then) { loadInstrument(slotNo(n), uid, then); };
    // ---- СВЯЗКА «график ↔ слот» ВНУТРИ ЭКРАНА ----------------------------
    // Нумерация у графиков своя, у слотов своя, и совпадать они не обязаны
    // (новый экран берёт первые свободные номера из РАЗНЫХ пулов). Парой их
    // делает ПОРЯДОК в раскладке экрана: первый график ходит за первым слотом,
    // второй — за вторым. Выбрал бумагу в любом из них — второй встаёт следом,
    // и тикер не приходится вводить дважды. Лишний график (слотов меньше)
    // остаётся сам по себе, как и лишний слот.
    function screenPair() {
        var slots = [], charts = [];
        ((PF.dashCfg && PF.dashCfg.order) || []).forEach(function (id) {
            var m = /^trade:(?:ob|ticket)(?::(\d+))?$/.exec(id);
            if (m) { var n = slotNo(m[1] || 1); if (slots.indexOf(n) < 0) slots.push(n); }
            var c = /^trade:chart(?::(\d+))?$/.exec(id);
            if (c) { var k = slotNo(c[1] || 1); if (charts.indexOf(k) < 0) charts.push(k); }
        });
        return { slots: slots, charts: charts };
    }
    PF.pftScreenPair = screenPair;
    // парный слот для графика и наоборот (0 — пары нет)
    PF.pftSlotOfChart = function (ch) {
        var p = screenPair(), i = p.charts.indexOf(slotNo(ch));
        return i >= 0 ? (p.slots[i] || 0) : 0;
    };
    PF.pftChartOfSlot = function (n) {
        var p = screenPair(), i = p.slots.indexOf(slotNo(n));
        return i >= 0 ? (p.charts[i] || 0) : 0;
    };
    // ...а дублированию экрана — сразу несколько: nextFreeSlot читает раскладки,
    // и подряд он вернул бы один и тот же номер (новых блоков там ещё нет)
    PF.pftFreeSlots = function (count) {
        var used = slotNumsAll(), out = [];
        for (var i = 1; i <= MAX_SLOTS && out.length < count; i++) if (used.indexOf(i) < 0) out.push(i);
        return out;
    };
    // экран удалили — его бумаги больше нигде не разложены: гасим их состояние,
    // иначе номера считались бы занятыми, а тикеры всплыли бы в новом экране
    PF.pftForgetSlots = function (nums) {
        (nums || []).forEach(function (n) { PF.pftDropSlot(n); });
    };
})();
