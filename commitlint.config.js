// Conventional Commits: release-please builds versions and the changelog from them (see AGENTS.md).
export default {
  extends: ["@commitlint/config-conventional"],
  // Dependabot's commit bodies carry long links and a YAML footer that break the line-length rules. Its commits are
  // recognised by the sign-off it adds; everyone else's commits keep every rule.
  ignores: [(message) => /^Signed-off-by: dependabot\[bot\] <support@github\.com>$/m.test(message)],
};
