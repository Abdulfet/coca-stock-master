# KoraStock — active Pages application

Use **https://abdulfet.github.io/kora-stock-warehouse/** for new business. This is the active web application. Sign in with the existing account in the original browser/device, choose the correct warehouse, and confirm the latest posted document, on-hand stock and labor rate. Never re-enter already posted documents.

የአሁኑ የስራ አፕ አድራሻ https://abdulfet.github.io/kora-stock-warehouse/ ነው። በነባሩ መለያ ይግቡ፤ መጋዘኑን፣ የመጨረሻውን ሰነድ፣ ቀሪ ዕቃና የኩንታል ተመን ያመሳክሩ። የተመዘገበውን ሰነድ አይድገሙ።

## Device recovery
- Open the same address with `#recovery` in the original browser profile or installation to review local work. Keep browser/site data, close duplicate tabs, and reconnect/reload normally for the updated worker. Do not clear storage or uninstall an older PWA before confirming pending work.
- Finish pending work in every warehouse and account on that device. For uncertain outcomes reconcile the posted document and balances with an administrator before retrying. Unreadable storage is a recovery issue; retain it and escalate instead of clearing it.
- The menu's **Device data recovery** provides optional encrypted export/import of eligible local count history and manual item weights. Use the same verified account and warehouse, keep the file and recovery code separately and privately, and review import before confirming. Files omit credentials, sessions and unposted documents; they are not a complete backup of the stock database.
- Devices and browser profiles have independent local drafts/queues. A clean device cannot certify work on other devices.

## Operations
The Pages app no longer automatically switches to another address or reads another site's release descriptor. The existing Pages storage origin, API endpoint, authorization, queue/draft keys and service-worker scope are preserved. No database copy or migration is involved. GitHub Pages publication is the main-branch workflow: verify client regressions and shell digest before staging only public PWA files. For rollback pause new entries and reconcile local queues first; do not restore or replay the ledger to roll back a static client.
