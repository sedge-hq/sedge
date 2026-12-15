'use client';
import { useState } from 'react';
import { Glyph } from './home/glyph';

/** Copies `text`; `state` says how it went, for a moment. */
export function useCopy(text: string) {
    const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(text);
            setState('copied');
        } catch {
            setState('failed');
        }
        setTimeout(() => setState('idle'), 1600);
    };
    return { state, copy };
}

const LABEL = { idle: 'Copy', copied: 'Copied', failed: 'Press ⌘C' };

/**
 * The install command, with a button that copies it. The button sits 6px in from the box on three
 * sides, so its corners (6px) are concentric with the box's (12px).
 */
export function CopyCommand({ command }: { command: string }) {
    const { state, copy } = useCopy(command);
    return (
        <div className="flex h-13 items-center gap-3 rounded-xl border bg-fd-card pr-1.5 pl-4 font-mono text-[15px] max-[374px]:text-[13px]">
            <code className="flex-1 overflow-x-auto whitespace-nowrap">
                <span className="text-fd-muted-foreground select-none max-[374px]:hidden">$ </span>
                {command}
            </code>
            <button
                type="button"
                onClick={() => void copy()}
                aria-label="Copy the install command"
                className="my-1.5 min-w-16 self-stretch rounded-md border px-2.5 font-sans text-[13px] hover:border-fd-muted-foreground focus-visible:outline-2 focus-visible:outline-fd-ring"
            >
                {LABEL[state]}
            </button>
        </div>
    );
}

/** A command in a line of text, with a small button that copies it. */
export function CopyInline({ command }: { command: string }) {
    const { state, copy } = useCopy(command);
    return (
        <span className="inline-flex items-center gap-1">
            <code className="font-mono text-[13px] text-fd-foreground">{command}</code>
            <button
                type="button"
                onClick={() => void copy()}
                aria-label={`Copy ${command}`}
                title={LABEL[state]}
                className="-my-1 grid size-7 place-items-center rounded-md hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-fd-ring"
            >
                <Glyph
                    name={state === 'copied' ? 'check' : 'copy'}
                    className={`size-3.5 ${state === 'copied' ? 'text-fd-primary' : ''}`}
                />
            </button>
        </span>
    );
}
