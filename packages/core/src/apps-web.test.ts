import { describe, expect, it } from 'vitest';
import { describeApp, pageProblems } from './apps';

const PAGE = `<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css">
<script src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js"></script>
<div id="eq"></div>
<script type="module">
import { Chess } from 'https://esm.sh/chess.js@1.0.0';
const board = new Chess();
katex.render('x^2', document.getElementById('eq'));
sedge.on('change', () => {});
await sedge.ready;
</script>`;

describe('an app page that loads from the web', () => {
    it("isn't refused for a CDN script, its styles or an import of a URL", () => {
        expect(pageProblems(PAGE, { title: 'Maths' })).toEqual([]);
    });

    it('names the hosts it loads code from on the card you approve', () => {
        expect(describeApp('maths', { title: 'Maths' }, PAGE)).toContain(
            'It loads code from the web: cdn.jsdelivr.net, esm.sh.',
        );
        expect(describeApp('todo', { title: 'To do' }, '<p>Hi</p>')).not.toContain('loads code');
    });
});
