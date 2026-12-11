/** Previous / Next under search results, 50 per page. */
export const SearchPager = ({
  page,
  hasNext,
  go,
}: {
  page: number;
  hasNext: boolean;
  go: (page: number) => void;
}) => (
  <div className="inline-form">
    <button disabled={page === 0} onClick={() => go(page - 1)}>
      Previous
    </button>
    <button disabled={!hasNext} onClick={() => go(page + 1)}>
      Next
    </button>
  </div>
);
