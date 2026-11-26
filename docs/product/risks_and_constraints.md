# Creator studio: risks and constraints

| Area | Constraint | How the design handles it |
|---|---|---|
| Billing | Agent SDK usage on the creator's own machine, signed in with their Claude plan, draws from the plan's limits. Products offered to other people should use API keys, and offering claude.ai sign-in in a third-party product needs Anthropic's approval. | Local-only app; each person runs it on their own machine with their own sign-in; no hosted version. API-key environment variables are removed for agent runs, as in `bin/start-agent`. |
| Plan limits | Long agent sessions plus image-heavy steps (contact sheets, frame checks) use a lot of plan usage. | Smaller contact sheets, cached scans, only re-render changed shots; usage shown in the UI. Heavy use may need a higher plan. |
| YouTube access | Uploading and analytics need a Google Cloud project with the YouTube Data and Analytics APIs and an OAuth consent screen. While the consent screen is in "Testing", refresh tokens expire after 7 days. | Setup guide in phase 4; tokens in the macOS Keychain; clear "reconnect YouTube" prompt when a token expires. Each user creates their own OAuth client. |
| Upload quota | The YouTube Data API has daily quotas per project. | Uploads are occasional; quota errors surface clearly and retry the next day. |
| Data validity | A small channel has few videos, so comparisons are noisy. | Confidence labels and sample sizes on every insight; experiments change one thing at a time. |
| Privacy | Agent sees frames, transcripts and analytics; these reach Anthropic as part of prompts. Analytics data stays in the local DB. | Documented in the README; no third-party analytics; `studio.db` lives in the media workspace, outside the repo. |
| Safety of actions | Publishing and deleting are irreversible or public. | Publish gate; uploads default to private; the agent never deletes media; the storage screen only clears `_working/` without asking, and deleting a project needs confirmation. |
| Disk space | 4K renders and their caches take gigabytes per project (one 10-minute video used about 4 GB of cache plus a 3 GB export). | Free-space check before renders; per-project sizes on the storage screen; archive clears working files. |
| Platform rules | Thumbnails and metadata must follow YouTube policies (no misleading thumbnails, no keyword stuffing). | Packaging prompts follow YouTube's metadata policies; the creator approves every package. |
