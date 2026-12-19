# 优化对话控件

[English](README.en.md) | 中文

DSH 插件 `dsh-conversation-controls`，由 `dsh-turn-delete` 0.2.5 扩展而来。

## 兼容性

0.5.1 面向 DSH 0.3.0-rc.4，声明 `engines.dsh: ^0.3.0-rc.4`：接受该预发布版本、后续 0.3.x 版本，不接受 0.2.x 或 0.4.0。其他 0.3.x 版本仍需验证实际 API 兼容性。DSH 优先使用该声明检查兼容性；0.4.1 的旧 DSH peer 范围会被新版拒绝加载。

## 功能

- **删除整轮对话**：在已完成的助手回复旁点击垃圾桶并确认。该轮会从当前显示和后续模型上下文中移除，原始事件日志保留。旧插件写入的删除标记继续有效。
- **修改并重发**（0.4.0）：最近一条用户提问的右下角，复制按钮左侧有“修改”按钮。点击后该条消息直接变成文字输入框（0.4.1），修改后点“发送”（或 Ctrl/⌘+Enter）重新生成回答，点“取消”（或 Esc）恢复原消息；图片和文件附件保留。旧提问、回答及其后续工具记录从当前显示和模型上下文中移除；已经执行的文件修改等外部操作不会撤销。运行中按钮禁用。
- 编辑入口仅保留最近一条提问旁的“修改”按钮；输入框下方不再显示“修改上次提问”。
- 子代理、运行中的会话、已被摘要替换而不可独立编辑的提问不会开放编辑。

## 修复

0.5.0：适配 DSH 0.3.0-rc.2。修改按钮接入公开的用户消息操作插槽，保留行内编辑；同步基础组件导出和异步投影注册接口。导航与消息隐藏仍使用内部组件适配，热启用或停用插件后请刷新页面。

0.4.4：修复正常系统提示清理被误认成整轮删除，导致最新问答消失、仅剩任务，并使“修改”错误地指向上一条提问的问题。前后端统一只识别带插件身份的删除标记，升级后自动重建删除状态缓存，无需修改会话日志。没有插件身份的旧 v4 空系统替换不再被当成整轮隐藏依据；原有消息替换效果仍保留。

0.4.3：修复删除或修改重发后，重启时报 `system/message does not match an open turn and step` 的历史加载错误。v4 删除标记现在写入完整的独立维护轮次，并同步 DSH 0.2.1 维护锁中的轮次计数，保证继续对话不会复用轮次号。原始目标轮次单独保存，维护轮次不会进入导航或增加模型消息。适配器无法确认宿主计数结构时拒绝写入；升级宿主后需要重新验证。新增当前宿主严格持久化恢复、失败重试和继续对话回归；已有损坏日志须另行备份恢复，升级插件本身不会重写历史。

0.4.2：修复修改并重发后仍显示旧回答的问题。依据完整会话的删除状态，按宿主的轮次标记隐藏旧提问、分组回答、工具记录及自动续接轮次，不依赖尾行重新渲染。新回答接在修改后的提问下面；刷新和加载历史后仍保持，多个会话的显示相互隔离。此显示适配已按 DSH 0.2.1 的节点与分组属性验证，升级宿主后应重新检查兼容性。

0.3.1：删除整轮后同步移除右侧快速导航条目，同时过滤已加载聊天和完整历史提纲。删除状态按整个会话日志重放，刷新、切换会话和加载旧历史后继续有效。DSH 0.2.x 尚无公开导航过滤接口，因此使用可撤销的聊天组件兼容适配；升级 DSH 后应重新验证该接口。

HTTP 请求读取改用异步迭代，兼容 WSL 路由读取并重放请求体，解决删除弹窗停留在“正在删除…”的问题。客户端请求超时会结束等待并显示提示。所有写入都经过维护锁和持久化刷新，锁不可用时不会绕过锁直接修改会话。

## 从 GitHub 安装

使用 [hasagiiii/dsh-conversation-controls](https://github.com/hasagiiii/dsh-conversation-controls) 的固定 Git tag。0.5.1 发布并推送 `v0.5.1` tag 后，可在 DSH 中请求安装以下来源，由插件管理器完成安装和启用：

```text
git+https://github.com/hasagiiii/dsh-conversation-controls.git#v0.5.1
```

也可在终端执行：

```sh
dsh plugin --profile desktop add -w "git+https://github.com/hasagiiii/dsh-conversation-controls.git#v0.5.1"
```

CLI 命令把包添加到 `desktop` profile；随后在插件管理中启用 `dsh-conversation-controls` bundle（或将其加入 profile 的 `dsh.profile.bundles`）。按插件管理器返回的状态完成后续操作；只有提示需要重启时才重启。若旧版仍安装，应移除 `dsh-turn-delete` 的 bundle，以免出现重复控件。

发布 tag 必须包含预构建的 `lib`，安装者无需链接本地源码目录或自行构建。该版本未发布到 npm。

## 开发与验证

```sh
pnpm install --frozen-lockfile
pnpm run build
pnpm test
pnpm run smoke
pnpm pack
```

当前宿主回归另外运行 `DSH_V4_ROOT=/path/to/extracted/dsh node scripts/check-v4.mjs`（需要包含 `dsh-agent-loop`、会话格式 catalog 及其运行依赖的已解压 v4 宿主；默认使用本地 `.scratch/current-host`）。它使用宿主官方严格恢复器和真实维护/驱动方法，验证删除、重发、失败恢复、重新加载及下一轮计数；不会调用模型服务。

开发依赖统一使用 DSH 0.3.0-rc.4、React 19、Cordis 4.2.1 和 Node 22 类型。真实安装运行时可额外运行 `node scripts/runtime-smoke.cjs` 和 `node tests/client-bundle-runtime.cjs`（需设置 `DSH_INSTALL_DIR`；ASAR 安装使用宿主 Node）。避免把带开发内核依赖的源码目录直接链接到桌面 profile。

服务端接口均为 POST JSON：

- `/dsh-conversation-controls/delete`：`{sessionId, assistantMessageId}`
- `/dsh-conversation-controls/prompt`：加载 `{sessionId, action: 'load'}`；保存 `{sessionId, action: 'save', messageId, expectedSeq, text}`；重发 `{sessionId, action: 'resend', messageId, expectedSeq, text}`。重发成功返回 `submitted: true` 表示已入队并唤醒；失败提供恢复状态，结果未知时不自动重试。

提问内按钮通过公开 `user-actions` 插槽挂载；删除展示使用列表型 `turnTail` 插槽。行内编辑保留可撤销的用户节点适配；弹窗使用会话级 factory，旧消息移除后仍可显示提交结果。

## 来源

基于 [TiJun-Prime/dsh-turn-delete](https://github.com/TiJun-Prime/dsh-turn-delete)，保留 MIT 许可证。
