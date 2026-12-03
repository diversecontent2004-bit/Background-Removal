import React, { useEffect, useRef, useState } from 'react';
import { Download, Eraser, Hand, Paintbrush, RotateCcw, X } from 'lucide-react';
import type { ExtractedSpriteAsset } from '../utils/canvasExport';

export type BackdropMode = 'checker-light' | 'checker-dark' | 'white' | 'obsidian';
type BrushMode = 'view' | 'erase' | 'restore';

interface SpriteInspectorModalProps {
  sprite: ExtractedSpriteAsset;
  processedRgba: Uint8ClampedArray;
  imageWidth: number;
  backdrop: BackdropMode;
  onBackdropChange: (mode: BackdropMode) => void;
  onRename: (id: number, nextName: string) => void;
  onDownload: (sprite: ExtractedSpriteAsset) => void;
  onPaintMask: (globalX: number, globalY: number, radius: number, value: -1 | 1) => void;
  onClearSpriteMask: (sprite: ExtractedSpriteAsset) => void;
  onClose: () => void;
}

const BACKDROP_CLASS_MAP: Record<BackdropMode, string> = {
  'checker-light': 'bg-checker-light',
  'checker-dark': 'bg-checker-dark',
  white: 'bg-white',
  obsidian: 'bg-[#141517]',
};

export const SpriteInspectorModal: React.FC<SpriteInspectorModalProps> = ({
  sprite,
  processedRgba,
  imageWidth,
  backdrop,
  onBackdropChange,
  onRename,
  onDownload,
  onPaintMask,
  onClearSpriteMask,
  onClose,
}) => {
  const [brushMode, setBrushMode] = useState<BrushMode>('view');
  const [brushSize, setBrushSize] = useState(12);
  const [zoom, setZoom] = useState<1 | 1.5 | 2>(1);
  const [isPainting, setIsPainting] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { x, y, width, height } = sprite.box;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cropped = new Uint8ClampedArray(width * height * 4);
    for (let row = 0; row < height; row++) {
      const srcOffset = ((y + row) * imageWidth + x) * 4;
      const dstOffset = row * width * 4;
      cropped.set(processedRgba.subarray(srcOffset, srcOffset + width * 4), dstOffset);
    }
    ctx.putImageData(new ImageData(cropped, width, height), 0, 0);
  }, [sprite.box, processedRgba, imageWidth]);

  const applyPointerPaint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (brushMode === 'view') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const localX = ((e.clientX - rect.left) / rect.width) * sprite.box.width;
    const localY = ((e.clientY - rect.top) / rect.height) * sprite.box.height;
    const globalX = Math.round(sprite.box.x + localX);
    const globalY = Math.round(sprite.box.y + localY);
    onPaintMask(globalX, globalY, brushSize, brushMode === 'erase' ? -1 : 1);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="inspector-modal-title"
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-[#E5E5E0] rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#ECECE7]">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <label htmlFor="sprite-name-input" className="sr-only">
              اسم ملف الصورة
            </label>
            <input
              id="sprite-name-input"
              type="text"
              value={sprite.name}
              onChange={(e) => onRename(sprite.id, e.target.value)}
              className="text-base font-semibold text-[#171715] bg-[#FAF9F6] border border-[#E2E2DC] rounded-lg px-3 py-1.5 focus:outline-none focus:border-[#0F766E] max-w-[260px]"
            />
            <h2 id="inspector-modal-title" className="sr-only">
              معاينة وتعديل {sprite.name}
            </h2>
            <span className="text-xs font-mono-tabular text-[#6B6B63] whitespace-nowrap" dir="ltr">
              {sprite.box.width} × {sprite.box.height} px
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onDownload(sprite)}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>تحميل PNG</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق نافذة المعاينة"
              className="w-9 h-9 rounded-lg border border-[#E2E2DC] hover:bg-[#F5F5F1] text-[#3B3B36] flex items-center justify-center transition-colors shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Toolbar: Touch-up Brush + Zoom + Backdrop */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-[#FAF9F6] border-b border-[#ECECE7]">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-[#EDEDEA] rounded-lg" role="group" aria-label="أدوات الرتوش اليدوية">
              <button
                type="button"
                onClick={() => setBrushMode('view')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  brushMode === 'view' ? 'bg-white text-[#171715] shadow-xs' : 'text-[#5A5A53] hover:text-[#171715]'
                }`}
              >
                <Hand className="w-3.5 h-3.5" aria-hidden="true" />
                <span>تصفح</span>
              </button>
              <button
                type="button"
                onClick={() => setBrushMode('erase')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  brushMode === 'erase' ? 'bg-white text-[#171715] shadow-xs' : 'text-[#5A5A53] hover:text-[#171715]'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
                <span>ممحاة</span>
              </button>
              <button
                type="button"
                onClick={() => setBrushMode('restore')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  brushMode === 'restore' ? 'bg-white text-[#171715] shadow-xs' : 'text-[#5A5A53] hover:text-[#171715]'
                }`}
              >
                <Paintbrush className="w-3.5 h-3.5" aria-hidden="true" />
                <span>استعادة</span>
              </button>
            </div>

            {brushMode !== 'view' && (
              <div className="flex items-center gap-2 px-2">
                <label htmlFor="brush-size-range" className="text-xs text-[#5A5A53] whitespace-nowrap">
                  حجم الفرشاة
                </label>
                <input
                  id="brush-size-range"
                  type="range"
                  min={4}
                  max={36}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  className="studio-slider w-24"
                />
                <span className="text-xs font-mono-tabular text-[#5A5A53] w-8">{brushSize}px</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => onClearSpriteMask(sprite)}
              title="مسح التعديلات اليدوية لهذا العنصر"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E2DC] bg-white hover:bg-[#F5F5F1] text-xs font-medium text-[#3B3B36] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>مسح الرتوش</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {/* Zoom */}
            <div className="flex items-center gap-1 p-1 bg-[#EDEDEA] rounded-lg" role="group" aria-label="مستوى التكبير">
              {([1, 1.5, 2] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setZoom(level)}
                  className={`px-2 py-1 rounded-md text-xs font-mono-tabular transition-colors ${
                    zoom === level ? 'bg-white text-[#171715] shadow-xs' : 'text-[#5A5A53] hover:text-[#171715]'
                  }`}
                >
                  {Math.round(level * 100)}%
                </button>
              ))}
            </div>

            {/* Backdrop switcher */}
            <div className="flex items-center gap-1 p-1 bg-[#EDEDEA] rounded-lg" role="group" aria-label="خلفية المعاينة">
              {(
                [
                  { id: 'checker-light', label: 'شفاف' },
                  { id: 'checker-dark', label: 'داكن' },
                  { id: 'white', label: 'أبيض' },
                  { id: 'obsidian', label: 'أسود' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onBackdropChange(item.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    backdrop === item.id ? 'bg-white text-[#171715] shadow-xs' : 'text-[#5A5A53] hover:text-[#171715]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Canvas viewport */}
        <div
          className={`flex-1 overflow-auto p-6 flex items-center justify-center min-h-[340px] ${BACKDROP_CLASS_MAP[backdrop]}`}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={(e) => {
              if (brushMode === 'view') return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setIsPainting(true);
              applyPointerPaint(e);
            }}
            onPointerMove={(e) => {
              if (isPainting) applyPointerPaint(e);
            }}
            onPointerUp={(e) => {
              if (isPainting) {
                setIsPainting(false);
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            }}
            className={`max-w-full h-auto block transition-transform duration-150 ${
              brushMode === 'view' ? 'cursor-default' : 'cursor-crosshair'
            }`}
            style={{
              width: `${Math.min(540, sprite.box.width) * zoom}px`,
              imageRendering: zoom >= 2 ? 'pixelated' : 'auto',
            }}
            data-testid="inspector-canvas"
          />
        </div>
      </div>
    </div>
  );
};
