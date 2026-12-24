# KoraStock Pages cutover

Use https://korastock-v24.vercel.app/ for new business. Sign in again with the same account, select the same warehouse and check the most recent document, on-hand stock and labor rate. Never re-enter posted documents. Local settings are separate. Install the new PWA from the canonical site.

የአዲሱ አፕ አድራሻ https://korastock-v24.vercel.app/ ነው። በነባሩ መለያ ይግቡ። መጋዘኑን፣ የመጨረሻውን ሰነድ፣ ቀሪ ዕቃና የኩንታል ተመን ያመሳክሩ። የተመዘገበውን ሰነድ አይድገሙ።

## Devices needing review

- Open https://abdulfet.github.io/coca-stock-master/#recovery in the original browser profile or installation to review local data. Keep site data and close other tabs. An older installed client may need to reconnect and reload to pick up the new worker.
- Finish pending work in every warehouse on that device. For uncertain outcomes reconcile the posted document and balances with the administrator before retrying. If the saved queue or drafts are unreadable, retain them and escalate. Never clear storage to make the redirect work.
- In the old menu use **Move to the new KoraStock**. Review each warehouse's optional encrypted count history and manual item weights. Save the file and separate code privately before switching. Import via **Move to KoraStock** on the destination after selecting the same account and warehouse. Check the preview before confirming. The file contains no credentials or unposted documents.
- Avoid parallel entry on both sites. Browser storage, settings and installation state are separate. A clean device cannot certify work on other devices.

## Operations

The fixed Pages route accepts only the expected release protocol on the canonical site. It forwards only a language hint. A missing or incompatible release, unavailable storage, offline state or unreviewed work keeps the original UI available. The receiving app continues to use the same Supabase project. There is no database copy or schema change.

For rollback, pause new entries, reconcile queues on both sites and use the recovery link. Revert the Pages routing commit first and verify the Pages workflow and shell digest. If needed restore the previous Vercel release after Pages is healthy. Do not restore or replay the stock ledger to roll back a web release.
