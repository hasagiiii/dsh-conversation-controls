# Conversation Controls / 优化对话控件

English | [中文](README.md)

Local `dsh-conversation-controls` extension of `dsh-turn-delete` 0.2.5.

Version 0.5.0 targets DSH 0.3.0-rc.2, using the public user-action slot, current primitive exports, and asynchronous projection registration. Inline editing is preserved. Navigation and hidden-message filtering still adapt internal components; refresh the page after enabling or disabling the plugin.

- Delete a completed turn using its trash action. Legacy deletion markers remain supported. Version 0.3.1 also removes deleted turns from the right navigation rail, including after reload, session changes and history paging. A whole-log projection supplies deletion state; a reversible chat component adapter filters both navigation sources. Revalidate the adapter when upgrading DSH because 0.2.x has no public navigation filter API.
- Version 0.4.0 adds Edit immediately before Copy on the latest user prompt. Since 0.4.1, Edit turns that message into an inline text field with Cancel (Esc) and Send (Ctrl/Cmd+Enter) buttons. Sending preserves attachments, removes the previous prompt and its subsequent responses/tool records from the visible chat and model context, then queues the revised prompt to generate a new response. Completed external operations are not undone. The action is disabled while running. A reversible DSH 0.2.x user-node adapter places the action; a session factory keeps the editor alive during replacement and reports recoverable or uncertain submission failures.
- Version 0.4.4 distinguishes host system-prompt cleanup from plugin deletion markers. Normal cleanup no longer hides the latest question and answer or moves Edit to an older prompt. Host and client share marker recognition, and a projection version bump rebuilds cached deletion state without changing session logs. Unattributed empty v4 system replacements no longer hide a whole turn; their original surface replacements still apply.
- Version 0.4.3 fixes restart failures caused by deletion/resend system markers outside an open turn and step. v4 markers now use a complete maintenance lifecycle with a separate historical target, and synchronize DSH 0.2.1's maintenance counter before the driver wakes. Unknown counter shapes are rejected before writing. Maintenance turns are hidden and add no model messages. Existing corrupt histories require a separately validated backup and repair. Run `DSH_V4_ROOT=/path/to/extracted/dsh node scripts/check-v4.mjs` against the real v4 host, including `dsh-agent-loop` and its runtime dependencies, to verify strict restore, retry, and subsequent driver turns without model calls. Revalidate this adapter when upgrading DSH.
- Version 0.4.2 fixes old answers remaining visible after Edit and Send. Session-scoped rules use the durable deletion projection and DSH 0.2.1 turn attributes to hide old prompts, grouped responses, tools and automatic continuation turns without waiting for memoized tail rows to rerender. Reloads and later history mounts preserve this state; other chats are unaffected. Revalidate the host DOM contract when upgrading DSH.
- The Edit button beside the latest user prompt is the only editing entry point. The former Edit last prompt action below the composer has been removed.
- Maintenance leases, optimistic sequence checks and persistence flushing protect edits. Running and subagent sessions cannot be edited.
- Request bodies use async iteration, including bodies replayed by the WSL router, fixing the indefinitely pending deletion dialog.

Build with `pnpm install`, `pnpm run build`; verify with `pnpm test` and `pnpm run smoke`. Install from GitHub with the committed `lib` output:

```sh
dsh plugin --profile desktop add -w git+https://github.com/hasagiiii/dsh-conversation-controls.git#main
dsh plugin --profile desktop update dsh-conversation-controls --force
```

Add `dsh-conversation-controls` to the profile bundle list and restart the desktop app. Remove the old plugin bundle if present. Avoid linking a source checkout with development kernel dependencies into the running host.

Based on [TiJun-Prime/dsh-turn-delete](https://github.com/TiJun-Prime/dsh-turn-delete), under the retained MIT license. This version has not been published to npm; build an installable tarball from source.
