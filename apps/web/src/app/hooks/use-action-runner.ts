import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { errorText, unauthorized } from '../../shared/errors.js';

/**
 * Runs the workspace's changes one at a time and shows what failed. A 401
 * marks the session expired, which asks to sign in again.
 */
export const useActionRunner = () => {
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  /** Shows why something failed; a lost session asks to sign in. */
  const fail = (failure: unknown) => {
    setError(errorText(failure));
    if (unauthorized(failure)) setExpired(true);
  };
  const actions = useMutation({
    mutationFn: (operation: () => Promise<unknown>) => operation(),
    onError: fail,
  });
  const run = (operation: () => Promise<unknown>) => {
    setError('');
    actions.mutate(operation);
  };
  return {
    error,
    setError,
    expired,
    setExpired,
    fail,
    run,
    pending: actions.isPending,
  };
};
