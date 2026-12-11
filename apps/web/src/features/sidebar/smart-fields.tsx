import { type SmartFilter } from '@note/shared';
import type { Section, Tag } from '../../data/repository.js';
import { t } from '../../shared/i18n/i18n.js';

export const dateInput = (instant?: string) => {
  if (!instant) return '';
  const date = new Date(instant);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local
    .toISOString()
    .slice(0, 23)
    .replace(/(?:\.000|(\.\d*?[1-9])0+)$/, '$1');
};

export const readRange = (
  data: FormData,
  key: 'edited' | 'created',
  initial?: SmartFilter,
) => {
  const read = (edge: 'from' | 'to') => {
    const value = String(data.get(`${key}-${edge}`) ?? '');
    if (!value) return undefined;
    const original = initial?.[key]?.[edge];
    return original &&
      new Date(dateInput(original)).getTime() === new Date(value).getTime()
      ? original
      : new Date(value).toISOString();
  };
  const from = read('from');
  const to = read('to');
  return from || to ? { from, to } : undefined;
};

export const SmartFields = ({
  sections,
  tags,
  sectionId,
  filter,
}: {
  sections: Section[];
  tags: Tag[];
  sectionId?: string | null;
  filter?: SmartFilter;
}) => {
  const unavailable =
    filter?.tags?.filter((id) => !tags.some((tag) => tag.id === id)) ?? [];
  return (
    <>
      <label>
        Section
        <select name="section" defaultValue={sectionId ?? ''}>
          <option value="">{t('Unsectioned')}</option>
          {sections.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Contains text{' '}
        <input name="text" maxLength={500} defaultValue={filter?.text} />
      </label>
      <label>
        {t('Pinned state')}
        <select
          name="pinned"
          defaultValue={
            filter?.pinned === undefined ? '' : String(filter.pinned)
          }
        >
          <option value="">{t('Any')}</option>
          <option value="true">{t('Pinned only')}</option>
          <option value="false">{t('Unpinned only')}</option>
        </select>
      </label>
      <fieldset>
        <legend>{t('Require all selected tags')}</legend>
        {!tags.length && !unavailable.length && <span>{t('No tags yet')}</span>}
        {tags.map(({ id, name }) => (
          <label key={id}>
            <input
              type="checkbox"
              name="tags"
              value={id}
              defaultChecked={filter?.tags?.includes(id)}
            />{' '}
            {name}
          </label>
        ))}
        {unavailable.map((id) => (
          <label key={id}>
            <input type="checkbox" name="tags" value={id} defaultChecked />{' '}
            Unavailable tag ({id})
          </label>
        ))}
      </fieldset>
      {(['created', 'edited'] as const).map((key) => (
        <fieldset key={key}>
          <legend>
            {key === 'created' ? 'Created' : 'Edited'} (local time)
          </legend>
          <label>
            From{' '}
            <input
              type="datetime-local"
              step="0.001"
              name={`${key}-from`}
              defaultValue={dateInput(filter?.[key]?.from)}
            />
          </label>
          <label>
            To{' '}
            <input
              type="datetime-local"
              step="0.001"
              name={`${key}-to`}
              defaultValue={dateInput(filter?.[key]?.to)}
            />
          </label>
        </fieldset>
      ))}
    </>
  );
};
