// ===== «ПОРТФЕЛИ» · ДАШБОРД-КОНСТРУКТОР (модуль цепочки #pfLazySrc) =====
// Пользовательская раскладка страницы: конфиг dashCfg (пер-вкладочные
// раскладки R8, глобальные пресеты, гейты виджетов), 12-колоночная сетка
// (упаковка, drag+resize, undo), поповер настроек виджета, пикер «Добавить
// виджет» и панель «Раскладки». Виджеты сами живут в СЛЕДУЮЩИХ файлах
// цепочки — их рендеры зовутся через PF.* в момент вызова (к тому времени
// вся цепочка загружена). Интерфейс конструктора — экспорт-блок в конце.
(function () {
    'use strict';
    var PF = window.PF;
    // импорт ядра (уже загружено) — локальные алиасы:
    // ВАЖНО: dq потерялся при дроблении (этап 2, c51872c) — без него падали все
    // dq()-вызовы файла: выбор карточек в пикере (pfl2Pick→pfl2KeepScroll), pfl2SetCat,
    // pflInitPreview, pfl3Repaint, pfdUpdateSaveBtn
    var attr = PF.attr, calcPf = PF.calcPf, clamp = PF.clamp, dayDelta = PF.dayDelta, dq = PF.dq, esc = PF.esc, findPf = PF.findPf, genId = PF.genId, jsArg = PF.jsArg, snaps = PF.snaps, toast = PF.toast, visibleItems = PF.visibleItems;
    // ============================================================
    //  ДАШБОРД-КОНСТРУКТОР — пользовательская раскладка страницы
    // ============================================================
    // Полный конструктор: каждый блок страницы (карточки портфелей, календарь,
    // ставки, история сделок, избранное, сводка) — ячейка единой 12-колоночной
    // сетки .pfd-grid. В режиме правки (кнопка «Конструктор» в шапке) блоки
    // перетаскиваются местами (HTML5 DnD, живой предпросмотр перестановки) и
    // тянутся за правый нижний угол (ширина квантуется в колонки, высота — px).
    // Раскладка живёт в pf_dash_v1 (+ cloud-sync.WATCH — едет за пользователем):
    //   { on, order: ['pf:<id>','cal','fav',…], span: {id: MIN_SPAN..12}, h: {id: px} }
    // Пока on=false — страница рендерится классической двухколоночной вёрсткой.
    // Только десктоп: на ≤1023px всегда обычная колонка (pfdActive()).
    var DASH_KEY = 'pf_dash_v1';
    var PFD_MIN_SPAN = 2;   // минимальная ширина виджета в колонках (и для соседей при «делителе»)
    var PFD_NOTE_COLORS = ['slate', 'blue', 'green', 'amber', 'violet', 'rose'];
    // Заметка нового формата: цвет + список строк (тип text | bullet | check) + необяз.
    // срок (due, timestamp). Нормализуем при загрузке; старую одну строку text режем по
    // \n в строки-абзацы, чтобы ничьи записи не потерялись.
    function pfdNormNote(n) {
        n = n || {};
        var color = PFD_NOTE_COLORS.indexOf(n.color) >= 0 ? n.color : 'amber';   // новая заметка — жёлтая
        var items = [];
        if (Array.isArray(n.items)) {
            n.items.forEach(function (it) {
                if (!it || typeof it !== 'object') return;
                var type = (it.type === 'bullet' || it.type === 'check') ? it.type : 'text';
                items.push({ id: String(it.id || genId('i')), type: type,
                    text: typeof it.text === 'string' ? it.text : '', done: !!it.done });
            });
        } else if (typeof n.text === 'string' && n.text) {
            n.text.split('\n').forEach(function (ln) { items.push({ id: genId('i'), type: 'text', text: ln, done: false }); });
        }
        if (!items.length) items = [{ id: genId('i'), type: 'text', text: '', done: false }];
        var due = (typeof n.due === 'number' && isFinite(n.due)) ? n.due : null;
        // срок может быть ПЕРИОДОМ: dueStart (начало) < due (конец/дедлайн). Держим dueStart
        // только когда он валиден и раньше конца, иначе это обычный однодневный срок.
        var dueStart = (typeof n.dueStart === 'number' && isFinite(n.dueStart) && due != null && n.dueStart < due) ? n.dueStart : null;
        var name = (typeof n.name === 'string') ? n.name.slice(0, 40) : '';   // редактируемый заголовок ('' → «Заметка»)
        var fill = (n.fill === 'full' || n.fill === 'none') ? n.fill : 'edge';   // заливка: кант | вся карточка | без линии
        return { id: String(n.id || genId('n')), color: color, items: items, due: due, dueStart: dueStart, name: name, fill: fill };
    }
    // ---- пресеты высоты S/M/L — МЯГКИЕ ----------------------------------------
    // S задаёт ПОТОЛОК (max-height), L — ПОЛ (min-height), M — высоту по содержимому.
    // Раньше оба были жёсткой height, и у виджетов с коротким контентом (KPI, «Ставки»,
    // «Дивиденды») S = 300px оказывался ВЫШЕ, чем M «по содержимому» ≈ 80–230px, а L = 560
    // ужимал «Календарь» (~610px) — размеры путались местами. Теперь порядок S ≤ M ≤ L
    // соблюдается всегда: S только ужимает высокое, L только растягивает низкое.
    var PFD_H_S = 300, PFD_H_L = 560;
    // ---- ПОЛ ВЫСОТЫ КАРТОЧКИ ПОРТФЕЛЯ = её размер S ---------------------------
    // Карточка портфеля — единственный блок, у которого от высоты зависит НАБОР
    // этажей (cardSizeOf: S/M/L), а самый низкий из них всё-таки не резиновый:
    // герой + пилюля + кривая + подпись занимают 318–324px на любой ширине блока
    // (замерено на span 3/4/12). Ниже этого сжимать уже нечего — блок начинал
    // резать сам S, и сводка ложилась на график («наложение данных»). Поэтому
    // 324 — общий пол: и для тяги за кромку, и для высот из старых раскладок.
    var PFD_PF_MIN_H = 324;
    // заданная высота блока с учётом этого пола (ноль = высота авто, по содержимому)
    function pfdHOf(id) {
        var h = +((PF.dashCfg.h || {})[id]) || 0;
        if (!h || String(id).indexOf('pf:') !== 0) return h;
        // Размер карточки выбран ВРУЧНУЮ (ховер-кнопка S/M/L) → высота блока АВТО:
        // размер ведёт блок, а не наоборот. Свежий выбор чистит cfg.h сам
        // (pfCardSize), а здесь отваливаются высоты из раскладок, сохранённых ДО
        // этого правила, — иначе старый дашборд так и остался бы с обрезанной M.
        if ((PF.dashCfg.sz || {})[id]) return 0;
        return Math.max(h, PFD_PF_MIN_H);
    }
    // Миграция раскладок, сохранённых ДО мягких пресетов: там S/L лежали жёсткой высотой
    // 300/560 без пометки режима. Ровно эти два значения читаем как пресеты (ручной ресайз
    // попадает в них разве что случайно) — иначе старые дашборды остались бы с прежней
    // путаницей «S выше, чем M».
    function pfdMigrHm(c) {
        var hm = (c && c.hm && typeof c.hm === 'object') ? c.hm : {};
        var h = (c && c.h) || {};
        Object.keys(h).forEach(function (id) {
            if (id === 'panel' || hm[id]) return;
            if (+h[id] === PFD_H_S) hm[id] = 'max';
            else if (+h[id] === PFD_H_L) hm[id] = 'min';
        });
        return hm;
    }
    PF.dashCfg = loadDashCfg();   // конфиг АКТИВНОЙ подвкладки (подменяется pfxSyncCfg) — только через PF
    PF.dashEdit = false;        // режим правки (не персистится)
    PF.pfdWantRender = false;   // наш собственный ре-рендер в режиме правки
    function loadDashCfg() {
        try {
            var raw = localStorage.getItem(DASH_KEY);
            var c = JSON.parse(raw || 'null') || {};
            var firstRun = raw == null;   // конфига ещё не было → живая сетка с раскладкой-референсом сразу
            var notes = Array.isArray(c.notes) ? c.notes.filter(function (n) { return n && n.id; }).map(pfdNormNote) : [];
            // миграция старого одиночного cfg.note (строка) → первая заметка нового формата
            if (!notes.length && typeof c.note === 'string' && c.note.trim()) notes = [pfdNormNote({ id: 'nmig', text: c.note })];
            // миграция: раньше дизайн графика хранился флагом capVariant; теперь «Столбцы» —
            // отдельный блок cap2. Если был выбран вариант 'b' и график добавлен — перевешиваем
            // все его ключи (hidden/span/h/col/order) с cap на cap2.
            if (c.capVariant === 'b' && c.hidden && c.hidden.cap === 0) {
                ['hidden', 'span', 'h', 'col'].forEach(function (k) { if (c[k] && c[k].cap != null) { c[k].cap2 = c[k].cap; delete c[k].cap; } });
                if (Array.isArray(c.order)) c.order = c.order.map(function (x) { return x === 'cap' ? 'cap2' : x; });
            }
            return { on: firstRun ? true : !!c.on, order: Array.isArray(c.order) ? c.order : [], span: c.span || {}, h: c.h || {},
                // размер карточки портфеля, выбранный ховер-кнопкой (раунд 4):
                // 'pf:<id>' → 's'|'m'|'l'. Без записи размер следует за высотой блока
                sz: c.sz || {},
                // режим высоты пресетов: 'max' (S — «не выше») / 'min' (L — «не ниже»);
                // без записи высота из h жёсткая (ручной ресайз) — см. pfdHProp
                hm: pfdMigrHm(c),
                hidden: c.hidden || {}, col: c.col || {}, notes: notes,
                allocPf: c.allocPf || 'all',                    // выбранный портфель в «Распределении активов»
                pdPf: c.pdPf || 'all',                          // выбранный портфель в «Составах портфелей»
                thm: (c.thm && typeof c.thm === 'object') ? c.thm : {},   // per-виджет тема ('dark') из пикера
                // ключа corner здесь больше нет: скругление одно на весь проект (14px)
                saved: c.saved || null };                       // снимок сохранённой раскладки (для «Вернуть сохранённую»)
        } catch (e) { return { on: true, order: [], span: {}, h: {}, sz: {}, hm: {}, hidden: {}, col: {}, notes: [], allocPf: 'all', pdPf: 'all', thm: {}, saved: null }; }
    }
    // R9.4: ручной known-список (pfdKnownIds) УДАЛЁН — он молча стирал из конфига
    // любой виджет, который забыли в него дописать (мина для каждого нового
    // виджета). Теперь чистим только ЗАВЕДОМО МЁРТВЫЕ динамические ключи:
    // pf:<id> удалённых портфелей и note:<id> удалённых заметок; всё прочее
    // конфиг сохраняет как есть (несуществующий id просто не рендерится).
    function pfdDeadId(id) {
        if (id === 'pf:*') return false;          // «карточки портфелей скрыты» — см. pfdIsHidden
        if (/^pf:#\d+$/.test(id)) return false;   // позиционный токен пресета — не трогаем
        if (id.indexOf('pf:') === 0) return !findPf(id.slice(3));
        if (id.indexOf('note:') === 0) {
            var nid = id.slice(5);
            return !(PF.dashCfg.notes || []).some(function (n) { return n.id === nid; });
        }
        return false;
    }
    function saveDashCfg() {
        try {
            // чистим ключи удалённых портфелей/заметок — конфиг не копит мусор (и не
            // тащит его в облако через cloud-sync). Скрытые портфели остаются в
            // PF.store.items, их раскладка переживает «скрыть/показать».
            PF.dashCfg.order = (PF.dashCfg.order || []).filter(function (id) { return !pfdDeadId(id); });
            [PF.dashCfg.span, PF.dashCfg.h, PF.dashCfg.sz, PF.dashCfg.hm, PF.dashCfg.hidden, PF.dashCfg.col, PF.dashCfg.thm].forEach(function (m) {
                Object.keys(m || {}).forEach(function (id) { if (pfdDeadId(id)) delete m[id]; });
            });
            // R8: активная раскладка пер-вкладочная. «Обзор» живёт в старом ключе pf_dash_v1
            // (совместимость + cloud-sync), остальные подвкладки — картой pf_dash_tabs_v1.
            if (PF.dashTab === 'overview') localStorage.setItem(DASH_KEY, JSON.stringify(PF.dashCfg));
            else {
                pfTabsStore[PF.dashTab] = PF.dashCfg;
                localStorage.setItem(DASH_TABS_KEY, JSON.stringify(pfTabsStore));
            }
        } catch (e) {}
        // если открыта карточка настройки — держим кнопку «Сохранить/Сохранено» в актуальном
        // состоянии (правка после сохранения снова показывает «Сохранить»)
        try { if (PF.dashEdit) pfdUpdateSaveBtn(); } catch (e) {}
    }

    // ============ R8: ПЕР-ВКЛАДОЧНЫЕ РАСКЛАДКИ ============================
    // У КАЖДОЙ подвкладки (Обзор | Портфели | Аналитика | …) свой полноценный
    // дашборд-конструктор: свои order/span/h/hidden/col/thm/notes/saved. Активный
    // конфиг — всегда переменная PF.dashCfg (весь конструктор работает с ней), а
    // pfxSyncCfg подменяет её при смене подвкладки. PF.dashTab — вкладка активного
    // PF.dashCfg. Новая подвкладка в PF.PFX_TABS работает автоматически: без сида она
    // начинается пустой сеткой с приглашением добавить виджеты.
    var DASH_TABS_KEY = 'pf_dash_tabs_v1';
    PF.dashTab = 'overview';
    var pfTabCfgs = { overview: PF.dashCfg };
    var pfTabsStore = (function () {
        try { var o = JSON.parse(localStorage.getItem(DASH_TABS_KEY) || 'null'); return (o && typeof o === 'object') ? o : {}; }
        catch (e) { return {}; }
    })();
    // конфиг подвкладки: без on
    // (подвкладки всегда живут сеткой — «классического» вида у них нет)
    function normTabCfg(c) {
        c = c || {};
        var notes = Array.isArray(c.notes) ? c.notes.filter(function (n) { return n && n.id; }).map(pfdNormNote) : [];
        return { on: true, order: Array.isArray(c.order) ? c.order : [], span: c.span || {}, h: c.h || {},
            sz: c.sz || {},
            hm: pfdMigrHm(c),
            hidden: c.hidden || {}, col: c.col || {}, thm: (c.thm && typeof c.thm === 'object') ? c.thm : {},
            // name — подпись ЭКРАНА «Торговли» (см. pfxIsTradeTab): имя живёт в самом
            // конфиге, а не отдельным ключом, поэтому едет в облако вместе с раскладкой
            // (pf_dash_tabs_v1 в cloud-sync.WATCH). У прочих подвкладок поле пустует.
            name: (typeof c.name === 'string') ? c.name.slice(0, 40) : '',
            notes: notes, allocPf: c.allocPf || 'all', pdPf: c.pdPf || 'all', saved: c.saved || null };
    }
    // ---- ЭКРАНЫ «ТОРГОВЛИ» ----------------------------------------------
    // Терминал держит бумагу парой «стакан + тикет», и на одной странице их
    // больше 3–4 не помещается. Экран — ещё одна подвкладка того же
    // конструктора: ключ 'trading' (первый, исторический) и 'trading:2',
    // 'trading:3'… у остальных. Раскладки, имена и всё прочее у них уже
    // пер-вкладочные — заводить отдельную модель не потребовалось. Ряд
    // экранов — парящая полоса внизу (js/portfolios-screens.js).
    function pfxIsTradeTab(t) { return t === 'trading' || /^trading:\d+$/.test(String(t)); }
    // номер экрана (первый — 1): им же нумеруется подпись «Экран N» по умолчанию
    function pfxTradeNo(t) { var m = /^trading:(\d+)$/.exec(String(t)); return m ? +m[1] : 1; }
    // экран существует, пока у него есть конфиг (первый — всегда). Экран мог
    // приехать/уехать из облака, поэтому проверяем оба хранилища
    function pfxTradeAlive(t) {
        // скрытый базовый экран (см. pfxTradeTabs) для роутинга мёртв — заход
        // на /trading уводит на первый живой trading:N через pfxEffTab
        if (t === 'trading') return pfxTradeTabs().indexOf('trading') >= 0;
        return pfxIsTradeTab(t) && !!(pfTabCfgs[t] || pfTabsStore[t]);
    }
    // ПОРЯДОК ЭКРАНОВ, заданный перетаскиванием. Отдельный ключ, а не номера в
    // именах: номер вшит в id блоков (trade:ob:2), переименовывать их на каждом
    // перетаскивании — дёшево испортить раскладку. Здесь просто список ключей.
    var TRADE_ORDER_KEY = 'pf_trade_order_v1';
    function pfxTradeOrder() {
        try {
            var a = JSON.parse(localStorage.getItem(TRADE_ORDER_KEY) || '[]');
            return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string'; }) : [];
        } catch (e) { return []; }
    }
    // все экраны — источник правды для полосы и для распределения номеров слотов.
    // Порядок: сперва как расставил человек (pfxTradeOrder), следом новые, ещё
    // не попавшие в список, — по номеру. Так свежесозданный экран всегда виден
    // в хвосте, а не теряется, пока его не тронули.
    function pfxTradeTabs() {
        var set = { trading: 1 };
        [pfTabCfgs, pfTabsStore].forEach(function (m) {
            Object.keys(m || {}).forEach(function (k) { if (pfxIsTradeTab(k)) set[k] = 1; });
        });
        // базовый экран тоже удаляем (владелец 2026-07-31): модель его всегда
        // добавляет сама, поэтому «удалён» — это флаг скрытия. Действует, только
        // пока есть другие экраны: последний экран не удаляется, и когда все
        // trading:N снесли — базовый возвращается сам
        try {
            if (localStorage.getItem(TRADE_BASE_HIDDEN_KEY) === '1' && Object.keys(set).length > 1) delete set.trading;
        } catch (e) {}
        var all = Object.keys(set);
        var order = pfxTradeOrder().filter(function (k) { return set[k]; });
        var rest = all.filter(function (k) { return order.indexOf(k) < 0; })
                      .sort(function (a, b) { return pfxTradeNo(a) - pfxTradeNo(b); });
        return order.concat(rest);
    }
    var TRADE_BASE_HIDDEN_KEY = 'pf_trade_base_hidden';
    // «удалить»/«вернуть» базовый экран — точка для pftScScreenDel сцены
    function pfxTradeBaseHide(on) {
        try {
            if (on) localStorage.setItem(TRADE_BASE_HIDDEN_KEY, '1');
            else localStorage.removeItem(TRADE_BASE_HIDDEN_KEY);
        } catch (e) {}
    }
    // перестановка: двигаем drag ПЕРЕД target (или в самый конец, если target пуст)
    PF.pfxReorderTrade = function (drag, target) {
        if (!drag || drag === target || !pfxIsTradeTab(drag)) return false;
        var list = pfxTradeTabs();                 // текущий полный порядок
        var i = list.indexOf(drag);
        if (i < 0) return false;
        list.splice(i, 1);
        var j = target ? list.indexOf(target) : list.length;
        if (j < 0) j = list.length;
        list.splice(j, 0, drag);
        try { localStorage.setItem(TRADE_ORDER_KEY, JSON.stringify(list)); } catch (e) {}
        return true;
    };
    // сиды подвкладок: [id, col, span] — повторяют прежние статичные раскладки
    // pfxTabBodyHtml, только теперь это стартовая точка конструктора, а не бетон
    var PFX_TAB_SEEDS = {
        // просто и читаемо: сводный список сверху, ниже — полные составы.
        // Кольцо структуры и сводные плитки дублировали те же цифры третий
        // раз — из сида убраны, но доступны из пикера виджетов (pstruct/psum)
        ports: [['plist', 1, 12], ['pdetail', 1, 12]],
        analytics: [['cap', 1, 8], ['alloc', 9, 4], ['yield', 1, 4], ['movers', 5, 4], ['conc', 9, 4], ['assets', 1, 8], ['idx', 9, 4]],
        reports: [['reports', 1, 6], ['snaps', 7, 6]],
        ops: [['trades', 1, 12]],
        settings: [['set:bg', 1, 6], ['set:vis', 7, 6], ['set:layout', 1, 6], ['reports', 7, 6]],
        // «Торговля» (2026-07-19): график — ГЛАВНЫЙ, слева вверху и с заданной
        // высотой; стакан и заявка рядом справа, вплотную друг к другу (клик по
        // цене в стакане кладёт её в тикет — разносить их по краям экрана нельзя);
        // «Мои заявки» — спокойной полосой снизу. Раньше три карточки стояли в ряд,
        // а график шёл под ними во всю ширину и читался пустой полосой.
        // График остаётся defHidden как БЛОК (его копии 2..4 включают руками), но
        // в сиде первый явно показан: без свечей терминал выглядел половиной
        // инструмента, а найти их можно было только в пикере. Библиотеку он тянет
        // лениво. Четвёртый элемент строки сида — высота блока (px), необязателен.
        // РАСКЛАДКА ПО МАКЕТУ 01: график | стакан | заявка одной строкой и док во
        // всю ширину под ними. В макете `.row1{grid-template-columns:1fr 296px 348px}`
        // при кадре ~1280 — это доли 50% / 23% / 27%, то есть 6 / 3 / 3 колонки из
        // двенадцати. Высоты дают пропорцию `1fr 196px`: верхний ряд 480, док 196
        // (в полноэкранном режиме важны именно ДОЛИ — см. pfdFsFill).
        trading: [['trade:chart', 1, 6, 480], ['trade:ob', 7, 3, 480],
                  ['trade:ticket', 10, 3, 480], ['trade:orders', 1, 12, 196]]
    };
    function pfxTabSeed(tab) {
        var cfg = normTabCfg(null);
        // вкладка-портфель (R9): стартует с его карточки «чуть шире узкой» (span 5 —
        // просьба 2026-07-16, было 12); id виджета карточки совпадает с именем вкладки
        // ('pf:<id>'). «Распределение активов», если его добавят из пикера, сразу
        // смотрит на этот портфель (allocPf). Рядом рендерится обучающий «теневой
        // виджет» добавления (см. pfdBodyHtml → pfxGhostClick).
        if (pfxIsPfTab(tab)) {
            // Сид вкладки-портфеля (просьба 2026-08-05, вторая правка) — ОДИН виджет
            // «Составы портфелей» про этот портфель во всю ширину. Карточки портфеля
            // здесь больше нет: «Штурманская» показывает те же капитал, доход и
            // доходность своей колонкой, а действия (ребаланс, настройки, снимки)
            // живут в её шапке — две карточки об одном портфеле дублировали друг друга.
            cfg.order.push('pdetail'); cfg.col.pdetail = 1; cfg.span.pdetail = 12; cfg.hidden.pdetail = 0;
            cfg.hidden[tab] = 1;       // карточка портфеля выключена, но её можно вернуть из пикера
            cfg.allocPf = tab.slice(3);
            cfg.pdPf = tab.slice(3);
            return cfg;
        }
        // НОВЫЙ экран «Торговли»: та же раскладка, что у первого (график | стакан |
        // заявка), но по СВОЕЙ бумаге — блокам выдаётся свободный номер слота и своя
        // копия графика. Иначе второй экран показывал бы тот же тикер, что первый:
        // состояние слота общее по номеру, а не по экрану. «Мои заявки» — виджет
        // счёта, а не бумаги: он одинаков на всех экранах, поэтому просто повторён.
        if (pfxIsTradeTab(tab) && tab !== 'trading') {
            var sn = PF.pftNextFreeSlot ? PF.pftNextFreeSlot() : 0;
            var cn = PF.pfcNextFreeChart ? PF.pfcNextFreeChart() : 0;
            var sfx = sn > 1 ? ':' + sn : '', csfx = cn > 1 ? ':' + cn : '';
            var rows = [];
            // те же доли макета, что у первого экрана — раскладка одна на все
            if (cn) rows.push(['trade:chart' + csfx, 1, 6, 480]);
            if (sn) rows.push(['trade:ob' + sfx, 7, 3, 480], ['trade:ticket' + sfx, 10, 3, 480]);
            rows.push(['trade:orders', 1, 12, 196]);
            rows.forEach(function (r) {
                cfg.order.push(r[0]); cfg.col[r[0]] = r[1]; cfg.span[r[0]] = r[2]; cfg.hidden[r[0]] = 0;
                if (r[3]) cfg.h[r[0]] = r[3];
            });
            return cfg;
        }
        (PFX_TAB_SEEDS[tab] || []).forEach(function (r) {
            cfg.order.push(r[0]); cfg.col[r[0]] = r[1]; cfg.span[r[0]] = r[2]; cfg.hidden[r[0]] = 0;
            if (r[3]) cfg.h[r[0]] = r[3];   // высота из сида — необязательный 4-й элемент
        });
        return cfg;
    }
    function dashCfgFor(tab) {
        if (!pfTabCfgs[tab]) {
            var c = pfTabsStore[tab] ? normTabCfg(pfTabsStore[tab]) : pfxTabSeed(tab);
            // мягкая миграция R9.1: НЕТРОНУТЫЙ старый сид вкладки-портфеля (одна карточка
            // во всю ширину, больше ничего) сужается до нового сида span 5; любая правка
            // пользователя (виджеты, заметки, другой span) конфиг от миграции уводит
            if (pfxIsPfTab(tab) && pfTabsStore[tab] && c.order.length === 1 && c.order[0] === tab &&
                +c.span[tab] === 12 && !c.notes.length) c.span[tab] = 5;
            // мягкая миграция 2026-08-05: НЕТРОНУТЫЙ сид вкладки-портфеля получает
            // «Составы» во всю ширину, а карточку портфеля гасит — как у свежего сида
            // выше. Явный выбор пользователя миграцию отменяет: удалённый корзиной
            // pdetail (hidden=1), «Очистить подвкладку» (cleared), заметки или любая
            // своя раскладка (лишние виджеты) остаются как есть.
            if (pfxIsPfTab(tab) && pfTabsStore[tab] && !c.cleared && !c.notes.length) {
                var onlyOwn = c.order.length === 1 && c.order[0] === tab;
                var ownPlusPd = c.order.length === 2 && c.order.indexOf(tab) >= 0 && c.order.indexOf('pdetail') >= 0;
                if ((onlyOwn || ownPlusPd) && !c.hidden.pdetail) {
                    if (c.order.indexOf('pdetail') < 0) c.order.push('pdetail');
                    c.col.pdetail = 1; c.span.pdetail = 12; c.hidden.pdetail = 0;
                    c.hidden[tab] = 1;   // карточка портфеля — прочь со своей же вкладки
                    if (!c.pdPf || c.pdPf === 'all') c.pdPf = tab.slice(3);
                }
            }
            // та же мягкая миграция для «Торговли»: НЕТРОНУТЫЙ старый сид (ровно
            // три карточки терминала) получает график во всю ширину. Любая правка
            // раскладки — свои слоты, другой порядок, заметки — миграцию отменяет:
            // чужую расстановку виджетов трогать нельзя
            if (tab === 'trading' && pfTabsStore[tab] && c.order.length === 3 && !c.notes.length &&
                c.order[0] === 'trade:ob' && c.order[1] === 'trade:ticket' && c.order[2] === 'trade:orders' &&
                !c.hidden['trade:chart']) {
                c.order.push('trade:chart'); c.col['trade:chart'] = 1; c.span['trade:chart'] = 12; c.hidden['trade:chart'] = 0;
            }
            pfTabCfgs[tab] = c;
        }
        return pfTabCfgs[tab];
    }
    // вкладка-портфель (R9): динамическая подвкладка 'pf:<id>' с дашбордом одного
    // портфеля — открывается кликом по строке «Моих портфелей» (см. pfxOpenPf)
    function pfxIsPfTab(t) { return typeof t === 'string' && t.indexOf('pf:') === 0; }
    // эффективная подвкладка: на мобильном и без портфелей всё живёт «Обзором»
    function pfxEffTab() {
        var t = (typeof PF.pfxTab === 'string') ? PF.pfxTab : 'overview';
        if (t === 'overview' || !PF.store.items.length || !PF.pfxWide()) return 'overview';
        // вкладка-портфель живёт, пока портфель существует. R9.2: у СКРЫТОГО
        // портфеля вкладка живёт тоже — «скрыть» убирает его с «Обзора» и из
        // сводок, а открытая вкладка остаётся единственным местом, где он виден.
        // Правило «один видимый — без вкладки (его дашборд и есть „Обзор“)»
        // касается только видимых портфелей.
        if (pfxIsPfTab(t)) {
            var p = findPf(t.slice(3));
            return (p && (p.hidden || visibleItems().length >= 2)) ? t : 'overview';
        }
        // экран «Торговли» мог исчезнуть (удалили его здесь или на другом
        // устройстве — раскладки едут через облако): возвращаемся на первый,
        // а не показываем пустую сетку с чужим именем
        if (pfxIsTradeTab(t) && !pfxTradeAlive(t)) {
            // мёртвый экран (удалили здесь или на другом устройстве) и скрытый
            // базовый: уходим на первый живой экран «Торговли»
            var alive = pfxTradeTabs();
            return alive[0] || 'trading';
        }
        return t;
    }
    function pfxSyncCfg() {
        var t = pfxEffTab();
        if (t === PF.dashTab) return;
        PF.dashTab = t;
        PF.dashCfg = dashCfgFor(t);
        pfdUndoStack.length = 0;   // undo-стек не должен уносить снимок на чужую вкладку
        pfl2OptMap = {};   // дефолты опций пикера зависят от вкладки (портфель «Составов»)
        try { window.pfdCfgClose(); } catch (e) {}
    }
    function pfxTabLabel(t) {
        if (pfxIsPfTab(t)) { var p = findPf(t.slice(3)); return p ? p.name : 'Портфель'; }
        if (pfxIsTradeTab(t) && t !== 'trading') return pfxTradeName(t);
        for (var i = 0; i < PF.PFX_TABS.length; i++) if (PF.PFX_TABS[i][0] === t) return PF.PFX_TABS[i][1];
        return 'Обзор';
    }
    // Имя ТЕКУЩЕЙ подвкладки — для крошки в шапке («Портфели · Обзор»),
    // её собирает renderHeaderBadge в js/sidebar.js
    PF.pfxCrumb = function () {
        try { return pfxTabLabel(pfxEffTab()); } catch (e) { return ''; }
    };
    // подпись экрана: своё имя из конфига или «Экран N» по номеру ключа
    function pfxTradeName(t) {
        var c = pfTabCfgs[t] || pfTabsStore[t];
        var nm = c && typeof c.name === 'string' ? c.name.trim() : '';
        return nm || ('Экран ' + pfxTradeNo(t));
    }
    // переименовать экран «Торговли» (владелец 2026-07-23): имя живёт в самом
    // конфиге раскладки (normTabCfg.name), поэтому уезжает в облако вместе с
    // ней (pf_dash_tabs_v1 в cloud-sync.WATCH). Пустое имя возвращает подпись
    // «Экран N» по умолчанию — см. pfxTradeName выше
    PF.pfxRenameTrade = function (t, name) {
        if (!pfxIsTradeTab(t)) return false;
        var c = dashCfgFor(t);                    // создаст сид, если конфига ещё нет
        c.name = String(name == null ? '' : name).trim().slice(0, 40);
        if (PF.dashTab === t) saveDashCfg();      // активный экран — штатный путь
        else {
            // неактивный: PF.dashCfg чужой, пишем карту вкладок напрямую
            pfTabsStore[t] = c;
            try { localStorage.setItem(DASH_TABS_KEY, JSON.stringify(pfTabsStore)); } catch (e) {}
        }
        return true;
    };
    // удалить раскладку подвкладки (экран «Торговли», вкладка-портфель): из памяти,
    // из хранилища и из localStorage. Тот же порядок, что у pfxDropPfTab
    function pfxDropTabCfg(t) {
        delete pfTabCfgs[t];
        if (pfTabsStore[t]) {
            delete pfTabsStore[t];
            try { localStorage.setItem(DASH_TABS_KEY, JSON.stringify(pfTabsStore)); } catch (e) {}
        }
    }

    // ============ ГЛОБАЛЬНЫЕ ПРЕСЕТЫ РАСКЛАДКИ ============================
    // Пресет — портативный снимок раскладки дашборда (какие блоки показаны, их
    // размеры и расстановка). Задаёт админ/владелец, ВЫБИРАЮТ все пользователи в
    // «настройках раскладки». Хранится в Supabase app_config (ключ 'pf_presets',
    // value = { presets:[{id,name,snap,at,by}] }): читают ВСЕ (RLS select=true),
    // пишет только is_admin(). Карточки портфелей в снимке шаблонизируются позиционно
    // (pf:#0, pf:#1…) — у каждого свои id, при применении токены подставляются в его
    // реальные портфели по порядку. Личные заметки в пресет НЕ попадают. Локальный
    // кэш — pf_presets_cache_v1 (ВНЕ cloud-sync.WATCH: конфиг общий, не пер-юзерный).
    var PRESETS_KEY = 'pf_presets';
    var PRESETS_CACHE = 'pf_presets_cache_v1';
    var PRESETS_REFRESH_MS = 90000;
    // pfPresetList — общие пресеты [{id,name,snap,at,by}]; pfBaseMap — БАЗОВАЯ раскладка по
    // числу видимых портфелей { "1": snap, "2": snap… } (снимки шаблонизированы pf:#0…). Оба
    // в том же app_config-ключе 'pf_presets' (value = { presets, bases }).
    var pfPresetList = [], pfBaseMap = {};
    (function () { var c = loadPresetCache(); pfPresetList = c.presets; pfBaseMap = c.bases; })();
    var pfPresetsFetchedAt = 0, pfPresetsFetching = false, pfPresetsSaving = false;
    function loadPresetCache() {
        try { var c = JSON.parse(localStorage.getItem(PRESETS_CACHE) || 'null') || {};
            return { presets: Array.isArray(c.presets) ? c.presets : [], bases: (c.bases && typeof c.bases === 'object') ? c.bases : {} };
        } catch (e) { return { presets: [], bases: {} }; }
    }
    function savePresetCache() {
        try { localStorage.setItem(PRESETS_CACHE, JSON.stringify({ presets: pfPresetList, bases: pfBaseMap, at: Date.now() })); } catch (e) {}
    }
    // R9: у вкладок-портфелей пресеты и базовая ОБЩИЕ (один ключ 'pftab' на все):
    // раскладка, собранная на одной такой вкладке, подходит любой другой — карточка
    // «своего» портфеля шаблонизируется позиционно в pf:#0 (см. pfPresetTemplate).
    // Экраны «Торговли» делят пресеты и базовую раскладку одним ключом 'trading',
    // как вкладки-портфели — ключом 'pftab': расстановка терминала (где стакан, где
    // график, какой ширины) от экрана не зависит и собирается один раз на всех
    function pfPresetTabKey() {
        if (pfxIsPfTab(PF.dashTab)) return 'pftab';
        return pfxIsTradeTab(PF.dashTab) ? 'trading' : PF.dashTab;
    }
    // R8: базовая раскладка пер-вкладочная. Для «Обзора» ключ — ЧИСЛО видимых портфелей
    // (как исторически, свои базовые на 1/2/3… портфеля), для подвкладок — имя вкладки.
    function pfBaseKey() { return PF.dashTab === 'overview' ? String(visibleItems().length) : pfPresetTabKey(); }
    function pfBaseFor() { return (pfBaseMap || {})[pfBaseKey()] || null; }
    // пресеты ТЕКУЩЕЙ подвкладки (у старых пресетов поля tab нет — они обзорные);
    // с гейтом: скрытые админом (hid) обычный пользователь не видит, админ видит все
    function pfPresetsOfTab() { return pfPresetList.filter(function (p) { return (p.tab || 'overview') === pfPresetTabKey(); }); }
    function pfPresetsVisible() {
        var admin = pfIsAdmin();
        return pfPresetsOfTab().filter(function (p) { return admin || !p.hid; });
    }
    function pfSupa() { return window.supa; }
    function pfCloudOn() { return !!(pfSupa() && pfSupa().enabled); }
    function pfIsAdmin() { return !!(pfSupa() && pfSupa().isAdmin && pfSupa().isAdmin()); }
    // читаем список пресетов из облака (троттлинг); по приходу освежаем кэш и поповер
    function pfPresetsFetch(force) {
        if (!pfCloudOn() || pfPresetsFetching) return;
        if (!force && Date.now() - pfPresetsFetchedAt < PRESETS_REFRESH_MS) return;
        pfPresetsFetching = true;
        pfSupa().client.from('app_config').select('value').eq('key', PRESETS_KEY).limit(1)
            .then(function (res) {
                pfPresetsFetching = false;
                if (res.error) return;
                pfPresetsFetchedAt = Date.now();
                var v = (res.data && res.data[0] && res.data[0].value) || {};
                pfPresetList = Array.isArray(v.presets) ? v.presets.filter(function (p) { return p && p.id && p.snap; }) : [];
                pfBaseMap = (v.bases && typeof v.bases === 'object') ? v.bases : {};
                savePresetCache();
                try { updateLayoutBtn(); } catch (e) {}
                try { pfl3Repaint(); } catch (e) {}
            }, function () { pfPresetsFetching = false; });
    }
    // сохранить список в облако (только админ/владелец). Локально применяем сразу.
    function pfPresetsPersist(okMsg) {
        if (!pfIsAdmin()) { toast('Пресеты задаёт администратор', true); return; }
        savePresetCache();
        try { updateLayoutBtn(); } catch (e) {}
        try { pfl3Repaint(); } catch (e) {}
        if (!pfCloudOn() || pfPresetsSaving) return;
        pfPresetsSaving = true;
        var uid = (pfSupa().session && pfSupa().session.user) ? pfSupa().session.user.id : null;
        pfSupa().client.from('app_config').upsert({ key: PRESETS_KEY, value: { presets: pfPresetList, bases: pfBaseMap }, updated_by: uid }, { onConflict: 'key' })
            .then(function (res) {
                pfPresetsSaving = false;
                if (res.error) { toast((pfSupa().errRu ? pfSupa().errRu(res.error) : 'Не удалось сохранить пресет'), true); return; }
                pfPresetsFetchedAt = Date.now();
                try { pfSupa().logEvent && pfSupa().logEvent('pf_preset_save', { n: pfPresetList.length }); } catch (e) {}
                if (okMsg) toast(okMsg);
            }, function () { pfPresetsSaving = false; toast('Не удалось сохранить пресет', true); });
    }
    // ============ ВИДИМОСТЬ ВИДЖЕТОВ КАТАЛОГА (админ/владелец) ================
    // Админ может скрыть любой виджет из пикера «Добавить виджет» у ВСЕХ обычных
    // пользователей: глаз на карточке пикера. Конфиг общий — app_config (ключ
    // 'widget_gates', value = { hidden: { <id виджета>: 1 } }): читают все (RLS
    // select=true), пишет только is_admin(). Кэш — widget_gates_cache_v1 (ВНЕ
    // cloud-sync.WATCH: конфиг общий, не пер-юзерный). Админ видит скрытые
    // карточки приглушёнными с бейджем «скрыт у всех» — и может вернуть.
    var WGATES_KEY = 'widget_gates';
    var WGATES_CACHE = 'widget_gates_cache_v1';
    var pfWGates = (function () {
        try { var c = JSON.parse(localStorage.getItem(WGATES_CACHE) || 'null') || {}; return (c.hidden && typeof c.hidden === 'object') ? c.hidden : {}; }
        catch (e) { return {}; }
    })();
    var pfWGatesFetchedAt = 0, pfWGatesFetching = false;
    function pfWGatesSaveCache() {
        try { localStorage.setItem(WGATES_CACHE, JSON.stringify({ hidden: pfWGates, at: Date.now() })); } catch (e) {}
    }
    function pfWGatesFetch(force) {
        if (!pfCloudOn() || pfWGatesFetching) return;
        if (!force && Date.now() - pfWGatesFetchedAt < PRESETS_REFRESH_MS) return;
        pfWGatesFetching = true;
        pfSupa().client.from('app_config').select('value').eq('key', WGATES_KEY).limit(1)
            .then(function (res) {
                pfWGatesFetching = false;
                if (res.error) return;
                pfWGatesFetchedAt = Date.now();
                var v = (res.data && res.data[0] && res.data[0].value) || {};
                pfWGates = (v.hidden && typeof v.hidden === 'object') ? v.hidden : {};
                pfWGatesSaveCache();
                if (PF.dashEdit) pfl2Paint(['cats', 'main']);   // пикер открыт — освежаем каталог
            }, function () { pfWGatesFetching = false; });
    }
    window.pfl2GateToggle = function (id, ev) {
        if (ev) ev.stopPropagation();
        if (!pfIsAdmin()) return;
        if (pfWGates[id]) delete pfWGates[id]; else pfWGates[id] = 1;
        var nowHidden = !!pfWGates[id];
        pfWGatesSaveCache();
        pfl2Paint(['cats', 'main']);
        if (!pfCloudOn()) { toast('Без облака скрытие действует только на этом устройстве', true); return; }
        var uid = (pfSupa().session && pfSupa().session.user) ? pfSupa().session.user.id : null;
        pfSupa().client.from('app_config').upsert({ key: WGATES_KEY, value: { hidden: pfWGates }, updated_by: uid }, { onConflict: 'key' })
            .then(function (res) {
                if (res.error) { toast((pfSupa().errRu ? pfSupa().errRu(res.error) : 'Не удалось сохранить видимость виджета'), true); return; }
                pfWGatesFetchedAt = Date.now();
                toast(nowHidden ? 'Виджет скрыт у пользователей' : 'Виджет снова виден всем');
            }, function () { toast('Не удалось сохранить видимость виджета', true); });
    };

    // ---- шаблонизация: снимок раскладки → портативный (карточки портфелей позиционно) ----
    function pfPresetTemplate(snap) {
        snap = snap || {};
        var order = (snap.order || []).slice();
        var map = {}, i = 0;
        // R9: на вкладке-портфеле её «хозяин» — всегда pf:#0 (id виджета карточки
        // совпадает с именем вкладки), чтобы пресет с любой такой вкладки на любой
        // другой подставил именно ЕЁ портфель, а не первый по порядку
        if (pfxIsPfTab(PF.dashTab)) map[PF.dashTab] = 'pf:#' + (i++);
        order.forEach(function (id) { if (id.indexOf('pf:') === 0 && !map[id]) map[id] = 'pf:#' + (i++); });
        var tok = function (id) { return map[id] || id; };
        var isNote = function (id) { return id.indexOf('note:') === 0; };
        function remap(m) { var o = {}; Object.keys(m || {}).forEach(function (k) { if (!isNote(k)) o[tok(k)] = m[k]; }); return o; }
        return { order: order.filter(function (id) { return !isNote(id); }).map(tok),
            span: remap(snap.span), h: remap(snap.h), hm: remap(snap.hm), hidden: remap(snap.hidden),
            col: remap(snap.col), allocPf: 'all' };
    }
    // ---- инстанцирование: портативный пресет → раскладка для ЭТОГО пользователя ----
    function pfPresetInstantiate(snap) {
        snap = snap || {};
        var real = visibleItems().map(function (p) { return 'pf:' + p.id; });
        // R9: на вкладке-портфеле pf:#0 — портфель ЭТОЙ вкладки, прочие номера —
        // остальные видимые по порядку (зеркало pfPresetTemplate)
        if (pfxIsPfTab(PF.dashTab)) real = [PF.dashTab].concat(real.filter(function (id) { return id !== PF.dashTab; }));
        function sub(id) { var m = /^pf:#(\d+)$/.exec(id); if (!m) return id; var idx = +m[1]; return idx < real.length ? real[idx] : null; }
        var order = [], seen = {};
        (snap.order || []).forEach(function (id) { var r = sub(id); if (r && !seen[r]) { order.push(r); seen[r] = 1; } });
        function remap(m) { var o = {}; Object.keys(m || {}).forEach(function (k) { var r = sub(k); if (r) o[r] = m[k]; }); return o; }
        var span = remap(snap.span), h = remap(snap.h), hm = remap(snap.hm), hidden = remap(snap.hidden), col = remap(snap.col);
        // портфелей БОЛЬШЕ, чем в пресете — не теряем: добавляем хвост карточек дефолтным размером
        real.forEach(function (id) { if (!seen[id]) { order.push(id); if (span[id] == null) span[id] = 4; } });
        // личные заметки пользователя сохраняем — их блоки дописываем в конец
        (PF.dashCfg.notes || []).forEach(function (n) { var id = 'note:' + n.id; if (order.indexOf(id) === -1) order.push(id); });
        return { order: order, span: span, h: h, hm: hm, hidden: hidden, col: col, allocPf: snap.allocPf || 'all' };
    }
    // структурная подпись раскладки (без заметок) — для отметки «активен» у пресета
    function pfStructSig(c) {
        var keep = function (k) { return k.indexOf('note:') !== 0; };
        function m(o) { var r = {}; Object.keys(o || {}).filter(keep).sort().forEach(function (k) { r[k] = o[k]; }); return r; }
        return JSON.stringify([(c.order || []).filter(keep), m(c.span), m(c.h), m(c.hidden), m(c.col), c.allocPf || 'all']);
    }
    function pfPresetActive(p) {
        try { return pfStructSig(pfPresetInstantiate(p.snap)) === pfStructSig(PF.dashCfg); } catch (e) { return false; }
    }
    // мини-эскиз раскладки пресета: 12-колоночная схема блоков (span/col/скрытия как в реальной
    // упаковке) — чтобы вид был понятен без применения, а не только по названию
    function pfPresetThumbSvg(snap) {
        snap = snap || {};
        var META = {
            fav: { l: 'Избранное', h: 3 }, cal: { l: 'Календарь', h: 3 }, sum: { l: 'Сводка', h: 2 },
            panel: { l: 'Панель', h: 1 }, rates: { l: 'Ставки', h: 1 }, trades: { l: 'Сделки', h: 2 },
            'kpi:cap': { l: 'Капитал', h: 1 }, 'kpi:day': { l: 'За день', h: 1 }, 'kpi:next': { l: 'Выплата', h: 1 },
            'ov:stage': { l: 'Капитал', h: 3.4 }, 'ov:comp': { l: 'Состав', h: 5.4 }, 'ov:pay': { l: 'Выплаты', h: 2 },
            cap: { l: 'График', h: 2 }, cap2: { l: 'График', h: 2 }, heat: { l: 'Карта', h: 2.4 },
            news: { l: 'Новости', h: 2 }, alloc: { l: 'Активы', h: 2 },
            divs: { l: 'Дивиденды', h: 2 }, calm: { l: 'Месяц', h: 2.4 }, assets: { l: 'Активы', h: 2.4 },
            ops: { l: 'Операции', h: 2 }, yield: { l: 'Доходность', h: 2 }, snaps: { l: 'Снимки', h: 2.4 },
            movers: { l: 'Лидеры', h: 2 }, idx: { l: 'Рынок', h: 2 }, passive: { l: 'Доход', h: 2 },
            conc: { l: 'Диверс.', h: 2 }, plist: { l: 'Портфели', h: 2.6 }, pstruct: { l: 'Структура', h: 2.4 },
            psum: { l: 'Сводные', h: 2.4 }, pdetail: { l: 'Составы', h: 3 }, reports: { l: 'Отчёты', h: 2.4 },
            'set:vis': { l: 'Видимость', h: 2 }, 'set:layout': { l: 'Раскладки', h: 2 },
            'set:bg': { l: 'Фон', h: 2 }
        };
        var DEFSPAN = { fav: 4, cal: 8, sum: 4, panel: 12, rates: 12, trades: 12,
            'ov:stage': 8, 'ov:comp': 4, 'ov:pay': 3,
            'kpi:cap': 4, 'kpi:day': 4, 'kpi:next': 4, cap: 6, cap2: 6, heat: 6, news: 6, alloc: 4,
            divs: 4, calm: 4, assets: 4, ops: 4, yield: 4, snaps: 6, movers: 4, idx: 4, passive: 4, conc: 4,
            plist: 12, pstruct: 6, psum: 6, pdetail: 12, reports: 6,
            'set:vis': 6, 'set:layout': 6, 'set:bg': 6 };
        function meta(id) {
            if (id.indexOf('pf:') === 0) { var m = /pf:#?(\d+)/.exec(id); return { l: 'П' + ((m ? +m[1] : 0) + 1), h: 3, cls: 'pf' }; }
            if (id.indexOf('note:') === 0) return { l: 'Заметка', h: 1.5, cls: 'note' };
            var x = META[id]; return { l: x ? x.l : id, h: x ? x.h : 2, cls: 'w' };
        }
        function defSpan(id) { if (id.indexOf('pf:') === 0) return 4; if (id.indexOf('note:') === 0) return 4; return DEFSPAN[id] || 6; }
        var hidden = snap.hidden || {}, spanM = snap.span || {}, colM = snap.col || {};
        var order = (snap.order || []).filter(function (id) { return !hidden[id]; });
        if (!order.length) return '';
        var COLS = 12, bottom = [], i; for (i = 0; i < COLS; i++) bottom[i] = 0;
        var placed = order.map(function (id) {
            var mt = meta(id);
            var span = Math.max(PFD_MIN_SPAN, Math.min(COLS, spanM[id] || defSpan(id)));
            var x, c, k, yy;
            if (colM[id]) { x = Math.max(0, Math.min(COLS - span, colM[id] - 1)); }
            else { x = 0; var bestY = Infinity; for (c = 0; c <= COLS - span; c++) { yy = 0; for (k = c; k < c + span; k++) yy = Math.max(yy, bottom[k]); if (yy < bestY) { bestY = yy; x = c; } } }
            var y = 0; for (k = x; k < x + span; k++) y = Math.max(y, bottom[k]);
            for (k = x; k < x + span; k++) bottom[k] = y + mt.h;
            return { x: x, y: y, w: span, h: mt.h, l: mt.l, cls: mt.cls };
        });
        var totalH = 0; for (i = 0; i < COLS; i++) totalH = Math.max(totalH, bottom[i]); if (!totalH) totalH = 1;
        var CW = 22, CH = 15, GAP = 3, PAD = 4;
        var W = COLS * CW + PAD * 2, H = totalH * CH + PAD * 2;
        var body = placed.map(function (p) {
            var x = PAD + p.x * CW + GAP / 2, y = PAD + p.y * CH + GAP / 2;
            var w = p.w * CW - GAP, h = p.h * CH - GAP;
            var label = (w > 28 && h > 10) ? '<text x="' + (x + w / 2).toFixed(1) + '" y="' + (y + h / 2).toFixed(1) + '" class="pft-tx">' + esc(p.l) + '</text>' : '';
            return '<g class="pft-b pft-' + p.cls + '"><rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3"/>' + label + '</g>';
        }).join('');
        return '<svg viewBox="0 0 ' + W + ' ' + H.toFixed(1) + '" class="pfl-thumb-svg" preserveAspectRatio="xMidYMid meet">' + body + '</svg>';
    }

    function pfdActive() {
        if (!PF.dashCfg.on && !PF.dashEdit) return false;
        try { if (window.matchMedia('(max-width: 1023px)').matches) return false; } catch (e) {}
        return visibleItems().length > 0;
    }
    // Сетка показана на десктопе → блоки ЖИВЫЕ: перетаскивание (за грип-ручку),
    // ресайз (за кромки/уголок), скрытие и удаление доступны ВСЕГДА, без входа в
    // отдельный режим. PF.dashEdit теперь означает лишь «открыт тулбокс Конструктора»
    // (панель «Добавить виджет / Отменить / Вернуть стандартную»).
    function pfdLive() { return pfdActive(); }
    // Идёт жест — активное перетаскивание или ресайз. На это время фоновые
    // ре-рендеры (котировки приходят пачками) глушим: innerHTML-своп оборвал бы
    // жест на полпути. pfdDragEl/pfdRsCancel объявлены ниже (var-хойстинг), к
    // моменту вызова (пользовательское взаимодействие) уже инициализированы.
    function pfdBusy() { return !!(pfdDragEl || pfdRsCancel); }
    // «Тихое окно» после жеста: pfdEndDrag сбрасывает pfdDragEl сразу, но карточка ещё
    // доигрывает — призрак летит в слот (~180мс), соседи съезжаются FLIP-ом (~240мс).
    // Полный своп в этот момент обрывает анимацию на полукадре: визуально карточка
    // моргает и «прыгает». Держим фоновые перерисовки до конца анимаций.
    var pfdCalmUntil = 0;
    function pfdCalm(ms) { pfdCalmUntil = Date.now() + (ms || 320); }
    // Можно ли сейчас делать ФОНОВЫЙ полный своп (жест / открытый пикер / хвост анимации).
    function pfdQuiet() { return pfdBusy() || PF.dashEdit || Date.now() < pfdCalmUntil; }
    // Ре-рендер, инициированный самим конструктором: во время жеста/открытого
    // пикера фоновые перерисовки глушатся — этот флаг их пропускает.
    function pfdRerender() { PF.pfdWantRender = true; PF.renderSmooth(); }

    // ---- masonry-упаковка: короткие блоки подтягиваются вверх в чужой зазор ----
    // CSS-grid делает ряд по высоте самого высокого блока — под коротким соседом
    // зияет дыра. CSS-masonry в Chrome ещё нет, поэтому раскладываем сами: каждому
    // блоку ставим ЯВНЫЕ grid-column-start и grid-row (в px, при grid-auto-rows:1px),
    // жадно кладя его в колонку(и) с наименьшим текущим «дном». Блоки остаются
    // grid-элементами — drag/resize/FLIP работают как прежде, меняется только место.
    // align-items:start уже держит природную высоту, offsetHeight даёт её независимо
    // от текущего grid-row, поэтому мерить можно без сброса. Вся геометрия в CSS-px
    // (offset*/clientWidth + grid-auto-rows:1px) — один координатный простор, zoom
    // делить не нужно (в отличие от призрака драга, что уходит в визуальные px).
    var pfdPackRaf = 0;
    var pfdRO = null;
    function pfdSpanOf(item, colW, gap) {
        var s = /span\s+(\d+)/.exec(item.style.gridColumn || '');
        if (s) return clamp(+s[1], 1, 12);
        return clamp(Math.round((item.offsetWidth + gap) / (colW + gap)), 1, 12);
    }
    // Разбор фактического места блока в сетке (после pfdPack проставил grid-column/row):
    // {col0, span, right0, row0, row1} в 0-базовых колонках/строках. null — если не размещён.
    function pfdGridRect(item) {
        var mc = /^\s*(\d+)\s*\/\s*span\s*(\d+)/.exec(item.style.gridColumn || '');
        if (!mc) return null;
        var col0 = +mc[1] - 1, span = +mc[2];
        var mr = /^\s*(\d+)\s*\/\s*span\s*(\d+)/.exec(item.style.gridRow || '');
        var row0 = mr ? +mr[1] - 1 : 0, rowSpan = mr ? +mr[2] : 1;
        return { col0: col0, span: span, right0: col0 + span, row0: row0, row1: row0 + rowSpan };
    }
    function pfdPack() {
        pfdPackRaf = 0;
        var grid = document.getElementById('pfdGrid');
        if (!grid) return;
        // Без masonry раскладку держит CSS — упаковывать нечего, но ширина блоков
        // изменилась, и карте рынка нужно перерисовать плитки.
        if (!grid.classList.contains('pfd-masonry')) { PF.pfdHeatRepaintSoon(); return; }
        var items = Array.prototype.filter.call(grid.children, function (el) {
            return el.classList && el.classList.contains('pfd-item') && !pfdInPair(el);
        });
        if (!items.length) return;
        var gap = parseFloat(getComputedStyle(grid).columnGap) || 16;
        var colW = (grid.clientWidth - gap * 11) / 12;
        var bottom = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        var colPref = PF.dashCfg.col || {};
        // ПОЛНОЭКРАННЫЙ РЕЖИМ. Пакер и так считает всё в «строках» сетки, а строка
        // равна пикселю (grid-auto-rows: 1px) — значит растянуть раскладку на всю
        // высоту можно, НЕ трогая упаковку: достаточно поменять размер строки.
        // МЕРИТЬ НАДО БЕЗ РАСТЯЖКИ. Растянутый блок мерит собственную растянутую
        // высоту — замер становится вырожденным (1px → span 1 → снова 1px, сетка
        // схлопывается в нитку). Поэтому на время замера снимаем и растяжку, и
        // масштаб строки: тогда offsetHeight отдаёт ПРОЕКТНУЮ высоту (inline из
        // cfg.h либо натуральную по содержимому), от которой и считаются доли.
        var fs = grid.classList.contains('pfd-fs');
        var placed = [];
        if (fs) {
            grid.classList.add('pfd-fs-measure');
            grid.style.setProperty('--pft-row', '1px');
            void grid.offsetHeight;   // заставляем применить ДО замеров ниже
        }
        // ширина колонок изменилась → натуральная высота блока другая: мягкие пресеты
        // пересматривают решение перед каждой упаковкой (в полноэкранном режиме высоту
        // всё равно диктует растяжка — там подгонка не нужна)
        if (!fs) items.forEach(function (item) { pfdSoftFit(item, item.getAttribute('data-pfd')); });
        items.forEach(function (item) {
            var span = pfdSpanOf(item, colW, gap);
            var h = Math.max(1, Math.ceil(item.offsetHeight));
            var id = item.getAttribute('data-pfd');
            var bestC;
            // Блок, который пользователь перетащил в конкретную колонку (colPref) — СТАВИМ
            // ИМЕННО ТУДА (стопкой под тем, что уже в этих колонках), даже если рядом есть
            // более короткая колонка. Так «Суммарный капитал» можно положить под «Второй»
            // справа, оставив слева зазор. Не тронутые блоки — жадно в кратчайшую колонку.
            var pref = colPref[id];
            if (pref) {
                bestC = clamp(pref - 1, 0, 12 - span);
            } else {
                bestC = 0;
                var bestTop = Infinity;
                for (var c = 0; c + span <= 12; c++) {
                    var t = 0;
                    for (var k = c; k < c + span; k++) if (bottom[k] > t) t = bottom[k];
                    if (t < bestTop - 0.5) { bestTop = t; bestC = c; }
                }
            }
            var topY = 0;
            for (var kk = bestC; kk < bestC + span; kk++) if (bottom[kk] > topY) topY = bottom[kk];
            item.style.gridColumn = (bestC + 1) + ' / span ' + span;
            item.style.gridRow = (Math.round(topY) + 1) + ' / span ' + h;
            var nb = topY + h + gap;
            for (var k2 = bestC; k2 < bestC + span; k2++) bottom[k2] = nb;
            if (fs) placed.push({ el: item, c: bestC, span: span, top: topY, h: h });
        });
        // Колонки кончаются на разной высоте, и масонри честно кладёт нижний
        // блок под САМУЮ ДЛИННУЮ — под короткими остаётся дыра (под графиком она
        // была в 212px). В полноэкранном режиме такая дыра — ровно та пустота,
        // ради избавления от которой режим и делался: дотягиваем последний блок
        // каждой колонки до общего низа. Порядок и доли при этом не меняются.
        if (fs) pfdFsCloseGaps(placed, bottom, gap);
        if (fs) { grid.classList.remove('pfd-fs-measure'); pfdFsFill(grid, bottom, gap); }
        PF.pfdHeatRepaintSoon();   // ширина окна/блока изменилась → плитки карты заново
    }
    // Растяжка на весь экран: во сколько раз увеличить (или сжать) строку сетки,
    // чтобы самая длинная колонка кончилась ровно у нижней кромки. Доли блоков
    // при этом сохраняются — человек собрал раскладку конструктором, и ломать её
    // ради «во весь экран» нельзя; меняется только масштаб.
    // Каждый блок тянем вниз до НАЧАЛА следующего блока в его же колонках, а если
    // такого нет — до низа раскладки. «Последний в колонке» тут не годится: блок
    // во всю ширину («Мои заявки») стоит под всеми колонками сразу, и последних
    // не остаётся вовсе. А так верхний ряд честно выравнивается по общей нижней
    // кромке — ровно как в утверждённом макете, — и дыра под коротким блоком
    // (под графиком было 212px) закрывается, не сдвигая ничего по горизонтали.
    function pfdFsCloseGaps(placed, bottom, gap) {
        var total = 0, i;
        for (i = 0; i < bottom.length; i++) if (bottom[i] > total) total = bottom[i];
        placed.forEach(function (p, idx) {
            var limit = total;
            for (var j = idx + 1; j < placed.length; j++) {
                var q = placed[j];
                if (q.c + q.span <= p.c || q.c >= p.c + p.span) continue;   // колонки не пересекаются
                if (q.top + 0.5 < p.top + p.h) continue;                     // стоит не под ним
                if (q.top < limit) limit = q.top;
            }
            var want = Math.round(limit - gap - p.top);
            if (want > p.h) p.el.style.gridRow = (Math.round(p.top) + 1) + ' / span ' + want;
        });
    }
    function pfdFsFill(grid, bottom, gap) {
        var total = 0;
        for (var i = 0; i < bottom.length; i++) if (bottom[i] > total) total = bottom[i];
        total -= gap;                      // хвостовой зазор за последним блоком не считаем
        if (!(total > 40)) return;
        // ЛОВУШКА ZOOM: на десктопе body { zoom: .9 } — innerHeight приходит в
        // экранных пикселях, а координаты внутри страницы в своих. Приводим к
        // одной системе тем же делителем, что и весь desktop-zoom.css.
        var z = parseFloat(getComputedStyle(document.body).zoom) || 1;
        var top = grid.getBoundingClientRect().top;
        var avail = (window.innerHeight - top) / z - PFD_FS_PAD;
        if (!(avail > 120)) return;
        var k = avail / total;
        // Границы — чтобы промах в замерах не выдал сетку в лапшу или в простыню
        k = Math.max(0.55, Math.min(2.2, k));
        grid.style.setProperty('--pft-row', k + 'px');
    }
    var PFD_FS_PAD = 14;   // воздух под нижним рядом
    function pfdRepackSoon() { if (!pfdPackRaf) pfdPackRaf = requestAnimationFrame(pfdPack); }
    // (пере)подписываем ResizeObserver на актуальные блоки: их высота меняется от
    // шрифтов/состава/ресайза/ширины окна — тогда пере-упаковываем. Смена grid-row
    // не трогает border-box блока (align-items:start), а смена start-колонки — его
    // ширину, поэтому петли нет: упаковка идемпотентна и сходится за пару проходов.
    function pfdSchedulePack() {
        var grid = document.getElementById('pfdGrid');
        if (!grid) { if (pfdRO) pfdRO.disconnect(); return; }
        // Рядовая раскладка считается самим CSS-grid — упаковщик тут не нужен, но
        // наблюдатель ширины остаётся: карта рынка перерисовывает плитки по размеру.
        if (!grid.classList.contains('pfd-masonry')) {
            if (pfdRO) pfdRO.disconnect();
            if (window.ResizeObserver) {
                if (!pfdRO) pfdRO = new ResizeObserver(pfdRepackSoon);
                pfdRO.observe(grid);
            }
            PF.pfdHeatRepaintSoon();
            return;
        }
        if (window.ResizeObserver) {
            if (!pfdRO) pfdRO = new ResizeObserver(pfdRepackSoon);
            pfdRO.disconnect();
            pfdRO.observe(grid);
            Array.prototype.forEach.call(grid.children, function (el) {
                if (el.classList && el.classList.contains('pfd-item')) pfdRO.observe(el);
            });
        }
        // мягкие пресеты: решение «ужать / растянуть / оставить как есть» принимаем ДО
        // упаковки — pfdPack меряет уже итоговые высоты
        Array.prototype.forEach.call(grid.children, function (el) {
            if (el.classList && el.classList.contains('pfd-item')) pfdSoftFit(el, el.getAttribute('data-pfd'));
        });
        pfdPack();   // синхронно — первый пейнт уже с masonry-раскладкой, без мигания
    }

    // ---- блоки страницы ----
    // Порядок по умолчанию заполняет ряды: сначала карточки, затем короткие блоки
    // одной ширины (календарь + избранное + сводка) — они встают в один ряд, и лишь
    // потом полноширинные «Ставки» и «История сделок». Иначе полноширинный блок
    // сразу после календаря «запечатывал» бы ряд, оставляя справа дыру в 8 колонок
    // (жадный masonry не поднимает более поздние блоки выше уже уложенных).
    // html — ЛЕНИВЫЙ (htmlFn): для скрытых блоков разметка не собирается вовсе.
    // defHidden: true — опт-ин блоки (KPI, график капитала, карта, новости, заметки):
    // появляются только с полки «Добавить блок», существующие раскладки не трогают.
    // R9.2: блоки, которые рисуют кнопки виджета САМИ — внутри своей шапки, слева от
    // собственных контролов (сортировка / «Ребалансировать»). Угловой хром pfdBodyHtml
    // им не ставится. Тот же приём, что у «Избранного» и «Ставок» (свой глаз в шапке).
    // Терминал (trade:*) здесь же: его правый угол занят лупой/счётом, угловой
    // оверлей ложился ПОВЕРХ них — кнопки встают в поток шапки ПЕРЕД этим контентом.
    // R9.3: сюда же — виджеты, чей правый угол занят СВОЕЙ кнопкой-переходом или «+».
    // Раньше их спасали адресные сдвиги оверлея в px (у «Карты рынка» — right:144/174),
    // но отступ от правого края не зависит от ШИРИНЫ блока: на узкой карточке (222px)
    // обе кнопки уезжали прямо на заголовок. Кнопки в потоке шапки такого не умеют.
    var PFD_OWN_CHROME = { plist: 1, pdetail: 1, heat: 1, idx: 1, fav: 1, news: 1, rates: 1, calm: 1,
        // 2026-08-04: график капитала (обе версии) — правый угол занят пилюлями
        // периода и кнопкой «Сравнить», угловой оверлей ложился прямо на них
        cap: 1, cap2: 1, 'ov:comp': 1, 'ov:pay': 1,
        'trade:ob': 1, 'trade:ticket': 1, 'trade:orders': 1, 'trade:chart': 1, 'trade:pos': 1 };
    // слоты бумаг (trade:ob:2, trade:ticket:3…) — те же карточки терминала, только
    // с номером: свой хром в шапке им нужен ровно так же, как первому слоту
    function pfdOwnChrome(id) { return !!(PFD_OWN_CHROME[id] || /^trade:(ob|ticket|chart):\d+$/.test(id)); }
    // id блоков слота: первый исторически без суффикса (старые раскладки живы)
    function pftObId(n) { return +n === 1 ? 'trade:ob' : 'trade:ob:' + n; }
    function pftTkId(n) { return +n === 1 ? 'trade:ticket' : 'trade:ticket:' + n; }
    function pftChId(n) { return +n === 1 ? 'trade:chart' : 'trade:chart:' + n; }
    function pftSlotOf(id) {
        var m = /^trade:(?:ob|ticket)(?::(\d+))?$/.exec(id);
        return m ? (+m[1] || 1) : 0;
    }
    // График — САМОСТОЯТЕЛЬНЫЙ блок со своей нумерацией, а не часть слота: у него
    // своя бумага (можно смотреть один тикер, торгуя другим) и свой лимит числа
    // копий. Поэтому он не входит в pftSlotIds и не держит слот живым.
    function pftChartOf(id) {
        var m = /^trade:chart(?::(\d+))?$/.exec(id);
        return m ? (+m[1] || 1) : 0;
    }
    function pftChartNums() { return PF.pfcChartNums ? PF.pfcChartNums() : [1]; }
    // блоки слота: пара «стакан + заявка»
    function pftSlotIds(n) { return [pftObId(n), pftTkId(n)]; }
    // Новая бумага в терминал: показываем ОБА блока слота и ставим их сразу за
    // блоками предыдущего — иначе стакан улетал в конец сетки, отдельно от
    // своего тикета, и пару приходилось собирать драгом руками.
    PF.pfdAddTradeSlot = function (n, quiet) {
        var ids = [pftObId(n), pftTkId(n)];
        pfdPushUndo();
        PF.dashCfg.order = PF.dashCfg.order || [];
        PF.dashCfg.span = PF.dashCfg.span || {};
        // за каким блоком встать: последний известный блок терминала
        var after = -1;
        PF.dashCfg.order.forEach(function (id, i) { if (pftSlotOf(id)) after = i; });
        ids.forEach(function (id, k) {
            PF.dashCfg.hidden[id] = 0;
            PF.dashCfg.span[id] = 4;
            var at = PF.dashCfg.order.indexOf(id);
            if (at >= 0) PF.dashCfg.order.splice(at, 1);
            if (after >= 0) PF.dashCfg.order.splice(after + 1 + k, 0, id);
            else PF.dashCfg.order.push(id);
        });
        saveDashCfg();
        pfdRerender();
        pfdScrollToBlock(ids[0]);
        // из пикера пачкой — тост общий, свой был бы вторым подряд
        if (!quiet) toast('Добавлены стакан и заявка — выберите бумагу в поиске');
    };
    // Ещё один график: встаёт сразу за предыдущим графиком (а не в конец сетки),
    // шириной как у соседа — два графика рядом читаются парой сравнения
    PF.pfdAddChart = function (n, quiet) {
        var id = pftChId(n);
        pfdPushUndo();
        PF.dashCfg.order = PF.dashCfg.order || [];
        PF.dashCfg.span = PF.dashCfg.span || {};
        // Первый график мог никогда не попадать в order — он показан «по месту»,
        // а блоки вне order рендерятся ПОСЛЕ всех перечисленных. Без этой фиксации
        // новый график вставал бы ПЕРЕД тем, из чьей шапки его и добавили.
        pftChartNums().forEach(function (k) {
            var kid = pftChId(k);
            if (kid !== id && (PF.dashCfg.hidden || {})[kid] === 0 && PF.dashCfg.order.indexOf(kid) < 0) {
                PF.dashCfg.order.push(kid);
            }
        });
        var after = -1, prevSpan = 0;
        PF.dashCfg.order.forEach(function (x, i) {
            if (pftChartOf(x)) { after = i; prevSpan = +PF.dashCfg.span[x] || 0; }
        });
        PF.dashCfg.hidden[id] = 0;
        PF.dashCfg.span[id] = prevSpan || 8;
        var at = PF.dashCfg.order.indexOf(id);
        if (at >= 0) PF.dashCfg.order.splice(at, 1);
        if (after >= 0) PF.dashCfg.order.splice(after + 1, 0, id);
        else PF.dashCfg.order.push(id);
        saveDashCfg();
        pfdRerender();
        pfdScrollToBlock(id);
        if (!quiet) toast('Добавлен график — выберите бумагу в поиске');
    };
    // пара кнопок блока в поток шапки: настройки виджета + удалить. Поповер настроек
    // якорится к .pfd-item (см. pfdCfgMount), поэтому от места кнопки не зависит.
    function pfdInChromeHtml(id) {
        return '<span class="pfd-inchrome">' +
            '<button type="button" class="pfd-inbtn" title="Настройки виджета" aria-label="Настройки виджета" onclick="pfdCfgOpen(\'' + jsArg(id) + '\', event)">' + PFDCFG_GEAR_SVG + '</button>' +
            '<button type="button" class="pfd-inbtn danger" title="Удалить виджет (вернуть — кнопка «Виджет» в шапке)" aria-label="Удалить виджет" onclick="pfdHideBlock(\'' + jsArg(id) + '\')">' + PF.NOTE_TRASH_SVG + '</button>' +
        '</span>';
    }
    function pfdBlocks(favStr, noBonds) {
        var blocks = [];
        var narrow = PF.cardViewMode === 'narrow';
        var defSpan = narrow ? 4 : 6;
        visibleItems().forEach(function (p) {
            blocks.push({ id: 'pf:' + p.id, name: p.name, htmlFn: function () { return PF.cardHtml(p); }, span: defSpan });
        });
        // R9.2: СКРЫТЫЙ портфель на СВОЕЙ вкладке карточку сохраняет — «скрыть»
        // убирает его с «Обзора» и из сводок, но открытая вкладка живёт дальше
        if (pfxIsPfTab(PF.dashTab)) {
            var tp = findPf(PF.dashTab.slice(3));
            if (tp && tp.hidden) blocks.push({ id: 'pf:' + tp.id, name: tp.name, htmlFn: function () { return PF.cardHtml(tp); }, span: defSpan });
        }
        blocks.push({ id: 'cal', name: noBonds ? 'Ставки' : 'Календарь выплат', htmlFn: function () { return noBonds ? PF.ratesStackHtml(true, 1, true, 'cal') : PF.paymentCalendarHtml(true, 1); }, span: defSpan });
        // обёртка .pf-topgrid-fav сохраняет прицельные стили правой колонки
        // (одноколоночный .pff-grid и т.п.) и в свободной сетке
        blocks.push({ id: 'fav', name: 'Избранное', htmlFn: function () { return '<div class="pf-topgrid-fav pfd-favwrap">' + favStr + '</div>'; }, span: defSpan });
        if (PF.store.items.length >= 2) {
            blocks.push({ id: 'sum', name: 'Сводка', htmlFn: function () { return '<div class="pf-topgrid-fav pfd-favwrap">' + PF.summaryCardHtml() + '</div>'; }, span: defSpan, defHidden: true });
        }
        // виджет «Панель управления» (id 'panel') удалён из набора: с R7 панель — постоянный
        // герой-шапка вкладки (pfxHeroHtml), добавлять её на дашборд отдельно больше не нужно
        // ГЕРОЙ «ОБЗОРА» — первым в наборе и виден по умолчанию (мокап overview3,
        // экран 02). Он забирает работу трёх блоков сразу: суммы из kpi:cap, дельты
        // из kpi:day и списка портфелей из тёмной «Сводки», поэтому те уходят
        // в опт-ин: капитал, напечатанный трижды, — и была главная «каша».
        blocks.push({ id: 'hero', name: 'Капитал — герой', htmlFn: PF.pfxHeroBlockHtml, span: 12 });
        // новый «Обзор» (portfolios-overview.js): большой блок с вкладками и графиком
        // бумаги, единый «Состав» и короткие «Выплаты»
        if (PF.ovxBlock) {
            blocks.push({ id: 'ov:stage', name: 'Капитал, рынок, доходность', htmlFn: function () { return PF.ovxBlock('stage'); }, span: 8, defHidden: true });
            blocks.push({ id: 'ov:comp', name: 'Состав', htmlFn: function () { return PF.ovxBlock('comp'); }, span: 4, defHidden: true });
            blocks.push({ id: 'ov:pay', name: 'Выплаты', htmlFn: function () { return PF.ovxBlock('pay'); }, span: 3, defHidden: true });
        }
        blocks.push({ id: 'kpi:cap', name: 'KPI · Капитал', htmlFn: function () { return PF.pfdKpiHtml('cap'); }, span: 4, defHidden: true });
        blocks.push({ id: 'kpi:day', name: 'KPI · За сегодня', htmlFn: function () { return PF.pfdKpiHtml('day'); }, span: 4, defHidden: true });
        blocks.push({ id: 'kpi:next', name: 'KPI · Ближайшая выплата', htmlFn: function () { return PF.pfdKpiHtml('next'); }, span: 4, defHidden: true });
        blocks.push({ id: 'cap', name: 'График капитала · линия', htmlFn: function () { return PF.pfdCapChartHtml(); }, span: defSpan, defHidden: true });
        blocks.push({ id: 'cap2', name: 'График капитала · столбцы', htmlFn: function () { return PF.pfdCapChartHtmlB(); }, span: defSpan, defHidden: true });
        blocks.push({ id: 'alloc', name: 'Распределение активов', htmlFn: function () { return PF.pfdAllocHtml(); }, span: 4, defHidden: true });
        blocks.push({ id: 'heat', name: 'Карта рынка', htmlFn: PF.pfdHeatHtml, span: defSpan, defHidden: true });
        blocks.push({ id: 'news', name: 'Новости по позициям', htmlFn: PF.pfdNewsHtml, span: defSpan, defHidden: true });
        // R7: новые виджеты (используются и на подвкладках, и добавляются на «Обзор» из пикера)
        blocks.push({ id: 'divs', name: 'Дивиденды и купоны', htmlFn: PF.pfwDivsHtml, span: 4, defHidden: true });
        // месячная сетка выплат — отдельный виджет рядом со списочным «Календарём выплат» (cal)
        blocks.push({ id: 'calm', name: 'Календарь · месяц', htmlFn: function () { return PF.pfcmCardHtml(); }, span: 4, defHidden: true });
        blocks.push({ id: 'assets', name: 'Список активов', htmlFn: PF.pfwAssetsHtml, span: 4, defHidden: true });
        blocks.push({ id: 'broker', name: 'Позиции у брокера', htmlFn: PF.pfwBrokerHtml, span: 4, defHidden: true });
        blocks.push({ id: 'ops', name: 'Последние операции', htmlFn: PF.pfwOpsHtml, span: 4, defHidden: true });
        blocks.push({ id: 'yield', name: 'Доходность портфелей', htmlFn: PF.pfwYieldHtml, span: 4, defHidden: true });
        blocks.push({ id: 'snaps', name: 'Снимки капитала', htmlFn: PF.pfwSnapsHtml, span: 4, defHidden: true });
        blocks.push({ id: 'movers', name: 'Лидеры дня', htmlFn: PF.pfwMoversHtml, span: 4, defHidden: true });
        blocks.push({ id: 'idx', name: 'Рынок сейчас', htmlFn: PF.pfwIdxHtml, span: 4, defHidden: true });
        blocks.push({ id: 'passive', name: 'Пассивный доход', htmlFn: PF.pfwPassiveHtml, span: 4, defHidden: true });
        blocks.push({ id: 'conc', name: 'Диверсификация', htmlFn: PF.pfwConcHtml, span: 4, defHidden: true });
        // R8: виджеты подвкладок (референс-скрин «Мои портфели» и карточки настроек);
        // доступны из пикера на ЛЮБОЙ подвкладке, сиды включают их на своих
        // «Список портфелей», не «Мои портфели»: подвкладка теперь сама зовётся
        // «Мои портфели» — одноимённый виджет внутри читался бы тавтологией (R9.3)
        blocks.push({ id: 'plist', name: 'Список портфелей', htmlFn: PF.pfwPlistHtml, span: 12, defHidden: true });
        blocks.push({ id: 'pstruct', name: 'Структура по портфелям', htmlFn: PF.pfwPstructHtml, span: 6, defHidden: true });
        blocks.push({ id: 'psum', name: 'Сводные показатели', htmlFn: PF.pfwPsumHtml, span: 6, defHidden: true });
        blocks.push({ id: 'pdetail', name: 'Составы портфелей', htmlFn: PF.pfxTabPortsHtml, span: 12, defHidden: true });
        blocks.push({ id: 'reports', name: 'Отчёты и экспорт', htmlFn: PF.pfwReportsHtml, span: 6, defHidden: true });
        // виджета «Отображение карточек» (set:corner) больше нет: скругление одно на
        // весь проект — 14px, как у карточки входа Главной (см. portfolios-tabs.js)
        blocks.push({ id: 'set:bg', name: 'Фон страницы', htmlFn: function () { return PF.pfxSetCardHtml('Фон страницы', 'общая подложка сайта под карточками', PF.pfxBgRowHtml(true)); }, span: 6, defHidden: true });
        blocks.push({ id: 'set:vis', name: 'Видимость', htmlFn: function () { return PF.pfxSetCardHtml('Видимость', 'какие портфели показывать', PF.pfxVisRowsHtml()); }, span: 6, defHidden: true });
        blocks.push({ id: 'set:layout', name: 'Раскладки', htmlFn: pfwLayoutCardHtml, span: 6, defHidden: true });
        // каждая заметка — свой блок note:<id> (мультизаметки, «+» плодит новые)
        (PF.dashCfg.notes || []).forEach(function (nt) {
            blocks.push({ id: 'note:' + nt.id, name: 'Заметка', htmlFn: function () { return PF.pfdNoteHtml(nt); }, span: 4, isNote: true });
        });
        if (!noBonds) blocks.push({ id: 'rates', name: 'Ставки', htmlFn: function () { return PF.ratesHtml('rates'); }, span: 12 });
        // «История сделок»: на подвкладке «Операции» — полноэкранный журнал (asPage)
        var tr = PF.tradesHtml(PF.dashTab === 'ops');
        if (tr) blocks.push({ id: 'trades', name: 'История сделок', htmlFn: function () { return tr; }, span: 12 });
        // «Торговля»: карточки терминала — блоки ТОЛЬКО этой подвкладки (в пикер
        // других вкладок не попадают). isTrade освобождает их от опт-ин ниже
        // (видимы по умолчанию), но chrome у них полный, как у всех виджетов:
        // шестерёнка + корзина; удалённая карточка возвращается из «Добавить блок»
        // Слот — пара «стакан + тикет» по ОДНОЙ бумаге; их может быть несколько
        // (trade:ob:2 и т.д.), номер живёт в id блока. Имя блока называет бумагу:
        // «Стакан» и «Стакан» рядом друг от друга не отличить.
        if (pfxIsTradeTab(PF.dashTab) && PF.pftObCard) {
            (PF.pftSlotNums ? PF.pftSlotNums() : [1]).forEach(function (n) {
                blocks.push({ id: pftObId(n), name: PF.pftSlotLabel('ob', n),
                    htmlFn: function () { return PF.pftObCard(n); }, span: 4, isTrade: true });
                blocks.push({ id: pftTkId(n), name: PF.pftSlotLabel('ticket', n),
                    htmlFn: function () { return PF.pftTicketCard(n); }, span: 4, isTrade: true });
            });
            // Графики — своим рядом, независимо от слотов: тяжелее пары «стакан +
            // заявка» (canvas, история свечей), поэтому включаются руками
            if (PF.pfcChartCard) {
                pftChartNums().forEach(function (n) {
                    blocks.push({ id: pftChId(n), name: PF.pfcChartLabel ? PF.pfcChartLabel(n) : 'График',
                        htmlFn: function () { return PF.pfcChartCard(n); }, span: 8, isTrade: true, defHidden: true });
                });
            }
            blocks.push({ id: 'trade:orders', name: 'Мои заявки', htmlFn: PF.pftOrdersCard, span: 4, isTrade: true });
            // «Позиции» — опт-ин, как график: свой запрос GetPortfolio раз в 15с
            // держим только для тех, кому карточка правда нужна
            if (PF.pftPosCard) blocks.push({ id: 'trade:pos', name: 'Позиции', htmlFn: PF.pftPosCard, span: 4, isTrade: true, defHidden: true });
        }
        // R8: на подвкладках ВСЕ блоки опт-ин — что показано, решает сид (hidden[id]=0)
        // и пользователь через пикер; дефолтно-видимых блоков там нет (включая новые
        // карточки портфелей pf:*, которые на «Обзоре» видимы по умолчанию)
        if (PF.dashTab !== 'overview') blocks.forEach(function (b) { if (!b.isNote && !b.isTrade) b.defHidden = true; });
        return blocks;
    }
    // скрыт ли блок: явный выбор пользователя (cfg.hidden) главнее дефолта блока
    function pfdIsHidden(b) {
        var m = PF.dashCfg.hidden || {};
        if (Object.prototype.hasOwnProperty.call(m, b.id)) return !!m[b.id];
        // В новом «Обзоре» карточек портфелей нет, и портфель, созданный позже, не должен
        // приводить свою. Поимённого hidden тут мало: id будущих портфелей неизвестны.
        if (b.id.indexOf('pf:') === 0 && m['pf:*']) return true;
        return !!b.defHidden;
    }
    // у текущего «Обзора» карточки портфелей убраны целиком (новый вид)
    PF.pfdNoCards = function () {
        var c = PF.dashTab === 'overview' ? PF.dashCfg : PF.dashCfgFor('overview');
        return !!(c && c.on && c.hidden && c.hidden['pf:*']);
    };
    var PFD_PLUS_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
    // Порог перехода «Панели управления» полоса → герой-колонка (px). Совпадает с натуральной
    // высотой колонки (идентити+KPI+кнопки+отступы) — тогда переход бесшовный: ниже порога
    // min-height ужимает панель плавно до ~84px, выше — колонка заполняет высоту.
    var PFD_PANEL_TALL = 320;
    // мягкий ли режим высоты у блока (пресет S/L из пикера и поповера)
    function pfdSoftMode(id) {
        if (id === 'panel') return '';
        var m = (PF.dashCfg.hm || {})[id];
        return (m === 'max' || m === 'min') ? m : '';
    }
    // ПОДГОНКА МЯГКОГО ПРЕСЕТА. Чистым CSS (max-height/min-height) её сделать нельзя:
    // hset-правила отдают внутренностям карточки всю высоту блока (height:100%/flex:1),
    // и блок с «резиновым» контентом схлопывается к своему пределу — «Календарь» в L
    // ужимался до 560 вместо своих 610. Поэтому решаем в JS: меряем НАТУРАЛЬНУЮ высоту
    // (без заданной высоты, без hset и вне растянутой masonry-ячейки) и включаем жёсткую
    // height только в нужную сторону — S ужимает высокое, L растягивает низкое.
    function pfdSoftFit(item, id) {
        var mode = pfdSoftMode(id);
        if (!mode) return false;
        var h = pfdHOf(id);
        if (!h) return false;
        var gr = item.style.gridRow;
        item.style.gridRow = 'auto'; item.style.height = '';
        item.classList.remove('pfd-hset');
        var nat = item.offsetHeight;
        item.style.gridRow = gr;
        var fit = (mode === 'max') ? (nat > h + 4) : (nat < h - 4);
        if (fit) { item.style.height = h + 'px'; item.classList.add('pfd-hset'); }
        return true;
    }
    // применить высоту блока живьём (пикер/поповер) — один способ на всех, чтобы
    // inline-стиль всегда совпадал с тем, что нарисует рендер
    function pfdApplyH(item, id) {
        var h = pfdHOf(id);
        var isPanel = id === 'panel';
        item.style.maxHeight = ''; item.style.minHeight = '';
        if (pfdSoftMode(id)) { item.style.height = ''; item.classList.remove('pfd-hset'); pfdSoftFit(item, id); return; }
        item.style.height = (!isPanel && h) ? h + 'px' : '';
        item.style.minHeight = (isPanel && h) ? h + 'px' : '';
        item.classList.toggle('pfd-hset', !!h && !isPanel);
        if (isPanel) item.classList.toggle('pfd-ptall', h >= PFD_PANEL_TALL);
    }
    // мини-эскизы блоков для полки «Добавить блок» — не рендерим тяжёлый настоящий блок,
    // а показываем узнаваемый набросок (карточка + характерная графика)
    var PV_CARD = '<rect x="6" y="7" width="108" height="46" rx="9" class="pv-card"/>';
    var PFD_PV = {
        kpi: '<svg viewBox="0 0 120 60" class="pfd-pv-svg">' + PV_CARD + '<circle cx="96" cy="22" r="8" class="pv-accent"/><rect x="18" y="16" width="40" height="13" rx="3.5" class="pv-strong"/><rect x="18" y="35" width="56" height="6" rx="3" class="pv-soft"/></svg>',
        cap: '<svg viewBox="0 0 120 60" class="pfd-pv-svg">' + PV_CARD + '<path d="M16 43 L34 35 L52 39 L70 25 L88 29 L104 17 L104 47 L16 47 Z" class="pv-area"/><path d="M16 43 L34 35 L52 39 L70 25 L88 29 L104 17" class="pv-stroke"/></svg>',
        heat: '<svg viewBox="0 0 120 60" class="pfd-pv-svg">' + PV_CARD + '<rect x="14" y="15" width="30" height="30" rx="3" class="pv-pos"/><rect x="48" y="15" width="24" height="17" rx="3" class="pv-neg"/><rect x="48" y="34" width="24" height="11" rx="3" class="pv-pos2"/><rect x="76" y="15" width="30" height="13" rx="3" class="pv-neg2"/><rect x="76" y="30" width="30" height="15" rx="3" class="pv-pos"/></svg>',
        news: '<svg viewBox="0 0 120 60" class="pfd-pv-svg">' + PV_CARD + '<circle cx="18" cy="21" r="4" class="pv-accent"/><rect x="28" y="17" width="58" height="5" rx="2.5" class="pv-soft"/><rect x="28" y="25" width="34" height="4" rx="2" class="pv-line2"/><circle cx="18" cy="39" r="4" class="pv-accent"/><rect x="28" y="35" width="58" height="5" rx="2.5" class="pv-soft"/><rect x="28" y="43" width="42" height="4" rx="2" class="pv-line2"/></svg>',
        note: '<svg viewBox="0 0 120 60" class="pfd-pv-svg">' + PV_CARD + '<rect x="6" y="14" width="4" height="32" rx="2" class="pv-accent"/><rect x="22" y="15" width="38" height="6" rx="3" class="pv-soft"/><circle cx="24" cy="32" r="4" class="pv-ring"/><rect x="34" y="29" width="48" height="5" rx="2.5" class="pv-line2"/><rect x="22" y="41" width="60" height="5" rx="2.5" class="pv-line2"/></svg>',
        gen: '<svg viewBox="0 0 120 60" class="pfd-pv-svg">' + PV_CARD + '<rect x="18" y="16" width="50" height="7" rx="3" class="pv-soft"/><rect x="18" y="30" width="84" height="5" rx="2.5" class="pv-line2"/><rect x="18" y="40" width="70" height="5" rx="2.5" class="pv-line2"/></svg>'
    };
    function pfdBlockPreviewSvg(id) {
        if (id === '__note' || id.indexOf('note') === 0) return PFD_PV.note;
        if (id.indexOf('kpi:') === 0) return PFD_PV.kpi;
        if (id === 'cap') return PFD_PV.cap;
        if (id === 'heat') return PFD_PV.heat;
        if (id === 'news') return PFD_PV.news;
        return PFD_PV.gen;
    }
    var PFD_PICK_DESC = {
        'panel': 'Полоса управления: KPI и все кнопки страницы одним блоком',
        'kpi:cap': 'Суммарный капитал и прибыль по всем портфелям',
        'kpi:day': 'Изменение стоимости за сегодня',
        'kpi:next': 'Ближайшая купонная или дивидендная выплата',
        'cap': 'Стоимость всех портфелей по дням — плавной линией',
        'cap2': 'Стоимость всех портфелей по дням — дневными столбцами',
        'fam:cap': 'Стоимость всех портфелей по дням — 2 дизайна на выбор',
        'alloc': 'Доли акций, облигаций и кэша — по портфелю или по всем сразу',
        'heat': 'Тепловая карта индекса Мосбиржи — размер по весу, цвет за день',
        'news': 'Свежие новости по бумагам ваших портфелей',
        '__note': 'Заметки, списки задач и сроки прямо на дашборде',
        'trade:ob': 'Биржевой стакан по оси цены — клик подставляет цену в заявку',
        'trade:ticket': 'Заявка: лимитная, рыночная или стоп, с предохранителями',
        'trade:orders': 'Активные и стоп-заявки счёта: статус, исполнение, отмена',
        'trade:pos': 'Что открыто: средняя цена, текущая, прибыль по каждой бумаге',
        'trade:chart': 'Свечи с зумом, индикаторами и построениями — по бумаге слота',
        '__trade': 'Второй стакан и заявка по другому тикеру — рядом с первым'
    };
    // цветные иконки-плитки строк списка «Блоки для дашборда» (как в макете): узнаваемая
    // пиктограмма + мягкая тонировка по типу блока
    var PFD_ICO_KPI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><rect x="6.5" y="12" width="3" height="6" rx="1"/><rect x="11.5" y="8.5" width="3" height="9.5" rx="1"/><rect x="16.5" y="5" width="3" height="13" rx="1"/></svg>';
    var PFD_ICO_CAP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><polyline points="6 14 10 10 14 12 20 5.5"/></svg>';
    var PFD_ICO_HEAT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="8" height="10" rx="1.7"/><rect x="13" y="3" width="8" height="6" rx="1.7"/><rect x="13" y="11" width="8" height="10" rx="1.7"/><rect x="3" y="15" width="8" height="6" rx="1.7"/></svg>';
    var PFD_ICO_NEWS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5h12.5v13H5.5a1.5 1.5 0 0 1-1.5-1.5z"/><path d="M16.5 8.5H19a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5"/><path d="M7 9h6.5M7 12.5h6.5M7 16h4"/></svg>';
    var PFD_ICO_ALLOC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.2"/><path d="M12 3.8v8.2l6 5.4"/></svg>';
    // {ic, t} для строки списка: иконка + класс тонировки (tint-*)
    function pfdPickMeta(id) {
        if (id === '__note' || id.indexOf('note:') === 0) return { ic: PF.NOTE_ICON_SVG, t: 'violet' };
        if (id.indexOf('kpi:') === 0) return { ic: PFD_ICO_KPI, t: 'indigo' };
        if (id === 'cap' || id === 'cap2' || id === 'fam:cap') return { ic: PFD_ICO_CAP, t: 'blue' };
        if (id === 'alloc') return { ic: PFD_ICO_ALLOC, t: 'violet' };
        if (id === 'heat') return { ic: PFD_ICO_HEAT, t: 'green' };
        if (id === 'news') return { ic: PFD_ICO_NEWS, t: 'amber' };
        if (id === 'panel') return { ic: PF.PFDGRID_SVG, t: 'indigo' };
        return { ic: PF.PFDGRID_SVG, t: 'blue' };
    }
    // ---- список «Блоки для дашборда»: строка = иконка + название + описание, превью справа ----
    // Скрытые блоки в дашборде отсутствуют → живая копия в выпадашке — единственная в
    // #pfWrap, её и наполняют штатные PF.pfdHeatRepaintSoon/PF.renderPosNews (карта/новости).
    // Заметку показываем ПРИМЕРОМ (это пользовательский контент, «скрытой» заметки нет).
    var pfdShelfBlocks = [];    // стэш скрытых блоков {id,name,htmlFn} из pfdBodyHtml
    var pfdPickerOpen = false;
    function pfdNoteExampleHtml() {
        return '<div class="dash2-card pf-card2 pf-noteblk pfnt-c-amber pfnt-fill-edge">' +
            '<div class="pf-ch pfnt-head"><div class="pf-ch-l">' +
                '<span class="pfnt-colorwrap"><span class="pfnt-badge">' + PF.NOTE_ICON_SVG + '</span></span>' +
                '<span class="pfnt-title">Заметка</span></div></div>' +
            '<div class="pfnt-list">' +
                '<div class="pfnt-row pfnt-row--text"><div class="pfnt-tx">Идеи и план по портфелю</div></div>' +
                '<div class="pfnt-row pfnt-row--bullet"><span class="pfnt-dash"></span><div class="pfnt-tx">Докупить ОФЗ на просадке</div></div>' +
                '<div class="pfnt-row pfnt-row--check done"><span class="pfnt-check on">' + PF.NOTE_CHECK_SVG + '</span><div class="pfnt-tx">Ребаланс раз в квартал</div></div>' +
            '</div>' +
            '<div class="pfnt-toolbar"><span class="pfnt-tb"><i>¶</i>Текст</span>' +
                '<span class="pfnt-tb"><i>—</i>Пункт</span><span class="pfnt-tb"><i>☐</i>Задача</span></div>' +
            '<div class="pfnt-duewrap"><div class="pfnt-due set soon">' +
                '<span class="pfnt-due-main">срок <b>2 сентября</b> · <em class="pfnt-cd-static">осталось 3 дня</em></span></div></div>' +
        '</div>';
    }
    function pfdShelfBlockById(id) { return pfdShelfBlocks.filter(function (b) { return b.id === id; })[0] || null; }
    // «портфели не собраны» = нет вложений/стоимости ни в одном (пустые портфели): живые
    // блоки были бы пустыми → показываем примеры. invested берётся из лотов, не зависит от
    // живых котировок, поэтому проверка надёжна и без сети.
    function pfdPickNoPf() { return !visibleItems().some(function (p) { var c = calcPf(p); return c && (c.invested > 0 || c.value > 0); }); }
    // демо-данные для превью ПУСТОГО портфеля — настоящие блоки с примерными числами
    var PFD_DEMO_KPI = { inv: 850000, val: 921800, dd: 6240, hasDd: true, mv: { t: 'LKOH', chg: 1.8 },
        ev: { amount: 2444, ticker: 'SU26243RMFS4', date: new Date(Date.now() + 26 * 86400000) } };
    function pfdDemoCapSeries() {
        var base = 720000, out = [], now = new Date(), vals = [0, 6, 3, 11, 9, 17, 14, 22, 19, 27, 31, 28, 36, 42];
        for (var i = 0; i < vals.length; i++) {
            var d = new Date(now.getTime() - (vals.length - 1 - i) * 86400000);
            out.push({ d: d.getFullYear() + '-' + PF.pfd2(d.getMonth() + 1) + '-' + PF.pfd2(d.getDate()), v: base + vals[i] * 5200 });
        }
        return out;
    }
    function pfdNewsDemoHtml() {
        var demo = [
            { tk: 'SBER', title: 'Сбербанк отчитался о рекордной квартальной прибыли', meta: 'Smart-Lab · 2 ч назад' },
            { tk: 'LKOH', title: 'ЛУКОЙЛ рекомендовал дивиденды выше ожиданий рынка', meta: 'РБК · 5 ч назад' },
            { tk: 'GAZP', title: 'Газпром нарастил экспорт по итогам месяца', meta: 'Smart-Lab · вчера' }
        ];
        var rows = demo.map(function (x) {
            return '<div class="pfnw-item link">' +
                '<span class="pfnw-item-tkbtn"><span class="pfnw-item-tk">' + x.tk + '</span></span>' +
                '<div class="pfnw-item-news"><div class="pfnw-item-news-inner">' +
                    '<span class="pfnw-item-title">' + esc(x.title) + '</span>' +
                    '<span class="pfnw-item-meta"><i>' + esc(x.meta) + '</i></span>' +
                '</div></div>' +
            '</div>';
        }).join('');
        return '<div class="dash2-card pf-card2 pf-newsblk">' +
            PF.pfCardHead('', 'Новости по позициям', 'наведите бумагу — новость раскроется, нажмите — откроется') +
            '<div class="pfnw-body"><div class="pfnw-list">' + rows + '</div></div></div>';
    }
    // превью справа: БЕЗ белой шапки — сразу готовый блок, а в углу плашка-статус
    // («Демо» — данных нет/недостаточно, показан пример; «Live» — реальные данные рынка/портфеля).
    // достаточно ли РЕАЛЬНЫХ данных у блока для «живого» превью (иначе рисуем демо, даже когда
    // портфель уже собран): график — ≥2 точек; «за сегодня» — есть дневной снимок; «ближайшая
    // выплата» — есть событие; новости — есть загруженная новость по позиции; капитал/карта — всегда.
    function pfdWidgetHasRealData(id) {
        if (id === 'heat' || id === 'kpi:cap') return true;
        if (id === 'kpi:day') return PF.store.items.some(function (p) { return dayDelta(p, calcPf(p).value) != null; });
        if (id === 'kpi:next') return PF.collectUpcomingPayouts().length > 0;
        if (id === 'cap' || id === 'cap2') return PF.pfdCapSeries().length >= 2;
        if (id === 'alloc') return PF.pfdAllocCompute(PF.pfdAllocScope()).total > 0;
        if (id === 'news') return PF.pfdNewsList().some(function (x) { var e = PF.newsHtmlCache[x.tk]; return e && e.html; });
        return true;
    }
    function pfdPickPvHtml(id, name, noPf) {
        // «Live» — данные реальные; «Демо» — данных нет/недостаточно, показываем пример.
        var real = !noPf && pfdWidgetHasRealData(id), stage = '', live = false;
        if (id === '__note') { stage = pfdNoteExampleHtml(); }                              // заметка — всегда образец
        else if (id === 'heat') { stage = PF.pfdHeatHtml(); live = true; }                    // карта рынка живая всегда (не зависит от портфеля)
        else if (id === 'cap') { stage = PF.pfdCapChartHtml(real ? null : pfdDemoCapSeries()); live = real; }    // линия
        else if (id === 'cap2') { stage = PF.pfdCapChartHtmlB(real ? null : pfdDemoCapSeries()); live = real; }  // столбцы
        else if (id === 'alloc') {
            stage = real ? PF.pfdAllocHtml() : PF.pfdAllocHtml({ stock: 620000, bond: 410000, cash: 70000 });
            live = real;
        } else if (real) {
            var b = pfdShelfBlockById(id); stage = b ? b.htmlFn() : ''; live = true;        // собран портфель И данных достаточно
        } else {
            // портфель не собран ИЛИ у блока ещё нет данных → показываем ДЕМО вместо пустого live
            if (id.indexOf('kpi:') === 0) stage = PF.pfdKpiHtml(id.slice(4), PFD_DEMO_KPI);
            else if (id === 'news') stage = pfdNewsDemoHtml();
            else { var b2 = pfdShelfBlockById(id); stage = b2 ? b2.htmlFn() : ''; }
        }
        return '<div class="pfd-pick-stage">' +
            '<span class="pfd-pick-tag ' + (live ? 'live' : 'demo') + '">' + (live ? 'Live' : 'Демо') + '</span>' + stage +
        '</div>';
    }
    // строка списка: цветная иконка-плитка + имя + описание; клик/наведение выбирает блок
    // и показывает его превью справа (добавление — тёмной кнопкой в превью, а не по строке)
    function pfdPickRow(id, name) {
        var desc = PFD_PICK_DESC[id] || '';
        var m = pfdPickMeta(id);
        var arg = jsArg(id);
        return '<div class="pfd-pick" data-pick="' + esc(id) + '" role="button" tabindex="0" ' +
            'title="Показать превью — добавить кнопкой справа" ' +
            'onmouseenter="pfdPickPreview(\'' + arg + '\')" onfocus="pfdPickPreview(\'' + arg + '\')" onclick="pfdPickPreview(\'' + arg + '\')">' +
            '<span class="pfd-pick-ic tint-' + m.t + '">' + m.ic + '</span>' +
            '<div class="pfd-pick-txt"><b>' + esc(name) + '</b>' + (desc ? '<span>' + esc(desc) + '</span>' : '') + '</div>' +
        '</div>';
    }
    // Семейства виджетов — несколько ДИЗАЙНОВ одного блока (напр. график капитала: линия/
    // столбцы). В списке — одна строка семейства; в превью дизайны идут СТОПКОЙ, каждый со
    // своей кнопкой «Добавить». Так можно добавить один дизайн или оба (это отдельные блоки).
    // Расширяется просто: добавить вариант в variants — в превью появится ещё одна карточка.
    var PFD_FAMILIES = [
        { key: 'cap', name: 'График капитала', variants: [
            { id: 'cap',  label: 'Линия',   desc: 'Плавная линия и область под ней' },
            { id: 'cap2', label: 'Столбцы', desc: 'Дневные столбцы стоимости' }
        ] }
    ];
    function pfdFamilyByKey(k) { for (var i = 0; i < PFD_FAMILIES.length; i++) if (PFD_FAMILIES[i].key === k) return PFD_FAMILIES[i]; return null; }
    function pfdFamilyOfId(id) { for (var i = 0; i < PFD_FAMILIES.length; i++) { var f = PFD_FAMILIES[i]; for (var j = 0; j < f.variants.length; j++) if (f.variants[j].id === id) return f; } return null; }
    function pfdPickerInner() {
        var rows = [], seenFam = {};
        pfdShelfBlocks.forEach(function (b) {
            var fam = pfdFamilyOfId(b.id);
            if (fam) {                                   // варианты семейства сворачиваем в ОДНУ строку
                if (seenFam[fam.key]) return;
                seenFam[fam.key] = 1;
                rows.push(pfdPickRow('fam:' + fam.key, fam.name));
            } else {
                rows.push(pfdPickRow(b.id, b.name || b.id));
            }
        });
        rows.push(pfdPickRow('__note', 'Заметка'));
        return '<div class="pfd-picker-col">' +
                '<div class="pfd-picker-h"><b>Блоки для дашборда</b><span>Выберите блок — справа появится его превью</span></div>' +
                '<div class="pfd-picker-list">' + rows.join('') + '</div>' +
            '</div>' +
            '<div class="pfd-pickpv" id="pfdPickPv"></div>';
    }
    // выбранный в списке блок/семейство (для тёмной кнопки «Добавить на дашборд»)
    var pflSelectedId = null;
    // клик/наведение на строку → наполнить превью-сцену справа. Для семейства — стопка дизайнов.
    window.pfdPickPreview = function (id) {
        var pv = document.getElementById('pfdPickPv'); if (!pv) return;
        pflSelectedId = id;
        if (id.indexOf('fam:') === 0) pfdRenderFamilyPreview(pv, id.slice(4));
        else pfdRenderSinglePreview(pv, id);
        pv.classList.add('show');
        var host = document.getElementById('pflPanel');
        if (host) host.querySelectorAll('.pfd-pick').forEach(function (r) {
            r.classList.toggle('active', r.getAttribute('data-pick') === id);
        });
        // карта живая ВСЕГДА (реальный рынок); новости — только в живом режиме (в демо строки статичные)
        requestAnimationFrame(function () {
            try { if (document.querySelector('#pfdPickPv .pfhm-box')) PF.pfdHeatRepaintSoon(); } catch (e) {}
            try { if (document.querySelector('#pfdPickPv .pf-newsblk') && document.querySelector('#pfdPickPv .pfd-pick-tag.live')) PF.renderPosNews(); } catch (e) {}
        });
    };
    // одиночный блок: превью + подвал с названием и тёмной кнопкой добавления
    function pfdRenderSinglePreview(pv, id) {
        var noPf = pfdPickNoPf();
        var name = id === '__note' ? 'Заметка' : ((pfdShelfBlockById(id) || {}).name || id);
        var desc = PFD_PICK_DESC[id] || '';
        pv.innerHTML = pfdPickPvHtml(id, name, noPf) +
            '<div class="pfl-pv-foot">' +
                '<div class="pfl-pv-meta"><b>' + esc(name) + '</b>' + (desc ? '<span>' + esc(desc) + '</span>' : '') + '</div>' +
                '<button type="button" class="pfl-pv-add" onclick="pfdAddSelected()">' + PFD_PLUS_SVG + '<span>Добавить на дашборд</span></button>' +
            '</div>';
    }
    // семейство: дизайны СТОПКОЙ — каждый показан ЦЕЛИКОМ (крупное превью), карточка
    // ВЫБИРАЕТСЯ кликом (рамка), внизу ОДНА общая кнопка «Добавить виджет» добавляет
    // выбранный дизайн. Так видно оба варианта полностью, а не по обрезку с кнопкой у каждого.
    var pflFamPick = null;   // id выбранного дизайна семейства (для общей кнопки)
    function pfdRenderFamilyPreview(pv, key) {
        var fam = pfdFamilyByKey(key); if (!fam) { pv.innerHTML = ''; return; }
        var noPf = pfdPickNoPf();
        // выбор по умолчанию — ПЕРВЫЙ ещё не добавленный дизайн (если прежний сбит/добавлен)
        var avail = fam.variants.filter(function (v) { return PF.dashCfg.hidden[v.id] !== 0; });
        var famHas = fam.variants.some(function (v) { return v.id === pflFamPick; });
        if (!famHas || PF.dashCfg.hidden[pflFamPick] === 0) pflFamPick = (avail[0] || fam.variants[0]).id;
        var cards = fam.variants.map(function (v) {
            var added = PF.dashCfg.hidden[v.id] === 0;
            var sel = !added && v.id === pflFamPick;
            // без большой рамки/бейджа «Выбрано» (их было слишком много): одно превью-окно,
            // выбор — тонкое кольцо + маленькая галочка в углу, подпись обычным текстом
            return '<div class="pfl-choice' + (added ? ' added' : '') + (sel ? ' selected' : '') + '" ' +
                (added ? '' : 'role="button" tabindex="0" aria-pressed="' + (sel ? 'true' : 'false') + '" onclick="pfdFamPick(\'' + jsArg(v.id) + '\')" ') + '>' +
                '<div class="pfl-choice-pv">' + pfdPickPvHtml(v.id, v.label, noPf) +
                    (sel || added ? '<span class="pfl-choice-tick' + (added ? ' is-added' : '') + '">' + PF.CHECK_SVG + '</span>' : '') +
                '</div>' +
                '<div class="pfl-choice-cap"><b>' + esc(v.label) + '</b><span>' + esc(v.desc) + (added ? ' · на дашборде' : '') + '</span></div>' +
            '</div>';
        }).join('');
        var allAdded = avail.length === 0;
        pv.innerHTML = '<div class="pfl-fam">' +
            '<div class="pfl-fam-h"><b>' + esc(fam.name) + '</b><span>Оба дизайна показаны целиком — выберите нужный</span></div>' +
            '<div class="pfl-fam-list">' + cards + '</div>' +
            '<div class="pfl-pv-foot">' +
                '<div class="pfl-pv-meta"><b>' + esc(fam.name) + '</b><span>' + (allAdded ? 'Оба дизайна уже на дашборде' : 'Выделите дизайн рамкой и добавьте') + '</span></div>' +
                (allAdded
                    ? '<span class="pfl-pv-add is-added">' + PF.CHECK_SVG + '<span>Добавлено</span></span>'
                    : '<button type="button" class="pfl-pv-add" onclick="pfdAddSelected()">' + PFD_PLUS_SVG + '<span>Добавить виджет</span></button>') +
            '</div>' +
        '</div>';
    }
    // выбор дизайна семейства (рамка): перерисовываем ТОЛЬКО превью (без ре-рендера панели —
    // фокус/список целы), затем перекрашиваем карту, если она в выбранной карточке
    window.pfdFamPick = function (id) {
        if (PF.dashCfg.hidden[id] === 0) return;   // добавленный дизайн не выбираем
        pflFamPick = id;
        var pv = document.getElementById('pfdPickPv'), fam = pfdFamilyOfId(id);
        if (pv && fam) {
            pfdRenderFamilyPreview(pv, fam.key);
            requestAnimationFrame(function () { try { if (document.querySelector('#pfdPickPv .pfhm-box')) PF.pfdHeatRepaintSoon(); } catch (e) {} });
        }
    };
    // добавить конкретный виджет (в т.ч. отдельный дизайн семейства); выбор в списке сохраняем,
    // чтобы после ре-рендера остаться на том же блоке/семействе (кнопка станет «Добавлено»)
    window.pfdAddWidget = function (id) {
        if (PF.dashCfg.hidden[id] === 0) return;   // уже на дашборде
        pfdPushUndo();
        delete PF.dashCfg.cleared;   // одноразовый призрак «после очистки» уходит
        PF.dashCfg.hidden[id] = 0;
        // «Панель управления» — всегда верхней полосой во всю ширину: в НАЧАЛО порядка, span 12
        if (id === 'panel') {
            PF.dashCfg.order = (PF.dashCfg.order || []).filter(function (x) { return x !== 'panel'; });
            PF.dashCfg.order.unshift('panel');
            PF.dashCfg.span = PF.dashCfg.span || {}; PF.dashCfg.span.panel = 12;
            PF.dashCfg.col = PF.dashCfg.col || {}; PF.dashCfg.col.panel = 1;
        }
        saveDashCfg();
        pfdRerender();
        pfdScrollToBlock(id);
        toast(id === 'panel' ? 'Панель управления добавлена' : 'Блок добавлен на дашборд');
    };
    // тёмная кнопка «Добавить виджет»: для семейства — добавляет ВЫБРАННЫЙ дизайн (pflFamPick),
    // для одиночного блока — сам блок; затем ре-рендер и выбор следующего
    window.pfdAddSelected = function () {
        var id = pflSelectedId;
        if (id && id.indexOf('fam:') === 0) {          // семейство — добавляем выбранный дизайн
            if (pflFamPick && PF.dashCfg.hidden[pflFamPick] !== 0) pfdAddWidget(pflFamPick);
            return;
        }
        if (!id) return;
        if (id === '__note') { pfdAddNote(); return; }
        pfdAddWidget(id);
        pflSelectedId = null;   // блок ушёл со списка → pflInitPreview выберет следующий
    };
    // R7: после ре-рендера пикера чистим выбор от виджетов, которых в каталоге больше нет
    // (админ спрятал / портфелей стало меньше). Выбор МНОЖЕСТВЕННЫЙ и переживает смену
    // категории/поиска — набирать пачку можно из разных разделов, поэтому фильтруем по
    // ПОЛНОМУ каталогу (pfl2Visible), а не по видимому списку (pfl2Filtered).
    function pflInitPreview() {
        if (!dq('pflPanel')) return;
        var ok = {};
        pfl2Visible().forEach(function (w) { ok[w.id] = 1; });
        var kept = pfl2SelIds.filter(function (id) { return ok[id]; });
        if (kept.length === pfl2SelIds.length && (!pfl2Sel || ok[pfl2Sel])) return;
        pfl2SelIds = kept;
        if (!pfl2Sel || !ok[pfl2Sel]) pfl2Sel = kept.length ? kept[kept.length - 1] : null;
        pfl2Paint(['main', 'set', 'foot']);
    }

    // Чипы готовых раскладок для теневых виджетов (обучающий призрак новой вкладки и
    // призрак после «Очистить»): до 4 вариантов текущей подвкладки из pfl3Options
    // (базовая/стандартная, ваша сохранённая, общие пресеты) — применяются одним кликом.
    function pfxgLaysHtml() {
        var chips = '', cnt = 0;
        try {
            pfl3Options().forEach(function (o) {
                if (!o.snap || cnt >= 4) return;
                cnt++;
                chips += '<button type="button" class="pfxg-lay" onclick="' + pfl3ApplyCall(o) + '" title="Применить раскладку «' + esc(o.name) + '»">' +
                    PF.PFDGRID_SVG + '<span>' + esc(o.name) + '</span></button>';
            });
        } catch (e) {}
        return chips ? '<div class="pfxg-lays"><span class="pfxg-lays-l">или готовая раскладка</span><div class="pfxg-lays-r">' + chips + '</div></div>' : '';
    }
    // ---- новый «Обзор» в сетке, только от 1240px ----
    // «Новости» и «Выплаты» стоят одной карточкой: её рисует ov:pay, а виджет новостей остаётся
    // в разметке скрытым (ovx-pair) и грузит ленту. Ширина у пары своя, поэтому размеры, которые
    // виджеты имеют по отдельности на узком экране, целы.
    var OV_EV = 'ov:ev';
    function pfdOvPair(ids) {
        var h = PF.dashCfg.hidden || {};
        return window.matchMedia('(min-width: 1240px)').matches &&
            (ids ? ids.indexOf('news') >= 0 && ids.indexOf('ov:pay') >= 0 : h.news === 0 && h['ov:pay'] === 0);
    }
    // виджет новостей, скрытый в паре: места не занимает, перетаскиванию не сосед
    function pfdInPair(el) { return el.getAttribute('data-pfd') === 'news' && !el.offsetWidth && !!el.closest('.ovx-pair'); }
    // «Состав» справа от большого блока (8 + 4 колонки) держит ширину «Заявки» терминала,
    // остальное место получают левые восемь колонок (ovx-side)
    // cells — [id, ширина] видимых карточек по порядку
    function pfdOvSide(cells) {
        var at = 0;
        return cells.some(function (c, i) {
            if (at + c[1] > 12) at = 0;
            var n = cells[i + 1], ok = c[0] === 'ov:stage' && !at && c[1] === 8 && !!n && n[0] === 'ov:comp' && n[1] === 4;
            at += c[1];
            return ok;
        });
    }
    // порядок сменили перетаскиванием: сетка в DOM уже новая, а перерисовки не было
    function pfdOvSideSync() {
        var g = document.getElementById('pfdGrid');
        if (!g || !g.querySelector('.ovx')) return;
        g.classList.toggle('ovx-side', pfdOvSide(Array.prototype.filter.call(g.children, function (c) {
            return c.classList.contains('pfd-item') && !pfdInPair(c);
        }).map(function (c) { return [c.getAttribute('data-pfd'), +(/span (\d+)/.exec(c.style.gridColumn) || [])[1] || 0]; })));
    }
    function pfdBodyHtml(favStr, noBonds) {
        var blocks = pfdBlocks(favStr, noBonds);
        var byId = {};
        blocks.forEach(function (b) { byId[b.id] = b; });
        var ordered = [];
        (PF.dashCfg.order || []).forEach(function (id) {
            if (byId[id]) { ordered.push(byId[id]); delete byId[id]; }
        });
        blocks.forEach(function (b) { if (byId[b.id]) ordered.push(b); });   // новые блоки — в конец
        // ГЕРОЙ ВСЕГДА ПЕРВЫЙ. Он отвечает на вопрос, с которого страницу открывают,
        // и под ним стоит единственное акцентное действие — ниже первого экрана
        // и то и другое бессмысленно. Правило важнее пользовательского порядка:
        // без него у всех, кто уже собрал свою раскладку, новый блок молча уехал
        // бы в конец списка (там он и оказался при первой сборке). Перетащить
        // остальные блоки это не мешает — закреплён только он.
        var hi = ordered.findIndex(function (b) { return b.id === 'hero'; });
        if (hi > 0) ordered.unshift(ordered.splice(hi, 1)[0]);
        var shown = [], hiddenB = [];
        ordered.forEach(function (b) { (pfdIsHidden(b) ? hiddenB : shown).push(b); });

        var ids = shown.map(function (b) { return b.id; }), pair = pfdOvPair(ids), cells = [];
        var items = shown.map(function (b) {
            var html = b.htmlFn();
            if (!html) return '';
            var span = clamp(+(PF.dashCfg.span[b.id]) || b.span, PFD_MIN_SPAN, 12);
            if (pair && b.id === 'ov:pay') span = clamp(+PF.dashCfg.span[OV_EV] || 8, 6, 12);
            if (!pair || b.id !== 'news') cells.push([b.id, span]);
            var h = pfdHOf(b.id);   // с полом карточки портфеля (PFD_PF_MIN_H)
            var isPanel = b.id === 'panel';
            // низкий общий пол (72): ресайз сохраняет высоту только выше натуральной, поэтому
            // клампу нечего «поднимать» — а порог 240 раньше насильно раздувал компактные блоки
            var minH = 72;
            // Панель — контент-бар: заданная высота работает как МИНИМУМ (растёт под контент при
            // узкой ширине — кнопки не режутся), БЕЗ hset-клипа (меню/поповеры не обрезаются).
            // мягкий пресет (S/L) высоту в разметку НЕ пишет: её ставит pfdSoftFit уже в DOM,
            // когда известна натуральная высота блока (см. pfdSchedulePack)
            var soft = pfdSoftMode(b.id);
            var style = 'grid-column: span ' + span + ';' +
                ((h && !soft) ? ((isPanel ? 'min-height:' : 'height:') + clamp(h, minH, 1400) + 'px;') : '');
            var hsetClass = (h && !isPanel && !soft) ? ' pfd-hset' : '';
            // Высокая «Панель управления»: контент раскладывается по ВСЕЙ высоте (идентити сверху,
            // KPI акцентом, кнопки снизу), а не висит компактной группой в центре пустоты. Порог
            // PFD_PANEL_TALL ≈ натуральной высоте колонки — ниже него панель = компактная полоса
            // (сжимается плавно до ~84px), выше = герой-колонка (переход без «залипания»/наезда).
            if (isPanel && h >= PFD_PANEL_TALL) hsetClass += ' pfd-ptall';
            // Кнопка УДАЛЕНИЯ блока (2026-07-29 глаз-«скрыть» у виджетов снят — путь
            // остался один: корзина здесь, возврат из пикера «Виджет»):
            //  • заметка / портфель — СВОЯ кнопка уже есть в шапке карточки (pfnt-trash / глаз .pfc-act),
            //    в chrome не дублируем; глаз портфеля — единственное оставшееся «скрыть»;
            //  • ВИДЖЕТ (defHidden: KPI/график/карта/новости) — УДАЛИТЬ (корзина .pfd-cardrm ВНУТРИ
            //    карточки, как у заметки, по hover), вернётся из «Конструктор → Добавить блок»;
            //  • «Календарь выплат»/«Сводка» — та же корзина, но угловым оверлеем .pfd-eye
            //    (правый-верхний угол напротив заголовка): своей шапки-хрома у них нет;
            //  • «Избранное» — своя пара «настройки+корзина» ВНУТРИ шапки, рядом с инфо-иконкой
            //    (см. favHtml/showHide) — угловой оверлей там наезжал на «+» → терминал;
            //  • «Ставки рынка» — та же пара в последней плитке (см. PF.ratesHtml);
            //  • «История сделок» — своей кнопки НЕТ (правый угол шапки занят .pft-toggle):
            //    блок живёт, пока есть операции.
            var hideBtn = '';
            if (b.isNote || b.id.indexOf('pf:') === 0 || pfdOwnChrome(b.id)) {
                // R9.2: plist/pdetail/терминал рисуют кнопки блока САМИ — внутри своей
                // шапки, слева от собственных контролов (см. pfdInChromeHtml). Угловые
                // кнопки им не годились: у «Моих портфелей» они выдавливали сортировку
                // 78-px отступом, у «Составов» (шапки .pf-ch нет вовсе) падали прямо на
                // «Ребалансировать», а у терминала — на лупу и подпись счёта в углу.
                hideBtn = '';
            } else if (b.defHidden) {
                // корзина ВНУТРИ карточки (как у заметки .pfnt-trash): тихая иконка в правом-верхнем
                // углу шапки, проявляется по hover; у виджетов с контролами в шапке место освобождает
                // .pfd-rmable (padding-right), у KPI шапки нет — угол и так свободен.
                // Рядом — шестерёнка настроек виджета (тема/высота, у графика — вид/период):
                // открывает поповер .pfdcfg-pop прямо на блоке (см. pfdCfgOpen ниже)
                hideBtn = '<button class="pfd-cardcfg" title="Настройки виджета" aria-label="Настройки виджета" onclick="pfdCfgOpen(\'' + jsArg(b.id) + '\', event)">' + PFDCFG_GEAR_SVG + '</button>' +
                    '<button class="pfd-cardrm" title="Удалить виджет (вернуть — «Добавить блок» в Конструкторе)" aria-label="Удалить виджет" onclick="pfdHideBlock(\'' + jsArg(b.id) + '\')">' + PF.NOTE_TRASH_SVG + '</button>';
            } else if (b.id === 'cal' || b.id === 'sum') {
                // корзина в оверлее .pfd-eye — на месте прежнего глаза (правый-верхний угол
                // напротив заголовка, как у карточки портфеля). Иконка и слово изменились
                // вместе с механикой: блок теперь УДАЛЯЮТ, а не прячут. Исключение: когда
                // блок cal показывает «Ставки рынка» (noBonds) — заголовка нет, а кнопка
                // сидит в последней плитке (см. PF.ratesStackHtml), оверлей не нужен.
                if (!(b.id === 'cal' && noBonds)) {
                    hideBtn = '<span class="pfd-eye"><button class="pfc-act" title="Удалить виджет (вернуть — кнопка «Виджет» в шапке)" aria-label="Удалить виджет" onclick="pfdHideBlock(\'' + jsArg(b.id) + '\')">' + PF.NOTE_TRASH_SVG + '</button></span>';
                }
            }
            // «живой» chrome у КАЖДОГО блока сетки: НЕВИДИМАЯ полоса-хват по ВЕРХНЕЙ ГРАНИ
            // (.pfd-move — курсор сам «ладошка», за неё блок тянется, никакой бирки), кнопка
            // скрыть/удалить и три зоны ресайза (правая кромка/нижняя/уголок). Без текстового
            // бейджа размера и без native-подсказок (title) на кромках — подсказка ресайза
            // ТОЛЬКО курсором (↔/↕/⤡), никаких «туттипов» при перетаскивании грани.
            var chrome = '<div class="pfd-chrome">' +
                '<span class="pfd-move" aria-hidden="true"></span>' +
                hideBtn +
                '<span class="pfd-rs-l"></span>' +
                '<span class="pfd-rs-r"></span>' +
                '<span class="pfd-rs-b"></span>' +
                '<span class="pfd-rs"></span>' +
            '</div>';
            // тема виджета: ВСЕГДА «стекло» (полупрозрачная поверхность с бликом, как у
            // плиток тепловой карты) — см. .pfd-thm-* в portfolios-r7.css. Выбор расцветки
            // убран из пикера и поповера настроек, поэтому сохранённые старые значения
            // (PF.dashCfg.thm) не читаем — они лежат нетронутыми на случай возврата выбора.
            var thmCls = ' pfd-thm-glass';
            return '<div class="pfd-item' + hsetClass + thmCls + (b.defHidden ? ' pfd-rmable' : '') + '" data-pfd="' + esc(b.id) + '" style="' + style + '">' +
                chrome +
                '<div class="pfd-body">' + html + '</div>' +
            '</div>';
        }).join('');

        // R9.1: обучающий «теневой виджет» на вкладке-портфеле — подсказывает про
        // пикер, пока пользователь ни разу его отсюда не открыл. Первый клик улетает
        // FAB-ом в правый нижний угол (pfxGhostClick) и больше призрак не показывается.
        // Обычный .pfd-item для masonry-пакера, но БЕЗ chrome (не тянется/не режется)
        // и вне PF.dashCfg.order (saveDashCfg его не знает и не сохранит).
        if (pfxIsPfTab(PF.dashTab) && shown.length && !PF.pfxFabSeen() && !PF.dashEdit && !PF.dashCfg.cleared) {
            // R9.3: подпись призрака подстраивается под состав портфеля вкладки —
            // облигационному предлагаем календарь выплат, акционному — лидеров дня
            var gsub = 'график капитала, календарь выплат, новости — соберите вкладку под себя';
            var gp = findPf(PF.dashTab.slice(3));
            if (gp) {
                var gc = calcPf(gp);
                var gB = gc.hs.some(function (x) { return x.h.type === 'bond'; });
                var gS = gc.hs.some(function (x) { return x.h.type !== 'bond'; });
                if (gB && !gS) gsub = 'календарь выплат, дивиденды и купоны, график капитала — соберите вкладку под облигации';
                else if (gS && !gB) gsub = 'лидеры дня, новости по позициям, карта рынка — соберите вкладку под акции';
                else if (gS && gB) gsub = 'распределение активов, календарь выплат, лидеры дня — соберите вкладку под себя';
            }
            // тот же блок чипов раскладок, что у призрака очистки: новую вкладку можно
            // собрать одним кликом, не открывая пикер (просьба 2026-07-17). Кнопка-пикер
            // теперь ВНУТРИ обёртки (в кнопку нельзя вкладывать кнопки-чипы); полёт
            // кометы не тронут — pfxGhostClick меряет closest('.pfd-item').
            items += '<div class="pfd-item pfxg-item" data-pfd="__ghost" style="grid-column: span 4;">' +
                '<div class="pfd-body"><div class="pfxg-ghost">' +
                    '<button type="button" class="pfxg-mainbtn" onclick="pfxGhostClick(event)" title="Открыть пикер виджетов">' +
                        '<span class="pfxg-plus">' + PFD_PLUS_SVG + '</span>' +
                        '<b>Добавить виджет</b>' +
                        '<i>' + gsub + '</i>' +
                    '</button>' +
                    // R10.1: мини-демо «двигайте и растягивайте» — две плитки-скелета в цикле
                    // меняются местами и тянут общий край, как настоящие виджеты за .pfd-move
                    // и .pfd-rs-l/-r; чистая CSS-анимация, кликов не ловит (pointer-events none)
                    '<div class="pfxg-demo" aria-hidden="true">' +
                        '<div class="pfxg-demo-stage"><span class="pfxg-dtile pfxg-dtile-a"></span><span class="pfxg-dtile pfxg-dtile-b"></span></div>' +
                        '<span class="pfxg-demo-t">виджеты живые: тяните за шапку — поменяются местами, за края — изменят размер</span>' +
                    '</div>' +
                    pfxgLaysHtml() +
                '</div></div>' +
            '</div>';
        }

        // R10: одноразовый теневой виджет после «Очистить подвкладку» (cfg.cleared):
        // портфели остались, остальное убрано — призрак предлагает открыть пикер или
        // применить готовую раскладку прямо на месте. Исчезает с первым добавленным
        // виджетом/раскладкой (delete cfg.cleared в pfdAddWidget/pfApplyPreset/…).
        if (PF.dashCfg.cleared && shown.length && !PF.dashEdit && !PF.pfl3Open) {
            items += '<div class="pfd-item pfxg-item" data-pfd="__ghost" style="grid-column: span 4;">' +
                '<div class="pfd-body"><div class="pfxg-ghost pfxg-ghost--clr">' +
                    '<button type="button" class="pfxg-mainbtn" onclick="pfLayoutToggle(event)" title="Открыть пикер виджетов">' +
                        '<span class="pfxg-plus">' + PFD_PLUS_SVG + '</span>' +
                        '<b>Добавить виджет</b>' +
                        '<i>страница очищена — соберите её заново или примените готовую раскладку</i>' +
                    '</button>' +
                    pfxgLaysHtml() +
                '</div></div>' +
            '</div>';
        }

        // R8: подвкладка без единого видимого блока (всё скрыли / пустой сид будущей
        // вкладки) — не голая пустота, а приглашение собрать дашборд
        if (!shown.length || !items) {
            items = '<div class="pfx-emptytab" style="grid-column: 1 / span 12">' +
                '<div class="pfpc-state"><div class="pfpc-state-art">' + PF.PFDGRID_SVG + '</div>' +
                '<div class="pfpc-state-t">Здесь пока пусто</div>' +
                '<div class="pfpc-state-s">Соберите подвкладку под себя: добавьте виджеты — их можно двигать, растягивать и скрывать.</div>' +
                '<button type="button" class="pfl-pv-add pfx-emptytab-btn" onclick="pfLayoutToggle(event)">' + PFD_PLUS_SVG + '<span>Добавить виджет</span></button>' +
            '</div></div>';
        }

        // Полка скрытых блоков для карточки «Настройка раскладки» (список + превью).
        // Содержимое превью собирается ЛЕНИВО при выборе строки — блоки тяжёлые.
        pfdShelfBlocks = hiddenB.slice();
        pfdPickerOpen = false;
        // Карточка настройки раскладки открывается кнопкой «Раскладка» в шапке страницы
        // (PF.dashEdit) и живёт НАД сеткой; в ней шапка (Вернуть стандартную / Сохранить / ✕)
        // и список блоков с превью. Сама сетка ниже остаётся живой (drag/resize/скрытие).
        // R8: вторым жильцом того же места может быть панель «Раскладки» (pfl3).
        var panel = PF.dashEdit ? pflPanelHtml() : (PF.pfl3Open ? pfl3PanelHtml() : '');
        // pfd-masonry БОЛЬШЕ НЕ СТАВИМ (раунд «Витраж»): жадная упаковка уводила
        // колонки в независимые цепочки. Ряды держит сам CSS-grid, pfdPack при этом
        // выходит по первому же гарду и остаётся только для полноэкранного режима.
        var fsCls = (PF.pftFsOn && PF.pftFsOn()) ? ' pfd-masonry pfd-fs' : '';
        var ov = PF.ovxFrame ? PF.ovxFrame(ids) : { top: '', end: '' };
        var ovCls = (ids.indexOf('news') >= 0 && ids.indexOf('ov:pay') >= 0 ? ' ovx-pair' : '') + (pfdOvSide(cells) ? ' ovx-side' : '');
        return ov.top + panel + '<div class="pfd-grid pfd-live' + fsCls + ovCls + (PF.dashEdit ? ' editing' : '') + '" id="pfdGrid">' + items + '</div>' + ov.end;
    }
    // ---- сохранённая раскладка: снимок + сравнение (для «Сохранено» и «Вернуть сохранённую») ----
    // Каждая правка автосохраняется в pf_dash_v1 (рабочее состояние переживает перезагрузку),
    // но «Сохранить» отдельно кладёт КОНТРОЛЬНУЮ ТОЧКУ (PF.dashCfg.saved). Пока рабочий вид совпадает
    // с ней — кнопка показывает «Сохранено»; изменил что-то — снова «Сохранить». А «Вернуть
    // сохранённую» откатывает рабочий вид к этой точке.
    function pfdSavedSnap() {
        return { order: (PF.dashCfg.order || []).slice(),
            span: Object.assign({}, PF.dashCfg.span), h: Object.assign({}, PF.dashCfg.h),
            hm: Object.assign({}, PF.dashCfg.hm || {}),
            hidden: Object.assign({}, PF.dashCfg.hidden), col: Object.assign({}, PF.dashCfg.col),
            thm: Object.assign({}, PF.dashCfg.thm || {}),
            notes: JSON.parse(JSON.stringify(PF.dashCfg.notes || [])),
            allocPf: PF.dashCfg.allocPf || 'all' };
    }
    function pfdCanonMap(m) { var o = {}; Object.keys(m || {}).sort().forEach(function (k) { o[k] = m[k]; }); return o; }
    function pfdLayoutSig(snap) {
        snap = snap || {};
        return JSON.stringify([snap.order || [], pfdCanonMap(snap.span), pfdCanonMap(snap.h),
            pfdCanonMap(snap.hm),
            pfdCanonMap(snap.hidden), pfdCanonMap(snap.col), snap.allocPf || 'all',
            pfdCanonMap(snap.thm),
            (snap.notes || []).map(function (n) { return [n.id, n.text || '', n.items || [], n.due || '']; })]);
    }
    function pfdLayoutSaved() { return !!(PF.dashCfg.saved && pfdLayoutSig(pfdSavedSnap()) === pfdLayoutSig(PF.dashCfg.saved)); }
    // обновить кнопку «Сохранить/Сохранено» и доступность «Вернуть сохранённую» без ре-рендера
    function pfdUpdateSaveBtn() {
        var btn = document.getElementById('pflSaveBtn');
        if (btn) {
            var done = pfdLayoutSaved();
            btn.classList.toggle('done', done);
            btn.innerHTML = (done ? PF.CHECK_SVG + '<span>Сохранено</span>' : PF.CHECK_SVG + '<span>Сохранить раскладку</span>');
            btn.title = done ? 'Текущий вид уже сохранён' : 'Закрепить текущую раскладку за собой';
        }
        var rst = document.getElementById('pflRestoreBtn');
        if (rst) rst.style.display = PF.dashCfg.saved ? '' : 'none';
    }
    // карточка «Настройка раскладки»: шапка (только заголовок + ✕), тело (список+превью),
    // ПОДВАЛ с действиями раскладки (Стандартная / Сохранённая / Сохранить) — блок действий
    // вынесен из шапки карточки вниз, чтобы шапка не была перегружена и читалась ясно.
    // R7: пикер-модал по референсу — категории слева, карточки виджетов с ДЕМО-превью
    // в центре, настройки выбранного виджета справа, бар выбора снизу. Вся логика —
    // в секции «ПИКЕР "ДОБАВИТЬ ВИДЖЕТ"» ниже (pfl2*).
    // Лупа, плюс шапки и четыре плитки подсказки — глифы мокапа overview3 (набор
    // `I`: search, plus, grid4), той же обводкой, что и категории.
    var PFL2_LOUPE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.2" y2="16.2"/></svg>';
    var PFL2_PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
    var PFL2_GRID4 = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>';
    function pflPanelHtml() {
        return '<div class="pfl-panel pfl2" id="pflPanel">' +
            '<div class="pfl-head">' +
                '<div class="pfl-head-t">' +
                    '<span class="pfl-head-ic">' + PFL2_PLUS + '</span>' +
                    '<div class="pfl-head-tx"><b>Магазин виджетов</b>' +
                        '<span>добавятся на «' + esc(pfxTabLabel(PF.dashTab)) + '» — выберите и настройте</span></div>' +
                '</div>' +
                '<button type="button" class="pfl-x" onclick="pfLayoutClose()" aria-label="Закрыть">' + PF.XMARK_SVG + '</button>' +
            '</div>' +
            '<div class="pfl2-body">' +
                '<aside class="pfl2-side">' +
                    '<div class="pfl2-search">' + PFL2_LOUPE +
                        '<input type="text" id="pfl2Qinp" placeholder="Поиск виджетов" value="' + esc(pfl2Q) + '" oninput="pfl2Search(this.value)">' +
                    '</div>' +
                    '<div class="pfl2-cats" id="pfl2Cats">' + pfl2CatsHtml() + '</div>' +
                    '<div class="pfl2-hint"><span class="pfl2-hint-ic">' + PFL2_GRID4 + '</span>' +
                        '<span>Перетаскивайте виджеты, чтобы менять порядок</span></div>' +
                '</aside>' +
                '<div class="pfl2-main" id="pfl2Main">' + pfl2MainHtml() + '</div>' +
                '<aside class="pfl2-set" id="pfl2Set">' + pfl2SetHtml() + '</aside>' +
            '</div>' +
            '<div class="pfl2-foot" id="pfl2Foot">' + pfl2FootHtml() + '</div>' +
        '</div>';
    }
    // ---- поповер раскладки (иконка рядом с «Добавить виджет»): базовая/индивидуальная/сохранить.
    // Наполняется из updateLayoutBtn при каждом ре-рендере — состояние всегда актуально.
    // Раскладку можно ВЗЯТЬ из трёх мест — базовая, своя сохранённая, общий пресет. Раньше
    // каждое рисовалось по-своему (кнопка / кнопка / карточки с эскизом), и нигде не было
    // видно, что применено ПРЯМО СЕЙЧАС. Теперь это ОДИН список одинаковых строк
    // (эскиз + имя + пояснение + отметка «сейчас»), а сверху — строка состояния.
    // Снимок базовой для текущей подвкладки: своя (задал админ) или системная —
    // pfdStandardCfg на «Обзоре», сид pfxTabSeed на подвкладках.
    function pfBaseSnapNow() {
        var base = pfBaseFor();
        if (base) return pfPresetInstantiate(base);
        if (PF.dashTab !== 'overview') {
            var seed = pfxTabSeed(PF.dashTab);
            return { order: seed.order, span: seed.span, h: {}, hidden: seed.hidden, col: seed.col, allocPf: 'all' };
        }
        var std = pfdStandardCfg();
        return { order: std.order, span: std.span, h: {}, hidden: Object.assign({}, std.hidden || {}),
            col: std.col, allocPf: 'all' };
    }
    // Что применено сейчас: сравниваем СТРУКТУРНУЮ подпись (без заметок — они личные и
    // в пресет не входят). Ничего не совпало → пользователь сам подвинул блоки.
    function pfLayoutActive() {
        var cur;
        try { cur = pfStructSig(PF.dashCfg); } catch (e) { return { k: 'custom' }; }
        try { if (pfStructSig(pfBaseSnapNow()) === cur) return { k: 'base' }; } catch (e) {}
        if (PF.dashCfg.saved) { try { if (pfStructSig(PF.dashCfg.saved) === cur) return { k: 'saved' }; } catch (e) {} }
        var tabPresets = pfPresetsOfTab();
        for (var i = 0; i < tabPresets.length; i++) {
            if (pfPresetActive(tabPresets[i])) return { k: 'preset', id: tabPresets[i].id, name: tabPresets[i].name };
        }
        return { k: 'custom' };
    }
    // строка-вариант: эскиз + имя + пояснение + отметка. Одинаковая для базовой,
    // сохранённой и пресетов — выбор читается как выбор, а не как три разные кнопки.
    function pfLayoutOptHtml(o) {
        // эскиз строим по ПОРТАТИВНОМУ снимку: pfPresetThumbSvg подписывает карточки
        // портфелей позиционно (П1, П2…) и реальные id ему не по зубам
        var thumb = '';
        try { thumb = pfPresetThumbSvg(o.portable ? o.snap : pfPresetTemplate(o.snap)); } catch (e) {}
        return '<div class="pfl-opt' + (o.active ? ' active' : '') + '">' +
            '<button type="button" class="pfl-opt-card" onclick="' + o.action + '" title="' + attr(o.title || '') + '">' +
                '<span class="pfl-opt-thumb">' + (thumb || '<span class="pfl-opt-nothumb">' + PF.PFDGRID_SVG + '</span>') + '</span>' +
                '<span class="pfl-opt-cap"><b>' + esc(o.name) + '</b><i>' + esc(o.sub) + '</i></span>' +
                (o.active ? '<span class="pfl-opt-now">' + PF.CHECK_SVG + 'сейчас</span>'
                          : '<span class="pfl-opt-go">применить</span>') +
            '</button>' + (o.extra || '') +
        '</div>';
    }
    function pfLayoutCfgPopHtml() {
        var saved = pfdLayoutSaved();
        var admin = pfIsAdmin();
        var count = visibleItems().length;
        var hasBase = !!pfBaseFor();
        var act = pfLayoutActive();
        // R8: раскладка пер-вкладочная — подпись базовой зависит от подвкладки
        var baseScope = PF.dashTab === 'overview'
            ? count + ' ' + PF.plural(count, 'портфель', 'портфеля', 'портфелей')
            : 'подвкладка «' + pfxTabLabel(PF.dashTab) + '»';
        var PIN_IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" x2="12" y1="17" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17z"/></svg>';

        // ---- шапка панели: имя + явный ✕ (панель открывается кликом и живёт до закрытия) ----
        var html = '<div class="pfl-cfg-head"><b>Раскладка и вид</b>' +
            '<button type="button" class="pfl-cfg-x" onclick="pfCfgPopClose()" aria-label="Закрыть">' + PF.XMARK_SVG + '</button></div>';

        // ---- строка состояния: что применено и сохранено ли ----
        var actName = act.k === 'base' ? (hasBase ? 'Базовая' : 'Стандартная')
            : act.k === 'saved' ? 'Ваша сохранённая'
            : act.k === 'preset' ? ('Пресет «' + (act.name || 'без имени') + '»')
            : 'Изменённая вручную';
        var actSub = act.k === 'custom'
            ? (saved ? 'совпадает с сохранённой' : 'не сохранена — кнопка внизу')
            : (saved ? 'сохранена' : 'не сохранена');
        html += '<div class="pfl-cfg-now' + (act.k === 'custom' && !saved ? ' warn' : '') + '">' +
            '<i>Сейчас применено</i><b>' + esc(actName) + '</b><span>' + esc(actSub) + '</span></div>';

        // ---- ЕДИНЫЙ список вариантов ----
        html += '<div class="pfl-cfg-h">Выбрать раскладку</div><div class="pfl-cfg-list">';
        html += pfLayoutOptHtml({
            name: hasBase ? 'Базовая' : 'Стандартная',
            sub: (hasBase ? 'задана администратором' : 'вид по умолчанию') + ' · ' + baseScope,
            snap: pfBaseSnapNow(), active: act.k === 'base', action: 'pfLayoutReset()',
            title: 'Вернуть базовую раскладку (' + baseScope + ')',
            extra: admin ? '<div class="pfl-opt-adm">' +
                '<button type="button" class="pfl-cfg-mini" onclick="pfSetBasePreset()" title="Сделать текущую раскладку базовой (' + attr(baseScope) + ', для всех)" aria-label="Сделать базовой">' + PIN_IC + '</button>' +
                (hasBase ? '<button type="button" class="pfl-cfg-mini" onclick="pfResetBasePreset()" title="Сбросить базовую (' + attr(baseScope) + ') к системной" aria-label="Сбросить базовую">' + PF.UNDO_SVG + '</button>' : '') +
            '</div>' : ''
        });
        if (PF.dashCfg.saved) {
            html += pfLayoutOptHtml({
                name: 'Ваша сохранённая', sub: 'та, что вы закрепили за собой',
                snap: PF.dashCfg.saved, active: act.k === 'saved', action: 'pfLayoutRestoreSaved()',
                title: 'Откатить к вашей сохранённой раскладке'
            });
        }
        pfPresetsVisible().forEach(function (p) {
            html += pfLayoutOptHtml({
                name: p.name || 'Пресет', sub: p.hid ? 'пресет · скрыт у пользователей' : 'общий пресет', portable: true,
                snap: p.snap, active: act.k === 'preset' && act.id === p.id,
                action: 'pfApplyPreset(\'' + esc(p.id) + '\')', title: 'Применить пресет ко всей раскладке',
                extra: admin ? '<button type="button" class="pfl-cfg-del" onclick="pfDeletePreset(\'' + esc(p.id) + '\', event)" title="Удалить пресет у всех" aria-label="Удалить">' + PF.XMARK_SVG + '</button>' : ''
            });
        });
        html += '</div>';
        if (!PF.dashCfg.saved && !pfPresetList.length) {
            html += '<div class="pfl-cfg-empty">Других вариантов пока нет: подвиньте блоки и сохраните вид — он появится здесь.</div>';
        }

        // ---- личное сохранение: главное действие, отдельной секцией ----
        html += '<div class="pfl-cfg-sep"></div><div class="pfl-cfg-h">Ваша раскладка</div>' +
            '<button type="button" class="pfl-cfg-item primary' + (saved ? ' done' : '') + '" onclick="pfLayoutSave()" title="' +
                (saved ? 'Текущий вид уже сохранён' : 'Закрепить текущую раскладку за собой') + '">' + PF.CHECK_SVG +
                '<span><b>' + (saved ? 'Сохранено' : 'Сохранить текущий вид') + '</b>' +
                '<i>' + (saved ? 'к нему можно вернуться в любой момент' : 'закрепить за собой — переживёт перезагрузку') + '</i></span></button>' +
            (admin ? '<button type="button" class="pfl-cfg-item add" onclick="pfSaveAsPreset()" title="Сделать текущую раскладку общим пресетом">' + PFD_PLUS_SVG +
                '<span><b>Сохранить как пресет</b><i>появится у всех пользователей</i></span></button>' : '');

        // ---- отображение: фон страницы (скругление карточек больше не настраивается) ----
        html += '<div class="pfl-cfg-sep"></div><div class="pfl-cfg-h">Фон страницы</div>' + PF.pfxBgRowHtml(false);
        return html;
    }
    window.pfLayoutCfgPopHtml = pfLayoutCfgPopHtml;
    // подвал карточки настройки — блок управления раскладкой
    function pflFootHtml() {
        var done = pfdLayoutSaved();
        return '<div class="pfl-foot">' +
            '<div class="pfl-foot-l">' +
                '<button type="button" class="pfl-btn ghost" onclick="pfLayoutReset()" title="Классический вид: карточки в ряд, «Избранное» справа, без виджетов">' + PF.PFDGRID_SVG + '<span>Стандартная</span></button>' +
                '<button type="button" class="pfl-btn ghost" id="pflRestoreBtn" onclick="pfLayoutRestoreSaved()" style="' + (PF.dashCfg.saved ? '' : 'display:none') + '" title="Откатить к вашей сохранённой раскладке">' + PF.UNDO_SVG + '<span>Сохранённая</span></button>' +
            '</div>' +
            '<button type="button" class="pfl-btn primary' + (done ? ' done' : '') + '" id="pflSaveBtn" onclick="pfLayoutSave()" title="' + (done ? 'Текущий вид уже сохранён' : 'Закрепить текущую раскладку за собой') + '">' + PF.CHECK_SVG + '<span>' + (done ? 'Сохранено' : 'Сохранить раскладку') + '</span></button>' +
        '</div>';
    }

    // ---- «Раскладка»: открыть/закрыть карточку настройки, сохранить, вернуть стандартную ----
    // Правка блоков (перенос/ресайз/скрытие) живёт ВСЕГДА при живой сетке (PF.dashCfg.on) — карточка
    // лишь показывает список блоков для добавления и кнопки сохранения/сброса. PF.dashEdit = карточка
    // открыта. Кнопка «Раскладка» в шапке страницы — единственная точка входа (#pfLayoutBtn).
    // подсветка кнопки «Раскладка»: показ/скрытие + точка «своя раскладка» + нажатое состояние
    // Кнопка «Настроить вид» в ШАПКЕ страницы (рядом с названием раздела): показ/скрытие +
    // точка «своя раскладка» + нажатое состояние. Только десктоп, только на вкладке «Портфели».
    function updateLayoutBtn() {
        var b = document.getElementById('pfLayoutBtn'); if (!b) return;
        // при активной «Панели управления» ВСЕ контролы страницы живут в ней — шапку прячем
        var show = (currentTab === 'portfolios' && PF.store.items.length && !PF.pfdPanelActive());
        // базовый стиль кнопки — display:none, поэтому показываем ЯВНЫМ inline-flex
        b.style.display = show ? 'inline-flex' : 'none';
        var sep = document.getElementById('pfLayoutSep');
        if (sep) sep.style.display = show ? 'inline-block' : 'none';
        b.classList.toggle('on', !!PF.dashCfg.on);
        b.classList.toggle('active', !!PF.dashEdit);
        // иконка раскладки рядом: показ синхронно с кнопкой, поповер наполняем актуальным состоянием
        var cfg = document.getElementById('pfLayoutCfgWrap');
        if (cfg) {
            cfg.style.display = show ? 'inline-flex' : 'none';
            var pop = document.getElementById('pfLayoutCfgPop');
            if (pop && show) pop.innerHTML = pfLayoutCfgPopHtml();
        }
        // поповер раскладки внутри «Панели управления» — держим в актуальном состоянии тоже
        Array.prototype.forEach.call(document.querySelectorAll('#pfWrap .pfp-cfg .pfl-cfg-pop'), function (p) {
            p.innerHTML = pfLayoutCfgPopHtml();
        });
    }
    window.updateLayoutBtn = updateLayoutBtn;
    // ---- поповер раскладки: открытие ПО КЛИКУ + живучесть при ре-рендерах ----
    // Hover-показ был хрупким: «Сохранить текущий вид» (и любое действие, ведущее к
    // ре-рендеру, например после смены раскраски виджета) пересобирал герой, hover
    // терялся — и блок настройки раскладки исчезал прямо под курсором. Теперь
    // состояние держит флаг: клик по шестерёнке открывает, клик-вне/Esc/✕ закрывают,
    // renderPortfolios восстанавливает .open после innerHTML-свопа.
    var pfCfgPopOpen = false;
    function pfCfgPopSet(on) {
        pfCfgPopOpen = !!on;
        Array.prototype.forEach.call(document.querySelectorAll('.pfl-cfg-wrap'), function (w) {
            w.classList.toggle('open', pfCfgPopOpen);
        });
    }
    window.pfCfgPopToggle = function (ev) {
        if (ev) { ev.preventDefault(); ev.stopPropagation(); }
        if (!pfCfgPopOpen) updateLayoutBtn();   // свежее содержимое к моменту открытия
        pfCfgPopSet(!pfCfgPopOpen);
    };
    window.pfCfgPopClose = function () { pfCfgPopSet(false); };
    window.pfCfgPopRestore = function () { if (pfCfgPopOpen) pfCfgPopSet(true); };
    document.addEventListener('click', function (e) {
        if (!pfCfgPopOpen) return;
        var t = e.target;
        if (!t || !t.closest) return;
        // клик по кнопке внутри поповера мог уже пересобрать DOM (target отцеплен) —
        // такое закрытием не считаем; закрывает только настоящий клик мимо панели
        if (!t.isConnected) return;
        if (t.closest('.pfl-cfg-pop') || t.closest('.pfl-cfg-btn')) return;
        pfCfgPopSet(false);
    });
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || !pfCfgPopOpen) return;
        pfCfgPopSet(false);
        e.stopImmediatePropagation();
    });
    // Панель раскрывается ОВЕРЛЕЕМ у верхней грани #pfWrap. Со дна длинной
    // страницы она оказывается далеко выше экрана, и по кнопке «Добавить виджет»
    // визуально не происходило ничего (просьба 2026-08-04). Ведём к ней сами —
    // тем же приёмом, каким pfdScrollToBlock ведёт к добавленному блоку: ждём
    // появления узла в DOM (ре-рендер идёт через startViewTransition и
    // асинхронен), потом прокручиваем.
    function pflScrollToPanel(id) {
        var tries = 0;
        (function poll() {
            var el = document.getElementById(id);
            if (el) {
                try { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
                catch (e) { try { el.scrollIntoView(); } catch (e2) {} }
                return;
            }
            if (tries++ < 45) requestAnimationFrame(poll);
        })();
    }
    // клик по кнопке «Раскладка»: открыть карточку (или закрыть, если уже открыта)
    window.pfLayoutToggle = function (ev) {
        if (ev) ev.stopPropagation();
        if (PF.dashEdit) { window.pfLayoutClose(); return; }
        try { if (window.matchMedia('(max-width: 1023px)').matches) { toast('Настройка раскладки доступна на широком экране', true); return; } } catch (e) {}
        if (!visibleItems().length) { toast('Сначала добавьте портфель — пока нечего расставлять', true); return; }
        if (!PF.dashCfg.on) { PF.dashCfg.on = true; saveDashCfg(); }
        PF.pfl3Open = false;   // пикер и панель раскладок не живут вместе
        PF.dashEdit = true;
        PF.closeImpMenus();
        pfWGatesFetch();        // свежая видимость виджетов каталога к открытию пикера
        pfdRerender();          // отрисует карточку; pflInitPreview выберет первый блок
        updateLayoutBtn();
        pflScrollToPanel('pflPanel');
    };
    // закрыть карточку (✕): режим своей раскладки НЕ выключаем — сетка остаётся живой,
    // расстановка уже автосохранена; пользователь может тащить/менять блоки и без карточки
    window.pfLayoutClose = function () {
        if (pfdDragEl) pfdEndDrag(true);
        if (pfdRsCancel) pfdRsCancel();
        PF.dashEdit = false;
        PF.closeImpMenus();
        pfdRerender();
        updateLayoutBtn();
    };
    // «Сохранить раскладку»: закрепить КОНТРОЛЬНУЮ ТОЧКУ (PF.dashCfg.saved) — к ней можно
    // вернуться после дальнейших правок. Карточку НЕ закрываем: кнопка сразу показывает
    // «Сохранено», и видно, что дальнейшие изменения снова сделают её «Сохранить».
    window.pfLayoutSave = function () {
        PF.pfdFlushNotes();
        if (pfdLayoutSaved()) { toast('Этот вид уже сохранён'); return; }
        PF.dashCfg.saved = pfdSavedSnap();
        saveDashCfg();
        pfdUpdateSaveBtn();
        updateLayoutBtn();   // освежить поповер раскладки в шапке (кнопка → «Сохранено»)
        try { pfl3Repaint(); } catch (e) {}   // панель раскладок: строка «Ваша сохранённая» и подвал
        toast('Раскладка сохранена — закреплена за вами');
    };
    // «Вернуть сохранённую» — откатить рабочий вид к последней контрольной точке
    window.pfLayoutRestoreSaved = function () {
        if (!PF.dashCfg.saved) { toast('Сохранённой раскладки пока нет', true); return; }
        pfdPushUndo();
        var s = PF.dashCfg.saved;
        PF.dashCfg.on = true;
        delete PF.dashCfg.cleared;
        PF.dashCfg.order = (s.order || []).slice();
        PF.dashCfg.span = Object.assign({}, s.span); PF.dashCfg.h = Object.assign({}, s.h);
        PF.dashCfg.hm = Object.assign({}, s.hm || {});
        PF.dashCfg.hidden = Object.assign({}, s.hidden); PF.dashCfg.col = Object.assign({}, s.col);
        PF.dashCfg.thm = Object.assign({}, s.thm || {});
        PF.dashCfg.notes = JSON.parse(JSON.stringify(s.notes || []));
        PF.dashCfg.allocPf = s.allocPf || 'all';
        saveDashCfg();
        pfdRerender();
        toast('Вернул вашу сохранённую раскладку');
    };
    // «Вернуть стандартную» = сбросить всю расстановку/размеры/скрытия/добавленные виджеты
    // к стандартному виду, НО ОСТАТЬСЯ в живой сетке (on:true) — блоки по-прежнему подвижны,
    // а глаз-скрытие у «Сводки»/«Календаря» на месте (в классике on:false их бы не было, и
    // дашборд «замирал» до первого добавления виджета). Карточку закрываем, чтобы виден был
    // результат; заметки (текст) храним. Обратимо: снимок кладём ПЕРЕД сбросом (Cmd/Ctrl+Z).
    // Стандартный «Обзор» (раунд 5, 2026-12-30): большой блок с вкладками, справа на два
    // ряда «Состав», снизу новости и короткие выплаты, под сеткой панель со ставками.
    // Карточек портфелей, «Истории сделок», календаря и прочих прежних блоков в нём нет:
    // решение владельца — оставить их в каталоге виджетов. Собранные людьми раскладки
    // сид не трогает (pfxSeedLayout работает только на пустом order).
    function pfdStandardCfg() {
        var hidden = { hero: 1, cal: 1, fav: 1, rates: 1, trades: 1, sum: 1, 'pf:*': 1 };
        ['ov:stage', 'ov:comp', 'news', 'ov:pay'].forEach(function (id) { hidden[id] = 0; });
        return { order: ['ov:stage', 'ov:comp', 'news', 'ov:pay'], col: {},
            span: { 'ov:stage': 8, 'ov:comp': 4, news: 5, 'ov:pay': 3 }, hidden: hidden };
    }
    function pfdSysSnap() {
        var s = pfdStandardCfg();
        return { order: s.order, span: s.span, h: {}, hidden: s.hidden, col: s.col, allocPf: 'all' };
    }
    // ---- переход на новый «Обзор» и обратно ----
    // Прежний вид кладём в СВОЙ ключ, а не в dashCfg.saved: там личная контрольная точка
    // пользователя, и затирать её переходом нельзя.
    var PREV_KEY = 'pf_dash_prev_v1';
    PF.pfdPrevLook = function () {
        try { var c = JSON.parse(localStorage.getItem(PREV_KEY)); return c && Array.isArray(c.order) ? c : null; } catch (e) { return null; }
    };
    function pfdPutLook(c, msg) {
        pfdPushUndo();
        PF.dashCfg.on = true;
        delete PF.dashCfg.cleared;
        PF.dashCfg.order = c.order || [];
        ['span', 'h', 'hm', 'sz', 'hidden', 'col'].forEach(function (k) { PF.dashCfg[k] = c[k] || {}; });
        if (c.allocPf) PF.dashCfg.allocPf = c.allocPf;
        // заметки личные: они не часть вида и переживают переход в обе стороны
        (PF.dashCfg.notes || []).forEach(function (n) {
            var id = 'note:' + n.id;
            if (PF.dashCfg.order.indexOf(id) < 0) PF.dashCfg.order.push(id);
        });
        PF.dashEdit = false;
        saveDashCfg();
        pfdRerender();
        updateLayoutBtn();
        toast(msg);
    }
    window.pfdNewLook = function () {
        PF.pfdFlushNotes();
        var c = PF.dashCfg;
        try {
            localStorage.setItem(PREV_KEY, JSON.stringify({ order: c.order, span: c.span, h: c.h, hm: c.hm, sz: c.sz,
                hidden: c.hidden, col: c.col, allocPf: c.allocPf }));
        } catch (e) { toast('Не получилось запомнить прежний вид, поэтому ничего не меняю', true); return; }
        pfdPutLook(pfdSysSnap(), 'Новый «Обзор» включён. Прежний вид — в «Раскладках»');
    };
    window.pfdOldLook = function () {
        var c = PF.pfdPrevLook();
        if (!c) { toast('Прежней раскладки не нашлось', true); return; }
        PF.pfdFlushNotes();
        pfdPutLook(c, 'Прежний вид вернулся');
    };
    // «Базовая» = для ТЕКУЩЕГО числа портфелей: если владелец/админ задал свою базовую для
    // этого числа (pfBaseMap) — берём её (шаблон → реальные портфели), иначе системную pfdStandardCfg.
    window.pfLayoutReset = function () {
        pfdPushUndo();
        var base = pfBaseFor();
        var c;
        if (base) c = pfPresetInstantiate(base);
        else if (PF.dashTab !== 'overview') {
            // системная база подвкладки — её сид
            var seed = pfxTabSeed(PF.dashTab);
            c = { order: seed.order, span: seed.span, h: {}, hidden: seed.hidden, col: seed.col, allocPf: 'all' };
        } else {
            var std = pfdStandardCfg();
            c = { order: std.order, span: std.span, h: {}, hidden: Object.assign({}, std.hidden || {}), col: std.col, allocPf: PF.dashCfg.allocPf || 'all' };
        }
        // R8: конфиг МУТИРУЕМ (PF.dashCfg — общий объект с pfTabCfgs, пересоздание оторвало
        // бы его от реестра вкладок); notes/saved остаются как были
        PF.dashCfg.on = true;
        delete PF.dashCfg.cleared;
        PF.dashCfg.order = c.order; PF.dashCfg.span = c.span; PF.dashCfg.h = c.h; PF.dashCfg.hm = {};
        PF.dashCfg.hidden = c.hidden; PF.dashCfg.col = c.col; PF.dashCfg.thm = {};
        PF.dashCfg.allocPf = c.allocPf;
        PF.dashEdit = false;
        saveDashCfg();
        pfdRerender();
        updateLayoutBtn();
        toast(base ? 'Базовая раскладка возвращена' : 'Стандартная раскладка возвращена');
    };
    // владелец/админ: закрепить ТЕКУЩИЙ вид как базовый для ТЕКУЩЕГО числа портфелей — у
    // каждого числа своя базовая (по «Базовой» юзер получит её вместо системной).
    window.pfSetBasePreset = function () {
        if (!pfIsAdmin()) { toast('Базовую задаёт администратор', true); return; }
        if (!pfCloudOn() || !(pfSupa().isAuthed && pfSupa().isAuthed())) { toast('Нужен вход в аккаунт', true); return; }
        var count = visibleItems().length;
        if (!count) { toast('Сначала добавьте портфель', true); return; }
        PF.pfdFlushNotes();
        pfBaseMap[pfBaseKey()] = pfPresetTemplate(pfdSavedSnap());
        pfPresetsPersist(PF.dashTab === 'overview'
            ? 'Базовая для ' + count + ' портф. сохранена — у всех'
            : pfxIsPfTab(PF.dashTab) ? 'Базовая вкладок-портфелей сохранена — у всех'
            : 'Базовая «' + pfxTabLabel(PF.dashTab) + '» сохранена — у всех');
    };
    window.pfResetBasePreset = function () {
        if (!pfIsAdmin()) return;
        if (!pfBaseFor()) return;
        delete pfBaseMap[pfBaseKey()];
        pfPresetsPersist('Базовая сброшена к системной');
    };
    // совместимость со старыми вызовами (Esc-хендлер и т.п.)
    window.pfDashToggleEdit = function () { if (PF.dashEdit) window.pfLayoutClose(); else window.pfLayoutToggle(); };
    window.pfDashReset = window.pfLayoutReset;

    // ---- «Очистить подвкладку»: убрать ВСЕ виджеты, оставить только портфели ----
    // (просьба 2026-07-17). После очистки в сетке живёт ОДНОРАЗОВЫЙ теневой виджет
    // «Добавить виджет» (флаг cfg.cleared, см. pfdBodyHtml): из него открывается пикер
    // или applied готовая раскладка. Флаг снимает любое добавление виджета/раскладка.
    // Обратимо: снимок ложится в undo (Cmd/Ctrl+Z).
    window.pfLayoutClearAsk = function () {
        PF.pfConfirm({ danger: true, title: 'Очистить подвкладку?',
            text: 'Все виджеты будут убраны — останутся только карточки портфелей. Вернуть можно готовой раскладкой из теневого виджета или Cmd/Ctrl+Z.',
            ok: 'Очистить' }, function () { window.pfLayoutClear(); });
    };
    window.pfLayoutClear = function () {
        pfdPushUndo();
        PF.dashCfg.on = true;
        var keep = {};
        if (pfxIsPfTab(PF.dashTab)) keep['pf:' + PF.dashTab.slice(3)] = 1;
        else visibleItems().forEach(function (p) { keep['pf:' + p.id] = 1; });
        var h = PF.dashCfg.hidden = PF.dashCfg.hidden || {};
        // всё явно включённое (опт-ин виджеты и сиды подвкладок) — выключаем
        Object.keys(h).forEach(function (id) { if (!keep[id]) h[id] = 1; });
        // дефолтно-видимые блоки «Обзора» и заметки прячем явно (их нет в hidden)
        ['cal', 'fav', 'sum', 'rates', 'trades'].forEach(function (id) { if (!keep[id]) h[id] = 1; });
        (PF.dashCfg.notes || []).forEach(function (nt) { h['note:' + nt.id] = 1; });
        Object.keys(keep).forEach(function (id) { h[id] = 0; });
        PF.dashCfg.cleared = 1;
        PF.dashEdit = false; PF.pfl3Open = false;
        saveDashCfg();
        pfdRerender();
        updateLayoutBtn();
        toast('Виджеты убраны — остались только портфели');
    };

    // ---- глобальные пресеты: применить (все) / сохранить как пресет (админ) / удалить (админ) ----
    window.pfApplyPreset = function (id) {
        var p = pfPresetList.filter(function (x) { return x.id === id; })[0];
        if (!p) { toast('Пресет не найден', true); return; }
        if (!visibleItems().length) { toast('Сначала добавьте портфель', true); return; }
        pfdPushUndo();
        var c = pfPresetInstantiate(p.snap);
        PF.dashCfg.on = true;
        delete PF.dashCfg.cleared;
        PF.dashCfg.order = c.order; PF.dashCfg.span = c.span; PF.dashCfg.h = c.h; PF.dashCfg.hm = c.hm || {};
        PF.dashCfg.hidden = c.hidden; PF.dashCfg.col = c.col; PF.dashCfg.allocPf = c.allocPf;
        saveDashCfg();
        PF.dashEdit = false;
        pfdRerender();
        updateLayoutBtn();
        toast('Применён пресет «' + (p.name || 'без имени') + '»');
    };
    window.pfSaveAsPreset = function () {
        if (!pfIsAdmin()) { toast('Пресеты задаёт администратор', true); return; }
        if (!pfCloudOn() || !(pfSupa().isAuthed && pfSupa().isAuthed())) { toast('Нужен вход в аккаунт', true); return; }
        PF.pfdFlushNotes();
        pfPresetNameModal('', function (name) {
            var snap = pfPresetTemplate(pfdSavedSnap());
            var by = (pfSupa().session && pfSupa().session.user) ? pfSupa().session.user.id : null;
            // R8: пресет привязан к подвкладке (tab) — показывается только на ней;
            // R9: у вкладок-портфелей ключ общий ('pftab') — пресет виден на всех таких
            pfPresetList = pfPresetList.concat([{ id: genId('pre'), name: name.slice(0, 40) || 'Пресет', snap: snap, at: Date.now(), by: by, tab: pfPresetTabKey() }]);
            pfPresetsPersist(pfxIsPfTab(PF.dashTab)
                ? 'Пресет «' + (name || 'Пресет') + '» доступен всем на вкладках портфелей'
                : 'Пресет «' + (name || 'Пресет') + '» доступен всем на подвкладке «' + pfxTabLabel(PF.dashTab) + '»');
        });
    };
    window.pfDeletePreset = function (id, ev) {
        if (ev) ev.stopPropagation();
        if (!pfIsAdmin()) return;
        var p = pfPresetList.filter(function (x) { return x.id === id; })[0]; if (!p) return;
        PF.pfConfirm({ danger: true, title: 'Удалить пресет?', text: '«' + esc(p.name || 'Пресет') + '» исчезнет у всех пользователей.', ok: 'Удалить' }, function () {
            pfPresetList = pfPresetList.filter(function (x) { return x.id !== id; });
            pfPresetsPersist('Пресет удалён');
        });
    };
    // маленькая модалка ввода имени пресета (реюз оформления PF.pfConfirm)
    function pfPresetNameModal(initial, onOk) {
        var old = dq('pfConfirmOv'); if (old) old.remove();
        var GRID = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>';
        var ov = document.createElement('div');
        ov.id = 'pfConfirmOv';
        ov.innerHTML = '<div class="pfcf-card" role="dialog" aria-modal="true">' +
            '<div class="pfcf-ico">' + GRID + '</div>' +
            '<div class="pfcf-t">Новый пресет раскладки</div>' +
            '<div class="pfcf-s">Он станет доступен всем пользователям в настройках раскладки.</div>' +
            '<input type="text" class="pfcf-input" id="pfPresetName" maxlength="40" placeholder="Название пресета" value="' + esc(initial || '') + '">' +
            '<div class="pfcf-btns">' +
                '<button class="pfcf-btn" type="button" data-act="no">Отмена</button>' +
                '<button class="pfcf-btn pfcf-ok" type="button" data-act="yes">Сохранить</button>' +
            '</div></div>';
        document.body.appendChild(ov);
        var inp = ov.querySelector('#pfPresetName');
        function close() { document.removeEventListener('keydown', onKey); ov.classList.remove('show'); setTimeout(function () { ov.remove(); }, 180); }
        function submit() { var v = (inp.value || '').trim(); if (!v) { try { inp.focus(); } catch (e) {} return; } close(); onOk(v); }
        function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'Enter') { e.preventDefault(); submit(); } }
        ov.addEventListener('click', function (e) {
            if (e.target === ov) { close(); return; }
            var b = e.target.closest('.pfcf-btn'); if (!b) return;
            if (b.getAttribute('data-act') === 'yes') submit(); else close();
        });
        document.addEventListener('keydown', onKey);
        requestAnimationFrame(function () { ov.classList.add('show'); try { inp.focus(); inp.select(); } catch (e) {} });
    }

    // окно сузилось до мобильной ширины во время правки → автозакрытие карточки:
    // на ≤1023 конструктор неактивен (pfdActive), карточка не должна висеть заглушкой
    try {
        var pfdNarrowMq = window.matchMedia('(max-width: 1023px)');
        var pfdNarrowH = function (ev) { if (ev.matches && PF.dashEdit) window.pfLayoutClose(); };
        if (pfdNarrowMq.addEventListener) pfdNarrowMq.addEventListener('change', pfdNarrowH);
        else if (pfdNarrowMq.addListener) pfdNarrowMq.addListener(pfdNarrowH);
    } catch (e) {}

    // ---- скрытие/возврат блоков (крестик на бирке + полка «Добавить блок») ----
    window.pfdHideBlock = function (id) {
        pfdPushUndo();
        if (id === 'ov:pay' && pfdOvPair()) PF.dashCfg.hidden.news = 1;   // это одна карточка
        PF.dashCfg.hidden[id] = 1;
        // Убрали ОБА блока слота — терминалу эта бумага больше не нужна: забываем
        // её и (для второго и дальше) вычищаем id из раскладки, чтобы номер снова
        // стал свободен для «+». Cmd+Z вернёт карточки, но бумагу придётся выбрать
        // заново — состояние слота живёт отдельно от снимка раскладки.
        var n = pftSlotOf(id);
        if (n && PF.pftDropSlot) {
            var h = PF.dashCfg.hidden || {};
            if (h[pftObId(n)] === 1 && h[pftTkId(n)] === 1) {
                if (n > 1) {
                    pftSlotIds(n).forEach(function (bid) {
                        PF.dashCfg.order = (PF.dashCfg.order || []).filter(function (x) { return x !== bid; });
                        [PF.dashCfg.span, PF.dashCfg.h, PF.dashCfg.hidden, PF.dashCfg.col, PF.dashCfg.thm]
                            .forEach(function (m) { if (m) delete m[bid]; });
                    });
                }
                PF.pftDropSlot(n);
            }
        }
        // Убрали график — гасим его движок и (со второго и дальше) освобождаем
        // номер, чтобы «+ ещё график» снова его занял
        var cn = pftChartOf(id);
        if (cn) {
            if (cn > 1) {
                PF.dashCfg.order = (PF.dashCfg.order || []).filter(function (x) { return x !== id; });
                [PF.dashCfg.span, PF.dashCfg.h, PF.dashCfg.hidden, PF.dashCfg.col, PF.dashCfg.thm]
                    .forEach(function (m) { if (m) delete m[id]; });
            }
            if (PF.pfcDropChart) PF.pfcDropChart(cn);
        }
        saveDashCfg();
        pfdRerender();
    };
    // прокрутка к только что добавленному блоку + короткая подсветка — чтобы было видно,
    // что он появился (ре-рендер асинхронный → опрашиваем DOM несколько кадров).
    function pfdScrollToBlock(id) {
        var tries = 0;
        (function poll() {
            var el = document.querySelector('#pfWrap .pfd-item[data-pfd="' + id + '"]');
            if (el) {
                try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { try { el.scrollIntoView(); } catch (e2) {} }
                el.classList.add('pfd-flash');
                setTimeout(function () { try { el.classList.remove('pfd-flash'); } catch (e) {} }, 1500);
                return;
            }
            if (tries++ < 45) requestAnimationFrame(poll);
        })();
    }
    // Прокрутка к ПАЧКЕ добавленных блоков (пикер умеет добавлять сразу несколько):
    // подсвечиваем все, а ведём к самому ВЕРХНЕМУ из них — пакер раскладывает сетку
    // сам, и «первый выбранный» запросто оказывается ниже соседа по пачке. Ждём,
    // пока в DOM окажутся ВСЕ: иначе подсветится половина, а прокрутка уедет не туда.
    function pfdScrollToBlocks(ids) {
        ids = (ids || []).filter(Boolean);
        if (!ids.length) return;
        if (ids.length === 1) { pfdScrollToBlock(ids[0]); return; }
        var tries = 0;
        (function poll() {
            var els = ids.map(function (id) {
                return document.querySelector('#pfWrap .pfd-item[data-pfd="' + id + '"]');
            }).filter(Boolean);
            if (els.length === ids.length) {
                var top = els.slice().sort(function (a, b) {
                    return a.getBoundingClientRect().top - b.getBoundingClientRect().top;
                })[0];
                try { top.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { try { top.scrollIntoView(); } catch (e2) {} }
                els.forEach(function (el) {
                    el.classList.add('pfd-flash');
                    setTimeout(function () { try { el.classList.remove('pfd-flash'); } catch (e) {} }, 1500);
                });
                return;
            }
            if (tries++ < 45) requestAnimationFrame(poll);
        })();
    }
    window.pfdShowBlock = function (id) {
        pfdPushUndo();
        PF.dashCfg.hidden[id] = 0;
        saveDashCfg();
        pfdRerender();
        pfdScrollToBlock(id);
    };

    // ====================================================================
    //  ПОПОВЕР НАСТРОЕК ВИДЖЕТА — шестерёнка .pfd-cardcfg рядом с корзиной.
    //  Открывает карточку .pfdcfg-pop прямо НА блоке: тема (светлая/тёмная/
    //  стекло — как в пикере), высота S/M/L, у графика капитала — вид и период.
    //  Изменения применяются сразу; тема и высота правятся живьём без ре-рендера
    //  (поповер не мигает), смена вида графика меняет id блока (cap↔cap2) →
    //  полный ре-рендер и повторный монтаж поповера без анимации входа.
    // ====================================================================
    var PFDCFG_GEAR_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
    var PFDCFG_X_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
    PF.pfdCfgFor = null;   // id блока с открытым поповером настроек (null — закрыт)
    // имя виджета для шапки поповера: каталог пикера + блоки вне каталога
    function pfdCfgName(id) {
        // карточка портфеля: в каталоге пикера её теперь нет, пока она на дашборде
        // (см. pfl2Catalog) — имя берём напрямую у портфеля
        if (id.indexOf('pf:') === 0) {
            var pp = findPf(id.slice(3));
            return pp ? 'Портфель «' + pp.name + '»' : 'Портфель';
        }
        if (id === 'ov:pay' && pfdOvPair()) return 'Новости и выплаты';
        var w = pfl2ById(id === 'cap2' ? 'cap' : id);
        if (w) return w.name;
        // карточки слотов терминала зовутся по бумаге: «Стакан · SBER»
        var n = pftSlotOf(id);
        if (n && PF.pftSlotLabel) return PF.pftSlotLabel(id.indexOf('trade:ob') === 0 ? 'ob' : 'ticket', n);
        var cn = pftChartOf(id);
        if (cn && PF.pfcChartLabel) return PF.pfcChartLabel(cn);
        return id === 'panel' ? 'Панель управления' : 'Виджет';
    }
    // текущий пресет высоты — те же значения, что пишет пикер (s=потолок 300 / l=пол 560 /
    // m=по содержимому); произвольная высота от ручного ресайза (жёсткая, без hm) не
    // подсвечивает ни одну кнопку
    function pfdCfgSizeOf(id) {
        var h = +((PF.dashCfg.h || {})[id]) || 0;
        if (!h) return 'm';
        var m = (PF.dashCfg.hm || {})[id];
        return (m === 'max' && h === PFD_H_S) ? 's' : (m === 'min' && h === PFD_H_L) ? 'l' : '';
    }
    function pfdCfgHtml(id) {
        var size = pfdCfgSizeOf(id);
        var a = jsArg(id);
        function segBtn(fn, v, cur, label, title) {
            return '<button type="button" class="pfdcfg-seg-b' + (cur === v ? ' on' : '') + '"' + (title ? ' title="' + title + '"' : '') +
                ' onclick="' + fn + '(\'' + a + '\',\'' + v + '\')">' + label + '</button>';
        }
        var capExtra = '';
        if (id === 'cap' || id === 'cap2') {
            var view = id === 'cap2' ? 'bars' : 'line';
            capExtra =
                '<div class="pfdcfg-lbl">Вид графика</div>' +
                '<div class="pfdcfg-seg">' +
                    segBtn('pfdCfgSetView', 'line', view, 'Линия') +
                    segBtn('pfdCfgSetView', 'bars', view, 'Столбцы') +
                '</div>' +
                '<div class="pfdcfg-lbl">Период</div>' +
                '<div class="pfdcfg-seg">' +
                    [['7', '7д'], ['30', '30д'], ['90', '3м'], ['365', 'Год'], ['all', 'Всё']].map(function (x) {
                        return segBtn('pfdCfgSetPeriod', x[0], PF.pfdCapRange, x[1]);
                    }).join('') +
                '</div>';
        }
        // «Составы портфелей»: выбор, чей состав показывать (тот же селект, что в
        // пикере) — при одном портфеле выбирать нечего, блока нет
        var pdExtra = '';
        if (id === 'pdetail' && visibleItems().length > 1) {
            var scope = PF.dashCfg.pdPf || 'all';
            if (scope !== 'all' && !visibleItems().some(function (p) { return p.id === scope; })) scope = 'all';
            pdExtra = '<div class="pfdcfg-lbl">Портфель</div>' +
                '<select class="pfl2-select" onchange="pfdCfgSetPdPf(\'' + a + '\', this.value)">' +
                    '<option value="all"' + (scope === 'all' ? ' selected' : '') + '>Все портфели</option>' +
                    visibleItems().map(function (p) {
                        return '<option value="' + esc(p.id) + '"' + (scope === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>';
                    }).join('') +
                '</select>';
        }
        return '<div class="pfdcfg-head">' +
                '<div class="pfdcfg-head-t"><span class="pfdcfg-k">Настройки виджета</span><b class="pfdcfg-t">' + esc(pfdCfgName(id)) + '</b></div>' +
                '<button type="button" class="pfdcfg-x" onclick="pfdCfgClose()" aria-label="Закрыть">' + PFDCFG_X_SVG + '</button>' +
            '</div>' +
            // выбора темы здесь нет: все виджеты стеклянные (см. pfdItemsHtml)
            '<div class="pfdcfg-lbl">Высота</div>' +
            '<div class="pfdcfg-seg">' +
                segBtn('pfdCfgSetSize', 's', size, 'S', 'Компактный · не выше 300 px') +
                segBtn('pfdCfgSetSize', 'm', size, 'M', 'Средний · по содержимому') +
                segBtn('pfdCfgSetSize', 'l', size, 'L', 'Большой · не ниже 560 px') +
            '</div>' +
            capExtra + pdExtra +
            '<div class="pfdcfg-hint">Изменения применяются сразу. Ширину и место меняйте перетаскиванием за кромки блока.</div>';
    }
    function pfdCfgMount(id, noAnim) {
        if (document.querySelector('#pfWrap .pfdcfg-pop')) return;   // один поповер на страницу
        var item = document.querySelector('#pfWrap .pfd-item[data-pfd="' + id + '"]');
        if (!item) return;
        var pop = document.createElement('div');
        pop.className = 'pfdcfg-pop' + (noAnim ? ' no-anim' : '');
        pop.innerHTML = pfdCfgHtml(id);
        item.appendChild(pop);
        item.classList.add('pfd-cfgopen');
        PF.pfdCfgFor = id;
    }
    // перерисовать содержимое открытого поповера на месте (подсветка активных кнопок)
    function pfdCfgRepaint() {
        var pop = document.querySelector('#pfWrap .pfdcfg-pop');
        if (pop && PF.pfdCfgFor) pop.innerHTML = pfdCfgHtml(PF.pfdCfgFor);
    }
    // после полного ре-рендера поповер собирается заново на свежем блоке БЕЗ анимации
    // входа (тот же принцип, что .pfo-anim-in/.no-anim). Рендер под view-transition
    // асинхронный — опрашиваем DOM по кадрам, как pfdScrollToBlock.
    function pfdCfgRemountSoon(id) {
        PF.pfdCfgFor = id;
        var tries = 0;
        (function poll() {
            if (!document.querySelector('#pfWrap .pfdcfg-pop')) {
                var item = document.querySelector('#pfWrap .pfd-item[data-pfd="' + id + '"]');
                if (item) { pfdCfgMount(id, true); return; }
            } else return;   // поповер уже на месте (повторный вызов) — выходим
            if (tries++ < 60) requestAnimationFrame(poll);
            else PF.pfdCfgFor = null;   // блок исчез (скрыт/удалён) — считаем поповер закрытым
        })();
    }
    window.pfdCfgOpen = function (id, ev) {
        if (ev) { ev.preventDefault(); ev.stopPropagation(); }
        var open = document.querySelector('#pfWrap .pfdcfg-pop');
        if (open && PF.pfdCfgFor === id) { window.pfdCfgClose(); return; }   // повторный клик = закрыть
        window.pfdCfgClose();
        pfdCfgMount(id, false);
    };
    window.pfdCfgClose = function () {
        document.querySelectorAll('#pfWrap .pfdcfg-pop').forEach(function (p) {
            var it = p.closest('.pfd-item');
            if (it) it.classList.remove('pfd-cfgopen');
            p.remove();
        });
        PF.pfdCfgFor = null;
    };
    // тема — живьём классом на блоке, без ре-рендера (тот же класс ставит pfdBodyHtml)
    window.pfdCfgSetThm = function (id, v) {
        pfdPushUndo();
        if (v === 'dark' || v === 'glass') PF.dashCfg.thm[id] = v; else delete PF.dashCfg.thm[id];
        saveDashCfg();
        var item = document.querySelector('#pfWrap .pfd-item[data-pfd="' + id + '"]');
        if (item) {
            item.classList.toggle('pfd-thm-dark', v === 'dark');
            item.classList.toggle('pfd-thm-glass', v === 'glass');
        }
        pfdCfgRepaint();
        pfdUpdateSaveBtn();
        updateLayoutBtn();   // поповер раскладки сразу видит «не сохранена» после смены раскраски
    };
    // высота — МЯГКИЕ пресеты пикера (s = потолок 300 / m = по содержимому / l = пол 560);
    // стиль блока правим живьём и перепаковываем masonry — ровно как штатный ресайз за кромку
    window.pfdCfgSetSize = function (id, s) {
        pfdPushUndo();
        PF.dashCfg.hm = PF.dashCfg.hm || {};
        var hMap = { s: PFD_H_S, l: PFD_H_L }, mMap = { s: 'max', l: 'min' };
        if (s === 'm') { delete PF.dashCfg.h[id]; delete PF.dashCfg.hm[id]; }
        else { PF.dashCfg.h[id] = hMap[s]; PF.dashCfg.hm[id] = mMap[s]; }
        saveDashCfg();
        var item = document.querySelector('#pfWrap .pfd-item[data-pfd="' + id + '"]');
        if (item) {
            pfdApplyH(item, id);
            pfdRepackSoon();
        }
        pfdCfgRepaint();
        pfdUpdateSaveBtn();
        updateLayoutBtn();   // статус «не сохранена» в поповере раскладки — сразу
    };
    // вид графика капитала: линия и столбцы — два разных блока (cap/cap2); настройки
    // и место в сетке переезжают на новый id (как pfl2Add с real='cap2')
    window.pfdCfgSetView = function (id, v) {
        var to = v === 'bars' ? 'cap2' : 'cap';
        if (id === to) return;
        pfdPushUndo();
        ['span', 'h', 'col', 'thm'].forEach(function (k) {
            var m = PF.dashCfg[k] = PF.dashCfg[k] || {};
            if (m[id] != null) m[to] = m[id];
            delete m[id];
        });
        PF.dashCfg.hidden[id] = 1; PF.dashCfg.hidden[to] = 0;
        var ord = PF.dashCfg.order = (PF.dashCfg.order || []).slice();
        var jx = ord.indexOf(to);
        if (jx >= 0) ord.splice(jx, 1);
        var ix = ord.indexOf(id);
        if (ix >= 0) ord.splice(ix, 1, to); else ord.push(to);
        saveDashCfg();
        pfdRerender();
        pfdCfgRemountSoon(to);
    };
    // портфель «Составов»: контент блока меняется целиком → полный ре-рендер и
    // повторный монтаж поповера без анимации (как смена вида графика)
    window.pfdCfgSetPdPf = function (id, v) {
        if ((PF.dashCfg.pdPf || 'all') === v) return;
        pfdPushUndo();
        PF.dashCfg.pdPf = v;
        saveDashCfg();
        pfdRerender();
        pfdCfgRemountSoon(id);
    };
    // период графика — сессионная настройка, общая с пилюлями на самом виджете;
    // PF.pfdCapRepaint меняет карточку ВНУТРИ .pfd-body, поповер (сосед) не трогается
    window.pfdCfgSetPeriod = function (id, p) {
        if (PF.pfdCapRange !== p) { PF.pfdCapRange = p; PF.pfdCapRepaint(); }
        pfdCfgRepaint();
    };
    // клик-вне и Esc закрывают поповер; Esc гасим stopImmediatePropagation-ом, чтобы
    // тот же Esc не долетал до обработчика выхода из режима правки (оба на document,
    // этот зарегистрирован раньше по файлу — выполняется первым)
    document.addEventListener('click', function (e) {
        if (!PF.pfdCfgFor) return;
        var t = e.target;
        if (!t || !t.closest || !t.isConnected) return;
        if (t.closest('.pfdcfg-pop') || t.closest('.pfd-cardcfg')) return;
        window.pfdCfgClose();
    });
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || !PF.pfdCfgFor) return;
        window.pfdCfgClose();
        e.stopImmediatePropagation();
    });

    // ---- undo: каждый шаг правки кладёт снимок раскладки, Cmd/Ctrl+Z возвращает ----
    // Стек живёт в памяти на сессию правки (вход в режим начинает новую).
    var pfdUndoStack = [];
    function pfdCfgSnap() { return JSON.stringify({ order: PF.dashCfg.order, span: PF.dashCfg.span, h: PF.dashCfg.h, hm: PF.dashCfg.hm, hidden: PF.dashCfg.hidden, col: PF.dashCfg.col, thm: PF.dashCfg.thm, notes: PF.dashCfg.notes }); }
    function pfdPushUndo() {
        pfdUndoStack.push(pfdCfgSnap());
        if (pfdUndoStack.length > 40) pfdUndoStack.shift();
    }
    window.pfdUndo = function () {
        // пропускаем снимки, не отличающиеся от текущего (драг, вернувшийся на место)
        var cur = pfdCfgSnap(), snap = null;
        while (pfdUndoStack.length) { var s = pfdUndoStack.pop(); if (s !== cur) { snap = s; break; } }
        if (!snap) { toast('Отменять нечего', true); return; }
        try {
            var o = JSON.parse(snap);
            PF.dashCfg.order = o.order || []; PF.dashCfg.span = o.span || {};
            PF.dashCfg.h = o.h || {}; PF.dashCfg.hm = o.hm || {}; PF.dashCfg.hidden = o.hidden || {}; PF.dashCfg.col = o.col || {};
            PF.dashCfg.thm = o.thm || {}; PF.dashCfg.notes = o.notes || [];
        } catch (e) { return; }
        window.pfdCfgClose();   // откат мог поменять/убрать блок с открытым поповером настроек
        saveDashCfg();
        pfdRerender();
    };
    // ---- мультизаметки: добавить / удалить / перекрасить + строки/срок ----

    // ---- перетаскивание: pointer-события вместо HTML5 DnD ----
    // Своё перетаскивание даёт: призрак-клон точно под курсором (вместо
    // системного полупрозрачного снимка), FLIP-анимацию перестановки соседей
    // (сетка не «прыгает»), автопрокрутку у краёв экрана и работу на тач-пене.
    // Оригинальный блок остаётся в потоке как пунктирный слот (.pfd-slot) —
    // предпросмотр нового места всегда живой.
    var pfdDragEl = null;       // блок-слот в сетке
    var pfdGhost = null;        // fixed-клон у курсора
    var pfdGz = 1;              // zoom-фактор контекста призрака (body zoom 0.9)
    var pfdGrabX = 0, pfdGrabY = 0;
    var pfdArm = null;          // { item, x, y } — ждём порог 5px до старта
    var PFD_GRAB_H = 44;        // шапка-хват: верхние px блока тянут его мышью (как окно за заголовок)
    // интерактив, который хваты НЕ перехватывают: кнопки/ссылки/поля/редактируемый
    // текст заметок, ручки ресайза, угловые кнопки, поповер настроек виджета
    var PFD_GRAB_SKIP = 'button, a, input, textarea, select, [contenteditable="true"], .pfnt-tx, .pfd-rs, .pfd-rs-r, .pfd-rs-b, .pfd-rs-l, .pfd-eye, .pfd-cardrm, .pfdcfg-pop';
    var pfdLastPt = null;
    var pfdLastReorder = 0;
    var pfdTick = null;
    var pfdScrollEl = null;     // скролл-контейнер страницы (null = window)
    var pfdHomeNext = null;     // сосед справа на старте драга — для отмены (Esc)
    var pfdDragColKey = null, pfdDragColHome;   // прежняя колонка блока — для отмены
    var pfdDragColStart = null;    // фактическая колонка блока на старте драга (освобождаемая на дропе)
    var pfdDragRects = null;       // снимок мест ВСЕХ блоков на старте драга — для «обмена» на дропе
    var pfdRsCancel = null;     // отмена активного ресайза (функция) — Esc/выход из режима

    function pfdScrollParentOf(el) {
        for (var p = el.parentElement; p; p = p.parentElement) {
            var s = getComputedStyle(p);
            if (/(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 2) return p;
        }
        return null;
    }
    // FLIP: замер до/после перестановки + обратный transform с переходом —
    // соседи плавно съезжаются на новые места вместо мгновенного скачка
    function pfdFlip(grid, mutate) {
        var kids = Array.prototype.slice.call(grid.children);
        var first = kids.map(function (el) { return el.getBoundingClientRect(); });
        mutate();
        kids.forEach(function (el, i) {
            var last = el.getBoundingClientRect();
            var dx = first[i].left - last.left, dy = first[i].top - last.top;
            if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
            el.style.transition = 'none';
            el.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
            requestAnimationFrame(function () {
                el.style.transition = 'transform 200ms cubic-bezier(.2, .7, .3, 1)';
                el.style.transform = '';
            });
            clearTimeout(el._pfdFlipT);
            el._pfdFlipT = setTimeout(function () { el.style.transition = ''; }, 240);
        });
    }
    function pfdStartDrag(item, x, y) {
        var r = item.getBoundingClientRect();
        pfdPushUndo();   // снимок ДО перестановки — Cmd+Z вернёт как было
        pfdDragEl = item;
        pfdHomeNext = item.nextElementSibling;   // исходное место — для отмены
        // прежняя колонка блока — вернём её при отмене жеста (Esc/pointercancel)
        pfdDragColKey = item.getAttribute('data-pfd');
        if (!PF.dashCfg.col) PF.dashCfg.col = {};
        pfdDragColHome = PF.dashCfg.col[pfdDragColKey];
        // фактическая стартовая колонка блока — освобождаемое место для «обмена» на дропе
        var srect0 = pfdGridRect(item);
        pfdDragColStart = srect0 ? srect0.col0 + 1 : null;
        // снимок мест всех блоков ДО жеста: пока блок тащится, pfdPack перекладывает
        // соседей (частичное перекрытие временно роняет их вниз), и «кто был в этом
        // ряду» на дропе надёжно знает только стартовая картинка
        pfdDragRects = {};
        Array.prototype.forEach.call(item.parentNode.children, function (c) {
            if (!c.classList || !c.classList.contains('pfd-item')) return;
            var rr = pfdGridRect(c);
            if (rr) pfdDragRects[c.getAttribute('data-pfd')] = rr;
        });
        // фиксируем текущие колонки ВСЕХ блоков — чтобы при перетаскивании одного остальные
        // не «перепрыгивали» жадной упаковкой (предсказуемость: двигается только твой блок)
        Array.prototype.forEach.call(item.parentNode.children, function (c) {
            if (!c.classList || !c.classList.contains('pfd-item')) return;
            var cid = c.getAttribute('data-pfd');
            if (PF.dashCfg.col[cid] == null) {
                var m = /^\s*(\d+)/.exec(c.style.gridColumn || '');
                if (m) PF.dashCfg.col[cid] = +m[1];
            }
        });
        pfdScrollEl = pfdScrollParentOf(item);
        pfdGrabX = x - r.left; pfdGrabY = y - r.top;
        var g = item.cloneNode(true);
        g.classList.add('pfd-ghost');
        g.classList.remove('pfd-slot');
        g.style.gridColumn = '';
        g.style.width = r.width + 'px';
        g.style.height = r.height + 'px';
        g.style.left = '-9999px'; g.style.top = '0px';
        g.style.transform = 'none';   // на время калибровки: scale исказил бы замер
        document.body.appendChild(g);
        // самокалибровка под zoom: fixed-координаты и размеры клона живут в
        // масштабе body (zoom 0.9), а clientX/rect — в визуальных px
        pfdGz = g.getBoundingClientRect().width / r.width || 1;
        if (Math.abs(pfdGz - 1) > 0.001) {
            g.style.width = (r.width / pfdGz) + 'px';
            g.style.height = (r.height / pfdGz) + 'px';
        }
        g.style.transform = '';       // возвращаем scale(1.02) из класса
        pfdGhost = g;
        pfdMoveGhost(x, y);
        item.classList.add('pfd-slot');
        document.body.classList.add('pfd-dragging-now');
        pfdTick = requestAnimationFrame(pfdAutoScroll);
    }
    function pfdMoveGhost(x, y) {
        if (!pfdGhost) return;
        pfdGhost.style.left = ((x - pfdGrabX) / pfdGz) + 'px';
        pfdGhost.style.top = ((y - pfdGrabY) / pfdGz) + 'px';
    }
    // Место блока БЕЗ учёта летящей FLIP-анимации. Живой getBoundingClientRect во
    // время перестановки отдаёт ПРОМЕЖУТОЧНОЕ положение соседа — он ещё едет свои
    // 200мс, — а решение «до/после» принимается каждые 55мс, то есть по три-четыре
    // раза внутри одной анимации. Спор с собственной анимацией и давал качели:
    // сосед на полпути «оказывался» не там, порядок откатывался, анимация начиналась
    // заново. Снимаем с rect текущий transform — получаем то место, куда упаковщик
    // блок уже назначил.
    function pfdRestRect(el, z) {
        var r = el.getBoundingClientRect();
        var box = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        var t = getComputedStyle(el).transform;
        if (!t || t === 'none') return box;
        var m = /matrix(3d)?\(([^)]+)\)/.exec(t);
        if (!m) return box;
        var a = m[2].split(',');
        var dx = parseFloat(m[1] ? a[12] : a[4]) || 0;
        var dy = parseFloat(m[1] ? a[13] : a[5]) || 0;
        if (!dx && !dy) return box;
        // transform живёт в layout-px, rect — в визуальных (body { zoom: .9 })
        dx *= z; dy *= z;
        box.left -= dx; box.right -= dx; box.top -= dy; box.bottom -= dy;
        return box;
    }
    function pfdRectHas(r, x, y) { return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; }
    function pfdReorderAt(x, y) {
        if (!pfdDragEl || Date.now() - pfdLastReorder < 55) return;
        var grid = document.getElementById('pfdGrid');
        if (!grid) return;
        var id = pfdDragEl.getAttribute('data-pfd');
        // ---- ЦЕЛЕВАЯ КОЛОНКА из позиции курсора (в layout-px, с поправкой на zoom) ----
        // Перетащенный блок ЗАКРЕПЛЯЕТСЯ за колонку под курсором (PF.dashCfg.col) — pfdPack
        // ставит его именно туда стопкой, оставляя зазор в других колонках. Так «Сводку»
        // можно положить под «Второй» справа, а не в кратчайшую (левую) колонку.
        var gr = grid.getBoundingClientRect();
        var z = gr.width / grid.clientWidth || 1;
        var gap = parseFloat(getComputedStyle(grid).columnGap) || 16;
        var colW = (grid.clientWidth - gap * 11) / 12;
        var span = pfdSpanOf(pfdDragEl, colW, gap);
        // Целимся ПО ЛЕВОМУ КРАЮ перетаскиваемой карточки, а не по курсору: вычитаем захват
        // (pfdGrabX — где пользователь взял блок). Иначе цель смещена на «полкарточки», и чтобы
        // сдвинуть синий слот на колонку, приходится вести курсор заметно дальше. Теперь слот
        // идёт за краем карточки 1:1 — сразу отзывчиво.
        var leftEdge = x - pfdGrabX;
        var targetCol = clamp(Math.round(((leftEdge - gr.left) / z) / (colW + gap)), 0, 12 - span) + 1;  // 1-based
        if (!PF.dashCfg.col) PF.dashCfg.col = {};
        var colChanged = PF.dashCfg.col[id] !== targetCol;
        // ---- ПОРЯДОК В СТОПКЕ: блок под курсором, иначе ближайший по расстоянию ----
        // Ищем ГЕОМЕТРИЧЕСКИ по «спокойным» местам (pfdRestRect), а не elementFromPoint:
        // под курсором может оказаться сосед, который прямо сейчас едет по анимации, —
        // его видимое место временное, и решать по нему нельзя.
        var t0 = targetCol - 1, t1 = t0 + span;
        var cand = [], selfRect = null;
        Array.prototype.forEach.call(grid.children, function (c) {
            if (!c.classList || !c.classList.contains('pfd-item') || pfdInPair(c)) return;
            var rr = pfdRestRect(c, z);
            if (c === pfdDragEl) { selfRect = rr; return; }
            var rc = pfdGridRect(c);
            // «свои» — блоки, чьи колонки пересекаются с целевыми: только они стоят с
            // тянутым блоком в одной стопке, и только с ними порядок в DOM что-то значит
            cand.push({ el: c, r: rr, mine: !rc || (rc.right0 > t0 && rc.col0 < t1) });
        });
        var over = null;
        // ТИШИНА НАД СВОИМ СЛОТОМ: курсор внутри места, куда блок уже поставлен, —
        // переставлять нечего. Без этого правила слот, встав под курсор, тут же
        // «переспоривал» сам себя: ближайшим соседом оказывался блок из чужой колонки,
        // тянутый уезжал обратно, и карточка, стоявшая наверху, прыгала вверх-вниз.
        if (!(selfRect && pfdRectHas(selfRect, x, y))) {
            var pool = cand.filter(function (c) { return c.mine; });
            if (!pool.length) pool = cand;
            pool.forEach(function (c) { if (!over && pfdRectHas(c.r, x, y)) over = c; });
            if (!over) {
                var bestD = Infinity;
                pool.forEach(function (c) {
                    var cx = (c.r.left + c.r.right) / 2, cy = (c.r.top + c.r.bottom) / 2;
                    var d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
                    if (d < bestD) { bestD = d; over = c; }
                });
            }
        }
        var before = false, orderChanged = false;
        if (over) {
            // Куда вставлять — ПРОСТРАНСТВЕННО: выше блока или в его левой половине → до;
            // ниже или в правой половине → после.
            var r = over.r;
            // Полноширинные блоки (span 12: «Панель управления», «История сделок», «Ставки») —
            // решаем ТОЛЬКО по вертикали (выше середины → перед ним). Для них левая/правая
            // половина бессмысленна, и раньше такой блок было не поднять наверх мимо колоночных
            // карточек (курсор попадал в «правую половину» → всегда «после»).
            var fullW = span >= 12 || pfdSpanOf(over.el, colW, gap) >= 12;
            if (y < r.top) before = true;
            else if (y > r.bottom) before = false;
            else if (fullW) before = y < (r.top + r.bottom) / 2;
            else before = x < (r.left + r.right) / 2;
            if (before && over.el.previousElementSibling !== pfdDragEl) orderChanged = true;
            else if (!before && over.el.nextElementSibling !== pfdDragEl) orderChanged = true;
        }
        if (!colChanged && !orderChanged) return;   // ни колонка, ни порядок не поменялись
        PF.dashCfg.col[id] = targetCol;
        pfdFlip(grid, function () {
            if (orderChanged && over) {
                if (before) grid.insertBefore(pfdDragEl, over.el);
                else grid.insertBefore(pfdDragEl, over.el.nextSibling);
            }
            pfdPack();   // masonry: сразу пере-упаковываем — FLIP снимет новые места
        });
        pfdLastReorder = Date.now();
    }
    // у верхней/нижней кромки экрана страница едет сама — длинный дашборд
    // можно пересобрать одним перетаскиванием
    function pfdAutoScroll() {
        if (!pfdDragEl) { pfdTick = null; return; }
        if (pfdLastPt) {
            var m = 90, vh = window.innerHeight, dy = 0;
            if (pfdLastPt.y < m) dy = -Math.ceil((m - pfdLastPt.y) / 5);
            else if (pfdLastPt.y > vh - m) dy = Math.ceil((pfdLastPt.y - (vh - m)) / 5);
            if (dy) {
                var top0 = pfdScrollEl ? pfdScrollEl.scrollTop : (window.pageYOffset || 0);
                if (pfdScrollEl) pfdScrollEl.scrollTop += dy;
                else window.scrollBy(0, dy);
                var top1 = pfdScrollEl ? pfdScrollEl.scrollTop : (window.pageYOffset || 0);
                // Пересчитываем место ТОЛЬКО если страница правда поехала. У самого верха
                // (и у самого низа) прокрутка упирается в край, а курсор при этом остаётся
                // в 90-пиксельной зоне — и пересчёт звался каждый кадр при НЕПОДВИЖНОЙ мыши,
                // раскачивая соседнюю карточку. Курсор не двигался — решать нечего.
                if (top1 !== top0) pfdReorderAt(pfdLastPt.x, pfdLastPt.y);
            }
        }
        pfdTick = requestAnimationFrame(pfdAutoScroll);
    }
    // ---- «ОБМЕН МЕСТАМИ» НА ДРОПЕ: блок брошен на чужие колонки в ряду → сосед(и),
    // которых он накрыл, переезжают в колонки, которые блок освободил. Раньше сосед
    // оставался пришпилен к своей колонке, pfdPack складывал два блока стопкой — и
    // сосед «падал» вниз, разваливая ряд из трёх. Решаем именно на дропе (не в
    // процессе): во время жеста слот сам гуляет между рядами, и «тот же ряд»
    // надёжно определяется только по точке отпускания.
    function pfdResolveRowSwap(item, lp) {
        var grid = document.getElementById('pfdGrid');
        if (!grid || !lp) return;
        var id = item.getAttribute('data-pfd');
        var target = PF.dashCfg.col ? PF.dashCfg.col[id] : null;
        var homeCol = pfdDragColStart;
        if (target == null || homeCol == null || target === homeCol) return;
        var gr = grid.getBoundingClientRect();
        var z = gr.width / grid.clientWidth || 1;
        var gap = parseFloat(getComputedStyle(grid).columnGap) || 16;
        var colW = (grid.clientWidth - gap * 11) / 12;
        var span = pfdSpanOf(item, colW, gap);
        // частичный сдвиг (меньше своей ширины): освобождаемые колонки пересекаются с
        // занятыми — соседа переселять некуда, оставляем свободную расстановку как есть
        if (Math.abs(target - homeCol) < span) return;
        var rowPx = (lp.y - gr.top) / z;      // строка под курсором (grid-auto-rows: 1px)
        var t0 = target - 1, t1 = t0 + span, victims = [];
        // жертвы — по СНИМКУ мест на старте жеста: к моменту дропа pfdPack уже мог
        // временно уронить накрытого соседа вниз, и его живой rect ряд не выдаёт
        Object.keys(pfdDragRects || {}).forEach(function (vid) {
            if (vid === id) return;
            var rc = pfdDragRects[vid];
            if (rowPx < rc.row0 - 8 || rowPx > rc.row1 + 8) return;   // не тот ряд
            var ov = Math.min(rc.right0, t1) - Math.max(rc.col0, t0);
            if (ov < Math.min(span, rc.span) / 2) return;   // лёгкое касание краем — не обмен
            victims.push({ id: vid, rc: rc });
        });
        if (!victims.length) return;
        // вытесненные встают в освобождённые колонки слева направо
        victims.sort(function (a, b) { return a.rc.col0 - b.rc.col0; });
        var cur = homeCol;
        victims.forEach(function (v) {
            PF.dashCfg.col[v.id] = clamp(cur, 1, 12 - v.rc.span + 1);
            cur += v.rc.span;
        });
        pfdFlip(grid, pfdPack);   // соседи плавно съезжаются на новые места
    }
    function pfdEndDrag(cancelled) {
        if (pfdTick) { cancelAnimationFrame(pfdTick); pfdTick = null; }
        // жест кончился, но призрак/FLIP ещё летят — фоновым свопам сюда нельзя
        pfdCalm(360);
        document.body.classList.remove('pfd-dragging-now');
        var item = pfdDragEl, g = pfdGhost, home = pfdHomeNext, lp = pfdLastPt;
        pfdDragEl = null; pfdGhost = null; pfdLastPt = null; pfdHomeNext = null;
        if (!item) return;
        if (!cancelled) { pfdResolveRowSwap(item, lp); pfdSaveOrder(); pfdOvSideSync(); }
        else {
            // отмена (Esc/pointercancel): живая перестановка уже переставила блок в
            // DOM и закрепила колонку — возвращаем и порядок, и прежнюю колонку, иначе
            // на экране один вид, а сохранён другой (после «Готово» блок «прыгнул» бы)
            if (pfdDragColKey) {
                if (pfdDragColHome == null) { if (PF.dashCfg.col) delete PF.dashCfg.col[pfdDragColKey]; }
                else { if (!PF.dashCfg.col) PF.dashCfg.col = {}; PF.dashCfg.col[pfdDragColKey] = pfdDragColHome; }
            }
            var grid = item.parentNode;
            if (grid && grid.id === 'pfdGrid') {
                pfdFlip(grid, function () {
                    grid.insertBefore(item, home && home.parentNode === grid ? home : null);
                    pfdPack();
                });
            }
        }
        if (g && !cancelled) {
            // призрак мягко «прилетает» в слот и растворяется
            var sr = item.getBoundingClientRect();
            g.style.transition = 'left 170ms cubic-bezier(.2, .7, .3, 1), top 170ms cubic-bezier(.2, .7, .3, 1), transform 170ms, opacity 170ms';
            g.style.left = (sr.left / pfdGz) + 'px';
            g.style.top = (sr.top / pfdGz) + 'px';
            g.style.transform = 'none';
            g.style.opacity = '0.6';
            setTimeout(function () {
                if (g.parentNode) g.parentNode.removeChild(g);
                item.classList.remove('pfd-slot');
            }, 180);
        } else {
            // отмена: блок сам плавно едет на исходное место (FLIP выше), призрак
            // просто растворяется у курсора — лететь ему больше некуда
            item.classList.remove('pfd-slot');
            if (g) {
                g.style.transition = 'opacity 150ms, transform 150ms';
                g.style.opacity = '0';
                setTimeout(function () { if (g.parentNode) g.parentNode.removeChild(g); }, 160);
            }
        }
    }
    document.addEventListener('pointerdown', function (e) {
        if (!pfdLive() || e.button !== 0) return;
        var it = null;
        var grip = e.target.closest ? e.target.closest('.pfd-move') : null;
        if (grip) {
            // грип-ручка по верхней грани — работает ВСЕГДА (в т.ч. при закрытой карточке,
            // чтобы содержимое блока — тикеры/меню/скролл — оставалось кликабельным)
            it = grip.closest('.pfd-grid.pfd-live .pfd-item');
        } else if (PF.dashEdit && e.target.closest) {
            // в режиме настройки (карточка «Раскладка» открыта) блок тащится за ЛЮБОЕ
            // место — левый край, тело, шапку — кроме интерактивных элементов (кнопки,
            // ссылки, поля, редактируемый текст заметок, ручки ресайза, глаз/корзина)
            if (e.target.closest(PFD_GRAB_SKIP)) return;
            it = e.target.closest('#pfdGrid.pfd-live .pfd-item');
        } else if (e.target.closest && e.pointerType !== 'touch') {
            // шапка-хват: вне режима настройки блок тянется и за верхние 44px карточки
            // («схватить за заголовок», как окно ОС) — целиться в грип-полосу больше
            // не обязательно. Интерактив шапки не перехватываем; touch не трогаем —
            // там верх карточки нужен жестам скролла страницы.
            if (e.target.closest(PFD_GRAB_SKIP)) return;
            it = e.target.closest('.pfd-grid.pfd-live .pfd-item');
            if (it && (it.getAttribute('data-pfd') === '__ghost' || e.clientY - it.getBoundingClientRect().top > PFD_GRAB_H)) it = null;
        }
        if (!it) return;
        e.preventDefault();
        pfdArm = { item: it, x: e.clientX, y: e.clientY };
    });
    // курсор-«ладошка» над шапкой-хватом: пока мышь в верхних PFD_GRAB_H px блока
    // вне интерактива — класс .pfd-headgrab (cursor: grab). Над кнопками/полями
    // класс снимается (у них свои курсоры), во время жестов (drag/resize) — тоже.
    var pfdHeadItem = null;
    function pfdHeadHover(e) {
        var it = null;
        if (!pfdBusy() && !PF.dashEdit && e.pointerType !== 'touch' && pfdLive() &&
            e.target.closest && !e.target.closest(PFD_GRAB_SKIP)) {
            it = e.target.closest('.pfd-grid.pfd-live .pfd-item');
            if (it && (it.getAttribute('data-pfd') === '__ghost' || e.clientY - it.getBoundingClientRect().top > PFD_GRAB_H)) it = null;
        }
        if (it === pfdHeadItem) return;
        if (pfdHeadItem) pfdHeadItem.classList.remove('pfd-headgrab');
        pfdHeadItem = it;
        if (it) it.classList.add('pfd-headgrab');
    }
    document.addEventListener('pointermove', function (e) {
        pfdHeadHover(e);
        if (pfdArm && !pfdDragEl && !pfdRsCancel) {   // во время ресайза драг не стартует
            // порог 5px: случайный клик не превращается в перетаскивание
            if (Math.abs(e.clientX - pfdArm.x) + Math.abs(e.clientY - pfdArm.y) > 5) {
                pfdStartDrag(pfdArm.item, pfdArm.x, pfdArm.y);
            }
        }
        if (!pfdDragEl) return;
        pfdLastPt = { x: e.clientX, y: e.clientY };
        pfdMoveGhost(e.clientX, e.clientY);
        pfdReorderAt(e.clientX, e.clientY);
    });
    document.addEventListener('pointerup', function () {
        pfdArm = null;
        if (pfdDragEl) pfdEndDrag(false);
    });
    document.addEventListener('pointercancel', function () {
        pfdArm = null;
        if (pfdDragEl) pfdEndDrag(true);
    });
    function pfdSaveOrder() {
        var grid = document.getElementById('pfdGrid');
        if (!grid) return;
        PF.dashCfg.order = Array.prototype.map.call(grid.children, function (el) {
            return el.getAttribute('data-pfd');
        }).filter(Boolean);
        saveDashCfg();
    }

    // ---- изменение размера за уголок ----
    // Дельтовый ресайз: считаем от стартовой ширины/высоты блока, а не от его
    // rect на каждом шаге — блок может переехать на другой ряд, расчёт не
    // разваливается. Вся геометрия в layout-px (offsetWidth), курсорные дельты
    // делим на zoom-фактор — при body{zoom:0.9} колонки совпадают с сеткой.
    // Высота фиксируется ТОЛЬКО при заметном вертикальном движении: ширину
    // можно менять, не замораживая природную высоту блока.
    document.addEventListener('pointerdown', function (e) {
        var rs = e.target.closest ? e.target.closest('.pfd-rs, .pfd-rs-r, .pfd-rs-b, .pfd-rs-l') : null;
        if (!rs || !pfdLive() || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        var item = rs.closest('.pfd-item');
        var grid = document.getElementById('pfdGrid');
        if (!item || !grid) return;
        // ось ресайза по ручке: правая кромка — ширина вправо, ЛЕВАЯ — ширина влево
        // (правый край закреплён), нижняя — высота, уголок — обе
        var axis = rs.classList.contains('pfd-rs-r') ? 'x'
                 : rs.classList.contains('pfd-rs-l') ? 'xl'
                 : rs.classList.contains('pfd-rs-b') ? 'y' : 'both';
        // ширину меряем двенадцатью равными колонками
        if (axis !== 'y') grid.classList.remove('ovx-side');
        var gap = parseFloat(getComputedStyle(grid).columnGap) || 16;
        var gr = grid.getBoundingClientRect();
        var z = gr.width / grid.offsetWidth || 1;
        var colW = (grid.offsetWidth - gap * 11) / 12;
        var startX = e.clientX, startY = e.clientY;
        var startW = item.offsetWidth, startH = item.offsetHeight;
        var hadH = item.classList.contains('pfd-hset');
        var hadPtall = item.classList.contains('pfd-ptall');
        var startColStyle = item.style.gridColumn, startHStyle = item.style.height, startMinHStyle = item.style.minHeight,
            startMaxHStyle = item.style.maxHeight;
        var id = item.getAttribute('data-pfd');
        // ОБЩЕЕ ПРАВИЛО виджетов: минимум по высоте = натуральная высота блока (его контент),
        // а не фикс-порог 240 — иначе «Ставки» (полоса ~85px) и т.п. нельзя вернуть в линию.
        // natH меряем один раз на старте: снимаем заданную высоту/hset/ptall, читаем offsetHeight,
        // возвращаем как было (синхронно, без мигания). Утянул ниже natH → блок сворачивается в АВТО.
        var natH = (function () {
            var sh = item.style.height, smh = item.style.minHeight, smx = item.style.maxHeight,
                sas = item.style.alignSelf,
                hh = item.classList.contains('pfd-hset'), pt = item.classList.contains('pfd-ptall');
            item.style.height = ''; item.style.minHeight = ''; item.style.maxHeight = '';
            // ЛОВУШКА (фикс 2026-08-04): у сетки align-items:stretch, и блок в ряду с
            // высоким соседом «натурально» меряется в ВЫСОТУ РЯДА. У «Ставок» это
            // давало natH 663 вместо своих ~85 — окно снапа уезжало вниз, и вернуть
            // полосу в одну строку было нельзя вовсе: тяга упиралась в пол 88px и
            // блок навсегда оставался с заданной высотой. На время замера снимаем
            // растяжение — читаем высоту СОБСТВЕННОГО контента.
            item.style.alignSelf = 'start';
            item.classList.remove('pfd-hset'); item.classList.remove('pfd-ptall');
            var n = item.offsetHeight;
            item.style.height = sh; item.style.minHeight = smh; item.style.maxHeight = smx;
            item.style.alignSelf = sas;
            if (hh) item.classList.add('pfd-hset'); if (pt) item.classList.add('pfd-ptall');
            return n;
        })();
        // R7: блок можно УЖИМАТЬ НИЖЕ натуральной высоты (контент клипуется hset и скроллится
        // внутри) — «снап» в авто-высоту только в узком окне ±16px вокруг натуральной.
        var snapLo = natH - 16, snapHi = natH + 16;
        // абсолютный пол тяги (совсем в нитку не ужать), но НЕ выше натуральной
        // высоты блока: у полосы-строки она сама ~85px, и пол в 88 отрезал бы снап
        var minH = Math.min(88, Math.max(48, natH));
        // Карточка портфеля: пол выше — её размер S (PFD_PF_MIN_H). Ниже него блок
        // резал бы уже самый компактный набор этажей, и подпись графика/сводка
        // наезжали на кривую. Ограничение натуральной высотой то же, что выше:
        // у карточки пустого портфеля она может быть меньше — снап в авто остаётся.
        if (String(id).indexOf('pf:') === 0) minH = Math.max(minH, Math.min(PFD_PF_MIN_H, natH));
        var newSpan = 0, newH = 0, hMode = hadH || axis === 'y';
        var sideAxis = axis === 'x' || axis === 'xl' || axis === 'both';   // жесты, меняющие ширину
        // ---- ширина: считаем текущую стартовую колонку и «колонку за правым краем» из
        // реального положения блока в сетке. На время ЛЮБОГО ширинного жеста фиксируем
        // колонки ВСЕХ блоков (как при перетаскивании) — иначе жадная упаковка растаскивала
        // непричастные блоки прямо во время тяги, и сетку приходилось выправлять руками.
        var startColNum = clamp(Math.round(((item.getBoundingClientRect().left - gr.left) / z) / (colW + gap)), 0, 11) + 1;
        var startSpanNum = pfdSpanOf(item, colW, gap);
        var rightEdgeCol = startColNum + startSpanNum;   // 1-based индекс колонки ЗА правым краем
        var colHome = (PF.dashCfg.col && PF.dashCfg.col[id] != null) ? PF.dashCfg.col[id] : null;
        if (sideAxis) {
            if (!PF.dashCfg.col) PF.dashCfg.col = {};
            Array.prototype.forEach.call(grid.children, function (c) {
                if (!c.classList || !c.classList.contains('pfd-item')) return;
                var cid = c.getAttribute('data-pfd');
                if (PF.dashCfg.col[cid] == null) {
                    var m = /^\s*(\d+)/.exec(c.style.gridColumn || '');
                    if (m) PF.dashCfg.col[cid] = +m[1];
                }
            });
        }
        pfdArm = null;   // гасим возможный «взвод» драга — ресайз и драг не смешиваются
        pfdPushUndo();
        item.classList.add('pfd-resizing');
        // ОБЩЕЕ ПРАВИЛО «делитель»: тянем боковую кромку — едет ГРАНИЦА между нашим блоком
        // и ПРИЛЕГАЮЩИМ соседом: дальний край соседа на месте, ближний следует за кромкой.
        // Прилегающие = блоки стороны, чья грань ближе всех к нашей (их может быть несколько —
        // стопка в одних колонках). Блоки ДАЛЬШЕ прилегающих не трогаем ВОВСЕ и не заезжаем
        // на них — раньше кромка притягивала края ВСЕХ блоков стороны к себе, дальние
        // наезжали на ближних, и упаковка роняла их вниз стопкой («сетка расползается»).
        // Если между нами и прилегающим есть зазор, сперва поглощается зазор (сосед стоит),
        // затем сосед ужимается; расти вслед за кромкой он может, только если касался нас
        // на старте жеста. Уголок (axis 'both') по ширине работает как правая кромка.
        var pushNb = null, pushA = null, pushOrig = null;
        if (sideAxis) {
            var raStart = pfdGridRect(item);
            // стиль блока может быть ещё «span N» без стартовой колонки (упаковка после
            // прошлого жеста запланирована на rAF и не успела) — упаковываем синхронно
            if (!raStart) { pfdPack(); raStart = pfdGridRect(item); }
            if (raStart) {
                var toLeft = axis === 'xl';
                var nb = [];
                Array.prototype.forEach.call(grid.children, function (c) {
                    if (c === item || !c.classList || !c.classList.contains('pfd-item')) return;
                    var rc = pfdGridRect(c); if (!rc) return;
                    var rowOverlap = rc.row0 < raStart.row1 - 0.5 && rc.row1 > raStart.row0 + 0.5;
                    if (!rowOverlap) return;
                    // для левой кромки — блоки целиком левее нас, иначе целиком правее
                    var isNb = toLeft ? (rc.right0 <= raStart.col0 + 0.5) : (rc.col0 >= raStart.right0 - 0.5);
                    if (isNb) nb.push({ el: c, id: c.getAttribute('data-pfd'), col0: rc.col0, span: rc.span, right0: rc.right0 });
                });
                if (nb.length) {
                    // ближняя к нам грань стороны — по ней делим соседей на прилегающих и дальних
                    var near = toLeft ? Math.max.apply(null, nb.map(function (n) { return n.right0; }))
                                      : Math.min.apply(null, nb.map(function (n) { return n.col0; }));
                    var adj = [], lim = toLeft ? 0 : 12;   // предел хода кромки (0-базовая колонка)
                    nb.forEach(function (n) {
                        if (toLeft ? (n.right0 >= near - 0.5) : (n.col0 <= near + 0.5)) {
                            adj.push(n);   // прилегающий: ужимается максимум до PFD_MIN_SPAN колонок
                            lim = toLeft ? Math.max(lim, n.col0 + PFD_MIN_SPAN) : Math.min(lim, n.right0 - PFD_MIN_SPAN);
                        } else {           // дальний: стоит как стоял, кромке за него нельзя
                            lim = toLeft ? Math.max(lim, n.right0) : Math.min(lim, n.col0);
                        }
                    });
                    pushNb = adj;
                    pushA = { col0: raStart.col0, span: raStart.span, right0: raStart.right0, lim: lim,
                              touch: toLeft ? (raStart.col0 - near < 0.5) : (near - raStart.right0 < 0.5) };
                    pushOrig = { cols: {}, spans: {} };
                    pushOrig.cols[id] = PF.dashCfg.col[id]; pushOrig.spans[id] = PF.dashCfg.span[id];
                    adj.forEach(function (n) { pushOrig.cols[n.id] = PF.dashCfg.col[n.id]; pushOrig.spans[n.id] = PF.dashCfg.span[n.id]; });
                }
            }
        }
        // без направляющей-пунктира, текстового бейджа и прочих подсказок: соседи сами
        // переезжают под новый размер (masonry), размер виден по самому блоку
        function cleanup() {
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onUp);
            document.removeEventListener('pointercancel', onUp);
            item.classList.remove('pfd-resizing');
            pfdRsCancel = null;
            // единственный выход из ресайза (и обычный, и по Esc): соседи ещё съезжаются
            // FLIP-ом под новый размер — фоновым свопам сюда нельзя
            pfdCalm(360);
        }
        var newColStart = 0;
        function onMove(ev) {
            var dx = (ev.clientX - startX) / z, dy = (ev.clientY - startY) / z;
            if (axis === 'y') dx = 0;      // нижняя кромка — ширину не трогаем
            if (axis === 'x' || axis === 'xl') dy = 0;   // боковые кромки — высоту не трогаем
            if (axis === 'xl' && pushNb) {
                // левая кромка, слева есть соседи: правый край наш закреплён, левый едет.
                // Ужать прилегающих можно до PFD_MIN_SPAN колонок, дальше кромка упирается (pushA.lim)
                newSpan = clamp(Math.round((startW - dx + gap) / (colW + gap)), PFD_MIN_SPAN, Math.max(PFD_MIN_SPAN, pushA.right0 - pushA.lim));
                var aLeft = pushA.right0 - newSpan;     // левый край нашего блока (0-базово)
                newColStart = aLeft + 1;
                PF.dashCfg.col[id] = newColStart;          // правый край держится: col = right0 − span
                pushNb.forEach(function (n) {
                    // правый край прилегающего соседа едет за нашей кромкой; при зазоре
                    // на старте сосед не растёт за свой исходный край — зазор поглощается
                    var wantR = pushA.touch ? aLeft : Math.min(aLeft, n.right0);
                    var ns = Math.max(PFD_MIN_SPAN, wantR - n.col0);
                    n.el.style.gridColumn = 'span ' + ns;   // pfdSpanOf читает span отсюда
                    PF.dashCfg.col[n.id] = n.col0 + 1;          // левый край соседа на месте
                    n._span = ns;
                });
            } else if (axis === 'xl') {
                // левая кромка без соседей слева: тянем влево (dx<0) → шире. Правый край
                // закреплён: новая стартовая колонка = (колонка за правым краем) − новый span.
                newSpan = clamp(Math.round((startW - dx + gap) / (colW + gap)), PFD_MIN_SPAN, 12);
                newColStart = clamp(rightEdgeCol - newSpan, 1, 12);
                newSpan = rightEdgeCol - newColStart;   // держим согласованность после clamp
                PF.dashCfg.col[id] = newColStart;
            } else if (pushNb) {
                // правая кромка/уголок, справа есть соседи: левый край наш закреплён, правый едет
                newSpan = clamp(Math.round((startW + dx + gap) / (colW + gap)), PFD_MIN_SPAN, Math.max(PFD_MIN_SPAN, pushA.lim - pushA.col0));
                var aRight = pushA.col0 + newSpan;      // правый край нашего блока (0-базово)
                PF.dashCfg.col[id] = pushA.col0 + 1;       // левый край нашего блока закреплён
                pushNb.forEach(function (n) {
                    // левый край прилегающего соседа едет за нашей кромкой (симметрично слева)
                    var wantL = pushA.touch ? aRight : Math.max(aRight, n.col0);
                    var ns = Math.max(PFD_MIN_SPAN, n.right0 - wantL);
                    n.el.style.gridColumn = 'span ' + ns;   // pfdSpanOf читает span отсюда
                    PF.dashCfg.col[n.id] = (n.right0 - ns) + 1; // правый край соседа на месте
                    n._span = ns;
                });
            } else {
                // ширина без соседей по стороне: якорим стартовую колонку — иначе жадная
                // упаковка могла увезти блок в другое место прямо во время тяги
                newSpan = clamp(Math.round((startW + dx + gap) / (colW + gap)), PFD_MIN_SPAN, axis === 'y' ? 12 : 13 - startColNum);
                if (sideAxis) PF.dashCfg.col[id] = startColNum;
            }
            if (!hMode && Math.abs(dy) > 8) hMode = true;
            item.style.gridColumn = 'span ' + newSpan;
            if (hMode) {
                newH = clamp(Math.round(startH + dy), minH, 1400);
                var collapse = newH >= snapLo && newH <= snapHi;   // около натуральной → снап в авто
                if (id === 'panel') {
                    // Панель пишет min-height (как и рендер) — не height: иначе стей­л
                    // min-height из прошлого рендера конфликтует с новым height и СТОПОРИТ
                    // сжатие. min-height растёт под контент (не режет поповеры hset-клипом).
                    if (collapse) { item.style.minHeight = ''; item.style.height = ''; item.classList.remove('pfd-ptall'); }
                    else {
                        item.style.minHeight = newH + 'px'; item.style.height = '';
                        // раскладка-колонка pfd-ptall ПРЯМО во время тяги (порог = натуральной
                        // высоте колонки, чтобы сжатие/переход шли без «залипания» и наезда)
                        item.classList.toggle('pfd-ptall', newH >= PFD_PANEL_TALL);
                    }
                } else if (collapse) {
                    // ОБЩЕЕ: любой блок утянутый к натуральной высоте — обратно в авто (без hset-клипа),
                    // так «Ставки» и др. возвращаются в компактную линию, а не застревают
                    item.style.height = ''; item.style.minHeight = ''; item.style.maxHeight = '';
                    item.classList.remove('pfd-hset');
                } else {
                    // тяга за кромку задаёт ЖЁСТКУЮ высоту — мягкие потолок/пол пресета S/L
                    // при этом снимаем, иначе они спорили бы с height
                    item.style.height = newH + 'px'; item.style.minHeight = ''; item.style.maxHeight = '';
                    item.classList.add('pfd-hset');
                }
            }
            // masonry: соседи переезжают под новый размер. СИНХРОННО, а не через
            // rAF (pfdRepackSoon) — фикс наложения 2026-07-30. Высота блока в
            // masonry живёт не в height, а в grid-row span (строка = 1px), и
            // между «поставили height» и «пересчитали span» блок физически выше
            // своей брони: при тяге ВНИЗ он наезжал на нижнего соседа ровно на
            // столько, на сколько его вытянули (замерено — до 509px). rAF этот
            // разрыв не закрывает: pointermove успевает прийти уже ПОСЛЕ кадрового
            // колбэка, и наложение доживало до следующего кадра — на глаз
            // «данные накладываются друг на друга». Пак дешёвый (13 блоков),
            // синхронный вызов здесь — та же манера, что в pfdSchedulePack при
            // рендере и в pfdFlip при реордере.
            pfdPack();
        }
        function onUp() {
            cleanup();
            var changed = false;
            // ширину пишем только когда её реально можно было менять (не чистый ресайз высоты) —
            // иначе «пиннили» бы текущий span поверх дефолта
            if (newSpan && axis !== 'y') { PF.dashCfg.span[id === 'ov:pay' && pfdOvPair() ? OV_EV : id] = newSpan; changed = true; }
            if (axis === 'xl' && newColStart) { PF.dashCfg.col[id] = newColStart; changed = true; }
            // «делитель»: сохраняем ужатые/выросшие размеры прилегающих соседей (их col уже
            // в PF.dashCfg.col из onMove); наш col тоже закреплён
            if (pushNb) {
                pushNb.forEach(function (n) { if (n._span) PF.dashCfg.span[n.id] = n._span; });
                changed = true;
            }
            if (hMode && newH) {
                // Карточка портфеля: ручная тяга высоты — намерение СИЛЬНЕЕ прежнего клика по
                // переключателю S/M/L, поэтому ручной размер снимаем и он снова следует за
                // блоком. Иначе выходил тупик: растянул блок из S вниз — карточка осталась
                // маленькой, под ней мёртвое поле, и «размер больше не меняется»
                // (замечание 2026-07-30).
                if (PF.dashCfg.sz) delete PF.dashCfg.sz[id];
                // ОБЩЕЕ ПРАВИЛО: около натуральной высоты (±16px) → сбрасываем в АВТО (не пишем
                // cfg.h); заметно выше ИЛИ НИЖЕ натуральной — сохраняем заданную высоту (ужатый
                // блок клипуется hset, списки скроллятся внутри).
                PF.dashCfg.hm = PF.dashCfg.hm || {};
                if (newH >= snapLo && newH <= snapHi) {
                    delete PF.dashCfg.h[id]; delete PF.dashCfg.hm[id];
                    item.style.height = ''; item.style.minHeight = ''; item.style.maxHeight = '';
                    item.classList.remove('pfd-ptall'); item.classList.remove('pfd-hset');
                } else { PF.dashCfg.h[id] = newH; delete PF.dashCfg.hm[id]; }   // ручная высота — жёсткая
                changed = true;
            }
            if (changed) saveDashCfg();
            PF.pfdHeatRepaintSoon();   // карта рынка перерисовывается под новый размер блока
            // высота изменилась → перерисовываем содержимое: списки пересчитывают число
            // строк под новый размер (pfdRowsFor), графики перетягиваются — данные
            // «подстраиваются», а не клипуются молча
            if (hMode && newH) pfdRerender();
        }
        // Esc/выход из режима во время ресайза: возвращаем стартовые размеры,
        // ничего не сохраняем — вместо прежнего выхода из конструктора «на полпути»
        pfdRsCancel = function () {
            cleanup();
            item.style.gridColumn = startColStyle;
            item.style.height = startHStyle;
            item.style.minHeight = startMinHStyle;
            item.style.maxHeight = startMaxHStyle;
            if (sideAxis) {   // вернуть прежнюю стартовую колонку (или снять, если её не было)
                if (colHome == null) { if (PF.dashCfg.col) delete PF.dashCfg.col[id]; }
                else PF.dashCfg.col[id] = colHome;
            }
            // «делитель»: откат col/span нашего блока и всех соседей к состоянию до тяги
            if (pushNb && pushOrig) {
                Object.keys(pushOrig.cols).forEach(function (k) {
                    if (pushOrig.cols[k] == null) { if (PF.dashCfg.col) delete PF.dashCfg.col[k]; } else PF.dashCfg.col[k] = pushOrig.cols[k];
                    if (pushOrig.spans[k] == null) { if (PF.dashCfg.span) delete PF.dashCfg.span[k]; } else PF.dashCfg.span[k] = pushOrig.spans[k];
                });
                pushNb.forEach(function (n) { n.el.style.gridColumn = 'span ' + (pushOrig.spans[n.id] || n.span); });
            }
            if (!hadH) item.classList.remove('pfd-hset');
            if (id === 'panel') item.classList.toggle('pfd-ptall', hadPtall);
            pfdRepackSoon();
        };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onUp);
    });
    // двойной клик по ручке ресайза — сброс: кромка сбрасывает свою ось (ширину/высоту),
    // уголок — ступенчато (сперва высота в авто, следующий дабл-клик — ширина по умолчанию)
    document.addEventListener('dblclick', function (e) {
        var rs = e.target.closest ? e.target.closest('.pfd-rs, .pfd-rs-r, .pfd-rs-b, .pfd-rs-l') : null;
        if (!rs || !pfdLive()) return;
        var item = rs.closest('.pfd-item');
        var id = item && item.getAttribute('data-pfd');
        if (!id) return;
        pfdPushUndo();
        var axis = rs.classList.contains('pfd-rs-r') ? 'x'
                 : rs.classList.contains('pfd-rs-l') ? 'x'
                 : rs.classList.contains('pfd-rs-b') ? 'y' : 'both';
        PF.dashCfg.hm = PF.dashCfg.hm || {};
        if (id === 'ov:pay' && pfdOvPair() && axis !== 'y') delete PF.dashCfg.span[OV_EV];
        if (axis === 'x') { delete PF.dashCfg.span[id]; toast('Ширина — по умолчанию'); }
        else if (axis === 'y') { delete PF.dashCfg.h[id]; delete PF.dashCfg.hm[id]; toast('Высота — авто'); }
        else if (PF.dashCfg.h[id] != null) { delete PF.dashCfg.h[id]; delete PF.dashCfg.hm[id]; toast('Высота — авто'); }
        else { delete PF.dashCfg.span[id]; toast('Ширина — по умолчанию'); }
        saveDashCfg();
        pfdRerender();
    });
    // Esc: сперва отменяет активный жест (перетаскивание, затем ресайз), затем —
    // если открыт тулбокс — закрывает его
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || !pfdLive()) return;
        var panel = document.getElementById('panel-portfolios');
        if (!panel || !panel.classList.contains('active')) return;
        // pfdArm сбрасываем всегда: иначе зажатая кнопка мыши после отмены тут же
        // перезапускала бы драг
        pfdArm = null;
        if (pfdDragEl) { pfdEndDrag(true); return; }
        if (pfdRsCancel) { pfdRsCancel(); return; }
        if (PF.dashEdit) window.pfLayoutClose();
    });
    // клик ВНЕ карточки «Добавить виджет» закрывает её — как ждёшь от оверлея (раньше
    // закрывали только ✕/Esc, и казалось, что карточка «не закрывается»). Не трогаем клики
    // внутри карточки, по кнопкам её открытия/раскладки, по модалкам в <body> и во время жеста.
    document.addEventListener('click', function (e) {
        if (!PF.dashEdit) return;
        var t = e.target; if (!t || !t.closest) return;
        // клик по элементу, который обработчик уже УСПЕЛ перерисовать (innerHTML-своп в
        // pfl2Paint и т.п.): узел оторван от DOM, closest('.pfl-panel') даёт null и карточка
        // закрывалась ЛЮБЫМ кликом внутри пикера. Оторванные узлы игнорируем.
        if (!t.isConnected) return;
        if (t.closest('.pfl-panel')) return;
        if (t.closest('#pfLayoutBtn') || t.closest('#pfLayoutCfgWrap') || t.closest('.pfp-cfg') || t.closest('.pfp-btn')) return;
        if (t.closest('#pfConfirmOv')) return;
        if (pfdBusy()) return;
        window.pfLayoutClose();
    });

    // все портфели скрыты — осознанное пустое состояние с кнопкой «показать все»

    // ====================================================================
    //  R7 — ПИКЕР «ДОБАВИТЬ ВИДЖЕТ»: категории + карточки с ДЕМО-превью + настройки
    // ====================================================================
    // ГЛИФЫ МАГАЗИНА — ровно те, что в мокапе overview3, экран 16 (набор `I`):
    // одна обводка 1.8, скруглённые концы и стыки, viewBox 24. Свой набор
    // (звезда, портфель-кейс, оси, список, стрелка, карта-сетка) заменён
    // 2026-08-04: у мокапа другие метафоры — четыре плитки, пульс рынка,
    // звено цепи, круговая диаграмма, щит, стрелка тренда.
    function pfl2Ico(paths) {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
            'stroke-linecap="round" stroke-linejoin="round">' + paths + '</svg>';
    }
    // категории пикера: [key, name, svg-иконка, подпись] — подпись живёт во второй
    // строке заголовка списка («9 виджетов · чаще всего добавляют первыми»)
    var PFL2_CATS = [
        ['pop', 'Популярные', pfl2Ico('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'), 'чаще всего добавляют первыми'],
        ['over', 'Обзор портфеля', pfl2Ico('<path d="M3 7h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/><path d="M2 13h20"/>'), 'общая картина по всем портфелям'],
        ['charts', 'Графики и аналитика', pfl2Ico('<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>'), 'динамика, структура и сравнение'],
        ['assets', 'Активы и позиции', pfl2Ico('<path d="M10 13.5a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11.5 6.4"/><path d="M14 10.5a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1.3-1.3"/>'), 'бумаги, количества и стоимость'],
        ['profit', 'Доходность и прибыль', pfl2Ico('<path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>'), 'сколько заработано и на чём'],
        ['divs', 'Дивиденды и выплаты', pfl2Ico('<path d="M12 3l7.5 3v5.4c0 4.5-3.1 8.3-7.5 9.6-4.4-1.3-7.5-5.1-7.5-9.6V6z"/>'), 'купоны, дивиденды и даты'],
        ['market', 'Рынок и индексы', pfl2Ico('<path d="M23 6l-9.5 9.5-5-5L1 18"/><polyline points="17 6 23 6 23 12"/>'), 'индексы, котировки и новости'],
        ['notes', 'Заметки и задачи', pfl2Ico('<path d="M5 3.6h14v16.8H5z"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/>'), 'заметки, списки и сроки'],
        ['cal', 'Календарь и события', pfl2Ico('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3.2v3.4M16 3.2v3.4"/>'), 'что и когда произойдёт'],
        // «Прочего» в мокапе нет — оставляем свои три точки в том же языке обводки
        ['other', 'Прочее', pfl2Ico('<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>'), 'настройки, отчёты и служебное']
    ];
    function pfl2Catalog() {
        var list = [
            { id: 'ov:stage', name: 'Капитал, рынок, доходность', desc: 'Большой блок с тремя вкладками; по нажатию на бумагу — её график и заявка', cats: ['pop', 'over', 'charts', 'market'] },
            { id: 'ov:comp', name: 'Состав', desc: 'Доли и все бумаги одним списком, ребаланс и избранное', cats: ['pop', 'over', 'assets'] },
            { id: 'ov:pay', name: 'Выплаты', desc: 'Год по месяцам и ближайшие даты; с новостями по позициям встаёт одной карточкой', cats: ['divs', 'cal'] },
            { id: 'trades', name: 'История сделок', desc: 'Все покупки и продажи по портфелям', cats: ['assets', 'other'] },
            { id: 'cap', name: 'График капитала', desc: 'Динамика стоимости портфеля за выбранный период', cats: ['pop', 'over', 'charts'], chart: true },
            { id: 'alloc', name: 'Распределение активов', desc: 'Структура портфеля по классам активов', cats: ['pop', 'over', 'charts'] },
            { id: 'kpi:cap', name: 'Суммарный капитал и прибыль', desc: 'Общая стоимость и прибыль по всем портфелям', cats: ['pop', 'over', 'profit'] },
            { id: 'kpi:day', name: 'KPI · За сегодня', desc: 'Ключевые показатели за сегодня', cats: ['pop', 'over', 'profit'] },
            { id: 'divs', name: 'Дивиденды', desc: 'Ожидаемые и полученные дивиденды и купоны', cats: ['pop', 'divs', 'cal'] },
            { id: 'heat', name: 'Карта рынка', desc: 'Тепловая карта рынка по секторам и компаниям', cats: ['pop', 'market'] },
            { id: 'assets', name: 'Список активов', desc: 'Ваши активы и их текущая стоимость', cats: ['assets', 'over'] },
            { id: 'broker', name: 'Позиции у брокера', desc: 'Живой портфель счёта из API Т-Инвестиций со сверкой с трекером', cats: ['pop', 'assets', 'over'] },
            { id: 'ops', name: 'Последние операции', desc: 'История последних операций по портфелю', cats: ['assets', 'other'] },
            { id: '__note', name: 'Заметка', desc: 'Быстрая заметка, список задач или идеи', cats: ['notes', 'other'] },
            { id: 'kpi:next', name: 'Ближайшая выплата', desc: 'Ближайший купон или дивиденд — дата и сумма', cats: ['divs', 'cal'] },
            { id: 'cal', name: 'Календарь выплат · список', desc: 'Купоны, дивиденды и погашения на год вперёд', cats: ['divs', 'cal'] },
            { id: 'calm', name: 'Календарь выплат · месяц', desc: 'Месячная сетка: в какие дни придут выплаты и сколько', cats: ['pop', 'divs', 'cal'] },
            { id: 'yield', name: 'Доходность портфелей', desc: 'Сравнение доходности ваших портфелей', cats: ['profit', 'charts'] },
            { id: 'snaps', name: 'Снимки капитала', desc: 'Дневные значения стоимости и их изменение', cats: ['profit', 'other'] },
            { id: 'news', name: 'Новости по позициям', desc: 'Свежие новости по бумагам ваших портфелей', cats: ['market'] },
            { id: 'fav', name: 'Избранное', desc: 'Потенциал и свежая новость по любимым тикерам', cats: ['market', 'assets'] },
            { id: 'rates', name: 'Ставки рынка', desc: 'Ключевая ставка, вклады, инфляция и ОФЗ 10 лет', cats: ['market', 'other'] },
            { id: 'movers', name: 'Лидеры дня', desc: 'Сильнейшие дневные движения ваших бумаг', cats: ['charts', 'assets', 'market'] },
            { id: 'idx', name: 'Рынок сейчас', desc: 'IMOEX, доллар и биткойн — живые значения', cats: ['market', 'other'] },
            { id: 'passive', name: 'Пассивный доход', desc: 'Купоны и дивиденды в пересчёте на месяц', cats: ['divs', 'profit'] },
            { id: 'conc', name: 'Диверсификация', desc: 'Доли крупнейших позиций и вердикт о концентрации', cats: ['charts', 'profit'] },
            // R8: виджеты подвкладок — доступны на любой подвкладке
            { id: 'plist', name: 'Список портфелей', desc: 'Все портфели: стоимость, доходность и мини-график', cats: ['pop', 'over', 'assets'] },
            { id: 'pstruct', name: 'Структура по портфелям', desc: 'Кольцо: как капитал распределён между портфелями', cats: ['over', 'charts'] },
            { id: 'psum', name: 'Сводные показатели', desc: 'Общая стоимость, доходность, вложения и число активов', cats: ['over', 'profit'] },
            { id: 'pdetail', name: 'Составы портфелей', desc: 'Полные таблицы бумаг каждого портфеля с показателями', cats: ['assets'] },
            { id: 'reports', name: 'Отчёты и экспорт', desc: 'Excel-выгрузки, бэкап и импорт данных', cats: ['other'] },
            { id: 'set:vis', name: 'Видимость', desc: 'Какие портфели показывать на «Обзоре» и в календаре', cats: ['other'] },
            { id: 'set:layout', name: 'Раскладки', desc: 'Вход в панель раскладок и сохранение вида', cats: ['other'] },
            { id: 'set:bg', name: 'Фон страницы', desc: 'Общая подложка сайта: мозаика, шалфейный, градиент и другие', cats: ['other'] }
        ];
        if (PF.store.items.length >= 2) list.push({ id: 'sum', name: 'Сводка портфелей', desc: 'Суммарный капитал и лидерборд портфелей', cats: ['over', 'profit'] });
        // Карточки терминала — только на своей подвкладке: на «Обзоре» им неоткуда
        // взять поллинг и подключение. Раньше их в каталоге не было вовсе, и
        // удалённый корзиной стакан вернуть было нечем.
        if (pfxIsTradeTab(PF.dashTab) && PF.pftSlotNums) {
            PF.pftSlotNums().forEach(function (n) {
                list.push({ id: pftObId(n), name: PF.pftSlotLabel('ob', n),
                    desc: 'Биржевой стакан по оси цены — клик подставляет цену в заявку', cats: ['pop', 'market'] });
                list.push({ id: pftTkId(n), name: PF.pftSlotLabel('ticket', n),
                    desc: 'Заявка: лимитная, рыночная или стоп, с предохранителями', cats: ['pop', 'market'] });
            });
            if (PF.pfcChartCard) {
                pftChartNums().forEach(function (n) {
                    list.push({ id: pftChId(n), name: PF.pfcChartLabel ? PF.pfcChartLabel(n) : 'График',
                        desc: 'Свечи с зумом, индикаторами и построениями — со своим выбором бумаги',
                        cats: ['pop', 'market', 'charts'] });
                });
                if (pftChartNums().length < (PF.pfcMaxCharts || 4)) {
                    list.push({ id: '__chart', name: 'Ещё один график',
                        desc: 'Второй график рядом с первым — сравнить бумаги или таймфреймы',
                        cats: ['pop', 'market', 'charts'] });
                }
            }
            list.push({ id: 'trade:orders', name: 'Мои заявки',
                desc: 'Активные и стоп-заявки счёта: статус, исполнение, отмена', cats: ['pop', 'market'] });
            if (PF.pftPosCard) {
                list.push({ id: 'trade:pos', name: 'Позиции',
                    desc: 'Что открыто: средняя цена, текущая, прибыль по каждой бумаге', cats: ['pop', 'market', 'assets'] });
            }
            if (PF.pftSlotNums().length < (PF.pftMaxSlots || 4)) {
                list.push({ id: '__trade', name: 'Ещё одна бумага',
                    desc: 'Второй стакан и заявка по другому тикеру — рядом с первым', cats: ['pop', 'market'] });
            }
        }
        // R9 → 2026-07-30: карточка портфеля живёт в каталоге ТОЛЬКО когда её убрали
        // корзиной с ТЕКУЩЕЙ вкладки (hidden=1) — как путь возврата. Постоянные
        // «Портфель „…“» на каждый портфель захламляли «Активы и позиции»; скрытый
        // глазом портфель возвращают «Видимость» и глаз в «Списке портфелей»
        visibleItems().forEach(function (p) {
            if ((PF.dashCfg.hidden || {})['pf:' + p.id] !== 1) return;
            list.push({ id: 'pf:' + p.id, name: 'Портфель «' + p.name + '»', desc: 'Полная карточка портфеля: состав, мини-график и настройки', cats: ['assets'] });
        });
        // вкладка-портфель: её «хозяин» может быть скрыт глазом (visibleItems его
        // не отдаёт), но вкладка — единственное место, где он виден (R9.2), и
        // убранную корзиной карточку нужно уметь вернуть и ему
        if (pfxIsPfTab(PF.dashTab)) {
            var ownP = findPf(PF.dashTab.slice(3));
            if (ownP && ownP.hidden && (PF.dashCfg.hidden || {})[PF.dashTab] === 1) {
                list.push({ id: PF.dashTab, name: 'Портфель «' + ownP.name + '»', desc: 'Полная карточка портфеля: состав, мини-график и настройки', cats: ['assets'] });
            }
        }
        return list;
    }
    var pfl2Cat = 'pop', pfl2Q = '', pfl2Sel = null;
    // ВЫБОР — МНОЖЕСТВЕННЫЙ: pfl2SelIds — все отмеченные виджеты в порядке выбора (их и
    // добавит кнопка), pfl2Sel — тот, чьи настройки показаны справа (последний нажатый).
    // Клик по карточке переключает её участие в выборе; настройки — СВОИ у каждого
    // виджета (pfl2OptMap), поэтому в одной пачке можно добавить светлый график и
    // тёмный список, не перебивая опции друг другу.
    // ПУСТО НА СТАРТЕ (фикс 2026-08-04): магазин открывался с уже отмеченным
    // «Графиком капитала» — галочка стояла сама, и нажатие «Добавить» клало на
    // дашборд виджет, которого никто не выбирал. Отмечает только человек.
    var pfl2SelIds = [];
    var pfl2OptMap = {};
    // тема по умолчанию — «стекло»: выбор расцветки из интерфейса убран (см. pfl2SetHtml
    // и pfdCfgHtml), все виджеты добавляются и живут стеклянными.
    // Портфель «Составов» по умолчанию — хозяин вкладки-портфеля (просьба 2026-08-05):
    // дефолт 'all' перетирал посев pdPf из pfxTabSeed при добавлении из пикера,
    // и виджет на вкладке одного портфеля раскрывал таблицы всех
    function pfl2DefOpts() {
        return { size: 'm', theme: 'glass', view: 'line', period: '30',
            pf: pfxIsPfTab(PF.dashTab) ? PF.dashTab.slice(3) : 'all' };
    }
    function pfl2OptsOf(id) {
        if (!id) return pfl2DefOpts();
        if (!pfl2OptMap[id]) pfl2OptMap[id] = pfl2DefOpts();
        return pfl2OptMap[id];
    }
    function pfl2IsSel(id) { return pfl2SelIds.indexOf(id) >= 0; }
    // каталог с учётом видимости: скрытые админом виджеты (pfWGates) обычный
    // пользователь не видит вовсе; админ видит все (скрытые — приглушёнными)
    function pfl2Visible() {
        var all = pfl2Catalog();
        if (pfIsAdmin()) return all;
        return all.filter(function (w) { return !pfWGates[w.id]; });
    }
    function pfl2Filtered() {
        var all = pfl2Visible();
        if (pfl2Q) {
            return all.filter(function (w) {
                return (w.name + ' ' + w.desc).toLowerCase().indexOf(pfl2Q) >= 0;
            });
        }
        return all.filter(function (w) { return w.cats.indexOf(pfl2Cat) >= 0; });
    }
    function pfl2ById(id) { return pfl2Catalog().filter(function (w) { return w.id === id; })[0] || null; }
    // виджет уже на дашборде? (деф-видимые блоки — если не скрыты; defHidden — при явном
    // показе). R8: деф-видимые есть только на «Обзоре», на подвкладках всё опт-ин.
    function pfl2IsAdded(id) {
        if (id === '__note' || id === '__trade' || id === '__chart') return false;   // «плодящие» — всегда доступны
        var m = PF.dashCfg.hidden || {};
        if (id === 'cap') return m.cap === 0 || m.cap2 === 0;
        // карточки портфелей на «Обзоре» видимы по умолчанию — «нет на дашборде»
        // только при явном скрытии (hidden=1)
        if (id.indexOf('pf:') === 0 && PF.dashTab === 'overview') return m['pf:*'] ? m[id] === 0 : m[id] !== 1;
        var defOn = PF.dashTab === 'overview' ? { fav: 1, cal: 1, rates: 1, trades: 1, sum: 1 } : {};
        if (defOn[id]) return !m[id];
        return m[id] === 0;
    }
    // ---- ДЕМО-превью (всегда статичные примеры, никаких живых данных) ----
    // плавная растущая кривая с заливкой и точкой на конце — как график в референсе
    var PFL2_DEMO_PATH = 'M4 70 C 26 64, 40 68, 58 60 C 78 51, 88 58, 106 46 C 126 33, 138 41, 156 28 C 174 16, 190 22, 206 12 L 214 9';
    var PFL2_DEMO_LINE = '<svg viewBox="0 0 220 84" class="dm-svg" preserveAspectRatio="none">' +
        '<line x1="0" y1="22" x2="220" y2="22" class="dm-grid"/><line x1="0" y1="46" x2="220" y2="46" class="dm-grid"/><line x1="0" y1="70" x2="220" y2="70" class="dm-grid"/>' +
        '<path d="' + PFL2_DEMO_PATH + ' L 214 82 L 4 82 Z" class="dm-area"/>' +
        '<path d="' + PFL2_DEMO_PATH + '" class="dm-line"/>' +
        '<circle cx="214" cy="9" r="3.2" class="dm-dot"/></svg>';
    // тот же график столбцами — для живого превью «Вид графика: столбцы»
    var PFL2_DEMO_BARS = (function () {
        var hs = [26, 32, 24, 38, 30, 44, 40, 52, 46, 58, 50, 64, 60, 70, 66, 74], out = '';
        hs.forEach(function (h, i) {
            out += '<rect x="' + (6 + i * 13.4) + '" y="' + (80 - h) + '" width="9" height="' + h + '" rx="2.5" class="dm-bar"/>';
        });
        return '<svg viewBox="0 0 220 84" class="dm-svg" preserveAspectRatio="none">' +
            '<line x1="0" y1="22" x2="220" y2="22" class="dm-grid"/><line x1="0" y1="46" x2="220" y2="46" class="dm-grid"/><line x1="0" y1="70" x2="220" y2="70" class="dm-grid"/>' +
            out + '</svg>';
    })();
    var PFL2_PERIOD_LBL = { 7: '7 дней', 30: '30 дней', 90: '3 месяца', 365: 'год', all: 'всё время' };
    function pfl2DemoHtml(id, o) {
        // o — опции живого превью (только у ВЫБРАННОЙ карточки): вид графика и период
        // меняют само демо; тема и высота — классами контейнера (см. pfl2MainHtml)
        if (id === 'ov:stage') return '<div class="dm-cap">' + PFL2_DEMO_LINE + '</div>';
        if (id === 'ov:comp') return pfl2DemoHtml('alloc');
        if (id === 'ov:pay') return pfl2DemoHtml('kpi:next');
        if (id === 'trades') {
            return '<div class="dm-rows"><span class="dm-row"><em>LKOH</em><b>Покупка</b><b>−32 400 ₽</b></span>' +
                '<span class="dm-row"><em>SBER</em><b>Продажа</b><b class="pos">+15 270 ₽</b></span></div>';
        }
        if (id === 'cap') {
            var chart = (o && o.view === 'bars') ? PFL2_DEMO_BARS : PFL2_DEMO_LINE;
            var per = o ? '<i class="dm-per">' + (PFL2_PERIOD_LBL[o.period] || '30 дней') + '</i>' : '';
            return '<div class="dm-cap">' + chart + per + '</div>';
        }
        if (id === 'alloc') {
            return '<div class="dm-alloc"><svg viewBox="0 0 84 84" class="dm-donut">' +
                '<circle cx="42" cy="42" r="30" fill="none" stroke="#e8edf4" stroke-width="13"/>' +
                '<g transform="rotate(-90 42 42)">' +
                '<circle cx="42" cy="42" r="30" fill="none" style="stroke:var(--cls-stk)" stroke-width="13" stroke-dasharray="113 188"/>' +
                '<circle cx="42" cy="42" r="30" fill="none" style="stroke:var(--cls-bnd)" stroke-width="13" stroke-dasharray="56 188" stroke-dashoffset="-113"/>' +
                '<circle cx="42" cy="42" r="30" fill="none" stroke="#f4b740" stroke-width="13" stroke-dasharray="15 188" stroke-dashoffset="-169"/>' +
                '</g></svg>' +
                '<div class="dm-leg">' +
                    '<span><i style="background:var(--cls-stk)"></i>Акции<b>60%</b></span>' +
                    '<span><i style="background:var(--cls-bnd)"></i>Облигации<b>30%</b></span>' +
                    '<span><i style="background:#f4b740"></i>ETF<b>8%</b></span>' +
                    '<span><i style="background:#94a3b8"></i>Денежные средства<b>2%</b></span>' +
                '</div></div>';
        }
        if (id === 'kpi:cap') {
            // как в референсе: значение + дельта + зелёная кривая в светлом боксе
            return '<div class="dm-kcap"><div class="dm-kcap-box"><b>123 764 602 ₽</b>' +
                '<span class="pos">+50 330 434 ₽ <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7"/><polyline points="8 7 17 7 17 16"/></svg> +68,5%</span>' +
                PFL2_DEMO_LINE + '</div></div>';
        }
        if (id === 'kpi:day') {
            return '<div class="dm-chips">' +
                '<span class="dm-chip"><i>Прибыль</i><b class="pos">+412 590</b></span>' +
                '<span class="dm-chip"><i>Доходность</i><b class="pos">+0,73%</b></span>' +
                '<span class="dm-chip"><i>Операции</i><b>12</b></span></div>';
        }
        if (id === 'kpi:next') {
            return '<div class="dm-rows"><span class="dm-row"><i>29.07.2026</i><em>ОФЗ 26233</em><b class="pos">+8 913 ₽</b></span>' +
                '<span class="dm-row"><i>04.08.2026</i><em>SBER</em><b class="pos">+23 400 ₽</b></span></div>';
        }
        if (id === 'divs') {
            return '<div class="dm-rows dm-divs">' +
                '<span class="dm-row dm-box"><i>Получено</i><b class="pos">+23 540 ₽</b></span>' +
                '<span class="dm-row dm-box"><i>Ожидается</i><b class="pos">+45 200 ₽</b></span></div>';
        }
        if (id === 'heat') {
            // раскладка как в референсе: SBER во всю высоту слева, GAZP и LKOH колонкой
            // правее, безымянная мелочь — блоком 2×2 в правом нижнем углу
            return '<div class="dm-heat">' +
                '<span class="big" style="grid-area:a;background:#63ad84"><b>SBER</b><i>+1,6%</i></span>' +
                '<span style="grid-area:b;background:#8cc7a7"><b>GAZP</b><i>+0,8%</i></span>' +
                '<span style="grid-area:c;background:#6fb490"><b>LKOH</b><i>+2,1%</i></span>' +
                '<span style="grid-area:d;background:#7cbd99"></span>' +
                '<span style="grid-area:e;background:#93cdad"></span>' +
                '<span style="grid-area:f;background:#a3d6bb"></span>' +
                '<span style="grid-area:g;background:#86c3a2"></span>' +
                '<span style="grid-area:h;background:#b5dfc9"></span>' +
                '<span style="grid-area:i;background:#97cfb0"></span></div>';
        }
        if (id === 'movers') {
            return '<div class="dm-bars">' +
                '<span><i>YDEX</i><em style="width:88%"></em><b class="pos">+3,5%</b></span>' +
                '<span><i>SBER</i><em style="width:46%"></em><b class="pos">+1,6%</b></span>' +
                '<span><i>MTSS</i><em style="width:30%;background:#f0876a"></em><b class="neg">−1,2%</b></span></div>';
        }
        if (id === 'idx') {
            return '<div class="dm-rows">' +
                '<span class="dm-row"><em>IMOEX</em><b>2 874,4</b><b class="pos">+0,8%</b></span>' +
                '<span class="dm-row"><em>USD/RUB</em><b>81,24</b><b class="neg">−0,3%</b></span>' +
                '<span class="dm-row"><em>BTC</em><b>118 402 $</b><b class="pos">+2,1%</b></span></div>';
        }
        if (id === 'passive') {
            return '<div class="dm-kcap"><b>+41 830 ₽</b><span>в среднем в месяц</span>' +
                '<div class="dm-rows" style="margin-top:6px">' +
                '<span class="dm-row"><em>Ближайшие 30 дней</em><b class="pos">+24 336 ₽</b></span>' +
                '<span class="dm-row"><em>За год</em><b class="pos">+501 968 ₽</b></span></div></div>';
        }
        if (id === 'conc') {
            return '<div class="dm-bars">' +
                '<span><i>SBER</i><em style="width:70%"></em><b>28,4%</b></span>' +
                '<span><i>LKOH</i><em style="width:44%"></em><b>17,9%</b></span>' +
                '<span><i>ОФЗ 26248</i><em style="width:34%"></em><b>13,8%</b></span></div>';
        }
        if (id === 'assets') {
            return '<div class="dm-rows">' +
                '<span class="dm-row"><em>SBER</em><i>100 шт</i><b>31 045 ₽</b></span>' +
                '<span class="dm-row"><em>LKOH</em><i>12 шт</i><b>84 300 ₽</b></span>' +
                '<span class="dm-row"><em>ОФЗ 26248</em><i>280 шт</i><b>162 063 ₽</b></span></div>';
        }
        if (id === 'broker') {
            return '<div class="dm-rows">' +
                '<span class="dm-row"><em>SBER</em><i>Т-Инвестиции</i><b>31 045 ₽</b></span>' +
                '<span class="dm-row"><em>LKOH</em><i>12 шт</i><b class="pos">+4 210 ₽</b></span>' +
                '<span class="dm-row"><em>ОФЗ 26248</em><i>280 шт</i><b>162 063 ₽</b></span></div>';
        }
        if (id === 'ops') {
            return '<div class="dm-rows">' +
                '<span class="dm-row"><i>13.07.2026</i><em>Покупка · SBER</em><b>31 076 ₽</b></span>' +
                '<span class="dm-row"><i>10.07.2026</i><em>Продажа · YDEX</em><b class="pos">+12 400 ₽</b></span></div>';
        }
        if (id === '__note') {
            return '<div class="dm-note"><span class="dm-note-l"></span><div>' +
                '<b>Идеи по портфелю</b><i>— докупить ОФЗ на просадке</i><i class="done">✓ ребаланс раз в квартал</i></div></div>';
        }
        if (id === 'cal') {
            return '<div class="dm-rows">' +
                '<span class="dm-row"><i>29.07</i><em>ОФЗ 26233 · купон</em><b class="pos">+8 913 ₽</b></span>' +
                '<span class="dm-row"><i>02.08</i><em>SBER · дивиденды</em><b class="pos">+23 400 ₽</b></span>' +
                '<span class="dm-row"><i>15.08</i><em>ОФЗ 26248 · купон</em><b class="pos">+11 260 ₽</b></span></div>';
        }
        if (id === 'calm') {
            // мини-месяц: та же сетка 7×N, что и у виджета, но статичными числами —
            // сразу видно, чем «месяц» отличается от списочного календаря
            var mk = '', pay = { 4: 'a', 11: 'b', 12: 'a', 19: 'm', 26: 'a' };
            for (var i = 0; i < 3; i++) mk += '<span class="dm-cm-e"></span>';
            for (var d = 1; d <= 30; d++) {
                var p = pay[d];
                mk += '<span class="dm-cm-d' + (p ? ' has p-' + p : '') + (d === 12 ? ' today' : '') + '">' + d + '</span>';
            }
            return '<div class="dm-cm"><div class="dm-cm-h"><b>Июль 2026</b><i>+44 573 ₽</i></div>' +
                '<div class="dm-cm-wds">' + PF.PFCM_WD.map(function (w) { return '<span>' + w + '</span>'; }).join('') + '</div>' +
                '<div class="dm-cm-g">' + mk + '</div></div>';
        }
        if (id === 'yield') {
            return '<div class="dm-bars">' +
                '<span><i>Основной</i><em style="width:86%"></em><b class="pos">+12,4%</b></span>' +
                '<span><i>Пенсионный</i><em style="width:54%"></em><b class="pos">+7,8%</b></span>' +
                '<span><i>Эксперименты</i><em style="width:22%;background:#f0876a"></em><b class="neg">−3,1%</b></span></div>';
        }
        if (id === 'snaps') {
            return '<div class="dm-rows">' +
                '<span class="dm-row"><i>13.07.2026</i><em>123 764 602 ₽</em><b class="pos">+2 595 417</b></span>' +
                '<span class="dm-row"><i>12.07.2026</i><em>121 169 185 ₽</em><b class="pos">+804 210</b></span></div>';
        }
        if (id === 'news') {
            return '<div class="dm-news">' +
                '<span><b>SBER</b>У участников Клуба акционеров Сбера — новые привилегии</span>' +
                '<span><b>VTBR</b>«Холдинг ВТБ Капитал Ай Би» подал ва…</span></div>';
        }
        if (id === 'fav') {
            return '<div class="dm-rows">' +
                '<span class="dm-row"><em>SBER</em><i>потенциал</i><b class="pos">+76,0%</b></span>' +
                '<span class="dm-row"><em>BSPB</em><i>потенциал</i><b class="pos">+103,4%</b></span></div>';
        }
        if (id === 'rates') {
            return '<div class="dm-chips">' +
                '<span class="dm-chip"><i>Ключевая</i><b>14,25%</b></span>' +
                '<span class="dm-chip"><i>Вклады</i><b>12,76%</b></span>' +
                '<span class="dm-chip"><i>ОФЗ 10л</i><b>13,58%</b></span></div>';
        }
        if (id === 'sum') {
            return '<div class="dm-rows">' +
                '<span class="dm-row"><i>1</i><em>Основной</em><b>84 300 512 ₽</b></span>' +
                '<span class="dm-row"><i>2</i><em>Пенсионный</em><b>39 464 090 ₽</b></span></div>';
        }
        if (id === 'plist') {
            return '<div class="dm-rows">' +
                '<span class="dm-row"><i style="color:#4c5ef7">▦</i><em>Основной</em><b>68 910 342 ₽</b><b class="pos">+0,11%</b></span>' +
                '<span class="dm-row"><i style="color:#7c3aed">▦</i><em>Долгосрочный</em><b>24 160 785 ₽</b><b class="pos">+5,43%</b></span>' +
                '<span class="dm-row"><i style="color:#d97757">▦</i><em>Спекулятивный</em><b>8 303 090 ₽</b><b class="neg">−1,47%</b></span></div>';
        }
        if (id === 'pstruct') {
            return '<div class="dm-alloc"><svg viewBox="0 0 84 84" class="dm-donut">' +
                '<circle cx="42" cy="42" r="30" fill="none" stroke="#e8edf4" stroke-width="13"/>' +
                '<g transform="rotate(-90 42 42)">' +
                '<circle cx="42" cy="42" r="30" fill="none" stroke="#4c5ef7" stroke-width="13" stroke-dasharray="128 188"/>' +
                '<circle cx="42" cy="42" r="30" fill="none" stroke="#a78bfa" stroke-width="13" stroke-dasharray="45 188" stroke-dashoffset="-128"/>' +
                '<circle cx="42" cy="42" r="30" fill="none" stroke="#f4a261" stroke-width="13" stroke-dasharray="15 188" stroke-dashoffset="-173"/>' +
                '</g></svg>' +
                '<div class="dm-leg">' +
                    '<span><i style="background:#4c5ef7"></i>Основной<b>68%</b></span>' +
                    '<span><i style="background:#a78bfa"></i>Долгосрочный<b>24%</b></span>' +
                    '<span><i style="background:#f4a261"></i>Спекулятивный<b>8%</b></span>' +
                '</div></div>';
        }
        if (id === 'psum') {
            return '<div class="dm-chips">' +
                '<span class="dm-chip"><i>Стоимость</i><b>101 374 217</b></span>' +
                '<span class="dm-chip"><i>Доходность</i><b class="pos">+1 194 762</b></span>' +
                '<span class="dm-chip"><i>Вложено</i><b>100 848 682</b></span>' +
                '<span class="dm-chip"><i>Активов</i><b>35</b></span></div>';
        }
        if (id === 'pdetail') {
            return '<div class="dm-rows">' +
                '<span class="dm-row"><em>SBER</em><i>100 шт · 12,4%</i><b>31 045 ₽</b></span>' +
                '<span class="dm-row"><em>LKOH</em><i>12 шт · 8,2%</i><b>84 300 ₽</b></span>' +
                '<span class="dm-row"><em>ОФЗ 26248</em><i>280 шт · 21,7%</i><b>162 063 ₽</b></span></div>';
        }
        if (id === 'reports') {
            return '<div class="dm-rows">' +
                '<span class="dm-row"><em>Excel · Все позиции</em><b>→</b></span>' +
                '<span class="dm-row"><em>Excel · Журнал операций</em><b>→</b></span>' +
                '<span class="dm-row"><em>Бэкап JSON</em><b>→</b></span></div>';
        }
        if (id === 'set:vis') {
            return '<div class="dm-rows">' +
                '<span class="dm-row"><em>Основной</em><b>👁</b></span>' +
                '<span class="dm-row"><em>Календарь выплат</em><b>👁</b></span></div>';
        }
        if (id === 'set:layout') {
            return '<div class="dm-rows">' +
                '<span class="dm-row"><em>Панель раскладок</em><b>→</b></span>' +
                '<span class="dm-row"><em>Сохранить текущий вид</em><b>→</b></span></div>';
        }
        // фон — единственный виджет, чьё демо показывает НАСТОЯЩИЕ заливки (.sbgpv-*),
        // а не подпись: выбирают его глазами
        if (id === 'set:bg') {
            return '<div class="dm-bgs">' + (window.siteBg ? window.siteBg.list() : []).slice(0, 6).map(function (b) {
                return '<span class="dm-bg sbgpv-' + esc(b.id) + '"></span>';
            }).join('') + '</div>';
        }
        // График свечей слота: демо рисуем эскизом, а не живым движком — карточка
        // пикера не должна тянуть 228 КБ библиотеки ради превью
        if (id.indexOf('trade:chart') === 0 || id === '__chart') {
            var bars = [
                [4, 20, 30, 1], [11, 16, 27, 0], [18, 12, 24, 0], [25, 15, 30, 1],
                [32, 10, 22, 0], [39, 6, 18, 1], [46, 9, 25, 1], [53, 14, 30, 0],
                [60, 8, 21, 1], [67, 4, 16, 1], [74, 7, 23, 0], [81, 11, 28, 1]
            ].map(function (b) {
                var x = b[0], top = b[1], bot = b[2], up = b[3];
                var col = up ? '#16a34a' : '#dc2626';
                return '<line x1="' + (x + 2.5) + '" y1="' + (top - 3) + '" x2="' + (x + 2.5) + '" y2="' + (bot + 3) + '" stroke="' + col + '" stroke-width="1"/>' +
                    '<rect x="' + x + '" y="' + top + '" width="5" height="' + (bot - top) + '" rx="1" fill="' + col + '"/>';
            }).join('');
            return '<div class="dm-cap"><svg viewBox="0 0 92 40" class="dm-line" preserveAspectRatio="none">' +
                bars + '</svg></div>';
        }
        // Позиции терминала: строка = бумага, справа прибыль знаком и цветом
        if (id === 'trade:pos') {
            return '<div class="dm-rows">' +
                '<span class="dm-row"><em>SBER</em><i>120 шт · 305,10</i><b class="pos">+1 842 ₽</b></span>' +
                '<span class="dm-row"><em>LKOH</em><i>3 шт · 7 210,0</i><b class="neg">−930 ₽</b></span>' +
                '<span class="dm-row"><i>Стоимость</i><b>58 340 ₽</b></span></div>';
        }
        // R9: карточка портфеля (id 'pf:<id>') — демо в духе «Составов», данные статичные
        if (id.indexOf('pf:') === 0) {
            return '<div class="dm-rows">' +
                '<span class="dm-row"><em>SBER</em><i>120 шт · 14,2%</i><b>36 850 ₽</b></span>' +
                '<span class="dm-row"><em>ОФЗ 26248</em><i>40 шт · 8,9%</i><b>23 152 ₽</b></span>' +
                '<span class="dm-row"><i>Доходность</i><b class="pos">+12,4%</b></span></div>';
        }
        return '<div class="dm-rows"><span class="dm-row"><em>Виджет</em></span></div>';
    }
    // ---- отрисовка секций пикера ----
    function pfl2CatsHtml() {
        var all = pfl2Visible();
        return PFL2_CATS.map(function (c) {
            var n = all.filter(function (w) { return w.cats.indexOf(c[0]) >= 0; }).length;
            if (!n) return '';
            return '<button type="button" class="pfl2-cat' + (!pfl2Q && pfl2Cat === c[0] ? ' on' : '') + '" onclick="pfl2SetCat(\'' + c[0] + '\')">' +
                '<span class="pfl2-cat-ic">' + c[2] + '</span>' +
                '<span class="pfl2-cat-n">' + c[1] + '</span><i class="pfl2-cat-c">' + n + '</i></button>';
        }).join('');
    }
    function pfl2MainHtml() {
        var list = pfl2Filtered();
        // ЗАГОЛОВОК В ДВА РАНГА (мокап overview3, экран 16, .shop-t): имя категории
        // серифом, а счёт со смыслом — тихой строкой рядом. Раньше это была одна
        // строка «Популярные виджеты» гротеском 13,5/800.
        var cat = PFL2_CATS.filter(function (c) { return c[0] === pfl2Cat; })[0] || ['', 'Виджеты', '', ''];
        var n = list.length;
        var cnt = n + ' ' + PF.plural(n, 'виджет', 'виджета', 'виджетов');
        var title = pfl2Q
            ? '<b>Найдено</b><span>' + cnt + ' по запросу «' + esc(pfl2Q) + '»</span>'
            : '<b>' + esc(cat[1]) + '</b><span>' + cnt + (cat[3] ? ' · ' + esc(cat[3]) : '') + '</span>';
        var CHECK = '<span class="pfl2-check"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>';
        var admin = pfIsAdmin();
        var cards = list.map(function (w) {
            var sel = pfl2IsSel(w.id);          // отмечен галочкой — поедет в дашборд
            var cur = pfl2Sel === w.id;         // его настройки открыты справа
            var added = pfl2IsAdded(w.id);
            var gated = !!pfWGates[w.id];
            // админ/владелец: глаз на карточке скрывает виджет из каталога у ВСЕХ пользователей
            var eye = admin ? '<button type="button" class="pfl2-gate' + (gated ? ' off' : '') + '" title="' +
                (gated ? 'Скрыт у пользователей — нажмите, чтобы вернуть' : 'Скрыть виджет у всех пользователей') + '"' +
                ' onclick="pfl2GateToggle(\'' + jsArg(w.id) + '\', event)">' + (gated ? PF.EYEOFF_SVG : PF.EYE_SVG) + '</button>' : '';
            // отмеченная карточка — живое превью: её СОБСТВЕННЫЕ настройки (тема/вид/высота/
            // период) отражаются прямо в демо, видно что добавляешь
            var o = sel ? pfl2OptsOf(w.id) : null;
            var demoCls = 'pfl2-demo' + (o ? ' dm-' + o.size +
                (o.theme === 'dark' ? ' dm-dark' : o.theme === 'glass' ? ' dm-glass' : '') : '');
            return '<div class="pfl2-card' + (sel ? ' sel' : '') + (cur ? ' cur' : '') + (gated ? ' gated' : '') +
                '" role="button" tabindex="0" aria-pressed="' + (sel ? 'true' : 'false') + '" onclick="pfl2Pick(\'' + jsArg(w.id) + '\')">' +
                '<div class="pfl2-card-h"><b>' + esc(w.name) + '</b>' + eye + (sel ? CHECK : '') + '</div>' +
                '<span class="pfl2-card-d">' + esc(w.desc) + '</span>' +
                '<div class="' + demoCls + '">' + pfl2DemoHtml(w.id, o) + '</div>' +
                (gated ? '<span class="pfl2-added pfl2-gatebdg">скрыт у всех</span>' : (added ? '<span class="pfl2-added">на дашборде</span>' : '')) +
            '</div>';
        }).join('');
        return '<div class="pfl2-main-t">' + title + '</div>' +
            (list.length ? '<div class="pfl2-grid">' + cards + '</div>'
                : '<div class="pfl2-none">Ничего не нашлось — попробуйте другой запрос.</div>');
    }
    function pfl2SetHtml() {
        var w = pfl2ById(pfl2Sel);
        if (!w) return '<div class="pfl2-set-t">Настройки виджета</div><div class="pfl2-none">Выберите виджет слева.</div>';
        var o = pfl2OptsOf(pfl2Sel);
        function seg(key, opts) {
            return '<div class="pfl2-seg">' + opts.map(function (x) {
                return '<button type="button" class="pfl2-seg-b' + (o[key] === x[0] ? ' on' : '') + '" onclick="pfl2SetOpt(\'' + key + '\',\'' + x[0] + '\')">' + x[1] + '</button>';
            }).join('') + '</div>';
        }
        var periodSel = '<label class="pfl2-lbl">Период</label>' +
            '<select class="pfl2-select" onchange="pfl2SetOpt(\'period\', this.value)">' +
                [['7', '7 дней'], ['30', '30 дней'], ['90', '3 месяца'], ['365', 'Год'], ['all', 'Всё время']].map(function (x) {
                    return '<option value="' + x[0] + '"' + (o.period === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
                }).join('') +
            '</select>';
        var curSel = '<label class="pfl2-lbl">Валюта</label>' +
            '<select class="pfl2-select" disabled title="Пока только рубль"><option>₽ Рубль</option></select>';
        var viewSeg = '<label class="pfl2-lbl">Вид графика</label>' + seg('view', [['line', PFD_ICO_CAP], ['bars', PFD_ICO_KPI]]);
        // «ЧТО ПОКАЗАТЬ НА ПОЛОТНЕ» (мокап overview3, экран 16, п. 5) — ровно те
        // фишки, что живут на графике: пик и дно, полоса выплат, вторая кривая.
        // Строки-тумблеры, а не селекты: у каждой два состояния и они независимы.
        // Настройки общие для графика капитала (он на полотне один), поэтому
        // тумблер сразу правит и уже стоящий виджет — это видно тут же.
        var canvasRows = '';
        if (w.chart) {
            var bench = PF.pfdCapBench ? PF.pfdCapBench() : 'IMOEX';
            canvasRows = '<label class="pfl2-lbl">Что показать на полотне</label>' +
                [['peak', 'Пик и дно', !!(PF.pfdCapShow && PF.pfdCapShow('peak'))],
                 ['pay', 'Выплаты', !!(PF.pfdCapShow && PF.pfdCapShow('pay'))],
                 ['cmp', 'Бенчмарк ' + bench, !!PF.pfdCapCmp]].map(function (r) {
                    return '<button type="button" class="pfl2-tgl' + (r[2] ? ' on' : '') +
                        '" onclick="pfl2CanvasToggle(\'' + r[0] + '\')">' + esc(r[1]) +
                        '<span>' + (r[2] ? '✓' : '—') + '</span></button>';
                }).join('');
        }
        // «Составы портфелей» при 2+ портфелях СПРАШИВАЮТ, чей состав показывать
        // (просьба 2026-07-30): раньше виджет молча добавлял таблицы всех сразу.
        // Выбор хранится в PF.dashCfg.pdPf (см. pfl2Add) — как allocPf у «Распределения»
        var pfSel = '';
        if (w.id === 'pdetail' && visibleItems().length > 1) {
            var curPf = o.pf || 'all';
            pfSel = '<label class="pfl2-lbl">Портфель</label>' +
                '<select class="pfl2-select" onchange="pfl2SetOpt(\'pf\', this.value)">' +
                    '<option value="all"' + (curPf === 'all' ? ' selected' : '') + '>Все портфели</option>' +
                    visibleItems().map(function (p) {
                        return '<option value="' + esc(p.id) + '"' + (curPf === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>';
                    }).join('') +
                '</select>';
        }
        // Выбора темы нет: все виджеты — «стекло» (полупрозрачная поверхность с диагональным
        // бликом, как у плиток тепловой карты в «Рынке»), см. pfl2DefOpts
        var sizeSeg ='<label class="pfl2-lbl">Высота виджета</label>' + seg('size', [['s', 'S'], ['m', 'M'], ['l', 'L']]);
        // подпись, что настройки — этого виджета: в пачке выбранных их несколько,
        // и «Высота» без имени читалась бы как общая для всех
        // порядок разделов — как в мокапе: период, вид, что на полотне, размер,
        // валюта. Валюта внизу не случайно: она пока одна и спорить в ней не о чем
        return '<div class="pfl2-set-t">Настройки · ' + esc(w.name) + '</div>' +
            (w.chart ? periodSel + viewSeg + canvasRows : '') +
            pfSel +
            sizeSeg +
            (w.chart ? curSel : '') +
            '<div class="pfl2-set-hint">Настройки — у каждого виджета свои. Размеры и место всегда можно поменять позже — просто перетащите виджет или потяните за кромку.</div>';
    }
    function pfl2SizeLabel(id) { var s = pfl2OptsOf(id).size; return s === 's' ? 'компактный' : s === 'l' ? 'большой' : 'средний'; }
    function pfl2FootHtml() {
        var n = pfl2SelIds.length;
        // список выбранных именами: видно всю пачку до нажатия «Добавить»
        var names = pfl2SelIds.map(function (id) {
            var w = pfl2ById(id);
            return w ? w.name : id;
        });
        // ОДНА СТРОКА (мокап overview3, экран 16, .shop-f .cnt): «Выбран 1 виджет ·
        // График капитала, средний» — тихий текст, жирным только число. Раньше это
        // были два ранга (заголовок 13/800 + подпись), и подвал спорил с кнопкой.
        var sel = !n ? 'Ничего не выбрано <i>· отметьте карточки в списке, можно сразу несколько</i>'
            : n === 1 ? 'Выбран <b>1 виджет</b> · ' + esc(names[0]) + ', ' + pfl2SizeLabel(pfl2SelIds[0])
            : 'Выбрано <b>' + n + ' ' + PF.plural(n, 'виджет', 'виджета', 'виджетов') + '</b> · ' + esc(names.join(', '));
        // Кнопка называет МЕСТО, куда всё поедет, а не действие вообще: у пикера
        // одна кнопка, и вопрос у человека ровно один — «куда добавится?»
        var btnLbl = 'Добавить на «' + esc(pfxTabLabel(PF.dashTab)) + '»';
        return '<div class="pfl2-sel">' + sel + '</div>' +
            '<div class="pfl2-foot-r">' +
                (n ? '<button type="button" class="pfl-btn ghost" onclick="pfl2ClearSel()">Снять выбор</button>' : '') +
                '<button type="button" class="pfl-btn ghost" onclick="pfLayoutClose()">Отмена</button>' +
                '<button type="button" class="pfl-btn primary pfl2-addbtn"' + (n ? '' : ' disabled') +
                    ' onclick="pfl2Add()">' + PFD_PLUS_SVG + '<span>' + btnLbl + '</span></button>' +
            '</div>';
    }
    function pfl2Paint(parts) {
        (parts || ['cats', 'main', 'set', 'foot']).forEach(function (p) {
            var el = dq(p === 'cats' ? 'pfl2Cats' : p === 'main' ? 'pfl2Main' : p === 'set' ? 'pfl2Set' : 'pfl2Foot');
            if (!el) return;
            el.innerHTML = p === 'cats' ? pfl2CatsHtml() : p === 'main' ? pfl2MainHtml() : p === 'set' ? pfl2SetHtml() : pfl2FootHtml();
        });
    }
    window.pfl2SetCat = function (k) { pfl2Cat = k; pfl2Q = ''; var i = dq('pfl2Qinp'); if (i) i.value = ''; pfl2Paint(['cats', 'main']); };
    window.pfl2Search = function (v) { pfl2Q = String(v || '').trim().toLowerCase(); pfl2Paint(['cats', 'main']); };
    // клик по карточке ПЕРЕКЛЮЧАЕТ её участие в выборе (можно набрать пачку). Настройки
    // справа показываем у последнего отмеченного; сняли последний — панель пустеет.
    window.pfl2Pick = function (id) {
        var i = pfl2SelIds.indexOf(id);
        if (i >= 0) {
            pfl2SelIds.splice(i, 1);
            if (pfl2Sel === id) pfl2Sel = pfl2SelIds.length ? pfl2SelIds[pfl2SelIds.length - 1] : null;
        } else {
            pfl2SelIds.push(id);
            pfl2Sel = id;
        }
        pfl2KeepScroll(function () { pfl2Paint(['main', 'set', 'foot']); });
    };
    window.pfl2ClearSel = function () {
        pfl2SelIds = []; pfl2Sel = null;
        pfl2KeepScroll(function () { pfl2Paint(['main', 'set', 'foot']); });
    };
    // innerHTML-своп списка сбрасывает его прокрутку — вокруг любой перерисовки
    // центральной колонки позицию запоминаем и возвращаем
    function pfl2KeepScroll(fn) {
        var main = dq('pfl2Main'), st = main ? main.scrollTop : 0;
        fn();
        main = dq('pfl2Main'); if (main) main.scrollTop = st;
    }
    // Тумблеры «Что показать на полотне» правят настройки САМОГО графика (они у
    // него на дашборде одни), а не заготовку в pfl2OptMap — поэтому уходят в
    // модуль виджетов, а обратно нам нужна только перерисовка колонки настроек.
    window.pfl2CanvasToggle = function (k) {
        if (k === 'cmp') {
            if (window.pfdCapCmpPick) pfdCapCmpPick(PF.pfdCapCmp ? '' : (PF.pfdCapBench ? PF.pfdCapBench() : 'IMOEX'));
        } else if (window.pfdCapShowToggle) {
            pfdCapShowToggle(k);
        }
        pfl2Paint(['set']);
    };
    window.pfl2SetOpt = function (k, v) {
        if (!pfl2Sel) return;
        pfl2OptsOf(pfl2Sel)[k] = v;
        // настройки видны СРАЗУ: демо выбранной карточки перерисовывается с новыми
        // опциями (тема/высота/вид/период). Скролл списка сохраняем — innerHTML-своп
        // среди прочего сбрасывает позицию.
        pfl2KeepScroll(function () { pfl2Paint(['main', 'set', 'foot']); });
    };
    // Добавляем ВСЮ отмеченную пачку за один раз: один снимок для Cmd+Z, одна запись
    // конфига и один ре-рендер на всех (иначе N виджетов = N перерисовок дашборда и
    // N всплывашек). Уже показанные виджеты пропускаем и говорим об этом в итоге.
    window.pfl2Add = function () {
        if (!pfl2SelIds.length) { toast('Сначала выберите виджет', true); return; }
        var defOn = PF.dashTab === 'overview' ? { fav: 1, cal: 1, rates: 1, trades: 1, sum: 1 } : {};
        // те же МЯГКИЕ пресеты, что в поповере настроек: S — потолок, L — пол
        var hMap = { s: PFD_H_S, l: PFD_H_L }, mMap = { s: 'max', l: 'min' };
        PF.dashCfg.hm = PF.dashCfg.hm || {};
        // added — «обычные» виджеты, extra — плодящие (заметка/слот/график): их id
        // рождаются внутри своих функций, но подкрутка нужна к ним ровно так же
        var added = [], extra = [], skipped = 0, notes = 0;
        pfdPushUndo();
        pfl2SelIds.forEach(function (id) {
            if (id === '__note') { var nid = pfdAddNote(true); if (nid) extra.push(nid); notes++; return; }
            // «Ещё одна бумага» заводит ПАРУ блоков нового слота — своим путём
            // (ему нужен свободный номер и место рядом с прошлым стаканом)
            if (id === '__trade') { if (window.pftAddSlot && window.pftAddSlot(true)) notes++; return; }
            // «Ещё один график» — тоже плодящий: заводит блок со следующим свободным номером
            if (id === '__chart') { if (window.pfcAddChart && window.pfcAddChart(true)) notes++; return; }
            var o = pfl2OptsOf(id);
            // «График капитала» — одно имя каталога на два блока-дизайна (линия/столбцы)
            var real = (id === 'cap' && o.view === 'bars') ? 'cap2' : id;
            // «Составы портфелей»: выбранный в пикере портфель — в конфиг вкладки
            // (применяем и если виджет уже на дашборде: выбор пользователя свежее)
            if (real === 'pdetail' && o.pf) PF.dashCfg.pdPf = o.pf;
            var m = PF.dashCfg.hidden || {};
            var shownAlready = defOn[real] ? !m[real] : m[real] === 0;
            if (shownAlready) { skipped++; return; }
            PF.dashCfg.hidden[real] = 0;
            // «Панель управления» — всегда верхней полосой во всю ширину
            if (real === 'panel') {
                PF.dashCfg.order = (PF.dashCfg.order || []).filter(function (x) { return x !== 'panel'; });
                PF.dashCfg.order.unshift('panel');
                PF.dashCfg.span = PF.dashCfg.span || {}; PF.dashCfg.span.panel = 12;
                PF.dashCfg.col = PF.dashCfg.col || {}; PF.dashCfg.col.panel = 1;
            }
            if (o.size !== 'm') { PF.dashCfg.h[real] = hMap[o.size]; PF.dashCfg.hm[real] = mMap[o.size]; }
            else { delete PF.dashCfg.h[real]; delete PF.dashCfg.hm[real]; }
            if (o.theme === 'dark' || o.theme === 'glass') PF.dashCfg.thm[real] = o.theme; else delete PF.dashCfg.thm[real];
            if (real === 'cap' || real === 'cap2') PF.pfdCapRange = o.period || 'all';
            added.push(real);
        });
        saveDashCfg();
        pfl2SelIds = []; pfl2Sel = null;
        var n = added.length + notes;
        // Добавили — пикер закрывается САМ (2026-07-29): карточка занимает верх сетки
        // и закрывала собой ровно то, что только что положили. pfLayoutClose сам
        // перерисовывает сетку, поэтому отдельный pfdRerender не нужен.
        if (n) window.pfLayoutClose(); else pfdRerender();
        if (!n) toast(skipped === 1 ? 'Виджет уже на дашборде' : 'Все выбранные виджеты уже на дашборде');
        else {
            // подкручиваем к ЛЮБОМУ добавлению — и к одиночному, и к пачке: раньше
            // пачка молча ложилась где-то ниже, и её приходилось искать глазами
            pfdScrollToBlocks(added.concat(extra));
            toast(n === 1 ? 'Блок добавлен на дашборд'
                : 'Добавлено ' + n + ' ' + PF.plural(n, 'виджет', 'виджета', 'виджетов') +
                  (skipped ? ' · ' + skipped + ' уже ' + PF.plural(skipped, 'был', 'было', 'было') + ' на дашборде' : ''));
        }
    };

    // ====================================================================
    //  R8 — ПАНЕЛЬ «РАСКЛАДКИ» (pfl3): управление раскладками подвкладки.
    //  Живёт там же, где пикер виджетов (над сеткой), и в том же стиле:
    //  слева список вариантов с SVG-эскизами (базовая | своя сохранённая |
    //  общие пресеты), справа крупное превью выбранного с действиями.
    //  Пользователь: посмотреть и применить, сохранить свой вид.
    //  Админ/владелец: обновить пресет из текущей раскладки, переименовать,
    //  скрыть у пользователей (гейт hid), удалить, назначить базовую.
    // ====================================================================
    PF.pfl3Open = false;
    var pfl3Sel = 'base';
    // иконка панели живёт в остатке цепочки — читаем ЛЕНИВО в момент рендера,
    // на eval этого файла PF.PFP_SLIDERS_SVG ещё не экспортирован
    function PFL3_IC() { return PF.PFP_SLIDERS_SVG; }
    window.pfLayoutsToggle = function (ev) {
        if (ev) ev.stopPropagation();
        if (PF.pfl3Open) { window.pfLayoutsClose(); return; }
        try { if (window.matchMedia('(max-width: 1023px)').matches) { toast('Управление раскладками доступно на широком экране', true); return; } } catch (e) {}
        if (!PF.store.items.length) { toast('Сначала добавьте портфель — пока нечего расставлять', true); return; }
        if (PF.dashEdit) PF.dashEdit = false;         // пикер и панель раскладок не живут вместе
        if (!PF.dashCfg.on) { PF.dashCfg.on = true; saveDashCfg(); }
        PF.pfl3Open = true;
        pfl3Sel = 'base';
        PF.closeImpMenus();
        pfPresetsFetch(true);   // свежие пресеты и базовые к открытию
        pfdRerender();
        updateLayoutBtn();
        pflScrollToPanel('pfl3Panel');   // та же посадка оверлеем — та же прокрутка
    };
    window.pfLayoutsClose = function () {
        if (!PF.pfl3Open) return;
        PF.pfl3Open = false;
        pfdRerender();
        updateLayoutBtn();
    };
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || !PF.pfl3Open) return;
        window.pfLayoutsClose();
        e.stopImmediatePropagation();
    });
    // варианты раскладок текущей подвкладки — единый список для строк и превью
    function pfl3Options() {
        var act = pfLayoutActive();
        var hasBase = !!pfBaseFor();
        var opts = [{
            key: 'base', kind: 'base',
            name: hasBase ? 'Базовая' : 'Стандартная',
            sub: hasBase ? 'задана администратором' : 'системный вид по умолчанию',
            snap: pfBaseSnapNow(), portable: false, active: act.k === 'base'
        }];
        // Новый «Обзор» (portfolios-overview.js). Отдельной строкой он нужен там, где
        // базовую задал администратор: тогда «Базовая» ведёт на его вид, не на этот.
        if (PF.dashTab === 'overview') {
            var sys = pfdSysSnap(), sig = pfStructSig(PF.dashCfg);
            if (hasBase) opts.push({
                key: 'new', kind: 'new', name: 'Новый «Обзор»', sub: 'график, состав и избранное вместе',
                snap: sys, portable: false, active: pfStructSig(sys) === sig
            });
            var prev = PF.pfdPrevLook();
            if (prev) opts.push({
                key: 'prev', kind: 'prev', name: 'Прежняя раскладка', sub: 'какой страница была до нового «Обзора»',
                snap: prev, portable: false, active: pfStructSig(prev) === sig
            });
        }
        if (PF.dashCfg.saved) opts.push({
            key: 'saved', kind: 'saved', name: 'Ваша сохранённая', sub: 'личная контрольная точка',
            snap: PF.dashCfg.saved, portable: false, active: act.k === 'saved'
        });
        pfPresetsVisible().forEach(function (p) {
            opts.push({
                key: 'pre:' + p.id, kind: 'preset', preset: p,
                name: p.name || 'Пресет', sub: p.hid ? 'скрыт у пользователей' : 'общий пресет',
                snap: p.snap, portable: true, active: act.k === 'preset' && act.id === p.id
            });
        });
        return opts;
    }
    function pfl3OptByKey(key) {
        var opts = pfl3Options();
        for (var i = 0; i < opts.length; i++) if (opts[i].key === key) return opts[i];
        return opts[0];
    }
    function pfl3ThumbHtml(o) {
        var svg = '';
        try { svg = pfPresetThumbSvg(o.portable ? o.snap : pfPresetTemplate(o.snap)); } catch (e) {}
        return svg || '<span class="pfl-opt-nothumb">' + PF.PFDGRID_SVG + '</span>';
    }
    function pfl3ListHtml() {
        var opts = pfl3Options();
        if (!opts.some(function (o) { return o.key === pfl3Sel; })) pfl3Sel = 'base';
        return opts.map(function (o) {
            return '<div class="pfl3-row' + (pfl3Sel === o.key ? ' on' : '') + (o.preset && o.preset.hid ? ' gated' : '') + '"' +
                ' role="button" tabindex="0" onclick="pfl3Pick(\'' + jsArg(o.key) + '\')">' +
                '<span class="pfl3-thumb">' + pfl3ThumbHtml(o) + '</span>' +
                '<span class="pfl3-cap"><b>' + esc(o.name) + '</b><i>' + esc(o.sub) + '</i></span>' +
                (o.active ? '<span class="pfl3-now">' + PF.CHECK_SVG + '<span>сейчас</span></span>' : '') +
            '</div>';
        }).join('');
    }
    // действие «применить» выбранного варианта — одно на превью и на подвал
    function pfl3ApplyCall(o) {
        return o.kind === 'base' ? 'pfLayoutReset()'
            : o.kind === 'new' ? 'pfdNewLook()'
            : o.kind === 'prev' ? 'pfdOldLook()'
            : o.kind === 'saved' ? 'pfLayoutRestoreSaved()'
            : 'pfApplyPreset(\'' + jsArg(o.preset.id) + '\')';
    }
    function pfl3PvHtml() {
        var o = pfl3OptByKey(pfl3Sel);
        if (!o) return '';
        var admin = pfIsAdmin();
        var meta = '';
        if (o.kind === 'preset' && o.preset.at) {
            try { meta = 'обновлён ' + new Date(o.preset.at).toLocaleDateString('ru-RU'); } catch (e) {}
        }
        // админ-действия: у пресета — полный набор, у базовой — назначение/сброс
        var adm = '';
        if (admin && o.kind === 'preset') {
            var pid = jsArg(o.preset.id);
            adm = '<div class="pfl3-adm">' +
                '<button type="button" class="pfl3-abtn" onclick="pfPresetUpdate(\'' + pid + '\', event)" title="Заменить содержимое пресета текущей раскладкой подвкладки">' + PF.UNDO_SVG + '<span>Обновить из текущей</span></button>' +
                '<button type="button" class="pfl3-abtn" onclick="pfPresetRename(\'' + pid + '\', event)" title="Переименовать пресет">' + PFL3_PENCIL_SVG + '<span>Переименовать</span></button>' +
                '<button type="button" class="pfl3-abtn' + (o.preset.hid ? ' off' : '') + '" onclick="pfPresetGate(\'' + pid + '\', event)" title="' + (o.preset.hid ? 'Пресет скрыт у пользователей — нажмите, чтобы вернуть' : 'Скрыть пресет у всех пользователей') + '">' + (o.preset.hid ? PF.EYEOFF_SVG : PF.EYE_SVG) + '<span>' + (o.preset.hid ? 'Скрыт у всех' : 'Виден всем') + '</span></button>' +
                '<button type="button" class="pfl3-abtn danger" onclick="pfDeletePreset(\'' + pid + '\', event)" title="Удалить пресет у всех">' + PF.NOTE_TRASH_SVG + '<span>Удалить</span></button>' +
            '</div>';
        } else if (admin && o.kind === 'base') {
            adm = '<div class="pfl3-adm">' +
                '<button type="button" class="pfl3-abtn" onclick="pfSetBasePreset()" title="Сделать текущую раскладку базовой для всех пользователей">' + PF.CHECK_SVG + '<span>Назначить текущую базовой</span></button>' +
                (pfBaseFor() ? '<button type="button" class="pfl3-abtn" onclick="pfResetBasePreset()" title="Сбросить базовую к системной">' + PF.UNDO_SVG + '<span>Сбросить к системной</span></button>' : '') +
            '</div>';
        }
        // «Применить» и подпись варианта переехали в ПОДВАЛ панели — ровно туда же, где у
        // пикера «Выбрано …» и «Добавить виджет» (см. pfl3FootHtml). Здесь остаётся схема,
        // строка «обновлён …» (её в подвале нет) и админ-действия над пресетом.
        return '<div class="pfl3-stage">' + pfl3ThumbHtml(o) + '</div>' +
            (meta ? '<div class="pfl3-meta">' + esc(meta) + '</div>' : '') + adm;
    }
    // Подвал — калька подвала пикера «Добавить виджет» (.pfl2-foot): слева подпись, что
    // выбрано, справа кнопки, и главная — «Применить» — крайняя справа, тем же primary.
    function pfl3FootHtml() {
        var o = pfl3OptByKey(pfl3Sel);
        var saved = pfdLayoutSaved();
        var admin = pfIsAdmin();
        var title = o ? esc(o.name) : 'Раскладка не выбрана';
        var sub = o ? esc(o.sub) : 'выберите вариант слева';
        return '<div class="pfl-foot pfl2-foot pfl3-foot" id="pfl3Foot">' +
            '<div class="pfl2-sel"><b>' + title + '</b><span>' + sub + '</span></div>' +
            '<div class="pfl2-foot-r">' +
                '<button type="button" class="pfl-btn ghost pfl3-clearbtn" onclick="pfLayoutClearAsk()" title="Убрать все виджеты — останутся только карточки портфелей">' + PF.NOTE_TRASH_SVG + '<span>Очистить</span></button>' +
                '<button type="button" class="pfl-btn ghost' + (saved ? ' done' : '') + '" onclick="pfLayoutSave()" title="' + (saved ? 'Текущий вид уже сохранён' : 'Закрепить текущую раскладку за собой') + '">' + PF.CHECK_SVG + '<span>' + (saved ? 'Сохранено' : 'Сохранить текущий вид') + '</span></button>' +
                (admin ? '<button type="button" class="pfl-btn ghost" onclick="pfSaveAsPreset()" title="Сделать текущую раскладку общим пресетом подвкладки">' + PFD_PLUS_SVG + '<span>Новый пресет</span></button>' : '') +
                '<button type="button" class="pfl-btn ghost" onclick="pfLayoutsClose()">Отмена</button>' +
                // «Применена» — то же успокоенное зелёное состояние, что «Сохранено»
                // (.pfl-btn.primary.done); .pfl2-addbtn не вешаем — его градиент !important
                // перебил бы зелёный фон
                (o && o.active
                    ? '<span class="pfl-btn primary done pfl3-applied">' + PF.CHECK_SVG + '<span>Применена</span></span>'
                    : '<button type="button" class="pfl-btn primary pfl2-addbtn"' + (o ? '' : ' disabled') +
                        ' onclick="' + (o ? pfl3ApplyCall(o) : '') + '">' + PF.CHECK_SVG + '<span>Применить</span></button>') +
            '</div>' +
        '</div>';
    }
    function pfl3PanelHtml() {
        return '<div class="pfl-panel pfl3" id="pfl3Panel">' +
            '<div class="pfl-head">' +
                '<div class="pfl-head-t">' +
                    '<span class="pfl-head-ic">' + PFL3_IC() + '</span>' +
                    '<div class="pfl-head-tx"><b>Раскладки · ' + esc(pfxTabLabel(PF.dashTab)) + '</b>' +
                        '<span>Выберите вариант слева — справа появится схема и действия</span></div>' +
                '</div>' +
                '<button type="button" class="pfl-x" onclick="pfLayoutsClose()" aria-label="Закрыть">' + PF.XMARK_SVG + '</button>' +
            '</div>' +
            '<div class="pfl3-body">' +
                '<div class="pfl3-list" id="pfl3List">' + pfl3ListHtml() + '</div>' +
                '<div class="pfl3-pv" id="pfl3Pv">' + pfl3PvHtml() + '</div>' +
            '</div>' +
            pfl3FootHtml() +
        '</div>';
    }
    window.pfl3Pick = function (key) {
        if (pfl3Sel === key) return;
        pfl3Sel = key;
        pfl3Repaint();
    };
    // точечная перерисовка панели (без полного ре-рендера страницы) — после выбора
    // строки, прихода пресетов из облака, переименования/гейта
    function pfl3Repaint() {
        if (!PF.pfl3Open) return;
        var list = dq('pfl3List'), pv = dq('pfl3Pv'), foot = dq('pfl3Foot');
        if (list) list.innerHTML = pfl3ListHtml();
        if (pv) pv.innerHTML = pfl3PvHtml();
        if (foot) foot.outerHTML = pfl3FootHtml();
    }
    // ---- админ-действия над пресетами (обновить/переименовать/гейт) ----
    // ВНИМАНИЕ: имя своё (не PENCIL_SVG) — та переменная уже занята карандашом-подсказкой
    // у имени портфеля (.pfm-name-ic, размер задаёт КЛАСС). Одноимённый var в этом же
    // скоупе перетирал её, и карандаш в настройках раздувался во всю карточку.
    var PFL3_PENCIL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/><path d="m15 5 4 4"/></svg>';
    function pfPresetById(id) { return pfPresetList.filter(function (x) { return x.id === id; })[0] || null; }
    window.pfPresetUpdate = function (id, ev) {
        if (ev) ev.stopPropagation();
        if (!pfIsAdmin()) return;
        var p = pfPresetById(id); if (!p) return;
        PF.pfConfirm({ title: 'Обновить пресет?', text: 'Текущая раскладка подвкладки «' + esc(pfxTabLabel(PF.dashTab)) + '» заменит содержимое пресета «' + esc(p.name || 'Пресет') + '» у всех пользователей.', ok: 'Обновить' }, function () {
            PF.pfdFlushNotes();
            p.snap = pfPresetTemplate(pfdSavedSnap());
            p.at = Date.now();
            pfPresetsPersist('Пресет «' + (p.name || 'Пресет') + '» обновлён из текущей раскладки');
        });
    };
    window.pfPresetRename = function (id, ev) {
        if (ev) ev.stopPropagation();
        if (!pfIsAdmin()) return;
        var p = pfPresetById(id); if (!p) return;
        pfPresetNameModal(p.name || '', function (name) {
            p.name = name.slice(0, 40) || 'Пресет';
            pfPresetsPersist('Пресет переименован');
        });
    };
    window.pfPresetGate = function (id, ev) {
        if (ev) ev.stopPropagation();
        if (!pfIsAdmin()) return;
        var p = pfPresetById(id); if (!p) return;
        if (p.hid) delete p.hid; else p.hid = 1;
        pfPresetsPersist(p.hid ? 'Пресет скрыт у пользователей' : 'Пресет снова виден всем');
    };
    // карточка-виджет «Раскладки» (подвкладка «Настройки»): вход в панель + быстрый сейв
    function pfwLayoutCardHtml() {
        function item(ic, t, sub, oc) {
            return '<button class="pf-impitem" onclick="' + oc + '">' +
                '<span class="pf-impico">' + ic + '</span>' +
                '<span class="pf-impbody"><b>' + t + '</b><i>' + sub + '</i></span>' +
                '<span class="pf-impgo">' + PF.CHEV_SVG + '</span></button>';
        }
        var body = '<div class="pfx-setlist">' +
            item(PFL3_IC(), 'Панель раскладок', 'пресеты, базовая и ваша сохранённая — у каждой подвкладки своя', 'pfLayoutsToggle(event)') +
            item(PF.CHECK_SVG, 'Сохранить текущий вид', 'закрепить раскладку этой подвкладки за собой', 'pfLayoutSave()') +
            item(PF.NOTE_TRASH_SVG, 'Очистить подвкладку', 'убрать все виджеты — останутся только портфели', 'pfLayoutClearAsk()') +
        '</div>';
        return '<div class="dash2-card pf-card2 pfx-setcard">' +
            PF.pfCardHead('', 'Раскладки', 'управление видом подвкладок', null) + body + '</div>';
    }


    // ==================================================================
    //  ИНТЕРФЕЙС КОНСТРУКТОРА (window.PF)
    // ==================================================================
    // Мутабельное состояние конструктора объявлено выше свойствами PF
    // (dashCfg, dashEdit, dashTab, pfdWantRender, pfl3Open, pfdCfgFor,
    // pfdCapRange, pfxTab) — алиасы на него запрещены.
    PF.dashCfgFor = dashCfgFor; PF.pfLayoutCfgPopHtml = pfLayoutCfgPopHtml; PF.pfPresetsFetch = pfPresetsFetch; PF.pfWGatesFetch = pfWGatesFetch;
    PF.pfdActive = pfdActive; PF.pfdBodyHtml = pfdBodyHtml; PF.pfdBusy = pfdBusy; PF.pfdCfgRemountSoon = pfdCfgRemountSoon;
    PF.pfdInChromeHtml = pfdInChromeHtml; PF.pfdLive = pfdLive; PF.pfdNormNote = pfdNormNote; PF.pfdPushUndo = pfdPushUndo;
    PF.pfdQuiet = pfdQuiet; PF.pfdRepackSoon = pfdRepackSoon; PF.pfdRerender = pfdRerender; PF.pfdSchedulePack = pfdSchedulePack;
    PF.pfdScrollToBlock = pfdScrollToBlock; PF.pfdStandardCfg = pfdStandardCfg; PF.pflInitPreview = pflInitPreview; PF.pfxEffTab = pfxEffTab;
    PF.pfxIsPfTab = pfxIsPfTab; PF.pfxSyncCfg = pfxSyncCfg; PF.saveDashCfg = saveDashCfg; PF.updateLayoutBtn = updateLayoutBtn;
    PF.DASH_KEY = DASH_KEY; PF.DASH_TABS_KEY = DASH_TABS_KEY; PF.PFDCFG_GEAR_SVG = PFDCFG_GEAR_SVG; PF.PFD_NOTE_COLORS = PFD_NOTE_COLORS;
    PF.PFD_PLUS_SVG = PFD_PLUS_SVG; PF.pfTabCfgs = pfTabCfgs; PF.pfTabsStore = pfTabsStore;
    // экраны «Торговли» (полосу рисует js/portfolios-screens.js)
    PF.pfxIsTradeTab = pfxIsTradeTab; PF.pfxTradeNo = pfxTradeNo; PF.pfxTradeTabs = pfxTradeTabs;
    PF.pfxTradeBaseHide = pfxTradeBaseHide;
    PF.pfxTradeName = pfxTradeName; PF.pfxTradeAlive = pfxTradeAlive; PF.pfxDropTabCfg = pfxDropTabCfg;
    PF.pfxTabSeed = pfxTabSeed; PF.normTabCfg = normTabCfg;
})();
