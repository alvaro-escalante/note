import { t } from '../../shared/i18n/i18n.js';
import { placementKey } from './positions.js';
import { SmartFields } from './smart-fields.js';
import { labels, nameLabels } from './model.js';

import { useSidebar } from './hooks/use-sidebar.js';

/** The form under the toolbar: create, rename, move or delete. */
export const SidebarForm = () => {
  const {
    editor,
    formError,
    editorId,
    sectionsInOrder,
    pending,
    moveDestinations,
    submit,
    closeEditor,
    tags,
  } = useSidebar();
  if (!editor) return null;
  let title: string;
  if (editor.mode === 'delete')
    title = t('Delete {kind}', { kind: labels[editor.target.kind] });
  else if (editor.mode === 'move')
    title = t('Move {name}', { name: editor.folder.name });
  else
    title = t(editor.mode === 'create' ? 'New {kind}' : 'Edit {kind}', {
      kind: labels[editor.kind],
    });
  const submitLabels = { delete: t('Delete'), move: t('Move') };
  const destinations =
    editor.mode === 'move' ? moveDestinations(editor.folder) : [];
  return (
    <form
      className="sidebar-form"
      id={editorId}
      aria-label={title}
      onSubmit={submit}
    >
      <strong>{title}</strong>
      <fieldset disabled={pending}>
        {editor.mode === 'delete' && (
          <>
            <p>Delete “{editor.name}”?</p>
            {editor.target.kind === 'section' && (
              <p>
                {t('Its folders and smart folders will become unsectioned.')}
              </p>
            )}
            {editor.target.kind === 'tag' && (
              <p>{t('It will be removed from every note that has it.')}</p>
            )}
            {editor.target.kind === 'folder' && (
              <p>{t('Its notes and child folders will move up one level.')}</p>
            )}
          </>
        )}
        {editor.mode !== 'delete' &&
          (editor.mode === 'move' ? (
            <label>
              Destination
              <select
                name="destination"
                defaultValue={placementKey(editor.folder)}
              >
                {destinations.map(({ label, placement }) => (
                  <option
                    key={placementKey(placement)}
                    value={placementKey(placement)}
                  >
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <label>
                <span className="sr-only">{t('Name')}</span>
                <input
                  name="name"
                  autoComplete="off"
                  placeholder={nameLabels[editor.kind]}
                  required
                  maxLength={200}
                  defaultValue={editor.name}
                />
              </label>
              {editor.kind === 'smart' && (
                <SmartFields
                  sections={sectionsInOrder}
                  tags={tags}
                  sectionId={editor.placement?.sectionId}
                  filter={editor.filter}
                />
              )}
            </>
          ))}
        {formError && <p role="alert">{formError}</p>}
        <div className="sidebar-form-actions">
          <button type="submit">
            {editor.mode === 'delete' || editor.mode === 'move'
              ? submitLabels[editor.mode]
              : t('Save')}
          </button>
          <button type="button" onClick={closeEditor}>
            {t('Cancel')}
          </button>
        </div>
      </fieldset>
    </form>
  );
};
