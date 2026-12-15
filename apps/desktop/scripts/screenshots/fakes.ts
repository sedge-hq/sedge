// Stand-ins for the docs' screenshots, so nothing calls a real model or service: a model with
// scripted answers (OpenAI chat completions, as a local Ollama serves them), and a Telegram Bot
// API and GitHub API that answer with nothing to report.

type Message = {
    role: string;
    content?: string | Array<{ type: string; text?: string }> | null;
    tool_calls?: Array<{ function: { name: string; arguments: string } }>;
};
type Reply = {
    say?: string;
    inspected?: boolean;
    call?: { name: string; args: Record<string, unknown> };
};

const text = (m: Message | undefined) =>
    typeof m?.content === 'string'
        ? m.content
        : (m?.content ?? []).map((p) => p.text ?? '').join('');

/** What the scripted model answers, by the conversation so far. */
export function answer(messages: Message[]): Reply {
    const last = messages.at(-1);
    const firstUser = text(messages.find((m) => m.role === 'user'));
    if (last?.role === 'tool') {
        if (/test fail|tests fail/i.test(firstUser)) {
            const files = ['src/schedule.ts', 'test/watering.test.ts'];
            const path = files[messages.filter((m) => m.role === 'tool').length - 1];
            if (path) return { call: { name: 'read', args: { path } } };
            return {
                inspected: true,
                say: [
                    'One test fails: `watering.test.ts` expects **3** waterings a week for the tomato bed, but the schedule now gives **2**.',
                    '',
                    'That changed in `src/schedule.ts` when the rain sensor started skipping a watering after rain. Two ways to fix it:',
                    '',
                    '1. Update the test to expect 2 on rainy weeks, and add a dry-week case that still expects 3.',
                    "2. Keep 3 when the sensor is offline, so a broken sensor doesn't dry the bed out.",
                    '',
                    "I'd do both. Want me to make the change?",
                ].join('\n'),
            };
        }
        const command = messages.flatMap((m) => m.tool_calls ?? []).at(-1)?.function.arguments;
        if (command?.includes('bun test'))
            return {
                say: 'The watering schedule check failed. I need your approval to run the test locally.',
            };
        if (command?.includes('deploy:staging'))
            return { say: 'The garden app is on staging. The production site is unchanged.' };
        return { say: 'The task is complete.' };
    }
    const asked = text(last);
    if (/approved request/i.test(asked)) {
        const earlier = messages
            .flatMap((m) => m.tool_calls ?? [])
            .filter((c) => c.function.name === 'bash')
            .at(-1);
        return {
            call: {
                name: 'bash',
                args: earlier ? JSON.parse(earlier.function.arguments) : { command: 'true' },
            },
        };
    }
    if (/CI failed/i.test(asked))
        return { call: { name: 'bash', args: { command: 'bun test 2>&1 | tail -n 20' } } };
    if (/test fail|tests fail/i.test(asked))
        return { call: { name: 'bash', args: { command: 'tail -n 8 logs/test.log' } } };
    if (/deploy/i.test(asked))
        return { call: { name: 'bash', args: { command: 'bun run deploy:staging' } } };
    if (/release notes/i.test(asked))
        return {
            say: [
                '## Garden 0.9',
                '',
                '- **Rain-aware watering**: a watering is skipped the day after more than 5 mm of rain.',
                '- **Frost alerts**: you hear about a frost night by 6 pm, with the beds to cover.',
                '- **Faster dashboard**: the beds page loads in under a second on a phone.',
                '',
                'Fixed: the harvest log no longer counts the same picking twice.',
            ].join('\n'),
        };
    if (/soil/i.test(asked))
        return {
            say: [
                'For raised beds, most growers settle on roughly **60% topsoil, 30% compost and 10% grit or perlite**:',
                '',
                '- Topsoil gives structure and holds water.',
                '- Compost feeds the bed; top it up by 5 cm each spring.',
                '- Grit keeps heavy soil from compacting.',
                '',
                'Skip bagged "garden soil" with added fertiliser for seedlings: it can burn young roots.',
            ].join('\n'),
        };
    if (/watch ci|main breaks/i.test(asked))
        return {
            say: "I'm watching the CI runs on main of garden-app through the github-ci signal. When one fails I'll look at the log, tell you on Telegram what broke and who pushed it, and suggest a fix.",
        };
    return { say: 'On it.' };
}

const chunk = (id: string, delta: Record<string, unknown>, finish: string | null = null) =>
    `data: ${JSON.stringify({
        id,
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        model: 'qwen3-coder:30b',
        choices: [{ index: 0, delta, finish_reason: finish }],
    })}\n\n`;

/** Starts the fakes; returns their address and a stop. */
export function startFakes(port = 4999, beforeReply?: () => Promise<void>) {
    return Bun.serve({
        hostname: '127.0.0.1',
        port,
        async fetch(request) {
            const path = new URL(request.url).pathname;
            const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
            // The model.
            if (path.endsWith('/chat/completions')) {
                const reply = answer((body.messages as Message[]) ?? []);
                if (reply.inspected) await beforeReply?.();
                const id = `demo-${Date.now()}`;
                const parts: string[] = [chunk(id, { role: 'assistant' })];
                if (reply.call)
                    parts.push(
                        chunk(id, {
                            tool_calls: [
                                {
                                    index: 0,
                                    id: `call_${Date.now()}`,
                                    type: 'function',
                                    function: {
                                        name: reply.call.name,
                                        arguments: JSON.stringify(reply.call.args),
                                    },
                                },
                            ],
                        }),
                        chunk(id, {}, 'tool_calls'),
                    );
                else {
                    for (const word of (reply.say ?? '').match(/\S+\s*/g) ?? [])
                        parts.push(chunk(id, { content: word }));
                    parts.push(chunk(id, {}, 'stop'));
                }
                parts.push(
                    `data: ${JSON.stringify({ id, choices: [], usage: { prompt_tokens: 1840, completion_tokens: 212, total_tokens: 2052 } })}\n\n`,
                    'data: [DONE]\n\n',
                );
                return new Response(parts.join(''), {
                    headers: { 'content-type': 'text/event-stream' },
                });
            }
            // GitHub: no failed runs.
            if (path.includes('/actions/runs')) return Response.json({ workflow_runs: [] });
            if (path.startsWith('/repos/') || path.startsWith('/user'))
                return Response.json({ login: 'garden-bot' });
            // Telegram's Bot API.
            const method = path.split('/').pop();
            const ok = (result: unknown) => Response.json({ ok: true, result });
            if (method === 'getMe')
                return ok({
                    id: 1,
                    is_bot: true,
                    first_name: 'Sedge',
                    username: 'garden_sedge_bot',
                });
            if (method === 'getUpdates') {
                await Bun.sleep(5000);
                return ok([]);
            }
            if (method === 'sendMessage') return ok({ message_id: 1 });
            return ok(true);
        },
    });
}
