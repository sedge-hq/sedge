// What counts as an emoji for an app's or a dashboard's icon. Its own file, with no imports, so the
// desktop app can use it without loading the rest of core.

/** One emoji, as an app's or a dashboard's icon: a picture, a flag or a keycap, not a word. */
export const isEmoji = (icon: string) =>
    /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(icon) &&
    icon.length <= 16 &&
    !/[\p{L}\p{N}]{2}/u.test(icon);
