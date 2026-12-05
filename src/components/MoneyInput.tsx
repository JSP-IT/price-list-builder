import { useEffect, useState } from 'react';
import { formatMoneyInput, parseMoney } from '../domain/money';
import { useI18n } from '../i18n';

interface MoneyInputProps {
  id: string;
  cents: number;
  onChange: (cents: number) => void;
  label: string;
  describedBy?: string;
}

/** An amount field. Accepts "12,50" and "12.50"; an invalid amount is shown as an error and not saved. */
export function MoneyInput({ id, cents, onChange, label, describedBy }: MoneyInputProps) {
  const { language, t } = useI18n();
  const [text, setText] = useState(() => formatMoneyInput(cents, language));
  const [invalid, setInvalid] = useState(false);

  // Follow changes made elsewhere (undo of a conversion, import) unless the field holds the same amount.
  useEffect(() => {
    setText((current) => (parseMoney(current) === cents ? current : formatMoneyInput(cents, language)));
    setInvalid(false);
  }, [cents, language]);

  return (
    <>
      <input
        id={id}
        className="money-input"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={[describedBy, invalid ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined}
        onChange={(e) => {
          setText(e.target.value);
          const value = parseMoney(e.target.value);
          setInvalid(value === null && e.target.value.trim() !== '');
          if (value !== null) onChange(value);
          else if (e.target.value.trim() === '') onChange(0);
        }}
        onBlur={() => {
          const value = parseMoney(text);
          if (value !== null) setText(formatMoneyInput(value, language));
        }}
      />
      {invalid && (
        <span id={`${id}-error`} className="field-error">
          {t('row.priceInvalid')}
        </span>
      )}
    </>
  );
}
