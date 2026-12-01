// Written by scripts/docs-images.ts: the docs' screenshots (copied into assets/docs), for the Manual page.
import shot0 from '../assets/docs/architecture-dark.svg';
import shot1 from '../assets/docs/architecture-light.svg';
import shot2 from '../assets/docs/dash-agents.svg';
import shot3 from '../assets/docs/dash-inbox.svg';
import shot4 from '../assets/docs/dash-logs.svg';
import shot5 from '../assets/docs/dash-memory.svg';
import shot6 from '../assets/docs/dash-outbox.svg';
import shot7 from '../assets/docs/dash-runs.svg';
import shot8 from '../assets/docs/desktop-accounts.png';
import shot9 from '../assets/docs/desktop-approvals.png';
import shot10 from '../assets/docs/desktop-dmg.png';
import shot11 from '../assets/docs/desktop-notifications.png';
import shot12 from '../assets/docs/tui-sedge-inbox.svg';
import shot13 from '../assets/docs/tui.svg';

/** By file name, as the docs' Markdown names them (`./screenshots/<name>`). */
export const DOCS_IMAGES: Record<string, typeof shot0> = {
    "architecture-dark.svg": shot0,
    "architecture-light.svg": shot1,
    "dash-agents.svg": shot2,
    "dash-inbox.svg": shot3,
    "dash-logs.svg": shot4,
    "dash-memory.svg": shot5,
    "dash-outbox.svg": shot6,
    "dash-runs.svg": shot7,
    "desktop-accounts.png": shot8,
    "desktop-approvals.png": shot9,
    "desktop-dmg.png": shot10,
    "desktop-notifications.png": shot11,
    "tui-sedge-inbox.svg": shot12,
    "tui.svg": shot13,
};
