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
            onChange={(event) => setText(event.target.value)}
          />
          {matching.slice(0, 10).map((tag) => (
            <button
              disabled={disabled}
              key={tag.id}
              onClick={() => {
                change(tag.id, true);
                setShow(false);
                setText('');
              }}
            >
              #{tag.name}
            </button>
          ))}
          {text.trim() &&
            !tags.some(
              (tag) => tag.name.toLowerCase() === text.trim().toLowerCase(),
            ) && (
              <button
                disabled={disabled}
                onClick={() => {
                  add(text.trim());
                  setShow(false);
                  setText('');
                }}
              >
                Create #{text.trim()}
              </button>
            )}
        </div>
      )}
    </div>
  );
};
