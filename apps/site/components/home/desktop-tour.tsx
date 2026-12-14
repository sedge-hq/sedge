'use client';

import Image from 'next/image';
import Link from 'next/link';
import gallery from '../../../../docs/screenshots/desktop-gallery.png';
import chat from '../../../../docs/screenshots/desktop-new-chat.png';
import models from '../../../../docs/screenshots/desktop-local-models.png';
import extensions from '../../../../docs/screenshots/desktop-extension-setup.png';
import workflows from '../../../../docs/screenshots/desktop-workflows.png';
import dashboard from '../../../../docs/screenshots/desktop-dashboard.png';
import { useTabs } from './use-tabs';

// These are the manual's native captures. Only load a picture when its tab is selected.
const SCREENS = [
    {
        name: 'Apps',
        image: gallery,
        alt: 'The Apps gallery with a habit tracker, a weekly planner and a project board',
        text: 'Pick an idea and edit the request. Ask for changes from inside your app.',
        link: 'Make an app',
        href: '/docs/apps',
    },
    {
        name: 'Chat',
        image: chat,
        alt: 'A new chat with starter messages and controls for projects, agents and models',
        text: 'Start with a blank chat or a suggestion. Drop in a file or choose a project to work on.',
        link: 'Start chatting',
        href: '/docs/getting-started',
    },
    {
        name: 'Models',
        image: models,
        alt: 'Local models with download sizes and estimates of how well they run on this computer',
        text: 'Use a cloud provider or compare local models by size, speed and fit before downloading.',
        link: 'Choose a model',
        href: '/docs/models',
    },
    {
        name: 'Extensions',
        image: extensions,
        alt: 'The steps to set up a sample plant journal extension',
        text: 'Add tools to your chats. Get a guide from your model, follow local instructions or skip setup.',
        link: 'Explore extensions',
        href: '/docs/mcp-and-skills#pi-extensions',
    },
    {
        name: 'Workflows',
        image: workflows,
        alt: 'A workflow that routes a failed build to the appropriate next step',
        text: 'Describe a routine, see each step and try a test run before you leave it running.',
        link: 'Build a workflow',
        href: '/docs/workflows',
    },
    {
        name: 'Dashboards',
        image: dashboard,
        alt: 'A dashboard with a release checklist and recent build failures side by side',
        text: 'Arrange apps and live updates on a dashboard. Each tile opens into a full app.',
        link: 'Set up a dashboard',
        href: '/docs/apps#dashboards',
    },
];

export function DesktopTour() {
    const { selected, onKeyDown, tab, panel } = useTabs(SCREENS.length);
    return (
        <section aria-label="Explore the desktop app">
            <div
                role="tablist"
                aria-label="Desktop features"
                onKeyDown={onKeyDown}
                className="mx-auto mb-4 grid grid-cols-3 gap-y-1 text-sm sm:flex sm:w-fit sm:justify-center sm:gap-1"
            >
                {SCREENS.map((screen, i) => (
                    <button
                        key={screen.name}
                        {...tab(i)}
                        className="cursor-pointer rounded-lg py-2 font-medium text-fd-muted-foreground hover:bg-fd-muted hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-fd-ring aria-selected:bg-fd-accent aria-selected:text-fd-primary sm:px-3 md:px-4"
                    >
                        {screen.name}
                    </button>
                ))}
            </div>
            {SCREENS.map((screen, i) => (
                <div key={screen.name} {...panel(i)} hidden={i !== selected}>
                    {i === selected && (
                        <figure>
                            <a
                                href={screen.image.src}
                                target="_blank"
                                rel="noopener"
                                className="block cursor-zoom-in rounded-[1%] bg-fd-muted shadow-[0_12px_36px_-14px_rgba(0,0,0,0.28)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-fd-ring"
                                aria-label={`View full-size screenshot in a new tab. ${screen.alt}`}
                            >
                                <Image
                                    src={screen.image}
                                    alt={screen.alt}
                                    loading="eager"
                                    fetchPriority="high"
                                    className="h-auto w-full"
                                />
                            </a>
                            <figcaption className="mt-5 flex flex-wrap justify-between gap-x-4 gap-y-2 text-sm text-fd-muted-foreground">
                                <span>{screen.text}</span>
                                <Link
                                    href={screen.href}
                                    className="font-medium text-fd-foreground underline decoration-fd-border underline-offset-4 hover:decoration-fd-foreground"
                                >
                                    {screen.link}
                                </Link>
                            </figcaption>
                        </figure>
                    )}
                </div>
            ))}
        </section>
    );
}
