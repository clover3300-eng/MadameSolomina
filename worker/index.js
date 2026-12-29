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

async function generateMagicLink(env, headers, email) {
    var linkRes = await fetch(env.SUPABASE_URL + '/auth/v1/admin/generate_link', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ type: 'magiclink', email: email })
    });
    if (!linkRes.ok) throw new Error('generate_link_failed: ' + await linkRes.text());
    var linkData = await linkRes.json();
    var tokenHash = linkData.hashed_token || (linkData.properties && linkData.properties.hashed_token);
    if (!tokenHash) throw new Error('no_hashed_token');
    return { email: email, token_hash: tokenHash };
}

// Дозаполняем профиль телеграмными полями при входе: аватар мог смениться,
// а у старых аккаунтов колонок telegram_id/tg_photo_url ещё не было.
// Ошибка не должна ломать вход — молча пропускаем.
async function updateTgPhoto(env, headers, filter, patch) {
    try {
        await fetch(env.SUPABASE_URL + '/rest/v1/profiles?' + filter, {
            method: 'PATCH',
            headers: headers,
            body: JSON.stringify(patch)
        });
    } catch (e) { /* no-op */ }
}

async function findOrCreateTelegramUser(env, tgUser) {
    var headers = {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json'
    };

    // Аккаунт уже привязан (через «Привязать Telegram» в личном кабинете,
    // см. supabase/schema.sql link_telegram()) — входим именно в него,
    // с его настоящим email, а не заводим отдельный технический аккаунт.
    var byIdUrl = env.SUPABASE_URL + '/rest/v1/profiles?select=id,email&telegram_id=eq.' + encodeURIComponent(tgUser.id);
    var byId = await fetch(byIdUrl, { headers: headers });
    var byIdRows = byId.ok ? await byId.json() : [];
    if (byIdRows.length) {
        if (tgUser.photo_url) {
            await updateTgPhoto(env, headers, 'id=eq.' + encodeURIComponent(byIdRows[0].id),
                { tg_photo_url: tgUser.photo_url });
        }
        return generateMagicLink(env, headers, byIdRows[0].email);
    }

    var email = 'id' + tgUser.id + '@' + TG_EMAIL_DOMAIN;
    var name = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').trim()
        || tgUser.username || ('id' + tgUser.id);

    var lookupUrl = env.SUPABASE_URL + '/rest/v1/profiles?select=id&email=eq.' + encodeURIComponent(email);
    var lookup = await fetch(lookupUrl, { headers: headers });
    var rows = lookup.ok ? await lookup.json() : [];

    if (!rows.length) {
        var createRes = await fetch(env.SUPABASE_URL + '/auth/v1/admin/users', {
            method: 'POST',
            headers: headers,
            body: JSON.stringify({
                email: email,
                email_confirm: true,
                user_metadata: {
                    name: name,
                    provider: 'telegram',
                    telegram_id: tgUser.id,
                    telegram_username: tgUser.username || null,
                    avatar_url: tgUser.photo_url || null
                }
            })
        });
        if (!createRes.ok) {
            // могла проскочить гонка двух одновременных входов — перепроверим,
            // прежде чем считать это настоящей ошибкой
            var recheck = await fetch(lookupUrl, { headers: headers });
            var recheckRows = recheck.ok ? await recheck.json() : [];
            if (!recheckRows.length) {
                throw new Error('create_user_failed: ' + await createRes.text());
            }
        }
    }

    var patch = { telegram_id: tgUser.id };
    if (tgUser.photo_url) patch.tg_photo_url = tgUser.photo_url;
    await updateTgPhoto(env, headers, 'email=eq.' + encodeURIComponent(email), patch);

    return generateMagicLink(env, headers, email);
}

function json(body, status) {
    return new Response(JSON.stringify(body), {
        status: status || 200,
        // ответы авторизации (в т.ч. /api/telegram-auth) нельзя кэшировать:
        // в них токены и персональные данные
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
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

    if (!tgUser || !tgUser.id) {
        return json({ ok: false, error: 'Не удалось подтвердить вход через Telegram' }, 401);
    }

    // Только проверка подписи — для привязки Telegram к УЖЕ авторизованному
    // аккаунту (личный кабинет сам делает client.rpc('link_telegram', ...),
    // сервисный ключ Supabase тут не нужен).
    if (body.verifyOnly) {
        return json({
            ok: true,
            telegram: {
                id: tgUser.id,
                name: [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').trim()
                    || tgUser.username || ('id' + tgUser.id),
                username: tgUser.username || null,
                photo_url: tgUser.photo_url || null
            }
        });
    }

    if (!env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_URL) {
        return json({ ok: false, error: 'Вход через Telegram ещё не настроен на сервере' }, 500);
    }

    try {
        var result = await findOrCreateTelegramUser(env, tgUser);
        return json({ ok: true, email: result.email, token_hash: result.token_hash });
    } catch (e) {
        console.error('[telegram-auth]', e);
        return json({ ok: false, error: 'Ошибка сервера при входе через Telegram' }, 500);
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

function svcHeaders(env) {
    return {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json'
    };
}

// Записать yandex_id в профиль. Успех — только если строка правда обновилась:
// связка обязана либо появиться, либо громко упасть. Аккаунт, уже связанный с
// ДРУГИМ Яндексом, не перезаписываем.
async function yaSetId(env, headers, userId, yandexId) {
    var res = await fetch(env.SUPABASE_URL + '/rest/v1/profiles?id=eq.' + encodeURIComponent(userId) +
        '&or=(yandex_id.is.null,yandex_id.eq.' + encodeURIComponent(yandexId) + ')', {
        method: 'PATCH',
        headers: Object.assign({ Prefer: 'return=representation' }, headers),
        body: JSON.stringify({ yandex_id: yandexId })
    });
    var rows = res.ok ? await res.json() : [];
    return rows.length === 1;
}

// → { token_hash } — вход готов; { link: { id, email } } — нужна связка
async function findOrCreateYandexUser(env, ya) {
    var headers = svcHeaders(env), rest = env.SUPABASE_URL + '/rest/v1/profiles?';

    // Уже связан. Ошибка здесь (например, схема не обновлена и колонки нет) —
    // стоп, а не «не нашли»: иначе на каждый вход заводился бы новый аккаунт.
    var byId = await fetch(rest + 'select=id,email&yandex_id=eq.' + encodeURIComponent(ya.id), { headers: headers });
    if (!byId.ok) throw new Error('profiles_yandex_id: ' + byId.status + ' ' + await byId.text());
    var known = await byId.json();
    if (known.length) return generateMagicLink(env, headers, known[0].email);

    var tech = 'ya' + ya.id + '@' + YA_TECH_DOMAIN;
    var lookup = [tech].concat(ya.email ? [ya.email] : []);
    for (var i = 0; i < lookup.length; i++) {
        var res = await fetch(rest + 'select=id,email&email=eq.' + encodeURIComponent(lookup[i]), { headers: headers });
        if (!res.ok) throw new Error('profiles_email: ' + res.status);
        var row = (await res.json())[0];
        if (!row) continue;
        // Аккаунт завели мы же из этого самого Яндекса, но связка не записалась
        // (оборвалась сеть). app_metadata пишет только сервер — ей можно верить.
        var uRes = await fetch(env.SUPABASE_URL + '/auth/v1/admin/users/' + encodeURIComponent(row.id), { headers: headers });
        var user = uRes.ok ? await uRes.json() : null;
        if (user && user.app_metadata && String(user.app_metadata.yandex_id || '') === ya.id) {
            if (!await yaSetId(env, headers, row.id, ya.id)) throw new Error('yandex_id_not_saved');
            return generateMagicLink(env, headers, row.email);
        }
        return { link: { id: ya.id, email: row.email } };
    }

    var email = YA_OWN_MAIL.test(ya.email) ? ya.email : tech;
    var created = await fetch(env.SUPABASE_URL + '/auth/v1/admin/users', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({
            email: email,
            email_confirm: true,
            user_metadata: { name: ya.name || 'Инвестор', provider: 'yandex', avatar_url: ya.avatar },
            app_metadata: { yandex_id: ya.id }
        })
    });
    if (!created.ok) throw new Error('create_user_failed: ' + await created.text());
    var newUser = await created.json();
    if (!await yaSetId(env, headers, newUser.id, ya.id)) throw new Error('yandex_id_not_saved');
    return generateMagicLink(env, headers, email);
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

    var auth = request.headers.get('Authorization') || '';
    if (auth.indexOf('Bearer ') !== 0) return yaJson({ ok: false, error: 'Нужна авторизация' }, 401);
    try {
        var uRes = await fetch(env.SUPABASE_URL + '/auth/v1/user', {
            headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: auth }
        });
        var user = uRes.ok ? await uRes.json() : null;
        if (!user || !user.id) return yaJson({ ok: false, error: 'Сессия не подтверждена' }, 401);
        // Связываем только с тем аккаунтом, о котором спрашивали: вошёл в
        // другой — значит передумал, и молчаливая связка была бы сюрпризом.
        if (String(user.email || '').toLowerCase() !== String(claim.email || '').toLowerCase()) {
            return yaJson({ ok: false, error: 'other_account' }, 409, [drop]);
        }
        if (!await yaSetId(env, svcHeaders(env), user.id, claim.id)) throw new Error('yandex_id_not_saved');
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

    var svc = {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json'
    };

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

// Базовые защитные заголовки для всей статики.
// frame-ancestors разрешает web.telegram.org: веб-версия Telegram открывает
// мини-аппы в iframe (мобильный/десктопный клиенты — нативный webview, им
// заголовок не мешает). Остальным сайтам встраивать нас нельзя (кликджекинг).
// 2026-07-17 (задел под API брокера): HSTS, Permissions-Policy и полный CSP
// в режиме Report-Only — он ничего не блокирует, а репортит нарушения в
// консоль браузера; после обкатки политику можно переносить в боевой
// Content-Security-Policy. Список источников собран по факту из index.html
// и fetch'ей в public/js (MOEX ISS, Google CSV, Supabase, TradingView,
// Telegram, Binance, Яндекс-функции).
var SECURITY_HEADERS = {
    'Content-Security-Policy': "frame-ancestors 'self' https://web.telegram.org; object-src 'none'; base-uri 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Content-Security-Policy-Report-Only':
        "default-src 'self'; " +
        "script-src 'self' 'unsafe-inline' https://telegram.org https://s3.tradingview.com; " +
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
        "font-src 'self' data: https://fonts.gstatic.com; " +
        "img-src 'self' data: blob: https:; " +
        "connect-src 'self' https://iss.moex.com https://docs.google.com https://*.googleusercontent.com " +
            "https://*.supabase.co https://functions.yandexcloud.net https://api.binance.com " +
            "https://*.tradingview.com wss://*.tradingview.com; " +
        "frame-src https://*.tradingview.com https://www.tradingview-widget.com https://oauth.telegram.org; " +
        "frame-ancestors 'self' https://web.telegram.org; object-src 'none'; base-uri 'self'; form-action 'self'"
};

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
        var res = await env.ASSETS.fetch(request);
        res = new Response(res.body, res);
        Object.keys(SECURITY_HEADERS).forEach(function (k) {
            res.headers.set(k, SECURITY_HEADERS[k]);
        });
        return res;
    }
};
