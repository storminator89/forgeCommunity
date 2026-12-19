# ForgeCommunity on ChatGPT Sites

[Open ForgeCommunity](https://forge-community.dsgvision.chatgpt.site/) · Release 118

This directory contains the hosted application, its assets and the D1 migrations.
It uses Vinext, Cloudflare Workers, D1 (`DB`) and R2 (`BUCKET`). The repository
root remains the self-hosted Next.js application with its own database and scripts.
Changes to one edition need to be reviewed separately for the other.

The hosted edition includes a personal dashboard, onboarding, search suggestions,
course covers, quiz feedback, project ratings, feed polls and reactions, direct
messages, optional online status and an installable mobile interface.
Moderators can review public reports. Only admins can review private reports.

## Run a local preview

Use Node.js 24 and run these commands from the repository root.

```sh
cd sites
npm ci
npm run build
```

For a **new, empty local database**, apply the migrations once in filename order.
On an existing local database, apply only the missing files in journal order.

```sh
for file in drizzle/*.sql; do
  node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js \
    d1 execute DB --local --config dist/server/wrangler.json \
    --persist-to .wrangler/state --file "$file" || break
done
```

Run `npm start` in this directory to start the preview on the loopback address
printed by Wrangler. Use a fresh private `NEXTAUTH_SECRET` binding for group
invitations. Keep it out of source control. Optional OAuth settings are
documented in [.dev.vars.example](.dev.vars.example).

## Publication

The deployment uses a separate Sites project. The checked-in manifest contains
the binding names only. Project identity, secrets, database contents, uploads,
generated clients and build output are excluded. A push to GitHub alone does
not deploy the application. Publish through the linked Sites project after
building and reviewing any new migrations in [drizzle](drizzle).
