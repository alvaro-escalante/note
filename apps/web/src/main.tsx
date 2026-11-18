import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app.js';
import { RepositoryProvider } from './data/context.js';
import { LocalRepository } from './data/localRepository.js';
import './styles.css';

const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: 5000, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
});
const repository = new LocalRepository();

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <RepositoryProvider repository={repository}>
      <BrowserRouter>
        <App local={repository} />
      </BrowserRouter>
    </RepositoryProvider>
  </QueryClientProvider>,
);
