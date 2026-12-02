(function (global) {
  'use strict';

  const App = global.MahjongApp;
  const { DB, ImageUtils, ImageCropper, PinImageStage } = App;

  const DEFAULT_CATEGORIES = ['牌効率', '押し引き', '鳴き判断', 'リーチ判断', 'ベタオリ'];
  const DEFAULT_ACTIONS = ['リーチ', 'ダマ', '鳴く', 'スルー'];
  const PRESET_EXTRA_ACTIONS = ['ポン', 'チー', 'カン', 'ツモ切り', 'ベタオリ'];
  const PIN_TOLERANCE_PCT = 2.5;

  const state = {
    activeTab: 'quiz',
    problems: [],
    customCategories: [],
    customActions: [],

    quiz: {
      category: 'ALL',
      order: 'weak', // 'weak' | 'random' | 'unanswered'
      currentProblem: null,
      answered: false,
      isCorrect: false,
      overridden: false,
      lastDistancePct: null,
      userPin: null,
      userAction: null,
      sessionAttempts: 0,
      sessionCorrect: 0
    },

    reg: {
      editingId: null,
      editingStats: null,
      editingCreatedAt: null,
      rawImage: null,
      autoCropRect: null,
      croppedData: null, // { imageDataUrl, thumbDataUrl, width, height }
      answerType: 'pin', // 'pin' | 'action'
      correctPin: null,
      actionOptions: [...DEFAULT_ACTIONS],
      correctAction: '',
      selectedCategories: []
    },

    list: {
      category: 'ALL',
      search: '',
      activeDetailId: null,
      pendingImportPayload: null
    }
  };

  let cropper = null;
  let regPinStage = null;
  let quizStage = null;
  let detailStage = null;

  const els = {};

  function $(id) {
    return document.getElementById(id);
  }

  function cacheElements() {
    const ids = [
      'app-header-title', 'app-header-sub',
      'view-quiz', 'view-register', 'view-list',
      'quiz-category-chips', 'quiz-order-group', 'quiz-pool-count', 'quiz-session-score',
      'quiz-empty-state', 'quiz-empty-msg', 'quiz-go-register-btn',
      'quiz-stage-card', 'quiz-stage-container', 'quiz-meta-row',
      'quiz-pin-actions', 'quiz-pin-hint', 'quiz-submit-pin-btn', 'quiz-action-buttons',
      'quiz-result-card', 'quiz-result-banner', 'quiz-result-title', 'quiz-result-detail',
      'quiz-override-btn', 'quiz-result-categories', 'quiz-result-memo', 'quiz-result-stats', 'quiz-next-btn',
      'reg-edit-banner', 'reg-cancel-edit-btn',
      'reg-upload-area', 'reg-file-input', 'reg-select-file-btn',
      'reg-crop-panel', 'reg-crop-auto-badge', 'reg-cropper-container',
      'reg-crop-preset-auto', 'reg-crop-preset-full', 'reg-crop-preset-169',
      'reg-apply-crop-btn', 'reg-change-file-btn-1',
      'reg-cropped-panel', 'reg-cropped-preview', 'reg-cropped-size',
      'reg-recrop-btn', 'reg-change-file-btn-2',
      'reg-type-group', 'reg-pin-section', 'reg-pin-stage-placeholder', 'reg-pin-stage-container',
      'reg-pin-coords', 'reg-clear-pin-btn', 'reg-answer-text',
      'reg-action-section', 'reg-action-options', 'reg-new-action-input', 'reg-add-action-btn', 'reg-action-presets',
      'reg-category-chips', 'reg-new-category-input', 'reg-add-category-btn',
      'reg-memo-input', 'reg-save-btn', 'reg-reset-btn',
      'list-total-count', 'list-overall-rate', 'list-export-btn', 'list-import-btn', 'list-import-file',
      'list-category-chips', 'list-search-input', 'list-items', 'list-empty-state', 'list-go-register-btn',
      'detail-modal', 'detail-close-btn', 'detail-stage-container', 'detail-answer-summary',
      'detail-categories', 'detail-memo', 'detail-stats', 'detail-solve-btn', 'detail-edit-btn', 'detail-delete-btn',
      'import-modal', 'import-close-btn', 'import-summary-text', 'import-merge-btn', 'import-replace-btn', 'import-cancel-btn',
      'delete-modal', 'delete-close-btn', 'delete-confirm-btn', 'delete-cancel-btn',
      'toast-container'
    ];
    for (const id of ids) {
      els[id] = $(id);
    }
  }

  function showToast(message, isError) {
    const toast = document.createElement('div');
    toast.className = 'toast' + (isError ? ' toast-error' : '');
    toast.textContent = message;
    els['toast-container'].appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3000);
  }

  function getAllCategories() {
    const used = [];
    for (const p of state.problems) {
      for (const c of p.categories || []) {
        used.push(c);
      }
    }
    return Array.from(new Set([...DEFAULT_CATEGORIES, ...state.customCategories, ...used]));
  }

  function formatAccuracy(stats) {
    if (!stats || !stats.attempts) {
      return { text: '未回答', rate: null, cls: 'rate-none' };
    }
    const rate = Math.round((stats.correct / stats.attempts) * 100);
    let cls = 'rate-low';
    if (rate >= 80) cls = 'rate-high';
    else if (rate >= 50) cls = 'rate-mid';
    return {
      text: `${rate}% (${stats.correct}/${stats.attempts})`,
      rate,
      cls
    };
  }

  function formatDateTime(ts) {
    if (!ts) return '未回答';
    const d = new Date(ts);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${y}/${m}/${day} ${hh}:${mm}`;
  }

  // ==================== Navigation ====================
  function switchTab(tab) {
    state.activeTab = tab;
    const views = {
      quiz: els['view-quiz'],
      register: els['view-register'],
      list: els['view-list']
    };
    const titles = {
      quiz: ['クイズ', '何切る・押し引き・鳴き判断'],
      register: [state.reg.editingId ? '問題の編集' : '問題の登録', 'スクショ切り抜き＆正解設定'],
      list: ['問題一覧・管理', '復習進捗＆JSONバックアップ']
    };

    Object.entries(views).forEach(([key, el]) => {
      el.classList.toggle('hidden', key !== tab);
      el.classList.toggle('active', key === tab);
    });

    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });

    const [title, sub] = titles[tab] || titles.quiz;
    els['app-header-title'].textContent = title;
    els['app-header-sub'].textContent = sub;

    if (tab === 'quiz') {
      renderQuizFilters();
      if (!state.quiz.currentProblem) {
        pickNextQuestion();
      } else {
        // Ensure pool count stays fresh
        updateQuizPoolBadge();
      }
    } else if (tab === 'list') {
      renderListView();
    } else if (tab === 'register') {
      renderRegisterCategoryChips();
      renderRegisterActionSection();
    }

    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  // ==================== Data Refresh ====================
  async function reloadData() {
    const [problems, customCategories, customActions] = await Promise.all([
      DB.getAllProblems(),
      DB.getMeta('customCategories', []),
      DB.getMeta('customActions', [])
    ]);
    state.problems = problems;
    state.customCategories = Array.isArray(customCategories) ? customCategories : [];
    state.customActions = Array.isArray(customActions) ? customActions : [];
  }

  // ==================== Quiz Logic ====================
  function getFilteredQuizPool() {
    if (state.quiz.category === 'ALL') {
      return state.problems;
    }
    return state.problems.filter((p) => (p.categories || []).includes(state.quiz.category));
  }

  function updateQuizPoolBadge() {
    const pool = getFilteredQuizPool();
    els['quiz-pool-count'].textContent = `対象 ${pool.length}問`;
    els['quiz-session-score'].textContent = `今回 ${state.quiz.sessionCorrect}/${state.quiz.sessionAttempts}`;
  }

  function renderQuizFilters() {
    const categories = ['ALL', ...getAllCategories()];
    const container = els['quiz-category-chips'];
    container.innerHTML = '';

    for (const cat of categories) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip' + (state.quiz.category === cat ? ' active' : '');
      btn.textContent = cat === 'ALL' ? 'すべて' : cat;
      btn.addEventListener('click', () => {
        state.quiz.category = cat;
        renderQuizFilters();
        pickNextQuestion();
      });
      container.appendChild(btn);
    }
    updateQuizPoolBadge();
  }

  function computeProblemWeight(problem, order) {
    if (order === 'random') return 1;

    const attempts = problem.stats ? problem.stats.attempts : 0;
    const correct = problem.stats ? problem.stats.correct : 0;
    const lastAnsweredAt = problem.stats ? problem.stats.lastAnsweredAt : null;

    if (order === 'unanswered') {
      if (attempts === 0) return 10;
      const daysSince = lastAnsweredAt ? (Date.now() - lastAnsweredAt) / (1000 * 60 * 60 * 24) : 1;
      return Math.max(0.2, 1 / (attempts + 1) + Math.min(1, daysSince * 0.1));
    }

    // 'weak': prioritize low accuracy and unanswered problems
    if (attempts === 0) return 2.2;
    const smoothedAccuracy = (correct + 0.5) / (attempts + 1.5);
    const weakness = 1 - smoothedAccuracy; // 0..1 (higher = weaker)
    const hoursSince = lastAnsweredAt ? Math.max(0, (Date.now() - lastAnsweredAt) / (1000 * 60 * 60)) : 24;
    const recencyBoost = Math.min(0.6, hoursSince / 48);
    return Math.pow(0.15 + weakness, 2) * 5 + recencyBoost;
  }

  function selectWeightedProblem(pool, order, excludeId) {
    let candidates = pool;
    if (pool.length > 1 && excludeId) {
      const filtered = pool.filter((p) => p.id !== excludeId);
      if (filtered.length > 0) candidates = filtered;
    }

    const weights = candidates.map((p) => Math.max(0.05, computeProblemWeight(p, order)));
    const total = weights.reduce((acc, w) => acc + w, 0);
    let r = Math.random() * total;
    for (let i = 0; i < candidates.length; i++) {
      r -= weights[i];
      if (r <= 0) return candidates[i];
    }
    return candidates[candidates.length - 1];
  }

  function startQuizWithProblem(problem) {
    state.quiz.currentProblem = problem;
    state.quiz.answered = false;
    state.quiz.isCorrect = false;
    state.quiz.overridden = false;
    state.quiz.lastDistancePct = null;
    state.quiz.userPin = null;
    state.quiz.userAction = null;

    updateQuizPoolBadge();

    els['quiz-empty-state'].classList.add('hidden');
    els['quiz-stage-card'].classList.remove('hidden');
    els['quiz-result-card'].classList.add('hidden');
    els['quiz-override-btn'].classList.add('hidden');

    // Meta row (type + categories + past stats)
    const metaRow = els['quiz-meta-row'];
    metaRow.innerHTML = '';
    const leftGroup = document.createElement('div');
    leftGroup.className = 'chip-list';

    const typeSpan = document.createElement('span');
    typeSpan.className = 'type-badge';
    typeSpan.textContent = problem.answerType === 'pin' ? '牌タップ' : '特殊アクション';
    leftGroup.appendChild(typeSpan);

    for (const cat of problem.categories || []) {
      const cSpan = document.createElement('span');
      cSpan.className = 'chip-static';
      cSpan.textContent = cat;
      leftGroup.appendChild(cSpan);
    }

    const acc = formatAccuracy(problem.stats);
    const rateSpan = document.createElement('span');
    rateSpan.className = 'rate-badge ' + acc.cls;
    rateSpan.textContent = acc.text;

    metaRow.appendChild(leftGroup);
    metaRow.appendChild(rateSpan);

    // Stage setup
    quizStage.setImage(problem.imageDataUrl, problem.imageWidth, problem.imageHeight);
    quizStage.setInteractive(true);

    if (problem.answerType === 'pin') {
      quizStage.setMode('place-red');
      quizStage.setPins({ greenPin: null, redPin: null, showTolerance: false, showLink: false });

      els['quiz-pin-actions'].classList.remove('hidden');
      els['quiz-action-buttons'].classList.add('hidden');
      els['quiz-submit-pin-btn'].disabled = true;
      els['quiz-pin-hint'].textContent = '盤面をタップまたはなぞって赤ピンを置いてください';
    } else {
      quizStage.setMode('view');
      quizStage.setPins({ greenPin: null, redPin: null, showTolerance: false, showLink: false });

      els['quiz-pin-actions'].classList.add('hidden');
      els['quiz-action-buttons'].classList.remove('hidden');
      renderQuizActionButtons(problem);
    }
  }

  function renderQuizActionButtons(problem) {
    const grid = els['quiz-action-buttons'];
    grid.innerHTML = '';
    const options = problem.actionOptions && problem.actionOptions.length ? problem.actionOptions : DEFAULT_ACTIONS;
    for (const opt of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quiz-action-btn';
      btn.textContent = opt;
      btn.addEventListener('click', () => submitActionAnswer(opt));
      grid.appendChild(btn);
    }
  }

  function pickNextQuestion() {
    const pool = getFilteredQuizPool();
    updateQuizPoolBadge();

    if (pool.length === 0) {
      state.quiz.currentProblem = null;
      els['quiz-stage-card'].classList.add('hidden');
      els['quiz-result-card'].classList.add('hidden');
      els['quiz-empty-state'].classList.remove('hidden');
      els['quiz-empty-msg'].textContent =
        state.problems.length === 0
          ? 'まだ問題が登録されていません。スクショを登録して復習を始めましょう。'
          : `カテゴリ「${state.quiz.category}」に該当する問題がありません。`;
      return;
    }

    const prevId = state.quiz.currentProblem ? state.quiz.currentProblem.id : null;
    const next = selectWeightedProblem(pool, state.quiz.order, prevId);
    startQuizWithProblem(next);
  }

  async function submitPinAnswer() {
    const problem = state.quiz.currentProblem;
    if (!problem || state.quiz.answered || !state.quiz.userPin) return;

    const aspect = problem.imageWidth > 0 && problem.imageHeight > 0
      ? problem.imageHeight / problem.imageWidth
      : 0.5625;
    const dx = state.quiz.userPin.x - problem.correctPin.x;
    const dy = (state.quiz.userPin.y - problem.correctPin.y) * aspect;
    const distancePct = Math.hypot(dx, dy);
    const isCorrect = distancePct <= PIN_TOLERANCE_PCT;

    state.quiz.lastDistancePct = distancePct;
    await finalizeQuizAnswer(isCorrect);
  }

  async function submitActionAnswer(selectedOption) {
    const problem = state.quiz.currentProblem;
    if (!problem || state.quiz.answered) return;
    state.quiz.userAction = selectedOption;
    const isCorrect = selectedOption === problem.correctAction;
    await finalizeQuizAnswer(isCorrect);
  }

  async function finalizeQuizAnswer(isCorrect) {
    const problem = state.quiz.currentProblem;
    state.quiz.answered = true;
    state.quiz.isCorrect = isCorrect;
    state.quiz.overridden = false;

    state.quiz.sessionAttempts += 1;
    if (isCorrect) state.quiz.sessionCorrect += 1;

    problem.stats.attempts += 1;
    if (isCorrect) problem.stats.correct += 1;
    problem.stats.lastAnsweredAt = Date.now();
    await DB.saveProblem(problem);
    updateQuizPoolBadge();

    // Lock stage & show pins
    quizStage.setInteractive(false);
    if (problem.answerType === 'pin') {
      quizStage.setPins({
        greenPin: problem.correctPin,
        redPin: state.quiz.userPin,
        showTolerance: true,
        showLink: true
      });
      els['quiz-pin-actions'].classList.add('hidden');
    } else {
      const buttons = els['quiz-action-buttons'].querySelectorAll('.quiz-action-btn');
      buttons.forEach((btn) => {
        btn.disabled = true;
        if (btn.textContent === problem.correctAction) {
          btn.classList.add('selected-correct');
        } else if (btn.textContent === state.quiz.userAction && !isCorrect) {
          btn.classList.add('selected-wrong');
        }
      });
    }

    renderQuizResultCard();
  }

  function renderQuizResultCard() {
    const problem = state.quiz.currentProblem;
    const isCorrect = state.quiz.isCorrect;

    els['quiz-result-card'].classList.remove('hidden');
    els['quiz-result-banner'].className = 'result-banner ' + (isCorrect ? 'is-correct' : 'is-wrong');

    if (state.quiz.overridden) {
      els['quiz-result-title'].textContent = '正解（自己補正済み）';
    } else {
      els['quiz-result-title'].textContent = isCorrect ? '正解！' : '不正解';
    }

    if (problem.answerType === 'pin') {
      const distText =
        state.quiz.lastDistancePct !== null
          ? `ズレ ${state.quiz.lastDistancePct.toFixed(1)}%（許容 ${PIN_TOLERANCE_PCT}%以内）`
          : '';
      const tileText = problem.answerText ? `正解牌：${problem.answerText}` : '正解位置を緑ピンで表示';
      els['quiz-result-detail'].textContent = distText ? `${tileText} ／ ${distText}` : tileText;
    } else {
      els['quiz-result-detail'].textContent = `あなたの選択：${state.quiz.userAction} ／ 正解：${problem.correctAction}`;
    }

    els['quiz-override-btn'].classList.toggle('hidden', isCorrect || state.quiz.overridden);

    const catWrap = els['quiz-result-categories'];
    catWrap.innerHTML = '';
    for (const c of problem.categories || []) {
      const span = document.createElement('span');
      span.className = 'chip-static';
      span.textContent = c;
      catWrap.appendChild(span);
    }

    els['quiz-result-memo'].textContent = problem.memo && problem.memo.trim()
      ? problem.memo
      : '（解説メモは未登録です）';

    const acc = formatAccuracy(problem.stats);
    els['quiz-result-stats'].textContent = `この問題の成績：${acc.text} ／ 最終回答：${formatDateTime(problem.stats.lastAnsweredAt)}`;

    els['quiz-result-card'].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function overrideAnswerAsCorrect() {
    const problem = state.quiz.currentProblem;
    if (!problem || !state.quiz.answered || state.quiz.isCorrect || state.quiz.overridden) return;

    state.quiz.isCorrect = true;
    state.quiz.overridden = true;
    state.quiz.sessionCorrect += 1;

    problem.stats.correct = Math.min(problem.stats.attempts, problem.stats.correct + 1);
    await DB.saveProblem(problem);
    updateQuizPoolBadge();
    renderQuizResultCard();
    showToast('判定を「正解」に補正しました');
  }

  // ==================== Register / Edit Logic ====================
  function updateRegisterUploadPanels(stage) {
    // stage: 'upload' | 'crop' | 'cropped'
    els['reg-upload-area'].classList.toggle('hidden', stage !== 'upload');
    els['reg-crop-panel'].classList.toggle('hidden', stage !== 'crop');
    els['reg-cropped-panel'].classList.toggle('hidden', stage !== 'cropped');
  }

  async function handleRegisterFile(file) {
    if (!file) return;
    try {
      const img = await ImageUtils.loadImageFromFile(file);
      state.reg.rawImage = img;
      const proposal = ImageUtils.detectInitialCrop(img);
      state.reg.autoCropRect = proposal;
      state.reg.croppedData = null;
      state.reg.correctPin = null;

      els['reg-crop-auto-badge'].classList.toggle('hidden', !proposal.autoDetected);
      updateRegisterUploadPanels('crop');
      syncRegisterPinStage();

      await cropper.setImage(img, proposal);
    } catch (err) {
      console.error('[App] handleRegisterFile failed:', err);
      showToast((err && err.message) || '画像の読み込みに失敗しました', true);
    }
  }

  function applyCropFromCropper() {
    if (!state.reg.rawImage) return;
    const rect = cropper.getCropRect();
    const result = ImageUtils.cropAndCompress(state.reg.rawImage, rect, 1000, 0.82);
    state.reg.croppedData = result;
    state.reg.correctPin = null;

    els['reg-cropped-preview'].src = result.imageDataUrl;
    els['reg-cropped-size'].textContent = `${result.width} × ${result.height}px (JPEG圧縮済)`;
    updateRegisterUploadPanels('cropped');
    syncRegisterPinStage();
  }

  function syncRegisterPinStage() {
    const hasImage = Boolean(state.reg.croppedData && state.reg.croppedData.imageDataUrl);
    els['reg-pin-stage-placeholder'].classList.toggle('hidden', hasImage);
    els['reg-pin-stage-container'].classList.toggle('hidden', !hasImage);

    if (hasImage) {
      regPinStage.setImage(
        state.reg.croppedData.imageDataUrl,
        state.reg.croppedData.width,
        state.reg.croppedData.height
      );
      regPinStage.setMode('place-green');
      regPinStage.setPins({
        greenPin: state.reg.correctPin,
        redPin: null,
        showTolerance: Boolean(state.reg.correctPin),
        showLink: false
      });
    }
    updateRegisterPinLabel();
  }

  function updateRegisterPinLabel() {
    const pin = state.reg.correctPin;
    if (pin) {
      els['reg-pin-coords'].textContent = `緑ピン位置：X ${pin.x.toFixed(1)}% / Y ${pin.y.toFixed(1)}%（緑の破線円＝許容2.5%）`;
      els['reg-clear-pin-btn'].classList.remove('hidden');
    } else {
      els['reg-pin-coords'].textContent = '正解ピン未配置（画像をタップして配置してください）';
      els['reg-clear-pin-btn'].classList.add('hidden');
    }
  }

  function setRegisterAnswerType(type) {
    state.reg.answerType = type === 'action' ? 'action' : 'pin';
    els['reg-type-group'].querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.type === state.reg.answerType);
    });
    els['reg-pin-section'].classList.toggle('hidden', state.reg.answerType !== 'pin');
    els['reg-action-section'].classList.toggle('hidden', state.reg.answerType !== 'action');
  }

  function renderRegisterActionSection() {
    const grid = els['reg-action-options'];
    grid.innerHTML = '';

    for (const opt of state.reg.actionOptions) {
      const wrap = document.createElement('div');
      wrap.className = 'action-config-item';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'action-choice-btn' + (state.reg.correctAction === opt ? ' active' : '');
      btn.textContent = opt;
      btn.addEventListener('click', () => {
        state.reg.correctAction = opt;
        renderRegisterActionSection();
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'action-remove-btn';
      removeBtn.setAttribute('aria-label', `${opt} を削除`);
      removeBtn.textContent = '×';
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (state.reg.actionOptions.length <= 2) {
          showToast('選択肢は最低2つ必要です', true);
          return;
        }
        state.reg.actionOptions = state.reg.actionOptions.filter((item) => item !== opt);
        if (state.reg.correctAction === opt) {
          state.reg.correctAction = '';
        }
        renderRegisterActionSection();
      });

      wrap.appendChild(btn);
      wrap.appendChild(removeBtn);
      grid.appendChild(wrap);
    }

    // Preset quick-add chips
    const presetsWrap = els['reg-action-presets'];
    presetsWrap.innerHTML = '';
    const extraPool = Array.from(new Set([...PRESET_EXTRA_ACTIONS, ...state.customActions]));
    for (const preset of extraPool) {
      if (state.reg.actionOptions.includes(preset)) continue;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.textContent = '+ ' + preset;
      chip.addEventListener('click', () => addRegisterActionOption(preset));
      presetsWrap.appendChild(chip);
    }
  }

  async function addRegisterActionOption(label) {
    const clean = (label || '').trim();
    if (!clean) return;
    if (state.reg.actionOptions.includes(clean)) {
      state.reg.correctAction = clean;
      renderRegisterActionSection();
      return;
    }
    state.reg.actionOptions.push(clean);
    if (!DEFAULT_ACTIONS.includes(clean) && !PRESET_EXTRA_ACTIONS.includes(clean) && !state.customActions.includes(clean)) {
      state.customActions.push(clean);
      await DB.setMeta('customActions', state.customActions);
    }
    state.reg.correctAction = clean;
    renderRegisterActionSection();
  }

  function renderRegisterCategoryChips() {
    const wrap = els['reg-category-chips'];
    wrap.innerHTML = '';
    for (const cat of getAllCategories()) {
      const chip = document.createElement('button');
      chip.type = 'button';
      const active = state.reg.selectedCategories.includes(cat);
      chip.className = 'chip' + (active ? ' active' : '');
      chip.textContent = cat;
      chip.addEventListener('click', () => {
        if (state.reg.selectedCategories.includes(cat)) {
          state.reg.selectedCategories = state.reg.selectedCategories.filter((c) => c !== cat);
        } else {
          state.reg.selectedCategories.push(cat);
        }
        renderRegisterCategoryChips();
      });
      wrap.appendChild(chip);
    }
  }

  async function addCustomCategory() {
    const val = els['reg-new-category-input'].value.trim();
    if (!val) return;
    if (!DEFAULT_CATEGORIES.includes(val) && !state.customCategories.includes(val)) {
      state.customCategories.push(val);
      await DB.setMeta('customCategories', state.customCategories);
    }
    if (!state.reg.selectedCategories.includes(val)) {
      state.reg.selectedCategories.push(val);
    }
    els['reg-new-category-input'].value = '';
    renderRegisterCategoryChips();
  }

  function resetRegisterForm() {
    state.reg.editingId = null;
    state.reg.editingStats = null;
    state.reg.editingCreatedAt = null;
    state.reg.rawImage = null;
    state.reg.autoCropRect = null;
    state.reg.croppedData = null;
    state.reg.correctPin = null;
    state.reg.actionOptions = [...DEFAULT_ACTIONS];
    state.reg.correctAction = '';
    state.reg.selectedCategories = [];

    els['reg-file-input'].value = '';
    els['reg-answer-text'].value = '';
    els['reg-new-action-input'].value = '';
    els['reg-new-category-input'].value = '';
    els['reg-memo-input'].value = '';
    els['reg-edit-banner'].classList.add('hidden');
    els['reg-save-btn'].textContent = '問題を登録する';

    setRegisterAnswerType('pin');
    updateRegisterUploadPanels('upload');
    syncRegisterPinStage();
    renderRegisterActionSection();
    renderRegisterCategoryChips();

    if (state.activeTab === 'register') {
      els['app-header-title'].textContent = '問題の登録';
    }
  }

  async function loadProblemIntoEditor(problem) {
    resetRegisterForm();
    state.reg.editingId = problem.id;
    state.reg.editingStats = { ...problem.stats };
    state.reg.editingCreatedAt = problem.createdAt;
    state.reg.croppedData = {
      imageDataUrl: problem.imageDataUrl,
      thumbDataUrl: problem.thumbDataUrl,
      width: problem.imageWidth,
      height: problem.imageHeight
    };
    state.reg.correctPin = problem.correctPin ? { ...problem.correctPin } : null;
    state.reg.actionOptions = problem.actionOptions && problem.actionOptions.length
      ? [...problem.actionOptions]
      : [...DEFAULT_ACTIONS];
    state.reg.correctAction = problem.correctAction || '';
    state.reg.selectedCategories = [...(problem.categories || [])];

    try {
      state.reg.rawImage = await ImageUtils.loadImageFromDataUrl(problem.imageDataUrl);
      state.reg.autoCropRect = { x: 0, y: 0, w: 1, h: 1, autoDetected: false };
    } catch (_) {
      state.reg.rawImage = null;
    }

    els['reg-edit-banner'].classList.remove('hidden');
    els['reg-save-btn'].textContent = '変更を保存する';
    els['reg-cropped-preview'].src = problem.imageDataUrl;
    els['reg-cropped-size'].textContent = `${problem.imageWidth} × ${problem.imageHeight}px`;
    els['reg-answer-text'].value = problem.answerText || '';
    els['reg-memo-input'].value = problem.memo || '';

    updateRegisterUploadPanels('cropped');
    setRegisterAnswerType(problem.answerType);
    syncRegisterPinStage();
    renderRegisterActionSection();
    renderRegisterCategoryChips();
    switchTab('register');
  }

  async function saveRegisterForm() {
    if (!state.reg.croppedData || !state.reg.croppedData.imageDataUrl) {
      showToast('先に画像を読み込んで切り抜いてください', true);
      return;
    }

    if (state.reg.answerType === 'pin' && !state.reg.correctPin) {
      showToast('盤面画像上に正解ピン（緑）を配置してください', true);
      return;
    }

    if (state.reg.answerType === 'action' && !state.reg.correctAction) {
      showToast('正解のアクションを1つ選択してください', true);
      return;
    }

    const now = Date.now();
    const isEdit = Boolean(state.reg.editingId);
    const record = {
      id: isEdit ? state.reg.editingId : DB.generateId(),
      createdAt: isEdit && state.reg.editingCreatedAt ? state.reg.editingCreatedAt : now,
      updatedAt: now,
      imageDataUrl: state.reg.croppedData.imageDataUrl,
      thumbDataUrl: state.reg.croppedData.thumbDataUrl,
      imageWidth: state.reg.croppedData.width,
      imageHeight: state.reg.croppedData.height,
      answerType: state.reg.answerType,
      correctPin: state.reg.answerType === 'pin' ? state.reg.correctPin : null,
      answerText: state.reg.answerType === 'pin' ? els['reg-answer-text'].value.trim() : '',
      actionOptions: [...state.reg.actionOptions],
      correctAction: state.reg.answerType === 'action' ? state.reg.correctAction : '',
      categories: [...state.reg.selectedCategories],
      memo: els['reg-memo-input'].value.trim(),
      stats: isEdit && state.reg.editingStats
        ? { ...state.reg.editingStats }
        : { attempts: 0, correct: 0, lastAnsweredAt: null }
    };

    try {
      const saved = await DB.saveProblem(record);
      await reloadData();
      if (state.quiz.currentProblem && state.quiz.currentProblem.id === saved.id) {
        state.quiz.currentProblem = saved;
      }
      resetRegisterForm();
      showToast(isEdit ? '問題を更新しました' : '問題を登録しました');
      if (isEdit) {
        switchTab('list');
      } else {
        updateQuizPoolBadge();
      }
    } catch (err) {
      showToast('保存に失敗しました：' + (err.message || err), true);
    }
  }

  // ==================== List & Management Logic ====================
  function renderListCategoryChips() {
    const wrap = els['list-category-chips'];
    wrap.innerHTML = '';
    const categories = ['ALL', ...getAllCategories()];
    for (const cat of categories) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip' + (state.list.category === cat ? ' active' : '');
      chip.textContent = cat === 'ALL' ? 'すべて' : cat;
      chip.addEventListener('click', () => {
        state.list.category = cat;
        renderListView();
      });
      wrap.appendChild(chip);
    }
  }

  function renderListView() {
    renderListCategoryChips();

    const total = state.problems.length;
    els['list-total-count'].textContent = String(total);

    let totalAttempts = 0;
    let totalCorrect = 0;
    for (const p of state.problems) {
      totalAttempts += p.stats ? p.stats.attempts : 0;
      totalCorrect += p.stats ? p.stats.correct : 0;
    }
    els['list-overall-rate'].textContent = totalAttempts > 0
      ? `${Math.round((totalCorrect / totalAttempts) * 100)}% (${totalCorrect}/${totalAttempts})`
      : '未回答';

    const query = state.list.search.trim().toLowerCase();
    const filtered = state.problems.filter((p) => {
      if (state.list.category !== 'ALL' && !(p.categories || []).includes(state.list.category)) {
        return false;
      }
      if (!query) return true;
      const haystack = [
        p.memo || '',
        p.answerText || '',
        p.correctAction || '',
        ...(p.categories || [])
      ].join(' ').toLowerCase();
      return haystack.includes(query);
    });

    const listEl = els['list-items'];
    listEl.innerHTML = '';
    els['list-empty-state'].classList.toggle('hidden', filtered.length > 0);

    for (const p of filtered) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'problem-card';
      card.addEventListener('click', () => openDetailModal(p.id));

      const img = document.createElement('img');
      img.className = 'problem-thumb';
      img.src = p.thumbDataUrl || p.imageDataUrl;
      img.alt = '問題サムネイル';
      img.loading = 'lazy';

      const body = document.createElement('div');
      body.className = 'problem-card-body';

      const topRow = document.createElement('div');
      topRow.className = 'problem-card-top';

      const typeBadge = document.createElement('span');
      typeBadge.className = 'type-badge';
      typeBadge.textContent = p.answerType === 'pin' ? '牌タップ' : '特殊アクション';

      const acc = formatAccuracy(p.stats);
      const rateBadge = document.createElement('span');
      rateBadge.className = 'rate-badge ' + acc.cls;
      rateBadge.textContent = acc.text;

      topRow.appendChild(typeBadge);
      topRow.appendChild(rateBadge);

      const ansLine = document.createElement('div');
      ansLine.className = 'problem-answer-line';
      if (p.answerType === 'pin') {
        ansLine.textContent = p.answerText ? `正解：${p.answerText}` : '正解：座標指定';
      } else {
        ansLine.textContent = `正解：${p.correctAction}`;
      }

      const catsRow = document.createElement('div');
      catsRow.className = 'chip-list';
      for (const c of (p.categories || []).slice(0, 3)) {
        const span = document.createElement('span');
        span.className = 'chip-static';
        span.textContent = c;
        catsRow.appendChild(span);
      }

      const memoLine = document.createElement('div');
      memoLine.className = 'problem-memo-snippet';
      memoLine.textContent = p.memo ? p.memo : 'メモなし';

      body.appendChild(topRow);
      body.appendChild(ansLine);
      if (catsRow.childElementCount > 0) body.appendChild(catsRow);
      body.appendChild(memoLine);

      card.appendChild(img);
      card.appendChild(body);
      listEl.appendChild(card);
    }
  }

  function openDetailModal(problemId) {
    const problem = state.problems.find((p) => p.id === problemId);
    if (!problem) return;
    state.list.activeDetailId = problemId;

    detailStage.setImage(problem.imageDataUrl, problem.imageWidth, problem.imageHeight);
    detailStage.setMode('view');
    detailStage.setInteractive(false);
    detailStage.setPins({
      greenPin: problem.answerType === 'pin' ? problem.correctPin : null,
      redPin: null,
      showTolerance: problem.answerType === 'pin',
      showLink: false
    });

    if (problem.answerType === 'pin') {
      els['detail-answer-summary'].textContent = problem.answerText
        ? `正解牌：${problem.answerText}（座標指定）`
        : '正解：緑ピン位置（座標指定）';
    } else {
      els['detail-answer-summary'].textContent = `正解アクション：${problem.correctAction}`;
    }

    const catWrap = els['detail-categories'];
    catWrap.innerHTML = '';
    for (const c of problem.categories || []) {
      const span = document.createElement('span');
      span.className = 'chip-static';
      span.textContent = c;
      catWrap.appendChild(span);
    }

    els['detail-memo'].textContent = problem.memo && problem.memo.trim()
      ? problem.memo
      : '（解説メモは未登録です）';

    const acc = formatAccuracy(problem.stats);
    els['detail-stats'].textContent = `成績：${acc.text} ／ 最終回答：${formatDateTime(problem.stats.lastAnsweredAt)}`;

    els['detail-modal'].classList.remove('hidden');
  }

  function closeModal(id) {
    const modal = $(id);
    if (modal) modal.classList.add('hidden');
  }

  // ==================== Export / Import ====================
  async function handleExportJson() {
    try {
      const payload = await DB.exportAllData();
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const d = new Date();
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
      a.href = url;
      a.download = `mahjong-review-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`${payload.problems.length}問のデータをエクスポートしました`);
    } catch (err) {
      showToast('エクスポートに失敗しました：' + (err.message || err), true);
    }
  }

  async function handleImportFileSelected(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || !Array.isArray(parsed.problems)) {
        throw new Error('有効なバックアップJSONではありません');
      }
      state.list.pendingImportPayload = parsed;
      els['import-summary-text'].textContent =
        `ファイル内に ${parsed.problems.length} 件の問題が見つかりました。インポート方法を選択してください。`;
      els['import-modal'].classList.remove('hidden');
    } catch (err) {
      showToast('JSONの読み込みに失敗しました：' + (err.message || err), true);
    } finally {
      els['list-import-file'].value = '';
    }
  }

  async function executeImport(mode) {
    const payload = state.list.pendingImportPayload;
    if (!payload) return;
    try {
      // Ensure thumbnails exist for imported records
      for (const item of payload.problems) {
        if (item && item.imageDataUrl && !item.thumbDataUrl) {
          try {
            const thumbInfo = await ImageUtils.createThumbnailFromDataUrl(item.imageDataUrl, 320);
            item.thumbDataUrl = thumbInfo.thumbDataUrl;
            if (!item.imageWidth) item.imageWidth = thumbInfo.width;
            if (!item.imageHeight) item.imageHeight = thumbInfo.height;
          } catch (_) {
            // fallback to imageDataUrl
          }
        }
      }
      const res = await DB.importData(payload, mode);
      state.list.pendingImportPayload = null;
      closeModal('import-modal');
      await reloadData();
      state.quiz.currentProblem = null;
      renderListView();
      renderQuizFilters();
      showToast(`${res.importedCount}件をインポートしました`);
    } catch (err) {
      showToast('インポートに失敗しました：' + (err.message || err), true);
    }
  }

  // ==================== Event Bindings ====================
  function bindEvents() {
    // Bottom nav
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Quiz events
    els['quiz-order-group'].querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.quiz.order = btn.dataset.order;
        els['quiz-order-group'].querySelectorAll('.seg-btn').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        pickNextQuestion();
      });
    });

    els['quiz-go-register-btn'].addEventListener('click', () => switchTab('register'));
    els['quiz-submit-pin-btn'].addEventListener('click', submitPinAnswer);
    els['quiz-override-btn'].addEventListener('click', overrideAnswerAsCorrect);
    els['quiz-next-btn'].addEventListener('click', pickNextQuestion);

    // Register upload & cropper events
    const triggerFileSelect = () => els['reg-file-input'].click();
    els['reg-select-file-btn'].addEventListener('click', (e) => {
      e.stopPropagation();
      triggerFileSelect();
    });
    els['reg-upload-area'].addEventListener('click', triggerFileSelect);
    els['reg-upload-area'].addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerFileSelect();
      }
    });
    els['reg-upload-area'].addEventListener('dragover', (e) => {
      e.preventDefault();
      els['reg-upload-area'].classList.add('dragover');
    });
    els['reg-upload-area'].addEventListener('dragleave', () => {
      els['reg-upload-area'].classList.remove('dragover');
    });
    els['reg-upload-area'].addEventListener('drop', (e) => {
      e.preventDefault();
      els['reg-upload-area'].classList.remove('dragover');
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleRegisterFile(file);
    });
    els['reg-file-input'].addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (file) handleRegisterFile(file);
    });

    els['reg-change-file-btn-1'].addEventListener('click', triggerFileSelect);
    els['reg-change-file-btn-2'].addEventListener('click', triggerFileSelect);

    els['reg-crop-preset-auto'].addEventListener('click', () => cropper.setPreset('auto'));
    els['reg-crop-preset-full'].addEventListener('click', () => cropper.setPreset('full'));
    els['reg-crop-preset-169'].addEventListener('click', () => cropper.setPreset('16:9'));
    els['reg-apply-crop-btn'].addEventListener('click', applyCropFromCropper);

    els['reg-recrop-btn'].addEventListener('click', async () => {
      if (!state.reg.rawImage) {
        triggerFileSelect();
        return;
      }
      updateRegisterUploadPanels('crop');
      await cropper.setImage(state.reg.rawImage, state.reg.autoCropRect || { x: 0, y: 0, w: 1, h: 1 });
    });

    // Register answer type & inputs
    els['reg-type-group'].querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => setRegisterAnswerType(btn.dataset.type));
    });

    els['reg-clear-pin-btn'].addEventListener('click', () => {
      state.reg.correctPin = null;
      regPinStage.setPins({ greenPin: null, redPin: null, showTolerance: false, showLink: false });
      updateRegisterPinLabel();
    });

    els['reg-add-action-btn'].addEventListener('click', () => {
      const val = els['reg-new-action-input'].value.trim();
      if (!val) return;
      addRegisterActionOption(val);
      els['reg-new-action-input'].value = '';
    });
    els['reg-new-action-input'].addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        els['reg-add-action-btn'].click();
      }
    });

    els['reg-add-category-btn'].addEventListener('click', addCustomCategory);
    els['reg-new-category-input'].addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addCustomCategory();
      }
    });

    els['reg-save-btn'].addEventListener('click', saveRegisterForm);
    els['reg-reset-btn'].addEventListener('click', () => {
      resetRegisterForm();
      showToast('入力をリセットしました');
    });
    els['reg-cancel-edit-btn'].addEventListener('click', () => {
      resetRegisterForm();
      switchTab('list');
    });

    // List events
    els['list-search-input'].addEventListener('input', (e) => {
      state.list.search = e.target.value;
      renderListView();
    });
    els['list-go-register-btn'].addEventListener('click', () => switchTab('register'));
    els['list-export-btn'].addEventListener('click', handleExportJson);
    els['list-import-btn'].addEventListener('click', () => els['list-import-file'].click());
    els['list-import-file'].addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handleImportFileSelected(file);
    });

    // Modals
    document.querySelectorAll('[data-close-modal]').forEach((backdrop) => {
      backdrop.addEventListener('click', () => closeModal(backdrop.dataset.closeModal));
    });
    els['detail-close-btn'].addEventListener('click', () => closeModal('detail-modal'));
    els['import-close-btn'].addEventListener('click', () => closeModal('import-modal'));
    els['import-cancel-btn'].addEventListener('click', () => closeModal('import-modal'));
    els['delete-close-btn'].addEventListener('click', () => closeModal('delete-modal'));
    els['delete-cancel-btn'].addEventListener('click', () => closeModal('delete-modal'));

    els['detail-solve-btn'].addEventListener('click', () => {
      const problem = state.problems.find((p) => p.id === state.list.activeDetailId);
      closeModal('detail-modal');
      if (problem) {
        switchTab('quiz');
        startQuizWithProblem(problem);
      }
    });

    els['detail-edit-btn'].addEventListener('click', () => {
      const problem = state.problems.find((p) => p.id === state.list.activeDetailId);
      closeModal('detail-modal');
      if (problem) {
        loadProblemIntoEditor(problem);
      }
    });

    els['detail-delete-btn'].addEventListener('click', () => {
      els['delete-modal'].classList.remove('hidden');
    });

    els['delete-confirm-btn'].addEventListener('click', async () => {
      const id = state.list.activeDetailId;
      if (!id) return;
      try {
        await DB.deleteProblem(id);
        closeModal('delete-modal');
        closeModal('detail-modal');
        await reloadData();
        if (state.quiz.currentProblem && state.quiz.currentProblem.id === id) {
          state.quiz.currentProblem = null;
        }
        renderListView();
        renderQuizFilters();
        showToast('問題を削除しました');
      } catch (err) {
        showToast('削除に失敗しました：' + (err.message || err), true);
      }
    });

    els['import-merge-btn'].addEventListener('click', () => executeImport('merge'));
    els['import-replace-btn'].addEventListener('click', () => executeImport('replace'));
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const isSecureOrigin =
      global.location.protocol === 'https:' ||
      global.location.hostname === 'localhost' ||
      global.location.hostname === '127.0.0.1';
    if (!isSecureOrigin) return;

    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
      // Service worker registration failed silently in unsupported context
    });
  }

  async function init() {
    cacheElements();

    cropper = new ImageCropper(els['reg-cropper-container'], {
      onRetry: () => els['reg-file-input'].click(),
      onError: (err) => {
        const reason = err && err.message ? err.message : '画像の表示に失敗しました';
        showToast(reason, true);
      }
    });
    regPinStage = new PinImageStage(els['reg-pin-stage-container'], {
      mode: 'place-green',
      onPinChange: (pin) => {
        state.reg.correctPin = pin;
        regPinStage.setPins({
          greenPin: pin,
          redPin: null,
          showTolerance: true,
          showLink: false
        });
        updateRegisterPinLabel();
      }
    });
    quizStage = new PinImageStage(els['quiz-stage-container'], {
      mode: 'place-red',
      onPinChange: (pin) => {
        if (state.quiz.answered) return;
        state.quiz.userPin = pin;
        els['quiz-submit-pin-btn'].disabled = false;
        els['quiz-pin-hint'].textContent = `赤ピン配置済み（X ${pin.x.toFixed(1)}% / Y ${pin.y.toFixed(1)}%）—「回答する」で判定`;
      }
    });
    detailStage = new PinImageStage(els['detail-stage-container'], {
      mode: 'view'
    });

    bindEvents();
    await reloadData();
    resetRegisterForm();
    switchTab('quiz');
    registerServiceWorker();
  }

  document.addEventListener('DOMContentLoaded', () => {
    init().catch((err) => {
      console.error(err);
      showToast('アプリの初期化に失敗しました', true);
    });
  });
})(window);
