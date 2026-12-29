// =============================================
// CLOUDFLARE WORKER — API-эндпоинты поверх статики
// =============================================
// Помимо раздачи public/ (ASSETS-биндинг), обслуживает POST
// /api/telegram-auth: проверяет подпись Telegram (виджет входа
// или Telegram WebApp initData) секретным токеном бота и заводит
// / логинит соответствующего пользователя в Supabase через
// service_role-ключ (оба секрета живут только тут, на сервере —
// см. TELEGRAM_SETUP.md). Рядом — вход через Яндекс ID (/api/yandex/*,
// см. OAUTH_SETUP.md). Google сюда не заходит: его умеет сам Supabase.
//
// Пути /api/* обязаны попадать в воркер РАНЬШЕ статики (run_worker_first в
// wrangler.jsonc): /api/yandex/start браузер открывает обычным переходом, а на
// переход без файла раздача статики сразу отвечает index.html, минуя воркер.

const TG_EMAIL_DOMAIN = 'telegram.mstelegram.local';
// Окно годности подписи: чем короче, тем меньше времени у перехваченного
// payload на повторный вход (replay). Виджет отдаёт свежий auth_date на
// каждый клик — хватает 15 минут; initData WebApp создаётся при открытии
// мини-аппа и живёт всю сессию — даём час.
const MAX_WIDGET_AGE_SEC = 900;
const MAX_WEBAPP_AGE_SEC = 3600;

const enc = new TextEncoder();

function bufToHex(bytes) {
    return Array.prototype.map.call(bytes, function (b) {
        return b.toString(16).padStart(2, '0');
    }).join('');
}

// Сравнение за постоянное время — обычный !== отвечает быстрее на раннем
// расхождении и потенциально утекает информацию о верном префиксе HMAC.
function safeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

async function sha256(bytes) {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

async function hmacSha256(keyBytes, msgBytes) {
    const key = await crypto.subtle.importKey(
        'raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
    );
    return new Uint8Array(await crypto.subtle.sign('HMAC', key, msgBytes));
}

// Проверка данных виджета/попапа входа (Telegram.Login.auth)
// https://core.telegram.org/widgets/login#checking-authorization
async function verifyWidgetAuth(user, botToken) {
    if (!user || !user.hash || !user.id) return false;
    var hash = user.hash;
    var checkString = Object.keys(user)
        .filter(function (k) { return k !== 'hash' && user[k] !== undefined && user[k] !== null; })
        .sort()
        .map(function (k) { return k + '=' + user[k]; })
        .join('\n');

    var secretKey = await sha256(enc.encode(botToken));
    var computed = bufToHex(await hmacSha256(secretKey, enc.encode(checkString)));
    if (!safeEqual(computed, String(hash))) return false;

    var authDate = Number(user.auth_date) || 0;
    if (Date.now() / 1000 - authDate > MAX_WIDGET_AGE_SEC) return false;
    return true;
}

// Проверка Telegram.WebApp.initData
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
async function verifyWebAppInitData(initData, botToken) {
    var params = new URLSearchParams(initData);
    var hash = params.get('hash');
    if (!hash) return null;
    params.delete('hash');

    var pairs = [];
    params.forEach(function (v, k) { pairs.push(k + '=' + v); });
    pairs.sort();
    var checkString = pairs.join('\n');

    var secretKey = await hmacSha256(enc.encode('WebAppData'), enc.encode(botToken));
    var computed = bufToHex(await hmacSha256(secretKey, enc.encode(checkString)));
    if (!safeEqual(computed, String(hash))) return null;

    var authDate = Number(params.get('auth_date')) || 0;
    if (Date.now() / 1000 - authDate > MAX_WEBAPP_AGE_SEC) return null;

    var userJson = params.get('user');
    return userJson ? JSON.parse(userJson) : null;
}

function svcHeaders(env) {
    return {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json'
    };
}

// =============================================
// КТО ЕСТЬ КТО
// =============================================
// profiles человек правит из браузера, поэтому строка профиля отвечает только
// на вопрос «чей это telegram_id / yandex_id» (эти две колонки браузеру закрыты,
// см. guard_profile_update в schema.sql). Почту, на которую выписывается вход,
// берём ТОЛЬКО из auth.users: впиши человек в свой профиль чужую почту, вход по
// ней открыл бы ему чужой аккаунт.

async function authUser(env, userId) {
    var res = await fetch(env.SUPABASE_URL + '/auth/v1/admin/users/' + encodeURIComponent(userId), { headers: svcHeaders(env) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('auth_user: ' + res.status);
    var u = await res.json();
    return u && u.id && u.email ? u : null;
}

// Чей это access-токен. Подпись и срок проверяет сам Supabase.
async function sessionUser(request, env) {
    var auth = request.headers.get('Authorization') || '';
    if (auth.indexOf('Bearer ') !== 0) return null;
    var res = await fetch(env.SUPABASE_URL + '/auth/v1/user', {
        headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: auth }
    });
    var u = res.ok ? await res.json() : null;
    return u && u.id ? u : null;
}

// Пустой ответ и ошибка — разные вещи: приняв ошибку за «не нашли», мы заводили
// бы человеку второй аккаунт.
async function findProfiles(env, query) {
    var res = await fetch(env.SUPABASE_URL + '/rest/v1/profiles?' + query, { headers: svcHeaders(env) });
    if (!res.ok) throw new Error('profiles: ' + res.status + ' ' + await res.text());
    return res.json();
}

async function findByEmail(env, email) {
    var rows = await findProfiles(env, 'select=id&order=created_at&limit=10&email=eq.' + encodeURIComponent(email));
    for (var i = 0; i < rows.length; i++) {
        var u = await authUser(env, rows[i].id);
        if (u && u.email.toLowerCase() === email.toLowerCase()) return u;
    }
    return null;
}

// Одноразовый вход именно для этого пользователя
async function signInTicket(env, user) {
    var res = await fetch(env.SUPABASE_URL + '/auth/v1/admin/generate_link', {
        method: 'POST',
        headers: svcHeaders(env),
        body: JSON.stringify({ type: 'magiclink', email: user.email })
    });
    if (!res.ok) throw new Error('generate_link_failed: ' + await res.text());
    var link = await res.json();
    var hash = link.hashed_token || (link.properties && link.properties.hashed_token);
    var owner = link.id || (link.user && link.user.id);
    if (!hash) throw new Error('no_hashed_token');
    if (owner !== user.id) throw new Error('ticket_for_another_user');
    return { email: user.email, token_hash: hash };
}

// Служебная почта для тех, у кого есть только Telegram или Яндекс. Хвост
// вычисляется из секрета сервера: адрес нельзя угадать и занять заранее
// обычной регистрацией, а повторный вход всё равно получает тот же самый.
async function techEmail(env, prefix, id, domain) {
    var mac = bufToHex(await hmacSha256(enc.encode('tech-email:' + env.SUPABASE_SERVICE_ROLE_KEY), enc.encode(prefix + id)));
    return prefix + id + '.' + mac.slice(0, 20) + '@' + domain;
}

async function createUser(env, email, userMeta, appMeta) {
    var res = await fetch(env.SUPABASE_URL + '/auth/v1/admin/users', {
        method: 'POST',
        headers: svcHeaders(env),
        body: JSON.stringify({ email: email, email_confirm: true, user_metadata: userMeta, app_metadata: appMeta })
    });
    if (res.ok) return res.json();
    // Два входа одновременно: аккаунт мог завести соседний запрос
    var text = await res.text(), again = await findByEmail(env, email);
    if (!again) throw new Error('create_user_failed: ' + text);
    return again;
}

// =============================================
// POST /api/telegram-auth
// =============================================

// Записать Telegram в профиль. Успех — только если строка правда обновилась.
// → 'ok' | 'taken' (этот Telegram уже у другого аккаунта) | 'no'
async function tgSetId(env, userId, tgUser) {
    var patch = { telegram_id: tgUser.id };
    if (tgUser.photo_url) patch.tg_photo_url = tgUser.photo_url;
    var res = await fetch(env.SUPABASE_URL + '/rest/v1/profiles?id=eq.' + encodeURIComponent(userId), {
        method: 'PATCH',
        headers: Object.assign({ Prefer: 'return=representation' }, svcHeaders(env)),
        body: JSON.stringify(patch)
    });
    if (res.status === 409) return 'taken';
    var rows = res.ok ? await res.json() : [];
    return rows.length === 1 ? 'ok' : 'no';
}

// Раньше служебный адрес был просто id<номер>@…: его мог занять кто угодно
// обычной регистрацией. Аккаунты со старым адресом, где номер Telegram ещё не
// записан, забираем их хозяину, но сперва меняем пароль (это же закрывает все
// открытые сессии) и снимаем чужую связку с Яндексом: у настоящих таких
// аккаунтов пароля нет, терять им нечего. Созданные после этой даты — не наши.
const TG_OLD_EMAIL_UNTIL = Date.parse('2026-12-30T00:00:00Z');

async function adoptOldTelegramUser(env, user) {
    var res = await fetch(env.SUPABASE_URL + '/auth/v1/admin/users/' + encodeURIComponent(user.id), {
        method: 'PUT',
        headers: svcHeaders(env),
        body: JSON.stringify({ password: bufToHex(crypto.getRandomValues(new Uint8Array(32))) })
    });
    if (!res.ok) throw new Error('adopt_failed: ' + res.status);
    // колонки yandex_id может ещё не быть (схему не обновили) — тогда и снимать нечего
    await fetch(env.SUPABASE_URL + '/rest/v1/profiles?yandex_id=not.is.null&id=eq.' + encodeURIComponent(user.id), {
        method: 'PATCH', headers: svcHeaders(env), body: JSON.stringify({ yandex_id: null })
    });
}

async function findOrCreateTelegramUser(env, tgUser) {
    // Номер уже записан за аккаунтом: своим или тем, к которому Telegram
    // привязали в личном кабинете. Входим именно в него.
    var known = (await findProfiles(env, 'select=id&telegram_id=eq.' + encodeURIComponent(tgUser.id)))[0];
    var user = known && await authUser(env, known.id);
    if (user) {
        if (tgUser.photo_url) await tgSetId(env, user.id, tgUser);      // аватар мог смениться
        return signInTicket(env, user);
    }

    var email = await techEmail(env, 'id', tgUser.id, TG_EMAIL_DOMAIN);
    user = await findByEmail(env, email);
    if (!user) {
        var old = await findByEmail(env, 'id' + tgUser.id + '@' + TG_EMAIL_DOMAIN);
        if (old && Date.parse(old.created_at) < TG_OLD_EMAIL_UNTIL) {
            await adoptOldTelegramUser(env, old);
            user = old;
        }
    }
    if (!user) {
        user = await createUser(env, email, {
            name: tgName(tgUser),
            provider: 'telegram',
            telegram_username: tgUser.username || null,
            avatar_url: tgUser.photo_url || null
        }, { telegram_id: String(tgUser.id) });
    }
    if (await tgSetId(env, user.id, tgUser) !== 'ok') throw new Error('telegram_id_not_saved');
    return signInTicket(env, user);
}

function tgName(tgUser) {
    return [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').trim()
        || tgUser.username || ('id' + tgUser.id);
}

// Привязка Telegram к аккаунту, в который человек уже вошёл. Пишет сервер: он
// один видел подпись Telegram, словам браузера «у меня вот такой номер» верить
// нельзя.
async function linkTelegram(request, env, tgUser) {
    var user = await sessionUser(request, env);
    if (!user) return json({ ok: false, error: 'Сессия не подтверждена. Войдите ещё раз.' }, 401);
    var done = await tgSetId(env, user.id, tgUser);
    if (done === 'taken') return json({ ok: false, error: 'Этот Telegram-аккаунт уже привязан к другому пользователю' }, 409);
    if (done !== 'ok') throw new Error('telegram_id_not_saved');
    return json({
        ok: true,
        telegram: { id: tgUser.id, name: tgName(tgUser), username: tgUser.username || null, photo_url: tgUser.photo_url || null }
    });
}

function json(body, status) {
    return new Response(JSON.stringify(body), {
        status: status || 200,
        // ответы авторизации (в т.ч. /api/telegram-auth) нельзя кэшировать:
        // в них токены и персональные данные
        headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff'
        }
    });
}

async function handleTelegramAuth(request, env) {
    if (!env.TELEGRAM_BOT_TOKEN) {
        return json({ ok: false, error: 'Вход через Telegram ещё не настроен на сервере' }, 500);
    }

    var body;
    try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'Bad request' }, 400); }

    var tgUser = null;
    try {
        if (body.mode === 'webapp' && body.initData) {
            tgUser = await verifyWebAppInitData(body.initData, env.TELEGRAM_BOT_TOKEN);
        } else if (body.mode === 'widget' && body.user) {
            var ok = await verifyWidgetAuth(body.user, env.TELEGRAM_BOT_TOKEN);
            tgUser = ok ? body.user : null;
        }
    } catch (e) {
        return json({ ok: false, error: 'Ошибка проверки подписи Telegram' }, 400);
    }

    if (!tgUser || !/^[1-9]\d{0,18}$/.test(String(tgUser.id))) {
        return json({ ok: false, error: 'Не удалось подтвердить вход через Telegram' }, 401);
    }

    // Так просила привязку прежняя версия страницы (номер записывал сам браузер).
    // Отвечаем отказом, а не входом: иначе вместо привязки завёлся бы второй аккаунт.
    if (body.verifyOnly) {
        return json({ ok: false, error: 'Сайт обновился. Перезагрузите страницу и попробуйте ещё раз.' }, 409);
    }

    if (!env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_URL) {
        return json({ ok: false, error: 'Вход через Telegram ещё не настроен на сервере' }, 500);
    }

    try {
        if (body.link) return await linkTelegram(request, env, tgUser);
        var result = await findOrCreateTelegramUser(env, tgUser);
        return json({ ok: true, email: result.email, token_hash: result.token_hash });
    } catch (e) {
        console.error('[telegram-auth]', e);
        return json({ ok: false, error: body.link ? 'Не удалось привязать Telegram' : 'Ошибка сервера при входе через Telegram' }, 500);
    }
}

// =============================================
// /api/yandex/* — вход через Яндекс ID
// =============================================
// Supabase Яндекс из коробки не знает, поэтому обмен делаем сами, тем же
// приёмом, что Telegram: личность подтверждает провайдер, пользователя заводит
// или находит воркер, браузер получает одноразовый token_hash.
//
//   GET  /start    → уводит на oauth.yandex.ru, state кладёт в cookie;
//   GET  /callback → код → токен → профиль Яндекса → пользователь; результат
//                    кладёт в HttpOnly-cookie и возвращает на Главную
//                    (/?login=yandex либо /?login_error=…);
//   POST /session  → страница забирает token_hash (cookie одноразовая);
//   POST /link     → вошедший владелец аккаунта подтверждает связку.
//
// ПОЧЕМУ НЕ СКЛЕИВАЕМ АККАУНТЫ ПО ПОЧТЕ МОЛЧА. Совпавшая почта ничего не
// доказывает ни с одной стороны: подтверждение почты в Supabase может быть
// выключено (SUPABASE_SETUP.md это даже советует для старта), и тогда чужую
// почту мог занять кто угодно; а у Яндекса бывают неподтверждённые адреса.
// Поэтому если аккаунт с такой почтой уже есть, просим ОДИН раз войти в него
// привычным способом — и только тогда записываем yandex_id. Дальше Яндекс
// открывает его сразу.

const YA_COOKIE_PATH = '/api/yandex';
const YA_TECH_DOMAIN = 'yandex.mstelegram.local';
const YA_TIMEOUT_MS = 10000;
const YA_LINK_TTL_SEC = 900;
// Почтой Яндекса владеет сам аккаунт Яндекса — такому адресу верим. Любому
// другому (gmail и т.п.) не верим и заводим аккаунт с техническим адресом,
// как у Telegram: иначе можно занять чужую почту, а её хозяин, придя через
// Google, попал бы в чужой аккаунт.
const YA_OWN_MAIL = /^[^\s@]+@(ya\.ru|narod\.ru|yandex\.(ru|com|by|kz|ua|uz|az|ee|lt|lv|md|fr|com\.(tr|am|ge)|co\.il))$/;

function yaConfigured(env) {
    return !!(env.YANDEX_CLIENT_ID && env.YANDEX_CLIENT_SECRET &&
        env.SUPABASE_SERVICE_ROLE_KEY && env.SUPABASE_URL);
}

function yaCookie(name, value, maxAge) {
    return name + '=' + value + '; Path=' + YA_COOKIE_PATH + '; Max-Age=' + maxAge +
        '; HttpOnly; Secure; SameSite=Lax';
}
function readCookie(request, name) {
    var all = (request.headers.get('Cookie') || '').split(/;\s*/);
    for (var i = 0; i < all.length; i++) {
        if (all[i].indexOf(name + '=') === 0) return all[i].slice(name.length + 1);
    }
    return '';
}

function yaRedirect(location, cookies) {
    var h = new Headers({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    (cookies || []).forEach(function (c) { h.append('Set-Cookie', c); });
    return new Response(null, { status: 302, headers: h });
}
function yaJson(body, status, cookies) {
    var res = json(body, status);
    (cookies || []).forEach(function (c) { res.headers.append('Set-Cookie', c); });
    return res;
}

// Заявка на связку: кто именно подтвердился в Яндексе и для какой почты.
// Подписана, чтобы страница или расширение не подставили чужой yandex_id.
function b64url(bytes) {
    return btoa(String.fromCharCode.apply(null, bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function yaSignLink(env, data) {
    var body = b64url(enc.encode(JSON.stringify(data)));
    var mac = bufToHex(await hmacSha256(enc.encode('yandex-link:' + env.YANDEX_CLIENT_SECRET), enc.encode(body)));
    return body + '.' + mac;
}
async function yaReadLink(env, raw) {
    var dot = raw.lastIndexOf('.');
    if (dot < 1) return null;
    var body = raw.slice(0, dot);
    var mac = bufToHex(await hmacSha256(enc.encode('yandex-link:' + env.YANDEX_CLIENT_SECRET), enc.encode(body)));
    if (!safeEqual(mac, raw.slice(dot + 1))) return null;
    try {
        var bin = atob(body.replace(/-/g, '+').replace(/_/g, '/'));
        var data = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, function (c) { return c.charCodeAt(0); })));
        return data && data.exp > Date.now() / 1000 ? data : null;
    } catch (e) { return null; }
}

function handleYandexStart(url, env) {
    if (!yaConfigured(env)) return yaRedirect('/?login_error=yandex_off');
    var state = bufToHex(crypto.getRandomValues(new Uint8Array(24)));
    var to = new URL('https://oauth.yandex.ru/authorize');
    to.searchParams.set('response_type', 'code');
    to.searchParams.set('client_id', env.YANDEX_CLIENT_ID);
    to.searchParams.set('redirect_uri', url.origin + '/api/yandex/callback');
    to.searchParams.set('state', state);
    return yaRedirect(to.toString(), [yaCookie('ms_ya_state', state, 600)]);
}

// Код → токен → данные человека. Токен Яндекса нигде не сохраняем.
async function yaFetchUser(env, url, code) {
    var tokenRes = await fetch('https://oauth.yandex.ru/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'authorization_code',
            code: code,
            client_id: env.YANDEX_CLIENT_ID,
            client_secret: env.YANDEX_CLIENT_SECRET,
            redirect_uri: url.origin + '/api/yandex/callback'
        }).toString(),
        signal: AbortSignal.timeout(YA_TIMEOUT_MS)
    });
    if (!tokenRes.ok) throw new Error('yandex_token_' + tokenRes.status);
    var token = (await tokenRes.json()).access_token;
    if (!token) throw new Error('yandex_no_token');

    var infoRes = await fetch('https://login.yandex.ru/info?format=json', {
        headers: { Authorization: 'OAuth ' + token },
        signal: AbortSignal.timeout(YA_TIMEOUT_MS)
    });
    if (!infoRes.ok) throw new Error('yandex_info_' + infoRes.status);
    var info = await infoRes.json();
    if (!info || !/^\d{1,30}$/.test(String(info.id || ''))) throw new Error('yandex_no_id');
    return {
        id: String(info.id),
        email: String(info.default_email || '').trim().toLowerCase(),
        name: String(info.first_name || info.real_name || info.display_name || info.login || '').trim().slice(0, 80),
        avatar: (!info.is_avatar_empty && /^[\w\/-]{1,100}$/.test(String(info.default_avatar_id || '')))
            ? 'https://avatars.yandex.net/get-yapic/' + info.default_avatar_id + '/islands-200' : null
    };
}

// Записать yandex_id в профиль. Успех — только если строка правда обновилась:
// связка обязана либо появиться, либо громко упасть. Аккаунт, уже связанный с
// ДРУГИМ Яндексом, не перезаписываем.
async function yaSetId(env, userId, yandexId) {
    var res = await fetch(env.SUPABASE_URL + '/rest/v1/profiles?id=eq.' + encodeURIComponent(userId) +
        '&or=(yandex_id.is.null,yandex_id.eq.' + encodeURIComponent(yandexId) + ')', {
        method: 'PATCH',
        headers: Object.assign({ Prefer: 'return=representation' }, svcHeaders(env)),
        body: JSON.stringify({ yandex_id: yandexId })
    });
    var rows = res.ok ? await res.json() : [];
    return rows.length === 1;
}

// → { token_hash } — вход готов; { link: { id, email } } — нужна связка
async function findOrCreateYandexUser(env, ya) {
    // Уже связан. Если схема не обновлена и колонки нет, findProfiles бросит
    // ошибку — и правильно: иначе на каждый вход заводился бы новый аккаунт.
    var known = (await findProfiles(env, 'select=id&yandex_id=eq.' + encodeURIComponent(ya.id)))[0];
    var user = known && await authUser(env, known.id);
    if (user) return signInTicket(env, user);

    var tech = await techEmail(env, 'ya', ya.id, YA_TECH_DOMAIN);
    user = await findByEmail(env, tech);
    if (!user && ya.email) {
        user = await findByEmail(env, ya.email);
        // Аккаунт завели мы же из этого самого Яндекса, но связка не записалась
        // (оборвалась сеть)? app_metadata пишет только сервер, ей можно верить.
        // Иначе это чей-то готовый аккаунт: просим в него войти.
        if (user && String((user.app_metadata || {}).yandex_id || '') !== ya.id) {
            return { link: { id: ya.id, email: user.email } };
        }
    }
    if (!user) {
        user = await createUser(env, YA_OWN_MAIL.test(ya.email) ? ya.email : tech,
            { name: ya.name || 'Инвестор', provider: 'yandex', avatar_url: ya.avatar }, { yandex_id: ya.id });
        // Почту за это мгновение мог занять кто-то другой: createUser тогда
        // отдаёт найденный аккаунт, а он не наш
        if (String((user.app_metadata || {}).yandex_id || '') !== ya.id) throw new Error('email_taken_meanwhile');
    }
    if (!await yaSetId(env, user.id, ya.id)) throw new Error('yandex_id_not_saved');
    return signInTicket(env, user);
}

async function handleYandexCallback(request, url, env) {
    var drop = yaCookie('ms_ya_state', '', 0);
    if (!yaConfigured(env)) return yaRedirect('/?login_error=yandex_off', [drop]);

    // state сверяем ДО всего остального, в том числе до чтения error
    var state = readCookie(request, 'ms_ya_state');
    if (!state || !safeEqual(state, url.searchParams.get('state') || '')) {
        return yaRedirect('/?login_error=yandex_expired', [drop]);
    }
    if (url.searchParams.get('error')) return yaRedirect('/?login_error=yandex_denied', [drop]);
    var code = url.searchParams.get('code') || '';
    if (!code) return yaRedirect('/?login_error=yandex_failed', [drop]);

    try {
        var got = await findOrCreateYandexUser(env, await yaFetchUser(env, url, code));
        if (got.link) {
            var claim = await yaSignLink(env, {
                id: got.link.id, email: got.link.email, exp: Math.floor(Date.now() / 1000) + YA_LINK_TTL_SEC
            });
            return yaRedirect('/?login=yandex', [drop, yaCookie('ms_ya_link', claim, YA_LINK_TTL_SEC)]);
        }
        return yaRedirect('/?login=yandex', [drop, yaCookie('ms_ya_login', got.token_hash, 120)]);
    } catch (e) {
        console.error('[yandex-auth]', e);
        return yaRedirect('/?login_error=yandex_failed', [drop]);
    }
}

async function handleYandexSession(request, env) {
    var hash = readCookie(request, 'ms_ya_login');
    if (/^[\w-]{16,200}$/.test(hash)) {
        return yaJson({ ok: true, token_hash: hash }, 200, [yaCookie('ms_ya_login', '', 0)]);
    }
    var raw = readCookie(request, 'ms_ya_link');
    var claim = raw && yaConfigured(env) ? await yaReadLink(env, raw) : null;
    if (claim) return yaJson({ ok: true, link: true, email: claim.email });
    return yaJson({ ok: false, error: 'Вход не завершился. Попробуйте ещё раз.' }, 400);
}

async function handleYandexLink(request, env) {
    var drop = yaCookie('ms_ya_link', '', 0);
    var raw = readCookie(request, 'ms_ya_link');
    var claim = raw && yaConfigured(env) ? await yaReadLink(env, raw) : null;
    if (!claim) return yaJson({ ok: false, error: 'Время на связку вышло. Войдите через Яндекс ещё раз.' }, 400, [drop]);

    try {
        var user = await sessionUser(request, env);
        if (!user) return yaJson({ ok: false, error: 'Сессия не подтверждена' }, 401);
        // Связываем только с тем аккаунтом, о котором спрашивали: вошёл в
        // другой — значит передумал, и молчаливая связка была бы сюрпризом.
        if (String(user.email || '').toLowerCase() !== String(claim.email || '').toLowerCase()) {
            return yaJson({ ok: false, error: 'other_account' }, 409, [drop]);
        }
        if (!await yaSetId(env, user.id, claim.id)) throw new Error('yandex_id_not_saved');
        return yaJson({ ok: true }, 200, [drop]);
    } catch (e) {
        console.error('[yandex-link]', e);
        return yaJson({ ok: false, error: 'Не удалось связать Яндекс с аккаунтом' }, 500, [drop]);
    }
}

function handleYandex(request, url, env) {
    var step = request.method + ' ' + url.pathname.slice(YA_COOKIE_PATH.length);
    if (step === 'GET /start') return handleYandexStart(url, env);
    if (step === 'GET /callback') return handleYandexCallback(request, url, env);
    if (step === 'POST /session' || step === 'POST /link') {
        // только со своих страниц (как прокси брокера)
        if ((request.headers.get('Origin') || '') !== url.origin) return json({ ok: false, error: 'forbidden_origin' }, 403);
        return step === 'POST /session' ? handleYandexSession(request, env) : handleYandexLink(request, env);
    }
    return json({ ok: false, error: 'not_found' }, 404);
}

// =============================================
// POST /api/notify — дубль оповещения в Telegram
// =============================================
// Зовёт админка после записи оповещения в public.notifications:
// проверяем JWT Supabase вызывающего, что он незабаненный админ,
// и шлём сообщение ботом всем получателям, кто привязал Telegram
// И включил «Уведомления в Telegram» (profiles.notify_telegram).
// body: { title, body, user_id? } — user_id сужает до одного адресата.

// Лимит субзапросов CF Worker — 50 на вызов; 3 уходят на проверки,
// остальное — с запасом на рассылку. Хвост больших списков вернётся
// в skipped (задел под батчи, когда пользователей станет больше).
const MAX_TG_SENDS = 40;

function tgEscape(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function handleNotify(request, env) {
    if (!env.TELEGRAM_BOT_TOKEN || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_URL) {
        return json({ ok: false, error: 'Рассылка в Telegram ещё не настроена на сервере' }, 500);
    }

    var auth = request.headers.get('Authorization') || '';
    var jwt = auth.indexOf('Bearer ') === 0 ? auth.slice(7) : '';
    if (!jwt) return json({ ok: false, error: 'Нужна авторизация' }, 401);

    var body;
    try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'Bad request' }, 400); }
    var title = String(body.title || '').trim().slice(0, 200);
    var text = String(body.body || '').trim().slice(0, 2000);
    if (!title && !text) return json({ ok: false, error: 'Пустое оповещение' }, 400);

    var svc = svcHeaders(env);

    // 1) чей JWT — валидирует сам Supabase (подпись, срок)
    var uRes = await fetch(env.SUPABASE_URL + '/auth/v1/user', {
        headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + jwt }
    });
    if (!uRes.ok) return json({ ok: false, error: 'Сессия не подтверждена' }, 401);
    var caller = await uRes.json();
    if (!caller || !caller.id) return json({ ok: false, error: 'Сессия не подтверждена' }, 401);

    // 2) роль: рассылает только незабаненный админ
    var pRes = await fetch(env.SUPABASE_URL + '/rest/v1/profiles?id=eq.' +
        encodeURIComponent(caller.id) + '&select=role,banned', { headers: svc });
    var pRows = pRes.ok ? await pRes.json() : [];
    if (!pRows.length || ['admin', 'owner'].indexOf(pRows[0].role) === -1 || pRows[0].banned) {
        return json({ ok: false, error: 'Рассылать может только администратор' }, 403);
    }

    // 3) получатели: Telegram привязан + уведомления включены + не в бане
    var filter = 'telegram_id=not.is.null&notify_telegram=is.true&banned=is.false&select=telegram_id&limit=1000';
    if (body.user_id) filter = 'id=eq.' + encodeURIComponent(body.user_id) + '&' + filter;
    var rRes = await fetch(env.SUPABASE_URL + '/rest/v1/profiles?' + filter, { headers: svc });
    var recipients = rRes.ok ? await rRes.json() : [];
    if (!recipients.length) return json({ ok: true, sent: 0, failed: 0, skipped: 0, total: 0 });

    var msg = (title ? '<b>' + tgEscape(title) + '</b>' : '') +
        (title && text ? '\n\n' : '') + tgEscape(text) +
        '\n\n<i>Madame Solomi\'na</i>';

    var slice = recipients.slice(0, MAX_TG_SENDS);
    var sent = 0, failed = 0;
    for (var i = 0; i < slice.length; i++) {
        try {
            var tgRes = await fetch('https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/sendMessage', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    chat_id: slice[i].telegram_id,
                    text: msg,
                    parse_mode: 'HTML',
                    disable_web_page_preview: true
                })
            });
            // 403 — пользователь не нажимал Start у бота или заблокировал его
            if (tgRes.ok) sent++; else failed++;
        } catch (e) { failed++; }
    }

    return json({
        ok: true,
        sent: sent,
        failed: failed,
        skipped: recipients.length - slice.length,
        total: recipients.length
    });
}

// =============================================
// POST /api/broker/tinkoff/<Метод> — прокси к T-Invest API
// =============================================
// Браузер не может ходить в invest-public-api.tinkoff.ru напрямую (CORS),
// поэтому запросы пробрасывает воркер. Токен брокера приходит в Authorization
// и НИКОГДА не логируется и не сохраняется — чистый passthrough; ответы не
// кэшируются. ТЕЛО ответа (включая тексты ошибок брокера) пробрасывается
// как есть — клиент показывает их пользователю (ruError в broker-api.js);
// из заголовков апстрима наружу уходит только Retry-After при 429.
// Защита:
//   · whitelist методов + требуемый уровень доступа (X-Broker-Scope):
//     даже если UI по ошибке дёрнет торговый метод при read-подключении,
//     прокси его не пропустит;
//   · Origin строго свой — мы не открытый прокси для чужих сайтов
//     (заодно анти-CSRF: чужая страница наш заголовок не подделает);
//   · хост назначения фиксирован, клиент влияет только на имя метода;
//   · лимит тела и таймаут.
// Песочница: X-Broker-Sandbox: 1 → sandbox-хост T-Invest (тот же контракт).

var TI_HOST = 'https://invest-public-api.tinkoff.ru';
var TI_SANDBOX_HOST = 'https://sandbox-invest-public-api.tinkoff.ru';
var TI_PATH = '/rest/tinkoff.public.invest.api.contract.v1.';
var TI_TIMEOUT_MS = 15000;
var TI_MAX_BODY = 8192;

// read-методы доступны любому подключению; trade — только режиму «Торговля»
// (и только если сам токен полного доступа: брокер отвергнет read-only токен).
var TI_METHODS = {
    GetAccounts:      { svc: 'UsersService',       scope: 'read' },
    GetInfo:          { svc: 'UsersService',       scope: 'read' },
    GetPortfolio:     { svc: 'OperationsService',  scope: 'read' },
    GetPositions:     { svc: 'OperationsService',  scope: 'read' },
    GetOperations:    { svc: 'OperationsService',  scope: 'read' },
    GetInstrumentBy:  { svc: 'InstrumentsService', scope: 'read' },
    FindInstrument:   { svc: 'InstrumentsService', scope: 'read' },
    GetLastPrices:    { svc: 'MarketDataService',  scope: 'read' },
    GetOrderBook:     { svc: 'MarketDataService',  scope: 'read' },
    GetTradingStatus: { svc: 'MarketDataService',  scope: 'read' },
    // этап 2 — терминал: чтение заявок и торговля
    GetOrders:        { svc: 'OrdersService',      scope: 'read' },
    GetOrderState:    { svc: 'OrdersService',      scope: 'read' },
    GetMaxLots:       { svc: 'OrdersService',      scope: 'read' },
    PostOrder:        { svc: 'OrdersService',      scope: 'trade' },
    CancelOrder:      { svc: 'OrdersService',      scope: 'trade' },
    // перенос цены заявки без снятия: отмена+выставление теряли очередь в стакане
    ReplaceOrder:     { svc: 'OrdersService',      scope: 'trade' },
    // этап 3 — стоп-заявки и лента обезличенных сделок
    GetLastTrades:    { svc: 'MarketDataService',  scope: 'read' },
    // этап 4 — свечи для графика терминала (виджет «График», js/portfolios-chart.js)
    GetCandles:       { svc: 'MarketDataService',  scope: 'read' },
    // раунд 2 «Эволюция»: дневная дельта чипов позиций (цены закрытия одним
    // запросом) и факт «Дивиденд» в строке под ценой — оба только чтение
    GetClosePrices:   { svc: 'MarketDataService',  scope: 'read' },
    GetDividends:     { svc: 'InstrumentsService', scope: 'read' },
    GetStopOrders:    { svc: 'StopOrdersService',  scope: 'read' },
    PostStopOrder:    { svc: 'StopOrdersService',  scope: 'trade' },
    CancelStopOrder:  { svc: 'StopOrdersService',  scope: 'trade' },
    // песочница: счёт там существует только после явного OpenSandboxAccount
    // (кабинет Т-Банка его не создаёт) — визард открывает и пополняет сам.
    // sandboxOnly: на боевом хосте этих методов нет, и не надо
    OpenSandboxAccount: { svc: 'SandboxService', scope: 'read', sandboxOnly: true },
    SandboxPayIn:       { svc: 'SandboxService', scope: 'read', sandboxOnly: true }
};

function brokerJson(body, status) {
    return new Response(JSON.stringify(body), {
        status: status || 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });
}

async function handleBrokerProxy(request, url) {
    // только со своих страниц: браузер шлёт Origin на любой кросс- и same-origin POST
    var origin = request.headers.get('Origin') || '';
    if (origin !== url.origin) return brokerJson({ error: 'forbidden_origin' }, 403);

    var method = url.pathname.slice('/api/broker/tinkoff/'.length);
    // hasOwnProperty: голый TI_METHODS['constructor'] truthy через прототип
    var def = Object.prototype.hasOwnProperty.call(TI_METHODS, method) ? TI_METHODS[method] : null;
    if (!def) return brokerJson({ error: 'unknown_method' }, 404);

    // read-методы доступны любому подключению, trade — только заявленной «торговле»
    var scope = request.headers.get('X-Broker-Scope') || 'read';
    if (def.scope === 'trade' && scope !== 'trade') {
        return brokerJson({ error: 'scope_not_allowed' }, 403);
    }
    var sandbox = request.headers.get('X-Broker-Sandbox') === '1';
    if (def.sandboxOnly && !sandbox) {
        return brokerJson({ error: 'sandbox_only' }, 403);
    }

    // токены T-Invest начинаются с «t.» — заодно отсекаем случайно
    // вставленный не-токен до того, как он уедет к брокеру.
    // X-Broker-Token — тот же токен своим заголовком: так его шлёт клиент, когда
    // ходит через Яндекс-функцию (там Authorization съедает само облако, считая
    // его IAM-токеном вызова). Принимаем оба, чтобы маршруты были взаимозаменяемы.
    var auth = request.headers.get('X-Broker-Token') || request.headers.get('Authorization') || '';
    if (!/^Bearer t\.[A-Za-z0-9_\-]{20,200}$/.test(auth)) {
        return brokerJson({ error: 'bad_token_format' }, 401);
    }

    var bodyText = await request.text();
    if (bodyText.length > TI_MAX_BODY) return brokerJson({ error: 'body_too_large' }, 413);
    if (!bodyText) bodyText = '{}';

    var host = sandbox ? TI_SANDBOX_HOST : TI_HOST;
    try {
        var upstream = await fetch(host + TI_PATH + def.svc + '/' + method, {
            method: 'POST',
            headers: { Authorization: auth, 'Content-Type': 'application/json', Accept: 'application/json' },
            body: bodyText,
            signal: AbortSignal.timeout(TI_TIMEOUT_MS)
        });
        // тело отдаём как есть (JSON брокера), заголовки — только свои
        var text = await upstream.text();
        var respHeaders = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
        // 429 — исключение из «только свои»: клиент по Retry-After выдерживает
        // паузу (cooldown в broker-api.js), иначе пуллеры молотят лимит дальше
        if (upstream.status === 429) {
            var ra = upstream.headers.get('Retry-After') || upstream.headers.get('x-ratelimit-reset');
            if (ra) respHeaders['Retry-After'] = ra;
        }
        return new Response(text, { status: upstream.status, headers: respHeaders });
    } catch (e) {
        // таймаут или сеть; деталей не раскрываем и ничего не логируем
        return brokerJson({ error: 'upstream_unreachable' }, 502);
    }
}

// Защитные заголовки статики живут в public/_headers, а не здесь: готовые файлы
// и index.html Cloudflare отдаёт сам, минуя воркер, и до страниц отсюда они не
// доходили.

export default {
    async fetch(request, env) {
        var url = new URL(request.url);
        if (url.pathname === '/api/telegram-auth' && request.method === 'POST') {
            return handleTelegramAuth(request, env);
        }
        if (url.pathname.indexOf(YA_COOKIE_PATH + '/') === 0) {
            return handleYandex(request, url, env);
        }
        if (url.pathname === '/api/notify' && request.method === 'POST') {
            return handleNotify(request, env);
        }
        if (url.pathname.indexOf('/api/broker/tinkoff/') === 0 && request.method === 'POST') {
            return handleBrokerProxy(request, url);
        }
        return env.ASSETS.fetch(request);
    }
};
