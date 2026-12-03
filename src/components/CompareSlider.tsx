import React, { useState } from 'react';
import { MoveHorizontal } from 'lucide-react';

interface CompareSliderProps {
  originalUrl: string;
  processedUrl: string;
  backdropClass: string;
  width: number;
  height: number;
}

export const CompareSlider: React.FC<CompareSliderProps> = ({
  originalUrl,
  processedUrl,
  backdropClass,
  width,
  height,
}) => {
  const [position, setPosition] = useState(50);

  return (
    <div className="flex flex-col gap-3">
      <div
        className={`relative w-full overflow-hidden rounded-xl border border-[#E5E5E0] select-none ${backdropClass}`}
        style={{ aspectRatio: `${width} / ${height}` }}
        data-testid="compare-stage"
      >
        {/* After (Transparent cutout) full layer */}
        <img
          src={processedUrl}
          alt="الصورة بعد إزالة الخلفية"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-contain pointer-events-none"
        />

        {/* Before (Original green-screen) clipped from left edge */}
        <div
          className="absolute inset-0 overflow-hidden pointer-events-none"
          style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
        >
          <img
            src={originalUrl}
            alt="الصورة الأصلية قبل التفريغ"
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain"
          />
        </div>

        {/* Vertical divider line */}
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-[#171715] shadow-[0_0_0_1px_rgba(255,255,255,0.75)] pointer-events-none"
          style={{ left: `${position}%` }}
        >
          <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-9 h-9 rounded-full bg-[#171715] text-white flex items-center justify-center shadow-md border-2 border-white">
            <MoveHorizontal className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>

        {/* Subtle corner labels */}
        <span className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-black/70 text-white text-xs font-medium pointer-events-none">
          قبل التفريغ
        </span>
        <span className="absolute top-3 right-3 px-2.5 py-1 rounded-md bg-black/70 text-white text-xs font-medium pointer-events-none">
          بعد التفريغ
        </span>

        {/* Invisible accessible full-area slider overlay for mouse, touch, and keyboard */}
        <input
          type="range"
          min={0}
          max={100}
          value={position}
          onChange={(e) => setPosition(Number(e.target.value))}
          aria-label="تحريك خط المقارنة بين قبل وبعد التفريغ"
          className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
          dir="ltr"
        />
      </div>

      <p className="text-xs text-[#6B6B63] text-center">
        اسحب الخط الفاصل يميناً أو يساراً لفحص دقة الحواف مقارنةً بالصورة الأصلية.
      </p>
    </div>
  );
};
