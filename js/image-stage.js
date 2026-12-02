(function (global) {
  'use strict';

  const App = (global.MahjongApp = global.MahjongApp || {});

  const SVG_NS = 'http://www.w3.org/2000/svg';

  class PinImageStage {
    constructor(containerEl, options) {
      this.container = containerEl;
      this.options = options || {};
      this.mode = this.options.mode || 'view'; // 'place-green' | 'place-red' | 'view'
      this.interactive = true;
      this.toolMode = 'pin'; // 'pin' (drag shows loupe & places pin) | 'pan' (drag pans, tap places pin)

      this.scale = 1;
      this.minScale = 1;
      this.maxScale = 4;
      this.tx = 0;
      this.ty = 0;

      this.imgWidth = 1000;
      this.imgHeight = 562;

      this.greenPin = null;
      this.redPin = null;
      this.showTolerance = false;
      this.showLink = false;

      this.pointers = new Map();
      this.gesture = null;

      this._buildDom();
      this._bindEvents();
      this._updateToolbar();
    }

    _buildDom() {
      this.container.innerHTML = '';
      this.container.classList.add('pin-stage-root');

      // Toolbar
      this.toolbarEl = document.createElement('div');
      this.toolbarEl.className = 'stage-toolbar';

      this.toolToggleBtn = document.createElement('button');
      this.toolToggleBtn.type = 'button';
      this.toolToggleBtn.className = 'stage-pill-btn active';
      this.toolToggleBtn.textContent = 'ルーペ配置';

      const zoomGroup = document.createElement('div');
      zoomGroup.className = 'stage-zoom-group';

      this.zoomOutBtn = document.createElement('button');
      this.zoomOutBtn.type = 'button';
      this.zoomOutBtn.className = 'stage-icon-btn';
      this.zoomOutBtn.setAttribute('aria-label', '縮小');
      this.zoomOutBtn.textContent = '−';

      this.zoomLabelEl = document.createElement('span');
      this.zoomLabelEl.className = 'stage-zoom-label';
      this.zoomLabelEl.textContent = '1.0x';

      this.zoomInBtn = document.createElement('button');
      this.zoomInBtn.type = 'button';
      this.zoomInBtn.className = 'stage-icon-btn';
      this.zoomInBtn.setAttribute('aria-label', '拡大');
      this.zoomInBtn.textContent = '＋';

      this.zoomResetBtn = document.createElement('button');
      this.zoomResetBtn.type = 'button';
      this.zoomResetBtn.className = 'stage-pill-btn';
      this.zoomResetBtn.textContent = '全体';

      zoomGroup.appendChild(this.zoomOutBtn);
      zoomGroup.appendChild(this.zoomLabelEl);
      zoomGroup.appendChild(this.zoomInBtn);
      zoomGroup.appendChild(this.zoomResetBtn);

      this.toolbarEl.appendChild(this.toolToggleBtn);
      this.toolbarEl.appendChild(zoomGroup);

      // Viewport
      this.viewportEl = document.createElement('div');
      this.viewportEl.className = 'stage-viewport';

      this.canvasWrapEl = document.createElement('div');
      this.canvasWrapEl.className = 'stage-transform-layer';

      this.imgWrapEl = document.createElement('div');
      this.imgWrapEl.className = 'stage-img-wrap';

      this.imgEl = document.createElement('img');
      this.imgEl.className = 'stage-img';
      this.imgEl.alt = '麻雀盤面画像';
      this.imgEl.draggable = false;

      // SVG overlay for tolerance ring and pin link line
      this.svgEl = document.createElementNS(SVG_NS, 'svg');
      this.svgEl.setAttribute('class', 'stage-svg-overlay');
      this.svgEl.setAttribute('preserveAspectRatio', 'none');

      // Pins
      this.greenPinEl = this._createPinEl('green');
      this.redPinEl = this._createPinEl('red');

      this.imgWrapEl.appendChild(this.imgEl);
      this.imgWrapEl.appendChild(this.svgEl);
      this.imgWrapEl.appendChild(this.greenPinEl);
      this.imgWrapEl.appendChild(this.redPinEl);

      this.canvasWrapEl.appendChild(this.imgWrapEl);
      this.viewportEl.appendChild(this.canvasWrapEl);

      // Loupe overlay (inside viewport, outside transform)
      this.loupeEl = document.createElement('div');
      this.loupeEl.className = 'stage-loupe hidden';
      this.loupeCanvas = document.createElement('canvas');
      this.loupeCanvas.width = 128;
      this.loupeCanvas.height = 128;
      this.loupeCrossEl = document.createElement('div');
      this.loupeCrossEl.className = 'stage-loupe-cross';
      this.loupeEl.appendChild(this.loupeCanvas);
      this.loupeEl.appendChild(this.loupeCrossEl);
      this.viewportEl.appendChild(this.loupeEl);

      // Fallback overlay when image fails to load
      this.fallbackEl = document.createElement('div');
      this.fallbackEl.className = 'stage-fallback hidden';
      this.fallbackEl.textContent = '画像を読み込めませんでした';
      this.viewportEl.appendChild(this.fallbackEl);

      // Hint caption
      this.hintEl = document.createElement('div');
      this.hintEl.className = 'stage-hint';

      this.container.appendChild(this.toolbarEl);
      this.container.appendChild(this.viewportEl);
      this.container.appendChild(this.hintEl);
    }

    _createPinEl(color) {
      const el = document.createElement('div');
      el.className = 'stage-pin stage-pin-' + color + ' hidden';
      el.innerHTML =
        '<span class="stage-pin-ring"></span>' +
        '<span class="stage-pin-dot"></span>' +
        '<span class="stage-pin-label">' + (color === 'green' ? '正解' : '回答') + '</span>';
      return el;
    }

    _bindEvents() {
      this.zoomInBtn.addEventListener('click', () => this._stepZoom(0.5));
      this.zoomOutBtn.addEventListener('click', () => this._stepZoom(-0.5));
      this.zoomResetBtn.addEventListener('click', () => this.resetZoom());

      this.toolToggleBtn.addEventListener('click', () => {
        if (!this._canPlacePin()) return;
        this.toolMode = this.toolMode === 'pin' ? 'pan' : 'pin';
        this._updateToolbar();
      });

      this.viewportEl.addEventListener(
        'wheel',
        (e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.3 : -0.3;
          const rect = this.viewportEl.getBoundingClientRect();
          const cx = e.clientX - rect.left;
          const cy = e.clientY - rect.top;
          this._zoomAtPoint(this.scale + delta, cx, cy);
        },
        { passive: false }
      );

      this.viewportEl.addEventListener('pointerdown', (e) => this._onPointerDown(e));
      this.viewportEl.addEventListener('pointermove', (e) => this._onPointerMove(e));
      this.viewportEl.addEventListener('pointerup', (e) => this._onPointerUp(e));
      this.viewportEl.addEventListener('pointercancel', (e) => this._onPointerUp(e));
      this.viewportEl.addEventListener('touchmove', (e) => {
        if (this.pointers.size > 0 || this.gesture) {
          e.preventDefault();
        }
      }, { passive: false });
      this.viewportEl.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    _canPlacePin() {
      return this.interactive && (this.mode === 'place-green' || this.mode === 'place-red');
    }

    _onPointerDown(e) {
      if (!this.imgEl.src) return;
      e.preventDefault();
      try {
        this.viewportEl.setPointerCapture(e.pointerId);
      } catch (_) {
        // ignore
      }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.pointers.size === 2) {
        this._hideLoupe();
        const pts = Array.from(this.pointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        this.gesture = {
          type: 'pinch',
          startDist: Math.max(10, dist),
          startScale: this.scale,
          startTx: this.tx,
          startTy: this.ty,
          startMidX: midX,
          startMidY: midY
        };
        return;
      }

      if (this.pointers.size === 1) {
        const usePinDrag = this._canPlacePin() && this.toolMode === 'pin';
        this.gesture = {
          type: usePinDrag ? 'pin' : 'pan',
          startX: e.clientX,
          startY: e.clientY,
          startTx: this.tx,
          startTy: this.ty,
          moved: false
        };
        if (usePinDrag) {
          const pct = this._clientToPercent(e.clientX, e.clientY);
          if (pct) {
            this._previewPin(pct);
            this._showLoupe(e.clientX, e.clientY, pct);
          }
        }
      }
    }

    _onPointerMove(e) {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!this.gesture) return;
      e.preventDefault();

      if (this.gesture.type === 'pinch' && this.pointers.size >= 2) {
        const pts = Array.from(this.pointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;

        const rect = this.viewportEl.getBoundingClientRect();
        const localMidX = this.gesture.startMidX - rect.left;
        const localMidY = this.gesture.startMidY - rect.top;

        const nextScale = this._clampScale(this.gesture.startScale * (dist / this.gesture.startDist));
        const ratio = nextScale / this.gesture.startScale;

        const panDx = midX - this.gesture.startMidX;
        const panDy = midY - this.gesture.startMidY;

        this.scale = nextScale;
        this.tx = localMidX - (localMidX - this.gesture.startTx) * ratio + panDx;
        this.ty = localMidY - (localMidY - this.gesture.startTy) * ratio + panDy;
        this._clampTranslation();
        this._applyTransform();
        return;
      }

      if (this.gesture.type === 'pin') {
        const pct = this._clientToPercent(e.clientX, e.clientY);
        if (pct) {
          this._previewPin(pct);
          this._showLoupe(e.clientX, e.clientY, pct);
        }
        return;
      }

      if (this.gesture.type === 'pan') {
        const dx = e.clientX - this.gesture.startX;
        const dy = e.clientY - this.gesture.startY;
        if (Math.hypot(dx, dy) > 6) {
          this.gesture.moved = true;
        }
        if (this.scale > 1) {
          this.tx = this.gesture.startTx + dx;
          this.ty = this.gesture.startTy + dy;
          this._clampTranslation();
          this._applyTransform();
        }
      }
    }

    _onPointerUp(e) {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      try {
        if (this.viewportEl.hasPointerCapture(e.pointerId)) {
          this.viewportEl.releasePointerCapture(e.pointerId);
        }
      } catch (_) {
        // ignore
      }

      if (this.gesture && this.gesture.type === 'pin') {
        this._hideLoupe();
        const pct = this._clientToPercent(e.clientX, e.clientY);
        if (pct) {
          this._commitPin(pct);
        }
      } else if (this.gesture && this.gesture.type === 'pan' && !this.gesture.moved && this._canPlacePin()) {
        const pct = this._clientToPercent(e.clientX, e.clientY);
        if (pct) {
          this._commitPin(pct);
        }
      }

      if (this.pointers.size === 0) {
        this.gesture = null;
      } else if (this.pointers.size === 1) {
        const remaining = Array.from(this.pointers.values())[0];
        this.gesture = {
          type: 'pan',
          startX: remaining.x,
          startY: remaining.y,
          startTx: this.tx,
          startTy: this.ty,
          moved: true
        };
      }
    }

    _clientToPercent(clientX, clientY) {
      const rect = this.imgEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const x = ((clientX - rect.left) / rect.width) * 100;
      const y = ((clientY - rect.top) / rect.height) * 100;
      return {
        x: Math.max(0, Math.min(100, Math.round(x * 100) / 100)),
        y: Math.max(0, Math.min(100, Math.round(y * 100) / 100))
      };
    }

    _previewPin(pct) {
      if (this.mode === 'place-green') {
        this.greenPin = pct;
      } else if (this.mode === 'place-red') {
        this.redPin = pct;
      }
      this._renderPins();
    }

    _commitPin(pct) {
      this._previewPin(pct);
      if (typeof this.options.onPinChange === 'function') {
        this.options.onPinChange(pct);
      }
    }

    _showLoupe(clientX, clientY, pct) {
      if (!this.imgEl.complete || !this.imgEl.naturalWidth) return;
      const vpRect = this.viewportEl.getBoundingClientRect();
      const loupeSize = 128;
      const half = loupeSize / 2;

      let lx = clientX - vpRect.left - half;
      let ly = clientY - vpRect.top - loupeSize - 24;
      if (ly < 8) {
        ly = clientY - vpRect.top + 28;
      }
      lx = Math.max(8, Math.min(vpRect.width - loupeSize - 8, lx));
      ly = Math.max(8, Math.min(vpRect.height - loupeSize - 8, ly));

      this.loupeEl.style.left = lx + 'px';
      this.loupeEl.style.top = ly + 'px';
      this.loupeEl.classList.remove('hidden');
      this.loupeEl.dataset.color = this.mode === 'place-green' ? 'green' : 'red';

      const ctx = this.loupeCanvas.getContext('2d');
      const natW = this.imgEl.naturalWidth;
      const natH = this.imgEl.naturalHeight;
      const cx = (pct.x / 100) * natW;
      const cy = (pct.y / 100) * natH;
      // Sample a tight region around the pointer for clear tile inspection
      const sampleSpan = Math.max(40, Math.min(natW, natH) * 0.16);
      const halfSpan = sampleSpan / 2;

      ctx.fillStyle = '#0e1114';
      ctx.fillRect(0, 0, loupeSize, loupeSize);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        this.imgEl,
        cx - halfSpan,
        cy - halfSpan,
        sampleSpan,
        sampleSpan,
        0,
        0,
        loupeSize,
        loupeSize
      );
    }

    _hideLoupe() {
      this.loupeEl.classList.add('hidden');
    }

    _clampScale(s) {
      return Math.max(this.minScale, Math.min(this.maxScale, Math.round(s * 100) / 100));
    }

    _stepZoom(delta) {
      const rect = this.viewportEl.getBoundingClientRect();
      this._zoomAtPoint(this.scale + delta, rect.width / 2, rect.height / 2);
    }

    _zoomAtPoint(targetScale, cx, cy) {
      const nextScale = this._clampScale(targetScale);
      if (nextScale === this.scale) return;
      const ratio = nextScale / this.scale;
      this.tx = cx - (cx - this.tx) * ratio;
      this.ty = cy - (cy - this.ty) * ratio;
      this.scale = nextScale;
      this._clampTranslation();
      this._applyTransform();
    }

    _clampTranslation() {
      if (this.scale <= 1) {
        this.tx = 0;
        this.ty = 0;
        return;
      }
      const vpW = this.viewportEl.clientWidth;
      const vpH = this.viewportEl.clientHeight;
      const maxX = 0;
      const minX = vpW - vpW * this.scale;
      const maxY = 0;
      const minY = vpH - vpH * this.scale;
      this.tx = Math.max(minX, Math.min(maxX, this.tx));
      this.ty = Math.max(minY, Math.min(maxY, this.ty));
    }

    _applyTransform() {
      this.canvasWrapEl.style.transform = `translate3d(${this.tx}px, ${this.ty}px, 0) scale(${this.scale})`;
      this.container.style.setProperty('--stage-scale', String(this.scale));
      this.zoomLabelEl.textContent = this.scale.toFixed(1) + 'x';
      this.zoomOutBtn.disabled = this.scale <= this.minScale;
      this.zoomInBtn.disabled = this.scale >= this.maxScale;
      this.zoomResetBtn.disabled = this.scale <= 1 && this.tx === 0 && this.ty === 0;
    }

    _updateToolbar() {
      const canPlace = this._canPlacePin();
      this.toolToggleBtn.classList.toggle('hidden', !canPlace);
      if (canPlace) {
        const isPin = this.toolMode === 'pin';
        this.toolToggleBtn.textContent = isPin ? 'ルーペ配置' : '拡大移動';
        this.toolToggleBtn.classList.toggle('active', isPin);
        this.hintEl.textContent = isPin
          ? '画像をなぞると虫眼鏡で精密にピンを置けます（2本指でピンチ拡大）'
          : 'ドラッグで画面移動・タップでピン配置（2本指でピンチ拡大）';
      } else {
        this.hintEl.textContent = '2本指ピンチや＋/−ボタンで拡大確認できます';
      }
      this._applyTransform();
    }

    _renderPins() {
      if (this.greenPin) {
        this.greenPinEl.style.left = this.greenPin.x + '%';
        this.greenPinEl.style.top = this.greenPin.y + '%';
        this.greenPinEl.classList.remove('hidden');
      } else {
        this.greenPinEl.classList.add('hidden');
      }

      if (this.redPin) {
        this.redPinEl.style.left = this.redPin.x + '%';
        this.redPinEl.style.top = this.redPin.y + '%';
        this.redPinEl.classList.remove('hidden');
      } else {
        this.redPinEl.classList.add('hidden');
      }

      this._renderSvgOverlay();
    }

    _renderSvgOverlay() {
      const aspect = this.imgWidth > 0 && this.imgHeight > 0 ? this.imgHeight / this.imgWidth : 0.5625;
      const vbHeight = 100 * aspect;
      this.svgEl.setAttribute('viewBox', `0 0 100 ${vbHeight.toFixed(4)}`);
      this.svgEl.innerHTML = '';

      if (this.showTolerance && this.greenPin) {
        const gx = this.greenPin.x;
        const gy = this.greenPin.y * aspect;

        const circle = document.createElementNS(SVG_NS, 'circle');
        circle.setAttribute('cx', gx.toFixed(3));
        circle.setAttribute('cy', gy.toFixed(3));
        circle.setAttribute('r', '2.5');
        circle.setAttribute('fill', 'rgba(46, 204, 113, 0.14)');
        circle.setAttribute('stroke', '#2ecc71');
        circle.setAttribute('stroke-width', '0.35');
        circle.setAttribute('stroke-dasharray', '0.9 0.6');
        this.svgEl.appendChild(circle);
      }

      if (this.showLink && this.greenPin && this.redPin) {
        const line = document.createElementNS(SVG_NS, 'line');
        line.setAttribute('x1', this.redPin.x.toFixed(3));
        line.setAttribute('y1', (this.redPin.y * aspect).toFixed(3));
        line.setAttribute('x2', this.greenPin.x.toFixed(3));
        line.setAttribute('y2', (this.greenPin.y * aspect).toFixed(3));
        line.setAttribute('stroke', '#f59e0b');
        line.setAttribute('stroke-width', '0.32');
        line.setAttribute('stroke-dasharray', '0.8 0.6');
        this.svgEl.appendChild(line);
      }
    }

    setImage(src, width, height) {
      this.imgWidth = width || 1000;
      this.imgHeight = height || 562;
      this.fallbackEl.classList.add('hidden');
      this.imgEl.classList.remove('hidden');

      if (!src) {
        this.imgEl.removeAttribute('src');
        this.imgEl.classList.add('hidden');
        this.fallbackEl.classList.remove('hidden');
        this.resetZoom();
        this._renderPins();
        return;
      }

      const handleReady = () => {
        const applyDims = () => {
          if (this.imgEl.naturalWidth > 0 && this.imgEl.naturalHeight > 0) {
            if (!width) {
              this.imgWidth = this.imgEl.naturalWidth;
              this.imgHeight = this.imgEl.naturalHeight;
            }
            this.fallbackEl.classList.add('hidden');
            this.imgEl.classList.remove('hidden');
            this._renderSvgOverlay();
            this._clampTranslation();
            this._applyTransform();
          }
        };
        if (typeof this.imgEl.decode === 'function') {
          this.imgEl.decode().then(applyDims).catch(applyDims);
        } else {
          applyDims();
        }
      };

      this.imgEl.onload = handleReady;
      this.imgEl.onerror = () => {
        this.imgEl.classList.add('hidden');
        this.fallbackEl.classList.remove('hidden');
      };

      this.imgEl.src = src;
      if (this.imgEl.complete && this.imgEl.naturalWidth > 0) {
        handleReady();
      }
      this.resetZoom();
      this._renderPins();
    }

    setMode(mode) {
      this.mode = mode || 'view';
      this.toolMode = 'pin';
      this._updateToolbar();
    }

    setInteractive(flag) {
      this.interactive = Boolean(flag);
      this._updateToolbar();
    }

    setPins(opts) {
      const cfg = opts || {};
      this.greenPin = cfg.greenPin ? { ...cfg.greenPin } : null;
      this.redPin = cfg.redPin ? { ...cfg.redPin } : null;
      this.showTolerance = Boolean(cfg.showTolerance);
      this.showLink = Boolean(cfg.showLink);
      this._renderPins();
    }

    getPin() {
      if (this.mode === 'place-green') return this.greenPin ? { ...this.greenPin } : null;
      if (this.mode === 'place-red') return this.redPin ? { ...this.redPin } : null;
      return null;
    }

    resetZoom() {
      this.scale = 1;
      this.tx = 0;
      this.ty = 0;
      this._applyTransform();
    }
  }

  App.PinImageStage = PinImageStage;
})(window);
