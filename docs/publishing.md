# Publishing DEVLOOM

The release pipeline ships itself: pushing a `v*` tag runs the verification
matrix, packages the `.vsix` and attaches it to a GitHub Release — fully
automatic, no credentials, no registries, no manual steps. Users install
from that Release directly or through the one-line installer, and every
editor that reads a registry reads **Open VSX** after one free, cardless
setup step.

## Channels

| Channel                          | Who does what                                 | Card needed | Cost |
| -------------------------------- | --------------------------------------------- | ----------- | ---- |
| GitHub Releases + installer      | nothing — automatic on every `v*` tag         | **No**      | free |
| [Open VSX](https://open-vsx.org) | maintainer creates one free access token once | **No**      | free |

The Visual Studio Marketplace is **intentionally out of the pipeline**: its
Azure DevOps sign-up requires regional payment verification (a bank card)
in some regions and is unavailable outright in others (`TF400813`). DEVLOOM
is cardless by design — the GitHub Release VSIX covers every editor, and
Open VSX covers VSCodium, Gitpod, Windsurf and Theia. Do not re-attempt the
Marketplace; if a future maintainer wants it anyway, `pnpm vsce publish`
still works locally, but no workflow depends on it.

## One-line install (always available, zero setup)

```bash
curl -fsSL https://raw.githubusercontent.com/Abolfazlrwm/Devloom/main/scripts/install.sh | sh
```

Resolves the latest release tag, downloads its `.vsix` and installs it
through the first editor CLI it finds (`code`, `codium`, `code-oss`).

## Open VSX (one free token, no card)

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

Until the token is configured the workflow **skips cleanly with a warning**
— releases keep shipping through GitHub Releases, and CI stays green.

The extension page will appear at
<https://open-vsx.org/extension/Abolfazlrwm/devloom>.

## Publishing manually from a terminal

```bash
pnpm install --frozen-lockfile
pnpm vsix                                     # build devloom-<version>.vsix
pnpm ovsx publish devloom-*.vsix -p <OPEN_VSX_TOKEN>
```

## Updating a published version

1. Land the changes on `main` and tag `vX.Y.Z` (GitHub Release + VSIX
   happen automatically).
2. The Open VSX workflow uploads whatever `package.json` declares —
   automatically on the tag, or manually via _Run workflow_.
3. Registry review is usually near-instant for extension updates.
