/**
 * theme.js — Sistema de temas para o Copilot de Riscos (estilo Odysseus)
 *
 * Funcionalidades:
 *   - Temas pré-definidos (grid de swatches)
 *   - Customização de cores via color pickers (inclui balão do usuário)
 *   - Salvar temas customizados em localStorage
 *   - Importar / Exportar temas como JSON
 *   - Popup draggable
 *   - Persistência entre sessões
 *   - Auto-detecção do tema do navegador (prefers-color-scheme):
 *       • escuro → dark (original)
 *       • claro  → lavender
 *     Se o usuário trocar o tema do OS em tempo real, atualiza automaticamente
 *     (somente quando não há tema explicitamente escolhido pelo usuário).
 */

'use strict';

// =============================================================================
// TEMAS PRÉ-DEFINIDOS (cores mapeadas para as CSS vars do app)
// userBubbleBg/userBubbleBorder: cor do balão de mensagem do usuário no chat
// =============================================================================

const THEMES = {
  dark: {
    bgPrimary: '#0d1117', bgSecondary: '#161b22', bgElevated: '#21262d',
    border: '#30363d', textPrimary: '#e6edf3', textSecondary: '#8b949e',
    textMuted: '#484f58', accent: '#7c3aed', accentHover: '#9d62f0',
    userBubbleBg: '#1a1035', userBubbleBorder: '#3d2070'
  },
  midnight: {
    bgPrimary: '#0d1117', bgSecondary: '#161b22', bgElevated: '#1c2128',
    border: '#30363d', textPrimary: '#c9d1d9', textSecondary: '#8b949e',
    textMuted: '#484f58', accent: '#58a6ff', accentHover: '#79c0ff',
    userBubbleBg: '#0d1e35', userBubbleBorder: '#1a3a5c'
  },
  cyberpunk: {
    bgPrimary: '#0a0a0f', bgSecondary: '#12101a', bgElevated: '#1a1625',
    border: '#9b30ff', textPrimary: '#0ff0fc', textSecondary: '#a78bfa',
    textMuted: '#6b21a8', accent: '#e040fb', accentHover: '#f472b6',
    userBubbleBg: '#1a0520', userBubbleBorder: '#5a0a60'
  },
  retrowave: {
    bgPrimary: '#1a1a2e', bgSecondary: '#16213e', bgElevated: '#1f2b47',
    border: '#533483', textPrimary: '#e94560', textSecondary: '#a78bfa',
    textMuted: '#4a3d6b', accent: '#e94560', accentHover: '#ff6b81',
    userBubbleBg: '#2a0a15', userBubbleBorder: '#6b1a2e'
  },
  forest: {
    bgPrimary: '#1b2a1b', bgSecondary: '#142414', bgElevated: '#1e3320',
    border: '#3d6b3d', textPrimary: '#a8d5a2', textSecondary: '#7cb871',
    textMuted: '#3d6b3d', accent: '#4ade80', accentHover: '#86efac',
    userBubbleBg: '#0d1e10', userBubbleBorder: '#1a4a22'
  },
  ocean: {
    bgPrimary: '#0b1a2c', bgSecondary: '#091422', bgElevated: '#0f2035',
    border: '#1e5074', textPrimary: '#64d2ff', textSecondary: '#4facfe',
    textMuted: '#1e5074', accent: '#4facfe', accentHover: '#64d2ff',
    userBubbleBg: '#041525', userBubbleBorder: '#0d3050'
  },
  terminal: {
    bgPrimary: '#000000', bgSecondary: '#0a0a0a', bgElevated: '#141414',
    border: '#003b00', textPrimary: '#00ff41', textSecondary: '#00cc33',
    textMuted: '#004400', accent: '#00ff41', accentHover: '#33ff66',
    userBubbleBg: '#001408', userBubbleBorder: '#003510'
  },
  copper: {
    bgPrimary: '#1c1410', bgSecondary: '#140f0a', bgElevated: '#241a12',
    border: '#7a5533', textPrimary: '#e8c39e', textSecondary: '#c9956a',
    textMuted: '#5a3d22', accent: '#d4764e', accentHover: '#e8956a',
    userBubbleBg: '#2a1008', userBubbleBorder: '#5a2a12'
  },
  lavender: {
    bgPrimary: '#f3eef8', bgSecondary: '#faf7ff', bgElevated: '#ede5f5',
    border: '#cec3de', textPrimary: '#3d3551', textSecondary: '#6b5d80',
    textMuted: '#9b8fb0', accent: '#9b6dcc', accentHover: '#b388e6',
    userBubbleBg: '#e8d8f8', userBubbleBorder: '#c8a8e8'
  },
  light: {
    bgPrimary: '#f0ebe3', bgSecondary: '#faf6f0', bgElevated: '#e8e2da',
    border: '#d4cdc2', textPrimary: '#3b3836', textSecondary: '#6b6560',
    textMuted: '#9b9590', accent: '#7c3aed', accentHover: '#9d62f0',
    userBubbleBg: '#e4d5f5', userBubbleBorder: '#c0a0e0'
  },
  paper: {
    bgPrimary: '#faf8f5', bgSecondary: '#ffffff', bgElevated: '#f0ede8',
    border: '#d5d0c8', textPrimary: '#3b3836', textSecondary: '#6b6560',
    textMuted: '#9b9590', accent: '#c5ac4a', accentHover: '#d4be60',
    userBubbleBg: '#f0e8c8', userBubbleBorder: '#d8c870'
  },
  claude: {
    bgPrimary: '#262624', bgSecondary: '#30302e', bgElevated: '#3a3a38',
    border: '#4a4a47', textPrimary: '#f5f4f0', textSecondary: '#c4c3be',
    textMuted: '#6b6a66', accent: '#c6613f', accentHover: '#d97a5a',
    userBubbleBg: '#2a1a10', userBubbleBorder: '#5a3020'
  },
  gpt: {
    bgPrimary: '#212121', bgSecondary: '#171717', bgElevated: '#2f2f2f',
    border: '#424242', textPrimary: '#ececec', textSecondary: '#b4b4b4',
    textMuted: '#6b6b6b', accent: '#949494', accentHover: '#7f7f7f',
    userBubbleBg: '#181818', userBubbleBorder: '#2e2e2e'
  },
  ume: {
    bgPrimary: '#2b1b2e', bgSecondary: '#1e1420', bgElevated: '#362438',
    border: '#6c4675', textPrimary: '#f5c2e7', textSecondary: '#d4a0c0',
    textMuted: '#6c4675', accent: '#f5a0c0', accentHover: '#f8c0d8',
    userBubbleBg: '#2a1020', userBubbleBorder: '#5a2045'
  },
  'cassi-dark': {
    bgPrimary: '#06182e', bgSecondary: '#0a2342', bgElevated: '#10345e',
    border: '#1d4e82', textPrimary: '#eef6ff', textSecondary: '#b9d4f2',
    textMuted: '#6f93b8', accent: '#2f7fd0', accentHover: '#ffc400',
    userBubbleBg: '#0d2c52', userBubbleBorder: '#2f7fd0'
  },
  'cassi-light': {
    bgPrimary: '#eef5fc', bgSecondary: '#ffffff', bgElevated: '#dcebf8',
    border: '#b9d4ee', textPrimary: '#0a2c52', textSecondary: '#33597f',
    textMuted: '#7b9cbd', accent: '#005ca9', accentHover: '#e6a800',
    userBubbleBg: '#d6e9fa', userBubbleBorder: '#8fbfec'
  },
  cute: {
    bgPrimary: '#fff0f5', bgSecondary: '#fff8fa', bgElevated: '#ffe0eb',
    border: '#f0c0d0', textPrimary: '#d4608a', textSecondary: '#b0507a',
    textMuted: '#e8a0b8', accent: '#ff6b9d', accentHover: '#ff8cb8',
    userBubbleBg: '#ffd5e5', userBubbleBorder: '#ffaac8'
  },
  preto: {
    bgPrimary: '#0a0a0a', bgSecondary: '#111111', bgElevated: '#1a1a1a',
    border: '#2a2a2a', textPrimary: '#f5f5f5', textSecondary: '#b5b5b5',
    textMuted: '#737373', accent: '#f5f5f5', accentHover: '#d4d4d4',
    userBubbleBg: '#1f1f1f', userBubbleBorder: '#333333'
  },
  branco: {
    bgPrimary: '#ffffff', bgSecondary: '#fafafa', bgElevated: '#f0f0f0',
    border: '#e0e0e0', textPrimary: '#111111', textSecondary: '#4d4d4d',
    textMuted: '#8a8a8a', accent: '#111111', accentHover: '#333333',
    userBubbleBg: '#f0f0f0', userBubbleBorder: '#d9d9d9'
  },
  'preto absoluto': {
    bgPrimary: '#000000', bgSecondary: '#000000', bgElevated: '#050505',
    border: '#1a1a1a', textPrimary: '#ffffff', textSecondary: '#c9c9c9',
    textMuted: '#7a7a7a', accent: '#ffffff', accentHover: '#d9d9d9',
    userBubbleBg: '#0a0a0a', userBubbleBorder: '#262626'
  },
};

const DEFAULT_THEME = 'dark';
const LIGHT_AUTO_THEME = 'lavender';   // tema usado quando navegador está em modo claro
const LS_KEY = 'copilot-riscos-theme';
const CUSTOM_THEMES_KEY = 'copilot-riscos-custom-themes';
const MAX_CUSTOM_THEMES = 8;

// =============================================================================
// AUTO-DETECÇÃO DE TEMA DO NAVEGADOR
// =============================================================================

/** Retorna 'lavender' se o navegador estiver em modo claro, 'dark' se escuro. */
function getAutoThemeName() {
  if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
    return LIGHT_AUTO_THEME;
  }
  return DEFAULT_THEME;
}

/** Verifica se o usuário escolheu um tema manualmente (tem algo salvo no localStorage). */
function hasUserChosenTheme() {
  return getSaved() !== null;
}

// =============================================================================
// APLICAR CORES
// =============================================================================

// Neon de uma familia so: deriva --od-cyan/--od-violet/--od-pink (nomes
// legados) do matiz do accent do tema, variando tom/brilho da MESMA cor.
// Nada de arco-iris. Tema sem cor (preto/branco) vira familia prata/cinza
// luminosa, visivel sem virar branco chapado.
function applyNeonFamily(colors) {
  const parse = (hex) => {
    const m = /^#([0-9a-f]{6})$/i.exec((hex || '').trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  };
  const acc = parse(colors.accent);
  if (!acc) return;
  const bg = parse(colors.bgPrimary) || [13, 17, 23];
  const bgLum = (0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2]) / 255;
  const dark = bgLum < 0.5;
  const [r, g, b] = acc.map(v => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = Math.round(h * 60); if (h < 0) h += 360;
  }
  const sat = max === 0 ? 0 : d / max;
  const st = document.documentElement.style;
  if (sat < 0.12) {
    // Tema monocromatico: prata luminoso no escuro, grafite no claro.
    const trio = dark
      ? ['hsl(0 0% 88%)', 'hsl(0 0% 62%)', 'hsl(0 0% 76%)']
      : ['hsl(0 0% 12%)', 'hsl(0 0% 38%)', 'hsl(0 0% 24%)'];
    st.setProperty('--od-cyan', trio[0]);
    st.setProperty('--od-violet', trio[1]);
    st.setProperty('--od-pink', trio[2]);
    return;
  }
  const sPct = Math.round(Math.min(96, Math.max(72, sat * 100)));
  const trio = dark
    ? [`hsl(${h} ${sPct}% 78%)`, `hsl(${h} ${sPct}% 62%)`, `hsl(${h} ${sPct}% 70%)`]
    : [`hsl(${h} ${sPct}% 30%)`, `hsl(${h} ${sPct}% 44%)`, `hsl(${h} ${sPct}% 37%)`];
  st.setProperty('--od-cyan', trio[0]);
  st.setProperty('--od-violet', trio[1]);
  st.setProperty('--od-pink', trio[2]);
}

function applyColors(colors) {
  const s = document.documentElement.style;
  if (colors.bgPrimary)        s.setProperty('--bg-primary',           colors.bgPrimary);
  if (colors.bgSecondary)      s.setProperty('--bg-secondary',         colors.bgSecondary);
  if (colors.bgElevated)       s.setProperty('--bg-elevated',          colors.bgElevated);
  if (colors.border)           s.setProperty('--border',               colors.border);
  if (colors.textPrimary)      s.setProperty('--text-primary',         colors.textPrimary);
  if (colors.textSecondary)    s.setProperty('--text-secondary',       colors.textSecondary);
  if (colors.textMuted)        s.setProperty('--text-muted',           colors.textMuted);
  if (colors.accent)           s.setProperty('--accent',               colors.accent);
  if (colors.accentHover)      s.setProperty('--accent-hover',         colors.accentHover);
  // Balão de mensagem do usuário no chat — antes ficava travado no valor inicial do :root
  if (colors.userBubbleBg)     s.setProperty('--user-bubble-bg',       colors.userBubbleBg);
  if (colors.userBubbleBorder) s.setProperty('--user-bubble-border',   colors.userBubbleBorder);
  // Texto sobre botoes de destaque: preto ou branco conforme a luminancia
  // do accent, para nenhum tema ficar com texto invisivel/destoando
  const acc = colors.accent || '';
  const m = /^#([0-9a-f]{6})$/i.exec(acc.trim());
  if (m) {
    const n = parseInt(m[1], 16);
    const lum = (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255;
    s.setProperty('--on-accent', lum > 0.62 ? '#111111' : '#ffffff');
  }
  applyNeonFamily(colors);
}

// =============================================================================
// PERSISTÊNCIA (localStorage)
// =============================================================================

function getSaved() {
  try { return JSON.parse(localStorage.getItem(LS_KEY)); } catch { return null; }
}

function save(name, colors) {
  const obj = { name, colors };
  localStorage.setItem(LS_KEY, JSON.stringify(obj));
}

function loadCustomThemes() {
  try { return JSON.parse(localStorage.getItem(CUSTOM_THEMES_KEY)) || {}; } catch { return {}; }
}

function saveCustomThemes(ct) {
  localStorage.setItem(CUSTOM_THEMES_KEY, JSON.stringify(ct));
}

// =============================================================================
// SYNC COLOR PICKERS
// =============================================================================

function syncPickers(colors) {
  const ids = [
    'bgPrimary', 'bgSecondary', 'bgElevated', 'border',
    'textPrimary', 'textSecondary', 'accent', 'accentHover',
    'userBubbleBg', 'userBubbleBorder',   // ← balão do usuário
  ];
  ids.forEach(id => {
    const el = document.getElementById('clr-' + id);
    if (el && colors[id]) el.value = colors[id];
  });
}

function readPickerColors() {
  return {
    bgPrimary:        document.getElementById('clr-bgPrimary').value,
    bgSecondary:      document.getElementById('clr-bgSecondary').value,
    bgElevated:       document.getElementById('clr-bgElevated').value,
    border:           document.getElementById('clr-border').value,
    textPrimary:      document.getElementById('clr-textPrimary').value,
    textSecondary:    document.getElementById('clr-textSecondary').value,
    textMuted:        document.getElementById('clr-textSecondary').value, // derivado
    accent:           document.getElementById('clr-accent').value,
    accentHover:      document.getElementById('clr-accentHover').value,
    userBubbleBg:     document.getElementById('clr-userBubbleBg')?.value     || '',
    userBubbleBorder: document.getElementById('clr-userBubbleBorder')?.value || '',
  };
}

// =============================================================================
// DRAGGABLE
// =============================================================================

function makeDraggable(popup, header) {
  if (!popup || !header) return;
  header.style.touchAction = 'none';
  let drag = null, raf = 0, pending = null;
  const apply = () => {
    raf = 0;
    if (!drag || !pending) return;
    const w = popup.offsetWidth, h = popup.offsetHeight;
    const x = Math.min(Math.max(pending.x - drag.gx, -w + 80), window.innerWidth - 80);
    const y = Math.min(Math.max(pending.y - drag.gy, 0), window.innerHeight - 48);
    popup.style.left = x + 'px';
    popup.style.top = y + 'px';
  };
  header.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest('button, input, select, textarea, a')) return;
    const rect = popup.getBoundingClientRect();
    // Congela na posicao visual atual: mata a animacao de entrada (fill both
    // mantinha translate(-50%,-50%) e fazia o popup teleportar ao arrastar)
    popup.style.animation = 'none';
    popup.style.transition = 'none';
    popup.style.transform = 'none';
    popup.style.left = rect.left + 'px';
    popup.style.top = rect.top + 'px';
    drag = { id: e.pointerId, gx: e.clientX - rect.left, gy: e.clientY - rect.top };
    pending = { x: e.clientX, y: e.clientY };
    popup.classList.add('dragging');
    try { header.setPointerCapture(e.pointerId); } catch (_) {}
    e.preventDefault();
  });
  header.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    pending = { x: e.clientX, y: e.clientY };
    if (!raf) raf = requestAnimationFrame(apply);
  });
  const end = (e) => {
    if (!drag || (e && e.pointerId !== undefined && e.pointerId !== drag.id)) return;
    if (raf) cancelAnimationFrame(raf);
    apply();
    drag = null; pending = null;
    popup.classList.remove('dragging');
  };
  header.addEventListener('pointerup', end);
  header.addEventListener('pointercancel', end);
}

// =============================================================================
// INICIALIZAÇÃO DA UI
// =============================================================================

function initThemeUI() {
  const popup = document.getElementById('theme-popup');
  const header = document.getElementById('theme-popup-header');
  const grid = document.getElementById('themeGrid');
  const userGrid = document.getElementById('themeUserGrid');
  const userCard = document.getElementById('themeUserCard');
  if (!popup || !grid) return;

  // Draggable
  if (!popup.dataset.dragWired) {
    popup.dataset.dragWired = '1';
    makeDraggable(popup, header);
  }

  const saved = getSaved();
  // Se tem tema salvo, usa o nome dele; senão, resolve pelo auto-detect
  const activeName = saved ? saved.name : getAutoThemeName();
  const customThemes = loadCustomThemes();

  // Render preset swatches
  grid.innerHTML = Object.entries(THEMES).map(([name, c]) => `
    <div class="theme-swatch${name === activeName ? ' active' : ''}" data-theme="${name}">
      <div class="theme-swatch-colors">
        <span style="background:${c.bgPrimary}"></span>
        <span style="background:${c.bgSecondary}"></span>
        <span style="background:${c.textPrimary}"></span>
        <span style="background:${c.accent}"></span>
      </div>
      ${name === 'dark' ? 'original' : name}
    </div>
  `).join('');

  // Render custom theme swatches
  const customEntries = Object.entries(customThemes);
  if (customEntries.length > 0 && userGrid && userCard) {
    userCard.style.display = '';
    userGrid.innerHTML = customEntries.map(([name, c]) => `
      <div class="theme-swatch${name === activeName ? ' active' : ''}" data-theme="${name}" data-custom="1">
        <div class="theme-swatch-colors">
          <span style="background:${c.bgPrimary}"></span>
          <span style="background:${c.bgSecondary}"></span>
          <span style="background:${c.textPrimary}"></span>
          <span style="background:${c.accent}"></span>
        </div>
        <span class="theme-swatch-name">${name}</span>
        <button type="button" class="theme-delete-btn" data-delete="${name}" title="Deletar tema">&#x2716;</button>
      </div>
    `).join('');
  } else if (userCard) {
    userCard.style.display = 'none';
  }

  // Click handlers — preset grid
  function clearAllActive() {
    [grid, userGrid].filter(Boolean).forEach(g =>
      g.querySelectorAll('.theme-swatch').forEach(s => s.classList.remove('active'))
    );
  }

  grid.querySelectorAll('.theme-swatch').forEach(sw => {
    sw.addEventListener('click', () => {
      const name = sw.dataset.theme;
      const colors = THEMES[name];
      if (!colors) return;
      applyColors(colors);
      clearAllActive();
      sw.classList.add('active');
      syncPickers(colors);
      save(name, colors);
    });
  });

  // Click handlers — custom grid
  if (userGrid) {
    userGrid.addEventListener('click', (e) => {
      const delBtn = e.target.closest('.theme-delete-btn');
      if (delBtn) {
        const name = delBtn.dataset.delete;
        const ct = loadCustomThemes();
        delete ct[name];
        saveCustomThemes(ct);
        initThemeUI(); // re-render
        return;
      }
      const sw = e.target.closest('.theme-swatch');
      if (!sw) return;
      const name = sw.dataset.theme;
      const colors = customThemes[name];
      if (!colors) return;
      applyColors(colors);
      clearAllActive();
      sw.classList.add('active');
      syncPickers(colors);
      save(name, colors);
    });
  }

  // Tabs
  const tabs = document.getElementById('theme-tabs');
  if (tabs) {
    tabs.addEventListener('click', (e) => {
      const tab = e.target.closest('.theme-tab');
      if (!tab) return;
      const targetId = tab.dataset.tab;
      tabs.querySelectorAll('.theme-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      document.querySelectorAll('.theme-tab-panel').forEach(p => p.style.display = 'none');
      const panel = document.getElementById(targetId);
      if (panel) panel.style.display = '';
    });
  }

  // Color pickers — live preview
  document.querySelectorAll('#themeCustom input[type="color"]').forEach(input => {
    input.addEventListener('input', () => {
      const colors = readPickerColors();
      applyColors(colors);
      // Save as current (unnamed) custom
      save('_custom', colors);
      clearAllActive();
    });
  });

  // Save custom theme
  const saveBtn = document.getElementById('theme-save-go');
  const saveInput = document.getElementById('theme-save-name');
  const saveError = document.getElementById('theme-save-error');
  if (saveBtn && saveInput) {
    saveBtn.addEventListener('click', () => {
      const name = saveInput.value.trim();
      if (!name) {
        saveError.textContent = 'Digite um nome para o tema.';
        saveError.style.display = 'block';
        return;
      }
      if (THEMES[name]) {
        saveError.textContent = 'Esse nome é reservado.';
        saveError.style.display = 'block';
        return;
      }
      const ct = loadCustomThemes();
      if (!ct[name] && Object.keys(ct).length >= MAX_CUSTOM_THEMES) {
        saveError.textContent = `Máximo de ${MAX_CUSTOM_THEMES} temas customizados.`;
        saveError.style.display = 'block';
        return;
      }
      saveError.style.display = 'none';
      const colors = readPickerColors();
      ct[name] = colors;
      saveCustomThemes(ct);
      save(name, colors);
      saveInput.value = '';
      initThemeUI(); // re-render grids
    });
  }

  // Export
  const exportBtn = document.getElementById('theme-export-btn');
  if (exportBtn) {
    exportBtn.addEventListener('click', () => {
      const colors = readPickerColors();
      const json = JSON.stringify({ name: 'custom-export', colors }, null, 2);
      navigator.clipboard.writeText(json).then(() => {
        exportBtn.textContent = '✓ Copiado!';
        setTimeout(() => { exportBtn.innerHTML = '&#x2913; Exportar'; }, 1500);
      }).catch(() => {
        // Fallback: show in textarea
        const area = document.getElementById('theme-import-area');
        if (area) { area.value = json; area.classList.remove('hidden'); }
      });
    });
  }

  // Import
  const importBtn = document.getElementById('theme-import-btn');
  const importArea = document.getElementById('theme-import-area');
  const importActions = document.getElementById('theme-import-actions');
  const importGo = document.getElementById('theme-import-go');
  const importCancel = document.getElementById('theme-import-cancel');

  if (importBtn && importArea && importActions) {
    importBtn.addEventListener('click', () => {
      importArea.classList.remove('hidden');
      importActions.classList.remove('hidden');
      importArea.value = '';
      importArea.focus();
    });
    if (importCancel) {
      importCancel.addEventListener('click', () => {
        importArea.classList.add('hidden');
        importActions.classList.add('hidden');
      });
    }
    if (importGo) {
      importGo.addEventListener('click', () => {
        try {
          const data = JSON.parse(importArea.value);
          const colors = data.colors || data;
          if (!colors.bgPrimary) throw new Error('Invalid');
          applyColors(colors);
          syncPickers(colors);
          save(data.name || '_imported', colors);
          clearAllActive();
          importArea.classList.add('hidden');
          importActions.classList.add('hidden');
          initThemeUI(); // re-render to update active state
        } catch {
          importArea.style.borderColor = 'var(--danger)';
          setTimeout(() => { importArea.style.borderColor = ''; }, 1500);
        }
      });
    }
  }

  // Reset
  const resetBtn = document.getElementById('theme-reset-btn');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      localStorage.removeItem(LS_KEY);
      const autoName = getAutoThemeName();
      const colors = THEMES[autoName];
      applyColors(colors);
      syncPickers(colors);
      clearAllActive();
      grid.querySelectorAll('.theme-swatch').forEach(sw => {
        if (sw.dataset.theme === autoName) sw.classList.add('active');
      });
    });
  }

  // Sync pickers to current theme
  if (saved && saved.colors) {
    syncPickers(saved.colors);
  } else {
    syncPickers(THEMES[getAutoThemeName()]);
  }
}

// =============================================================================
// BOOT — ao carregar a página
// =============================================================================

(function boot() {
  const saved = getSaved();

  if (saved && saved.colors) {
    // Usuário já escolheu um tema manualmente → aplicar
    applyColors(saved.colors);
  } else {
    // Sem tema salvo → auto-detect pelo prefers-color-scheme do navegador
    const autoName = getAutoThemeName();
    applyColors(THEMES[autoName]);
  }

  // Listener para mudança de tema do OS em tempo real.
  // Só atua se o usuário NÃO tiver escolhido um tema manualmente.
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener('change', (e) => {
      if (hasUserChosenTheme()) return; // respeita a escolha manual
      const autoName = e.matches ? LIGHT_AUTO_THEME : DEFAULT_THEME;
      applyColors(THEMES[autoName]);
    });
  }

  // Botão de abrir/fechar o popup
  document.addEventListener('DOMContentLoaded', () => {
    const toggleBtn = document.getElementById('theme-toggle-btn');
    const popup = document.getElementById('theme-popup');
    const closeBtn = document.getElementById('close-theme-popup');

    if (toggleBtn && popup) {
      toggleBtn.addEventListener('click', () => {
        const isHidden = popup.classList.contains('hidden');
        if (isHidden) {
          popup.classList.remove('hidden');
          // Reset position to center
          popup.style.left = '50%';
          popup.style.top = '46%';
          popup.style.transform = 'translate(-50%, -50%)';
          initThemeUI();
        } else {
          popup.classList.add('hidden');
        }
      });

      if (closeBtn) {
        closeBtn.addEventListener('click', () => {
          popup.classList.add('hidden');
        });
      }

      // Fechar com Escape
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !popup.classList.contains('hidden')) {
          popup.classList.add('hidden');
        }
      });
    }
  });
})();


/* ── Efeitos neon nos botões e textos (opcional, padrão ligado) ──────────
   Interruptor na janela de temas. A classe html.neon-ui liga a camada
   neon do main.css; as cores derivam do tema ativo via variáveis CSS,
   então trocar o tema muda o brilho na hora. */
(function () {
  var KEY = 'copilot-neon-ui';
  function isOn() {
    try { return localStorage.getItem(KEY) !== '0'; } catch (e) { return true; }
  }
  function apply(on) {
    document.documentElement.classList.toggle('neon-ui', on);
    var btn = document.getElementById('neon-ui-toggle');
    var state = document.getElementById('neon-ui-state');
    if (btn) btn.setAttribute('aria-checked', on ? 'true' : 'false');
    if (state) state.textContent = on ? 'Ligado' : 'Desligado';
  }
  document.addEventListener('DOMContentLoaded', function () {
    apply(isOn());
    var btn = document.getElementById('neon-ui-toggle');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var on = !isOn();
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) {}
      apply(on);
    });
  });
})();
