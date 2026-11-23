import { LocalRepository } from './localRepository.js';
import { createTextIndex } from './localContent.js';
import type { SearchReply, SearchRequest } from './search-client.js';

let source:
  | {
      database: string;
      revision: string;
      repo: LocalRepository;
      index: ReturnType<typeof createTextIndex>;
    }
  | undefined;
const reply = (response: SearchReply) => globalThis.postMessage(response);

globalThis.onmessage = ({ data }: MessageEvent<SearchRequest>) => {
  const { id, database, revision, query, offset } = data;
  if (source?.database !== database || source.revision !== revision) {
    source?.repo.close();
    source = {
      database,
      revision,
      repo: new LocalRepository(undefined, database),
      index: createTextIndex(),
    };
  }
  void source.repo.searchLocal(query, offset, revision, source.index).then(
    (hits) => reply({ id, hits }),
    (error: unknown) =>
      reply({
        id,
        error: error instanceof Error ? error.message : 'Local search failed.',
      }),
  );
};
