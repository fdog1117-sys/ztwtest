import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { detectFacesInImage, ensureModelsLoaded, loadImageElement } from './engine/faceEngine';
import { ZUOTIWANG_IMAGE_URL } from './engine/zuotiwangReference';
import { FaceMatchResult } from './types';

export default function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [ready, setReady] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);

  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [faces, setFaces] = useState<FaceMatchResult[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [analyzing, setAnalyzing] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    ensureModelsLoaded()
      .then(() => setReady(true))
      .catch(() => setModelError('模型加载失败，请刷新重试'));
  }, []);

  const analyzeSrc = useCallback(async (src: string) => {
    setImageSrc(src);
    setLoadedImg(null);
    setFaces([]);
    setSelectedIndex(0);
    setStatusError(null);
    setAnalyzing(true);
    try {
      await ensureModelsLoaded();
      setReady(true);
      const img = await loadImageElement(src);
      setLoadedImg(img);
      const detected = await detectFacesInImage(img);
      if (detected.length === 0) {
        setStatusError('未检测到清晰正脸，请更换照片');
      } else {
        setFaces(detected);
      }
    } catch {
      setStatusError('图片检测失败，请更换照片重试');
    } finally {
      setAnalyzing(false);
    }
  }, []);

  const handleFile = useCallback(
    (file: File | undefined | null) => {
      if (!file || !file.type.startsWith('image/')) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          analyzeSrc(reader.result);
        }
      };
      reader.readAsDataURL(file);
    },
    [analyzeSrc]
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          handleFile(item.getAsFile());
          break;
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleFile]);

  // Draw uploaded image and clickable multi-face boxes when >1 face is found
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !loadedImg || !imageSrc) return;

    const w = loadedImg.naturalWidth || loadedImg.width;
    const h = loadedImg.naturalHeight || loadedImg.height;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(loadedImg, 0, 0, w, h);

    if (faces.length > 1) {
      const ls = Math.max(1.5, Math.min(w, h) / 320);
      faces.forEach((f, idx) => {
        const active = idx === selectedIndex;
        ctx.save();
        ctx.strokeStyle = active ? '#d93829' : 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = (active ? 3 : 2) * ls;
        ctx.setLineDash(active ? [] : [6 * ls, 5 * ls]);
        ctx.strokeRect(f.box.x, f.box.y, f.box.width, f.box.height);
        ctx.restore();
      });
    }
  }, [imageSrc, loadedImg, faces, selectedIndex]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (faces.length <= 1 || !canvasRef.current || !loadedImg) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const w = loadedImg.naturalWidth || loadedImg.width;
    const h = loadedImg.naturalHeight || loadedImg.height;
    const cx = ((e.clientX - rect.left) / rect.width) * w;
    const cy = ((e.clientY - rect.top) / rect.height) * h;
    const hit = faces.findIndex(
      (f) => cx >= f.box.x && cx <= f.box.x + f.box.width && cy >= f.box.y && cy <= f.box.y + f.box.height
    );
    if (hit !== -1) setSelectedIndex(hit);
  };

  const activeFace = faces[selectedIndex] ?? null;

  return (
    <main className="page">
      <header className="title-bar">
        <h1>做题王面相判别器</h1>
        {!ready && !modelError && (
          <span className="loading-badge">
            <Loader2 size={13} className="spin" />
            模型加载中
          </span>
        )}
        {modelError && <span className="error-badge">{modelError}</span>}
      </header>

      <section className="stage">
        {/* Left: Upload slot */}
        <div className="card">
          <div
            className={`media-box upload-box ${dragging ? 'dragging' : ''} ${imageSrc ? 'has-image' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFile(e.dataTransfer.files?.[0]);
            }}
            onClick={() => {
              if (!imageSrc) fileInputRef.current?.click();
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                handleFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            {imageSrc ? (
              <>
                <canvas
                  ref={canvasRef}
                  className={`preview-canvas ${faces.length > 1 ? 'clickable' : ''}`}
                  onClick={handleCanvasClick}
                />
                {analyzing && (
                  <div className="overlay">
                    <Loader2 size={24} className="spin" />
                  </div>
                )}
              </>
            ) : (
              <div className="upload-empty">
                <Upload size={28} />
                <span>点击或拖拽上传照片</span>
              </div>
            )}
          </div>

          <div className="card-foot">
            {imageSrc ? (
              <button
                type="button"
                className="replace-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                更换照片
              </button>
            ) : (
              <span className="slot-label">待测照片</span>
            )}
          </div>
        </div>

        {/* Right: User's 做题王 reference sketch */}
        <div className="card">
          <div className="media-box ref-box">
            <img src={ZUOTIWANG_IMAGE_URL} alt="做题王" className="ref-img" />
          </div>
          <div className="card-foot">
            <span className="slot-label">做题王</span>
          </div>
        </div>
      </section>

      {statusError && <p className="hint-error">{statusError}</p>}

      {activeFace && !analyzing && (
        <section className="result-card" aria-live="polite">
          <div className="result-row">
            <span className="result-label">相似度</span>
            <strong className="result-value">
              {activeFace.similarity >= 99.95 ? '100%' : `${activeFace.similarity.toFixed(1)}%`}
            </strong>
          </div>
          <div className="meter-track">
            <div
              className="meter-fill"
              style={{ width: `${Math.max(2, Math.min(100, activeFace.similarity))}%` }}
            />
          </div>
        </section>
      )}
    </main>
  );
}
