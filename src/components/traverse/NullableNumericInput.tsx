import React, {useEffect, useState} from 'react';
import {normalizeNumericText} from '../NumericInput';

export interface NullableNumericInputProps {
  value: number | null;
  onChange: (next: number | null) => void;
  min?: number;
  max?: number;
  integer?: boolean;
  allowNegative?: boolean;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}

/**
 * Numeric input built on NumericInput's full-width normalizer where blank stays `null`
 * (never silently converted to 0) — used for H, N, m, vd, and empty DMS fields.
 */
export const NullableNumericInput: React.FC<NullableNumericInputProps> = ({
  value,
  onChange,
  min,
  max,
  integer = false,
  allowNegative,
  placeholder,
  disabled = false,
  className = '',
  'aria-label': ariaLabel,
}) => {
  const canBeNegative = allowNegative ?? (min === undefined || min < 0);
  const [draft, setDraft] = useState<string>(value === null ? '' : String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(value === null ? '' : String(value));
    }
  }, [value, focused]);

  const parse = (raw: string): number | null => {
    const norm = normalizeNumericText(raw);
    if (norm === '' || norm === '-' || norm === '.' || norm === '-.') return null;
    const n = integer ? parseInt(norm, 10) : parseFloat(norm);
    return Number.isFinite(n) ? n : null;
  };

  return (
    <input
      type="text"
      inputMode={integer && !canBeNegative ? 'numeric' : 'decimal'}
      value={draft}
      disabled={disabled}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onFocus={() => {
        setFocused(true);
        setDraft(value === null ? '' : String(value));
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const norm = normalizeNumericText(raw);
        if (norm === '') {
          onChange(null);
          return;
        }
        const parsed = parse(raw);
        if (parsed !== null && !norm.endsWith('.')) {
          if (!canBeNegative && parsed < 0) return;
          onChange(parsed);
        }
      }}
      onBlur={() => {
        setFocused(false);
        const norm = normalizeNumericText(draft);
        if (norm === '') {
          setDraft('');
          onChange(null);
          return;
        }
        const parsed = parse(draft);
        if (parsed === null) {
          setDraft(value === null ? '' : String(value));
          return;
        }
        let next = integer ? Math.round(parsed) : parsed;
        if (!canBeNegative && next < 0) next = 0;
        if (min !== undefined && next < min) next = min;
        if (max !== undefined && next > max) next = max;
        setDraft(String(next));
        onChange(next);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      className={className}
    />
  );
};
