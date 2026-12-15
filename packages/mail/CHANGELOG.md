# @sedge-hq/mail

## 0.3.0

### Minor Changes

- [#118](https://github.com/sedge-hq/sedge/pull/118) [`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Receive mail from a scanner or other local device without setting up a mailbox.

### Patch Changes

- Updated dependencies [[`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4), [`d123fc7`](https://github.com/sedge-hq/sedge/commit/d123fc7514065748fece87bdcbce6fb991747aa0)]:
  - @sedge-hq/kit@0.9.0
  - @sedge-hq/oauth@0.4.0

## 0.2.4

### Patch Changes

- Updated dependencies [[`2191b9b`](https://github.com/sedge-hq/sedge/commit/2191b9bf583cb035b6a7d8edf0f4090ccedcfb7c)]:
  - @sedge-hq/oauth@0.3.0

## 0.2.3

### Patch Changes

- Updated dependencies [[`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010)]:
  - @sedge-hq/kit@0.8.0
  - @sedge-hq/oauth@0.2.2

## 0.2.2

### Patch Changes

- Updated dependencies [[`c0e8708`](https://github.com/sedge-hq/sedge/commit/c0e870800ce40c01052a326f821824b0b1959d90)]:
  - @sedge-hq/kit@0.7.0
  - @sedge-hq/oauth@0.2.1

## 0.2.1

### Patch Changes

- Updated dependencies [[`b043cd3`](https://github.com/sedge-hq/sedge/commit/b043cd342f4388912fbd5bd499daeb6e23c673ea)]:
  - @sedge-hq/kit@0.6.0
  - @sedge-hq/oauth@0.2.0

## 0.2.0

### Minor Changes

- [`e7db0f8`](https://github.com/sedge-hq/sedge/commit/e7db0f89b74df463c184aac64b20edc6c30b2f24) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The email channel and mailbox signal can sign in with a Google or Microsoft account instead of a
  password, so Outlook.com and Microsoft 365 work, and Gmail no longer needs an app password. Set
  `account` to the account's name; the address comes from the sign-in.

### Patch Changes

- Updated dependencies [[`e7db0f8`](https://github.com/sedge-hq/sedge/commit/e7db0f89b74df463c184aac64b20edc6c30b2f24), [`e7db0f8`](https://github.com/sedge-hq/sedge/commit/e7db0f89b74df463c184aac64b20edc6c30b2f24)]:
  - @sedge-hq/kit@0.5.0
  - @sedge-hq/oauth@0.1.0

## 0.1.0

### Minor Changes

- [`7e66c04`](https://github.com/sedge-hq/sedge/commit/7e66c043d11cc9cfd1e6f5909fe2743c390d0bb2) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - New package for email, over IMAP and SMTP. The `email` channel lets you write to sedge and get its
  answers by email, in the same thread; it pairs through an emailed code, and then only reads mail
  your mail server found your own domain vouched for (DMARC or DKIM), so a forged `From` gets no
  answer. The `mailbox` signal wakes sedge on new mail without marking it read, and its actions send,
  reply to, move and mark mail.
