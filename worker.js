/* =========================================================
   İmza Doğrulama - Web Worker
   Ağır matris karşılaştırma işlemlerini UI thread'i
   kilitlemeden gerçekleştirir.
   ========================================================= */

self.onmessage = function (e) {
  const { ref, touches, threshold } = e.data;
  try {
    const results = [];
    const totalSigs = touches.length;

    for (let i = 0; i < totalSigs; i++) {
      const result = analyzeOne(ref.data, touches[i].data, i, totalSigs, threshold);
      results.push(result);
      self.postMessage({
        type: 'progress',
        percent: Math.round(((i + 1) / totalSigs) * 100),
        text: `İmza ${i + 1} / ${totalSigs} analiz edildi — En iyi: %${result.score.toFixed(1)}`,
      });
    }

    self.postMessage({ type: 'done', results });
  } catch (err) {
    self.postMessage({ type: 'error', message: err.message });
  }
};

/* --- Tek bir dokunmatik imzayı kapsamlı tarama --- */
function analyzeOne(ref, touch, sigIdx, totalSigs, threshold) {
  const S = 80;
  const SCALES = 41;      // %80..%120
  const ANGLES = 61;      // -30..+30
  const SHIFTS = 25;      // -12..+12
  const totalPoses = SCALES * ANGLES * SHIFTS * SHIFTS; // 41*61*625 = 1.563.125

  let bestScore = -1;
  let best = { scale: 100, angle: 0, dx: 0, dy: 0 };

  // Ön hesaplama: her ölçek için döndürme tablosu
  // Performans için ölçek+rotasyonu tek geçişte uygulayacağız.

  let poseCount = 0;
  let lastReport = 0;

  for (let si = 0; si < SCALES; si++) {
    const scale = 80 + si; // 80..120
    for (let ai = 0; ai < ANGLES; ai++) {
      const angle = -30 + ai; // -30..+30

      // Ölçek + döndürme uygulanmış "temel matris" oluştur
      const rotated = rotateScale(touch, S, scale, angle);

      // Kaydırma taraması
      for (let dy = -12; dy <= 12; dy++) {
        for (let dx = -12; dx <= 12; dx++) {
          const score = overlapScore(ref, rotated, S, dx, dy);
          poseCount++;
          if (score > bestScore) {
            bestScore = score;
            best = { scale, angle, dx, dy };
          }
        }
      }

      // İlerleme raporu (her 100 pozda bir)
      if (poseCount - lastReport > 50000) {
        lastReport = poseCount;
        const percent = Math.round((poseCount / totalPoses) * 100);
        self.postMessage({
          type: 'progress',
          percent: Math.round(((sigIdx + percent / 100) / totalSigs) * 100),
          text: `İmza ${sigIdx + 1}/${totalSigs} · Ölçek %${scale} · Açı ${angle}° · Poz ${poseCount.toLocaleString('tr-TR')} / ${totalPoses.toLocaleString('tr-TR')}`,
        });
      }
    }
  }

  return {
    score: Math.max(0, bestScore * 100),
    scale: best.scale,
    angle: best.angle,
    dx: best.dx,
    dy: best.dy,
  };
}

/* --- Ölçek + döndürme uygulanmış matris --- */
function rotateScale(src, S, scalePercent, angleDeg) {
  const out = new Float32Array(S * S);
  const scale = scalePercent / 100;
  const rad = angleDeg * Math.PI / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const cx = S / 2, cy = S / 2;

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const tx = x - cx;
      const ty = y - cy;
      // Ters dönüşüm: döndürme + ölçek
      const sx = (tx * cos + ty * sin) / scale + cx;
      const sy = (-tx * sin + ty * cos) / scale + cy;
      let v = 0;
      if (sx >= 0 && sx < S - 1 && sy >= 0 && sy < S - 1) {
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

/* --- Örtüşme skoru (kaydırma uygulanmış) ---
   Benzerlik = 2*|A ∩ B| / (|A| + |B|)  (Dice katsayısı)
   A = referans, B = dönüştürülmüş dokunmatik imza
*/
function overlapScore(ref, rotated, S, dx, dy) {
  let inter = 0;
  let sumA = 0;
  let sumB = 0;

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const a = ref[y * S + x];
      const bx = x - dx;
      const by = y - dy;
      let b = 0;
      if (bx >= 0 && bx < S && by >= 0 && by < S) {
        b = rotated[by * S + bx];
      }
      inter += a * b;
      sumA += a;
      sumB += b;
    }
  }

  if (sumA + sumB === 0) return 0;
  return (2 * inter) / (sumA + sumB);
}