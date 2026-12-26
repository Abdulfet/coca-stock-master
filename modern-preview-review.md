# Active Pages ERP — modern workspace review

This is an **independent, default-off** review feature for the active /kora-stock-warehouse/ app. The existing ERP login and operational shell are unchanged. When explicitly enabled in a reviewed staging configuration, the canonical login shows a separate preview link. The preview loads no legacy scripts and does not inspect or modify legacy session, offline queue, count history, ledger, or draft keys.

- Identity: verified Supabase Auth email/password, phone OTP, Google PKCE. Each provider is disabled until configured. Authentication requests use the publishable frontend key only; never embed service-role credentials.
- Organization paths: create an organization and its default warehouse, accept a secure invitation link, or create a profile without an organization. The reviewed API does not persist industry/currency or commercial personal-account modes; no unsupported fields or fake marketplace are presented. Invitation tokens use the server's secure long format, not a fabricated six-digit code.
- Workspace/account switching: immediate DOM clearing, request epoch checks, current-account verification, scoped bridge rotation/end, and realtime cleanup. Account tokens are held in memory only; refresh/reload and OAuth redirects require re-authentication. Only ephemeral PKCE verifier keys and nonsecret display preferences can use tab storage.
- Scope: metadata-only preview. No stock/sales/credit/receipt operations, operational RPCs, offline queue producer, or legacy token reuse.
- Hosting: the dedicated preview uses a strict CSP, locally pinned Supabase SDK, HTTPS on the current Pages path, and no cross-site cutover routing. The existing service worker continues caching only its pinned legacy shell and explicitly excludes preview authentication/callback routes.

The fictional database reference in review/coca-auth/ is not the actual production adapter or a migration to apply. The real backend, provider settings, backup/restore and live data must be verified separately before activation. Client and server release switches remain disabled. No production deploy is authorized by this review.
