import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Metadata } from 'next';
import type { Previews } from '@/lib/previews';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { CopyCommand, CopyInline } from '@/components/copy-command';
import { DesktopDownload } from '@/components/desktop-download';
import { Diagram } from '@/components/diagram';
import { AppsShowcase } from '@/components/home/apps-showcase';
import { DesktopTour } from '@/components/home/desktop-tour';
import { EventDemo } from '@/components/home/event-demo';
import { Examples } from '@/components/home/examples';
import { PairDemo } from '@/components/home/pair-demo';
import { Tiles } from '@/components/home/tiles';
import '@/components/home/home.css';
import { repositoryUrl, tagline } from '@/lib/shared';

export const metadata: Metadata = {
    title: { absolute: 'sedge · An always-on assistant for your computer' },
    description: tagline.description,
    alternates: { canonical: '/' },
};

function Install() {
    return (
        <details className="mt-3 w-full max-w-md text-sm">
            <summary className="mx-auto w-fit cursor-pointer text-fd-muted-foreground underline decoration-fd-border underline-offset-4 hover:text-fd-foreground">
                Install in a terminal
            </summary>
            <div className="mt-4 text-left">
                <CopyCommand command="curl -fsSL sedge.sh | sh" />
                <p className="mt-3 text-sm text-fd-muted-foreground">
                    or <CopyInline command="npm i -g @sedge-hq/sedge" />
                </p>
            </div>
        </details>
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
    const previews = JSON.parse(
        readFileSync(join(process.cwd(), 'content/previews.json'), 'utf8'),
    ) as Previews;
    return (
        <main className="relative flex flex-1 justify-center px-4 pt-12 pb-16 sm:px-6 sm:pt-16">
            <div
                aria-hidden="true"
                className="dot-field pointer-events-none absolute inset-x-0 top-0 h-40"
            />
            <div className="relative w-full max-w-5xl">
                <header className="mb-10 flex flex-col items-center text-center sm:mb-14">
                    <h1 className="max-w-[18ch] text-4xl leading-[1.08] font-semibold tracking-tight text-balance sm:text-5xl lg:text-[58px]">
                        {tagline.title}
                    </h1>
                    <p className="mt-4 mb-6 max-w-xl text-base text-fd-muted-foreground text-balance sm:text-lg">
                        {tagline.description}
                    </p>
                    <DesktopDownload />
                    <Install />
                </header>
                <DesktopTour previews={previews} />

                <Section
                    title="Keep an eye on things while you’re away"
                    text="Tell sedge what to watch and when to interrupt you. It can check in before acting, even if you’re answering from your phone."
                >
                    <EventDemo />
                </Section>

                <Section
                    title="Make an app in a chat"
                    text="Pick an example and copy its request into a chat. Once sedge builds your app, open it any time and ask for changes."
                >
                    <AppsShowcase previews={previews} />
                </Section>

                <Section
                    title="What would you like to hear about?"
                    text="See how to track a price, spot a problem in your logs or get a reminder to water a plant."
                >
                    <Examples />
                </Section>

                <Section
                    title="Decide what needs your attention"
                    text="Choose when sedge asks for permission, set a spending limit and see what happened while you were away."
                >
                    <Tiles />
                </Section>

                <section className="grid items-center gap-x-12 gap-y-8 pt-24 sm:pt-32 md:grid-cols-2">
                    <div>
                        <h2 className="text-2xl font-semibold tracking-tight text-balance">
                            Take the conversation with you
                        </h2>
                        <p className="mt-2 text-fd-muted-foreground text-pretty">
                            Get a heads-up when rain is coming or a meeting moves. Reply in
                            Telegram, Slack, Matrix or another chat you already use.{' '}
                            <Link
                                href="/docs/channels-and-signals#kinds"
                                className="text-fd-foreground underline underline-offset-4"
                            >
                                Explore channels and signals
                            </Link>
                        </p>
                        <p className="mt-4 text-fd-muted-foreground text-pretty">
                            Prefer a terminal? The desktop app and command line share one assistant,
                            built on{' '}
                            <a
                                href="https://github.com/earendil-works/pi"
                                className="text-fd-foreground underline underline-offset-4"
                            >
                                pi
                            </a>
                            . Your models, commands, MCP servers and skills are available in both.{' '}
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
                    title="How sedge works"
                    text="Messages, timers and signals arrive in one inbox. A background process on your computer picks up each task and sends its replies through a shared outbox."
                >
                    <Diagram />
                </Section>

                <footer className="mt-24 flex flex-wrap gap-4 border-t pt-8 text-sm text-fd-muted-foreground">
                    <Link href="/docs" className="hover:text-fd-foreground">
                        Docs
                    </Link>
                    <Link href="/docs/privacy" className="hover:text-fd-foreground">
                        Privacy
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
