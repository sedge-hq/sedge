// A chat's whole tree for `/tree`: your messages and the answers, on every branch, in order. pi
// keeps the branches you left in the same session file. No NSH imports, so the tests can run it.

type Entry = {
    id: string;
    parentId?: string | null;
    type: string;
    message?: { role: string; content?: unknown };
};
export type TreeNode = { entry: Entry; children: TreeNode[]; label?: string };

/** `depth`: how many branchings lie above it. `current`: it's on the branch the chat is on. */
export type TreeRow = {
    id: string;
    from: 'you' | 'sedge';
    text: string;
    depth: number;
    current: boolean;
};

const textOf = (content: unknown): string =>
    typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content
                .filter((c: { type?: string }) => c.type === 'text')
                .map((c: { text?: string }) => c.text ?? '')
                .join('')
          : '';

export function treeRows(tree: TreeNode[], leafId: string | null): TreeRow[] {
    // The way from the leaf up to the start is the current branch.
    const parents = new Map<string, string | null>();
    const all = [...tree];
    for (let node = all.pop(); node; node = all.pop()) {
        parents.set(node.entry.id, node.entry.parentId ?? null);
        all.push(...node.children);
    }
    const current = new Set<string>();
    for (let id = leafId; id && !current.has(id); id = parents.get(id) ?? null) current.add(id);

    const rows: TreeRow[] = [];
    // A stack, not recursion: a long chat is one very deep line of children.
    const next = tree.map((node) => ({ node, depth: 0 })).reverse();
    for (let at = next.pop(); at; at = next.pop()) {
        const { entry, children } = at.node;
        const role = entry.type === 'message' ? entry.message?.role : undefined;
        const text = textOf(entry.message?.content).replace(/\s+/g, ' ').trim();
        if (text && (role === 'user' || role === 'assistant'))
            rows.push({
                id: entry.id,
                from: role === 'user' ? 'you' : 'sedge',
                text,
                depth: at.depth,
                current: current.has(entry.id),
            });
        const depth = at.depth + (children.length > 1 ? 1 : 0);
        for (const node of [...children].reverse()) next.push({ node, depth });
    }
    return rows;
}
