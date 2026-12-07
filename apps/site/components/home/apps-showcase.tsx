import Link from 'next/link';

/**
 * Apps sedge made, each with the sentence it was asked. The pictures are the docs' screenshots
 * (docs/screenshots/app-*.png, copied to public/apps by the site's assets step), taken in the
 * desktop app; the first is shown large.
 */
const APPS = [
    {
        file: 'app-phase-console',
        title: 'A DJ console',
        ask: 'Build me a DJ console app: two decks with spinning jog wheels, EQ knobs, channel faders and a crossfader. It should feel like real hardware and actually make sound.',
    },
    {
        file: 'app-synth',
        title: 'A synthesizer',
        ask: 'Build me a synthesizer I can play with my computer keyboard, with an oscilloscope that draws the live waveform.',
    },
    {
        file: 'app-board',
        title: 'A board that works itself',
        ask: 'Every issue my bug tracker posts becomes a card. When I drag one to Doing, investigate it, write the fix plan on it and move it to Done.',
    },
    {
        file: 'app-jazz',
        title: 'A jazz practice room',
        ask: "I'm learning jazz piano: ear training for chord qualities, a ii-V-I trainer through all 12 keys, and my scores over time.",
    },
    {
        file: 'app-chess',
        title: 'Chess practice',
        ask: 'Tactics puzzles with hints and a streak, and an openings trainer that explains the idea behind each move.',
    },
    {
        file: 'app-maths',
        title: 'A maths notebook',
        ask: 'Graph a function with its derivative live, and drag a 2x2 matrix to see how it transforms the plane.',
    },
    {
        file: 'app-habits',
        title: 'A habit tracker',
        ask: 'Make a habit tracker with a GitHub-style heatmap for each habit and a streak flame that grows.',
    },
];

export function AppsShowcase() {
    const [lead, ...rest] = APPS;
    return (
        <div className="flex flex-col gap-6">
            <figure className="overflow-hidden rounded-xl border bg-fd-card">
                <img
                    src={`/apps/${lead!.file}.png`}
                    alt={`${lead!.title}, made by sedge`}
                    className="block w-full"
                    loading="lazy"
                />
                <figcaption className="border-t px-4 py-3 text-sm text-fd-muted-foreground">
                    <span className="font-medium text-fd-foreground">{lead!.title}.</span> “
                    {lead!.ask}”
                </figcaption>
            </figure>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {rest.map((app) => (
                    <figure key={app.file} className="overflow-hidden rounded-xl border bg-fd-card">
                        <img
                            src={`/apps/${app.file}.png`}
                            alt={`${app.title}, made by sedge`}
                            className="block aspect-[16/10] w-full object-cover object-top"
                            loading="lazy"
                        />
                        <figcaption className="border-t px-4 py-3 text-sm text-fd-muted-foreground">
                            <span className="font-medium text-fd-foreground">{app.title}.</span> “
                            {app.ask}”
                        </figcaption>
                    </figure>
                ))}
            </div>
            <p className="text-sm text-fd-muted-foreground">
                Each is one page, built with{' '}
                <a
                    href="https://ui-sdk.dev"
                    className="text-fd-foreground underline underline-offset-4"
                >
                    ui-sdk
                </a>
                , live from sedge: its records, your signals and MCP tools. Change one by asking
                again.{' '}
                <Link
                    href="/docs/app-gallery"
                    className="whitespace-nowrap text-fd-foreground underline underline-offset-4"
                >
                    The gallery
                </Link>
            </p>
        </div>
    );
}
