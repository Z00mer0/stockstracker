import { useState } from 'react';
import { numberText, typedNumber } from '../../utils/numberInput.js';

// Pole liczby. Zwykłe pole tekstowe, bo <input type="number"> w przeglądarce ustawionej
// na angielski gubiło przecinek: „12,50" zapisywało się jako 1250. onChange dostaje
// e.target.value z kropką („12.5"), a w polu zostaje to, co wpisał użytkownik.
export default function NumberInput({ value, onChange, inputRef, min: _min, max: _max, step: _step, ...rest }) {
  const [typed, setTyped] = useState('');
  const same = typed !== '' && Number(typedNumber(typed)) === Number(value ?? '');
  return (
    <input
      inputMode="decimal"
      autoComplete="off"
      {...rest}
      ref={inputRef}
      type="text"
      value={same ? typed : numberText(value)}
      onChange={e => {
        const text = e.target.value.replace(/\u2212/g, '-').replace(/[^\d\s.,-]/g, '');
        setTyped(text);
        onChange?.({ target: { value: typedNumber(text) } });
      }}
    />
  );
}
