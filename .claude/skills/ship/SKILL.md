---
name: ship
description: Get a change from the working tree to a Vercel preview and, when asked, to production. Use when work is ready to show, or when asked to merge or deploy.
---
# Ship

1. `npm run check:content && npm run build`, and a playtest for anything visible.
2. Commit on a branch, push, open a PR against `main`. The repo is public: PR text carries no private
   detail. Say what changed and what you checked; attach a screenshot.
3. Vercel's GitHub integration builds a preview for every PR and comments with the link. Previews need a
   Vercel login, so Bhargava opens them, or use the built-in browser on their machine.
4. **Merge only when Bhargava says so.** Squash-merge; production then deploys from `main`. Confirm the PR
   really reports `merged` before saying it is.

With the Vercel CLI (on Bhargava's machine, when reachable): `vercel` makes a preview from the working tree
without a push, `vercel inspect <url>` and `vercel logs <url>` explain a failed build. `vercel --prod`
is a production deploy and needs an explicit ask, like a merge.

After a production deploy, load the live site once and enter the city before reporting it live.
