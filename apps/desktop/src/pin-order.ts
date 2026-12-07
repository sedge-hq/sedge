// What's pinned comes first in its sidebar section, in the order it was pinned; the rest keep their
// own order after it. Plain functions, tested as such (pins.ts keeps the pins).

export const pinnedFirst = <T>(
    items: readonly T[],
    name: (item: T) => string,
    pins: readonly string[],
): T[] => {
    const at = (item: T) => pins.indexOf(name(item));
    return [
        ...items.filter((i) => at(i) >= 0).toSorted((a, b) => at(a) - at(b)),
        ...items.filter((i) => at(i) < 0),
    ];
};

/** Adds `name` at the end of the pins, or takes it out. */
export const togglePin = (pins: readonly string[], name: string, on: boolean): string[] =>
    on ? [...pins.filter((p) => p !== name), name] : pins.filter((p) => p !== name);
