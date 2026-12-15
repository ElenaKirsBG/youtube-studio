/* Студия для YouTube — сцена ролика.
   Рисует кадр: несколько картинок / видео-фрагментов с плавным переходом по времени + движение
   (дыхание по ритму, пульс сердца, колыхание, круги по воде, свечение, светлячки) + подписи.
   Один и тот же код рисует живое превью и кадры готового видео. © Елена Кирсанова */
var VScene = (function () {
  var TAU = Math.PI * 2;
  function mk(w, h) {
    if (typeof VScene_mk === 'function') return VScene_mk(w, h);
    var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c;
  }
  function rng(seed) { var s = (seed >>> 0) || 1; return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function frac(x) { return x - Math.floor(x); }
  function sm(x) { x = clamp(x, 0, 1); return 0.5 - 0.5 * Math.cos(Math.PI * x); }
  var GC = { warm: [255, 228, 185], white: [255, 252, 245], gold: [255, 206, 110], blue: [160, 200, 255], pink: [255, 185, 225], green: [185, 255, 200] };

  /* ----- шрифты для подписей (Google Fonts подгружаются при открытии вкладки «Ролик», остальные — системные) ----- */
  var FONTS = {
    sans:       { n: 'Системный (как в Инстаграме)', css: '-apple-system,"SF Pro Display","Helvetica Neue",Arial,sans-serif', w: 700 },
    montserrat: { n: 'Montserrat', css: '"Montserrat",Arial,sans-serif', w: 700, gf: 1 },
    oswald:     { n: 'Oswald (узкий)', css: '"Oswald","Arial Narrow",Arial,sans-serif', w: 600, gf: 1 },
    playfair:   { n: 'Playfair (элегантный)', css: '"Playfair Display",Georgia,serif', w: 700, gf: 1 },
    cormorant:  { n: 'Cormorant (тонкий)', css: '"Cormorant Garamond",Georgia,serif', w: 600, gf: 1 },
    yeseva:     { n: 'Yeseva (заголовочный)', css: '"Yeseva One",Georgia,serif', w: 400, gf: 1 },
    lobster:    { n: 'Lobster (плавный)', css: '"Lobster",cursive', w: 400, gf: 1 },
    pacifico:   { n: 'Pacifico (кисть)', css: '"Pacifico",cursive', w: 400, gf: 1 },
    marck:      { n: 'Marck Script (каллиграфия)', css: '"Marck Script","Snell Roundhand",cursive', w: 400, gf: 1 },
    caveat:     { n: 'Caveat (от руки)', css: '"Caveat","Bradley Hand",cursive', w: 700, gf: 1 },
    amatic:     { n: 'Amatic (рукописный)', css: '"Amatic SC","Marker Felt",cursive', w: 700, gf: 1 },
    comfortaa:  { n: 'Comfortaa (округлый)', css: '"Comfortaa",Arial,sans-serif', w: 700, gf: 1 },
    georgia:    { n: 'Georgia (с засечками)', css: 'Georgia,"Times New Roman",serif', w: 700 },
    typewriter: { n: 'Печатная машинка', css: '"American Typewriter","Courier New",Courier,monospace', w: 700 }
  };
  function easeBack(x) { x = clamp(x, 0, 1); var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }
  function capNorm(c, W, H) {
    var st = c.style, col = c.color;
    if (st === 'yellow') { st = 'shadow'; col = col || '#ffe36b'; }
    var sz = typeof c.size === 'number' ? c.size : ({ s: 4.2, m: 5.6, l: 7.8 }[c.size] || 5.6);
    return { font: c.font || 'sans', size: sz, style: st || 'shadow', color: col || (st === 'marker' ? '#111111' : '#ffffff'),
      bg: c.bg || (st === 'marker' ? '#ffe36b' : st === 'neon' ? '#ff3da6' : '#000000'), align: c.align || 'center', anim: c.anim || 'fade', upper: !!c.upper,
      y: c.y != null ? c.y : (c.pos === 'top' ? 14 : c.pos === 'center' ? 50 : (H > W ? 76 : 84)) };
  }

  /* ----- ритмы ----- */
  function pattern(c) {
    switch (c.breathPat) {
      case '478': return [4, 7, 8, 0];
      case 'box': return [4, 4, 4, 4];
      case 'coh': return [5.5, 0, 5.5, 0];
      case 'custom': return [+c.bIn || 0, +c.bH1 || 0, +c.bOut || 0, +c.bH2 || 0];
      default: return null;
    }
  }
  function breath(t, c) {
    var p = pattern(c);
    if (!p || (p[0] + p[1] + p[2] + p[3]) < 1) { var T = Math.max(3, c.breathSec || 10); return { b: 0.5 - 0.5 * Math.cos(TAU * t / T), ph: Math.sin(TAU * t / T) > 0 ? 'вдох' : 'выдох' }; }
    var tot = p[0] + p[1] + p[2] + p[3], u = t % tot;
    if (u < p[0]) return { b: sm(u / p[0]), ph: 'вдох' }; u -= p[0];
    if (u < p[1]) return { b: 1, ph: 'пауза' }; u -= p[1];
    if (u < p[2]) return { b: 1 - sm(u / p[2]), ph: 'выдох' };
    return { b: 0, ph: 'пауза' };
  }
  function pulse(t, bpm) { var ph = frac(t * Math.max(20, bpm) / 60); function g(x, w) { return Math.exp(-(x * x) / (w * w)); } return Math.max(g(ph, 0.06), 0.65 * g(ph - 0.28, 0.07)); }

  /* уменьшение вдвое по шагам — без «лесенки» на больших фото */
  function scaleTo(src, sw, sh, tw, th) {
    tw = Math.max(1, Math.round(tw)); th = Math.max(1, Math.round(th));
    var cur = src, cw = sw, ch = sh;
    while (cw / 2 > tw && ch / 2 > th) {
      var nw = Math.max(tw, Math.floor(cw / 2)), nh = Math.max(th, Math.floor(ch / 2));
      var c = mk(nw, nh), x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
      x.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh); cur = c; cw = nw; ch = nh;
    }
    var out = mk(tw, th), ox = out.getContext('2d'); ox.imageSmoothingEnabled = true; ox.imageSmoothingQuality = 'high';
    ox.drawImage(cur, 0, 0, cw, ch, 0, 0, tw, th);
    return out;
  }

  /* ----- один слой: картинка или кадр видео ----- */
  function layer(src, W, H, cfg) {
    var isV = src.tagName === 'VIDEO';
    var iw = isV ? src.videoWidth : (src.naturalWidth || src.width), ih = isV ? src.videoHeight : (src.naturalHeight || src.height);
    iw = iw || 16; ih = ih || 9;
    var asp = iw / ih, tasp = W / H;
    var fit = cfg.fit === 'cover' || cfg.fit === 'contain' ? cfg.fit : (Math.abs(asp / tasp - 1) > 0.12 ? 'contain' : 'cover');
    var s0 = fit === 'cover' ? Math.max(W / iw, H / ih) : Math.min(W / iw, H / ih);
    var dw = iw * s0, dh = ih * s0;
    var fw = Math.max(2, Math.round(Math.min(iw, dw * 1.3))), fh = Math.max(2, Math.round(fw * ih / iw));
    var fg, fx;
    if (isV) { fg = mk(fw, fh); fx = fg.getContext('2d'); fx.imageSmoothingEnabled = true; fx.imageSmoothingQuality = 'high'; }
    else fg = scaleTo(src, iw, ih, fw, fh);

    var bg = null, small, sm0, mid, mx, bx, sw0, sh0;
    if (fit === 'contain') {
      sw0 = Math.max(24, Math.round(W / 24)); sh0 = Math.max(24, Math.round(H / 24));
      small = mk(sw0, sh0); sm0 = small.getContext('2d'); sm0.imageSmoothingEnabled = true; sm0.imageSmoothingQuality = 'high';
      mid = mk(Math.round(W / 4), Math.round(H / 4)); mx = mid.getContext('2d'); mx.imageSmoothingEnabled = true; mx.imageSmoothingQuality = 'high';
      bg = mk(W, H); bx = bg.getContext('2d'); bx.imageSmoothingEnabled = true; bx.imageSmoothingQuality = 'high';
    }
    function updBg() {
      var ss = Math.max(sw0 / iw, sh0 / ih), tw = iw * ss, th = ih * ss;
      if (isV) sm0.drawImage(src, (sw0 - tw) / 2, (sh0 - th) / 2, tw, th);
      else { var tiny = scaleTo(src, iw, ih, tw, th); sm0.drawImage(tiny, (sw0 - tiny.width) / 2, (sh0 - tiny.height) / 2); }
      mx.drawImage(small, 0, 0, mid.width, mid.height); bx.drawImage(mid, 0, 0, W, H);
      bx.fillStyle = 'rgba(20,14,12,0.46)'; bx.fillRect(0, 0, W, H);
    }
    if (bg && !isV) updBg();

    return {
      isVideo: isV,
      update: function () { if (!isV) return; try { fx.drawImage(src, 0, 0, fw, fh); if (bg) updBg(); } catch (e) {} },
      drawBase: function (ctx, t, m, alpha) {
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = alpha;
        if (bg) ctx.drawImage(bg, 0, 0);
        var z = m.z, zw = dw * z, zh = dh * z, dx0 = W / 2 - zw / 2 + m.px, dy0 = H / 2 - zh / 2 + m.py;
        if (m.amp > 0.2) {
          var N = 56, sh = fg.height / N, dh2 = zh / N;
          for (var si = 0; si < N; si++) {
            var u = si / N, off = Math.sin(TAU * (u * 1.6 + t / 7)) * m.amp + Math.sin(TAU * (u * 3.1 - t / 11) + 1.3) * m.amp * 0.45;
            ctx.drawImage(fg, 0, si * sh, fg.width, Math.min(sh + 0.5, fg.height - si * sh), dx0 + off, dy0 + si * dh2, zw, dh2 + 1);
          }
        } else ctx.drawImage(fg, dx0, dy0, zw, zh);
        ctx.globalAlpha = 1;
      }
    };
  }

  /* ----- сборщик кадра ----- */
  function make(W, H, cfg) {
    var scenes = [], xf = 2, capsGet = function () { return []; };
    var minS = Math.min(W, H);

    var vig = null;
    if (cfg.vignette) {
      vig = mk(W, H); var vx = vig.getContext('2d');
      var g = vx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(10,6,12,0.55)'); vx.fillStyle = g; vx.fillRect(0, 0, W, H);
    }
    var spr = mk(64, 64), sx = spr.getContext('2d'), sg = sx.createRadialGradient(32, 32, 0, 32, 32, 32);
    sg.addColorStop(0, 'rgba(255,248,225,1)'); sg.addColorStop(0.25, 'rgba(255,225,170,0.55)'); sg.addColorStop(1, 'rgba(255,210,150,0)');
    sx.fillStyle = sg; sx.fillRect(0, 0, 64, 64);

    var parts = [];
    function buildParts() {
      var r = rng(7), n = cfg.particles ? Math.round(cfg.partCount || 0) : 0; parts = [];
      for (var i = 0; i < n; i++) parts.push({ x: r(), y: r(), v: 0.010 + r() * 0.022, a: 0.01 + r() * 0.03, f: 0.15 + r() * 0.5, p: r() * TAU, s: 0.012 + r() * 0.03, tw: 0.4 + r() * 0.9 });
    }
    buildParts();

    var titleLines = [];
    if (cfg.title) {
      var tx = mk(8, 8).getContext('2d'); tx.font = '600 ' + Math.round(minS * 0.07 * (W >= H ? 1 : 1.3)) + 'px "Cormorant Garamond", Georgia, serif';
      var words = String(cfg.title).split(/\s+/), line = '', maxW = W * 0.82;
      words.forEach(function (w) { var t = line ? line + ' ' + w : w; if (tx.measureText(t).width > maxW && line) { titleLines.push(line); line = w; } else line = t; });
      if (line) titleLines.push(line); titleLines = titleLines.slice(0, 4);
    }

    function active(t) {
      var i = 0; for (var k = 0; k < scenes.length; k++) if (scenes[k].start <= t) i = k;
      var j = -1, a = 0;
      if (i + 1 < scenes.length && t > scenes[i + 1].start - xf) { j = i + 1; a = sm((t - (scenes[i + 1].start - xf)) / Math.max(0.05, xf)); }
      return { i: i, j: j, a: a };
    }
    function vtime(s, t) {
      var vt = Math.max(0, t - s.start), d = s.dur;
      if (!(d > 0.2)) return 0;
      var mode = s.mode || 'loop';
      if (mode === 'once') return Math.min(vt, d - 0.05);
      if (mode === 'pingpong') { var p = vt % (2 * d); vt = p < d ? p : 2 * d - p; return clamp(vt, 0, d - 0.05); }
      return Math.min(vt % d, d - 0.05);
    }
    function seekVideo(s, t) {
      var v = s.src, want = vtime(s, t);
      return new Promise(function (res) {
        if (v.readyState >= 2 && Math.abs(v.currentTime - want) < 0.002) return res();
        var done = false; function fin() { if (done) return; done = true; v.removeEventListener('seeked', fin); res(); }
        v.addEventListener('seeked', fin); v.currentTime = want; setTimeout(fin, 2000);
      });
    }
    function prepare(t, live) {
      if (!scenes.length) return null;
      var ac = active(t), need = [ac.i]; if (ac.j >= 0) need.push(ac.j);
      var jobs = [];
      scenes.forEach(function (s, k) {
        if (!s.layer.isVideo) return;
        var on = need.indexOf(k) >= 0;
        if (!on) { if (live && !s.src.paused) s.src.pause(); return; }
        if (live && (s.mode || 'loop') === 'loop') {
          s.src.loop = true;
          if (s.src.paused) { try { s.src.currentTime = vtime(s, t); } catch (e) {} s.src.play().catch(function () {}); }
        } else { if (live && !s.src.paused) s.src.pause(); jobs.push(seekVideo(s, t)); }
      });
      function upd() { need.forEach(function (k) { if (scenes[k].layer.isVideo) scenes[k].layer.update(); }); }
      if (!jobs.length) { upd(); return null; }
      return Promise.all(jobs).then(upd);
    }

    function motion(t, lv) {
      var B = breath(t, cfg), z = 1;
      if (cfg.breath) z += (cfg.breathAmp || 0) / 100 * B.b;
      var pu = cfg.pulse ? pulse(t, cfg.pulseBpm || 60) : 0;
      if (cfg.pulse) z += (cfg.pulseAmp || 0) / 100 * pu;
      if (cfg.drift) z += 0.045 * (0.5 - 0.5 * Math.cos(TAU * t / 150));
      var amp = cfg.sway ? (cfg.swayAmp == null ? 40 : cfg.swayAmp) / 100 * W * 0.015 : 0;
      if (cfg.sway) z += 2 * amp / W + 0.004;
      return { z: z, b: cfg.breath ? B.b : 0.5, ph: B.ph, pu: pu, amp: amp,
        px: cfg.drift ? Math.sin(TAU * t / 97) * W * 0.006 : 0, py: cfg.drift ? Math.cos(TAU * t / 131) * H * 0.005 : 0 };
    }

    function drawCaps(ctx, t) {
      var caps = capsGet(); if (!caps || !caps.length) return;
      caps.forEach(function (c0) {
        if (!c0.text || t < c0.start || t > c0.end) return;
        var c = capNorm(c0, W, H), tin = t - c0.start, tout = c0.end - t;
        var fa = Math.min(1, tin / 0.3, tout / 0.3); if (fa <= 0) return;
        var F = FONTS[c.font] || FONTS.sans, fs = Math.max(10, Math.round(minS * c.size / 100));
        ctx.font = F.w + ' ' + fs + 'px ' + F.css;
        var text = c.upper ? String(c0.text).toUpperCase() : String(c0.text), lines = [], maxW = W * 0.86;
        text.split('\n').forEach(function (para) {
          var line = ''; para.split(/\s+/).forEach(function (w) { var tt = line ? line + ' ' + w : w; if (ctx.measureText(tt).width > maxW && line) { lines.push(line); line = w; } else line = tt; });
          lines.push(line);
        });
        var shown = lines;
        if (c.anim === 'typewriter') {                                    // буквы появляются по одной
          var total = lines.join('').length, prog = clamp(tin / Math.min(2.5, Math.max(0.5, (c0.end - c0.start) * 0.5)), 0, 1), cnt = Math.floor(total * prog);
          shown = lines.map(function (l) { var k = Math.min(l.length, Math.max(0, cnt)); cnt -= l.length; return l.slice(0, k); });
        }
        var lh = fs * 1.26, bh = lines.length * lh, ay = H * c.y / 100, ax = c.align === 'left' ? W * 0.07 : c.align === 'right' ? W * 0.93 : W / 2;
        var dy = 0, sc = 1;
        if (c.anim === 'slide') dy = (1 - sm(tin / 0.45)) * H * 0.05;
        if (c.anim === 'pop') sc = 0.7 + 0.3 * easeBack(tin / 0.4);
        ctx.save(); ctx.translate(ax, ay + dy); ctx.scale(sc, sc);
        ctx.globalAlpha = c.anim === 'none' ? 1 : fa; ctx.textBaseline = 'middle'; ctx.textAlign = c.align === 'left' ? 'left' : c.align === 'right' ? 'right' : 'center';
        ctx.font = F.w + ' ' + fs + 'px ' + F.css;
        var y0 = -bh / 2 + lh / 2;
        function rx(w) { return c.align === 'left' ? 0 : c.align === 'right' ? -w : -w / 2; }
        function rrect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
        if (c.style === 'plate') {
          var mw = 0; lines.forEach(function (l) { mw = Math.max(mw, ctx.measureText(l).width); });
          var pw = mw + fs * 1.0, ph = bh + fs * 0.5; ctx.save(); ctx.globalAlpha *= 0.62; ctx.fillStyle = c.bg; rrect(rx(mw) - fs * 0.5, -ph / 2, pw, ph, fs * 0.4); ctx.fill(); ctx.restore();
          ctx.fillStyle = c.color;
        } else if (c.style === 'marker') {                                 // маркер: цветной фон за каждой строкой
          ctx.fillStyle = c.bg;
          lines.forEach(function (l, i) { var w = ctx.measureText(l).width, pad = fs * 0.28; rrect(rx(w) - pad, y0 + i * lh - lh / 2 + fs * 0.06, w + pad * 2, lh - fs * 0.02, fs * 0.28); ctx.fill(); });
          ctx.fillStyle = c.color;
        } else if (c.style === 'outline') {
          ctx.lineJoin = 'round'; ctx.lineWidth = fs * 0.16; ctx.strokeStyle = c.bg === '#000000' || !c0.bg ? '#000000' : c.bg;
          shown.forEach(function (l, i) { ctx.strokeText(l, 0, y0 + i * lh); });
          ctx.fillStyle = c.color;
        } else if (c.style === 'neon') {
          ctx.fillStyle = c.color; ctx.shadowColor = c.bg; ctx.shadowBlur = fs * 0.9;
          shown.forEach(function (l, i) { ctx.fillText(l, 0, y0 + i * lh); ctx.fillText(l, 0, y0 + i * lh); });
          ctx.shadowBlur = fs * 0.25;
        } else {
          ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = fs * 0.3; ctx.shadowOffsetY = fs * 0.04; ctx.fillStyle = c.color;
        }
        shown.forEach(function (l, i) { ctx.fillText(l, 0, y0 + i * lh); });
        ctx.restore();
        ctx.shadowBlur = 0; ctx.shadowColor = 'transparent'; ctx.shadowOffsetY = 0; ctx.globalAlpha = 1;
      });
    }

    function draw(ctx, t, lv) {
      lv = clamp(lv || 0, 0, 1);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      ctx.fillStyle = '#0c0a0c'; ctx.fillRect(0, 0, W, H);
      var m = motion(t, lv);
      if (scenes.length) {
        var ac = active(t);
        scenes[ac.i].layer.drawBase(ctx, t, m, 1);
        if (ac.j >= 0 && ac.a > 0.003) scenes[ac.j].layer.drawBase(ctx, t, m, ac.a);
      }
      if (vig) ctx.drawImage(vig, 0, 0);

      if (cfg.breath && cfg.bright > 0) {                                  // яркость в такт дыханию
        var bb = cfg.bright / 100, da = (1 - m.b) * bb * 0.7, la = m.b * bb * 0.22;
        if (da > 0.004) { ctx.fillStyle = 'rgba(6,4,10,' + da.toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }
        if (la > 0.004) { ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = 'rgba(255,244,225,' + la.toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over'; }
      }
      var gc = GC[cfg.glowColor] || GC.warm;
      if (cfg.glow) {
        var gp = clamp((cfg.glowPower == null ? 60 : cfg.glowPower) / 100, 0, 1);
        var a = clamp((0.10 + 0.30 * m.b + 0.30 * m.pu) * gp + lv * 0.55 * gp, 0, 0.92);
        if (a > 0.004) {
          ctx.globalCompositeOperation = 'screen';
          var rad = Math.max(W, H) * (0.40 + 0.20 * m.b + 0.12 * lv), cy = H * 0.46;
          var rg = ctx.createRadialGradient(W / 2, cy, 0, W / 2, cy, rad), cs = gc.join(',');
          rg.addColorStop(0, 'rgba(' + cs + ',' + a.toFixed(3) + ')'); rg.addColorStop(0.45, 'rgba(' + cs + ',' + (a * 0.45).toFixed(3) + ')'); rg.addColorStop(1, 'rgba(' + cs + ',0)');
          ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
        }
      }
      if (cfg.ripples) {                                                   // круги по воде
        var R = Math.max(2, cfg.ripSec || 6), ra = (cfg.ripAmp == null ? 40 : cfg.ripAmp) / 100;
        ctx.globalCompositeOperation = 'lighter';
        for (var k = 0; k < 3; k++) {
          var age = (((t - k * R / 3) % R) + R) % R / R, rr = age * Math.max(W, H) * 0.6, al = Math.pow(1 - age, 1.6) * ra * 0.75 * Math.min(1, age * 8);
          if (al < 0.01) continue;
          ctx.beginPath(); ctx.arc(W / 2, H * 0.5, rr, 0, TAU); ctx.lineWidth = Math.max(2, minS * 0.014 * (1 - age * 0.5));
          ctx.strokeStyle = 'rgba(' + gc.join(',') + ',' + al.toFixed(3) + ')'; ctx.stroke();
        }
      }
      if (cfg.particles) {
        if (parts.length !== Math.round(cfg.partCount || 0)) buildParts();
        ctx.globalCompositeOperation = 'lighter';
        for (var i = 0; i < parts.length; i++) {
          var q = parts[i], yy = frac(q.y - q.v * t), xx = q.x + Math.sin(t * q.f + q.p) * q.a;
          var edge = Math.min(1, yy * 5, (1 - yy) * 5), tw = 0.5 + 0.5 * Math.sin(q.p + t * q.tw);
          var al2 = edge * (0.18 + 0.5 * tw) * (0.7 + 0.5 * lv);
          if (al2 < 0.01) continue;
          var sz = q.s * minS * (1 + 0.5 * lv);
          ctx.globalAlpha = clamp(al2, 0, 1);
          ctx.drawImage(spr, frac(xx) * W - sz, (1 - yy) * H - sz, sz * 2, sz * 2);
        }
        ctx.globalAlpha = 1;
      }
      if (cfg.wave) {
        ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (var k2 = 0; k2 < 3; k2++) {
          ctx.beginPath();
          var amp = H * (0.004 + 0.03 * lv) * (1 - k2 * 0.25), y0 = H * 0.9 - k2 * H * 0.006;
          for (var x = 0; x <= W; x += 8) {
            var u = x / W, env = Math.sin(Math.PI * u);
            var y = y0 + env * amp * (Math.sin(u * 9 + t * (0.9 + k2 * 0.35) + k2) + 0.5 * Math.sin(u * 17 - t * 1.3 + k2 * 2));
            if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = 'rgba(255,236,205,' + (0.35 - k2 * 0.09) + ')'; ctx.lineWidth = Math.max(1.5, H / 420) * (1 - k2 * 0.2); ctx.stroke();
        }
      }
      ctx.globalCompositeOperation = 'source-over';
      if (titleLines.length) {
        var ts = Math.max(1, cfg.titleSec || 10), al3 = t < 1 ? 0 : t < 2.5 ? (t - 1) / 1.5 : t < ts - 2 ? 1 : t < ts ? (ts - t) / 2 : 0;
        if (al3 > 0.01) {
          var fs = Math.round(minS * 0.07 * (W >= H ? 1 : 1.3)); ctx.globalAlpha = al3; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.font = '600 ' + fs + 'px "Cormorant Garamond", Georgia, serif';
          ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = fs * 0.35; ctx.fillStyle = '#fff6e8';
          var y1 = H * 0.5 - (titleLines.length - 1) * fs * 0.6;
          titleLines.forEach(function (ln, ii) { ctx.fillText(ln, W / 2, y1 + ii * fs * 1.2); });
          ctx.shadowBlur = 0; ctx.shadowColor = 'transparent'; ctx.globalAlpha = 1;
        }
      }
      drawCaps(ctx, t);
    }

    return {
      W: W, H: H,
      setScenes: function (list, x) {
        scenes = list.map(function (s) { return { src: s.src, kind: s.kind, start: s.start || 0, dur: s.dur || 0, mode: s.mode || 'loop', layer: layer(s.src, W, H, cfg) }; });
        scenes.sort(function (a, b) { return a.start - b.start; }); if (scenes.length) scenes[0].start = Math.min(scenes[0].start, 0);
        xf = x == null ? 2 : x;
      },
      setCapsGetter: function (f) { capsGet = f; },
      prepare: prepare, draw: draw, breath: function (t) { return breath(t, cfg); },
      pauseAll: function () { scenes.forEach(function (s) { if (s.layer.isVideo && !s.src.paused) s.src.pause(); }); }
    };
  }
  return { make: make, breath: breath, fonts: FONTS };
})();
if (typeof module !== 'undefined') module.exports = VScene;
