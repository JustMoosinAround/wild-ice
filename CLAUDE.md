# Notes for Claude

## Working with the owner

- When pointing to a setting or page on another site (Strava, Garmin, Cloudflare,
  Wix, Resend, Dropbox...), give the direct URL, not a menu path.
- Default to the free option at every opportunity.
- Keep phone notifications to a minimum.
- Ask before changing the ice model's reset rules.
- Never paste or print tokens or secrets; never commit personal skating data
  (backtest.local.yaml, Strava/Garmin exports).
- American spelling everywhere: color, not colour.

## Commits and pull requests

- Never credit Claude or any AI tool: no Co-Authored-By or "Generated with" lines,
  and no session links.
- Commit as the owner, not as Claude, in web sessions too. Before the first commit,
  check `git config user.name` and `git config user.email`. If they aren't the
  owner's, set them for this repo only: the name is `JustMoosinAround`, and
  `git log --author=JustMoosinAround -1 --format=%ae` prints the email.
  If that prints nothing, ask before committing.
