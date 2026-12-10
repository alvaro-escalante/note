/** A store subscription that never fires, for hooks that are switched off. */
export const noSubscription = () => () => {};
