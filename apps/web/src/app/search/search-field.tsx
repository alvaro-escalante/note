import { Search } from 'lucide-react';
import { t } from '../../shared/i18n/i18n.js';
import { useWorkspace } from '../hooks/use-workspace.js';

/**
 * Search notes: in the app bar, or on phones at the top of the notes
 * column, where it scrolls away under the folder header.
 */
export const SearchField = () => {
  const { panes, searchInput, search, changeSearch } = useWorkspace();
  return (
    <label className="search-pill" data-list-hidden={!panes.list}>
      <Search aria-hidden="true" />
      <input
        ref={searchInput}
        aria-label={t('Search notes')}
        type="search"
        maxLength={500}
        placeholder={t('Search notes')}
        value={search}
        onChange={(event) => changeSearch(event.target.value)}
      />
    </label>
  );
};
