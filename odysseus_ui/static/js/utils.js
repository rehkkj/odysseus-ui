// ===========================================================================
// 3. UTILITÁRIOS DE UI
// ===========================================================================

function escapeHtml(text) {
  const div = document.createElement('div');
  div.appendChild(document.createTextNode(String(text)));
  return div.innerHTML;
}

function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function showToast(message, duration = 3000) {
  const existing = document.getElementById('toast');
  if (existing) existing.remove();
  const toast = document.createElement('div');
  toast.id = 'toast';
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast?.remove(), duration);
}

function scrollToBottom() {
  const c = document.getElementById('chat-container');
  if (c) c.scrollTop = c.scrollHeight;
}

function setStreamingUI(streaming) {
  const sendBtn = document.getElementById('send-btn');
  const stopBtn = document.getElementById('stop-btn');
  const input   = document.getElementById('message-input');
  sendBtn.classList.toggle('hidden', streaming);
  stopBtn.classList.toggle('hidden', !streaming);
  input.disabled = streaming;
  if (streaming) {
    input.placeholder = 'Aguarde a resposta da IA…';
  } else {
    input.placeholder = 'Digite sua mensagem… (Enter envia, Shift+Enter = nova linha)';
    sendBtn.disabled = !input.value.trim();
  }
}

function setUploadLoading(show, text = '') {
  const bar = document.getElementById('upload-loading');
  const txt = document.getElementById('upload-loading-text');
  bar.classList.toggle('hidden', !show);
  if (show && txt) txt.textContent = text || 'Processando arquivo(s) via OCR…';
}
