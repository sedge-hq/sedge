// What to suggest in an empty conversation: a few short, varied first messages, the ones that
// fit what's connected first (a GitHub signal, a watched folder, a channel). No NSH imports, so
// the tests can run it.

type Connection = { name: string; kind: string; type: string };

/** Up to `max` suggestions for the conversation of `owner` (`main` for sedge itself). */
export function suggestionsFor(owner: string, connections: Connection[], max = 5): string[] {
    const kinds = new Set(connections.map((c) => c.kind));
    const tailored: string[] = [];
    if (kinds.has('github')) tailored.push('Watch CI and tell me when main breaks');
    if (kinds.has('github')) tailored.push('Review my open pull requests');
    if (kinds.has('files')) {
        const watched = connections.find((c) => c.kind === 'files')!;
        tailored.push(`What changed in ${watched.name} today?`);
    }
    if (kinds.has('mailbox') || kinds.has('mail')) tailored.push('Summarize my unread mail');
    if (kinds.has('calendar')) tailored.push("What's on my calendar tomorrow?");
    const general =
        owner === 'main'
            ? [
                  'Summarize what landed this week',
                  'Watch CI and tell me when main breaks',
                  'Review my open pull requests',
                  'What changed in the roadmap?',
                  'Draft release notes',
                  'Remind me to check the deploy at 5',
              ]
            : [
                  'What are you working on?',
                  'Check your last three runs and tell me what failed',
                  'Summarize what you did this week',
                  'What would you change about your instructions?',
              ];
    return [...new Set([...tailored, ...general])].slice(0, max);
}
