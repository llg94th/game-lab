// Reel compositor, injected by rec.mjs: game canvas + channel text style + CTA card -> JPEG frame.
// Safe zone (CHANNEL.md): no text in top 120 px, bottom 250 px, right 160 px. Text column centred at x=480.
(function () {
  const W = 1080, H = 1920, CX = 480, MAXW = 820;
  let cfg, comp, ctx, lastSeg = -1, segStart = 0;
  function font(size) { return `900 ${size}px "Arial Black", Impact, sans-serif`; }
  function fitSize(text, size) {
    ctx.font = font(size); const w = ctx.measureText(text).width;
    return w > MAXW ? Math.floor(size * MAXW / w) : size;
  }
  function outlined(text, x, y, size, fill, stroke = '#000') {
    ctx.font = font(size); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(8, size * 0.2); ctx.strokeStyle = stroke; ctx.strokeText(text, x, y);
    ctx.fillStyle = fill; ctx.fillText(text, x, y);
  }
  function popScale(age) {
    if (age < 0) return 0;
    if (age < 0.12) return 0.3 + (age / 0.12) * 0.9;
    if (age < 0.24) return 1.2 - ((age - 0.12) / 0.12) * 0.2;
    return 1;
  }
  function block(item, t) {
    const age = t - item.t0, left = item.t1 - t;
    if (age < 0 || left < 0) return;
    const a = Math.min(1, left / 0.2);
    const size = item.size || 100, gap = size * 1.12;
    const lines = item.lines;
    const y0 = (item.y || 520) - ((lines.length - 1) * gap) / 2;
    lines.forEach((ln, i) => {
      const la = age - i * (item.stagger ?? 0.12);
      const s = popScale(la); if (s <= 0) return;
      const sz = fitSize(ln, size);
      ctx.save(); ctx.globalAlpha = a; ctx.translate(CX, y0 + i * gap); ctx.scale(s, s);
      if (item.bg) {
        ctx.font = font(sz); const w = ctx.measureText(ln).width + 60;
        ctx.fillStyle = item.bg; roundRect(-w / 2, -sz * 0.7, w, sz * 1.4, 24); ctx.fill();
      }
      outlined(ln, 0, 0, sz, i === (item.accent ?? -1) ? cfg.accent : (item.color || '#fff'));
      ctx.restore();
    });
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function label(t) {
    if (!cfg.proto) return;
    ctx.font = '900 34px "Arial Black", Impact, sans-serif';
    const w = ctx.measureText(cfg.proto).width + 44;
    ctx.fillStyle = cfg.accent; roundRect(40, 128, w, 56, 28); ctx.fill();
    ctx.fillStyle = '#000'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(cfg.proto, 62, 157);
  }
  function cta(t) {
    const c = cfg.cta; if (!c || t < c.t0) return;
    const age = t - c.t0;
    ctx.fillStyle = `rgba(5,4,16,${Math.min(0.62, age * 2)})`; ctx.fillRect(0, 0, W, H);
    const s1 = popScale(age), s2 = popScale(age - 0.15), s3 = popScale(age - 0.45);
    const wob = 1 + Math.sin(age * 6) * 0.02;
    if (s1 > 0) { ctx.save(); ctx.translate(CX, 700); ctx.scale(s1 * wob, s1 * wob); outlined('WOULD YOU', 0, 0, fitSize('WOULD YOU', 140), '#fff'); ctx.restore(); }
    if (s2 > 0) { ctx.save(); ctx.translate(CX, 860); ctx.scale(s2 * wob, s2 * wob); outlined('PLAY THIS?', 0, 0, fitSize('PLAY THIS?', 150), cfg.accent); ctx.restore(); }
    if (s3 > 0) {
      ctx.save(); ctx.translate(CX, 1060); ctx.scale(s3, s3);
      ctx.font = font(70); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      outlined('COMMENT', 0, 0, 70, '#fff');
      ctx.font = '96px "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
      const bounce = Math.abs(Math.sin(age * 5)) * 14;
      ctx.fillText('👍', -110, 120 - bounce); ctx.fillText('👎', 110, 120 - (14 - bounce));
      outlined('OR', 0, 120, 52, '#fff');
      ctx.restore();
      if (c.sub) { ctx.globalAlpha = Math.min(1, (age - 0.8) * 3); if (ctx.globalAlpha > 0) outlined(c.sub, CX, 1370, fitSize(c.sub, 40), '#cfd6ff'); ctx.globalAlpha = 1; }
    }
  }
  window.OVERLAY = {
    setup(c) {
      cfg = Object.assign({ accent: '#FFD23F' }, c);
      comp = document.createElement('canvas'); comp.width = W; comp.height = H; ctx = comp.getContext('2d');
    },
    frame(t, si, prog) {
      if (si !== lastSeg) { lastSeg = si; segStart = t; }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
      ctx.drawImage(window.REC.canvas, 0, 0);
      const seg = cfg.segments[si];
      if (seg.speed && seg.speed < 1 && seg.slowTag !== false) {
        ctx.fillStyle = 'rgba(0,0,0,0.0)';
      }
      for (const it of cfg.texts || []) block(it, t);
      label(t);
      cta(t);
      const since = t - segStart;
      if (si > 0 && since < 0.12 && seg.flash !== false) { ctx.fillStyle = `rgba(255,255,255,${0.7 * (1 - since / 0.12)})`; ctx.fillRect(0, 0, W, H); }
      return comp.toDataURL('image/jpeg', 0.92).split(',')[1];
    },
  };
})();
