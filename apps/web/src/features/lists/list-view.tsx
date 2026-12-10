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
import type { ListItem } from '../../data/repository.js';
import { MenuItem } from '../../shared/menu/menu.js';
import { NoteMenu, type NoteMenuTarget } from '../notes/note-menu.js';
import { t } from '../../shared/i18n/i18n.js';
import { nextPosition, placeItem } from './order.js';
import './lists.css';
import { useRepository } from '../../data/hooks/use-repository.js';
import { holdMs } from '../notes/row-drag.js';

/** Mouse: drag this far to start reordering. */
const dragSlop = 5;
/** Touch: moving this far before the hold ends is a scroll. */
const scrollSlop = 8;

type Box = { id: string; top: number; height: number };
type Drag = {
  id: string;
  pointerId: number;
  touch: boolean;
  startY: number;
  active: boolean;
  timer?: ReturnType<typeof setTimeout>;
  /** Open rows then completed rows, measured when the drag starts. */
  boxes: Box[];
  /** How many of the boxes are open items. */
  openCount: number;
  /** Middle of the Completed header: above it is open, below completed. */
  header?: number;
  /** Space a row takes in the list, gap included. */
  room: number;
  dy: number;
  /** Where the row lands, counted in the combined boxes. */
  to: number;
  /** Lands among the completed items: ticks it (or unticks it, above). */
  toDone: boolean;
};

export const ListView = ({
  id,
  focusTitle,
  onError,
}: {
  id: string;
  /** A new, empty list: start in its title. */
  focusTitle?: boolean;
  onError: (error: unknown) => void;
}) => {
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
  const doneHeader = useRef<HTMLButtonElement>(null);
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
  const measure = (section: HTMLUListElement | null) =>
    Array.from(
      section?.querySelectorAll<HTMLElement>(':scope > li[data-item-id]') ?? [],
      (row): Box => {
        const box = row.getBoundingClientRect();
        return { id: row.dataset.itemId!, top: box.top, height: box.height };
      },
    );
  const startDrag = (current: Drag) => {
    const openBoxes = measure(sections.current.open);
    current.boxes = [...openBoxes, ...measure(sections.current.done)];
    current.openCount = openBoxes.length;
    const header = doneHeader.current?.getBoundingClientRect();
    current.header = header ? header.top + header.height / 2 : undefined;
    const from = current.boxes.findIndex((box) => box.id === current.id);
    const self = current.boxes[from];
    if (!self) return;
    const [first, second] = current.boxes;
    const gap =
      first && second && current.openCount !== 1
        ? Math.max(0, second.top - first.top - first.height)
        : 8;
    current.room = self.height + gap;
    current.active = true;
    current.to = from;
    current.toDone = from >= current.openCount;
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
      pointerId: event.pointerId,
      touch: event.pointerType !== 'mouse',
      startY: event.clientY,
      active: false,
      boxes: [],
      openCount: 0,
      room: 0,
      dy: 0,
      to: 0,
      toDone: item.doneAt !== null,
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
    const openOthers = current.openCount - (from < current.openCount ? 1 : 0);
    current.dy = dy;
    current.to = to;
    current.toDone =
      current.header !== undefined &&
      (to > openOthers || (to === openOthers && center > current.header));
    setDrag({ ...current });
  };
  const pointerUp = (event: ReactPointerEvent) => {
    const current = dragRef.current;
    if (!current || event.pointerId !== current.pointerId) return;
    endDrag();
    if (!current.active) return;
    dragged.current = true;
    setTimeout(() => (dragged.current = false));
    const moved = items.find((item) => item.id === current.id);
    if (!moved) return;
    const target = (current.toDone ? done : open).filter(
      (item) => item.id !== moved.id,
    );
    const openOthers = open.filter((item) => item.id !== moved.id).length;
    const index = current.toDone ? current.to - openOthers : current.to;
    const changes = placeItem(target, moved, Math.max(0, index));
    const wasDone = moved.doneAt !== null;
    // Dragging across the Completed header ticks or unticks the item.
    const doneAt =
      wasDone === current.toDone
        ? undefined
        : current.toDone
          ? new Date().toISOString()
          : null;
    const own = changes.find((change) => change.id === moved.id);
    if (!changes.length && doneAt === undefined) return;
    void run(async () => {
      if (own || doneAt !== undefined)
        await repo.updateListItem!(moved.id, {
          ...(own && { position: own.position }),
          ...(doneAt !== undefined && { doneAt }),
        });
      for (const change of changes)
        if (change.id !== moved.id)
          await repo.updateListItem!(change.id, { position: change.position });
    });
  };
  // The others make room for the dragged row as it passes them, and the
  // Completed header moves when the row changes section.
  const shift = (index: number, isDone: boolean) => {
    if (!drag?.active) return 0;
    const at = isDone ? drag.openCount + index : index;
    const from = drag.boxes.findIndex((box) => box.id === drag.id);
    if (at === from) return drag.dy;
    if (from < at && at <= drag.to) return -drag.room;
    if (drag.to <= at && at < from) return drag.room;
    return 0;
  };
  const headerShift = () => {
    if (!drag?.active) return 0;
    const from = drag.boxes.findIndex((box) => box.id === drag.id);
    const fromDone = from >= drag.openCount;
    return fromDone === drag.toDone ? 0 : fromDone ? drag.room : -drag.room;
  };

  const row = (item: ListItem, index: number) => (
    <ItemRow
      key={item.id}
      item={item}
      readOnly={readOnly}
      editing={editing === item.id}
      dragging={drag?.active === true && drag.id === item.id}
      reordering={drag?.active === true}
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
          data-dragging={drag?.active || undefined}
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
              ref={doneHeader}
              type="button"
              className="list-done-toggle"
              data-dragging={drag?.active || undefined}
              style={
                headerShift()
                  ? { transform: `translateY(${headerShift()}px)` }
                  : undefined
              }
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
                data-dragging={drag?.active || undefined}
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
};

const ListTitle = ({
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
}) => {
  const [value, setValue] = useState(title);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setValue(title);
  }, [title]);
  // Leaving the list while typing its name (the phone's back gesture) gives
  // no blur: save it as the field goes away.
  const field = useRef<HTMLInputElement>(null);
  const latest = useRef({ value, save });
  latest.current = { value, save };
  useEffect(() => {
    const input = field.current;
    return () => {
      setTimeout(() => {
        if (!focused.current || !input || input.isConnected) return;
        focused.current = false;
        latest.current.save(latest.current.value.trim());
      });
    };
  }, []);
  return (
    <input
      ref={field}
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
};

const ItemRow = ({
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
};

const DraftRow = ({
  add,
  close,
}: {
  add: (text: string) => void;
  close: () => void;
}) => {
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
};

const ItemInput = ({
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
}) => {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const latest = useRef(commit);
  latest.current = commit;
  useLayoutEffect(() => {
    const input = ref.current!;
    input.focus({ preventScroll: true });
    input.scrollIntoView?.({ block: 'nearest' });
    const end = input.value.length;
    input.setSelectionRange(end, end);
    // Leaving the list mid-item (the phone's back gesture) gives no blur:
    // keep what was typed once the field has really gone (not a StrictMode
    // re-run, which keeps it in the page).
    return () => {
      setTimeout(() => {
        if (done.current || input.isConnected) return;
        done.current = true;
        latest.current(input.value, false);
      });
    };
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
};
