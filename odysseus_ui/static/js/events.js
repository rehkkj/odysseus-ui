
// ===========================================================================
// 8. EVENT LISTENERS
// ===========================================================================

document.addEventListener('DOMContentLoaded', async () => {

  document.getElementById('new-chat-btn').addEventListener('click', startNewChat);
  document.getElementById('sidebar-toggle').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('collapsed');
  });
  document.getElementById('send-btn').addEventListener('click', sendMessage);
  document.getElementById('stop-btn').addEventListener('click', () => {
    stopPolling();
    showToast('Geração interrompida.');
  });
  document.getElementById('message-input').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });
  document.getElementById('message-input').addEventListener('input', function () {
    this.style.height = 'auto';
    this.style.height = Math.min(this.scrollHeight, 200) + 'px';
    document.getElementById('send-btn').disabled = !this.value.trim();
  });
  document.getElementById('attach-btn').addEventListener('click', () => {
    document.getElementById('file-input').click();
  });
  document.getElementById('file-input').addEventListener('change', e => {
    Array.from(e.target.files || []).forEach(file => state.attachedFiles.push({ name: file.name, file }));
    updateFileChips();
    e.target.value = '';
  });

  const chatContainer = document.getElementById('chat-container');
  chatContainer.addEventListener('dragover', e => {
    e.preventDefault();
    chatContainer.style.outline = '2px dashed var(--accent)';
    chatContainer.style.outlineOffset = '-4px';
  });
  chatContainer.addEventListener('dragleave', () => { chatContainer.style.outline = ''; });
  chatContainer.addEventListener('drop', e => {
    e.preventDefault();
    chatContainer.style.outline = '';
    const supportedExts = ['.pdf', '.csv', '.docx'];
    const supported = Array.from(e.dataTransfer.files).filter(f => supportedExts.some(ext => f.name.toLowerCase().endsWith(ext)));
    if (supported.length) {
      supported.forEach(file => state.attachedFiles.push({ name: file.name, file }));
      updateFileChips();
      showToast(`📎 ${supported.length} arquivo(s) adicionado(s).`);
    }
  });

  document.getElementById('history-search').addEventListener('input', function () {
    const query = this.value.toLowerCase().trim();
    document.querySelectorAll('.history-session').forEach(btn => {
      btn.style.display = btn.textContent.toLowerCase().includes(query) ? '' : 'none';
    });
  });
  document.querySelectorAll('.chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const input = document.getElementById('message-input');
      input.value = chip.dataset.text;
      input.dispatchEvent(new Event('input'));
    });
  });

  // Painel de ferramentas
  document.getElementById('tool-panel-toggle').addEventListener('click', toggleToolPanel);
  document.getElementById('tool-panel-close').addEventListener('click', closeToolPanel);
  document.getElementById('tool-panel-clear').addEventListener('click', clearToolPanel);

  // Habilita redimensionamento do painel via drag na borda esquerda
  initToolPanelResize();

  // ===========================================================================
  // 9. INICIALIZAÇÃO
  // ===========================================================================
  await fetchUserInfo();
  resumePendingJob();
  await fetchHistory();
});
