# Build checks

Runs the checks of private projects on GitHub-hosted runners. The projects' source and their detailed
logs are not published here: public logs show counts only, and details are encrypted for the owner.

One folder and one set of workflows per project; `ci/environments.json` lists which workflow may use which
environment and secret. `node ci/verify.mjs` checks it on every change.
