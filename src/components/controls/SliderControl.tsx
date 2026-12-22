import { RotateCcw } from 'lucide-react';

interface SliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
  defaultValue?: number;
  helper?: string;
}

export function SliderControl({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
  defaultValue,
  helper,
}: SliderControlProps) {
  const showReset = defaultValue !== undefined && value !== defaultValue;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-[#2A303C] dark:text-[#D5DAE2]">{label}</label>
        <div className="flex items-center gap-1.5">
          {showReset && (
            <button
              type="button"
              onClick={() => onChange(defaultValue)}
              title={`Reset ${label}`}
              className="rounded p-0.5 text-[#7A8291] hover:text-[#4F5CEB]"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          )}
          <span className="min-w-[44px] text-right font-mono text-xs font-medium text-[#14171F] tabular-nums dark:text-[#F1F3F7]">
            {Number.isInteger(step) ? value : value.toFixed(2)}
            {unit}
          </span>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="dies-slider"
      />
      {helper && <p className="text-[11px] leading-snug text-[#6C7380] dark:text-[#8E96A4]">{helper}</p>}
    </div>
  );
}
