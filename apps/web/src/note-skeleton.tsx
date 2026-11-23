export function NoteListSkeleton() {
  return (
    <ul className="note-rows" aria-label="Loading notes" aria-busy="true">
      {Array.from({ length: 7 }, (_, index) => (
        <li className="skeleton-row" key={index} aria-hidden="true">
          <i />
          <i />
          <i />
        </li>
      ))}
    </ul>
  );
}

export function EditorSkeleton() {
  return (
    <article
      className="editor-skeleton"
      aria-label="Loading note"
      aria-busy="true"
    >
      <div className="editor-toolbar" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <div className="editor-content" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
      <footer className="editor-footer" aria-hidden="true">
        <i />
      </footer>
    </article>
  );
}
