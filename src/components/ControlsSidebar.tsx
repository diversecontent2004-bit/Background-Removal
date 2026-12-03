import React, { useRef } from 'react';
import { Pipette, RotateCcw, Sparkles, Upload } from 'lucide-react';
import { type ChromaOptions, hexToRgb, rgbToHex } from '../utils/chromaEngine';

interface ControlsSidebarProps {
  options: ChromaOptions;
  onOptionsChange: (next: ChromaOptions) => void;
  mergeGap: number;
  onMergeGapChange: (value: number) => void;
  padding: number;
  onPaddingChange: (value: number) => void;
  eyedropperActive: boolean;
  onToggleEyedropper: () => void;
  onAutoDetectKey: () => void;
  onResetAll: () => void;
  onFileSelected: (file: File) => void;
  isDefaultSample: boolean;
  onRestoreSample: () => void;
  hasManualEdits: boolean;
  onClearManualEdits: () => void;
}

export const ControlsSidebar: React.FC<ControlsSidebarProps> = ({
  options,
  onOptionsChange,
  mergeGap,
  onMergeGapChange,
  padding,
  onPaddingChange,
  eyedropperActive,
  onToggleEyedropper,
  onAutoDetectKey,
  onResetAll,
  onFileSelected,
  isDefaultSample,
  onRestoreSample,
  hasManualEdits,
  onClearManualEdits,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const keyHex = rgbToHex(options.keyColor);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onFileSelected(file);
      event.target.value = '';
    }
  };

  return (
    <aside
      aria-label="إعدادات التفريغ والاستخراج"
      className="w-full lg:w-[300px] shrink-0 bg-white border border-[#E5E5E0] rounded-xl p-5 flex flex-col gap-6 self-start"
    >
      {/* Source Upload Section */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#171715]">مصدر الصورة</h2>
          {!isDefaultSample && (
            <button
              type="button"
              onClick={onRestoreSample}
              className="text-xs font-medium text-[#0F766E] hover:text-[#115E59] transition-colors whitespace-nowrap shrink-0"
            >
              استعادة الصورة الأصلية
            </button>
          )}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={handleFileChange}
          className="sr-only"
          aria-label="اختيار ملف صورة للتفريغ"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-dashed border-[#CFCFC7] bg-[#FAF9F6] hover:bg-[#F1F1EC] hover:border-[#0F766E] text-sm font-medium text-[#2A2A27] transition-colors"
        >
          <Upload className="w-4 h-4 text-[#0F766E] shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap">رفع صورة جديدة</span>
        </button>
        <p className="text-xs text-[#6B6B63] leading-relaxed">
          يدعم PNG و JPG و WebP مع فصل تلقائي للعناصر المتعددة.
        </p>
      </section>

      <hr className="border-[#ECECE7]" />

      {/* Background Key Color Section */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#171715]">لون الخلفية</h2>
          <span className="text-xs font-mono-tabular text-[#6B6B63]" dir="ltr">
            {keyHex}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <label className="relative flex items-center gap-2 flex-1 min-w-0 h-10 px-2.5 rounded-lg border border-[#E2E2DC] bg-[#FAF9F6] cursor-pointer hover:border-[#C5C5BC] transition-colors">
            <span
              className="w-5 h-5 rounded border border-black/15 shrink-0"
              style={{ backgroundColor: keyHex }}
              aria-hidden="true"
            />
            <span className="text-xs font-medium text-[#2A2A27] truncate">اختر اللون</span>
            <input
              type="color"
              value={keyHex}
              onChange={(e) =>
                onOptionsChange({
                  ...options,
                  keyColor: hexToRgb(e.target.value),
                })
              }
              aria-label="اختيار لون الخلفية المراد إزالته"
              className="sr-only"
            />
          </label>

          <button
            type="button"
            onClick={onToggleEyedropper}
            aria-pressed={eyedropperActive}
            title="التقاط اللون من اللوحة"
            className={`h-10 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              eyedropperActive
                ? 'bg-[#0F766E] border-[#0F766E] text-white'
                : 'bg-white border-[#E2E2DC] text-[#2A2A27] hover:bg-[#F5F5F1]'
            }`}
          >
            <Pipette className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>قطّارة</span>
          </button>

          <button
            type="button"
            onClick={onAutoDetectKey}
            title="التقاط لون الخلفية تلقائياً من الحواف"
            aria-label="التقاط لون الخلفية تلقائياً"
            className="h-10 px-2.5 rounded-lg border border-[#E2E2DC] bg-white text-[#2A2A27] hover:bg-[#F5F5F1] transition-colors shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>

      <hr className="border-[#ECECE7]" />

      {/* Chroma Key Fine Controls */}
      <section className="flex flex-col gap-4">
        <h2 className="text-sm font-semibold text-[#171715]">دقة التفريغ</h2>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-tolerance" className="font-medium text-[#3B3B36]">
              الحساسية
            </label>
            <span className="font-mono-tabular text-[#6B6B63]">{options.tolerance}</span>
          </div>
          <input
            id="slider-tolerance"
            type="range"
            min={5}
            max={90}
            step={1}
            value={options.tolerance}
            onChange={(e) =>
              onOptionsChange({ ...options, tolerance: Number(e.target.value) })
            }
            className="studio-slider"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-smoothness" className="font-medium text-[#3B3B36]">
              نعومة الحواف
            </label>
            <span className="font-mono-tabular text-[#6B6B63]">{options.smoothness}</span>
          </div>
          <input
            id="slider-smoothness"
            type="range"
            min={0}
            max={50}
            step={1}
            value={options.smoothness}
            onChange={(e) =>
              onOptionsChange({ ...options, smoothness: Number(e.target.value) })
            }
            className="studio-slider"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-despill" className="font-medium text-[#3B3B36]">
              إزالة الهالة الخضراء
            </label>
            <span className="font-mono-tabular text-[#6B6B63]" dir="ltr">{options.despill}%</span>
          </div>
          <input
            id="slider-despill"
            type="range"
            min={0}
            max={100}
            step={5}
            value={options.despill}
            onChange={(e) =>
              onOptionsChange({ ...options, despill: Number(e.target.value) })
            }
            className="studio-slider"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-choke" className="font-medium text-[#3B3B36]">
              تقليص الحواف
            </label>
            <span className="font-mono-tabular text-[#6B6B63]" dir="ltr">{options.edgeChoke} px</span>
          </div>
          <input
            id="slider-choke"
            type="range"
            min={0}
            max={3}
            step={1}
            value={options.edgeChoke}
            onChange={(e) =>
              onOptionsChange({ ...options, edgeChoke: Number(e.target.value) })
            }
            className="studio-slider"
          />
        </div>

        <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={options.contiguousOnly}
            onChange={(e) =>
              onOptionsChange({ ...options, contiguousOnly: e.target.checked })
            }
            className="w-4 h-4 rounded accent-[#0F766E] cursor-pointer"
          />
          <span className="text-xs text-[#3B3B36]">إزالة الخلفية الخارجية فقط</span>
        </label>
      </section>

      <hr className="border-[#ECECE7]" />

      {/* Object Splitting Controls */}
      <section className="flex flex-col gap-4">
        <h2 className="text-sm font-semibold text-[#171715]">فصل العناصر</h2>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-merge" className="font-medium text-[#3B3B36]">
              مسافة دمج الأجزاء
            </label>
            <span className="font-mono-tabular text-[#6B6B63]" dir="ltr">{mergeGap} px</span>
          </div>
          <input
            id="slider-merge"
            type="range"
            min={0}
            max={40}
            step={1}
            value={mergeGap}
            onChange={(e) => onMergeGapChange(Number(e.target.value))}
            className="studio-slider"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-padding" className="font-medium text-[#3B3B36]">
              هامش القص
            </label>
            <span className="font-mono-tabular text-[#6B6B63]" dir="ltr">{padding} px</span>
          </div>
          <input
            id="slider-padding"
            type="range"
            min={0}
            max={24}
            step={2}
            value={padding}
            onChange={(e) => onPaddingChange(Number(e.target.value))}
            className="studio-slider"
          />
        </div>
      </section>

      <hr className="border-[#ECECE7]" />

      <div className="flex flex-col gap-2">
        {hasManualEdits && (
          <button
            type="button"
            onClick={onClearManualEdits}
            className="w-full py-2 px-3 rounded-lg border border-[#E2E2DC] bg-[#FAF9F6] hover:bg-[#F0F0EB] text-xs font-medium text-[#3B3B36] transition-colors"
          >
            مسح التعديلات اليدوية
          </button>
        )}
        <button
          type="button"
          onClick={onResetAll}
          className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-[#E2E2DC] bg-white hover:bg-[#F5F5F1] text-xs font-medium text-[#3B3B36] transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>إعادة الضبط الافتراضي</span>
        </button>
      </div>
    </aside>
  );
};
