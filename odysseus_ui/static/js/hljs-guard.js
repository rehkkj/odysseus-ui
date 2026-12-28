/**
 * hljs-guard.js — Proteção contra falha de carregamento do highlight.js
 *
 * Problema: O CDN de highlight.js pode falhar ao carregar (rede instável,
 * tracking prevention do navegador bloqueando o domínio, CDN fora do ar).
 * Quando isso acontece, `marked` chama `hljs.getLanguage(...)` e explode
 * com "hljs is not defined", capturado erroneamente como "Erro de conexão".
 *
 * Solução:
 *   1. Proxy via Object.defineProperty — se hljs faltar, um stub no-op previne crash
 *   2. Reload dinâmico com fallback entre múltiplos CDNs
 *   3. Toast informativo ao usuário durante o reload
 *
 * Deve ser carregado APÓS o <script> CDN do highlight.js e ANTES do app.js.
 */
'use strict';

(function () {

  // ─── CONFIGURAÇÃO ──────────────────────────────────────────────────────────
  const HLJS_CDN_URLS = [
    'https://cdn.jsdelivr.net/npm/highlight.js@11.9.0/highlight.min.js',
    'https://unpkg.com/highlight.js@11.9.0/lib/highlight.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.9.0/highlight.min.js',
  ];
  const RELOAD_TIMEOUT_MS = 8000;

  // ─── STUB NO-OP ────────────────────────────────────────────────────────────
  // Previne crash quando hljs está indisponível — código aparece sem highlight
  function createHljsStub() {
    return {
      getLanguage:    () => null,
      highlight:      (code) => ({ value: String(code) }),
      highlightAuto:  (code) => ({ value: String(code) }),
      highlightElement: () => {},
      listLanguages:  () => [],
      _isStub: true,
    };
  }

  // ─── PROXY DE ACESSO ───────────────────────────────────────────────────────
  // Intercepta window.hljs: se desaparecer, retorna stub em vez de undefined
  let _hljsRef = window.hljs || null;

  Object.defineProperty(window, 'hljs', {
    get() {
      if (_hljsRef && !_hljsRef._isStub) return _hljsRef;
      // hljs sumiu — usa stub e tenta recarregar em background
      if (!_hljsRef || _hljsRef._isStub) {
        if (!_hljsRef) _hljsRef = createHljsStub();
        scheduleReload();
      }
      return _hljsRef;
    },
    set(v) {
      _hljsRef = v;
    },
    configurable: true,
    enumerable: true,
  });

  // ─── RELOAD DINÂMICO ───────────────────────────────────────────────────────
  let _reloadInFlight = false;
  let _reloadAttempts = 0;
  const MAX_RELOAD_ATTEMPTS = HLJS_CDN_URLS.length;

  function scheduleReload() {
    if (_reloadInFlight || _reloadAttempts >= MAX_RELOAD_ATTEMPTS) return;
    _reloadInFlight = true;
    _reloadAttempts++;
    console.warn('[hljs-guard] highlight.js indisponível — recarregando CDN…');
    showReloadToast();
    reloadHljsFromCDN()
      .then(() => {
        _reloadInFlight = false;
        console.info('[hljs-guard] highlight.js recarregado com sucesso.');
        rehighlightVisible();
      })
      .catch(err => {
        _reloadInFlight = false;
        console.error('[hljs-guard] Falha ao recarregar highlight.js:', err);
      });
  }

  function reloadHljsFromCDN(urlIndex = 0) {
    return new Promise((resolve, reject) => {
      if (urlIndex >= HLJS_CDN_URLS.length) {
        reject(new Error('Todos os CDNs falharam'));
        return;
      }

      const old = document.querySelector('script[data-hljs-guard], script[src*="highlight.min.js"]');
      if (old) old.remove();

      const script = document.createElement('script');
      script.src = HLJS_CDN_URLS[urlIndex];
      script.async = true;
      script.setAttribute('data-hljs-guard', '1');
      script.crossOrigin = 'anonymous';
      script.referrerPolicy = 'no-referrer';

      const timeout = setTimeout(() => {
        script.remove();
        reloadHljsFromCDN(urlIndex + 1).then(resolve).catch(reject);
      }, RELOAD_TIMEOUT_MS);

      script.onload = () => {
        clearTimeout(timeout);
        if (window.hljs && !window.hljs._isStub) {
          _hljsRef = window.hljs;
          resolve();
        } else {
          reloadHljsFromCDN(urlIndex + 1).then(resolve).catch(reject);
        }
      };
      script.onerror = () => {
        clearTimeout(timeout);
        reloadHljsFromCDN(urlIndex + 1).then(resolve).catch(reject);
      };

      document.head.appendChild(script);
    });
  }

  /**
   * Após reload bem-sucedido, re-aplica highlight nos blocos de código visíveis.
   */
  function rehighlightVisible() {
    if (!_hljsRef || _hljsRef._isStub) return;
    document.querySelectorAll('pre code:not([data-highlighted])').forEach(el => {
      try { _hljsRef.highlightElement(el); } catch (_) {}
    });
  }


  // ─── TOAST VISUAL ──────────────────────────────────────────────────────────
  function showReloadToast() {
    if (typeof window.showToast === 'function') {
      window.showToast('⏳ Recarregando…', 4000);
    }
  }

  // ─── INICIALIZAÇÃO ─────────────────────────────────────────────────────────
  // Se o CDN falhou no carregamento inicial, já instala o stub
  if (!_hljsRef) {
    console.warn('[hljs-guard] highlight.js não carregou do CDN — usando stub.');
    _hljsRef = createHljsStub();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => scheduleReload());
    } else {
      scheduleReload();
    }
  }

})();
