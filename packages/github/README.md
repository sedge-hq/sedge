# @sedge-hq/github

GitHub for [sedge](https://sedge.sh), the always-on agent. Choose which updates matter.

- **`github-ci`**: Actions runs that fail on a branch ("CI failed on main of me/app: lint").
- **`github`**: pull requests waiting for your review, issues and PRs assigned to you, and where
  you're mentioned.

These two signals report what happens after you connect them. In `sedge`, say "tell me when CI fails on
main of me/app" or "tell me when someone asks for my review": sedge installs this package, asks for
a token in a hidden field (a fine-grained token that can read the repositories, and their Actions
for `github-ci`), and keeps it in your keychain. GitHub Enterprise works too (`api`).

Or sign in instead of pasting a token: set **`account`** to a GitHub account you signed in to with
sedge (`sign_in`). Use the one-time code or a browser redirect
([Accounts](https://github.com/sedge-hq/sedge/blob/main/docs/accounts.md#github)). It asks for the
`repo` scope. Give `token` or `account`, not both; connections with a token keep working as they
are.

Settings: `github-ci` takes `repo` and an optional `branch` (default every branch); `github` takes
`watch` (any of `reviews`, `assigned`, `mentions`; default all three) and `repos` to narrow it to
some repositories. Each event's details carry its `url` (and `by` for CI, `pullRequest` for
assignments), for sedge's `when` conditions.

## Releases

Use `github-release` for new versions of an app or library. Enter `owner/name` or the project’s
GitHub URL. Public projects work without an account. For private projects, use `account` or
`token`. Enable `previews` for prereleases. The first check establishes a baseline. Each check
looks at the latest 100 releases. It reports `repo`, `tag`, `title`, `published`, `url` and `preview`.

[Channels and signals](https://github.com/sedge-hq/sedge/blob/main/docs/channels-and-signals.md) · MIT
