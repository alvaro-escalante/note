export const isPhoneLayout = () =>
  !!window.matchMedia?.('(max-width: 760px)').matches;
