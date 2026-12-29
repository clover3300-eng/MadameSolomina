// =============================================
// РЕЛЬЕФ РЫНКА — тихий 3D-фон Главной
// =============================================
// Карта индекса Мосбиржи блоками чёрного сатинового металла: площадь блока —
// вес бумаги в индексе, высота — изменение за день (рост поднимает, падение
// опускает). Блоки сами НЕ светятся и сами НЕ двигаются: форму показывают
// только отражения и тени. Просьба владельца: фон не должен отвлекать от входа.
//
// Грузится ЛЕНИВО из home-register.js вместе с js/vendor/three-home.js
// (window.THREE_HOME, список и версии — #hlLazySrc в index.html) и только на
// десктопе. До загрузки, на телефоне, без
// WebGL и без данных биржи на экране лежит готовый кадр img/home-scene.webp.
//
// window.homeScene.start(opts) → { data, pick, user, place, wake }
//   opts.canvas        — холст;
//   opts.items         — [{ tk, name, w, chg, price }] по убыванию веса;
//   opts.calm          — true при prefers-reduced-motion: всё встаёт сразу;
//   opts.active()      — видна ли Главная (на других вкладках не рисуем);
//   opts.onPick(i)     — человек выбрал бумагу (клик или стрелки).
// Кадры рисуются ПО ТРЕБОВАНИЮ: всё встало — цикл останавливается.

(function () {
    'use strict';

    var W = 30, H = 18;          // поле карты в единицах сцены
    var GAP = 0.17;              // щель между блоками
    var BEV = 0.045;             // фаска
    var DEPTH = 4;               // глубина блока вниз
    var BASE = 0x15181a;         // цвет металла
    var BG = 0x07080a;           // фон, он же туман
    var NBSP = '\u00a0';

    function num(v, d) { return v.toFixed(d).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, NBSP); }
    function pct(v) { return (v < 0 ? '−' : '+') + num(Math.abs(v), 2) + '%'; }
    function price(v) { return num(v, v < 1 ? 4 : v < 1000 ? 2 : 0) + NBSP + '₽'; }

    // Высота блока по изменению за день. ±4% — потолок: один выброс дня не
    // должен торчать башней посреди карты.
    // Изменения нет вовсе (до открытия торгов) — высота условная, по весу и
    // месту: ровная плита читалась бы как поломка, а чисел на блоках и так нет.
    function heightOf(d, i) {
        if (d.chg == null) return 0.3 + (i * 7 % 10) * 0.09;
        var c = Math.max(-4, Math.min(4, d.chg));
        return c > 0 ? 0.35 + c * 0.55 : 0.25 + c * 0.16;
    }

    // Squarified treemap. Крупные бумаги — справа: слева направо читается
    // заголовок, и самый заметный рельеф не спорит с его началом.
    // Площадь смягчена (степень 0.75), иначе хвост индекса превращается в крошку.
    function layout(items) {
        var q = items.map(function (d, i) { return { i: i, a: Math.pow(Math.max(d.w, 0.05), 0.75) }; });
        var sum = q.reduce(function (s, o) { return s + o.a; }, 0);
        q.forEach(function (o) { o.a *= W * H / sum; });
        function worst(row, side) {
            var m = row.reduce(function (s, o) { return s + o.a; }, 0);
            return Math.max.apply(null, row.map(function (o) {
                return Math.max(side * side * o.a / m / m, m * m / side / side / o.a);
            }));
        }
        var out = [], x = 0, y = 0, w = W, h = H;
        while (q.length) {
            var side = Math.min(w, h), row = [q.shift()];
            while (q.length && worst(row.concat(q[0]), side) <= worst(row, side)) row.push(q.shift());
            var thick = row.reduce(function (s, o) { return s + o.a; }, 0) / side, at = 0;
            row.forEach(function (o) {
                var len = o.a / thick;
                out.push(w >= h ? { i: o.i, x: x, y: y + at, w: thick, h: len }
                                : { i: o.i, x: x + at, y: y, w: len, h: thick });
                at += len;
            });
            if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
        }
        out.forEach(function (b) { b.x = W - b.x - b.w; });
        return out;
    }

    function start(opts) {
        var T = window.THREE_HOME, cv = opts.canvas, D = opts.items, calm = !!opts.calm;

        // ---------- рендер и студийный свет ----------
        // Без видеокарты браузер рисует WebGL процессором: ноутбук загудит ради
        // фона. failIfMajorPerformanceCaveat бросает ошибку — останется кадр.
        var rd = new T.WebGLRenderer({ canvas: cv, antialias: true, failIfMajorPerformanceCaveat: true });
        rd.toneMapping = T.NeutralToneMapping;
        rd.shadowMap.enabled = true;
        rd.shadowMap.type = T.PCFShadowMap;

        var scene = new T.Scene();
        scene.background = new T.Color(BG);
        scene.fog = new T.Fog(BG, 24, 44);

        // Отражения: три мягких короба вокруг карты. В кадр они не попадают,
        // видны только их отсветы на фасках.
        var studio = new T.Scene();
        studio.background = new T.Color(0x050607);
        [[0, 10, -14, 26, 1, 3, 3.2], [-15, 9, -4, 1.5, 6, 12, 4.2], [15, 7, -2, 1.5, 5, 10, 2.6]].forEach(function (b) {
            var box = new T.Mesh(new T.BoxGeometry(b[3], b[4], b[5]),
                new T.MeshBasicMaterial({ color: new T.Color(b[6], b[6] * 1.01, b[6] * 1.035) }));
            box.position.set(b[0], b[1], b[2]);
            studio.add(box);
        });
        var pm = new T.PMREMGenerator(rd);
        scene.environment = pm.fromScene(studio, 0.04).texture;
        pm.dispose();

        var cam = new T.PerspectiveCamera(32, 1, 0.1, 90);
        var map = new T.Group();
        map.rotation.y = 0.26;
        map.position.x = 1.1;
        scene.add(map);

        var key = new T.DirectionalLight(0xffffff, 2.1);
        key.position.set(13, 13, -9);
        key.castShadow = true;
        key.shadow.mapSize.set(2048, 2048);
        Object.assign(key.shadow.camera, { left: -20, right: 20, top: 17, bottom: -17, near: 1, far: 50 });
        key.shadow.radius = 4;
        key.shadow.bias = -0.0006;
        key.shadow.normalBias = 0.03;
        scene.add(key);
        var side = new T.DirectionalLight(0xdfe8ff, 0.9);
        side.position.set(-12, 9, -8);
        scene.add(side);
        // Слабая лампа ведёт за курсором: блок под рукой чуть светлее
        var lamp = new T.PointLight(0xffffff, 22, 16, 1.6);
        scene.add(lamp);

        // ---------- блоки ----------
        function plate(w, h, r) {
            var s = new T.Shape(), x = -w / 2, y = -h / 2;
            r = Math.min(r, w / 2, h / 2);
            s.moveTo(x + r, y);
            s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0);
            s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2);
            s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
            s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
            return s;
        }

        var act = -1, own = null, hov = null;
        var tiles = layout(D).map(function (b) {
            var geo = new T.ExtrudeGeometry(plate(b.w - GAP - 2 * BEV, b.h - GAP - 2 * BEV, 0.2), {
                depth: DEPTH, bevelEnabled: true, bevelSize: BEV, bevelThickness: BEV, bevelSegments: 5, curveSegments: 10
            });
            geo.rotateX(-Math.PI / 2);
            geo.translate(0, -DEPTH - BEV, 0);

            // Тонкая светлая кромка у выбранной бумаги — единственная «линия» сцены
            var mat = new T.MeshPhysicalMaterial({ color: BASE, roughness: 0.42, metalness: 0.72 });
            var u = { uR: { value: 0 }, uB: { value: new T.Vector2(b.w - GAP, b.h - GAP) } };
            mat.onBeforeCompile = function (sh) {
                Object.assign(sh.uniforms, u);
                sh.vertexShader = 'varying vec3 vL;\n' + sh.vertexShader
                    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvL=position;');
                sh.fragmentShader = 'varying vec3 vL;uniform float uR;uniform vec2 uB;\n' + sh.fragmentShader
                    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' +
                        'vec2 e=abs(vL.xz)-uB*.5+.13;' +
                        'totalEmissiveRadiance+=vec3(.62)*(1.-smoothstep(.008,.02,abs(max(e.x,e.y))))*uR*step(-.02,vL.y);');
            };

            var o = new T.Mesh(geo, mat);
            o.castShadow = o.receiveShadow = true;
            o.position.set(b.x + b.w / 2 - W / 2, -3, b.y + b.h / 2 - H / 2);
            map.add(o);

            var t = {
                i: b.i, o: o, m: mat, u: u, w: b.w, h: b.h,
                v: 0, hov: 0, ring: 0, dim: 0, la: 0,   // текущие значения
                lab: 0,                                 // видна ли подпись (place)
                cx: 0, cz: 0, ox: 0, oz: 0,             // её угол на блоке и сдвиг туда
                t0: 0.1 + Math.hypot(o.position.x, o.position.z) * 0.045
            };
            o.userData = t;

            // Подпись — холст поверх блока. На мелких блоках её нет вовсе.
            if (b.w > 1.9 && b.h > 1.5) {
                var ph = Math.min(b.h, 1.9);
                t.k = document.createElement('canvas');
                t.k.width = Math.round(b.w * 150);
                t.k.height = Math.round(ph * 150);
                t.tx = new T.CanvasTexture(t.k);
                t.tx.colorSpace = T.SRGBColorSpace;
                t.tx.anisotropy = 8;
                t.p = new T.Mesh(new T.PlaneGeometry(b.w, ph),
                    new T.MeshBasicMaterial({ map: t.tx, transparent: true, depthWrite: false, toneMapped: false }));
                t.p.rotation.x = -Math.PI / 2;
                t.zr = b.h - ph;
                t.p.position.y = 0.012;
                o.add(t.p);
                write(t);
            }
            return t;
        });

        // Подпись в другой угол блока: у крайних блоков нижний левый часто за кадром
        function turn(t, cx, cz) {
            t.ox = cx ? Math.max(0, t.w - t.tw - 0.39) : 0;
            t.oz = cz ? t.zr : 0;
        }
        function write(t) {
            if (!t.k) return;
            var d = D[t.i], c = t.k, x = c.getContext('2d'), L = 58;
            var f = Math.min(58, Math.max(38, Math.sqrt(t.w * t.h) * 13));
            var name = d.name;
            var sum = d.chg == null ? '' : pct(d.chg);
            if (t.i === act && d.price > 0) sum += (sum ? '   ' : '') + price(d.price);
            x.clearRect(0, 0, c.width, c.height);
            x.letterSpacing = '-1px';
            x.font = '500 ' + f + 'px Onest, Inter, sans-serif';
            if (x.measureText(name).width > c.width - L - 24) name = d.tk;
            var nf = x.font, nw = x.measureText(name).width;
            x.letterSpacing = '0px';
            x.font = '400 ' + (f * 0.86) + 'px Onest, Inter, sans-serif';
            t.tw = (L + Math.max(nw, x.measureText(sum).width)) / 150;
            turn(t, t.cx, t.cz);
            L += t.ox * 150;
            x.fillStyle = d.chg < 0 ? '#e39a88' : '#93cdb3';
            x.fillText(sum, L, c.height - 54);
            x.letterSpacing = '-1px';
            x.font = nf;
            x.fillStyle = '#e3e8ea';
            x.fillText(name, L, c.height - 52 - f * 1.02);
            t.p.position.z = t.h / 2 - (t.h - t.zr) / 2 - t.oz;
            t.tx.needsUpdate = true;
        }

        function isOwn(t) { return !!(own && own[D[t.i].tk]); }
        function goal(t) {
            return heightOf(D[t.i], t.i) + (isOwn(t) ? 0.35 : 0) + (t.i === act ? 0.45 : 0) + (t === hov ? 0.14 : 0);
        }

        // ---------- кадр и подписи ----------
        var eye = new T.Vector3(0, 17.5, 15.5), look = new T.Vector3(0, 0, 0.6), scale = 1;
        function size() {
            var w = innerWidth, h = innerHeight, a = w / h;
            rd.setPixelRatio(Math.min(devicePixelRatio || 1, 2) * scale);
            rd.setSize(w, h, false);
            cam.aspect = a;
            cam.fov = a > 1.9 ? 26 : a > 1.2 ? 32 : 42;
            cam.updateProjectionMatrix();
            go();
        }

        // Подпись не должна прятаться за соседним блоком повыше
        var p0 = new T.Vector3(), dir = new T.Vector3(), up = new T.Vector3(0, 1, 0);
        function clear(t) {
            return [0.4, t.tw].every(function (x) {
                var px = t.o.position.x - t.w / 2 + t.ox + x, pz = t.o.position.z + t.h / 2 - t.oz - 0.3, y = goal(t);
                p0.set(px, y, pz).applyMatrix4(map.matrixWorld);
                dir.copy(cam.position).sub(p0).normalize().applyAxisAngle(up, -map.rotation.y);
                if (dir.y <= 0) return true;
                return tiles.every(function (n) {
                    var rise = goal(n) - y;
                    if (n === t || rise <= 0) return true;
                    for (var s = 1; s <= 6; s++) {
                        var k = rise / dir.y * s / 6;
                        if (Math.abs(px + dir.x * k - n.o.position.x) < n.w / 2 &&
                            Math.abs(pz + dir.z * k - n.o.position.z) < n.h / 2) return false;
                    }
                    return true;
                });
            });
        }

        // Подписи живут только по краям: где под ними нет ни текста страницы
        // (узлы с data-b), ни затемнения вокруг входа.
        function place() {
            var iw = innerWidth, ih = innerHeight, v = new T.Vector3();
            cam.position.copy(eye); cam.lookAt(look); cam.updateMatrixWorld(); map.updateMatrixWorld();
            var busy = [].filter.call(document.querySelectorAll('#hlCover [data-b]'), function (e) { return e.offsetParent; })
                .map(function (e) { return e.getBoundingClientRect(); });
            function fits(t) {
                var X = [], Y = [];
                [[0.35, 1.1], [0.35, 0.2], [t.tw, 1.1], [t.tw, 0.2]].forEach(function (c) {
                    v.set(t.o.position.x - t.w / 2 + t.ox + c[0], goal(t), t.o.position.z + t.h / 2 - t.oz - c[1])
                        .applyMatrix4(map.matrixWorld).project(cam);
                    X.push((v.x + 1) / 2 * iw); Y.push((1 - v.y) / 2 * ih);
                });
                var x0 = Math.min.apply(null, X) - 22, x1 = Math.max.apply(null, X) + 22,
                    y0 = Math.min.apply(null, Y) - 14, y1 = Math.max.apply(null, Y) + 14;
                var dx = (Math.max(x0, Math.min(x1, iw / 2)) / iw - 0.5) / 0.3,
                    dy = (Math.max(y0, Math.min(y1, ih * 0.53)) / ih - 0.53) / 0.44;
                return !(x0 < 0 || x1 > iw || y0 < 84 || y1 > ih - 56 || Math.hypot(dx, dy) < 1 ||
                    busy.some(function (r) { return x1 > r.left && x0 < r.right && y1 > r.top && y0 < r.bottom; }) ||
                    !clear(t));
            }
            tiles.forEach(function (t) {
                if (!t.p) return;
                // Нынешний угол — первым: подпись не прыгает, пока её видно
                t.lab = [[t.cx, t.cz], [0, 0], [1, 0], [0, 1], [1, 1]].some(function (c) {
                    turn(t, c[0], c[1]);
                    if (!fits(t)) return false;
                    if (c[0] !== t.cx || c[1] !== t.cz) { t.cx = c[0]; t.cz = c[1]; t.la = 0; write(t); }
                    return true;
                }) ? 1 : 0;
                if (!t.lab) turn(t, t.cx, t.cz);
            });
        }

        // ---------- курсор и клавиатура ----------
        var ptr = new T.Vector2(), sm = new T.Vector2(), ray = new T.Raycaster();
        var plane = new T.Plane(new T.Vector3(0, 1, 0), -0.9), hit = new T.Vector3();
        var meshes = tiles.map(function (t) { return t.o; });
        function aim(e) { ptr.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); }
        function under() {
            ray.setFromCamera(ptr, cam);
            var h = ray.intersectObjects(meshes, false)[0], t = h && h.object.userData;
            return t && t.lab ? t : null;           // без подписи выбирать нечего
        }
        addEventListener('pointermove', function (e) {
            if (e.pointerType === 'touch' || !opts.active()) return;
            aim(e);
            hov = e.target === cv ? under() : null;
            cv.style.cursor = hov ? 'pointer' : '';
            wake();
        }, { passive: true });
        cv.addEventListener('click', function (e) { aim(e); var t = under(); if (t) opts.onPick(t.i); });
        cv.addEventListener('keydown', function (e) {
            var s = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
            if (!s) return;
            e.preventDefault();
            var l = tiles.filter(function (t) { return t.lab; }).map(function (t) { return t.i; });
            if (l.length) opts.onPick(l[(l.indexOf(act) + (act < 0 && s < 0 ? 0 : s) + l.length) % l.length], true);
        });

        // ---------- цикл ----------
        var last = performance.now(), time = 0, raf = 0, still = 0, slow = 0, seen = 0, lost = false;
        function frame(now) {
            raf = 0;
            if (lost || document.hidden || !opts.active()) return;   // разбудит wake()
            var real = Math.max(0, (now - last) / 1000), dt = Math.min(0.05, real), moving = false;
            last = now; time += dt;

            // Слабая видеокарта: один-два раза снижаем разрешение, а не плавность
            if (real < 0.3 && ++seen > 20) {
                slow = slow * 0.95 + real * 0.05;
                if (seen > 60 && slow > 0.03 && scale > 0.6) { scale -= 0.2; seen = 0; slow = 0; size(); }
            }

            sm.lerp(ptr, calm ? 1 : 1 - Math.exp(-dt * 2.6));
            if (sm.distanceTo(ptr) > 0.002) moving = true;
            var k = calm ? 0 : 1;
            cam.position.set(eye.x + sm.x * 0.8 * k, eye.y - sm.y * 0.5 * k, eye.z);
            cam.lookAt(look); cam.updateMatrixWorld();
            ray.setFromCamera(sm, cam);
            if (ray.ray.intersectPlane(plane, hit)) lamp.position.set(hit.x, 6.5, hit.z - 1.5);

            function ease(a, b, s) {
                if (Math.abs(b - a) > 0.004) moving = true;
                return a + (b - a) * (calm ? 1 : Math.min(1, dt * s));
            }
            // Пока блоки поднимаются, соседи перекрывают подписи — ждём, когда встанут
            var settled = calm || time > 1.9;
            if (!settled) moving = true;
            tiles.forEach(function (t) {
                var y = goal(t), mine = isOwn(t), on = t.i === act;
                if (calm) t.o.position.y = y;
                else if (time > t.t0) {
                    t.v += ((y - t.o.position.y) * 30 - t.v * 9.5) * dt;
                    t.o.position.y += t.v * dt;
                    if (Math.abs(t.v) > 0.004 || Math.abs(y - t.o.position.y) > 0.004) moving = true;
                } else moving = true;
                t.hov = ease(t.hov, t === hov ? 1 : 0, 8);
                t.dim = ease(t.dim, own && !mine ? 1 : 0, 4);
                t.ring = ease(t.ring, on && t.lab ? 1 : 0, 5);
                t.la = ease(t.la, settled ? t.lab : 0, 5);
                t.u.uR.value = t.ring;
                t.m.color.setHex(BASE).multiplyScalar(1 + t.hov * 0.5 - t.dim * 0.35);
                if (t.p) t.p.material.opacity = t.la * (mine || on || t === hov ? 0.95 : 0.62);
            });
            rd.render(scene, cam);
            still = moving ? 0 : still + 1;
            if (still < 8) raf = requestAnimationFrame(frame);
        }
        function wake() {
            if (raf || lost) return;
            last = performance.now();
            still = 0;
            raf = requestAnimationFrame(frame);
        }
        function go() { place(); wake(); }

        addEventListener('resize', size);
        document.addEventListener('visibilitychange', function () { if (!document.hidden) wake(); });
        // Видеокарта отобрала контекст: возвращаем готовый кадр, страница живёт дальше
        cv.addEventListener('webglcontextlost', function () { lost = true; cv.hidden = true; if (opts.onLost) opts.onLost(); });

        size();
        return {
            // Свежие цены: блоки спокойно доезжают до новой высоты, без вспышек
            data: function (items) {
                var by = {};
                items.forEach(function (d) { by[d.tk] = d; });
                D.forEach(function (d) { var n = by[d.tk]; if (n) { d.chg = n.chg; d.price = n.price; } });
                tiles.forEach(write);
                go();
            },
            pick: function (i) {
                var was = act;
                act = i;
                tiles.forEach(function (t) { if (t.i === was || t.i === i) write(t); });
                go();
            },
            user: function (tickers) { own = tickers; go(); },   // { SBER: 1, … } или null
            place: go,
            wake: wake
        };
    }

    window.homeScene = { start: start, pct: pct, price: price };
})();
