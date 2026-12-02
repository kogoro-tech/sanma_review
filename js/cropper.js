(function (global) {
  'use strict';

  const App = (global.MahjongApp = global.MahjongApp || {});

  class ImageCropper {
    constructor(containerEl, options) {
      this.container = containerEl;
      this.options = options || {};
      this.img = null;
      this.autoRect = { x: 0, y: 0, w: 1, h: 1 };
      this.rect = { x: 0, y: 0, w: 1, h: 1 };
      this.dragState = null;
      this._loadToken = 0;

      this._buildDom();
      this._bindEvents();
    }

    _buildDom() {
      this.container.innerHTML = '';
      this.container.classList.add('cropper-root');

      this.frameEl = document.createElement('div');
      this.frameEl.className = 'cropper-frame hidden';

      this.imgEl = document.createElement('img');
      this.imgEl.className = 'cropper-img';
      this.imgEl.alt = 'トリミング対象画像';
      this.imgEl.draggable = false;

      this.boxEl = document.createElement('div');
      this.boxEl.className = 'cropper-box';
      this.boxEl.dataset.handle = 'move';

      // Rule of thirds grid
      for (let i = 1; i <= 2; i++) {
        const hLine = document.createElement('span');
        hLine.className = 'cropper-grid-h';
        hLine.style.top = (i * 33.3333) + '%';
        const vLine = document.createElement('span');
        vLine.className = 'cropper-grid-v';
        vLine.style.left = (i * 33.3333) + '%';
        this.boxEl.appendChild(hLine);
        this.boxEl.appendChild(vLine);
      }

      const handles = ['nw', 'ne', 'sw', 'se', 'n', 's', 'w', 'e'];
      for (const h of handles) {
        const el = document.createElement('div');
        el.className = 'cropper-handle handle-' + h;
        el.dataset.handle = h;
        this.boxEl.appendChild(el);
      }

      this.statusEl = document.createElement('div');
      this.statusEl.className = 'cropper-status hidden';

      this.statusTextEl = document.createElement('p');
      this.statusTextEl.className = 'cropper-status-text';

      this.retryBtn = document.createElement('button');
      this.retryBtn.type = 'button';
      this.retryBtn.className = 'btn btn-xs btn-secondary hidden';
      this.retryBtn.textContent = '別の画像を選ぶ';

      this.statusEl.appendChild(this.statusTextEl);
      this.statusEl.appendChild(this.retryBtn);

      this.frameEl.appendChild(this.imgEl);
      this.frameEl.appendChild(this.boxEl);
      this.container.appendChild(this.frameEl);
      this.container.appendChild(this.statusEl);
    }

    _bindEvents() {
      this._onPointerDown = (e) => {
        if (!this.img || e.isPrimary === false) return;
        const target = e.target.closest('[data-handle]');
        if (!target) return;
        e.preventDefault();
        const handle = target.dataset.handle;
        const frameRect = this.frameEl.getBoundingClientRect();
        if (!frameRect.width || !frameRect.height) return;

        this.dragState = {
          pointerId: e.pointerId,
          handle,
          startX: e.clientX,
          startY: e.clientY,
          frameW: frameRect.width,
          frameH: frameRect.height,
          startRect: { ...this.rect }
        };
        try {
          this.boxEl.setPointerCapture(e.pointerId);
        } catch (_) {
          // ignore if capture unavailable
        }
      };

      this._onPointerMove = (e) => {
        if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;
        e.preventDefault();
        const { handle, startX, startY, frameW, frameH, startRect } = this.dragState;
        const dx = (e.clientX - startX) / frameW;
        const dy = (e.clientY - startY) / frameH;
        const minSize = 0.1;

        let left = startRect.x;
        let top = startRect.y;
        let right = startRect.x + startRect.w;
        let bottom = startRect.y + startRect.h;

        if (handle === 'move') {
          const nx = Math.max(0, Math.min(1 - startRect.w, startRect.x + dx));
          const ny = Math.max(0, Math.min(1 - startRect.h, startRect.y + dy));
          this.rect = { x: nx, y: ny, w: startRect.w, h: startRect.h };
          this._renderBox();
          return;
        }

        if (handle.includes('w')) {
          left = Math.max(0, Math.min(right - minSize, startRect.x + dx));
        }
        if (handle.includes('e')) {
          right = Math.min(1, Math.max(left + minSize, startRect.x + startRect.w + dx));
        }
        if (handle.includes('n')) {
          top = Math.max(0, Math.min(bottom - minSize, startRect.y + dy));
        }
        if (handle.includes('s')) {
          bottom = Math.min(1, Math.max(top + minSize, startRect.y + startRect.h + dy));
        }

        this.rect = {
          x: left,
          y: top,
          w: right - left,
          h: bottom - top
        };
        this._renderBox();
      };

      this._onPointerUp = (e) => {
        if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;
        try {
          if (this.boxEl.hasPointerCapture(e.pointerId)) {
            this.boxEl.releasePointerCapture(e.pointerId);
          }
        } catch (_) {
          // ignore
        }
        this.dragState = null;
        if (typeof this.options.onChange === 'function') {
          this.options.onChange(this.getCropRect());
        }
      };

      this._preventTouchScroll = (e) => {
        if (this.dragState || e.target.closest('.cropper-box')) {
          e.preventDefault();
        }
      };

      this._onContextMenu = (e) => {
        e.preventDefault();
      };

      this._onResize = () => {
        if (this.img) {
          this._fitFrameToContainer();
        }
      };

      this.boxEl.addEventListener('pointerdown', this._onPointerDown);
      global.addEventListener('pointermove', this._onPointerMove);
      global.addEventListener('pointerup', this._onPointerUp);
      global.addEventListener('pointercancel', this._onPointerUp);

      this.frameEl.addEventListener('touchstart', this._preventTouchScroll, { passive: false });
      this.frameEl.addEventListener('touchmove', this._preventTouchScroll, { passive: false });
      this.frameEl.addEventListener('contextmenu', this._onContextMenu);

      this.retryBtn.addEventListener('click', () => {
        if (typeof this.options.onRetry === 'function') {
          this.options.onRetry();
        }
      });

      if (typeof ResizeObserver === 'function') {
        this._resizeObserver = new ResizeObserver(() => this._onResize());
        this._resizeObserver.observe(this.container);
      } else {
        global.addEventListener('resize', this._onResize);
      }
    }

    _showStatus(message, isError) {
      this.statusEl.classList.remove('hidden');
      this.statusEl.classList.toggle('is-error', Boolean(isError));
      this.statusTextEl.textContent = message;
      this.retryBtn.classList.toggle('hidden', !isError);
      if (isError) {
        this.frameEl.classList.add('hidden');
        this.boxEl.classList.add('hidden');
      }
    }

    _hideStatus() {
      this.statusEl.classList.add('hidden');
      this.statusEl.classList.remove('is-error');
      this.retryBtn.classList.add('hidden');
    }

    _fitFrameToContainer() {
      const natW = this.imgEl.naturalWidth || (this.img && (this.img.naturalWidth || this.img.width)) || 0;
      const natH = this.imgEl.naturalHeight || (this.img && (this.img.naturalHeight || this.img.height)) || 0;
      if (!natW || !natH) return;

      const style = global.getComputedStyle(this.container);
      const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const rawWidth = this.container.clientWidth - padX;
      const availW = rawWidth > 40 ? rawWidth : Math.min(480, Math.max(260, global.innerWidth - 56));
      const maxH = Math.max(220, Math.min(Math.round(global.innerHeight * 0.55), 420));

      const scale = Math.min(availW / natW, maxH / natH);
      const dispW = Math.max(120, Math.round(natW * scale));
      const dispH = Math.max(90, Math.round(natH * scale));

      this.frameEl.style.width = dispW + 'px';
      this.frameEl.style.height = dispH + 'px';
      this.frameEl.style.aspectRatio = `${natW} / ${natH}`;
    }

    _waitImageElementLoaded(src, token) {
      return new Promise((resolve, reject) => {
        const imgEl = this.imgEl;
        let settled = false;

        const finishSuccess = () => {
          if (settled || token !== this._loadToken) return;
          settled = true;
          if ((imgEl.naturalWidth || 0) > 0 && (imgEl.naturalHeight || 0) > 0) {
            resolve();
          } else {
            const err = new Error('画像サイズが0のため表示できません (naturalWidth=0)');
            console.error('[ImageCropper] Invalid image dimensions:', {
              naturalWidth: imgEl.naturalWidth,
              naturalHeight: imgEl.naturalHeight
            });
            reject(err);
          }
        };

        const handleLoad = () => {
          if (settled || token !== this._loadToken) return;
          if (typeof imgEl.decode === 'function') {
            imgEl.decode()
              .then(finishSuccess)
              .catch((decodeErr) => {
                console.warn('[ImageCropper] img.decode() failed; falling back to onload:', decodeErr);
                finishSuccess();
              });
          } else {
            finishSuccess();
          }
        };

        // Always register listeners BEFORE assigning imgEl.src
        imgEl.onload = handleLoad;
        imgEl.onerror = (event) => {
          if (settled || token !== this._loadToken) return;
          settled = true;
          const detail = event && event.message ? event.message : 'img.onerror';
          console.error('[ImageCropper] Image element error:', { detail, srcPrefix: src.slice(0, 40), event });
          reject(new Error(`トリミング用画像の表示に失敗しました（${detail}）`));
        };

        if (imgEl.src === src && imgEl.complete && imgEl.naturalWidth > 0) {
          handleLoad();
          return;
        }

        imgEl.src = src;

        if (imgEl.complete && imgEl.naturalWidth > 0) {
          handleLoad();
        }
      });
    }

    async setImage(img, initialRect) {
      const token = ++this._loadToken;
      if (!img || !img.src) {
        this.img = null;
        this._showStatus('画像が選択されていません', true);
        return false;
      }

      this.img = img;
      const base = initialRect || { x: 0, y: 0, w: 1, h: 1 };
      this.autoRect = { x: base.x, y: base.y, w: base.w, h: base.h };
      this.rect = { x: base.x, y: base.y, w: base.w, h: base.h };

      this._showStatus('画像を読み込み中...', false);
      this.frameEl.classList.remove('hidden');
      this.boxEl.classList.add('hidden');

      try {
        await this._waitImageElementLoaded(img.src, token);
        if (token !== this._loadToken) return false;

        this._hideStatus();
        this.boxEl.classList.remove('hidden');
        this._fitFrameToContainer();
        this._renderBox();

        await new Promise((r) => global.requestAnimationFrame(r));
        if (token !== this._loadToken) return false;
        this._fitFrameToContainer();
        this._renderBox();
        return true;
      } catch (err) {
        if (token !== this._loadToken) return false;
        console.error('[ImageCropper] setImage failed:', err);
        this.img = null;
        this._showStatus((err && err.message) || '画像の表示に失敗しました', true);
        if (typeof this.options.onError === 'function') {
          this.options.onError(err);
        }
        return false;
      }
    }

    setPreset(mode) {
      if (!this.img) return;
      if (mode === 'auto') {
        this.rect = { ...this.autoRect };
      } else if (mode === 'full') {
        this.rect = { x: 0, y: 0, w: 1, h: 1 };
      } else if (mode === '16:9') {
        const iw = this.imgEl.naturalWidth || this.img.naturalWidth || this.img.width || 16;
        const ih = this.imgEl.naturalHeight || this.img.naturalHeight || this.img.height || 9;
        const targetRatio = 16 / 9;
        const currentRatio = iw / ih;
        if (currentRatio > targetRatio) {
          const w = targetRatio / currentRatio;
          this.rect = { x: (1 - w) / 2, y: 0, w, h: 1 };
        } else {
          const h = currentRatio / targetRatio;
          this.rect = { x: 0, y: (1 - h) / 2, w: 1, h };
        }
      }
      this._renderBox();
      if (typeof this.options.onChange === 'function') {
        this.options.onChange(this.getCropRect());
      }
    }

    _renderBox() {
      this.boxEl.style.left = (this.rect.x * 100).toFixed(3) + '%';
      this.boxEl.style.top = (this.rect.y * 100).toFixed(3) + '%';
      this.boxEl.style.width = (this.rect.w * 100).toFixed(3) + '%';
      this.boxEl.style.height = (this.rect.h * 100).toFixed(3) + '%';
    }

    getCropRect() {
      return { ...this.rect };
    }

    destroy() {
      this.boxEl.removeEventListener('pointerdown', this._onPointerDown);
      global.removeEventListener('pointermove', this._onPointerMove);
      global.removeEventListener('pointerup', this._onPointerUp);
      global.removeEventListener('pointercancel', this._onPointerUp);
      this.frameEl.removeEventListener('touchstart', this._preventTouchScroll);
      this.frameEl.removeEventListener('touchmove', this._preventTouchScroll);
      this.frameEl.removeEventListener('contextmenu', this._onContextMenu);
      if (this._resizeObserver) {
        this._resizeObserver.disconnect();
      } else {
        global.removeEventListener('resize', this._onResize);
      }
    }
  }

  App.ImageCropper = ImageCropper;
})(window);
