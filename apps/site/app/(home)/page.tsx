import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { CopyCommand, CopyInline } from '@/components/copy-command';
import { DesktopDownload } from '@/components/desktop-download';
import { Diagram } from '@/components/diagram';
import { AppsShowcase } from '@/components/home/apps-showcase';
import { EventDemo } from '@/components/home/event-demo';
import { Examples } from '@/components/home/examples';
import { PairDemo } from '@/components/home/pair-demo';
import { Tiles } from '@/components/home/tiles';
import '@/components/home/home.css';
import { repositoryUrl, tagline } from '@/lib/shared';

export const metadata: Metadata = {
    title: { absolute: 'sedge: an always-on agent that lives on your machine' },
};

function Install() {
    return (
        <div className="w-full max-w-md">
            <CopyCommand command="curl -fsSL sedge.sh | sh" />
            <p className="mt-3 text-sm text-fd-muted-foreground">
                or <CopyInline command="npm i -g @sedge-hq/sedge" />
            </p>
        </div>
    );
}

function Section({ title, text, children }: { title: string; text: string; children: ReactNode }) {
    return (
        <section className="pt-24 sm:pt-32">
            <h2 className="text-2xl font-semibold tracking-tight text-balance">{title}</h2>
            <p className="mt-2 mb-8 max-w-2xl text-fd-muted-foreground text-pretty">{text}</p>
            {children}
        </section>
    );
}

export default function HomePage() {
    return (
        <main className="relative flex flex-1 justify-center px-4 pt-12 pb-16 sm:px-6 sm:pt-16">
            <div
                aria-hidden="true"
                className="dot-field pointer-events-none absolute inset-x-0 top-0 h-40"
            />
            <div className="relative w-full max-w-5xl">
                <h1 className="max-w-2xl text-[32px] leading-[1.12] font-semibold tracking-tight text-balance sm:text-[44px]">
                    {tagline.title}
                </h1>
                <p className="mt-3 mb-7 max-w-xl text-lg text-fd-muted-foreground text-pretty">
                    {tagline.description}
                </p>
                <div className="mb-10 flex flex-wrap items-start gap-x-4 gap-y-6">
                    <Install />
                    <DesktopDownload />
                </div>
                <EventDemo />

                <Section
                    title="Ask for an interface, and use it"
                    text="Ask sedge for an app and it builds one: a page you use, live from your data, in the desktop app or as a tile on a dashboard. These were each one sentence."
                >
                    <AppsShowcase />
                </Section>

                <Section
                    title="Ask for it in a sentence"
                    text="You say what you want to know. sedge sets up what watches for it, and writes a small signal of its own when nothing fits."
                >
                    <Examples />
                </Section>

                <Section
                    title="Made to be left running"
                    text="A daemon wakes for each event, does the work, and sleeps again. These are the parts that make that safe to leave alone."
                >
                    <Tiles />
                </Section>

                <section className="grid items-center gap-x-12 gap-y-8 pt-24 sm:pt-32 md:grid-cols-2">
                    <div>
                        <h2 className="text-2xl font-semibold tracking-tight text-balance">
                            Then talk to it from your phone
                        </h2>
                        <p className="mt-2 text-fd-muted-foreground text-pretty">
                            Ask sedge to set up Telegram or Slack and it walks you through it. Your
                            token goes to the system keychain, never into the chat, and nobody but
                            you gets answers.
                        </p>
                        <p className="mt-4 text-fd-muted-foreground text-pretty">
                            The terminal it runs in is{' '}
                            <a
                                href="https://github.com/earendil-works/pi"
                                className="text-fd-foreground underline underline-offset-4"
                            >
                                pi
                            </a>
                            , a full coding agent, with its models, commands, MCP servers and
                            skills.{' '}
                            <Link
                                href="/docs/getting-started"
                                className="whitespace-nowrap text-fd-foreground underline underline-offset-4"
                            >
                                Getting started
                            </Link>
                        </p>
                    </div>
                    <PairDemo />
                </section>

                <Section
                    title="One inbox in, one outbox out"
                    text="Everything that can wake sedge lands in one inbox, and everything it tells you leaves through one outbox."
                >
                    <Diagram />
                </Section>

                <footer className="mt-24 flex flex-wrap gap-4 border-t pt-8 text-sm text-fd-muted-foreground">
                    <Link href="/docs" className="hover:text-fd-foreground">
                        Docs
                    </Link>
                    <a href={repositoryUrl} className="hover:text-fd-foreground">
                        GitHub
                    </a>
                    <a href={`${repositoryUrl}/releases`} className="hover:text-fd-foreground">
                        Releases
                    </a>
                    <span>MIT</span>
                </footer>
            </div>
        </main>
    );
}
