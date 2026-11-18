import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app.js';
import { RepositoryProvider } from './data/context.js';
import { ApiRepository } from './data/repository.js';
import './styles.css';

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 5000 } },
});

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <RepositoryProvider repository={new ApiRepository()}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </RepositoryProvider>
  </QueryClientProvider>,
);
