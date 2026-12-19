# Conversation Controls / 优化对话控件

English | [中文](README.md)

DSH plugin `dsh-conversation-controls`, extending `dsh-turn-delete` 0.2.5.

## Compatibility

Version 0.5.1 targets DSH 0.3.0-rc.4 and declares `engines.dsh: ^0.3.0-rc.4`. The range accepts that prerelease and later 0.3.x releases, but excludes 0.2.x and 0.4.0. Other 0.3.x releases still need API compatibility verification. DSH gives this declaration priority when checking compatibility; version 0.4.1's old DSH peer ranges reject the new runtime.

## Features

Version 0.5.1 targets DSH 0.3.0-rc.4, preserves the 0.4.2–0.5.0 fixes, and supports the list-based `turnTail` slot and durable message identity, using the public user-action slot, current primitive exports, and asynchronous projection registration. Inline editing is preserved. Navigation and hidden-message filtering still adapt internal components; refresh the page after enabling or disabling the plugin.

- Delete a completed turn using its trash action. Legacy deletion markers remain supported. Version 0.3.1 also removes deleted turns from the right navigation rail, including after reload, session changes and history paging. A whole-log projection supplies deletion state; a reversible chat component adapter filters both navigation sources. Revalidate the adapter when upgrading DSH because 0.2.x has no public navigation filter API.
- Version 0.4.0 adds Edit immediately before Copy on the latest user prompt. Since 0.4.1, Edit turns that message into an inline text field with Cancel (Esc) and Send (Ctrl/Cmd+Enter) buttons. Sending preserves attachments, removes the previous prompt and its subsequent responses/tool records from the visible chat and model context, then queues the revised prompt to generate a new response. Completed external operations are not undone. The action is disabled while running. The official `user-actions` slot places the button, while a reversible user-node adapter supplies inline editing; a session factory keeps the editor alive during replacement and reports recoverable or uncertain submission failures.
- Version 0.4.4 distinguishes host system-prompt cleanup from plugin deletion markers. Normal cleanup no longer hides the latest question and answer or moves Edit to an older prompt. Host and client share marker recognition, and a projection version bump rebuilds cached deletion state without changing session logs. Unattributed empty v4 system replacements no longer hide a whole turn; their original surface replacements still apply.
- Version 0.4.3 fixes restart failures caused by deletion/resend system markers outside an open turn and step. v4 markers now use a complete maintenance lifecycle with a separate historical target, and synchronize DSH 0.2.1's maintenance counter before the driver wakes. Unknown counter shapes are rejected before writing. Maintenance turns are hidden and add no model messages. Existing corrupt histories require a separately validated backup and repair. Run `DSH_V4_ROOT=/path/to/extracted/dsh node scripts/check-v4.mjs` against the real v4 host, including `dsh-agent-loop` and its runtime dependencies, to verify strict restore, retry, and subsequent driver turns without model calls. Revalidate this adapter when upgrading DSH.
- Version 0.4.2 fixes old answers remaining visible after Edit and Send. Session-scoped rules use the durable deletion projection and DSH 0.2.1 turn attributes to hide old prompts, grouped responses, tools and automatic continuation turns without waiting for memoized tail rows to rerender. Reloads and later history mounts preserve this state; other chats are unaffected. Revalidate the host DOM contract when upgrading DSH.
- The Edit button beside the latest user prompt is the only editing entry point. The former Edit last prompt action below the composer has been removed.
- Maintenance leases, optimistic sequence checks and persistence flushing protect edits. Running and subagent sessions cannot be edited.
- Request bodies use async iteration, including bodies replayed by the WSL router, fixing the indefinitely pending deletion dialog.

## Install from GitHub

Use a fixed Git tag from [hasagiiii/dsh-conversation-controls](https://github.com/hasagiiii/dsh-conversation-controls). Once version 0.5.1 is released and the `v0.5.1` tag is pushed, ask DSH to install the following source through its plugin manager:

```text
git+https://github.com/hasagiiii/dsh-conversation-controls.git#v0.5.1
```

Alternatively, run:

```sh
dsh plugin --profile desktop add -w "git+https://github.com/hasagiiii/dsh-conversation-controls.git#v0.5.1"
```

The CLI adds the package to the `desktop` profile. Then enable the `dsh-conversation-controls` bundle in the plugin manager, or add it to the profile's `dsh.profile.bundles`. Follow the plugin manager's resulting status and next steps; restart only if requested. Remove the old `dsh-turn-delete` bundle if present to avoid duplicate controls.

Release tags must include the prebuilt `lib` files, so installation does not require a local checkout or a build. This version is not published to npm.

## Development and verification

Build with `pnpm install --frozen-lockfile` and `pnpm run build`; verify with `pnpm test` and `pnpm run smoke`. Package with `pnpm pack`.

Development dependencies use DSH 0.3.0-rc.4, React 19, Cordis 4.2.1 and Node 22 types. Also run `node scripts/runtime-smoke.cjs` and `node tests/client-bundle-runtime.cjs` against the installed runtime using `DSH_INSTALL_DIR` (use the host Node for ASAR installations). The HTTP routes accept only admitted owner Peers. Avoid linking a source checkout with development kernel dependencies into the running host.

Based on [TiJun-Prime/dsh-turn-delete](https://github.com/TiJun-Prime/dsh-turn-delete), under the retained MIT license.
