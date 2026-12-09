/**
 * The text of a message whose `text` column is empty: newer Messages keep it only in
 * `attributedBody`, an `NSAttributedString` archived as a typedstream. Its string is the first
 * object after the `NSString` class name: a `+` (the type of a C string), then its length in
 * bytes, then the UTF-8 itself. The length is one byte, or 0x81 and two bytes, or 0x82 and four
 * (little-endian), as typedstream writes integers. `undefined` when it isn't in that shape.
 */
export const decodeAttributedBody = (data: Uint8Array): string | undefined => {
    const at = indexOf(data, NSSTRING);
    if (at === -1) return undefined;
    // After the class name come its version and a reference or two; the `+` follows close by.
    let i = at + NSSTRING.length;
    const end = Math.min(data.length, i + 64);
    while (i < end && data[i] !== PLUS) i++;
    if (i >= end) return undefined;
    i++;
    const first = data[i];
    if (first === undefined) return undefined;
    let length: number;
    if (first === INT16) {
        if (i + 3 > data.length) return undefined;
        length = data[i + 1]! | (data[i + 2]! << 8);
        i += 3;
    } else if (first === INT32) {
        if (i + 5 > data.length) return undefined;
        length =
            (data[i + 1]! | (data[i + 2]! << 8) | (data[i + 3]! << 16) | (data[i + 4]! << 24)) >>>
            0;
        i += 5;
    } else if (first < 0x80) {
        length = first;
        i += 1;
    } else return undefined;
    if (i + length > data.length) return undefined;
    return new TextDecoder().decode(data.subarray(i, i + length));
};

const NSSTRING = new TextEncoder().encode('NSString');
const PLUS = 0x2b;
const INT16 = 0x81;
const INT32 = 0x82;

const indexOf = (data: Uint8Array, needle: Uint8Array) => {
    outer: for (let i = 0; i <= data.length - needle.length; i++) {
        for (let j = 0; j < needle.length; j++) if (data[i + j] !== needle[j]) continue outer;
        return i;
    }
    return -1;
};
