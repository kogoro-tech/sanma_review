(function (global) {
  'use strict';

  const App = (global.MahjongApp = global.MahjongApp || {});

  function loadImageFromDataUrl(dataUrl) {
    if (!dataUrl || typeof dataUrl !== 'string') {
      return Promise.reject(new Error('画像データが空です'));
    }

    return new Promise((resolve, reject) => {
      const img = new Image();
      let settled = false;

      const finishSuccess = () => {
        if (settled) return;
        settled = true;
        const w = img.naturalWidth || img.width || 0;
        const h = img.naturalHeight || img.height || 0;
        if (w > 0 && h > 0) {
          resolve(img);
        } else {
          const err = new Error('画像サイズが0のため表示できません (naturalWidth=0)');
          console.error('[ImageUtils] Invalid image dimensions:', { width: w, height: h });
          reject(err);
        }
      };

      const handleLoad = () => {
        if (settled) return;
        if (typeof img.decode === 'function') {
          img.decode()
            .then(finishSuccess)
            .catch((decodeErr) => {
              console.warn('[ImageUtils] img.decode() failed; falling back to onload:', decodeErr);
              finishSuccess();
            });
        } else {
          finishSuccess();
        }
      };

      // Register listeners BEFORE assigning img.src
      img.onload = handleLoad;
      img.onerror = (event) => {
        if (settled) return;
        settled = true;
        const detail = event && event.message ? event.message : '画像要素の読み込みエラー';
        const prefix = dataUrl.slice(0, 40);
        console.error('[ImageUtils] img.onerror:', { detail, prefix, length: dataUrl.length, event });
        reject(new Error(`画像の読み込みに失敗しました（${detail}）`));
      };

      img.src = dataUrl;

      // Handle synchronous cache hit after src assignment
      if (img.complete && (img.naturalWidth || 0) > 0) {
        handleLoad();
      }
    });
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const isImageMime = file && typeof file.type === 'string' && file.type.startsWith('image/');
      const isImageExt = file && typeof file.name === 'string' && /\.(png|jpe?g|gif|webp|bmp|heic|heif|avif)$/i.test(file.name);
      if (!file || (!isImageMime && !isImageExt)) {
        reject(new Error('画像ファイルを選択してください'));
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!dataUrl) {
          const err = new Error('FileReaderの結果が空でした');
          console.error('[ImageUtils] Empty FileReader result for file:', {
            name: file.name,
            type: file.type,
            size: file.size
          });
          reject(err);
          return;
        }
        loadImageFromDataUrl(dataUrl)
          .then(resolve)
          .catch((err) => {
            console.error('[ImageUtils] Failed to load file image:', {
              name: file.name,
              type: file.type,
              size: file.size,
              error: err
            });
            const reason = err && err.message ? err.message : '不明なエラー';
            reject(new Error(reason));
          });
      };
      reader.onerror = () => {
        const reason = (reader.error && reader.error.message) || 'ファイル読み取りエラー';
        console.error('[ImageUtils] FileReader.onerror:', {
          name: file.name,
          type: file.type,
          size: file.size,
          error: reader.error
        });
        reject(new Error(`画像ファイルの読み取りに失敗しました（${reason}）`));
      };
      reader.readAsDataURL(file);
    });
  }

  /**
   * Detect solid/dark letterbox bars around screenshots (e.g., phone notch/status bar/black margins)
   * and propose an initial normalized crop rectangle { x, y, w, h, autoDetected }.
   */
  function detectInitialCrop(img) {
    const fallback = { x: 0, y: 0, w: 1, h: 1, autoDetected: false };
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) return fallback;

    const sampleMax = 200;
    const scale = Math.min(1, sampleMax / Math.max(srcW, srcH));
    const w = Math.max(24, Math.round(srcW * scale));
    const h = Math.max(24, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return fallback;
    ctx.drawImage(img, 0, 0, w, h);

    let data;
    try {
      data = ctx.getImageData(0, 0, w, h).data;
    } catch (_) {
      return fallback;
    }

    const isUniformLine = (coords) => {
      const count = coords.length;
      if (count === 0) return false;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumL = 0;
      let sumL2 = 0;
      for (let i = 0; i < count; i++) {
        const idx = coords[i];
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        sumR += r;
        sumG += g;
        sumB += b;
        sumL += lum;
        sumL2 += lum * lum;
      }
      const meanL = sumL / count;
      const variance = Math.max(0, sumL2 / count - meanL * meanL);
      const std = Math.sqrt(variance);
      // Either very dark letterbox bar or nearly flat single-color border
      const darkBar = meanL < 24 && std < 14;
      const flatBar = std < 6;
      return darkBar || flatBar;
    };

    const maxTrimX = Math.floor(w * 0.35);
    const maxTrimY = Math.floor(h * 0.35);

    let top = 0;
    while (top < maxTrimY) {
      const row = [];
      for (let x = 0; x < w; x += 2) {
        row.push((top * w + x) * 4);
      }
      if (!isUniformLine(row)) break;
      top++;
    }

    let bottom = h - 1;
    while (bottom > h - 1 - maxTrimY && bottom > top + 10) {
      const row = [];
      for (let x = 0; x < w; x += 2) {
        row.push((bottom * w + x) * 4);
      }
      if (!isUniformLine(row)) break;
      bottom--;
    }

    let left = 0;
    while (left < maxTrimX) {
      const col = [];
      for (let y = top; y <= bottom; y += 2) {
        col.push((y * w + left) * 4);
      }
      if (!isUniformLine(col)) break;
      left++;
    }

    let right = w - 1;
    while (right > w - 1 - maxTrimX && right > left + 10) {
      const col = [];
      for (let y = top; y <= bottom; y += 2) {
        col.push((y * w + right) * 4);
      }
      if (!isUniformLine(col)) break;
      right--;
    }

    const cropW = (right - left + 1) / w;
    const cropH = (bottom - top + 1) / h;

    if (cropW < 0.35 || cropH < 0.35) {
      return fallback;
    }

    const trimmedEnough = left / w > 0.02 || (w - 1 - right) / w > 0.02 || top / h > 0.02 || (h - 1 - bottom) / h > 0.02;
    if (!trimmedEnough) {
      return fallback;
    }

    return {
      x: Math.max(0, left / w),
      y: Math.max(0, top / h),
      w: Math.min(1, cropW),
      h: Math.min(1, cropH),
      autoDetected: true
    };
  }

  function renderScaledJpeg(sourceCanvas, maxWidth, quality) {
    const srcW = sourceCanvas.width;
    const srcH = sourceCanvas.height;
    const ratio = srcW > maxWidth ? maxWidth / srcW : 1;
    const outW = Math.max(1, Math.round(srcW * ratio));
    const outH = Math.max(1, Math.round(srcH * ratio));

    if (ratio === 1) {
      return {
        dataUrl: sourceCanvas.toDataURL('image/jpeg', quality),
        width: outW,
        height: outH
      };
    }

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceCanvas, 0, 0, outW, outH);

    return {
      dataUrl: canvas.toDataURL('image/jpeg', quality),
      width: outW,
      height: outH
    };
  }

  function cropAndCompress(img, cropRect, maxWidth, quality) {
    const targetMaxWidth = maxWidth || 1000;
    const targetQuality = typeof quality === 'number' ? quality : 0.82;

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;

    const sx = Math.max(0, Math.round(cropRect.x * srcW));
    const sy = Math.max(0, Math.round(cropRect.y * srcH));
    const sw = Math.max(1, Math.min(srcW - sx, Math.round(cropRect.w * srcW)));
    const sh = Math.max(1, Math.min(srcH - sy, Math.round(cropRect.h * srcH)));

    const ratio = sw > targetMaxWidth ? targetMaxWidth / sw : 1;
    const outW = Math.max(1, Math.round(sw * ratio));
    const outH = Math.max(1, Math.round(sh * ratio));

    const mainCanvas = document.createElement('canvas');
    mainCanvas.width = outW;
    mainCanvas.height = outH;
    const ctx = mainCanvas.getContext('2d');
    ctx.fillStyle = '#0e1114';
    ctx.fillRect(0, 0, outW, outH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

    const imageDataUrl = mainCanvas.toDataURL('image/jpeg', targetQuality);
    const thumb = renderScaledJpeg(mainCanvas, 320, 0.72);

    return {
      imageDataUrl,
      thumbDataUrl: thumb.dataUrl,
      width: outW,
      height: outH
    };
  }

  async function createThumbnailFromDataUrl(dataUrl, maxWidth) {
    const img = await loadImageFromDataUrl(dataUrl);
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const ratio = srcW > (maxWidth || 320) ? (maxWidth || 320) / srcW : 1;
    const outW = Math.max(1, Math.round(srcW * ratio));
    const outH = Math.max(1, Math.round(srcH * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, outW, outH);
    return {
      thumbDataUrl: canvas.toDataURL('image/jpeg', 0.72),
      width: srcW,
      height: srcH
    };
  }

  App.ImageUtils = {
    loadImageFromFile,
    loadImageFromDataUrl,
    detectInitialCrop,
    cropAndCompress,
    createThumbnailFromDataUrl
  };
})(window);
