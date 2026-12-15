import { Check, Menu, X } from 'lucide-react';
import {
  useRef,
  useState,
  type HTMLAttributes,
  type MouseEvent as ReactMouseEvent,
  type Ref,
} from 'react';
import type { ListItem } from '../../data/repository.js';
import { t } from '../../shared/i18n/i18n.js';
import { ItemInput, type ItemInputHandle } from './item-input.js';

export const ItemRow = ({
  item,
  readOnly,
  editing,
  dragging,
  reordering,
  offset,
  edit,
  toggle,
  rename,
  remove,
  cancel,
  next,
  back,
  menu,
  pointer,
}: {
  item: ListItem;
  readOnly: boolean;
  editing: boolean;
  dragging: boolean;
  /** Reorder mode is on: every open item shows the reorder handle. */
  reordering: boolean;
  offset: number;
  edit: () => void;
  toggle: () => void;
  rename: (text: string) => void;
  remove: () => void;
  cancel: () => void;
  next: () => void;
  /** The item was erased: carry on in the one above. */
  back: () => void;
  menu: (event: ReactMouseEvent) => void;
  pointer: Pick<
    HTMLAttributes<HTMLLIElement>,
    'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel'
  >;
}) => {
  const checked = item.doneAt !== null;
  const escaped = useRef(false);
  return (
    <li
      className="list-item"
      data-item-id={item.id}
      data-done={checked || undefined}
      data-dragging={dragging || undefined}
      style={offset ? { transform: `translateY(${offset}px)` } : undefined}
      onContextMenu={menu}
      // A click on the row's empty space renames too, like a click on the
      // text; the circle and the x handle their own clicks.
      onClick={(event) => {
        if (!editing && event.target === event.currentTarget) edit();
      }}
      {...pointer}
    >
      {reordering ? (
        // Reorder mode: the circle turns into the usual reorder handle.
        <span className="list-reorder" aria-hidden="true">
          <Menu />
        </span>
      ) : (
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          aria-label={checked ? t('Mark as not done') : t('Mark as done')}
          className="list-check"
          disabled={readOnly}
          onClick={toggle}
        >
          {checked && <Check aria-hidden="true" />}
        </button>
      )}
      {editing ? (
        <>
          <ItemInput
            initial={item.text}
            label={t('Item')}
            commit={(text, enter, erased) => {
              if (escaped.current) {
                escaped.current = false;
                return;
              }
              rename(text);
              if (erased) back();
              if (enter && text.trim() && !checked) next();
            }}
            cancel={cancel}
          />
          <button
            type="button"
            className="list-item-remove"
            aria-label={t('Delete item')}
            title={t('Delete item')}
            // Keep the text field focused until the click lands.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              escaped.current = true;
              remove();
            }}
          >
            <X aria-hidden="true" />
          </button>
        </>
      ) : (
        <span className="list-item-text" onClick={edit}>
          {item.text}
        </span>
      )}
    </li>
  );
};

export const DraftRow = ({
  add,
  close,
  back,
  handle,
}: {
  add: (text: string) => void;
  close: () => void;
  back: () => void;
  handle?: Ref<ItemInputHandle>;
}) => {
  const [key, setKey] = useState(0);
  return (
    <li className="list-item list-item-draft">
      <span className="list-check" aria-hidden="true" />
      <ItemInput
        key={key}
        handle={handle}
        initial=""
        label={t('New item')}
        placeholder={t('New item')}
        commit={(text, enter, erased) => {
          add(text);
          // Enter keeps going with the next item; leaving the field stops.
          if (enter && text.trim()) setKey(key + 1);
          else close();
          if (erased) back();
        }}
        cancel={close}
      />
    </li>
  );
};
