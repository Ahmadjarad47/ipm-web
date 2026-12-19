export const environment = {
  production: false,
  /** Same origin: the dev server proxies `/api` to the backend (proxy.conf.json), a reverse proxy does in production. */
  apiBaseUrl: '/api/v1',
  timeZone: 'Asia/Riyadh',
  /** Screens whose API does not exist yet are hidden, not broken. `attachments` is the project-level tab (no API yet); work-item attachments are always on. */
  features: { attachments: false, approverReassign: false },
};
