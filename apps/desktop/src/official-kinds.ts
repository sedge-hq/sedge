import { OFFICIAL_KINDS } from '../../../packages/protocol/src/connector-catalog';
export {
    OFFICIAL_KINDS,
    connectorStatus,
    settingLabel,
    suggestedEvent,
    officialKind,
    searchConnectors,
    type OfficialKind,
} from '../../../packages/protocol/src/connector-catalog';

type Installed = { name: string; type: string; summary: string; origin?: string };
export type KindChoice<K extends Installed> = {
    name: string;
    title: string;
    summary: string;
    /** It's installed: this is it. */
    kind?: K;
    /** It isn't: the package that brings it. */
    package?: string;
};

/** What New channel or New signal offers: sedge's own in their order, installed or not, then the rest. */
export function kindChoices<K extends Installed>(
    type: 'channel' | 'signal',
    installed: ReadonlyArray<K>,
): Array<KindChoice<K>> {
    const here = installed.filter((kind) => kind.type === type);
    const own = OFFICIAL_KINDS.filter((kind) => kind.type === type);
    return [
        ...own.map((kind) => {
            const there = here.find(
                (k) =>
                    k.name === kind.name && (!k.origin || k.origin === '@sedge-hq/' + kind.package),
            );
            return {
                name: kind.name,
                title: kind.title,
                summary: there?.summary ?? kind.line,
                ...(there ? { kind: there } : { package: kind.package }),
            };
        }),
        ...here
            .filter(
                (k) =>
                    !own.some(
                        (kind) =>
                            kind.name === k.name &&
                            (!k.origin || k.origin === '@sedge-hq/' + kind.package),
                    ),
            )
            .map((kind) => ({
                name: kind.name,
                title: own.some((old) => old.name === kind.name)
                    ? kind.name + ' · ' + kind.origin
                    : kind.name,
                summary: kind.summary,
                kind,
            })),
    ];
}
