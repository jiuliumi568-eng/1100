import React from 'react';
import {NullableNumericInput} from './NullableNumericInput';
import {isValidDms} from '../../utils/traverseCalc';

export interface DmsInputProps {
  deg: number | null;
  min: number | null;
  sec: number | null;
  onChange: (next: {deg: number | null; min: number | null; sec: number | null}) => void;
  disabled?: boolean;
  label?: string;
}

/**
 * 3-field 度・分・秒 angle input (deg 0-359 int, min 0-59 int, sec 0 <= s < 60).
 */
export const DmsInput: React.FC<DmsInputProps> = ({
  deg,
  min,
  sec,
  onChange,
  disabled = false,
  label,
}) => {
  const anyFilled = deg !== null || min !== null || sec !== null;
  const invalid = anyFilled && !isValidDms(deg, min, sec);

  return (
    <div className="space-y-1">
      {label && <div className="text-[11px] font-bold text-slate-600">{label}</div>}
      <div className="grid grid-cols-3 gap-1.5">
        <div className="relative">
          <NullableNumericInput
            value={deg}
            integer
            allowNegative={false}
            min={0}
            max={359}
            disabled={disabled}
            placeholder="度"
            aria-label={`${label ?? '観測角'} 度`}
            onChange={(d) => onChange({deg: d, min, sec})}
            className="w-full h-10 pl-2 pr-6 rounded-lg border border-slate-300 bg-white disabled:bg-slate-100 disabled:text-slate-500 font-mono font-bold text-xs text-right"
          />
          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-500 pointer-events-none">
            °
          </span>
        </div>
        <div className="relative">
          <NullableNumericInput
            value={min}
            integer
            allowNegative={false}
            min={0}
            max={59}
            disabled={disabled}
            placeholder="分"
            aria-label={`${label ?? '観測角'} 分`}
            onChange={(m) => onChange({deg, min: m, sec})}
            className="w-full h-10 pl-2 pr-6 rounded-lg border border-slate-300 bg-white disabled:bg-slate-100 disabled:text-slate-500 font-mono font-bold text-xs text-right"
          />
          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-500 pointer-events-none">
            ′
          </span>
        </div>
        <div className="relative">
          <NullableNumericInput
            value={sec}
            allowNegative={false}
            min={0}
            max={59.99}
            disabled={disabled}
            placeholder="秒"
            aria-label={`${label ?? '観測角'} 秒`}
            onChange={(s) => onChange({deg, min, sec: s})}
            className="w-full h-10 pl-2 pr-6 rounded-lg border border-slate-300 bg-white disabled:bg-slate-100 disabled:text-slate-500 font-mono font-bold text-xs text-right"
          />
          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-500 pointer-events-none">
            ″
          </span>
        </div>
      </div>
      {invalid && (
        <div className="text-[10.5px] font-bold text-red-700">
          度は0〜359、分は0〜59、秒は0以上60未満で入力してください
        </div>
      )}
    </div>
  );
};
