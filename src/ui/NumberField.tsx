import { useEffect, useId, useRef, useState } from 'react';
import { fmtNum, parseNum } from './format';

interface Props {
  label?: string;
  value: number | null;
  onCommit(v: number | null): void;
  min: number;
  max: number;
  step?: number;
  decimals?: number;
  unit?: string;
  /** empty input commits null (e.g. target GFA = "use the legal capacity") */
  allowEmpty?: boolean;
  placeholder?: string;
  title?: string;
  /** muted helper line shown when there is no validation message */
  help?: string;
  testId?: string;
  className?: string;
}

/**
 * Validated numeric input. Text is kept locally; only finite, in-range numbers reach the store,
 * so NaN never does. Out-of-range values are clamped on blur / Enter with a short note.
 * Arrow up / down step the value.
 */
export default function NumberField({
  label,
  value,
  onCommit,
  min,
  max,
  step = 0.1,
  decimals = 1,
  unit,
  allowEmpty,
  placeholder,
  title,
  help,
  testId,
  className,
}: Props) {
  const id = useId();
  // Up to `decimals` places, trailing zeros trimmed: 11 → "11", 7.35 → "7.35", 3.5 → "3.5".
  const show = (v: number | null) =>
    v == null || !Number.isFinite(v) ? '' : fmtNum(v, decimals).replace(/,/g, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  const [text, setText] = useState(show(value));
  const [note, setNote] = useState<string | null>(null);
  const focused = useRef(false);
  const lastCommitted = useRef<number | null>(value);

  // Follow external changes (undo, preset, reset) unless the user is typing.
  useEffect(() => {
    if (!focused.current || value !== lastCommitted.current) {
      lastCommitted.current = value;
      if (!focused.current) setText(show(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const range = `${fmtNum(min, decimals)}–${fmtNum(max, decimals)}${unit ? ` ${unit}` : ''}`;
  const parsed = parseNum(text);
  const empty = text.trim() === '';
  const nonNumeric = !empty && parsed === null;
  const tooHigh = parsed !== null && parsed > max;
  const tooLow = parsed !== null && parsed < min;
  const invalid = nonNumeric || tooHigh || (empty && !allowEmpty);

  const commit = (v: number | null) => {
    lastCommitted.current = v;
    if (v !== value) onCommit(v);
  };

  const onChange = (t: string) => {
    setText(t);
    setNote(null);
    const p = parseNum(t);
    if (t.trim() === '' && allowEmpty) commit(null);
    else if (p !== null && p >= min && p <= max) commit(p);
  };

  const finish = () => {
    if (empty) {
      if (allowEmpty) commit(null);
      else setText(show(value));
      return;
    }
    if (parsed === null) {
      setText(show(value));
      setNote(`Enter a number (${range})`);
      return;
    }
    if (parsed < min || parsed > max) {
      const c = Math.min(max, Math.max(min, parsed));
      commit(c);
      setText(show(c));
      setNote(`Adjusted to the allowed range, ${range}`);
      return;
    }
    setText(show(parsed));
  };

  const nudge = (dir: 1 | -1) => {
    const base = parsed ?? value ?? min;
    const v = Math.min(max, Math.max(min, Math.round((base + dir * step) / step) * step));
    const r = Number(v.toFixed(6));
    setText(show(r));
    setNote(null);
    commit(r);
  };

  const errId = `${id}-err`;
  const msg = nonNumeric ? `Enter a number (${range})` : tooHigh ? `Max ${fmtNum(max, decimals)}${unit ? ` ${unit}` : ''}` : tooLow ? `Min ${fmtNum(min, decimals)}${unit ? ` ${unit}` : ''}` : note;

  return (
    <div className={`numfield ${className ?? ''}`}>
      {label && (
        <label className="numfield-label" htmlFor={id}>
          {label}
        </label>
      )}
      <div className={`numfield-box ${invalid ? 'is-invalid' : ''}`} title={title}>
        <input
          id={id}
          data-testid={testId}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          value={text}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          aria-describedby={msg ? errId : undefined}
          onFocus={() => (focused.current = true)}
          onBlur={() => {
            focused.current = false;
            finish();
          }}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              finish();
              (e.target as HTMLInputElement).blur();
            } else if (e.key === 'Escape') {
              setText(show(value));
              setNote(null);
              (e.target as HTMLInputElement).blur();
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              nudge(1);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              nudge(-1);
            }
          }}
        />
        {unit && <span className="numfield-unit">{unit}</span>}
      </div>
      {!msg && help && <div className="numfield-msg">{help}</div>}
      {msg && (
        <div id={errId} className={`numfield-msg ${invalid ? 'is-error' : ''}`} role={invalid ? 'alert' : undefined}>
          {msg}
        </div>
      )}
    </div>
  );
}
