/** A copied link is only a way of entering IDs. Never fetch it or forward its parameters. */
export function target(input: string): { channel: string; thread?: string } {
    const value = input.trim();
    if (/^[CG][A-Z0-9]+$/.test(value)) return { channel: value };
    const url = URL.parse(value);
    if (
        url &&
        url.protocol === 'https:' &&
        !url.port &&
        !url.username &&
        !url.password &&
        !url.hash &&
        /^(?:[\w-]+\.)?slack\.com$/.test(url.hostname)
    ) {
        const client = /^\/client\/T[A-Z0-9]+\/([CG][A-Z0-9]+)\/?$/.exec(url.pathname);
        if (client && url.hostname === 'app.slack.com' && !url.search)
            return { channel: client[1]! };
        const match = /^\/archives\/([CG][A-Z0-9]+)(?:\/p(\d{15,16}))?\/?$/.exec(url.pathname);
        if (match) {
            const channel = match[1]!;
            const id = match[2];
            const args = url.searchParams;
            if (!id && !url.search) return { channel };
            if (
                id &&
                args.getAll('thread_ts').length <= 1 &&
                args.getAll('cid').length <= 1 &&
                (!args.has('cid') || args.get('cid') === channel) &&
                [...args.keys()].every((key) => key === 'thread_ts' || key === 'cid')
            ) {
                const thread = args.get('thread_ts') ?? id.slice(0, -6) + '.' + id.slice(-6);
                if (/^\d{9,10}\.\d{6}$/.test(thread)) return { channel, thread };
            }
        }
    }
    throw new Error(
        'Paste a Slack channel or message link, or enter a channel ID starting with C or G.',
    );
}

export function activityChannel(input: string) {
    const { channel, thread } = target(input);
    if (thread)
        throw new Error(
            'Paste a channel link here. To follow one thread, use Slack channel with the message link.',
        );
    return channel;
}
