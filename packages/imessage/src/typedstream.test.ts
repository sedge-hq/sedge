import { describe, expect, it } from 'vitest';
import { decodeAttributedBody } from './typedstream';

const ascii = (text: string) => [...new TextEncoder().encode(text)];

/** An `attributedBody` as Messages writes it, around a string of this many bytes. */
const archived = (text: string) => {
    const utf8 = [...new TextEncoder().encode(text)];
    const n = utf8.length;
    const length =
        n < 0x80
            ? [n]
            : n <= 0xffff
              ? [0x81, n & 0xff, n >> 8]
              : [0x82, n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24];
    return new Uint8Array([
        0x04,
        0x0b,
        ...ascii('streamtyped'),
        // The system version, itself a 0x81 integer: the string isn't found by looking for one.
        0x81,
        0xe8,
        0x03,
        0x84,
        0x01,
        0x40,
        0x84,
        0x84,
        0x84,
        0x12,
        ...ascii('NSAttributedString'),
        0x00,
        0x84,
        0x84,
        0x08,
        ...ascii('NSObject'),
        0x00,
        0x85,
        0x92,
        0x84,
        0x84,
        0x84,
        0x08,
        ...ascii('NSString'),
        0x01,
        0x94,
        0x84,
        0x01,
        0x2b,
        ...length,
        ...utf8,
        0x86,
        0x84,
        0x02,
        0x69,
        0x49,
        0x01,
        0x05,
        0x92,
        0x84,
        0x84,
        0x84,
        0x0c,
        ...ascii('NSDictionary'),
        0x00,
    ]);
};

describe('the text Messages keeps only in attributedBody', () => {
    it('reads a short message, in UTF-8', () => {
        expect(decodeAttributedBody(archived('hello'))).toBe('hello');
        expect(decodeAttributedBody(archived('café at 7? 🤖'))).toBe('café at 7? 🤖');
    });

    it('reads lengths written in two bytes and in four', () => {
        const long = 'a'.repeat(300);
        expect(decodeAttributedBody(archived(long))).toBe(long);
        const longer = `${'é'.repeat(40_000)}!`;
        expect(decodeAttributedBody(archived(longer))).toBe(longer);
    });

    it('gives nothing for bytes that are not an archived string, or are cut short', () => {
        expect(decodeAttributedBody(new Uint8Array(ascii('just bytes')))).toBeUndefined();
        const cut = archived('hello there');
        expect(decodeAttributedBody(cut.subarray(0, cut.indexOf(0x2b) + 4))).toBeUndefined();
    });
});
