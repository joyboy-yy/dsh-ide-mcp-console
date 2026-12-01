# dsh-ide-mcp-console

English | [中文](#中文)

An **IDE MCP console** for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH).
IntelliJ IDEA exposes one MCP endpoint for all of its projects; the project is selected only by the
`IJ_MCP_SERVER_PROJECT_PATH` request header. This plugin turns that pile of per-project MCP entries into
one manageable list: hot on/off switches, live connection health, an on-demand probe, restarts, a shared
endpoint update, and quick project import.

> Not affiliated with JetBrains or DeepSeek. IntelliJ IDEA and DeepSeek Harness are trademarks of their owners.

## Features

- **Hot switching** — turn one project's MCP instance off or on without restarting DSH; other projects stay connected.
  The switch is stored in the profile's `mcp-manager` configuration and applied by the running manager.
- **Health at a glance** — live status per project: connecting, connected (tool count), reconnecting, failed
  (with the reason), waiting for credentials, off. **Probe** performs an independent MCP handshake that does not
  touch the live instance, and reports server identity, tool names and duration. **Probe all** checks the fleet.
- **Restart** — reset a project whose reconnect budget ran out, or reconnect after the IDE comes back.
- **Quick add** — type a project directory; the name defaults to the directory name and becomes the MCP tool
  namespace (`mcp__<name>__execute_tool`). Or scan a workspace root and import every IntelliJ project
  (`.idea`, `pom.xml`, Gradle markers) in one go.
- **One endpoint for all** — IntelliJ picks a new MCP port when it restarts. Paste the new address once and
  **Apply to all** rewrites every project.
- **Adopt legacy rows** — standalone `@deepseek-ai/dsh-mcp-client` rows in `cordis.patch.yml` (the pre-manager
  setup) can be adopted in one click: the static row is disabled, the managed entry is written, and a failure
  restores the static row. The disable is a reversible `disabled: true` override.
- **Agent tool** — `ide_mcp` with actions `status`, `enable`, `disable`, `restart`, `probe`, `add`, `update`,
  `remove`, `endpoint`, `scan`, `import`, `adopt`. The model and the page share the same Host operations.

## Requirements

- DSH with the Web surface (`dsh-web-app`) and its `mcp-manager` row — the Desktop profile and a Web profile
  both have it. Without it the console shows an explicit message and cannot manage projects.
- IntelliJ IDEA with the built-in MCP server enabled (**Settings | Tools | MCP Server**, Streamable HTTP).
- The project you want to reach must be **open in that IDE**: the IDE's router answers for every project, but a
  tool call for a closed project fails with `Unable to determine the target project`.

## Install

### From GitHub

```bash
dsh plugin --profile desktop add "git+https://github.com/joyboy-yy/dsh-ide-mcp-console.git"
```

Or in DSH: **Plugins → Add plugin** and paste the repository URL. Refresh the window if the sidebar entry does
not appear yet.

### From npm

```bash
dsh plugin --profile desktop add dsh-ide-mcp-console
```

Published from GitHub Actions with [npm provenance](https://www.npmjs.com/package/dsh-ide-mcp-console).

## Usage

1. Open **IDE MCP** in the sidebar.
2. Set the **IDE endpoint** (the address shown by **Settings | Tools | MCP Server**, usually
   `http://127.0.0.1:<port>/stream`).
3. Add projects — by directory, or **Import from a directory** for a whole workspace.
4. Watch the status dots; use **Probe** when a connection looks wrong.
5. After an IDE restart, update the endpoint once with **Apply to all**.

## How it works

The plugin does not mount MCP clients of its own. It reads and writes the `servers` map of the
`mcp-manager` row through `configEditor`, and `mcp-manager` mounts one `dsh-mcp-client` instance per enabled
entry. Editing `enabled` only unmounts or mounts that one instance; adding or removing an entry reconciles the
fleet. Health comes from `mcpManager.list()`, `mcpManager.probe()` and `mcpManager.restart()`.

The browser page talks to the Host through `/api/ide-mcp/*` routes registered on Connection's authenticated
Fetch bridge, so an unauthenticated request is rejected, exactly like the rest of the GUI.

State lives in the profile's plugin configuration (`mcp-manager` → `servers`), not in a private file. Removing
this plugin does not remove the connections.

## Privacy

No telemetry, no analytics, no external network access. The only endpoint contacted is the IntelliJ MCP server
you configure. Project paths and enabled state are stored in your local DSH profile.

## Limitations

- Only the `mcp-manager` row of `dsh-web-app` is managed; a composition without it shows a read-only message.
- Adoption needs HMR (the default in Desktop/Web). Without it, disabling a static row returns `restart-required`
  and adoption stops without changing anything.
- A probe validates the MCP link only. Use a tool call to check whether a project is open in the IDE.
- Renaming a project changes its tool namespace; history keeps the old names.
- Endpoint changes do not verify the port; probe afterwards.

## Development

```bash
pnpm install
pnpm test
```

The smoke test mounts the Host half against stub services (routes, persistence, scan/import, adoption guards)
and server-renders the Client half (page, rows, switches, probe rendering).

## License

MIT © joyboy-yy

---

## 中文

一个给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）用的 **IDE MCP 控制台**。
IntelliJ IDEA 的所有工程共用同一个 MCP 端点，只靠 `IJ_MCP_SERVER_PROJECT_PATH` 请求头区分工程。本插件把这些
分散的项目级 MCP 连接收进一个列表：热开关、连接健康、按需体检、重启、共享端点一键更新、快速新增项目。

> 与 JetBrains、DeepSeek 无隶属关系；IntelliJ IDEA 与 DeepSeek Harness 是各自所有者的商标。

### 功能

- **热插拔**：单个项目开关立即生效，只重建该项目自己的 MCP 实例，不需要重启 DSH。
- **健康**：实时状态（连接中 / 已连接·工具数 / 重连中 / 失败原因 / 等待凭据 / 已关闭）；**体检**做一次
  不影响在线实例的独立协商，显示服务端标识、工具名和耗时；支持全部体检与重启。
- **快速新增**：填目录即加，项目名默认取目录名并成为工具命名空间（`mcp__<name>__execute_tool`）；也可
  扫描工作区批量导入含 `.idea` / `pom.xml` / Gradle 标记的工程。
- **统一端点**：IDE 重启换端口后，改一次“应用到全部”即可。
- **接管旧配置**：把 `cordis.patch.yml` 里手写的静态 `dsh-mcp-client` 项目行一键接管；失败自动恢复原状，
  静态行的停用是可撤销的 `disabled: true` 覆盖。
- **给模型的工具**：`ide_mcp`，页面与模型共用同一套 Host 操作。

### 安装

```bash
dsh plugin --profile desktop add "git+https://github.com/joyboy-yy/dsh-ide-mcp-console.git"
```

或在 DSH 的 **插件 → 添加插件** 里粘贴仓库地址。侧栏入口没出现时刷新一次窗口。npm 发布后可直接
`dsh plugin --profile desktop add dsh-ide-mcp-console`。

### 前提

- DSH 的 Web 组合（`dsh-web-app`）及其 `mcp-manager` 行；Desktop profile 和 Web profile 都自带。
- IntelliJ IDEA 已启用内置 MCP 服务器（**Settings | Tools | MCP Server**，Streamable HTTP）。
- 要访问的工程必须**在 IDE 中打开**：IDE 的 router 对所有工程都会应答，但未打开的工程在工具调用时会报
  `Unable to determine the target project`。

### 限制

- 只管理 `dsh-web-app` 的 `mcp-manager` 行；组合里没有它时控制台只显示提示。
- 接管依赖 HMR；没有 HMR 时停用静态行会返回 `restart-required`，接管会放弃并保持原状。
- 体检只验证 MCP 链路，不判断工程是否已在 IDE 中打开。
- 项目名即工具命名空间，改名等于换一套工具名。

### 隐私

无遥测、无统计、无外部网络访问；唯一联系的地址是你配置的 IntelliJ MCP 端点。工程路径和开关状态保存在
本地 DSH profile 的插件配置里。

## License

MIT © joyboy-yy
