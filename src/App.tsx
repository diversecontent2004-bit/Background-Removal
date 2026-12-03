import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Download,
  Expand,
  Grid2x2,
  Image as ImageIcon,
  Pipette,
  Upload,
} from 'lucide-react';
import {
  applyChromaKey,
  calculateTransparencyStats,
  type ChromaOptions,
  DEFAULT_CHROMA_OPTIONS,
  detectKeyColor,
} from './utils/chromaEngine';
import { type BoundingBox, extractObjects } from './utils/spriteExtractor';
import {
  canvasToPngBlob,
  canvasToPngBytes,
  createCanvasFromRgba,
  cropRgbaToCanvas,
  type ExtractedSpriteAsset,
  sanitizeFilename,
  triggerBlobDownload,
} from './utils/canvasExport';
import { buildZip } from './utils/zipBuilder';
import { ControlsSidebar } from './components/ControlsSidebar';
import { CompareSlider } from './components/CompareSlider';
import { type BackdropMode, SpriteInspectorModal } from './components/SpriteInspectorModal';

const DEFAULT_IMAGE_URL = '/assets/aistudio/92243e79-cec4-4199-80e3-f3540179904c_87d7a727.jpg';

const SAMPLE_RTL_NAMES = [
  'هاتف-قديم',
  'حاسوب-مكتبي',
  'مكتب-خشبي',
  'هاتف-ذكي',
  'مفكرة-مواعيد',
  'كومة-أوراق',
  'نبتة-زينة',
  'ملفات-مرضى',
  'كرسي-مكتب',
];

type ViewTab = 'items' | 'sheet' | 'compare';

interface LoadedImageState {
  url: string;
  width: number;
  height: number;
  sourceRgba: Uint8ClampedArray;
  isSample: boolean;
  fileNameBase: string;
}

const BACKDROP_CLASS_MAP: Record<BackdropMode, string> = {
  'checker-light': 'bg-checker-light',
  'checker-dark': 'bg-checker-dark',
  white: 'bg-white',
  obsidian: 'bg-[#141517]',
};

export default function App() {
  const [loadedImage, setLoadedImage] = useState<LoadedImageState | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [options, setOptions] = useState<ChromaOptions>(DEFAULT_CHROMA_OPTIONS);
  const [mergeGap, setMergeGap] = useState(6);
  const [padding, setPadding] = useState(8);
  const [manualMaskVersion, setManualMaskVersion] = useState(0);
  const manualMaskRef = useRef<Int8Array | null>(null);

  const [activeTab, setActiveTab] = useState<ViewTab>('items');
  const [backdrop, setBackdrop] = useState<BackdropMode>('checker-light');
  const [showBoxesOnSheet, setShowBoxesOnSheet] = useState(true);
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const [processedRgba, setProcessedRgba] = useState<Uint8ClampedArray | null>(null);
  const [sheetPreviewUrl, setSheetPreviewUrl] = useState<string | null>(null);
  const [boxes, setBoxes] = useState<BoundingBox[]>([]);
  const [sprites, setSprites] = useState<ExtractedSpriteAsset[]>([]);
  const [customNames, setCustomNames] = useState<Record<number, string>>({});
  const [selectedSpriteId, setSelectedSpriteId] = useState<number | null>(null);
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const uploadedUrlRef = useRef<string | null>(null);
  const processedCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadImageFromUrl = useCallback(
    (url: string, isSample: boolean, fileNameBase: string) => {
      setLoading(true);
      setErrorMessage(null);
      setSelectedSpriteId(null);
      setEyedropperActive(false);

      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const width = img.naturalWidth;
        const height = img.naturalHeight;
        if (!width || !height) {
          setErrorMessage('تعذّر قراءة أبعاد الصورة.');
          setLoading(false);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          setErrorMessage('تعذّر تهيئة محرك معالجة الصور في المتصفح.');
          setLoading(false);
          return;
        }
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, width, height);
        const detectedKey = detectKeyColor(imageData.data, width, height);

        manualMaskRef.current = new Int8Array(width * height);
        setManualMaskVersion(0);
        setCustomNames({});
        setOptions({
          ...DEFAULT_CHROMA_OPTIONS,
          keyColor: detectedKey,
        });
        setLoadedImage({
          url,
          width,
          height,
          sourceRgba: new Uint8ClampedArray(imageData.data),
          isSample,
          fileNameBase,
        });
        setLoading(false);
      };
      img.onerror = () => {
        setErrorMessage('تعذّر تحميل الصورة. يرجى المحاولة بصورة أخرى بصيغة PNG أو JPG.');
        setLoading(false);
      };
      img.src = url;
    },
    [],
  );

  // Load attached user sheet immediately on first render
  useEffect(() => {
    loadImageFromUrl(DEFAULT_IMAGE_URL, true, 'صور-مفرغة');
    return () => {
      if (uploadedUrlRef.current) {
        URL.revokeObjectURL(uploadedUrlRef.current);
      }
    };
  }, [loadImageFromUrl]);

  // Re-run chroma key + sprite extraction whenever image, controls, or manual mask change
  useEffect(() => {
    if (!loadedImage) return;

    let cancelled = false;
    const createdUrls: string[] = [];

    const timer = window.setTimeout(async () => {
      const { sourceRgba, width, height, isSample } = loadedImage;
      const keyed = applyChromaKey(sourceRgba, width, height, options, manualMaskRef.current);
      if (cancelled) return;

      const detectedBoxes = extractObjects(keyed, width, height, {
        alphaThreshold: 28,
        minArea: 220,
        mergeGap,
        padding,
        rowDirection: 'rtl',
      });

      const fullCanvas = createCanvasFromRgba(keyed, width, height);
      processedCanvasRef.current = fullCanvas;

      try {
        const sheetBlob = await canvasToPngBlob(fullCanvas);
        if (cancelled) return;
        const nextSheetUrl = URL.createObjectURL(sheetBlob);
        createdUrls.push(nextSheetUrl);

        const nextSprites: ExtractedSpriteAsset[] = await Promise.all(
          detectedBoxes.map(async (box, idx) => {
            const cropCanvas = cropRgbaToCanvas(fullCanvas, box);
            const blob = await canvasToPngBlob(cropCanvas);
            const previewUrl = URL.createObjectURL(blob);
            createdUrls.push(previewUrl);
            const defaultName =
              isSample && detectedBoxes.length === SAMPLE_RTL_NAMES.length
                ? SAMPLE_RTL_NAMES[idx]
                : `عنصر-${box.id}`;
            return {
              id: box.id,
              name: defaultName,
              box,
              previewUrl,
            };
          }),
        );

        if (cancelled) {
          createdUrls.forEach((u) => URL.revokeObjectURL(u));
          return;
        }

        setProcessedRgba(keyed);
        setBoxes(detectedBoxes);
        setSheetPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return nextSheetUrl;
        });
        setSprites((prev) => {
          prev.forEach((item) => URL.revokeObjectURL(item.previewUrl));
          return nextSprites;
        });
      } catch {
        if (!cancelled) {
          setErrorMessage('حدث خطأ أثناء إنشاء معاينة الصور المفرغة.');
        }
      }
    }, 35);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [loadedImage, options, mergeGap, padding, manualMaskVersion]);

  const spritesWithCustomNames = useMemo(
    () =>
      sprites.map((item) => ({
        ...item,
        name: customNames[item.id] ?? item.name,
      })),
    [sprites, customNames],
  );

  const selectedSprite = useMemo(
    () => spritesWithCustomNames.find((s) => s.id === selectedSpriteId) ?? null,
    [spritesWithCustomNames, selectedSpriteId],
  );

  const transparencyStats = useMemo(
    () => (processedRgba ? calculateTransparencyStats(processedRgba) : null),
    [processedRgba],
  );

  const hasManualEdits = useMemo(() => {
    if (manualMaskVersion === 0 || !manualMaskRef.current) return false;
    const mask = manualMaskRef.current;
    for (let i = 0; i < mask.length; i++) {
      if (mask[i] !== 0) return true;
    }
    return false;
  }, [manualMaskVersion]);

  const showTemporaryNotice = useCallback((message: string) => {
    setStatusNotice(message);
    window.setTimeout(() => {
      setStatusNotice((cur) => (cur === message ? null : cur));
    }, 2800);
  }, []);

  const handleFileSelected = useCallback(
    (file: File) => {
      if (!file.type.startsWith('image/')) {
        setErrorMessage('يرجى اختيار ملف صورة صالح (PNG أو JPG أو WebP).');
        return;
      }
      if (uploadedUrlRef.current) {
        URL.revokeObjectURL(uploadedUrlRef.current);
      }
      const nextUrl = URL.createObjectURL(file);
      uploadedUrlRef.current = nextUrl;
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'صورة-مفرغة';
      loadImageFromUrl(nextUrl, false, baseName);
    },
    [loadImageFromUrl],
  );

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleFileSelected(file);
    }
  };

  const handleDownloadSingleSprite = useCallback(
    async (sprite: ExtractedSpriteAsset) => {
      const fullCanvas = processedCanvasRef.current;
      if (!fullCanvas) return;
      const cropped = cropRgbaToCanvas(fullCanvas, sprite.box);
      const blob = await canvasToPngBlob(cropped);
      const filename = `${sanitizeFilename(sprite.name, `عنصر-${sprite.id}`)}.png`;
      triggerBlobDownload(blob, filename);
      showTemporaryNotice(`تم تحميل ${filename}`);
    },
    [showTemporaryNotice],
  );

  const handleDownloadFullSheet = useCallback(async () => {
    const fullCanvas = processedCanvasRef.current;
    if (!fullCanvas || !loadedImage) return;
    const blob = await canvasToPngBlob(fullCanvas);
    const filename = `${sanitizeFilename(loadedImage.fileNameBase, 'لوحة-مفرغة')}-شفافة.png`;
    triggerBlobDownload(blob, filename);
    showTemporaryNotice(`تم تحميل اللوحة الكاملة (${filename})`);
  }, [loadedImage, showTemporaryNotice]);

  const handleDownloadAllZip = useCallback(async () => {
    const fullCanvas = processedCanvasRef.current;
    if (!fullCanvas || spritesWithCustomNames.length === 0 || isExportingZip) return;

    setIsExportingZip(true);
    try {
      const usedNames = new Map<string, number>();
      const entries = await Promise.all(
        spritesWithCustomNames.map(async (sprite) => {
          const cropped = cropRgbaToCanvas(fullCanvas, sprite.box);
          const bytes = await canvasToPngBytes(cropped);
          const base = sanitizeFilename(sprite.name, `عنصر-${sprite.id}`);
          const seen = usedNames.get(base) ?? 0;
          usedNames.set(base, seen + 1);
          const uniqueName = seen === 0 ? `${base}.png` : `${base}-${seen + 1}.png`;
          return { name: uniqueName, data: bytes };
        }),
      );

      const zipBytes = buildZip(entries);
      const zipBuffer = new ArrayBuffer(zipBytes.byteLength);
      new Uint8Array(zipBuffer).set(zipBytes);
      const zipBlob = new Blob([zipBuffer], { type: 'application/zip' });
      const archiveName = `${sanitizeFilename(loadedImage?.fileNameBase ?? 'صور-مفرغة', 'صور-مفرغة')}.zip`;
      triggerBlobDownload(zipBlob, archiveName);
      showTemporaryNotice(`تم تجهيز وتحميل ${entries.length} صور شفافة داخل ملف ZIP`);
    } catch {
      setErrorMessage('تعذّر إنشاء ملف ZIP للصور.');
    } finally {
      setIsExportingZip(false);
    }
  }, [isExportingZip, loadedImage, showTemporaryNotice, spritesWithCustomNames]);

  const handleAutoDetectKey = useCallback(() => {
    if (!loadedImage) return;
    const detected = detectKeyColor(loadedImage.sourceRgba, loadedImage.width, loadedImage.height);
    setOptions((prev) => ({ ...prev, keyColor: detected }));
    setEyedropperActive(false);
  }, [loadedImage]);

  const handleToggleEyedropper = useCallback(() => {
    setEyedropperActive((prev) => {
      const next = !prev;
      if (next) {
        setActiveTab('sheet');
      }
      return next;
    });
  }, []);

  const handleSheetClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!eyedropperActive || !loadedImage) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const relX = (e.clientX - rect.left) / rect.width;
      const relY = (e.clientY - rect.top) / rect.height;
      const px = Math.max(0, Math.min(loadedImage.width - 1, Math.floor(relX * loadedImage.width)));
      const py = Math.max(0, Math.min(loadedImage.height - 1, Math.floor(relY * loadedImage.height)));
      const offset = (py * loadedImage.width + px) * 4;

      const sampled = {
        r: loadedImage.sourceRgba[offset],
        g: loadedImage.sourceRgba[offset + 1],
        b: loadedImage.sourceRgba[offset + 2],
      };
      setOptions((prev) => ({ ...prev, keyColor: sampled }));
      setEyedropperActive(false);
      showTemporaryNotice('تم التقاط لون الخلفية الجديد وتحديث التفريغ');
    },
    [eyedropperActive, loadedImage, showTemporaryNotice],
  );

  const handlePaintMask = useCallback(
    (globalX: number, globalY: number, radius: number, value: -1 | 1) => {
      if (!loadedImage || !manualMaskRef.current) return;
      const { width, height } = loadedImage;
      const mask = manualMaskRef.current;
      const rSq = radius * radius;
      const yMin = Math.max(0, globalY - radius);
      const yMax = Math.min(height - 1, globalY + radius);
      const xMin = Math.max(0, globalX - radius);
      const xMax = Math.min(width - 1, globalX + radius);

      let changed = false;
      for (let y = yMin; y <= yMax; y++) {
        const dy = y - globalY;
        const row = y * width;
        for (let x = xMin; x <= xMax; x++) {
          const dx = x - globalX;
          if (dx * dx + dy * dy <= rSq) {
            const idx = row + x;
            if (mask[idx] !== value) {
              mask[idx] = value;
              changed = true;
            }
          }
        }
      }
      if (changed) {
        setManualMaskVersion((v) => v + 1);
      }
    },
    [loadedImage],
  );

  const handleClearSpriteMask = useCallback(
    (sprite: ExtractedSpriteAsset) => {
      if (!loadedImage || !manualMaskRef.current) return;
      const { width } = loadedImage;
      const mask = manualMaskRef.current;
      const { x, y, width: bw, height: bh } = sprite.box;
      for (let row = y; row < y + bh; row++) {
        const offset = row * width;
        for (let col = x; col < x + bw; col++) {
          mask[offset + col] = 0;
        }
      }
      setManualMaskVersion((v) => v + 1);
    },
    [loadedImage],
  );

  const handleClearAllManualEdits = useCallback(() => {
    if (!manualMaskRef.current) return;
    manualMaskRef.current.fill(0);
    setManualMaskVersion((v) => v + 1);
  }, []);

  const handleResetAll = useCallback(() => {
    if (!loadedImage) return;
    const detected = detectKeyColor(loadedImage.sourceRgba, loadedImage.width, loadedImage.height);
    setOptions({ ...DEFAULT_CHROMA_OPTIONS, keyColor: detected });
    setMergeGap(6);
    setPadding(8);
    setEyedropperActive(false);
    if (manualMaskRef.current) {
      manualMaskRef.current.fill(0);
      setManualMaskVersion((v) => v + 1);
    }
  }, [loadedImage]);

  const handleRenameSprite = useCallback((id: number, nextName: string) => {
    setCustomNames((prev) => ({ ...prev, [id]: nextName }));
  }, []);

  return (
    <div
      className="min-h-screen flex flex-col bg-[#F6F6F3] text-[#171715]"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={handleDrop}
    >
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-[#E5E5E0]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand wordmark only */}
          <span className="text-lg font-bold tracking-tight text-[#171715] whitespace-nowrap shrink-0">
            مفرّغ الصور
          </span>

          {/* Zone 2: Clean single-line text navigation tabs */}
          <nav aria-label="طرق العرض" className="hidden md:flex items-center gap-7 h-full">
            {(
              [
                { id: 'items', label: 'العناصر المستخرجة' },
                { id: 'sheet', label: 'اللوحة الكاملة' },
                { id: 'compare', label: 'مقارنة قبل وبعد' },
              ] as const
            ).map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (tab.id !== 'sheet') setEyedropperActive(false);
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative h-full flex items-center text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'text-[#0F766E]'
                      : 'text-[#5A5A53] hover:text-[#171715]'
                  }`}
                >
                  {tab.label}
                  {isActive && (
                    <span
                      className="absolute bottom-0 inset-x-0 h-0.5 bg-[#0F766E]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action CTA */}
          <button
            type="button"
            onClick={handleDownloadAllZip}
            disabled={isExportingZip || spritesWithCustomNames.length === 0}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Archive className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {isExportingZip
                ? 'جاري التجهيز...'
                : `تحميل الكل (${spritesWithCustomNames.length}) ZIP`}
            </span>
          </button>
        </div>
      </header>

      {/* Mobile Tab Switcher */}
      <div className="md:hidden bg-white border-b border-[#E5E5E0] px-4 py-2 flex items-center gap-2 overflow-x-auto">
        {(
          [
            { id: 'items', label: 'العناصر المستخرجة' },
            { id: 'sheet', label: 'اللوحة الكاملة' },
            { id: 'compare', label: 'مقارنة قبل وبعد' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              activeTab === tab.id
                ? 'bg-[#0F766E] text-white'
                : 'text-[#5A5A53] hover:bg-[#F1F1EC]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Drag-and-drop overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-40 bg-[#0F766E]/12 backdrop-blur-[2px] flex items-center justify-center p-6 pointer-events-none">
          <div className="bg-white border-2 border-dashed border-[#0F766E] rounded-2xl px-10 py-8 flex flex-col items-center gap-3 shadow-lg">
            <Upload className="w-8 h-8 text-[#0F766E]" aria-hidden="true" />
            <p className="text-base font-semibold text-[#171715]">أفلت الصورة هنا لتفريغها فوراً</p>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 flex flex-col lg:flex-row gap-6">
        <ControlsSidebar
          options={options}
          onOptionsChange={setOptions}
          mergeGap={mergeGap}
          onMergeGapChange={setMergeGap}
          padding={padding}
          onPaddingChange={setPadding}
          eyedropperActive={eyedropperActive}
          onToggleEyedropper={handleToggleEyedropper}
          onAutoDetectKey={handleAutoDetectKey}
          onResetAll={handleResetAll}
          onFileSelected={handleFileSelected}
          isDefaultSample={loadedImage?.isSample ?? true}
          onRestoreSample={() => loadImageFromUrl(DEFAULT_IMAGE_URL, true, 'صور-مفرغة')}
          hasManualEdits={hasManualEdits}
          onClearManualEdits={handleClearAllManualEdits}
        />

        {/* Workspace Stage */}
        <section className="flex-1 min-w-0 flex flex-col gap-5">
          {/* Contextual Stage Header Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E5E5E0]">
            <div className="flex flex-col gap-1 min-w-0">
              <h1 className="text-xl font-bold text-[#171715] text-balance">
                {activeTab === 'items' && 'الصور المفرّغة الجاهزة للتحميل'}
                {activeTab === 'sheet' && 'اللوحة الكاملة بخلفية شفافة'}
                {activeTab === 'compare' && 'مقارنة دقة التفريغ قبل وبعد'}
              </h1>
              {loadedImage && transparencyStats && (
                <div
                  className="flex flex-wrap items-center gap-2 text-xs text-[#6B6B63]"
                  data-testid="workspace-summary"
                >
                  <span className="tabular-nums font-medium text-[#171715]">
                    {spritesWithCustomNames.length} عناصر مستخرجة
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular" dir="ltr">
                    {loadedImage.width} × {loadedImage.height} px
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    نسبة التفريغ {transparencyStats.transparentPercent}%
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Preview Backdrop Switcher */}
              <div
                className="flex items-center gap-1 p-1 bg-[#EAEAE4] rounded-lg"
                role="group"
                aria-label="خلفية المعاينة"
              >
                {(
                  [
                    { id: 'checker-light', label: 'شفاف' },
                    { id: 'checker-dark', label: 'داكن' },
                    { id: 'white', label: 'أبيض' },
                    { id: 'obsidian', label: 'أسود' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setBackdrop(mode.id)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      backdrop === mode.id
                        ? 'bg-white text-[#171715] shadow-xs'
                        : 'text-[#5A5A53] hover:text-[#171715]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              {activeTab === 'sheet' && (
                <button
                  type="button"
                  onClick={() => setShowBoxesOnSheet((prev) => !prev)}
                  aria-pressed={showBoxesOnSheet}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    showBoxesOnSheet
                      ? 'bg-white border-[#0F766E] text-[#0F766E]'
                      : 'bg-white border-[#E2E2DC] text-[#3B3B36] hover:bg-[#F5F5F1]'
                  }`}
                >
                  <Grid2x2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>حدود القص</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleDownloadFullSheet}
                disabled={!sheetPreviewUrl}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D8D8D0] bg-white hover:bg-[#F5F5F1] disabled:opacity-50 text-xs font-medium text-[#171715] transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>تحميل اللوحة PNG</span>
              </button>
            </div>
          </div>

          {/* Feedback / Error / Eyedropper Prompts */}
          {errorMessage && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-sm flex items-center justify-between gap-4"
            >
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="text-xs font-medium underline shrink-0"
              >
                إغلاق
              </button>
            </div>
          )}

          {statusNotice && (
            <div
              role="status"
              aria-live="polite"
              className="px-4 py-2.5 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] text-xs font-medium"
            >
              {statusNotice}
            </div>
          )}

          {eyedropperActive && activeTab === 'sheet' && (
            <div className="px-4 py-2.5 rounded-lg bg-[#F0FDFA] border border-[#99F6E4] text-[#115E59] text-xs font-medium flex items-center justify-between gap-3">
              <span className="flex items-center gap-2">
                <Pipette className="w-4 h-4 shrink-0" aria-hidden="true" />
                انقر على أي نقطة في اللوحة أدناه لاختيار لونها كخلفية مراد إزالتها.
              </span>
              <button
                type="button"
                onClick={() => setEyedropperActive(false)}
                className="text-xs underline shrink-0"
              >
                إلغاء
              </button>
            </div>
          )}

          {/* Loading State */}
          {loading && (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
              {Array.from({ length: 9 }).map((_, idx) => (
                <div
                  key={idx}
                  className="bg-white border border-[#E5E5E0] rounded-xl overflow-hidden animate-pulse"
                >
                  <div className="aspect-[4/3] bg-[#ECECE7]" />
                  <div className="p-3.5 flex items-center justify-between">
                    <div className="h-4 w-24 bg-[#ECECE7] rounded" />
                    <div className="h-7 w-20 bg-[#ECECE7] rounded" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* View 1: Extracted Individual Transparent Sprites Grid */}
          {!loading && activeTab === 'items' && (
            <>
              {spritesWithCustomNames.length === 0 ? (
                <div className="bg-white border border-[#E5E5E0] rounded-xl p-12 text-center flex flex-col items-center gap-3">
                  <ImageIcon className="w-10 h-10 text-[#9B9B91]" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-[#171715]">
                    لم يتم العثور على عناصر مرئية
                  </h2>
                  <p className="text-sm text-[#6B6B63] max-w-md">
                    جرّب تقليل قيمة الحساسية من القائمة الجانبية أو الضغط على إعادة الضبط لاستعادة العناصر.
                  </p>
                  <button
                    type="button"
                    onClick={handleResetAll}
                    className="mt-2 px-4 py-2 rounded-lg bg-[#0F766E] text-white text-sm font-medium hover:bg-[#115E59] transition-colors"
                  >
                    إعادة الضبط الافتراضي
                  </button>
                </div>
              ) : (
                <div
                  className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5"
                  data-testid="extracted-items-grid"
                >
                  {spritesWithCustomNames.map((sprite) => (
                    <article
                      key={sprite.id}
                      data-testid="extracted-item-card"
                      className="bg-white border border-[#E5E5E0] rounded-xl overflow-hidden flex flex-col transition-colors hover:border-[#C5C5BC]"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedSpriteId(sprite.id)}
                        aria-label={`معاينة وتعديل ${sprite.name}`}
                        className={`group relative aspect-[4/3] w-full flex items-center justify-center p-4 overflow-hidden ${BACKDROP_CLASS_MAP[backdrop]}`}
                      >
                        <img
                          src={sprite.previewUrl}
                          alt={sprite.name}
                          referrerPolicy="no-referrer"
                          className="max-w-full max-h-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
                        />
                        <span className="absolute top-2.5 left-2.5 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity bg-black/75 text-white text-[11px] font-medium px-2.5 py-1 rounded-md flex items-center gap-1">
                          <Expand className="w-3 h-3" aria-hidden="true" />
                          <span>معاينة ورتوش</span>
                        </span>
                      </button>

                      <div className="px-4 py-3 border-t border-[#ECECE7] flex items-center justify-between gap-3">
                        <div className="min-w-0 flex flex-col">
                          <span className="text-sm font-semibold text-[#171715] truncate">
                            {sprite.name}
                          </span>
                          <span className="text-xs font-mono-tabular text-[#6B6B63]" dir="ltr">
                            {sprite.box.width} × {sprite.box.height} px
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setSelectedSpriteId(sprite.id)}
                            aria-label={`تعديل ${sprite.name}`}
                            className="h-9 px-2.5 rounded-lg border border-[#E2E2DC] bg-white hover:bg-[#F5F5F1] text-xs font-medium text-[#3B3B36] transition-colors whitespace-nowrap"
                          >
                            معاينة
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadSingleSprite(sprite)}
                            aria-label={`تحميل ${sprite.name} بصيغة PNG`}
                            className="h-9 px-3 rounded-lg bg-[#171715] hover:bg-[#2F2F2B] text-white text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>PNG</span>
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}

          {/* View 2: Full Transparent Sheet Preview */}
          {!loading && activeTab === 'sheet' && loadedImage && sheetPreviewUrl && (
            <div className="flex flex-col gap-3">
              <div
                onClick={handleSheetClick}
                className={`relative w-full overflow-hidden rounded-xl border border-[#E5E5E0] ${BACKDROP_CLASS_MAP[backdrop]} ${
                  eyedropperActive ? 'cursor-crosshair ring-2 ring-[#0F766E]' : ''
                }`}
                style={{ aspectRatio: `${loadedImage.width} / ${loadedImage.height}` }}
                data-testid="full-sheet-stage"
              >
                <img
                  src={sheetPreviewUrl}
                  alt="اللوحة الكاملة بعد إزالة الخلفية"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain block select-none pointer-events-none"
                />

                {showBoxesOnSheet && !eyedropperActive && (
                  <div className="absolute inset-0 pointer-events-none">
                    {boxes.map((box, idx) => {
                      const sprite = spritesWithCustomNames[idx];
                      return (
                        <button
                          key={box.id}
                          type="button"
                          onClick={() => setSelectedSpriteId(box.id)}
                          aria-label={`فتح معاينة ${sprite?.name ?? `عنصر-${box.id}`}`}
                          style={{
                            left: `${(box.x / loadedImage.width) * 100}%`,
                            top: `${(box.y / loadedImage.height) * 100}%`,
                            width: `${(box.width / loadedImage.width) * 100}%`,
                            height: `${(box.height / loadedImage.height) * 100}%`,
                          }}
                          className="pointer-events-auto absolute border border-dashed border-[#0F766E]/75 hover:border-[#0F766E] hover:bg-[#0F766E]/8 rounded-sm transition-colors group"
                        >
                          <span className="absolute -top-6 right-0 bg-[#171715]/85 text-white text-[11px] font-mono-tabular px-1.5 py-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                            {sprite?.name ?? `#${box.id}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <p className="text-xs text-[#6B6B63]">
                انقر على أي عنصر داخل اللوحة لفتحه بالتكبير والرتوش اليدوية، أو استخدم أداة القطّارة لالتقاط لون خلفية مختلف.
              </p>
            </div>
          )}

          {/* View 3: Before / After Split Slider */}
          {!loading && activeTab === 'compare' && loadedImage && sheetPreviewUrl && (
            <CompareSlider
              originalUrl={loadedImage.url}
              processedUrl={sheetPreviewUrl}
              backdropClass={BACKDROP_CLASS_MAP[backdrop]}
              width={loadedImage.width}
              height={loadedImage.height}
            />
          )}
        </section>
      </main>

      {/* Individual Sprite Inspector & Touch-up Modal */}
      {selectedSprite && processedRgba && loadedImage && (
        <SpriteInspectorModal
          sprite={selectedSprite}
          processedRgba={processedRgba}
          imageWidth={loadedImage.width}
          backdrop={backdrop}
          onBackdropChange={setBackdrop}
          onRename={handleRenameSprite}
          onDownload={handleDownloadSingleSprite}
          onPaintMask={handlePaintMask}
          onClearSpriteMask={handleClearSpriteMask}
          onClose={() => setSelectedSpriteId(null)}
        />
      )}
    </div>
  );
}
