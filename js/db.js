(function (global) {
  'use strict';

  const App = (global.MahjongApp = global.MahjongApp || {});

  const DB_NAME = 'mahjong_review_db';
  const DB_VERSION = 1;
  const STORE_PROBLEMS = 'problems';
  const STORE_META = 'meta';

  let dbPromise = null;

  function generateId() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return global.crypto.randomUUID();
    }
    return 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_PROBLEMS)) {
          const store = db.createObjectStore(STORE_PROBLEMS, { keyPath: 'id' });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error || new Error('IndexedDB を開けませんでした'));
      };
    });
    return dbPromise;
  }

  function normalizeProblem(raw) {
    const now = Date.now();
    const stats = raw && raw.stats ? raw.stats : {};
    const attempts = Number.isFinite(Number(stats.attempts)) ? Math.max(0, Number(stats.attempts)) : 0;
    const correct = Number.isFinite(Number(stats.correct))
      ? Math.max(0, Math.min(attempts, Number(stats.correct)))
      : 0;

    return {
      id: raw && raw.id ? String(raw.id) : generateId(),
      createdAt: Number.isFinite(Number(raw && raw.createdAt)) ? Number(raw.createdAt) : now,
      updatedAt: Number.isFinite(Number(raw && raw.updatedAt)) ? Number(raw.updatedAt) : now,
      imageDataUrl: raw && typeof raw.imageDataUrl === 'string' ? raw.imageDataUrl : '',
      thumbDataUrl: raw && typeof raw.thumbDataUrl === 'string' ? raw.thumbDataUrl : '',
      imageWidth: Number(raw && raw.imageWidth) || 0,
      imageHeight: Number(raw && raw.imageHeight) || 0,
      answerType: raw && raw.answerType === 'action' ? 'action' : 'pin',
      correctPin:
        raw && raw.correctPin && Number.isFinite(Number(raw.correctPin.x)) && Number.isFinite(Number(raw.correctPin.y))
          ? {
              x: Math.max(0, Math.min(100, Number(raw.correctPin.x))),
              y: Math.max(0, Math.min(100, Number(raw.correctPin.y)))
            }
          : null,
      answerText: raw && typeof raw.answerText === 'string' ? raw.answerText.trim() : '',
      actionOptions: Array.isArray(raw && raw.actionOptions) && raw.actionOptions.length > 0
        ? raw.actionOptions.map((s) => String(s).trim()).filter(Boolean)
        : ['リーチ', 'ダマ', '鳴く', 'スルー'],
      correctAction: raw && typeof raw.correctAction === 'string' ? raw.correctAction.trim() : '',
      categories: Array.isArray(raw && raw.categories)
        ? Array.from(new Set(raw.categories.map((c) => String(c).trim()).filter(Boolean)))
        : [],
      memo: raw && typeof raw.memo === 'string' ? raw.memo : '',
      stats: {
        attempts,
        correct,
        lastAnsweredAt: Number.isFinite(Number(stats.lastAnsweredAt)) ? Number(stats.lastAnsweredAt) : null
      }
    };
  }

  async function getAllProblems() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROBLEMS, 'readonly');
      const store = tx.objectStore(STORE_PROBLEMS);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = (req.result || []).map(normalizeProblem);
        list.sort((a, b) => b.createdAt - a.createdAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function getProblem(id) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROBLEMS, 'readonly');
      const req = tx.objectStore(STORE_PROBLEMS).get(id);
      req.onsuccess = () => resolve(req.result ? normalizeProblem(req.result) : null);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveProblem(problem) {
    const db = await open();
    const record = normalizeProblem(problem);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROBLEMS, 'readwrite');
      const req = tx.objectStore(STORE_PROBLEMS).put(record);
      req.onsuccess = () => resolve(record);
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteProblem(id) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROBLEMS, 'readwrite');
      const req = tx.objectStore(STORE_PROBLEMS).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function clearProblems() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROBLEMS, 'readwrite');
      const req = tx.objectStore(STORE_PROBLEMS).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function getMeta(key, fallback) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(key);
      req.onsuccess = () => resolve(req.result ? req.result.value : fallback);
      req.onerror = () => reject(req.error);
    });
  }

  async function setMeta(key, value) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      const req = tx.objectStore(STORE_META).put({ key, value });
      req.onsuccess = () => resolve(value);
      req.onerror = () => reject(req.error);
    });
  }

  async function exportAllData() {
    const [problems, customCategories, customActions] = await Promise.all([
      getAllProblems(),
      getMeta('customCategories', []),
      getMeta('customActions', [])
    ]);
    return {
      app: 'mahjong-review-pwa',
      version: 1,
      exportedAt: new Date().toISOString(),
      meta: {
        customCategories: Array.isArray(customCategories) ? customCategories : [],
        customActions: Array.isArray(customActions) ? customActions : []
      },
      problems
    };
  }

  async function importData(payload, mode) {
    if (!payload || !Array.isArray(payload.problems)) {
      throw new Error('問題配列 (problems) が見つかりません');
    }

    const db = await open();
    const validProblems = payload.problems
      .filter((item) => item && typeof item.imageDataUrl === 'string' && item.imageDataUrl.startsWith('data:image/'))
      .map(normalizeProblem);

    const existingCustomCategories = await getMeta('customCategories', []);
    const incomingCategories =
      payload.meta && Array.isArray(payload.meta.customCategories) ? payload.meta.customCategories : [];
    const mergedCategories =
      mode === 'replace'
        ? Array.from(new Set(incomingCategories.map((c) => String(c).trim()).filter(Boolean)))
        : Array.from(new Set([...existingCustomCategories, ...incomingCategories].map((c) => String(c).trim()).filter(Boolean)));

    const existingCustomActions = await getMeta('customActions', []);
    const incomingActions =
      payload.meta && Array.isArray(payload.meta.customActions) ? payload.meta.customActions : [];
    const mergedActions =
      mode === 'replace'
        ? Array.from(new Set(incomingActions.map((a) => String(a).trim()).filter(Boolean)))
        : Array.from(new Set([...existingCustomActions, ...incomingActions].map((a) => String(a).trim()).filter(Boolean)));

    await new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_PROBLEMS, STORE_META], 'readwrite');
      const problemStore = tx.objectStore(STORE_PROBLEMS);
      const metaStore = tx.objectStore(STORE_META);

      if (mode === 'replace') {
        problemStore.clear();
      }

      for (const prob of validProblems) {
        problemStore.put(prob);
      }

      metaStore.put({ key: 'customCategories', value: mergedCategories });
      metaStore.put({ key: 'customActions', value: mergedActions });

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('インポートに失敗しました'));
    });

    return {
      importedCount: validProblems.length,
      skippedCount: payload.problems.length - validProblems.length
    };
  }

  App.DB = {
    open,
    generateId,
    normalizeProblem,
    getAllProblems,
    getProblem,
    saveProblem,
    deleteProblem,
    clearProblems,
    getMeta,
    setMeta,
    exportAllData,
    importData
  };
})(window);
