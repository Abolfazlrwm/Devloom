# Publishing DEVLOOM

The GitHub Release pipeline (push a `v*` tag) already ships a downloadable
`.vsix` on every release — that channel is fully automatic and needs no
credentials at all. Two registries can additionally list the extension:

| Registry                         | Account needed                               | Card needed |
| -------------------------------- | -------------------------------------------- | ----------- |
| [Open VSX](https://open-vsx.org) | Free Eclipse Foundation account (email only) | **No**      |
| Visual Studio Marketplace        | Azure DevOps account (PAT with Manage scope) | Sometimes\* |

\* Marketplace sign-up asks for payment verification in some regions and is
unavailable in others; if that blocks you, publish to Open VSX instead —
it is the registry VSCodium, Gitpod, Windsurf and Theia install from, and
VS Code users can always fall back to the one-line installer or the VSIX.

## Publishing to Open VSX (recommended, no card required)

1. **Create the account**: go to <https://open-vsx.org> → _Sign in to
   Open VSX_. Sign-in uses an Eclipse Foundation account — create one for
   free with an email address when prompted. No card, no subscription.
2. **Create the token**: user menu → _Settings_ → _Access Tokens_ →
   _Create Token_ (description e.g. `devloom publish`).
3. **Store the secret in GitHub**: repo → _Settings_ → _Secrets and
   variables_ → _Actions_ → _New repository secret_.
   - Name: `OVSX_PAT`
   - Secret: the token value
4. **Run the workflow**: repo → _Actions_ → **Publish to Open VSX** →
   _Run workflow_ (branch `main`). It packages the extension, creates the
   `Abolfazlrwm` namespace if needed, and uploads the version declared in
   `package.json`. Every future `v*` tag publishes automatically.

The extension page will appear at
<https://open-vsx.org/extension/Abolfazlrwm/devloom>.

## Publishing to the Visual Studio Marketplace (optional)

Requires one credential that only the repository owner can create: an
Azure DevOps personal access token (PAT) with Marketplace permissions.
A GitHub token is **not** accepted — the Marketplace lives on Azure
DevOps infrastructure and answers GitHub PATs with:

```
ERROR  TF400813: The user '...' is not authorized to access this resource.
```

### One-time setup (about 5 minutes)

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

### Publishing manually from a terminal

```bash
pnpm install --frozen-lockfile
pnpm vsce publish --no-dependencies -p <AZURE_DEVOPS_PAT>
# or, for Open VSX:
pnpm ovsx publish devloom-*.vsix -p <OPEN_VSX_TOKEN>
```

Notes:

- `vsce publish` with a `patch`/`minor`/`major` argument **bumps and
  commits** the version before uploading (npm-version style). Prefer
  committing the version bump yourself and calling `vsce publish` with
  no argument — that is what the workflows do.
- The extension already validates cleanly with `vsce package`
  (repository URL, LICENSE, README, icon and engine range are declared).

## Updating a published version

1. Land the changes on `main` and tag `vX.Y.Z` (GitHub Release + VSIX).
2. Run the publish workflow(s) — or rely on the automatic `v*` tag
   trigger — to upload whatever `package.json` declares.
3. Registry review is usually near-instant for extension updates.
