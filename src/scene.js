/* Студия для YouTube — сцена ролика.
   Рисует один кадр: картинка + «дыхание», дрейф, свечение в такт звуку, частицы, волна, титр.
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

  /* уменьшение вдвое по шагам — без «лесенки» на больших фото с телефона */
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

  function make(img, W, H, cfg) {
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    var asp = iw / ih, tasp = W / H;
    var fit = cfg.fit === 'cover' || cfg.fit === 'contain' ? cfg.fit : (Math.abs(asp / tasp - 1) > 0.12 ? 'contain' : 'cover');
    var s0 = fit === 'cover' ? Math.max(W / iw, H / ih) : Math.min(W / iw, H / ih);
    var HEAD = 1.15;                                   // запас на увеличение при «дыхании» и дрейфе
    var dw = iw * s0, dh = ih * s0;                    // размер картинки на экране при масштабе 1
    var fg = scaleTo(img, iw, ih, Math.min(iw, dw * HEAD), Math.min(ih, dh * HEAD));

    /* мягкий фон за вертикальной / узкой картинкой: размытая увеличенная копия, затемнённая */
    var bg = null;
    if (fit === 'contain') {
      var sw0 = Math.max(24, Math.round(W / 24)), sh0 = Math.max(24, Math.round(H / 24));
      var ss = Math.max(sw0 / iw, sh0 / ih), tiny = scaleTo(img, iw, ih, iw * ss, ih * ss);
      var small = mk(sw0, sh0), sm = small.getContext('2d'); sm.imageSmoothingEnabled = true; sm.imageSmoothingQuality = 'high';
      sm.drawImage(tiny, (sw0 - tiny.width) / 2, (sh0 - tiny.height) / 2);
      var mid = mk(Math.round(W / 4), Math.round(H / 4)), mx = mid.getContext('2d'); mx.imageSmoothingEnabled = true; mx.imageSmoothingQuality = 'high';
      mx.drawImage(small, 0, 0, mid.width, mid.height);
      bg = mk(W, H); var bx = bg.getContext('2d'); bx.imageSmoothingEnabled = true; bx.imageSmoothingQuality = 'high';
      bx.drawImage(mid, 0, 0, W, H);
      bx.fillStyle = 'rgba(20,14,12,0.46)'; bx.fillRect(0, 0, W, H);
    }

    /* виньетка */
    var vig = null;
    if (cfg.vignette) {
      vig = mk(W, H); var vx = vig.getContext('2d');
      var g = vx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(10,6,12,0.55)'); vx.fillStyle = g; vx.fillRect(0, 0, W, H);
    }

    /* «светлячок» — спрайт для частиц */
    var spr = mk(64, 64), sx = spr.getContext('2d'), sg = sx.createRadialGradient(32, 32, 0, 32, 32, 32);
    sg.addColorStop(0, 'rgba(255,248,225,1)'); sg.addColorStop(0.25, 'rgba(255,225,170,0.55)'); sg.addColorStop(1, 'rgba(255,210,150,0)');
    sx.fillStyle = sg; sx.fillRect(0, 0, 64, 64);

    var parts = [], r = rng(7), n = cfg.particles ? Math.round(cfg.partCount) : 0;
    for (var i = 0; i < n; i++) parts.push({ x: r(), y: r(), v: 0.010 + r() * 0.022, a: 0.01 + r() * 0.03, f: 0.15 + r() * 0.5, p: r() * TAU, s: 0.012 + r() * 0.03, tw: 0.4 + r() * 0.9 });

    var minS = Math.min(W, H);
    var titleLines = [];
    if (cfg.title) {
      var tx = mk(8, 8).getContext('2d'); tx.font = '600 ' + Math.round(H * 0.07) + 'px "Cormorant Garamond", Georgia, serif';
      var words = String(cfg.title).split(/\s+/), line = '', maxW = W * 0.82;
      words.forEach(function (w) { var t = line ? line + ' ' + w : w; if (tx.measureText(t).width > maxW && line) { titleLines.push(line); line = w; } else line = t; });
      if (line) titleLines.push(line); titleLines = titleLines.slice(0, 3);
    }

    function draw(ctx, t, lv) {
      lv = clamp(lv || 0, 0, 1);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      if (bg) ctx.drawImage(bg, 0, 0); else { ctx.fillStyle = '#0c0a0c'; ctx.fillRect(0, 0, W, H); }
      var T = Math.max(3, cfg.breathSec || 10);
      var br = cfg.breath ? 0.5 - 0.5 * Math.cos(TAU * t / T) : 0.5;        // 0 — выдох, 1 — вдох
      var z = 1 + (cfg.breath ? (cfg.breathAmp || 3) / 100 * br : 0) + (cfg.drift ? 0.045 * (0.5 - 0.5 * Math.cos(TAU * t / 150)) : 0);
      var px = cfg.drift ? Math.sin(TAU * t / 97) * W * 0.006 : 0, py = cfg.drift ? Math.cos(TAU * t / 131) * H * 0.005 : 0;
      var zw = dw * z, zh = dh * z;
      if (cfg.sway) {
        /* колыхание: картинка делится на тонкие горизонтальные полоски, и они плавно покачиваются волной, как ткань на ветру */
        z += 0.012; zw = dw * z; zh = dh * z;
        var amp = (cfg.swayAmp == null ? 40 : cfg.swayAmp) / 100 * W * 0.0075, N = 56, dx0 = W / 2 - zw / 2 + px, dy0 = H / 2 - zh / 2 + py;
        var sh = fg.height / N, dh2 = zh / N;
        for (var si = 0; si < N; si++) {
          var u = si / N, off = Math.sin(TAU * (u * 1.6 + t / 7)) * amp + Math.sin(TAU * (u * 3.1 - t / 11) + 1.3) * amp * 0.45;
          ctx.drawImage(fg, 0, si * sh, fg.width, sh + 0.5, dx0 + off, dy0 + si * dh2, zw, dh2 + 1);
        }
      } else ctx.drawImage(fg, W / 2 - zw / 2 + px, H / 2 - zh / 2 + py, zw, zh);
      if (vig) ctx.drawImage(vig, 0, 0);

      if (cfg.glow) {
        var gp = clamp((cfg.glowPower == null ? 50 : cfg.glowPower) / 100, 0, 1);
        var a = (0.05 + 0.13 * br) * gp + lv * 0.32 * gp;
        if (a > 0.002) {
          ctx.globalCompositeOperation = 'screen';
          var rg = ctx.createRadialGradient(W / 2, H * 0.46, 0, W / 2, H * 0.46, Math.max(W, H) * (0.42 + 0.08 * br + 0.1 * lv));
          rg.addColorStop(0, 'rgba(255,228,185,' + a.toFixed(3) + ')'); rg.addColorStop(1, 'rgba(255,228,185,0)');
          ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
        }
      }
      if (parts.length) {
        ctx.globalCompositeOperation = 'lighter';
        for (var i = 0; i < parts.length; i++) {
          var q = parts[i], yy = frac(q.y - q.v * t), xx = q.x + Math.sin(t * q.f + q.p) * q.a;
          var edge = Math.min(1, yy * 5, (1 - yy) * 5), tw = 0.5 + 0.5 * Math.sin(q.p + t * q.tw);
          var al = edge * (0.18 + 0.5 * tw) * (0.7 + 0.5 * lv);
          if (al < 0.01) continue;
          var sz = q.s * minS * (1 + 0.5 * lv);
          ctx.globalAlpha = clamp(al, 0, 1);
          ctx.drawImage(spr, frac(xx) * W - sz, (1 - yy) * H - sz, sz * 2, sz * 2);
        }
        ctx.globalAlpha = 1;
      }
      if (cfg.wave) {
        ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (var k = 0; k < 3; k++) {
          ctx.beginPath();
          var amp = H * (0.004 + 0.03 * lv) * (1 - k * 0.25), y0 = H * 0.9 - k * H * 0.006;
          for (var x = 0; x <= W; x += 8) {
            var u = x / W, env = Math.sin(Math.PI * u);
            var y = y0 + env * amp * (Math.sin(u * 9 + t * (0.9 + k * 0.35) + k) + 0.5 * Math.sin(u * 17 - t * 1.3 + k * 2));
            if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = 'rgba(255,236,205,' + (0.35 - k * 0.09) + ')'; ctx.lineWidth = Math.max(1.5, H / 420) * (1 - k * 0.2); ctx.stroke();
        }
      }
      ctx.globalCompositeOperation = 'source-over';
      if (titleLines.length) {
        var ts = Math.max(1, cfg.titleSec || 10), al2 = t < 1 ? 0 : t < 2.5 ? (t - 1) / 1.5 : t < ts - 2 ? 1 : t < ts ? (ts - t) / 2 : 0;
        if (al2 > 0.01) {
          var fs = Math.round(H * 0.07); ctx.globalAlpha = al2; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.font = '600 ' + fs + 'px "Cormorant Garamond", Georgia, serif';
          ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = fs * 0.35; ctx.fillStyle = '#fff6e8';
          var y1 = H * 0.5 - (titleLines.length - 1) * fs * 0.6;
          titleLines.forEach(function (ln, i) { ctx.fillText(ln, W / 2, y1 + i * fs * 1.2); });
          ctx.shadowBlur = 0; ctx.shadowColor = 'transparent'; ctx.globalAlpha = 1;
        }
      }
    }
    return { draw: draw, W: W, H: H, fit: fit };
  }
  return { make: make };
})();
if (typeof module !== 'undefined') module.exports = VScene;
