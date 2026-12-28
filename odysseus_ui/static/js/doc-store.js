/**
 * doc-store.js — Persistência dos documentos editáveis (equivalente ao hook useDocuments()).
 *
 * Armazena no IndexedDB do navegador (fallback automático para localStorage).
 * Totalmente separado do estado do chat: um documento é uma CÓPIA do markdown
 * da resposta — editar o documento nunca altera state.messages.
 *
 * API (todas async):
 *   DocStore.newDoc({ title, html, markdown, sourceKey, owner }) -> doc (síncrono, ainda não salvo)
 *   DocStore.create(fields)              -> doc salvo + versão inicial
 *   DocStore.get(id)                     -> doc | null
 *   DocStore.list(owner)                 -> docs do usuário (mais recentes primeiro)
 *   DocStore.findBySource(key, owner)    -> doc mais recente criado a partir da mesma resposta
 *   DocStore.save(doc)                   -> doc (atualiza updatedAt)
 *   DocStore.remove(id)                  -> remove doc + versões
 *   DocStore.addVersion(doc, reason)     -> snapshot
 *   DocStore.listVersions(docId)         -> snapshots (mais recentes primeiro)
 *   DocStore.backendName()               -> 'IndexedDB' | 'localStorage'
 */
(function (root) {
  'use strict';

  const DB_NAME = 'copilot-riscos-docs';
  const DB_VERSION = 1;
  const LS_PREFIX = 'copilot-riscos-docs:';
  const MAX_VERSIONS = 50;

  function uid() {
    if (root.crypto && typeof root.crypto.randomUUID === 'function') return root.crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  // ── Backend IndexedDB ─────────────────────────────────────────────────────
  function openDb() {
    return new Promise((resolve, reject) => {
      if (!root.indexedDB) return reject(new Error('IndexedDB indisponível'));
      const req = root.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('documents')) {
          const s = db.createObjectStore('documents', { keyPath: 'id' });
          s.createIndex('owner', 'owner');
          s.createIndex('sourceKey', 'sourceKey');
        }
        if (!db.objectStoreNames.contains('versions')) {
          const v = db.createObjectStore('versions', { keyPath: 'id' });
          v.createIndex('docId', 'docId');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('IndexedDB bloqueado'));
    });
  }

  function idbBackend(db) {
    const run = (store, mode, op) => new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = op(tx.objectStore(store));
      let value;
      if (req) req.onsuccess = () => { value = req.result; };
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Transação abortada'));
    });
    return {
      name: 'IndexedDB',
      get: (s, id) => run(s, 'readonly', st => st.get(id)).then(v => v || null),
      put: (s, obj) => run(s, 'readwrite', st => st.put(obj)).then(() => obj),
      del: (s, id) => run(s, 'readwrite', st => st.delete(id)),
      all: (s) => run(s, 'readonly', st => st.getAll()).then(v => v || []),
      byIndex: (s, index, value) => run(s, 'readonly', st => st.index(index).getAll(value)).then(v => v || []),
    };
  }

  // ── Backend localStorage (fallback) ──────────────────────────────────────
  const lsBackend = {
    name: 'localStorage',
    _read(s) {
      try { return JSON.parse(root.localStorage.getItem(LS_PREFIX + s) || '{}'); } catch (_) { return {}; }
    },
    _write(s, map) { root.localStorage.setItem(LS_PREFIX + s, JSON.stringify(map)); },
    async get(s, id) { return this._read(s)[id] || null; },
    async put(s, obj) { const m = this._read(s); m[obj.id] = obj; this._write(s, m); return obj; },
    async del(s, id) { const m = this._read(s); delete m[id]; this._write(s, m); },
    async all(s) { return Object.values(this._read(s)); },
    async byIndex(s, field, value) { return Object.values(this._read(s)).filter(o => o[field] === value); },
  };

  let backendPromise = null;
  function backend() {
    if (!backendPromise) {
      backendPromise = openDb()
        .then(idbBackend)
        .catch(err => {
          console.warn('[DocStore] IndexedDB indisponível, usando localStorage:', err);
          return lsBackend;
        });
    }
    return backendPromise;
  }
  let currentBackendName = 'IndexedDB';
  backend().then(b => { currentBackendName = b.name; });

  const byNewest = (a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt);

  // ── API pública ──────────────────────────────────────────────────────────
  const DocStore = {
    backendName: () => currentBackendName,

    newDoc({ title, html, markdown, sourceKey, owner }) {
      const now = Date.now();
      return {
        id: uid(),
        title: title || 'Documento sem título',
        html: html || '<p><br></p>',
        sourceMarkdown: markdown || '',   // cópia imutável da resposta original
        sourceKey: sourceKey || null,
        owner: owner || 'local',
        createdAt: now,
        updatedAt: now,
      };
    },

    async create(fields) {
      const doc = DocStore.newDoc(fields);
      const b = await backend();
      await b.put('documents', doc);
      await DocStore.addVersion(doc, 'Criado a partir da resposta do agente');
      return doc;
    },

    async get(id) {
      const b = await backend();
      return b.get('documents', id);
    },

    async list(owner) {
      const b = await backend();
      const docs = await b.all('documents');
      return docs.filter(d => !owner || d.owner === owner || d.owner === 'local').sort(byNewest);
    },

    async findBySource(sourceKey, owner) {
      if (!sourceKey) return null;
      const b = await backend();
      const docs = await b.byIndex('documents', 'sourceKey', sourceKey);
      return docs.filter(d => !owner || d.owner === owner || d.owner === 'local').sort(byNewest)[0] || null;
    },

    async save(doc) {
      const b = await backend();
      doc.updatedAt = Date.now();
      await b.put('documents', doc);
      return doc;
    },

    async remove(id) {
      const b = await backend();
      const versions = await b.byIndex('versions', 'docId', id);
      for (const v of versions) await b.del('versions', v.id);
      await b.del('documents', id);
    },

    async addVersion(doc, reason) {
      const b = await backend();
      const v = {
        id: uid(),
        docId: doc.id,
        title: doc.title,
        html: doc.html,
        reason: reason || 'Snapshot',
        createdAt: Date.now(),
      };
      await b.put('versions', v);
      // Mantém somente as MAX_VERSIONS mais recentes
      const all = (await b.byIndex('versions', 'docId', doc.id)).sort((x, y) => y.createdAt - x.createdAt);
      for (const old of all.slice(MAX_VERSIONS)) await b.del('versions', old.id);
      return v;
    },

    async listVersions(docId) {
      const b = await backend();
      return (await b.byIndex('versions', 'docId', docId)).sort((x, y) => y.createdAt - x.createdAt);
    },
  };

  root.DocStore = DocStore;
})(typeof window !== 'undefined' ? window : globalThis);
