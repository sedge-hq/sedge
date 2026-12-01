import { describe, expect, it } from 'vitest';
import { github, google, microsoft, slack } from '../../../packages/oauth/src/providers';
import { BUILT_IN } from '../src/builtin-providers';

describe('the providers the Add account sheet offers', () => {
    it('are the ones @sedge-hq/oauth has built in, endpoints and help alike', () => {
        expect(BUILT_IN).toEqual([google(), microsoft(), github(), slack()]);
    });
});
