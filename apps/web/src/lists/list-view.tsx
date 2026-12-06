import { Check, ChevronDown, Menu, Plus, Trash2, X } from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRepository } from '../data/context.js';
import type { ListItem } from '../data/repository.js';
import { MenuItem } from '../menu.js';
import { NoteMenu, type NoteMenuTarget } from '../note-menu.js';
import { t } from '../i18n.js';
import { moveItem, nextPosition } from './order.js';
import './lists.css';

/** Touch: hold this long, then drag, to reorder. */
const holdMs = 380;
/** Mouse: drag this far to start reordering. */
const dragSlop = 5;
/** Touch: moving this far before the hold ends is a scroll. */
const scrollSlop = 8;

type Drag = {
  id: string;
  pointerId: number;
  touch: boolean;
  startY: number;
  active: boolean;
  timer?: ReturnType<typeof setTimeout>;
  /** Items move within their own section: open or completed. */
  done: boolean;
  /** Row boxes in that section, measured when the drag starts. */
  boxes: { id: string; top: number; height: number }[];
  dy: number;
  to: number;
};

export function ListView({
  id,
  focusTitle,
  onError,
}: {
  id: string;
  /** A new, empty list: start in its title. */
  focusTitle?: boolean;
  onError: (error: unknown) => void;
}) {
  const repo = useRepository();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['list', id],
    queryFn: () => repo.list!(id),
  });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['list', id] });
    void client.invalidateQueries({ queryKey: ['lists'] });
  };
  const run = (operation: () => Promise<unknown>) =>
    operation().then(refresh, onError);

  const [editing, setEditing] = useState<string>();
  const [draft, setDraft] = useState(false);
  const [showDone, setShowDone] = useState(true);
  const [menu, setMenu] = useState<NoteMenuTarget>();
  const [drag, setDrag] = useState<Drag>();
  const dragRef = useRef<Drag | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const sections = useRef<Record<'open' | 'done', HTMLUListElement | null>>({
    open: null,
    done: null,
  });
  const lastPointer = useRef<string>('mouse');
  // The click that ends a mouse drag must not start renaming.
  const dragged = useRef(false);

  useEffect(() => {
    setEditing(undefined);
    setDraft(false);
    setMenu(undefined);
  }, [id]);

  // While a touch drag is on, the page must not scroll under the finger.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const block = (event: TouchEvent) => {
      if (dragRef.current?.active) event.preventDefault();
    };
    element.addEventListener('touchmove', block, { passive: false });
    return () => element.removeEventListener('touchmove', block);
  }, [query.isSuccess]);

  if (query.isError)
    return (
      <p role="alert" className="list-view-empty">
        {t('This list is not available.')}
      </p>
    );
  if (!query.data) return null;
  const { list, items } = query.data;
  const open = items.filter((item) => item.doneAt === null);
  const done = items.filter((item) => item.doneAt !== null);
  const readOnly = list.deletedAt !== null;

  const toggle = (item: ListItem) =>
    run(() =>
      repo.updateListItem!(item.id, {
        doneAt: item.doneAt ? null : new Date().toISOString(),
      }),
    );
  const rename = (item: ListItem, text: string) => {
    setEditing(undefined);
    if (!text.trim()) return run(() => repo.deleteListItem!(item.id));
    if (text !== item.text)
      return run(() => repo.updateListItem!(item.id, { text }));
  };
  const remove = (item: ListItem) => {
    setEditing(undefined);
    setMenu(undefined);
    return run(() => repo.deleteListItem!(item.id));
  };
  const add = (text: string) => {
    if (!text.trim()) return;
    return run(() =>
      repo.createListItem!({
        id: crypto.randomUUID(),
        listId: list.id,
        text,
        position: nextPosition(items),
      }),
    );
  };

  const endDrag = () => {
    const current = dragRef.current;
    if (current?.timer) clearTimeout(current.timer);
    dragRef.current = undefined;
    setDrag(undefined);
    return current;
  };
  const startDrag = (current: Drag) => {
    const section = sections.current[current.done ? 'done' : 'open'];
    const rows = section?.querySelectorAll<HTMLElement>(
      ':scope > li[data-item-id]',
    );
    current.boxes = Array.from(rows ?? [], (row) => {
      const box = row.getBoundingClientRect();
      return { id: row.dataset.itemId!, top: box.top, height: box.height };
    });
    current.active = true;
    current.to = current.boxes.findIndex((box) => box.id === current.id);
    if (current.touch) navigator.vibrate?.(8);
    setDrag({ ...current });
  };
  const pointerDown = (event: ReactPointerEvent, item: ListItem) => {
    lastPointer.current = event.pointerType;
    if (readOnly || editing === item.id || draft) return;
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button, input')) return;
    const current: Drag = {
      id: item.id,
      done: item.doneAt !== null,
      pointerId: event.pointerId,
      touch: event.pointerType !== 'mouse',
      startY: event.clientY,
      active: false,
      boxes: [],
      dy: 0,
      to: 0,
    };
    if (current.touch)
      current.timer = setTimeout(() => {
        if (dragRef.current === current) startDrag(current);
      }, holdMs);
    dragRef.current = current;
  };
  const pointerMove = (event: ReactPointerEvent) => {
    const current = dragRef.current;
    if (!current || event.pointerId !== current.pointerId) return;
    const dy = event.clientY - current.startY;
    if (!current.active) {
      if (current.touch && Math.abs(dy) > scrollSlop) endDrag();
      else if (!current.touch && Math.abs(dy) > dragSlop) {
        (event.currentTarget as HTMLElement).setPointerCapture?.(
          event.pointerId,
        );
        startDrag(current);
      }
      if (!dragRef.current?.active) return;
    }
    const from = current.boxes.findIndex((box) => box.id === current.id);
    const self = current.boxes[from]!;
    const center = self.top + self.height / 2 + dy;
    let to = 0;
    current.boxes.forEach((box, index) => {
      if (index !== from && box.top + box.height / 2 < center) to += 1;
    });
    current.dy = dy;
    current.to = to;
    setDrag({ ...current });
  };
  const pointerUp = (event: ReactPointerEvent) => {
    const current = dragRef.current;
    if (!current || event.pointerId !== current.pointerId) return;
    endDrag();
    if (!current.active) return;
    dragged.current = true;
    setTimeout(() => (dragged.current = false));
    const section = current.done ? done : open;
    const from = section.findIndex((item) => item.id === current.id);
    const changes = moveItem(section, from, current.to);
    if (changes.length)
      void run(async () => {
        for (const change of changes)
          await repo.updateListItem!(change.id, { position: change.position });
      });
  };
  // The others make room for the dragged row as it passes them.
  const shift = (index: number, isDone: boolean) => {
    if (!drag?.active || drag.done !== isDone) return 0;
    const from = drag.boxes.findIndex((box) => box.id === drag.id);
    if (index === from) return drag.dy;
    const room =
      drag.boxes[from]!.height +
      (drag.boxes[1]
        ? drag.boxes[1].top - drag.boxes[0]!.top - drag.boxes[0]!.height
        : 0);
    if (from < index && index <= drag.to) return -room;
    if (drag.to <= index && index < from) return room;
    return 0;
  };

  const row = (item: ListItem, index: number) => (
    <ItemRow
      key={item.id}
      item={item}
      readOnly={readOnly}
      editing={editing === item.id}
      dragging={drag?.active === true && drag.id === item.id}
      reordering={drag?.active === true && drag.done === (item.doneAt !== null)}
      offset={shift(index, item.doneAt !== null)}
      edit={() => {
        if (!readOnly && !dragged.current) setEditing(item.id);
      }}
      toggle={() => void toggle(item)}
      rename={(text) => void rename(item, text)}
      remove={() => void remove(item)}
      cancel={() => setEditing(undefined)}
      next={() => setDraft(true)}
      menu={(event) => {
        event.preventDefault();
        // A long press on a phone reorders; only a real right-click opens
        // the menu.
        if (readOnly || lastPointer.current !== 'mouse') return;
        setMenu({
          id: item.id,
          anchor: event.currentTarget as HTMLElement,
          source: 'editor',
          point: { x: event.clientX, y: event.clientY },
        });
      }}
      pointer={{
        onPointerDown: (event) => pointerDown(event, item),
        onPointerMove: pointerMove,
        onPointerUp: pointerUp,
        onPointerCancel: () => endDrag(),
      }}
    />
  );
  const menuItem = menu && items.find((item) => item.id === menu.id);

  return (
    <div ref={root} className="list-view">
      <div className="list-view-scroll">
        <ListTitle
          key={list.id}
          title={list.title}
          readOnly={readOnly}
          autoFocus={focusTitle && !list.title}
          save={(title) =>
            title !== list.title &&
            run(() => repo.updateList!(list.id, { title }))
          }
          start={() => setDraft(true)}
        />
        <p className="list-view-count">
          {items.length === 1
            ? t('1 item')
            : t('{count} items', { count: items.length })}
        </p>
        <ul
          ref={(element) => {
            sections.current.open = element;
          }}
          className="list-items"
          data-dragging={(drag?.active && !drag.done) || undefined}
        >
          {open.map((item, index) => row(item, index))}
          {draft && (
            <DraftRow
              add={(text) => void add(text)}
              close={() => setDraft(false)}
            />
          )}
        </ul>
        {!open.length && !draft && !done.length && (
          <p className="list-view-empty">{t('No items yet.')}</p>
        )}
        {done.length > 0 && (
          <>
            <button
              type="button"
              className="list-done-toggle"
              aria-expanded={showDone}
              onClick={() => setShowDone(!showDone)}
            >
              {t('Completed ({count})', { count: done.length })}
              <ChevronDown aria-hidden="true" />
            </button>
            {showDone && (
              <ul
                ref={(element) => {
                  sections.current.done = element;
                }}
                className="list-items list-items-done"
                data-dragging={(drag?.active && drag.done) || undefined}
              >
                {done.map((item, index) => row(item, index))}
              </ul>
            )}
          </>
        )}
      </div>
      {!readOnly && (
        <button
          type="button"
          className="list-add"
          aria-label={t('New item')}
          title={t('New item')}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            setEditing(undefined);
            setDraft(true);
          }}
        >
          <Plus aria-hidden="true" />
        </button>
      )}
      {menu && menuItem && (
        <NoteMenu
          target={menu}
          label={t('Item actions')}
          close={() => setMenu(undefined)}
        >
          <MenuItem
            onClick={() => {
              setMenu(undefined);
              setEditing(menuItem.id);
            }}
          >
            {t('Rename')}
          </MenuItem>
          <MenuItem
            className="destructive"
            icon={<Trash2 aria-hidden="true" />}
            onClick={() => void remove(menuItem)}
          >
            {t('Delete')}
          </MenuItem>
        </NoteMenu>
      )}
    </div>
  );
}

function ListTitle({
  title,
  readOnly,
  autoFocus,
  save,
  start,
}: {
  title: string;
  readOnly: boolean;
  autoFocus?: boolean;
  save: (title: string) => unknown;
  start: () => void;
}) {
  const [value, setValue] = useState(title);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setValue(title);
  }, [title]);
  return (
    <input
      className="list-view-title"
      aria-label={t('List name')}
      placeholder={t('New List')}
      value={value}
      readOnly={readOnly}
      autoFocus={autoFocus}
      maxLength={200}
      onFocus={() => (focused.current = true)}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => {
        focused.current = false;
        save(value.trim());
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        save(value.trim());
        start();
      }}
    />
  );
}

function ItemRow({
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
  menu: (event: ReactMouseEvent) => void;
  pointer: Pick<
    HTMLAttributes<HTMLLIElement>,
    'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel'
  >;
}) {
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
            commit={(text, enter) => {
              if (escaped.current) {
                escaped.current = false;
                return;
              }
              rename(text);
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
}

function DraftRow({
  add,
  close,
}: {
  add: (text: string) => void;
  close: () => void;
}) {
  const [key, setKey] = useState(0);
  return (
    <li className="list-item list-item-draft">
      <span className="list-check" aria-hidden="true" />
      <ItemInput
        key={key}
        initial=""
        label={t('New item')}
        placeholder={t('New item')}
        commit={(text, enter) => {
          add(text);
          // Enter keeps going with the next item; leaving the field stops.
          if (enter && text.trim()) setKey(key + 1);
          else close();
        }}
        cancel={close}
      />
    </li>
  );
}

function ItemInput({
  initial,
  label,
  placeholder,
  commit,
  cancel,
}: {
  initial: string;
  label: string;
  placeholder?: string;
  commit: (text: string, enter: boolean) => void;
  cancel: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useLayoutEffect(() => {
    const input = ref.current!;
    input.focus({ preventScroll: true });
    input.scrollIntoView?.({ block: 'nearest' });
    const end = input.value.length;
    input.setSelectionRange(end, end);
  }, []);
  return (
    <input
      ref={ref}
      className="list-item-input"
      aria-label={label}
      placeholder={placeholder}
      defaultValue={initial}
      maxLength={2000}
      enterKeyHint="next"
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          done.current = true;
          commit(event.currentTarget.value, true);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          done.current = true;
          cancel();
        }
      }}
      onBlur={(event) => {
        if (done.current) return;
        done.current = true;
        commit(event.currentTarget.value, false);
      }}
    />
  );
}
