import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import type { KindInfo } from '@sedge-hq/protocol';
import {
    answerManual,
    MANUAL_READS,
    MANUAL_SEARCHES,
    MANUAL_TOOL,
    manualParts,
} from '@sedge-hq/core/manual';
import type { Effect } from 'effect';
import { Type } from 'typebox';
import type { Daemon } from './client';

type WithDaemon = <A, E>(use: (daemon: Daemon['Service']) => Effect.Effect<A, E>) => Promise<A>;

/** How long the manual waits for the daemon's kinds before answering from the docs alone. */
const KINDS_WAIT = 2000;

const GUIDELINES = [
    "Look sedge up in the manual before answering how it works or setting something up the user hasn't done before: settings, filters, windows, triage, limits, accounts, commands. Don't guess a setting's name or what it does.",
    'Search with several phrasings at once (the user’s words and sedge’s own, like throttle, batch, when, triage), then read the parts that fit.',
];

/**
 * The `manual` tool in the TUI: the docs the binary carries, and the daemon's installed kinds when
 * it answers in time. The daemon's agents have the same tool (packages/agent).
 */
export const registerManualTool = (pi: ExtensionAPI, withDaemon: WithDaemon) => {
    pi.registerTool({
        name: 'manual',
        label: 'Manual',
        description: MANUAL_TOOL,
        promptSnippet: "Search and read sedge's manual: settings, signals, channels, commands",
        promptGuidelines: GUIDELINES,
        parameters: Type.Object({
            search: Type.Optional(
                Type.Array(Type.String(), {
                    description: `Up to ${MANUAL_SEARCHES} queries, in the user's words or sedge's.`,
                }),
            ),
            read: Type.Optional(
                Type.Array(Type.String(), {
                    description: `Up to ${MANUAL_READS} ids from a search or the list.`,
                }),
            ),
            page: Type.Optional(
                Type.Integer({ minimum: 1, description: 'For a long read: which page, from 1.' }),
            ),
        }),
        execute: async (_id, params) => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const kinds = await Promise.race([
                withDaemon(({ client }) => client.Kinds()),
                new Promise<ReadonlyArray<KindInfo>>((resolve) => {
                    timer = setTimeout(() => resolve([]), KINDS_WAIT);
                }),
            ])
                .catch((): ReadonlyArray<KindInfo> => [])
                .finally(() => clearTimeout(timer));
            return {
                content: [
                    { type: 'text' as const, text: answerManual(manualParts(kinds), params) },
                ],
                details: undefined,
            };
        },
    });
};
