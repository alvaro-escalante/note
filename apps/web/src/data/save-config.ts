export const saveTiming = {
  draftIdleMs: 1000,
  draftRetryMs: 5000,
  pushIdleMs: 10_000,
  pushMaxWaitMs: 60_000,
  remoteApplyIdleMs: 2000,
  contentIdleTimeoutMs: 200,
  pullEditIdleMs: 750,
} as const;
