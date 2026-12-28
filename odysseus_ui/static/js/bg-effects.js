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
 * Persiste a escolha em localStorage('copilot-bg-effect').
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
      'pointer-events:none;z-index:-1;';
    document.body.prepend(canvas);
    return canvas;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 1. CONSTELLATIONS
  //    Pontos flutuantes que se conectam com linhas quando próximos.
  //    Efeito de "grafo de conhecimento" — ideal para app de IA/Riscos.
  //
  //    QUANTIDADE AUMENTADA: 55 → 90 estrelas, distância de conexão 130 → 160
  // ──────────────────────────────────────────────────────────────────────────
  function _initConstellations() {
    const canvas = _makeCanvas('bg-constellations');
    const ctx    = canvas.getContext('2d');
    const dpr    = Math.min(window.devicePixelRatio || 1, 2);
    const STARS  = window.innerWidth < 768 ? 48 : 90;
    const DIST   = 160;  // era 130 — conexões mais visíveis com mais estrelas
    let W, H, t = 0, stars = [];

    function resize() {
      W = window.innerWidth; H = window.innerHeight;
      canvas.width  = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function initStars() {
      stars = [];
      for (let i = 0; i < STARS; i++) {
        stars.push({
          x:     Math.random() * W,
          y:     Math.random() * H,
          vx:    (Math.random() - 0.5) * 0.18,
          vy:    (Math.random() - 0.5) * 0.18,
          r:     0.8 + Math.random() * 0.9,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }
    resize();
    initStars();
    const _ro = () => { resize(); initStars(); };
    window.addEventListener('resize', _ro);

    function draw() {
      if (!document.getElementById('bg-constellations')) {
        window.removeEventListener('resize', _ro);
        return;
      }
      requestAnimationFrame(draw);
      t += 0.012;
      ctx.clearRect(0, 0, W, H);
      const c = _getEffectColor();

      // Move estrelas (wrap nas bordas — como toroidal)
      for (const s of stars) {
        s.x += s.vx; s.y += s.vy;
        if (s.x < 0) s.x = W; else if (s.x > W) s.x = 0;
        if (s.y < 0) s.y = H; else if (s.y > H) s.y = 0;
      }

      // Linhas entre estrelas próximas (opacidade inversamente proporcional à distância)
      ctx.strokeStyle = c;
      ctx.lineWidth   = 0.5;
      for (let i = 0; i < stars.length; i++) {
        for (let j = i + 1; j < stars.length; j++) {
          const dx   = stars[i].x - stars[j].x;
          const dy   = stars[i].y - stars[j].y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < DIST) {
            ctx.globalAlpha = (1 - dist / DIST) * 0.35;
            ctx.beginPath();
            ctx.moveTo(stars[i].x, stars[i].y);
            ctx.lineTo(stars[j].x, stars[j].y);
            ctx.stroke();
          }
        }
      }

      // Pontos com twinkle suave (seno no tempo)
      ctx.fillStyle = c;
      for (const s of stars) {
        const tw = 0.5 + 0.5 * Math.sin(t * 2 + s.phase);
        ctx.globalAlpha = 0.14 + tw * 0.40;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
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

  const LS_KEY     = 'copilot-bg-effect';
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
