import branding from '../../../../desktop/src/shared/branding.json' with { type: 'json' };
import {
  ChevronLeft,
  ChevronRight,
  PanelLeft,
  Rows3,
  Search,
} from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import { t } from '../../shared/i18n/i18n.js';
import { AttachmentsIcon } from '../../features/attachments/attachments-icon.js';
import type { usePanes } from '../panes.js';

type Panes = ReturnType<typeof usePanes.getState>;

const mobileBackLabel = (pane: Panes['mobile'], kind?: string) => {
  if (pane !== 'editor') return t('Folders');
  return kind === 'list' ? t('Lists') : t('Notes');
};

/** The bar across the top: pane toggles, Back/Forward, Attachments, search. */
export const AppBar = ({
  panes,
  kind,
  canBack,
  canForward,
  travel,
  attachments,
  menu,
  searchInput,
  search,
  changeSearch,
}: {
  panes: Panes;
  /** What the route shows: note, list, attachments. */
  kind?: string;
  canBack: boolean;
  canForward: boolean;
  travel: (by: -1 | 1) => void;
  /** Set where attachments are kept: the Attachments toggle. */
  attachments?: { open: boolean; toggle: () => void };
  /** The "..." menu. */
  menu: ReactNode;
  searchInput: RefObject<HTMLInputElement | null>;
  search: string;
  changeSearch: (value: string) => void;
}) => (
  <header className="app-bar">
    <strong className="app-brand">
      <img src="/icon-192.png" alt="" width={28} height={28} />
      {branding.APP_NAME}
    </strong>
    <div
      className="toolbar-group desktop-toggle"
      role="group"
      aria-label="Panes"
    >
      <button
        className="toolbar-icon"
        aria-label="Sidebar"
        title="Sidebar"
        aria-pressed={panes.sidebar}
        onClick={() => panes.toggle('sidebar')}
      >
        <PanelLeft aria-hidden="true" />
      </button>
      <button
        className="toolbar-icon"
        aria-label={t('Note list')}
        title={t('Note list')}
        aria-pressed={panes.list}
        onClick={() => panes.toggle('list')}
      >
        <Rows3 aria-hidden="true" />
      </button>
    </div>
    <div
      className="toolbar-group desktop-toggle"
      role="group"
      aria-label={t('Note history')}
    >
      <button
        className="toolbar-icon"
        aria-label={t('Back')}
        title={t('Back')}
        disabled={!canBack}
        onClick={() => travel(-1)}
      >
        <ChevronLeft aria-hidden="true" />
      </button>
      <button
        className="toolbar-icon"
        aria-label={t('Forward')}
        title={t('Forward')}
        disabled={!canForward}
        onClick={() => travel(1)}
      >
        <ChevronRight aria-hidden="true" />
      </button>
    </div>
    <button
      className="mobile-back"
      onClick={() => panes.show(panes.mobile === 'editor' ? 'list' : 'sidebar')}
      hidden={panes.mobile === 'sidebar'}
      aria-label={
        panes.mobile === 'editor' ? t('Back to notes') : t('Back to folders')
      }
    >
      <ChevronLeft aria-hidden="true" />
      {mobileBackLabel(panes.mobile, kind)}
    </button>
    {attachments && (
      <div className="toolbar-group">
        <button
          className="toolbar-icon"
          aria-label={t('Attachments')}
          title={t('Attachments')}
          aria-pressed={attachments.open}
          onClick={attachments.toggle}
        >
          <AttachmentsIcon />
        </button>
      </div>
    )}
    {menu}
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
  </header>
);
