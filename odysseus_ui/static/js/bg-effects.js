/**
 * bg-effects.js — Animações de fundo canvas para o Copilot de Riscos
 *
 * Adaptado do Odysseus UI. Standalone (sem imports).
 *
 * API pública:
 *   BgEffects.start(name)  — inicia o efeito ('none'|'constellations'|'rain'|'perlin'|'sparkles'|'nebulosa'|'aurora'|'orbitas'|'circuito'|'vagalumes')
 *   BgEffects.stop()       — para o efeito atual
 *   BgEffects.current      — nome do efeito ativo
 *
 * Persiste a escolha em localStorage('copilot-bg-effect-v3').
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

  /** Paleta viva do tema ativo: trocar o tema muda a cor do efeito na hora. */
  function _themePalette() {
    const s = getComputedStyle(document.documentElement);
    const v = (n, fb) => s.getPropertyValue(n).trim() || fb;
    const hov = v('--accent-hover', '#9d62f0'), acc = v('--accent', '#7c3aed');
    return [hov, acc, hov, acc, hov];
  }

  /** Fundo do tema é claro? Decide contraste/composite de cada efeito. */
  function _lightBg() {
    const s = getComputedStyle(document.documentElement);
    const bg = s.getPropertyValue('--bg-primary').trim() || '#0d1117';
    const { r, g, b } = _hexToRgb(bg.length === 4
      ? '#' + bg[1] + bg[1] + bg[2] + bg[2] + bg[3] + bg[3] : bg);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.55;
  }

  /** Aurora de verdade: verde-azulado -> turquesa -> violeta, fundindo no tema. */
  function _auroraPalette() {
    return _lightBg()
      ? ['#0e9f6e', '#0e7490', '#6d28d9', '#0284c7']   // fundo claro: tons fundos, sem sumir
      : ['#34d399', '#2dd4bf', '#a78bfa', '#38bdf8'];  // fundo escuro: luz de aurora
  }

  /** Vagalume de verdade: brilho quente âmbar/esverdeado, legível no fundo. */
  function _fireflyPalette() {
    return _lightBg()
      ? ['#b45309', '#4d7c0f']   // fundo claro: âmbar/oliva escuros, contraste real
      : ['#ffd93d', '#a3e635'];  // fundo escuro: amarelo quente e verde-limão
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

  function _initNebulosa() {
    const canvas = _makeCanvas('bg-nebulosa');
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const mobile = window.innerWidth < 768;
    const STARS = mobile ? 70 : 150;
    const DIST = mobile ? 120 : 165;
    let W, H, t = 0, stars = [], waves = [], meteors = [], lastWave = 0, lastMeteor = 0;
    const palette = _themePalette();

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
      if (!document.getElementById('bg-nebulosa')) {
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
        ctx.strokeStyle = palette[1]; ctx.globalAlpha = w.a; ctx.lineWidth = 1.2;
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
            ctx.strokeStyle = palette[1];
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


  // ── Novos tipos selecionáveis (originais preservados acima) ──
  function _canvasSetup(id){
    const canvas=_makeCanvas(id),ctx=canvas.getContext('2d');
    const dpr=Math.min(window.devicePixelRatio||1,1.75);let W,H;
    const resize=()=>{W=window.innerWidth;H=window.innerHeight;canvas.width=W*dpr;canvas.height=H*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);};
    resize();window.addEventListener('resize',resize);
    const alive=()=>{if(document.getElementById(id))return true;window.removeEventListener('resize',resize);return false;};
    return{canvas,ctx,get W(){return W},get H(){return H},alive,mobile:window.innerWidth<768};
  }
  const _pal=()=>_themePalette(); // órbitas: família do accent do tema

  // Constelações originais: pontos flutuantes conectados, simples
  function _initConstellations(){
    const c=_canvasSetup('bg-constellations'),ctx=c.ctx;let t=0;
    const N=c.mobile?55:95,D=c.mobile?110:140;
    let pts=Array.from({length:N},()=>({x:Math.random()*innerWidth,y:Math.random()*innerHeight,vx:(Math.random()-.5)*.35,vy:(Math.random()-.5)*.35,r:1+Math.random()*1.6}));
    (function draw(){if(!c.alive())return;requestAnimationFrame(draw);t+=.016;ctx.clearRect(0,0,c.W,c.H);
      const col=_getEffectColor();
      for(const p of pts){p.x+=p.vx;p.y+=p.vy;if(p.x<0||p.x>c.W)p.vx*=-1;if(p.y<0||p.y>c.H)p.vy*=-1;}
      ctx.lineWidth=.6;
      for(let i=0;i<pts.length;i++){for(let j=i+1;j<pts.length;j++){const dx=pts[i].x-pts[j].x,dy=pts[i].y-pts[j].y,d=Math.hypot(dx,dy);
        if(d<D){ctx.strokeStyle=col;ctx.globalAlpha=(1-d/D)*.35;ctx.beginPath();ctx.moveTo(pts[i].x,pts[i].y);ctx.lineTo(pts[j].x,pts[j].y);ctx.stroke();}}
        ctx.fillStyle=col;ctx.globalAlpha=.75;ctx.beginPath();ctx.arc(pts[i].x,pts[i].y,pts[i].r,0,7);ctx.fill();}
      ctx.globalAlpha=1;})();
  }

  // Aurora: fitas de luz ondulando
  function _initAurora(){
    const c=_canvasSetup('bg-aurora'),ctx=c.ctx;let t=0;
    (function draw(){if(!c.alive())return;requestAnimationFrame(draw);t+=.008;ctx.clearRect(0,0,c.W,c.H);
      const pal=_auroraPalette();
      ctx.globalCompositeOperation=_lightBg()?'source-over':'lighter';
      for(let k=0;k<4;k++){const base=c.H*(.18+k*.17),amp=46+k*22;
        const g=ctx.createLinearGradient(0,base-amp*2,0,base+amp*2);
        g.addColorStop(0,'transparent');g.addColorStop(.5,pal[k%pal.length]);g.addColorStop(1,'transparent');
        ctx.fillStyle=g;ctx.globalAlpha=.13+.05*Math.sin(t*2+k);ctx.beginPath();ctx.moveTo(-40,c.H);
        for(let x=-40;x<=c.W+40;x+=26){const y=base+Math.sin(x*.004+t*2+k*1.7)*amp+Math.sin(x*.011-t*3+k)*amp*.35;ctx.lineTo(x,y);}
        ctx.lineTo(c.W+40,c.H);ctx.closePath();ctx.fill();}
      ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;})();
  }

  // Órbitas: anéis inclinados com planetas e núcleo pulsante
  function _initOrbitas(){
    const c=_canvasSetup('bg-orbitas'),ctx=c.ctx;let t=0;
    (function draw(){if(!c.alive())return;requestAnimationFrame(draw);t+=.016;ctx.clearRect(0,0,c.W,c.H);
      const cx=c.W*.5,cy=c.H*.46,R=Math.min(c.W,c.H);
      const core=ctx.createRadialGradient(cx,cy,0,cx,cy,R*.16);
      core.addColorStop(0,'rgba(255,255,255,.85)');core.addColorStop(.35,_pal()[0]);core.addColorStop(1,'transparent');
      ctx.fillStyle=core;ctx.globalAlpha=.5+.16*Math.sin(t*2);ctx.beginPath();ctx.arc(cx,cy,R*.16,0,7);ctx.fill();
      for(let i=0;i<5;i++){const rr=R*(.14+i*.085),tilt=.34+i*.05,rot=t*(.05+i*.018)*(i%2?-1:1)+i;
        ctx.save();ctx.translate(cx,cy);ctx.rotate(-.35+i*.12);ctx.scale(1,tilt);
        ctx.strokeStyle=_pal()[i%5];ctx.globalAlpha=.34;ctx.lineWidth=1.2;ctx.setLineDash([4,10]);ctx.lineDashOffset=-t*30*(i+1);
        ctx.beginPath();ctx.arc(0,0,rr,0,7);ctx.stroke();ctx.setLineDash([]);
        for(let j=0;j<2;j++){const a=rot*3+j*Math.PI;ctx.globalAlpha=.95;ctx.fillStyle=_pal()[(i+j+1)%5];
          ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=16;ctx.beginPath();ctx.arc(Math.cos(a)*rr,Math.sin(a)*rr,3-j,0,7);ctx.fill();}
        ctx.restore();}
      ctx.shadowBlur=0;ctx.globalAlpha=1;})();
  }

  // Circuito: trilhas de placa elegantes, pulsos de energia correndo por
  // elas e nos acendendo ao passar. Movimento por delta-time, sem tremida.
  function _initCircuito(){
    const c=_canvasSetup('bg-circuito'),ctx=c.ctx;
    const _cs=getComputedStyle(document.documentElement);
    const COLORS=[_cs.getPropertyValue('--accent').trim()||'#9a7bff',
      _cs.getPropertyValue('--accent-hover').trim()||'#39d5e8',
      _cs.getPropertyValue('--text-secondary').trim()||'#7cf2c0',
      _cs.getPropertyValue('--accent').trim()||'#e05cff'];
    let traces=[],pulses=[],lastW=0,lastH=0,last=performance.now(),rebuildAt=0;
    const rand=(a,b)=>a+Math.random()*(b-a);
    function build(){
      lastW=c.W;lastH=c.H;traces=[];pulses=[];
      const G=c.mobile?54:68;
      const count=c.mobile?16:26;
      for(let i=0;i<count;i++){
        // trilha ortogonal com dobras de 45 graus, como numa placa de verdade
        let x=Math.round(rand(0,c.W)/G)*G, y=Math.round(rand(0,c.H)/G)*G;
        let dir=Math.floor(rand(0,4)); // 0 dir,1 baixo,2 esq,3 cima
        const pts=[{x,y}],steps=3+Math.floor(rand(0,4));
        for(let s2=0;s2<steps;s2++){
          const len=G*(1+Math.floor(rand(0,4)));
          const dx=[1,0,-1,0][dir],dy=[0,1,0,-1][dir];
          x+=dx*len;y+=dy*len;
          pts.push({x,y});
          if(s2<steps-1){ // dobra diagonal curta de 45 graus
            const turn=Math.random()<.5?1:-1;
            const nd=(dir+turn+4)%4;
            x+=([1,0,-1,0][dir]+[1,0,-1,0][nd])*G*.5;
            y+=([0,1,0,-1][dir]+[0,1,0,-1][nd])*G*.5;
            pts.push({x,y});
            dir=nd;
          }
        }
        // comprimentos acumulados para o pulso andar em velocidade constante
        let total=0;const seg=[];
        for(let s2=1;s2<pts.length;s2++){
          const d=Math.hypot(pts[s2].x-pts[s2-1].x,pts[s2].y-pts[s2-1].y);
          seg.push(d);total+=d;
        }
        if(total<80)continue;
        traces.push({pts,seg,total,col:COLORS[i%COLORS.length],alpha:rand(.10,.20)});
      }
      const np=c.mobile?10:18;
      for(let i=0;i<np;i++)spawnPulse(true);
    }
    function spawnPulse(anywhere){
      if(!traces.length)return;
      const tr=traces[Math.floor(Math.random()*traces.length)];
      pulses.push({tr,d:anywhere?rand(0,tr.total):0,
        v:rand(70,150),col:tr.col,life:0});
    }
    function pointAt(tr,d){
      let acc=0;
      for(let i=0;i<tr.seg.length;i++){
        if(d<=acc+tr.seg[i]||i===tr.seg.length-1){
          const f=tr.seg[i]?Math.min(1,Math.max(0,(d-acc)/tr.seg[i])):0;
          const a=tr.pts[i],b=tr.pts[i+1];
          return{x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f};
        }
        acc+=tr.seg[i];
      }
      return tr.pts[tr.pts.length-1];
    }
    build();
    (function draw(now){
      if(!c.alive())return;
      requestAnimationFrame(draw);
      const dt=Math.min(.05,((now||performance.now())-last)/1000);last=now||performance.now();
      if(c.W!==lastW||c.H!==lastH){ // resize: reconstrói uma vez, sem tremer
        if(!rebuildAt)rebuildAt=performance.now()+180;
        if(performance.now()>=rebuildAt){rebuildAt=0;build();}
      }
      ctx.clearRect(0,0,c.W,c.H);
      ctx.lineCap='round';ctx.lineJoin='round';
      const t=performance.now()/1000;
      // trilhas + pads (nos) nas pontas e dobras
      for(const tr of traces){
        ctx.strokeStyle=tr.col;ctx.globalAlpha=tr.alpha*(0.85+0.15*Math.sin(t*.6+tr.total));
        ctx.lineWidth=1.1;ctx.beginPath();
        tr.pts.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));
        ctx.stroke();
        for(const p of tr.pts){
          ctx.globalAlpha=tr.alpha*1.5;ctx.fillStyle=tr.col;
          ctx.beginPath();ctx.arc(p.x,p.y,2.1,0,7);ctx.fill();
          ctx.globalAlpha=tr.alpha*.8;ctx.strokeStyle=tr.col;ctx.lineWidth=1;
          ctx.beginPath();ctx.arc(p.x,p.y,4.4,0,7);ctx.stroke();
        }
      }
      // pulsos: cabeca luminosa + rastro que apaga suave, nos acendem perto
      ctx.globalCompositeOperation='lighter';
      for(let i=pulses.length-1;i>=0;i--){
        const pu=pulses[i];pu.d+=pu.v*dt;pu.life+=dt;
        if(pu.d>pu.tr.total+60){pulses.splice(i,1);spawnPulse(false);continue;}
        const fade=Math.min(1,pu.life*2.2)*Math.min(1,Math.max(0,(pu.tr.total+60-pu.d)/60));
        const TRAIL=90,STEPS=14;
        for(let s2=STEPS;s2>=0;s2--){
          const d=pu.d-(s2/STEPS)*TRAIL;
          if(d<0)continue;
          const p=pointAt(pu.tr,Math.min(d,pu.tr.total));
          const f=1-s2/STEPS;
          ctx.globalAlpha=f*f*.55*fade;ctx.fillStyle=pu.col;
          ctx.beginPath();ctx.arc(p.x,p.y,1+f*2.2,0,7);ctx.fill();
        }
        const head=pointAt(pu.tr,Math.min(pu.d,pu.tr.total));
        const g=ctx.createRadialGradient(head.x,head.y,0,head.x,head.y,20);
        g.addColorStop(0,pu.col);g.addColorStop(1,'transparent');
        ctx.globalAlpha=.65*fade;ctx.fillStyle=g;
        ctx.beginPath();ctx.arc(head.x,head.y,20,0,7);ctx.fill();
        ctx.globalAlpha=.95*fade;ctx.fillStyle='#ffffff';
        ctx.beginPath();ctx.arc(head.x,head.y,1.8,0,7);ctx.fill();
        for(const p of pu.tr.pts){
          const dist=Math.hypot(p.x-head.x,p.y-head.y);
          if(dist<56){
            const glow=(1-dist/56);
            ctx.globalAlpha=glow*glow*.8*fade;ctx.fillStyle=pu.col;
            ctx.shadowColor=pu.col;ctx.shadowBlur=14*glow;
            ctx.beginPath();ctx.arc(p.x,p.y,2.6+2*glow,0,7);ctx.fill();
            ctx.shadowBlur=0;
          }
        }
      }
      ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
    })(performance.now());
  }

  // Vagalumes: luzes quentes vagando e piscando
  function _initVagalumes(){
    const c=_canvasSetup('bg-vagalumes'),ctx=c.ctx;let t=0;
    let bugs=Array.from({length:c.mobile?36:64},()=>({x:Math.random()*innerWidth,y:Math.random()*innerHeight,a:Math.random()*7,ph:Math.random()*7,r:1.4+Math.random()*2.2,col:Math.random()<.7?_fireflyPalette()[0]:_fireflyPalette()[1]}));
    (function draw(){if(!c.alive())return;requestAnimationFrame(draw);t+=.016;ctx.clearRect(0,0,c.W,c.H);
      const light=_lightBg();
      ctx.globalCompositeOperation=light?'source-over':'lighter';
      for(const b of bugs){b.a+=(Math.random()-.5)*.06;b.x+=Math.cos(b.a)*.45;b.y+=Math.sin(b.a)*.45-.12;
        if(b.x<-20)b.x=c.W+20;if(b.x>c.W+20)b.x=-20;if(b.y<-20)b.y=c.H+20;if(b.y>c.H+20)b.y=-20;
        const glow=Math.max(0,Math.sin(t*1.8+b.ph));if(glow<.05)continue;
        const g=ctx.createRadialGradient(b.x,b.y,0,b.x,b.y,b.r*9);g.addColorStop(0,b.col);g.addColorStop(1,'transparent');
        ctx.fillStyle=g;ctx.globalAlpha=glow*.75;ctx.beginPath();ctx.arc(b.x,b.y,b.r*9,0,7);ctx.fill();
        ctx.fillStyle=light?b.col:'#fffbe8';ctx.globalAlpha=glow;ctx.beginPath();ctx.arc(b.x,b.y,b.r*.7,0,7);ctx.fill();}
      ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;})();
  }

  // ──────────────────────────────────────────────────────────────────────────
  // API PÚBLICA
  // ──────────────────────────────────────────────────────────────────────────

  const LS_KEY     = 'copilot-bg-effect-v3'; // v3: visual simples por padrão, efeito só se a pessoa ligar
  const CANVAS_IDS = ['bg-constellations', 'bg-rain', 'bg-perlin', 'bg-sparkles', 'bg-nebulosa', 'bg-aurora', 'bg-orbitas', 'bg-circuito', 'bg-vagalumes'];

  const _initFns = {
    constellations: _initConstellations,
    rain:           _initRain,
    perlin:         _initPerlinFlow,
    sparkles:       _initSparkles,
    nebulosa:       _initNebulosa,
    aurora:         _initAurora,
    orbitas:        _initOrbitas,
    circuito:       _initCircuito,
    vagalumes:      _initVagalumes,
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
      document.body.classList.remove('bg-effect-on');
    },

    /**
     * Inicia o efeito pelo nome.
     * @param {string} name — 'none'|'constellations'|'rain'|'perlin'|'sparkles'|'nebulosa'|'aurora'|'orbitas'|'circuito'|'vagalumes'
     * @param {boolean} [persist=true] — salvar em localStorage
     */
    start(name, persist = true) {
      this.stop();
      this.current = name || 'none';
      if (persist) localStorage.setItem(LS_KEY, this.current);
      if (_initFns[this.current]) {
        document.body.classList.add('bg-effect-on');
        _initFns[this.current]();
      }
      _syncBgButtons(this.current);
    },

    /** Retorna o nome salvo; padrão simples e minimalista: nenhum efeito. */
    getSaved() {
      const saved = localStorage.getItem(LS_KEY);
      if (saved && (saved === 'none' || _initFns[saved])) return saved;
      return 'none';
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
    document.addEventListener('pointermove', (e) => {
      if (!window.BgEffects || window.BgEffects.current === 'none') return;
      _mouse.tx = e.clientX; _mouse.ty = e.clientY; _mouse.active = true;
      if (_mouse.x < -9000) { _mouse.x = e.clientX; _mouse.y = e.clientY; }
      const card = e.target.closest && e.target.closest('.tool-card,.note-card,.theme-card');
      if (card) {
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100) + '%');
        card.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100) + '%');
      }
      // NÃO gravar --od-mx/--od-my no <html>: isso disparava o observador de
      // tema a cada movimento do mouse e reiniciava o efeito sem parar
      // (fundo trocando/piscando, canvas recriado, neon nunca assentava).
    }, { passive: true });
  })();

  // Tema trocou de verdade: reinicia o efeito ligado UMA vez, para a cor
  // acompanhar o tema novo. Compara só as vars de cor do tema — qualquer
  // outra mudança de style/class no <html> (mouse, etc.) é ignorada.
  const _THEME_VARS = ['--accent', '--accent-hover', '--bg-primary', '--bg-secondary', '--text-secondary'];
  const _themeSnapshot = () => {
    const s = getComputedStyle(document.documentElement);
    return _THEME_VARS.map(v => s.getPropertyValue(v).trim()).join('|');
  };
  let _lastThemeSnap = null;
  let _themeTimer = null;
  new MutationObserver(() => {
    if (BgEffects.current === 'none') { _lastThemeSnap = _themeSnapshot(); return; }
    const snap = _themeSnapshot();
    if (_lastThemeSnap === null) { _lastThemeSnap = snap; return; }
    if (snap === _lastThemeSnap) return; // não foi troca de tema: não reinicia
    _lastThemeSnap = snap;
    clearTimeout(_themeTimer);
    _themeTimer = setTimeout(() => {
      if (BgEffects.current !== 'none') BgEffects.start(BgEffects.current, false);
    }, 60);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-theme', 'class'] });
  _lastThemeSnap = _themeSnapshot();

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
