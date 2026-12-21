# Bakabase

Local media manager for organizing files of any type.

## Project Structure

- **Bakabase/** - Main application
  - `src/web/` - React frontend (TypeScript)
  - `src/apps/Bakabase.App/` - C# all-in-one desktop entry point (process entry + packaging inputs). Ships as `Bakabase.exe`. Every PC install is this app: it runs its own server and can switch its window to other servers it manages. The thin client (`Bakabase.Client.App`/`Bakabase.Client.Remoting`) was removed during the beta; there is no compatibility path for it
  - `src/apps/Bakabase.Shell/` - C# Avalonia shell (windows, tray, exit coordination, embedded browser). Talks to a host only through `IShellHost` (and optional abstractions such as `IMainViewSwitcher`); must not reference `Bakabase.Service` or `Bakabase.Remoting`
  - `src/apps/Bakabase.Remoting/` - C# relay to a server on **another machine**: signed loopback forwarding (YARP), pairing, path mapping, user-machine handlers, and the per-server relays the all-in-one uses to show and manage other servers. Must not reference `Bakabase.Service`, `Bakabase.Modules.Federation`, `Bakabase.Shell` or Avalonia
  - `src/apps/Bakabase.Service/` - C# HTTP API layer
  - `src/apps/Bakabase.Cli/` - C# offline build-time tool (SDK/constants generation). Reserve for dev-time codegen only.
  - `src/abstractions/` - C# interfaces & shared types
  - `src/modules/` - C# feature modules (preferred location for new features)
  - `src/legacy/` - C# historical core code, actively maintained
    - New features: prefer `modules/`, but `legacy/` OK if scope is small or tightly coupled with existing legacy code
- **Bakabase.Infrastructures/** - C# hosting & DI setup
- **LazyMortal/** - C# internal base framework

## Module Dependencies

```
Bakabase.App (all-in-one entry) → Bakabase.Shell            → abstractions
                                ↘ Bakabase.Service          → modules → abstractions
                                ↘ Bakabase.Remoting         → modules → abstractions
```

The shell references no host, and the Service never references `Bakabase.Remoting`:
the all-in-one composes its relays next to its in-process server (one slim container
and 127.0.0.1 port per managed server), and the Service reaches them only through
`IManagedServerService`. Pairing, signed owner requests and connection storage live in
`Bakabase.Modules.RemoteAccess` and are registered by both desktop and headless hosts;
the desktop adapter adds its UI relays and native playback. The release
contract (`src/scripts/check-release-contract.py`) enforces these edges. See
`.claude/rules/server-switching.md`.

Updating is handled by Velopack; there is no updater project in this repo.

## Common Commands

Before creating local test, build or acceptance artifacts, follow
[the local development storage rule](rules/local-artifacts.md). On Anobaka's
Mac, large outputs and command-scoped temporary files belong on ssd1.

```bash
# Frontend
cd Bakabase/src/web && yarn dev          # Start dev server
cd Bakabase/src/web && yarn run gen-sdk  # Regenerate API SDK (offline, no running backend required)

# Backend
dotnet build                                    # Build solution
dotnet run --project Bakabase/src/apps/Bakabase.App  # Run desktop app (all-in-one)

# Database Migration
# - ALWAYS generate via the command below; never hand-write or hand-edit a migration file.
# - Keep the generated migration pure-schema. Do NOT add `migrationBuilder.Sql(...)`
#   calls or any data-migration code inside it — we'd rather accept legacy data
#   loss (especially during beta) than ship a backfill that has to be reasoned
#   about, tested, and maintained alongside the schema change.
dotnet ef migrations add {MigrationName} --verbose --project src/legacy/Bakabase.InsideWorld.Business --startup-project src/apps/Bakabase.Service --context BakabaseDbContext
```

## SDK Generation

`yarn gen-sdk` runs fully offline — it drives `Bakabase.Cli` to emit a fresh
`swagger.json` + `constants.ts` from the built assemblies (no HTTP server,
no SQLite, no side effects), then feeds them through `swagger-typescript-api`
and `openapi-typescript`.

Pipeline source: `src/web/tools/gen-sdk.js` (orchestrator) +
`src/apps/Bakabase.Cli/` (swagger + constants emitters).

Outputs (all committed, **never hand-edit**):
- `src/web/src/sdk/Api.ts`
- `src/web/src/sdk/BApi2.d.ts`
- `src/web/src/sdk/constants.ts`

Scratch: `src/web/.sdk-cache/` (gitignored).

For **when** to regenerate and the rule about static data (e.g.
`ExtensionMediaTypes`) shipping via `constants.ts` instead of a runtime
endpoint, see `.claude/rules/api-conventions.md`.

## Commit & PR Conventions

- **Write commit messages and pull request titles/descriptions in English.**
  GitHub issues are the exception — those stay in Chinese (see the issue
  workflow below).
- Keep the conventional-commit prefixes already used in `git log`
  (`feat`, `fix`, `chore`, `ci`, `docs`, `refactor`, …).

## Desktop and server release versions

The root `version.json` and Git history determine the version for a branch
build. Keep `versionHeightOffset` at `-1` so the first stable commit has patch
number zero. The two branches use the height in different places.

| Branch | `version` in `version.json` | Published version |
| --- | --- | --- |
| `main` | `X.Y.0-beta.{height}` | The height supplies the beta suffix. The first published 2.5 beta was `2.5.0-beta.3`. |
| `release/vX.Y` | `X.Y` | The height supplies the patch number, starting at `X.Y.0`. Keep the two-component version for subsequent fixes on this branch. |

The suffix counts Git version height, so skipped builds can leave gaps in
published numbers. For a computed `-beta.0`, `deploy.yml` publishes `-beta`.
GitHub release tags add a leading `v`, as in `v2.4.0`.

### Cutting a stable line

1. On a local preparation branch from the intended `main` commit, commit the
   release inputs and change `X.Y.0-beta.{height}` to `X.Y-beta.{height}`.
   The two-component base makes `release.branchName` expand to `release/vX.Y`,
   matching `publicReleaseRefSpec`. Keep `release.firstUnstableTag` set to `beta`.
2. Preview the split with `nbgv prepare-release --nextVersion A.B.0 --what-if`,
   substituting the next development version for `A.B.0`. Check both the stable
   branch name and the next beta template. Run the same command without
   `--what-if` to create the stable branch and advance the preparation branch.
3. Before pushing, check out each branch and run
   `nbgv get-version -v CloudBuildNumber` from the repository root with full Git
   history. On the stable tip expect `X.Y.0` and
   `nbgv get-version -v PublicRelease` to print `True`. On the preparation
   branch expect `A.B.0-beta.N`. Push the stable tip when ready to publish and
   merge the next beta configuration into `main` through a PR.

## Workflow: Development Completion

After implementing an application change and passing the relevant checks,
**update the existing local Docker server and verify the deployed change**.
This is part of completing development; proceed without waiting for the user
to request deployment again. Follow
[the local Docker deployment rule](rules/local-docker-deployment.md).

Apply the issue workflow below and the user's instructions for commits, PRs
and merging. When merging is authorized, wait for the required checks on the
PR's current head to pass; then update the local deployment to the merged
revision when its application contents or version differ. Honor the user's
requested order, including local testing before opening a PR. Changes with no
effect on the running server do not require a restart; documentation-only and
rule-only changes also use the skip-CI convention below.

Before opening a PR or handing off a change, check each linked issue for
[illustrated release notes](#maintaining-illustrated-release-notes-by-issue).

## Workflow: GitHub Issue Management

After completing **any self-contained change** (a feature, fix, or refactor —
one logical unit of work), and before treating the task as done, check in with
the user about GitHub issues. Do this **once per completed change**, not per
file edit, and not for trivial in-progress steps.

Use `AskUserQuestion` to ask what the user wants, offering:

- **创建并关联 issue** — Create a concise Chinese issue describing the change,
  then reference it in the commit so GitHub auto-closes it.
- **跳过** — No issue action needed.

`AskUserQuestion` already appends an **Other** option, so the user can still
type custom instructions (e.g. "把 #12 #15 标记为已处理") without a dedicated
choice — do not add one.

### Creating an issue

Create issues with `gh issue create` against `anobaka/Bakabase`. Every created
issue MUST be:

- **中文** — title and body written in Chinese.
- **简洁** — a clear one-line title plus a short body (what changed / why).
- **Labelled** — pick appropriate label(s) from the existing repo labels.
  Common ones: `bug`, `enhancement`, `feature`, `chores`, `documentation`,
  `architecture optimization`, `breaking-changes`, `test`, `file-processor`,
  `third-party`, `translation`. Check `gh label list -R anobaka/Bakabase`
  when unsure; only create a new label if none fits.

```bash
gh issue create --repo anobaka/Bakabase \
  --title "简洁的中文标题" \
  --body "简要说明改动内容与原因" \
  --label "feature"
```

### Marking issues resolved in the commit

To let GitHub auto-close an issue, add a closing keyword line to the commit
message body — one per issue:

```
Closes #123      # general changes
Fixes #123       # bug fixes
```

Auto-close only fires when the commit reaches the **default branch** (directly
or via a merged PR). After `gh issue create` prints the new issue number, add
its `Closes #N` line to the commit for the change.

### Maintaining illustrated release notes by issue

For each user-facing feature, workflow change or notable fix, create or
update its story alongside the implementation. Skip internal maintenance,
tests, rule-only changes and work without a linked issue. Respect a decision
to skip issue creation. Existing Markdown notes remain available without a story.

1. **Link the change.** Put the closing line in the application commit that
   ships the change. The website and local publisher select issues from
   their own release ranges. A PR number alone cannot identify the issue.
   If a link exists only in a PR description, record the public commit SHA
   and issue numbers in `Bakabase.Docs/_automation/links.json`. Keep private
   associations and private-only copy in the publisher's local overrides.
2. **Write for users.** In the sibling `Bakabase.Docs` checkout, maintain
   one entry per issue number in `_automation/stories.json`. Explain what
   changed and how to use it in Chinese and English. Keep each entry usable
   on its own, without hard-coded release numbers. Use
   `_automation/editions.json` for optional version-specific copy. Leave
   `assets/releases.json` as the historical fallback. Follow the
   [story format and examples](https://github.com/anobaka/Bakabase.Docs/blob/main/_automation/README.md).
3. **Show the change.** For visible UI changes, capture the tested interface
   with safe sample data or reuse a supported demo. Store screenshots in
   `imgs/v25/` with bilingual captions. Check for private paths, identities
   and credentials. Use text alone when an image adds little.
4. **Verify and deliver.** Run `node --test _tests/*.test.cjs` from
   `Bakabase.Docs` using the [local scratch wrapper](rules/local-artifacts.md)
   on this Mac. Check both languages and any images at desktop and phone
   widths. When publication is authorized, commit the materials to Docs
   `main` and push directly before merging the application PR or publishing
   a local build. The local publisher reads committed materials from its
   local Docs checkout. Keep the closing keyword in Bakabase and
   use `Refs anobaka/Bakabase#N` in Docs. Report the story, any missing
   materials and any unpublished work in the handoff.

After publication, verify the issue appears in the appropriate website and
local release entries. For late corrections, refresh the
[local highlights](../scripts/changelog/README.md) from the updated Docs
commit. Preserve the [original Markdown archive](rules/changelog-archive.md)
and existing packages.

### Skip CI for docs / `.claude` changes

`deploy.yml` ("Build and Deploy") auto-runs on **every push to `main`** and on
push to `release/v*`. A `main` push publishes a beta; a `release/v*` push
publishes the corresponding stable. The version is never decided by the
workflow — `version.json` owns it and the pipeline reads it through nbgv, so
each `main` commit gets its own beta number. `debug-actions` is **not**
auto-deployed; deploy it via manual `workflow_dispatch`. `ci.yml` runs automatically
only on PRs and is enforced as a required status check via branch protection, so the
merge commit is never re-tested and deploy is not gated on CI.

Because `main` auto-deploys, add **`[skip ci]`** to the **merge commit** for a
PR that touches **only** documentation, `.claude/**`, or other non-code files,
so it doesn't trigger a build + OSS deploy + GitHub release. The same applies
to documentation commits made directly on a deployment branch. It does **not**
affect `Closes #N` issue auto-closing.

Do **not** skip CI for `.github/**` changes — CI/CD config edits should run
the pipeline so the change itself gets validated.

**Do not put a skip directive in documentation PR branch commits.** Run the
normal PR checks and wait for the current head to pass before merging. Skipped
required PR workflows leave pending checks that block merging; a successful
manual run does not clear those skipped checks in this repository. Push a
commit without a skip directive to resume PR CI, as described in the
[GitHub documentation](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/skip-workflow-runs).
When merging, explicitly include the skip directive in the merge commit
message so the documentation update does not publish a beta.

```
docs: 更新 GitHub issue 管理工作流程 [skip ci]

Closes #123
```

**Trap**: GitHub matches the skip tokens (`[skip ci]`, `[ci skip]`,
`[no ci]`, `[skip actions]`, `[actions skip]`) as literal substrings
*anywhere* in the commit message — subject **or** body. So when a
commit's body *describes* the directive (e.g. explaining a workflow's
manual-override path), don't write the literal token inline, or that
commit itself will skip the pipeline. Reword it (`the skip-ci
directive`, `[ skip ci ]` with spaces, etc.) instead.

## 自动化 Issue 处理规范

当被要求处理 GitHub Issue 时，你必须严格遵循以下 4 步流程：

1. **审阅**：使用 `gh` 命令获取 Issue 详情，并结合本地代码库进行分析。
2. **确认（强制暂停）**：向我口述排查结果和你的修改计划。此时**必须停止操作**，并明确询问我：“是否同意按此方案处理？”
3. **处理**：只有在我明确回复同意（如"yes"、"继续"）后，你才可以新建分支并开始修改代码。
4. **提 PR**：代码修改并测试完成后，使用 `gh pr create` 提交 Pull Request，在描述中关联 Issue 号（例如 Closes #xxx），并将 PR 的网页链接输出给我。
