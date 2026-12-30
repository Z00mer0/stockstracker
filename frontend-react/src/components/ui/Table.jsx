import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cx } from './cx.js';
import { sortRows, nextSort } from './tableSort.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { useT } from '../../context/LanguageContext';
import Button from './Button.jsx';
import Fold from './Fold.jsx';

// Tabela z sortowaniem po kliknięciu nagłówka, przyklejonym nagłówkiem
// (style .data-table) i — na telefonie — wierszami zamienionymi w karty,
// bo 7 kolumn na 390 px dawało przewijanie w bok.
//
// Kolumna: {
//   key, header, align: 'left' | 'right',
//   value?: row => wartość do sortowania (domyślnie row[key]),
//   render?: row => zawartość komórki (domyślnie value),
//   sortable?, firstDir?: 'asc' | 'desc',
//   mobile?: 'title' | 'aside' | 'hide'  — na karcie: tytuł po lewej,
//            wartość po prawej, reszta w siatce „etykieta: wartość"
// }
// mobileRow — row => własny, zwarty wiersz na telefonie zamiast siatki pól.
// pageSize — pokazuj tyle wierszy (po sortowaniu) i przycisk „Pokaż kolejne";
//            przy setkach transakcji cała lista na raz mieliła telefon.
// foldPages — z pageSize: na początku (i po „Zwiń”) tylko kilka wierszy.
// foldId — długa tabela zwinięta do kilku pierwszych wierszy (patrz Fold).

// Na telefonie wiersz to wysoka karta z siatką pól, więc w skrócie jest ich mniej.
const foldRows = (isMobile, mobileRow) => (isMobile && !mobileRow ? 5 : 10);

const valueOf = (col, row) => (col.value ? col.value(row) : row[col.key]);
const cellOf = (col, row) => (col.render ? col.render(row) : valueOf(col, row));

export default function Table({ foldId, ...props }) {
  const rows = foldRows(useIsMobile(), props.mobileRow);
  if (!foldId) return <TableBody {...props} />;
  return <Fold id={foldId} total={props.rows.length} limit={rows}>{folded => <TableBody {...props} limit={folded ? rows : Infinity} />}</Fold>;
}

function TableBody({ columns, rows, rowKey, onRowClick, defaultSort = null, empty, pageSize, foldPages, limit = Infinity, mobileRow, className }) {
  const t = useT();
  const isMobile = useIsMobile();
  const [sort, setSort] = useState(defaultSort);
  // Dla jednej czy dwóch ukrytych pozycji zwijanie nie ma sensu (jak w Fold).
  const short = foldRows(isMobile, mobileRow);
  const first = foldPages && rows.length > short + 2 ? short : pageSize ?? Infinity;
  const [shown, setShown] = useState(first);
  // Inna lista (np. filtr) → znowu od pierwszej strony. Samo odświeżenie kursów
  // daje nową tablicę z tymi samymi wierszami i nie może zwinąć rozwiniętej listy.
  const listId = `${rows.length}|${rows.length ? rowKey(rows[0]) : ''}`;
  const [prevId, setPrevId] = useState(listId);
  if (listId !== prevId) { setPrevId(listId); setShown(first); }

  const sorted = useMemo(() => {
    const col = sort && columns.find(c => c.key === sort.key);
    return col ? sortRows(rows, r => valueOf(col, r), sort.dir) : rows;
  }, [rows, columns, sort]);

  if (rows.length === 0 && empty) return empty;

  const visible = sorted.slice(0, Math.min(shown, limit));
  const left = pageSize ? sorted.length - visible.length : 0;
  const more = (left > 0 || visible.length > first) && (
    <div className="border-t border-line p-2 text-center">
      {left > 0 && (
        <Button size="sm" variant="ghost" onClick={() => setShown(s => s + pageSize)}>
          {t('show_more').replace('{n}', Math.min(pageSize, left)).replace('{left}', left)}
        </Button>
      )}
      {visible.length > first && (
        <Button
          size="sm" variant="ghost"
          onClick={e => { const el = e.currentTarget.parentElement; setShown(first); requestAnimationFrame(() => el.scrollIntoView({ block: 'center' })); }}
        >
          {t('fold_less')}
        </Button>
      )}
    </div>
  );

  const rowProps = row => onRowClick ? {
    onClick: () => onRowClick(row),
    onKeyDown: e => { if (e.key === 'Enter') onRowClick(row); },
    tabIndex: 0,
  } : {};

  if (isMobile) {
    const title = columns.find(c => c.mobile === 'title') ?? columns[0];
    const aside = columns.find(c => c.mobile === 'aside');
    const rest = columns.filter(c => c !== title && c !== aside && c.mobile !== 'hide');
    return (
      <>
      <ul className={cx('divide-y divide-line', className)}>
        {visible.map(row => (
          <li
            key={rowKey(row)}
            className={cx('px-4 py-3', onRowClick && 'cursor-pointer active:bg-panel-hover')}
            {...rowProps(row)}
          >
            {mobileRow ? mobileRow(row) : (<>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 font-semibold text-fg">{cellOf(title, row)}</div>
              {aside && <div className="shrink-0 text-right font-semibold text-fg">{cellOf(aside, row)}</div>}
            </div>
            {rest.length > 0 && (
              <dl className={cx('mt-2 grid gap-x-4 gap-y-1 text-small', rest.length > 1 && 'grid-cols-2')}>
                {rest.map(col => (
                  // Wartość, która się nie mieści obok etykiety, schodzi pod nią, zamiast znikać za „…”.
                  <div key={col.key} className="flex min-w-0 flex-wrap content-start justify-between gap-x-2">
                    <dt className="text-faint">{col.header}</dt>
                    <dd className="ml-auto line-clamp-2 min-w-0 text-right text-fg">{cellOf(col, row)}</dd>
                  </div>
                ))}
              </dl>
            )}
            </>)}
          </li>
        ))}
      </ul>
      {more}
      </>
    );
  }

  return (
    <div className={cx('overflow-x-auto', className)}>
      <table className="data-table">
        <thead>
          <tr>
            {columns.map(col => {
              const active = sort?.key === col.key;
              const Arrow = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
              return (
                <th
                  key={col.key}
                  className={col.align === 'right' ? 'right' : undefined}
                  aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                >
                  {col.sortable ? (
                    <button
                      type="button"
                      onClick={() => setSort(s => nextSort(s, col.key, col.firstDir))}
                      className={cx('group inline-flex items-center gap-1 uppercase hover:text-fg', active && 'text-fg', col.align === 'right' && 'flex-row-reverse')}
                    >
                      {col.header}
                      <Arrow size={12} aria-hidden className={cx(!active && 'opacity-0 group-hover:opacity-60')} />
                    </button>
                  ) : col.header}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {visible.map(row => (
            <tr key={rowKey(row)} {...rowProps(row)} style={onRowClick ? undefined : { cursor: 'default' }}>
              {columns.map(col => (
                <td key={col.key} className={col.align === 'right' ? 'right' : undefined}>{cellOf(col, row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {more}
    </div>
  );
}
