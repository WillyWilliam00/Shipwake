// The refs a `git push` updates, as git gives them to the pre-push hook on stdin:
// `<local ref> <local sha> <remote ref> <remote sha>`, one line per ref.

/** The remote refs of a pre-push input that update main (including deleting it). */
export function pushesToMain(stdin: string): string[] {
  return stdin
    .split("\n")
    .map((line) => line.trim().split(/\s+/)[2])
    .filter((remoteRef): remoteRef is string => remoteRef === "refs/heads/main");
}
