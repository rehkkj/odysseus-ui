
// ===========================================================================
// 4. RENDERIZAÇÃO
// ===========================================================================

function renderMarkdown(text) {
  if (!text) return '';
  const escaped = text.replace(/\\\$/g, '&#36;');
  const rawHtml  = marked.parse(escaped);
  return DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS: [
      'p','br','strong','em','u','s','del','code','pre','hr',//'blockquote',
      'ul','ol','li','h1','h2','h3','h4','h5','h6',
      'table','thead','tbody','tr','th','td','a','img','div','span',
    ],
    ALLOWED_ATTR: ['href','src','alt','title','class','id','target','rel'],
  });
}

function isMarkdownTable(text) {
  return Boolean(text && text.includes('|') && /\|[\s\-:]+\|/.test(text));
}

function extractAiContent(rawOutput) {
  if (!rawOutput) return '';
  let parsed;
  const s = typeof rawOutput === 'string' ? rawOutput : JSON.stringify(rawOutput);
  try { parsed = JSON.parse(s.trim()); } catch (_) { return ''; }
  if (Array.isArray(parsed)) {
    const texts = parsed.filter(i => i?.type === 'text' && i?.text).map(i => i.text);
    if (texts.length > 0) {
      try {
        const inner = JSON.parse(texts[0]);
        if (inner?.choices?.[0]?.message?.content) return inner.choices[0].message.content;
      } catch (_) {}
    }
    return '';
  }
  if (parsed?.choices?.[0]?.message?.content) return parsed.choices[0].message.content;
  return '';
}

// ---------------------------------------------------------------------------
// 4a. extractGenieData — detecta resposta do Genie Space
// ---------------------------------------------------------------------------
function extractGenieData(rawOutput) {
  if (!rawOutput) return null;
  // Suporta rawOutput como string OU objeto (caso SSE serialize output como nested object)
  let stripped;
  if (typeof rawOutput === 'object') {
    try { stripped = JSON.stringify(rawOutput); } catch (_) { return null; }
  } else {
    stripped = String(rawOutput).trim();
  }
  if (!stripped.startsWith('{') && !stripped.startsWith('[')) return null;

  let parsed;
  try { parsed = JSON.parse(stripped); } catch (_) { return null; }

  // Helper: tenta extrair tabela de um objeto candidato
  function _tryExtractTable(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    const content = obj.content;
    if (!content || typeof content !== 'object') return null;
    const queryAttachments = content.queryAttachments;
    if (!Array.isArray(queryAttachments) || queryAttachments.length === 0) return null;
    const attachment = queryAttachments[0];
    if (!attachment || typeof attachment !== 'object') return null;
    const sr = attachment.statement_response;
    if (!sr || typeof sr !== 'object') return null;
    if (sr?.status?.state !== 'SUCCEEDED') return null;
    const columnsInfo = sr?.manifest?.schema?.columns || [];
    const colNames = columnsInfo.map((col, i) => col.name || `col_${i}`);
    const dataArray = sr?.result?.data_array || [];
    if (!dataArray.length || !colNames.length) return null;
    const rows = dataArray.map(rowItem => {
      if (Array.isArray(rowItem)) return rowItem.map(v => v ?? '');
      if (rowItem && typeof rowItem === 'object' && rowItem.values) {
        return rowItem.values.map(val => {
          if (val && typeof val === 'object') return val.string_value ?? val.int_value ?? val.double_value ?? '';
          return val ?? '';
        });
      }
      return colNames.map(() => '');
    });
    return { columns: colNames, rows };
  }

  // Caso 1: Array de [{type:'text', text:'...'}] — tenta CADA item (não só o primeiro)
  if (Array.isArray(parsed)) {
    const texts = parsed.filter(i => i?.type === 'text' && i?.text).map(i => i.text);
    for (const t of texts) {
      try {
        const inner = JSON.parse(t);
        const result = _tryExtractTable(inner);
        if (result) return result;
      } catch (_) { /* tenta próximo */ }
    }
    return null;
  }

  // Caso 2: {type:'text', text:'...'} — single wrapper
  if (parsed?.type === 'text' && parsed?.text) {
    try {
      const inner = JSON.parse(parsed.text);
      const result = _tryExtractTable(inner);
      if (result) return result;
    } catch (_) {}
    return null;
  }

  // Caso 3: objeto direto {content: {queryAttachments: [...]}}
  return _tryExtractTable(parsed);
}

// ---------------------------------------------------------------------------
// 4b. parseRetrievalDocs — detecta docs de vector search
// ---------------------------------------------------------------------------
function parseRetrievalDocs(rawOutput) {
  if (!rawOutput) return null;
  const stripped = (typeof rawOutput === 'string' ? rawOutput : JSON.stringify(rawOutput)).trim();
  if (!stripped.startsWith('{') && !stripped.startsWith('[')) return null;

  let data;
  try { data = JSON.parse(stripped); } catch (_) { return null; }

  const isDocList = (arr) =>
    Array.isArray(arr) && arr.length > 0 &&
    arr.every(d => d && typeof d === 'object' && 'page_content' in d);

  if (isDocList(data)) return data;
  if (Array.isArray(data)) {
    for (const item of data) {
      if (item?.type === 'text' && item?.text) {
        try { const inner = JSON.parse(item.text); if (isDocList(inner)) return inner; } catch (_) {}
      }
    }
  }
  if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
    for (const key of ['results', 'documents', 'content', 'data', 'hits']) {
      if (isDocList(data[key])) return data[key];
      if (typeof data[key] === 'string') {
        try { const inner = JSON.parse(data[key]); if (isDocList(inner)) return inner; } catch (_) {}
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 4c. renderGenieTable — tabela Markdown dentro de janela com scroll
// ---------------------------------------------------------------------------
function renderGenieTable(data) {
  const rowCount = data.rows.length;
  const colCount = data.columns.length;

  const cell = v => String(v ?? '').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');

  const header    = '| ' + data.columns.map(c => cell(c)).join(' | ') + ' |';
  const separator = '| ' + data.columns.map(() => ':---').join(' | ') + ' |';
  const rows      = data.rows.map(row =>
    '| ' + data.columns.map((_, i) => cell(row[i])).join(' | ') + ' |'
  );

  const mdTable   = [header, separator, ...rows].join('\n');
  const tableHtml = renderMarkdown(mdTable);

  return `
    <div class="genie-table-wrapper">
      <div class="genie-table-meta">📊 ${rowCount} × ${colCount}</div>
      <div class="genie-table-scroll">${tableHtml}</div>
    </div>`;
}

// ---------------------------------------------------------------------------
// 4d. renderRetrievalDocs — cards expansíveis de documentos (vector search)
// ---------------------------------------------------------------------------
function renderRetrievalDocs(docs) {
  const header = `<div class="retrieval-docs-header">📚 ${docs.length} documento${docs.length !== 1 ? 's' : ''} recuperado${docs.length !== 1 ? 's' : ''}</div>`;

  const cardsHtml = docs.map((doc, i) => {
    const meta   = doc.metadata || {};
    const cod    = meta.Cod_SDC || '';
    const titulo = meta.Titulo || `Documento ${i + 1}`;
    const label  = cod ? `📄 ${cod} — ${titulo}` : `📄 ${titulo}`;
    return `
      <div class="retrieval-doc" data-idx="${i}">
        <div class="retrieval-doc-header">
          <span>${escapeHtml(label)}</span>
          <span class="retrieval-doc-chevron">▶</span>
        </div>
        <div class="retrieval-doc-content">${escapeHtml(doc.page_content || '')}</div>
      </div>`;
  }).join('');

  return `<div class="retrieval-docs-container">${header}${cardsHtml}</div>`;
}

function bindRetrievalDocToggles(container) {
  container.querySelectorAll('.retrieval-doc-header').forEach(header => {
    header.addEventListener('click', () => {
      const doc     = header.closest('.retrieval-doc');
      const chevron = header.querySelector('.retrieval-doc-chevron');
      doc.classList.toggle('expanded');
      chevron.textContent = doc.classList.contains('expanded') ? '▼' : '▶';
    });
  });
}

// ---------------------------------------------------------------------------
// 4e. renderToolOutput — dispatcher principal
// ---------------------------------------------------------------------------
function renderToolOutput(output) {
  if (!output) return '';
  // Suporta output como objeto (Genie via SSE pode vir como nested object)
  const trimmed = (typeof output === 'string' ? output : JSON.stringify(output)).trim();

  const docs = parseRetrievalDocs(trimmed);
  if (docs) return renderRetrievalDocs(docs);

  const genieData = extractGenieData(trimmed);
  if (genieData) return renderGenieTable(genieData);

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed?.choices?.[0]?.message?.content) return renderMarkdown(parsed.choices[0].message.content);
      if (Array.isArray(parsed)) {
        const texts = parsed.filter(i => i?.type === 'text' && i?.text).map(i => {
          try {
            const inner = JSON.parse(i.text);
            if (inner?.choices?.[0]?.message?.content) return inner.choices[0].message.content;
          } catch (_) {}
          return i.text;
        });
        if (texts.length) return renderMarkdown(texts.join('\n\n'));
      }
      return `<code class="tool-code">${escapeHtml(JSON.stringify(parsed, null, 2))}</code>`;
    } catch (_) {}
  }

  return renderMarkdown(trimmed);
}

// ---------------------------------------------------------------------------
// 4f. renderAssistantContent — separa Análise (card expansível) + Síntese Final
// ---------------------------------------------------------------------------
function renderAssistantContent(content) {
  if (!content) return '';

  const ANALYSIS_MARKER  = '## 🤖 Análise dos Agentes Especializados';
  const SYNTHESIS_MARKER = '---\n## 📋 Síntese Final';

  const aIdx = content.indexOf(ANALYSIS_MARKER);
  const sIdx = content.indexOf(SYNTHESIS_MARKER);

  if (aIdx === -1 || sIdx === -1 || sIdx <= aIdx) {
    return renderMarkdown(content);
  }

  const analysisBody  = content.slice(aIdx + ANALYSIS_MARKER.length, sIdx).trim();
  const synthesisBody = content.slice(sIdx + SYNTHESIS_MARKER.length).trim();

  return `
    <div class="combined-analysis-card">
      <button class="combined-analysis-header" type="button">
        <span>🤖 Análise dos Agentes Especializados</span>
        <span class="combined-chevron">▶</span>
      </button>
      <div class="combined-analysis-body">
        <div class="combined-body-toolbar">
          <button class="table-wrap-btn" type="button" title="Alternar quebra de texto nas tabelas">⇔ Col. fixa</button>
        </div>
        <div class="combined-body-content">${renderMarkdown(analysisBody)}</div>
      </div>
    </div>
    <div class="combined-synthesis">
      <div class="combined-synthesis-label">📋 Síntese Final</div>
      ${renderMarkdown(synthesisBody)}
    </div>`;
}

function bindCombinedCardToggles(container) {
  // Expande / colapsa o card de análise
  container.querySelectorAll('.combined-analysis-header').forEach(btn => {
    btn.addEventListener('click', () => {
      const card    = btn.closest('.combined-analysis-card');
      const chevron = btn.querySelector('.combined-chevron');
      card.classList.toggle('expanded');
      chevron.textContent = card.classList.contains('expanded') ? '▼' : '▶';
    });
  });

  // Botão ⇔ Col. fixa / ↩ Quebra — alterna wrap nas tabelas dentro do card
  container.querySelectorAll('.table-wrap-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const body   = btn.closest('.combined-analysis-body');
      const isWrap = body.classList.toggle('wrap-mode');
      btn.classList.toggle('active', isWrap);
      btn.textContent = isWrap ? '↩ Quebra' : '⇔ Col. fixa';
    });
  });
}

// ---------------------------------------------------------------------------
// 4h. postProcessTableCells — células longas ficam colapsadas com toggle ›/‹
//     Threshold: 80 chars. Células curtas não são processadas.
//     collapsed (preview truncado + ›) ↔ full (conteúdo completo + ‹ recolher)
//     Opera sobre DOM real (após DOMPurify) — sem riscos de XSS.
// ---------------------------------------------------------------------------
function postProcessTableCells(container) {
  const THRESHOLD = 80;

  container.querySelectorAll('table td').forEach(td => {
    const text = td.textContent.trim();
    if (text.length <= THRESHOLD) return;

    const originalHtml = td.innerHTML;
    const preview = text.slice(0, THRESHOLD) + '…';

    // ── visão colapsada: preview + botão › ─────────────────────────────────
    const collapsed = document.createElement('div');
    collapsed.className = 'td-cell-collapsed';

    const previewSpan = document.createElement('span');
    previewSpan.className = 'td-cell-preview';
    previewSpan.textContent = preview;

    const expandBtn = document.createElement('span');
    expandBtn.className = 'td-expand-btn';
    expandBtn.textContent = '›';
    expandBtn.title = 'Ver completo';
    expandBtn.setAttribute('role', 'button');
    expandBtn.setAttribute('tabindex', '0');

    collapsed.appendChild(previewSpan);
    collapsed.appendChild(expandBtn);

    // ── visão expandida: conteúdo completo + botão ‹ recolher ───────────────
    const full = document.createElement('div');
    full.className = 'td-cell-full';
    full.innerHTML = originalHtml;
    full.style.display = 'none';

    const collapseBtn = document.createElement('span');
    collapseBtn.className = 'td-collapse-btn';
    collapseBtn.textContent = '‹ recolher';
    collapseBtn.title = 'Recolher';
    collapseBtn.setAttribute('role', 'button');
    collapseBtn.setAttribute('tabindex', '0');
    full.appendChild(collapseBtn);

    // ── monta a célula ──────────────────────────────────────────────────────
    td.innerHTML = '';
    td.classList.add('td-expandable');
    td.appendChild(collapsed);
    td.appendChild(full);

    expandBtn.addEventListener('click', () => {
      collapsed.style.display = 'none';
      full.style.display = '';
    });
    collapseBtn.addEventListener('click', () => {
      full.style.display = 'none';
      collapsed.style.display = '';
    });
  });
}

// ---------------------------------------------------------------------------
// 4g. buildCombinedContent — monta sub-agentes + síntese (igual ao Streamlit)
// ---------------------------------------------------------------------------
function buildCombinedContent(toolAiContents, finalText) {
  if (!toolAiContents.length) return finalText;
  let combined = '## 🤖 Análise dos Agentes Especializados\n\n';
  toolAiContents.forEach((resp, idx) => {
    if (toolAiContents.length > 1) combined += `### 🔹 [${idx + 1}] ${resp.toolName}\n\n`;
    combined += `${resp.content}\n\n`;
  });
  combined += `---\n## 📋 Síntese Final\n\n${finalText}`;
  return combined;
}
