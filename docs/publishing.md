# Publishing DEVLOOM to the Visual Studio Marketplace

The GitHub Release pipeline (push a `v*` tag) already ships a downloadable
`.vsix` on every release. Publishing to the **Marketplace** additionally
requires one credential that only the repository owner can create: an
Azure DevOps personal access token (PAT) with Marketplace permissions.
A GitHub token is **not** accepted — the Marketplace lives on Azure
DevOps infrastructure and answers GitHub PATs with:

```
ERROR  TF400813: The user '...' is not authorized to access this resource.
```

## One-time setup (about 5 minutes)

1. **Create an Azure DevOps organization** (free) at
   <https://dev.azure.com> — e.g. `dev.azure.com/abolfazlrwm`.
2. **Create the PAT**: user icon → _Personal access tokens_ → _New token_.
   - Organization: **All accessible organizations**
   - Scopes: **Custom defined → Marketplace → Manage**
   - Expiration: your choice (90 days is a sensible default)
3. **Store the secret in GitHub**: repo → _Settings_ → _Secrets and
   variables_ → _Actions_ → _New repository secret_.
   - Name: `VSCE_PAT`
   - Secret: the token value
4. **Run the workflow**: repo → _Actions_ → **Publish to Marketplace** →
   _Run workflow_. It packages the extension, creates the publisher
   `Abolfazlrwm` if it does not exist yet, and uploads
   `Abolfazlrwm.devloom` with the version from `package.json`.

## Publishing manually from a terminal

```bash
pnpm install --frozen-lockfile
pnpm vsce publish --no-dependencies -p <AZURE_DEVOPS_PAT>
```

Notes:

- `vsce publish` with a `patch`/`minor`/`major` argument **bumps and
  commits** the version before uploading (npm-version style). Prefer
  committing the version bump yourself and calling `vsce publish` with
  no argument — that is what the workflow does.
- The extension already validates cleanly with `vsce package`
  (repository URL, LICENSE, README, icon and engine range are declared).

## Updating a published version

1. Land the changes on `main` and tag `vX.Y.Z` (GitHub Release + VSIX).
2. Run the Publish workflow — it publishes whatever `package.json`
   declares on the default branch.
3. Marketplace review is usually near-instant for extension updates.
