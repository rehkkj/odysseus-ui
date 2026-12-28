/**
 * bg-effects.js — Animações de fundo canvas para o Copilot de Riscos
 *
 * Adaptado do Odysseus UI. Standalone (sem imports).
 *
 * API pública:
 *   BgEffects.start(name)  — inicia o efeito ('none'|'constellations'|'rain'|'perlin'|'sparkles')
 *   BgEffects.stop()       — para o efeito atual
 *   BgEffects.current      — nome do efeito ativo
 *
 * Persiste a escolha em localStorage('copilot-bg-effect-v2').
 * Auto-inicia na carga da página com o valor salvo (padrão: 'none').
 *
 * Analogia Python: cada animation é um gerador infinito rodando em background.
 * BgEffects.start() = iniciar o gerador; BgEffects.stop() = StopIteration.
 */
'use strict';

(function () {

  // ── Helpers de cor ────────────────────────────────────────────────────────

  /** Lê a cor de efeito das CSS vars (--accent-hover é a cor roxa clara). */
  function _getEffectColor() {
    const s = getComputedStyle(document.documentElement);
    return s.getPropertyValue('--accent-hover').trim()
        || s.getPropertyValue('--accent').trim()
        || '#9d62f0';
  }

  /** Converte hex #rrggbb para {r, g, b}. */
  function _hexToRgb(hex) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (!m) return { r: 0, g: 0, b: 0 };
    return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) };
  }

  /** Cria um canvas fixo de fundo e insere como primeiro filho de body. */
  function _makeCanvas(id) {
    const existing = document.getElementById(id);
    if (existing) existing.remove();
    const canvas = document.createElement('canvas');
    canvas.id = id;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText =
      'position:fixed;top:0;left:0;width:100%;height:100%;' +
      'pointer-events:none;z-index:0;';
    document.body.prepend(canvas);
    return canvas;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 1. CONSTELLATIONS → NEBULOSA VIVA (v2)
  //    3 camadas de profundidade com parallax do mouse, conexões que
  //    reagem ao cursor, anéis orbitais, ondas de energia, estrelas
  //    cadentes e faíscas. Mesmo nome/API de antes.
  // ──────────────────────────────────────────────────────────────────────────
  const _mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999, active: false };
  const _reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function _initConstellations() {
    const canvas = _makeCanvas('bg-constellations');
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const mobile = window.innerWidth < 768;
    const STARS = mobile ? 70 : 150;
    const DIST = mobile ? 120 : 165;
    let W, H, t = 0, stars = [], waves = [], meteors = [], lastWave = 0, lastMeteor = 0;
    const palette = ['#9a7bff', '#39d5e8', '#e05cff', '#c9d4ff'];

    function resize() {
      W = window.innerWidth; H = window.innerHeight;
      canvas.width = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function initStars() {
      stars = [];
      for (let i = 0; i < STARS; i++) {
        const depth = Math.random(); // 0 longe, 1 perto
        stars.push({
          x: Math.random() * W, y: Math.random() * H,
          vx: (Math.random() - 0.5) * (0.08 + depth * 0.3),
          vy: (Math.random() - 0.5) * (0.08 + depth * 0.3),
          r: 0.6 + depth * 1.9, depth,
          color: palette[Math.floor(Math.random() * palette.length)],
          phase: Math.random() * Math.PI * 2,
          spark: Math.random() < 0.08,
        });
      }
    }
    resize(); initStars();
    const _ro = () => { resize(); initStars(); };
    window.addEventListener('resize', _ro);

    function draw() {
      if (!document.getElementById('bg-constellations')) {
        window.removeEventListener('resize', _ro);
        return;
      }
      requestAnimationFrame(draw);
      t += 0.016;
      ctx.clearRect(0, 0, W, H);
      // mouse suavizado (parallax)
      if (_mouse.active) {
        _mouse.x += (_mouse.tx - _mouse.x) * 0.06;
        _mouse.y += (_mouse.ty - _mouse.y) * 0.06;
      }
      const px = _mouse.active ? (_mouse.x / W - 0.5) : 0;
      const py = _mouse.active ? (_mouse.y / H - 0.5) : 0;

      // Anéis orbitais ao redor de um núcleo fora do centro
      const cx = W * 0.72 - px * 30, cy = H * 0.3 - py * 30;
      for (let i = 0; i < 3; i++) {
        const rr = 90 + i * 74 + Math.sin(t * 0.5 + i) * 8;
        ctx.save();
        ctx.translate(cx, cy); ctx.rotate(-0.42 + t * 0.02 * (i % 2 ? -1 : 1));
        ctx.scale(1, 0.42);
        ctx.strokeStyle = palette[i % palette.length];
        ctx.globalAlpha = 0.1 + 0.05 * Math.sin(t + i * 2);
        ctx.lineWidth = 1.1;
        ctx.setLineDash([3, 9]); ctx.lineDashOffset = -t * 22 * (i + 1);
        ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        // planeta orbitando
        const a = t * (0.35 - i * 0.07) + i * 2.1;
        ctx.globalAlpha = 0.85; ctx.fillStyle = palette[(i + 1) % palette.length];
        ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 14;
        ctx.beginPath(); ctx.arc(Math.cos(a) * rr, Math.sin(a) * rr, 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      ctx.shadowBlur = 0;

      // Ondas de energia expandindo do núcleo
      if (t - lastWave > 3.4) { waves.push({ r: 12, a: 0.32 }); lastWave = t; }
      waves = waves.filter(w => w.a > 0.004);
      for (const w of waves) {
        w.r += 1.7; w.a *= 0.988;
        ctx.strokeStyle = '#39d5e8'; ctx.globalAlpha = w.a; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(cx, cy, w.r, 0, Math.PI * 2); ctx.stroke();
      }

      // Estrelas cadentes ocasionais
      if (!mobile && t - lastMeteor > 4.5 + Math.random() * 4) {
        meteors.push({ x: Math.random() * W * 0.8 + W * 0.15, y: -10, vx: -(5 + Math.random() * 4), vy: 6 + Math.random() * 4, life: 1 });
        lastMeteor = t;
      }
      meteors = meteors.filter(m => m.life > 0 && m.y < H + 60);
      for (const m of meteors) {
        m.x += m.vx; m.y += m.vy; m.life -= 0.012;
        const grad = ctx.createLinearGradient(m.x, m.y, m.x - m.vx * 13, m.y - m.vy * 13);
        grad.addColorStop(0, 'rgba(255,255,255,' + (0.9 * m.life) + ')');
        grad.addColorStop(1, 'transparent');
        ctx.strokeStyle = grad; ctx.globalAlpha = 1; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x - m.vx * 13, m.y - m.vy * 13); ctx.stroke();
      }

      // Posições com parallax por profundidade + atração suave ao mouse
      const pos = stars.map(s => {
        s.x += s.vx; s.y += s.vy;
        if (s.x < -20) s.x = W + 20; else if (s.x > W + 20) s.x = -20;
        if (s.y < -20) s.y = H + 20; else if (s.y > H + 20) s.y = -20;
        let x = s.x - px * 46 * s.depth, y = s.y - py * 46 * s.depth;
        if (_mouse.active) {
          const dx = _mouse.x - x, dy = _mouse.y - y, d = Math.hypot(dx, dy);
          if (d < 190 && d > 1) { const f = (1 - d / 190) * 14 * s.depth; x += dx / d * f; y += dy / d * f; }
        }
        return { x, y, s };
      });

      // Conexões entre próximas + teia até o mouse
      ctx.lineWidth = 0.6;
      for (let i = 0; i < pos.length; i++) {
        for (let j = i + 1; j < pos.length; j++) {
          const dx = pos[i].x - pos[j].x, dy = pos[i].y - pos[j].y;
          const d2 = dx * dx + dy * dy;
          if (d2 < DIST * DIST) {
            ctx.strokeStyle = pos[i].s.color;
            ctx.globalAlpha = (1 - Math.sqrt(d2) / DIST) * 0.34;
            ctx.beginPath(); ctx.moveTo(pos[i].x, pos[i].y); ctx.lineTo(pos[j].x, pos[j].y); ctx.stroke();
          }
        }
        if (_mouse.active) {
          const dx = _mouse.x - pos[i].x, dy = _mouse.y - pos[i].y, d = Math.hypot(dx, dy);
          if (d < 230) {
            ctx.strokeStyle = '#39d5e8';
            ctx.globalAlpha = (1 - d / 230) * 0.5;
            ctx.beginPath(); ctx.moveTo(pos[i].x, pos[i].y); ctx.lineTo(_mouse.x, _mouse.y); ctx.stroke();
          }
        }
      }

      // Pontos com brilho, alguns em forma de faísca de 4 pontas
      for (const p of pos) {
        const tw = 0.5 + 0.5 * Math.sin(t * 2.4 + p.s.phase);
        ctx.fillStyle = p.s.color;
        ctx.globalAlpha = 0.16 + tw * 0.62;
        ctx.shadowColor = p.s.color; ctx.shadowBlur = p.s.depth > 0.72 ? 12 : 0;
        if (p.s.spark) {
          const r = p.s.r * (2.6 + tw * 2);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y - r); ctx.quadraticCurveTo(p.x, p.y, p.x + r, p.y);
          ctx.quadraticCurveTo(p.x, p.y, p.x, p.y + r); ctx.quadraticCurveTo(p.x, p.y, p.x - r, p.y);
          ctx.quadraticCurveTo(p.x, p.y, p.x, p.y - r); ctx.fill();
        } else {
          ctx.beginPath(); ctx.arc(p.x, p.y, p.s.r, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    }
    draw();
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 2. RAIN (quantidade mantida — já está adequada)
  //    Traços verticais com degradê de transparente para a cor de acento.
  // ──────────────────────────────────────────────────────────────────────────
  function _initRain() {
    const canvas = _makeCanvas('bg-rain');
    const ctx    = canvas.getContext('2d');
    const dpr    = Math.min(window.devicePixelRatio || 1, 2);
    const MAX    = 110;
    let W, H;
    const drops = [];

    function resize() {
      W = window.innerWidth; H = window.innerHeight;
      canvas.width  = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    const _ro = () => resize();
    window.addEventListener('resize', _ro);

    function spawn() {
      drops.push({
        x:     Math.random() * W,
        y:     -(22 + Math.random() * 38),
        len:   22 + Math.random() * 38,
        speed: 4.5 + Math.random() * 8,
        alpha: 0.25 + Math.random() * 0.25,
      });
    }

    function draw() {
      if (!document.getElementById('bg-rain')) {
        window.removeEventListener('resize', _ro);
        return;
      }
      requestAnimationFrame(draw);
      ctx.clearRect(0, 0, W, H);
      const c = _getEffectColor();
      if (drops.length < MAX && Math.random() < 0.55) spawn();
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.y += d.speed;
        if (d.y > H + d.len) { drops.splice(i, 1); continue; }
        const grad = ctx.createLinearGradient(d.x, d.y - d.len, d.x, d.y);
        grad.addColorStop(0, 'transparent');
        grad.addColorStop(1, c);
        ctx.strokeStyle = grad;
        ctx.globalAlpha = d.alpha;
        ctx.lineWidth   = 1.2;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y - d.len);
        ctx.lineTo(d.x, d.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    draw();
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 3. PERLIN FLOW (quantidade mantida, BUG CORRIGIDO)
  //
  //    PROBLEMA: a versão anterior usava ctx.fillRect com rgba(bg, 0.022)
  //    para criar o efeito de rastro. Após ~200 frames, o canvas ficava
  //    completamente opaco com a cor de fundo, cobrindo toda a UI.
  //
  //    CAUSA: fillRect soma 0.022 de opacidade por frame. Após ~100 frames
  //    a opacidade acumulada ≈ 1.0 → canvas sólido e invisível.
  //
  //    SOLUÇÃO: usar compositeOperation 'destination-out' para enfraquecer
  //    o alpha dos pixels existentes, em vez de cobri-los com cor de fundo.
  //    Analogia Python: é como multiplicar cada pixel por 0.96 a cada frame
  //    (decaimento exponencial) em vez de somar uma constante.
  //    O canvas sempre permanece transparente onde não há partículas.
  // ──────────────────────────────────────────────────────────────────────────

  // Ruído pseudo-Perlin (sem lib externa, baseado em hash com sin)
  function _noise2d(x, y) {
    const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return n - Math.floor(n);
  }
  function _smoothNoise(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy  = y - iy;
    const a  = _noise2d(ix,     iy),
          b  = _noise2d(ix + 1, iy),
          cc = _noise2d(ix,     iy + 1),
          d  = _noise2d(ix + 1, iy + 1);
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    return a + (b - a) * ux + (cc - a) * uy + (a - b - cc + d) * ux * uy;
  }

  function _initPerlinFlow() {
    const canvas = _makeCanvas('bg-perlin');
    const ctx    = canvas.getContext('2d');
    const dpr    = Math.min(window.devicePixelRatio || 1, 2);
    let W, H, t  = 0;
    const parts  = [];

    function resize() {
      W = window.innerWidth; H = window.innerHeight;
      canvas.width  = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (parts.length === 0) {
        for (let i = 0; i < 80; i++)
          parts.push({ x: Math.random() * W, y: Math.random() * H, life: Math.random() });
      }
    }
    resize();
    const _ro = () => resize();
    window.addEventListener('resize', _ro);

    function draw() {
      if (!document.getElementById('bg-perlin')) {
        window.removeEventListener('resize', _ro);
        return;
      }
      requestAnimationFrame(draw);

      // CORRIGIDO: destination-out reduz o alpha dos pixels existentes (× 0.96 por frame)
      // sem preencher o canvas com cor sólida.
      // Analogia Python: alpha[pixel] *= 0.96 — decaimento exponencial do rastro.
      // Resultado: onde não há partículas, o canvas permanece completamente transparente.
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0,0,0,0.12)';   // 0.04 → rastro de ~75 frames
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';

      const c = _getEffectColor();
      parts.forEach(p => {
        const n     = _smoothNoise(p.x * 0.004 + t * 0.0008, p.y * 0.004 + 100);
        const angle = n * Math.PI * 6;
        const speed = 1 + _smoothNoise(p.x * 0.003, p.y * 0.003 + 50) * 1.5;
        p.x += Math.cos(angle) * speed;
        p.y += Math.sin(angle) * speed;
        p.life -= 0.001;
        if (p.life <= 0 || p.x < 0 || p.x > W || p.y < 0 || p.y > H)
          Object.assign(p, { x: Math.random() * W, y: Math.random() * H, life: 1 });
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1, 0, Math.PI * 2);
        ctx.fillStyle   = c;
        ctx.globalAlpha = p.life * 0.5;
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      t++;
    }
    draw();
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 4. SPARKLES
  //    Estrelas de 4 pontas que aparecem e somem lentamente em posições aleatórias.
  //
  //    QUANTIDADE AUMENTADA: 38 → 70 faíscas
  // ──────────────────────────────────────────────────────────────────────────
  function _initSparkles() {
    const canvas = _makeCanvas('bg-sparkles');
    const ctx    = canvas.getContext('2d');
    const dpr    = Math.min(window.devicePixelRatio || 1, 2);
    let W, H;
    const sparks = [];

    function makeSpark() {
      return {
        x:     Math.random() * W,
        y:     Math.random() * H,
        size:  2 + Math.random() * 5,
        phase: Math.random() * Math.PI * 2,
        speed: 0.016 + Math.random() * 0.028,
        life:  0.5 + Math.random() * 0.5,
      };
    }
    function resize() {
      W = window.innerWidth; H = window.innerHeight;
      canvas.width  = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (sparks.length === 0)
        for (let i = 0; i < 70; i++) sparks.push(makeSpark());  // era 38
    }
    resize();
    const _ro = () => resize();
    window.addEventListener('resize', _ro);

    function drawStar(x, y, r, c, alpha) {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle   = c;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.quadraticCurveTo( r * 0.15, -r * 0.15,  r, 0);
      ctx.quadraticCurveTo( r * 0.15,  r * 0.15, 0,  r);
      ctx.quadraticCurveTo(-r * 0.15,  r * 0.15, -r, 0);
      ctx.quadraticCurveTo(-r * 0.15, -r * 0.15, 0, -r);
      ctx.fill();
      ctx.restore();
    }

    function draw() {
      if (!document.getElementById('bg-sparkles')) {
        window.removeEventListener('resize', _ro);
        return;
      }
      requestAnimationFrame(draw);
      ctx.clearRect(0, 0, W, H);
      const c = _getEffectColor();
      sparks.forEach(s => {
        s.phase += s.speed;
        const tw    = Math.sin(s.phase);
        const alpha = Math.max(0, tw) * 0.50 * s.life;
        const scale = 0.5 + Math.max(0, tw) * 0.5;
        if (alpha > 0.01) drawStar(s.x, s.y, s.size * scale, c, alpha);
        if (s.phase > Math.PI * 6) Object.assign(s, makeSpark());
      });
      ctx.globalAlpha = 1;
    }
    draw();
  }

  // ──────────────────────────────────────────────────────────────────────────
  // API PÚBLICA
  // ──────────────────────────────────────────────────────────────────────────

  const LS_KEY     = 'copilot-bg-effect-v2';
  const CANVAS_IDS = ['bg-constellations', 'bg-rain', 'bg-perlin', 'bg-sparkles'];

  const _initFns = {
    constellations: _initConstellations,
    rain:           _initRain,
    perlin:         _initPerlinFlow,
    sparkles:       _initSparkles,
  };

  const BgEffects = {
    current: 'none',

    /** Para o efeito atual e remove os canvas de fundo. */
    stop() {
      CANVAS_IDS.forEach(id => {
        const c = document.getElementById(id);
        if (c) c.remove();
      });
      this.current = 'none';
    },

    /**
     * Inicia o efeito pelo nome.
     * @param {string} name — 'none'|'constellations'|'rain'|'perlin'|'sparkles'
     * @param {boolean} [persist=true] — salvar em localStorage
     */
    start(name, persist = true) {
      this.stop();
      this.current = name || 'none';
      if (persist) localStorage.setItem(LS_KEY, this.current);
      if (_initFns[this.current]) _initFns[this.current]();
      _syncBgButtons(this.current);
    },

    /** Retorna o nome salvo; padrão premium: constelações (salvo reduced-motion). */
    getSaved() {
      const saved = localStorage.getItem(LS_KEY);
      if (saved) return saved;
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 'none';
      return 'constellations';
    },
  };

  // Sincroniza estado visual dos botões no settings modal
  function _syncBgButtons(active) {
    document.querySelectorAll('.bg-effect-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.effect === active);
    });
  }

  // Pausa quando aba está oculta (economiza CPU/bateria — Page Visibility API)
  let _pausedEffect = 'none';
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      _pausedEffect = BgEffects.current;
      if (_pausedEffect !== 'none') BgEffects.stop();
    } else if (_pausedEffect !== 'none') {
      BgEffects.start(_pausedEffect, false);
      _pausedEffect = 'none';
    }
  });


  // ── Interações v2: luz do mouse, spotlight e tilt 3D suave ──
  (function _odInteractions() {
    if (_reduced() || !window.matchMedia('(hover:hover) and (pointer:fine)').matches) return;
    let raf = null;
    let chip = null, chipRaf = null;
    let tx = 0.5, ty = 0.5, cx = 0.5, cy = 0.5, lift = 0, liftT = 0;
    function chipLoop() {
      cx += (tx - cx) * 0.14; cy += (ty - cy) * 0.14; lift += (liftT - lift) * 0.14;
      if (chip) {
        chip.style.setProperty('--mx', (cx * 100) + '%');
        chip.style.setProperty('--my', (cy * 100) + '%');
        chip.style.transform = 'perspective(900px) rotateX(' + ((0.5 - cy) * 3.2 * lift) + 'deg) rotateY(' + ((cx - 0.5) * 4.2 * lift) + 'deg) translateY(' + (-3 * lift) + 'px)';
      }
      if (Math.abs(tx - cx) > 0.001 || Math.abs(ty - cy) > 0.001 || Math.abs(liftT - lift) > 0.01) {
        chipRaf = requestAnimationFrame(chipLoop);
      } else {
        chipRaf = null;
        if (!chip || liftT === 0) { if (chip) chip.style.transform = ''; chip = null; }
      }
    }
    function chipKick() { if (!chipRaf) chipRaf = requestAnimationFrame(chipLoop); }
    document.addEventListener('pointermove', (e) => {
      _mouse.tx = e.clientX; _mouse.ty = e.clientY; _mouse.active = true;
      if (_mouse.x < -9000) { _mouse.x = e.clientX; _mouse.y = e.clientY; }
      const card = e.target.closest && e.target.closest('.tool-card,.note-card,.theme-card');
      if (card) {
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100) + '%');
        card.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100) + '%');
      }
      const c = e.target.closest && e.target.closest('.chip');
      if (c) {
        if (chip && chip !== c) chip.style.transform = '';
        if (chip !== c) { chip = c; cx = tx = 0.5; cy = ty = 0.5; }
        const r = c.getBoundingClientRect();
        tx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
        ty = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
        liftT = 1; chipKick();
      }
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = null;
        document.documentElement.style.setProperty('--od-mx', e.clientX + 'px');
        document.documentElement.style.setProperty('--od-my', e.clientY + 'px');
      });
    }, { passive: true });
    document.addEventListener('pointerout', (e) => {
      const c = e.target.closest && e.target.closest('.chip');
      if (c && c === chip && !c.contains(e.relatedTarget)) { liftT = 0; tx = 0.5; ty = 0.5; chipKick(); }
    }, { passive: true });
    document.addEventListener('pointerleave', () => { _mouse.active = false; liftT = 0; tx = 0.5; ty = 0.5; chipKick(); });
  })();

  // Expõe a API globalmente (como window.BgEffects)
  window.BgEffects = BgEffects;

  // Auto-inicia após o DOM estar pronto
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      BgEffects.start(BgEffects.getSaved(), false);
    });
  } else {
    BgEffects.start(BgEffects.getSaved(), false);
  }

})();
