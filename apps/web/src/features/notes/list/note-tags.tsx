import { ChevronDown, Tag as TagIcon } from 'lucide-react';
import { useState } from 'react';
import { type NoteSummary, type Tag } from '../../../data/repository.js';
import { MenuItem } from '../../../shared/menu/menu.js';
import { t } from '../../../shared/i18n/i18n.js';

export const NoteTags = ({
  note,
  tags,
  disabled,
  change,
  add,
}: {
  note: NoteSummary;
  tags: Tag[];
  disabled: boolean;
  change: (id: string, attached: boolean) => void;
  add: (name: string) => void;
}) => {
  const [text, setText] = useState('');
  const [show, setShow] = useState(false);
  const attached = tags.filter((tag) => note.tagIds.includes(tag.id));
  const matching = tags.filter(
    (tag) =>
      !note.tagIds.includes(tag.id) &&
      tag.name.toLowerCase().includes(text.trim().toLowerCase()),
  );
  const name = text.trim();
  const existing = tags.find(
    (tag) => tag.name.toLowerCase() === name.toLowerCase(),
  );
  const done = () => {
    setShow(false);
    setText('');
  };
  const attach = (id: string) => {
    change(id, true);
    done();
  };
  const create = () => {
    add(name);
    done();
  };
  /** Enter: the tag of exactly that name, or a new one. */
  const submit = () => {
    if (disabled || !name) return;
    if (!existing) create();
    else if (note.tagIds.includes(existing.id)) done();
    else attach(existing.id);
  };
  return (
    <div className="note-tags">
      <MenuItem
        className="note-menu-tag-toggle"
        disabled={disabled}
        aria-expanded={show}
        onClick={() => setShow(!show)}
        icon={<TagIcon aria-hidden="true" />}
        trailing={
          <ChevronDown aria-hidden="true" className="note-menu-chevron" />
        }
      >
        {t('Add tag')}
      </MenuItem>
      {attached.length > 0 && (
        <div className="note-tag-chips">
          {attached.map((tag) => (
            <button
              key={tag.id}
              disabled={disabled}
              aria-label={t('Remove tag {name}', { name: tag.name })}
              onClick={() => change(tag.id, false)}
            >
              #{tag.name} ×
            </button>
          ))}
        </div>
      )}
      {show && (
        <div className="tag-picker">
          <input
            aria-label={t('Find or create tag')}
            placeholder={t('Find or create tag')}
            value={text}
            maxLength={200}
            enterKeyHint="done"
            // Opening the picker goes straight to typing.
            autoFocus
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing)
                return;
              event.preventDefault();
              submit();
            }}
          />
          {matching.slice(0, 10).map((tag) => (
            <button
              disabled={disabled}
              key={tag.id}
              onClick={() => attach(tag.id)}
            >
              #{tag.name}
            </button>
          ))}
          {name && !existing && (
            <button disabled={disabled} onClick={create}>
              Create #{name}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
