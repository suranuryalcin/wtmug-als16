/* =========================================================
   İmza Doğrulama PWA - Ana Uygulama Mantığı
   Tüm işlemler istemci tarafında (client-side) yapılır.
   ========================================================= */

const APP = {
  signatureCount: 3,
  threshold: 85,
  docImageData: null,       // { canvas: HTMLCanvasElement }  -> temizlenmiş, kırpılmış siyah-beyaz evrak imzası
  touchSignatures: [],      // her biri: HTMLCanvasElement (imza çizilmiş 600x600)
  currentSigIndex: 0,
  eraserSize: 20,
};

/* -------- PWA Kayıt -------- */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

/* -------- Aşama Geçiş Yardımcısı -------- */
function showStage(n) {
  for (let i = 1; i <= 4; i++) {
    document.getElementById('stage' + i).classList.toggle('hidden', i !== n);
  }
  document.getElementById('stepIndicator').textContent = n + ' / 4';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* =========================================================
   AŞAMA 1
   ========================================================= */
document.querySelectorAll('#signatureCountGroup button').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#signatureCountGroup button').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    APP.signatureCount = parseInt(btn.dataset.val, 10);
  });
});
document.getElementById('thresholdRange').addEventListener('input', e => {
  APP.threshold = parseInt(e.target.value, 10);
  document.getElementById('thresholdVal').textContent = '%' + APP.threshold;
});
document.getElementById('toStage2').addEventListener('click', () => {
  initDocStage();
  showStage(2);
});

/* =========================================================
   AŞAMA 2: Evrak İmzası Yükleme + Temizleme
   ========================================================= */
const docCanvas = document.getElementById('docCanvas');
const docCtx = docCanvas.getContext('2d');

let docOriginalImage = null;   // ham yüklenen görsel
let docBWData = null;          // temizlenmiş siyah-beyaz ImageData
let undoStack = [];            // geri alma yığını (en fazla 20)
let isErasing = false;
let lastErasePos = null;

function initDocStage() {
  docOriginalImage = null;
  docBWData = null;
  undoStack = [];
  document.getElementById('editTools').classList.add('hidden');
  document.getElementById('toStage3').disabled = true;
  docCtx.clearRect(0, 0, docCanvas.width, docCanvas.height);
}

document.getElementById('btnCamera').addEventListener('click', () => {
  document.getElementById('cameraInput').click();
});
document.getElementById('btnGallery').addEventListener('click', () => {
  document.getElementById('fileInput').click();
});

['fileInput', 'cameraInput'].forEach(id => {
  document.getElementById(id).addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      docOriginalImage = img;
      applyThreshold();
      document.getElementById('editTools').classList.remove('hidden');
      document.getElementById('toStage3').disabled = false;
    };
    img.src = URL.createObjectURL(file);
  });
});

/* Siyah-beyaz eşik uygula ve canvas'a çiz */
function applyThreshold() {
  if (!docOriginalImage) return;

  // Görseli kare canvas'a "contain" mantığıyla yerleştir
  const size = docCanvas.width;
  const off = document.createElement('canvas');
  off.width = size; off.height = size;
  const octx = off.getContext('2d');

  const iw = docOriginalImage.width, ih = docOriginalImage.height;
  const scale = Math.min(size / iw, size / ih);
  const dw = iw * scale, dh = ih * scale;
  octx.drawImage(docOriginalImage, (size - dw) / 2, (size - dh) / 2, dw, dh);

  const imgData = octx.getImageData(0, 0, size, size);
  const data = imgData.data;
  const th = parseInt(document.getElementById('bwRange').value, 10);

  // Gri ton + eşik
  for (let i = 0; i < data.length; i += 4) {
    const gray = 0.299 * data[i] + 0.587 * data[i+1] + 0.114 * data[i+2];
    const v = gray < th ? 0 : 255;
    data[i] = data[i+1] = data[i+2] = v;
    data[i+3] = 255;
  }
  docCtx.putImageData(imgData, 0, 0);
  docBWData = imgData;
}

document.getElementById('bwRange').addEventListener('input', e => {
  document.getElementById('bwVal').textContent = e.target.value;
  applyThreshold();
});
document.getElementById('eraserRange').addEventListener('input', e => {
  APP.eraserSize = parseInt(e.target.value, 10);
  document.getElementById('eraserVal').textContent = APP.eraserSize;
});

/* --- Silgi: geri alma destekli --- */
function pushUndo() {
  if (!docBWData) return;
  undoStack.push(docCtx.getImageData(0, 0, docCanvas.width, docCanvas.height));
  if (undoStack.length > 20) undoStack.shift(); // en az 20 adım
}

document.getElementById('btnUndo').addEventListener('click', () => {
  if (!undoStack.length) return;
  const prev = undoStack.pop();
  docCtx.putImageData(prev, 0, 0);
  docBWData = prev;
});
document.getElementById('btnReset').addEventListener('click', () => {
  undoStack = [];
  applyThreshold();
});

function getCanvasPos(evt) {
  const rect = docCanvas.getBoundingClientRect();
  const t = evt.touches ? evt.touches[0] : evt;
  const x = (t.clientX - rect.left) * (docCanvas.width / rect.width);
  const y = (t.clientY - rect.top) * (docCanvas.height / rect.height);
  return { x, y };
}

function eraseAt(pos) {
  const r = APP.eraserSize;
  docCtx.fillStyle = '#ffffff';
  docCtx.beginPath();
  docCtx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
  docCtx.fill();
}

docCanvas.addEventListener('pointerdown', e => {
  if (!docBWData) return;
  pushUndo();
  isErasing = true;
  lastErasePos = getCanvasPos(e);
  eraseAt(lastErasePos);
});
docCanvas.addEventListener('pointermove', e => {
  if (!isErasing) return;
  e.preventDefault();
  const p = getCanvasPos(e);
  // çizgi boyunca silme
  const steps = Math.max(1, Math.ceil(Math.hypot(p.x - lastErasePos.x, p.y - lastErasePos.y) / (APP.eraserSize / 2)));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    eraseAt({ x: lastErasePos.x + (p.x - lastErasePos.x) * t,
              y: lastErasePos.y + (p.y - lastErasePos.y) * t });
  }
  lastErasePos = p;
});
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev =>
  docCanvas.addEventListener(ev, () => { isErasing = false; })
);
docCanvas.addEventListener('touchmove', e => { if (isErasing) e.preventDefault(); }, { passive: false });

/* Aşama 2 -> 3 */
document.getElementById('toStage1').addEventListener('click', () => showStage(1));
document.getElementById('toStage3').addEventListener('click', () => {
  if (!docBWData) return;
  // Kırpılmış temiz evrak imzasını sakla (canvas referansı)
  APP.docImageData = { canvas: docCanvas };
  APP.touchSignatures = [];
  APP.currentSigIndex = 0;
  setupSignStage();
  showStage(3);
});

/* =========================================================
   AŞAMA 3: Ardışık Dokunmatik İmza
   ========================================================= */
const signCanvas = document.getElementById('signCanvas');
const signCtx = signCanvas.getContext('2d');
let drawing = false;
let lastPt = null;
let hasDrawn = false;

function setupSignStage() {
  updateSigProgress();
  clearSignCanvas();
}

function clearSignCanvas() {
  signCtx.fillStyle = '#ffffff';
  signCtx.fillRect(0, 0, signCanvas.width, signCanvas.height);
  signCtx.strokeStyle = '#000';
  signCtx.lineWidth = 4;
  signCtx.lineCap = 'round';
  signCtx.lineJoin = 'round';
  hasDrawn = false;
}

function updateSigProgress() {
  document.getElementById('sigProgress').textContent =
    (APP.currentSigIndex + 1) + ' / ' + APP.signatureCount;
  const nextBtn = document.getElementById('btnNextSig');
  nextBtn.textContent = (APP.currentSigIndex + 1 === APP.signatureCount)
    ? 'Analize Geç' : 'Sonraki İmza';
}

function getSignPos(evt) {
  const rect = signCanvas.getBoundingClientRect();
  const t = evt.touches ? evt.touches[0] : evt;
  return {
    x: (t.clientX - rect.left) * (signCanvas.width / rect.width),
    y: (t.clientY - rect.top) * (signCanvas.height / rect.height),
  };
}

signCanvas.addEventListener('pointerdown', e => {
  drawing = true; hasDrawn = true;
  lastPt = getSignPos(e);
  signCtx.beginPath();
  signCtx.moveTo(lastPt.x, lastPt.y);
});
signCanvas.addEventListener('pointermove', e => {
  if (!drawing) return;
  e.preventDefault();
  const p = getSignPos(e);
  signCtx.lineTo(p.x, p.y);
  signCtx.stroke();
  lastPt = p;
});
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev =>
  signCanvas.addEventListener(ev, () => { drawing = false; })
);
signCanvas.addEventListener('touchmove', e => {
  if (drawing) e.preventDefault();
}, { passive: false });

document.getElementById('btnClearSig').addEventListener('click', clearSignCanvas);

document.getElementById('btnNextSig').addEventListener('click', () => {
  if (!hasDrawn) {
    alert('Lütfen önce imzanızı atın.');
    return;
  }
  // Bu imzayı sakla
  const snapshot = document.createElement('canvas');
  snapshot.width = signCanvas.width;
  snapshot.height = signCanvas.height;
  snapshot.getContext('2d').drawImage(signCanvas, 0, 0);
  APP.touchSignatures.push(snapshot);

  APP.currentSigIndex++;
  if (APP.currentSigIndex >= APP.signatureCount) {
    startAnalysis();
    showStage(4);
  } else {
    clearSignCanvas();
    updateSigProgress();
  }
});

/* =========================================================
   AŞAMA 4: Analiz (Web Worker)
   ========================================================= */
let worker = null;

function startAnalysis() {
  // Referans evrak imzası -> kırp + 80x80 + blur
  const refMatrix = prepareReference(APP.docImageData.canvas);

  // Her dokunmatik imza -> kırp + 80x80 + blur
  const touchMatrices = APP.touchSignatures.map(c => prepareSignature(c));

  // Worker başlat
  if (worker) worker.terminate();
  worker = new Worker('worker.js');
  worker.onmessage = (ev) => handleWorkerMessage(ev.data);
  worker.onerror = (err) => {
    console.error('Worker hatası:', err);
    alert('Analiz sırasında hata oluştu. Konsolu kontrol edin.');
  };

  document.getElementById('progressBar').style.width = '0%';
  document.getElementById('progressText').textContent = 'Hazırlanıyor…';
  document.getElementById('resultWrap').classList.add('hidden');
  document.getElementById('progressWrap').classList.remove('hidden');

  worker.postMessage({
    ref: refMatrix,
    touches: touchMatrices,
    threshold: APP.threshold,
  });
}

/* --- Yardımcı: canvas -> kırpılmış 80x80 normalize matris --- */
function prepareReference(canvas) {
  // Evrak: koyu pikseller = imza, açık = arka plan (temizlenmiş)
  return canvasToMatrix(canvas, /*invert=*/false, /*isTouch=*/false);
}
function prepareSignature(canvas) {
  // Dokunmatik imza: beyaz arka plan, siyah çizgi
  return canvasToMatrix(canvas, /*invert=*/false, /*isTouch=*/true);
}

function canvasToMatrix(canvas, invert, isTouch) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext('2d');
  const img = ctx.getImageData(0, 0, w, h).data;

  // Siyah pikselleri "mürekkep" olarak belirle
  let minX = w, minY = h, maxX = -1, maxY = -1;
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const gray = (img[i] + img[i+1] + img[i+2]) / 3;
      const isInk = gray < 128; // siyah
      ink[y * w + x] = isInk ? 1 : 0;
      if (isInk) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // Hiç mürekkep yoksa boş matris
  if (maxX < 0) {
    return { data: new Float32Array(80 * 80), valid: false };
  }

  const pad = 4;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(w - 1, maxX + pad);
  maxY = Math.min(h - 1, maxY + pad);

  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const S = 80;
  const scale = Math.min(S / cw, S / ch);
  const dw = cw * scale, dh = ch * scale;
  const offX = (S - dw) / 2, offY = (S - dh) / 2;

  const matrix = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      // Ters haritalama: 80x80 uzayından kaynak bölgeye
      const sx = (x - offX) / scale + minX;
      const sy = (y - offY) / scale + minY;
      if (sx < minX || sx > maxX || sy < minY || sy > maxY) {
        matrix[y * S + x] = 0;
      } else {
        // En yakın komşu
        const px = Math.round(sx), py = Math.round(sy);
        matrix[y * S + x] = ink[py * w + px] ? 1 : 0;
      }
    }
  }

  // Gaussian bulanıklaştırma (3x3 kernel)
  const blurred = gaussianBlur3(matrix, S);
  return { data: blurred, valid: true };
}

function gaussianBlur3(src, S) {
  // 3x3 Gaussian: [1 2 1; 2 4 2; 1 2 1] / 16
  const k = [1,2,1, 2,4,2, 1,2,1];
  const out = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let sum = 0, wsum = 0;
      let ki = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          const kv = k[ki++];
          if (nx >= 0 && nx < S && ny >= 0 && ny < S) {
            sum += src[ny * S + nx] * kv;
            wsum += kv;
          } else {
            wsum += kv; // dışarı = 0 katkı
          }
        }
      }
      out[y * S + x] = sum / wsum;
    }
  }
  return out;
}

/* --- Worker'dan gelen mesajlar --- */
function handleWorkerMessage(msg) {
  if (msg.type === 'progress') {
    document.getElementById('progressBar').style.width = msg.percent + '%';
    document.getElementById('progressText').textContent = msg.text;
  } else if (msg.type === 'done') {
    document.getElementById('progressBar').style.width = '100%';
    document.getElementById('progressText').textContent = 'Tamamlandı.';
    setTimeout(() => renderResults(msg.results), 250);
  } else if (msg.type === 'error') {
    alert('Analiz hatası: ' + msg.message);
  }
}

/* --- Sonuçları göster --- */
function renderResults(results) {
  // results: [{ score, scale, angle, dx, dy, matched }, ...]
  const maxScore = Math.max(...results.map(r => r.score));
  const ok = maxScore >= APP.threshold;

  const verdict = document.getElementById('verdict');
  verdict.className = 'verdict ' + (ok ? 'ok' : 'fail');
  verdict.textContent = ok
    ? 'İMZA SAHİBİ DOĞRULANDI. (%' + maxScore.toFixed(1) + ')'
    : 'İMZA SAHİBİ DOĞRULANMADI. (%' + maxScore.toFixed(1) + ')';

  const list = document.getElementById('resultList');
  list.innerHTML = '';

  results.forEach((r, idx) => {
    const div = document.createElement('div');
    div.className = 'result-item';

    // Ön izleme: evrak + imza üst üste bindirilmiş dairesel görsel
    const prev = document.createElement('canvas');
    prev.width = 120; prev.height = 120;
    drawOverlayPreview(prev, idx, r);

    const meta = document.createElement('div');
    meta.className = 'result-meta';
    meta.innerHTML = `
      <div class="score ${r.score >= APP.threshold ? 'ok' : 'fail'}">
        İmza ${idx + 1}: %${r.score.toFixed(1)}
      </div>
      <div>Ölçek: <b>%${r.scale}</b> · Açı: <b>${r.angle}°</b></div>
      <div>Kaydırma: <b>X=${r.dx}px, Y=${r.dy}px</b></div>
      <div style="font-size:.75rem;color:#888">Eşik: %${APP.threshold}</div>
    `;

    div.appendChild(prev);
    div.appendChild(meta);
    list.appendChild(div);
  });

  document.getElementById('progressWrap').classList.add('hidden');
  document.getElementById('resultWrap').classList.remove('hidden');
}

/* En iyi hizalamada evrak + dokunmatik imzayı üst üste bindir */
function drawOverlayPreview(canvas, sigIndex, result) {
  const ctx = canvas.getContext('2d');
  const S = canvas.width;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, S, S);

  // Referans ve imza matrislerini yeniden hazırla
  const ref = prepareReference(APP.docImageData.canvas).data; // 80x80
  const touch = prepareSignature(APP.touchSignatures[sigIndex]).data; // 80x80

  // Best pose uygulanmış imza
  const transformed = transformMatrix(touch, 80, result.scale, result.angle, result.dx, result.dy);

  // Kırmızı kanal: evrak, yeşil: imza
  const cell = S / 80;
  const imgData = ctx.createImageData(S, S);
  for (let y = 0; y < 80; y++) {
    for (let x = 0; x < 80; x++) {
      const idx = y * 80 + x;
      const r = ref[idx];
      const t = transformed[idx];
      const R = Math.round((1 - r) * 255 + r * 30);          // evrak koyu -> koyu kırmızı tonu
      const G = Math.round((1 - t) * 255 + t * 30);
      const B = 60;
      // Her 80x80 hücresini doldur
      for (let dy = 0; dy < cell; dy++) {
        for (let dx = 0; dx < cell; dx++) {
          const px = Math.floor(x * cell + dx);
          const py = Math.floor(y * cell + dy);
          if (px >= S || py >= S) continue;
          const pi = (py * S + px) * 4;
          imgData.data[pi] = R;
          imgData.data[pi+1] = G;
          imgData.data[pi+2] = B;
          imgData.data[pi+3] = 255;
        }
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);

  // Dairesel maske
  ctx.globalCompositeOperation = 'destination-in';
  ctx.beginPath();
  ctx.arc(S/2, S/2, S/2, 0, Math.PI*2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}

/* Worker'daki ile aynı dönüşüm (öntanıtım için) */
function transformMatrix(src, S, scalePercent, angleDeg, dx, dy) {
  const out = new Float32Array(S * S);
  const scale = scalePercent / 100;
  const rad = angleDeg * Math.PI / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const cx = S / 2, cy = S / 2;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const tx = x - cx - dx;
      const ty = y - cy - dy;
      const sx = ( tx * cos + ty * sin) / scale + cx;
      const sy = (-tx * sin + ty * cos) / scale + cy;
      let v = 0;
      if (sx >= 0 && sx < S - 1 && sy >= 0 && sy < S - 1) {
        // Bilinear
        const x0 = Math.floor(sx), y0 = Math.floor(sy);
        const fx = sx - x0, fy = sy - y0;
        const v00 = src[y0*S+x0], v10 = src[y0*S+x0+1];
        const v01 = src[(y0+1)*S+x0], v11 = src[(y0+1)*S+x0+1];
        v = (v00*(1-fx)+v10*fx)*(1-fy) + (v01*(1-fx)+v11*fx)*fy;
      }
      out[y*S+x] = v;
    }
  }
  return out;
}

/* Yeniden başlat */
document.getElementById('btnRestart').addEventListener('click', () => {
  APP.touchSignatures = [];
  APP.currentSigIndex = 0;
  APP.docImageData = null;
  if (worker) { worker.terminate(); worker = null; }
  showStage(1);
});