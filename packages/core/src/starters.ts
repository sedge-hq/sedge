/**
 * Things to make, to start from: prompts that each made a good app, dashboard or workflow,
 * offered where you make one ("New app" and "New dashboard" in the desktop app, `/sedge
 * starters` in the terminal). Each says what it should look, feel and sound like, since that's what makes the
 * difference.
 */
export interface Starter {
    /** A few words, for a menu. */
    readonly title: string;
    /** What it is, in a line. */
    readonly detail: string;
    /** An emoji for it, as apps have. */
    readonly icon: string;
    /** What's sent to sedge. */
    readonly prompt: string;
}

/** Short, editable first messages. Choosing one leaves it in the composer. */
export const FIRST_STEPS = [
    {
        title: 'Plan my day',
        detail: 'Turn a list of things to do into a realistic schedule.',
        icon: 'check',
        prompt: 'Help me plan my day. Ask what I need to get done and how much time I have, then suggest a schedule with breaks.',
    },
    {
        title: 'Watch for a change',
        detail: 'Get a heads-up when a price drops or a page changes.',
        icon: 'signal',
        prompt: 'Help me set up a signal. Ask which page to watch, what change matters to me and where to let me know.',
    },
    {
        title: 'Build a habit tracker',
        detail: 'Make a small app with daily check-ins and a weekly view.',
        icon: 'grid',
        prompt: 'Make me a habit tracker app. Let me add habits, check them off for today, undo a check-in and review the last seven days. Keep my entries in records.',
    },
    {
        title: 'Automate a routine',
        detail: 'Turn a weekly task into a workflow that runs for you.',
        icon: 'workflow',
        prompt: 'Help me turn a task I repeat into a workflow. Ask what starts it, which steps I usually follow and what I want to receive at the end.',
    },
] as const;

/** Quiet sounds, started the way WebKit allows: said once, used by the prompts that want sound. */
const SOUNDS =
    'Small, quiet sounds synthesized with Web Audio, started on the first click or key press, with a sound toggle.';

export const APP_STARTERS: ReadonlyArray<Starter> = [
    {
        title: 'Habit tracker',
        icon: '🌱',
        detail: 'Track streaks and check in each day',
        prompt: 'Make a habit tracker app with my habits in rows, a heatmap of the last 26 weeks, streaks and a check-in button for today. Let me add habits, undo mistakes and keep my history in records.',
    },
    {
        title: 'My week',
        icon: '🚀',
        detail: 'Count down to Friday and see tasks left',
        prompt: 'Make an app for my week with a countdown to Friday evening, a progress ring for tasks done and a list I can add to and tick off. Save tasks in records. Give it a quiet night sky.',
    },
    {
        title: 'Project board',
        icon: '📌',
        detail: 'Move cards from To do to Done',
        prompt: 'Make a project board app with To do, Doing and Done columns. Let me add, rename, move and remove cards. Support both dragging and a keyboard-friendly menu. Save the cards and their order in records.',
    },
    {
        title: 'Cover Flow',
        icon: '💿',
        detail: 'Your records on a mirrored 3D shelf',
        prompt: `Build me a Cover Flow app for my record collection: covers in a row on black, the middle one facing me with a thin white border, the others turned in 3D on each side with glossy reflections under them, the title and artist under the middle one. Drag, scroll, arrow keys or a click flow to a cover with spring motion. Draw the covers yourself as bold graphic designs, and let me add and remove albums. A soft tick as each cover passes the centre and a whoosh on a long flick. ${SOUNDS}`,
    },
    {
        title: 'Race car console',
        icon: '🏎️',
        detail: 'A concept cockpit with G-forces and drive modes',
        prompt: `Build me the control panel of a concept electric racing car: a tall light-grey panel with a black G-force readout at the top (a crosshair with tick scales and a dot that moves with simulated forces, the values in numbers), drive modes on the left (Performance, Normal, Autonomous) that change ride height, suspension, steering, traction control and power delivery on the right, a climate row in four equal columns lined up with the knob grid (the temperature with its up and down arrows beside it, then fan, lights and seat heat, each icon over its level bars), and a grid of tactile metal knobs, one brass. Knobs turn like hardware: dragging right or up turns them clockwise and left or down back, from 7 o'clock to 5 o'clock. Mechanical clicks on knobs and toggles. ${SOUNDS}`,
    },
    {
        title: 'NPS dial',
        icon: '📊',
        detail: 'A survey score on a dial, with the NPS from the answers',
        prompt: `Build me an NPS survey app with a rating dial: the scores 0 to 10 as rounded segments around a semicircle, an arc inside going from red through amber to green, an emoji in the middle that changes with the score, Unlikely and Likely under the ends. Hovering lights a segment, clicking picks it, arrow keys move it. Keep every answer in records and show the NPS with promoters, passives and detractors as a bar. A pop on hover, a click on pick, a chime when saved, confetti for 9 and 10. ${SOUNDS}`,
    },
    {
        title: 'Liquid glass',
        icon: '💧',
        detail: 'A glass lens and a select that melts open',
        prompt: `Build me a Liquid Glass demo: on black, huge white type, and a small rounded glass lens (about 260 by 120) I drag over it that refracts and magnifies what's under it with a bright rim and a soft shadow, rendered with a WebGL2 shader over a texture of the text; beside it a glass select (Delivery: Choose a speed) whose menu melts out of the trigger, right under it and as wide as it, with Standard, Express and Overnight. Keyboard and focus work. A glassy chime as the menu opens. ${SOUNDS}`,
    },
    {
        title: 'Deployment status',
        icon: '🚀',
        detail: 'A popover packed with latency, traces and deploys',
        prompt: `Build me a deployment status popover: a pill (green dot, acme-web, p95 117 ms, a chevron) and a Deploy button, and an open card with Production, a project switcher (acme-web, acme-api, acme-docs), a 1h/24h/7d segmented control, p95 latency, requests per minute and error rate, a chart I scrub with a tooltip, tabs for Slowest trace and Deploys with counts (a full-height rounded hover that fits each tab), a trace waterfall with drawn SVG chevrons that rotate as spans open, the slowest span highlighted with Zoom to span, and this month's invocations as a bar. Everything is tabbable; the data changes with the range.`,
    },
    {
        title: 'Type mix',
        icon: '🔤',
        detail: 'Every letter you type in a different typeface',
        prompt: `Build me a typography toy: a signup with a huge email field where every character I type comes out in a different typeface (mono, pixel, serif, sans, italic; random but stable per position), very large on light grey with a thin rule under it and a black pill Apply button, your@email.com as the placeholder. Keep applied emails in records. A typewriter click per letter, different for each typeface, and a ding on Apply. ${SOUNDS}`,
    },
    {
        title: 'Component posters',
        icon: '🖼️',
        detail: 'Swiss posters that each hold a working control',
        prompt: `Build me a gallery of Swiss poster-style cards for UI components: each a white portrait poster with a huge name in solid or outlined type (Switch, Resizable, Slider, Command, Accordion, Rating), the working component on it, thin dimension lines with measurements, small mono captions saying what to do, grid or hatched backgrounds, and a footer line. Clicks on switches, ticks on the slider, a swoosh as the accordion opens, a chime on the fifth star. ${SOUNDS}`,
    },
    {
        title: 'Floor plan studio',
        icon: '📐',
        detail: 'Draw rooms and furnish them by dragging',
        prompt: `Build me a floor plan app: a furniture library grouped by room (living room, bedroom, kitchen) that I drag onto the plan; a one-bedroom apartment with walls, doors and windows; rooms I select to see their dimensions in metres along the walls and reshape by dragging corners; an inspector (name, floor plain/wood/tile/carpet, area, perimeter, walls); a toolbar for Select, Room, Door and Window; undo and redo, m/ft and zoom. Keep the plan in records.`,
    },
    {
        title: 'Agents at work',
        icon: '🤖',
        detail: 'A chat workspace where your agents talk',
        prompt: `Build me a dark chat workspace where I watch my agents work: a sidebar with channels and People and agents (each with a coloured icon and an online dot), a channel view with messages that carry an AGENT badge and the time, mentions, a typing indicator, a box I can post in, and approval requests as cards with Approve and Deny. Use sedge for real: my agents, what sedge is doing (an inbox source), and asking sedge from the box.`,
    },
    {
        title: 'Chord pad',
        icon: '🎹',
        detail: 'A pocket instrument with pads, loops and a knob',
        prompt: `Build me a chord pad instrument that looks like a small piece of hardware: a cream body with a speaker grille, a big knob (dragging right or up turns it clockwise and left or down back, from 7 o'clock to 5 o'clock, changing the volume or filter you hear), a small black screen with the chord, key and BPM, three square buttons on top (key, sound, tempo) whose popovers open at the button pressed, chord pads (ii, IV, vi above; I, iii, V, vii° below) that play with Web Audio from clicks and keys, loop slots 1 to 4 with record, play and clear, and a Sound popover (chords, melody or drums; instrument; envelope; hold, strum or arpeggiate; filter, reverb, delay, chorus). Keep my loops in records. ${SOUNDS}`,
    },
];

/** Dashboards sedge made well: each asks for its tiles, its data and its look. */
export const DASHBOARD_STARTERS: ReadonlyArray<Starter> = [
    {
        title: 'Mission control',
        icon: '🛰️',
        detail: 'Your agents, inbox, runs, approvals and spend, live',
        prompt: "Make me a dashboard called sedge mission control: tiles for my agents at work right now (each with a live status dot and what it's on), the inbox queue as a moving list, a timeline of today's runs, approvals waiting with Approve and Deny, and spend this month as a big needle gauge. Use sedge's real data (agents, the inbox, runs, approvals). A dark control-room look with one accent colour, numbers in large tabular type, and gentle motion when things change.",
    },
    {
        title: 'Money cockpit',
        icon: '💰',
        detail: 'Budget, categories, bills, savings and spending',
        prompt: "Make me a money cockpit dashboard: a gauge of this month's spending against my budget, a donut of spending by category that I can click to filter, a strip of upcoming bills over the next 30 days, a savings goal as a ring that fills, and a list of recent transactions I can add to. Keep everything in records with realistic sample data to start. Calm, precise, light, with the money in big tabular numbers.",
    },
    {
        title: 'DevOps wall',
        icon: '⚙️',
        detail: 'Deploys, CI heatmap, error rates and who is on call',
        prompt: "Make me a dev ops wall dashboard: deploy status for three services, a heatmap of CI runs over the last 14 days (green, amber, red), an error-rate sparkline per service, who's on call this week, and pull requests waiting for review. Sample data in records to start, laid out like a wall display: dark, dense, readable from across the room, with a live clock.",
    },
    {
        title: 'Founder metrics',
        icon: '📈',
        detail: 'MRR, churn, cohorts, pipeline and runway',
        prompt: 'Make me a founder metrics dashboard: MRR as a huge number that counts up with a spring, a churn waterfall (new, expansion, contraction, churned), a cohort retention heatmap, a small sales pipeline board I can drag deals across, and runway in months. Sample data in records to start. Clean and confident, light, one accent colour.',
    },
    {
        title: 'Health daybook',
        icon: '💚',
        detail: 'Activity rings, sleep, weight, habits and water',
        prompt: 'Make me a health dashboard: activity rings for move, exercise and stand that fill with animation, a sleep chart for the last two weeks, a weight trend with a goal line, a habit streak heatmap, and a water counter I tap to add a glass. Keep it all in records with sample data. Soft colours, rounded tiles, friendly.',
    },
    {
        title: 'Home',
        icon: '🏡',
        detail: 'Weather, air, plants to water and energy use',
        prompt: "Make me a home dashboard: the weather with an animated sky that matches it (sun, clouds, rain), air quality as a gauge, my plants with when each needs water next and a tap to mark watered, and the house's energy use today as a chart. Sample data in records. Warm, calm, like a picture frame on the kitchen wall.",
    },
    {
        title: 'Study hub',
        icon: '📚',
        detail: 'Flashcards, a streak, a pomodoro and your progress',
        prompt: 'Make me a study hub dashboard: flashcards due today, my study streak with a flame that grows, a pomodoro timer with a ring, and my progress from the practice apps I have in sedge (read their records), or sample progress if I have none. Encouraging and focused, light, with satisfying motion when a session ends.',
    },
    {
        title: 'Practice studio',
        icon: '🎸',
        detail: 'Metronome, practice log, tuner, set list and loops',
        prompt: 'Make me a music practice dashboard: a metronome I can tap the tempo into, a practice log of minutes per day, a guitar tuner reading the microphone if I allow it (or reference tones), my set list I can reorder by dragging, and a four-track loop recorder. A warm studio look: wood, cream and brass.',
    },
    {
        title: 'Trip planner',
        icon: '🧭',
        detail: 'Clocks, a countdown, packing, budget and itinerary',
        prompt: "Make me a trip planner dashboard: world clocks for home and where I'm going, a big countdown to my flight, a packing checklist, the trip budget against what I've spent, and the itinerary as a day-by-day timeline I can add to. Sample trip in records. A travel-poster look, bright and graphic.",
    },
    {
        title: 'Editorial desk',
        icon: '🖋️',
        detail: 'A content calendar, posts, a social queue and a streak',
        prompt: 'Make me an editorial desk dashboard: an editorial calendar of posts for the month, post counts and recent posts (from a CMS app of mine if I have one, else sample posts in records), a social queue of posts to share, and my writing streak as a heatmap. A newspaper look: serif headlines, rules and columns.',
    },
];

/** Workflows sedge made well: each says what starts it, what it does, and when it asks you. */
export const WORKFLOW_STARTERS: ReadonlyArray<Starter> = [
    {
        title: 'Morning brief',
        icon: '🌅',
        detail: 'Your day in one message, every weekday at 8',
        prompt: "Make me a workflow called morning-brief: every weekday at 8:00, put together my day in one short message: today's calendar, how many unread emails and from whom the important ones are, the weather where I am, and anything sedge is waiting on me for (approvals, questions). Send it to me. Skip a part whose source isn't connected and say in one line how to connect it. Short, friendly, the most important thing first.",
    },
    {
        title: 'Inbox triage',
        icon: '📬',
        detail: 'Urgent, later or newsletter; drafts replies you approve',
        prompt: "Make me a workflow called inbox-triage: for each new email, decide whether it's urgent, for later or a newsletter. For urgent ones, draft a reply in my voice and ask me before sending it (show me the draft). Keep the ones for later in a list I get once a day. Newsletters go into a digest at 18:00. If my email isn't connected yet, start from a webhook I can forward mail to, and tell me how to connect the real one.",
    },
    {
        title: 'Work board research',
        icon: '📋',
        detail: 'Cards moved to Doing get research notes',
        prompt: 'Make me a workflow called board-to-work: when a card in my Kanban board app moves into Doing, however it got there (dragged in the app, moved by sedge because I asked on Telegram, moved by another workflow), research what the card asks for and write short notes and links onto the card. When it moves to Done, send me a one-line summary of what was done. Make a Work board app with To do, Doing and Done for it, and leave any other board and its workflows as they are.',
    },
    {
        title: 'Pull request review',
        icon: '🔀',
        detail: 'A summary and a risk rating on each new PR',
        prompt: "Make me a workflow called pr-review: when a pull request is opened on my GitHub repositories, read it, summarise what it changes in three lines, and rate its risk (low, medium, high) with the reason. Low risk: post the summary as a comment. Medium or high: ask me first, showing the summary and the risk. If GitHub isn't connected yet, start from a webhook and tell me how to connect it.",
    },
    {
        title: 'Deployment watch',
        icon: '🚦',
        detail: 'Watches errors after a deploy, asks about rolling back',
        prompt: 'Make me a workflow called deploy-watch: when a deploy finishes (a webhook my CI calls with a token, sending the deploy id, the error rate before the deploy, a metrics URL that answers with {"error_rate": …} and a rollback URL), watch the service\'s error rate from the URL in the event every 3 minutes for 15 minutes. If it climbs above twice what it was before the deploy, ask me whether to roll back, with the numbers; if I say yes, call the rollback URL from the event. Tell me when the watch ends quietly, in one line.',
    },
    {
        title: 'Receipt capture',
        icon: '🧾',
        detail: 'A photo of a receipt becomes a transaction',
        prompt: "Make me a workflow called receipt-catcher: when I send a photo of a receipt (on Telegram, or to a webhook if Telegram isn't connected), read the merchant, the date, the total and the category, and add it as a transaction to my Money cockpit dashboard's records. Reply with what was added in one line, and ask me if anything can't be read.",
    },
    {
        title: 'Weekly review',
        icon: '📅',
        detail: 'Your week written up every Friday at 5',
        prompt: "Make me a workflow called weekly-review: every Friday at 17:00, write a review of my week: what sedge did for me (runs, approvals), what changed in my apps (cards done, records added), my calendar's highlights, and three things to carry into next week. Save it as an entry in a Journal app (make a simple one if I don't have one) and send me the short version.",
    },
    {
        title: 'Evening habit reminder',
        icon: '🌱',
        detail: 'A gentle nudge when a habit is left undone',
        prompt: "Make me a workflow called habit-nudge: every evening at 20:00, read today's records in my Health daybook dashboard (water, activity, habits). If a habit hasn't been done, send me a gentle, specific nudge, at most once a day; if everything's done, send nothing. If I don't have a health dashboard, use the habits app's records instead, or tell me how to start one.",
    },
    {
        title: 'Editorial publishing',
        icon: '✍️',
        detail: 'Proofreads Ready posts and writes social posts',
        prompt: "Make me a workflow called publish-pipeline: when a post in my CMS app is marked Ready, proofread it (spelling, clarity, a better title if the title is weak) and write three social posts for it (one short, one thread opener, one for LinkedIn). Put the social posts in my social queue's records and ask me to approve before marking the post Published. If I have no CMS app, make a simple one first.",
    },
    {
        title: 'Price drop alerts',
        icon: '📉',
        detail: 'Tells you when a product drops below your price',
        prompt: "Make me a workflow called price-watch: every hour, check the price of a product page I give you, keep the last price, and tell me when it drops below my target price or by more than 10 percent, at most once a day. Start with an example product page and target I can change on the canvas, and say in the workflow's description how to point it at mine.",
    },
];

/** The same editable requests in /sedge starters on both surfaces. */
export const starterChoices = () => [
    ...FIRST_STEPS.map((s) => ({ ...s, kind: 'Try' })),
    ...APP_STARTERS.map((s) => ({ ...s, kind: 'App' })),
    ...DASHBOARD_STARTERS.map((s) => ({ ...s, kind: 'Dashboard' })),
    ...WORKFLOW_STARTERS.map((s) => ({ ...s, kind: 'Workflow' })),
];
