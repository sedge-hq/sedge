// The tour and the examples share the manual's original screenshots. The static
// build makes a responsive set for each, and keeps the PNG available for zooming.
export const screens = [
    {
        name: 'Dashboards',
        icon: 'gauge',
        id: 'desktop-dashboard',
        alt: 'A kitchen garden dashboard with temperature, soil moisture, harvest totals and a checklist',
        text: 'See your apps and live readings together',
        href: '/docs/apps#dashboards',
    },
    {
        name: 'Chat',
        icon: 'chat',
        id: 'desktop-chat',
        alt: 'A project chat where sedge finds why a watering schedule test failed',
        text: 'Ask a question about your files or a project',
        href: '/docs/getting-started',
    },
    {
        name: 'Apps',
        icon: 'apps',
        id: 'desktop-gallery',
        alt: 'The Apps gallery with a habit tracker, a weekly planner and a project board',
        text: 'Choose an example and make it your own',
        href: '/docs/apps',
    },
    {
        name: 'Workflows',
        icon: 'workflow',
        id: 'desktop-workflows',
        alt: 'A workflow sorts garden notes into daily tasks and harvest records',
        text: 'Turn a routine into steps you can edit and test',
        href: '/docs/workflows',
    },
    {
        name: 'Models',
        icon: 'chip',
        id: 'desktop-local-models',
        alt: 'Local models with sizes, speeds and estimates for this computer',
        text: 'Compare models that fit your computer',
        href: '/docs/models',
    },
    {
        name: 'Extensions',
        icon: 'plug',
        id: 'desktop-extension-setup',
        alt: 'Guided setup for a sample plant journal extension',
        text: 'Add a tool and get help setting it up',
        href: '/docs/mcp-and-skills#pi-extensions',
    },
] as const;

export const examples = [
    {
        id: 'app-phase-console',
        title: 'DJ console',
        alt: 'Two decks with jog wheels, equalizers and a crossfader',
        ask: 'Build a DJ console with two decks, spinning jog wheels, EQ knobs and a crossfader. I want to mix two tracks with it.',
    },
    {
        id: 'app-habits',
        title: 'Habit tracker',
        alt: 'Daily check-ins, heatmaps and streaks for piano, puzzles and reading',
        ask: 'Make a habit tracker with a 26-week heatmap for each habit. Let me check in each day and see how long my streak lasts.',
    },
    {
        id: 'app-chess',
        title: 'Chess practice',
        alt: 'A back-rank mate puzzle on a chessboard with hints beside it',
        ask: 'Give me chess puzzles with hints. Track my streak and teach me openings by explaining the idea behind each move.',
    },
    {
        id: 'app-maths',
        title: 'Maths notebook',
        alt: 'A function and its derivative on the same graph with a slider to change the curve',
        ask: 'Graph a function and its derivative as I change the formula. Let me drag a 2×2 matrix to see how it transforms the plane.',
    },
    {
        id: 'app-board',
        title: 'Project board',
        alt: 'A project board with a diagnosis and a suggested fix on the completed card',
        ask: 'Put each new bug report on a card. When I move it to Doing, investigate the bug, write a plan on the card and move it to Done.',
    },
    {
        id: 'app-synth',
        title: 'Synthesizer',
        alt: 'A two-octave synthesizer with a live waveform display and envelope controls',
        ask: 'Build a synthesizer I can play with my computer keyboard. Show the sound as a live waveform while I play.',
    },
    {
        id: 'app-jazz',
        title: 'Jazz piano',
        alt: 'An ear training exercise above a keyboard for practicing jazz chords',
        ask: 'Help me learn jazz piano. Train my ear to recognize chords, take me through ii–V–I in every key and keep my scores.',
    },
] as const;

export type Preview = {
    src: string;
    srcSet: string;
    placeholder: string;
    thumbnail?: string;
    width: number;
    height: number;
};

export type Previews = Record<(typeof screens | typeof examples)[number]['id'], Preview>;
