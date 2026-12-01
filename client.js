/**
 * dsh-ide-mcp-console — Client half.
 *
 * The **IDE MCP** sidebar entry and the page it opens in the main column: one
 * list of IntelliJ project MCP connections with a switch, a health badge, a
 * probe action and a remove action per project, plus the shared endpoint and a
 * quick-add form (single project or a scan of a workspace root).
 *
 * The page owns no connection logic of its own. It reads `/api/ide-mcp/state`
 * and posts `/api/ide-mcp/action`; the Host half drives the MCP manager and
 * persists the fleet. Polling is bounded: one request at a time, slower while
 * the page is hidden, stopped on unmount.
 *
 * @module dsh-ide-mcp-console/client
 */
window.__ModuleLoader__.load({
  id: 'dsh-ide-mcp-console',
  factory(require) {
    const module = { exports: {} }
    const React = require('react')
    const h = React.createElement

    /** Services this client half consumes. */
    const inject = ['slots', 'locale']
    /** Sidebar entry id and the `main` slot key it opens. */
    const PANEL_ID = 'ide-mcp'
    /** Locale namespace owned by this plugin. */
    const NS = 'ideMcp'
    /** Host-half route prefix. */
    const API = '/api/ide-mcp'
    /** Idle refresh interval in milliseconds. */
    const REFRESH_MS = 4000
    /** Refresh interval while the document is hidden. */
    const HIDDEN_REFRESH_MS = 20000

    const DICT = {
      zh: {
        panel: 'IDE MCP',
        title: 'IDE MCP 控制台',
        subtitle: 'IntelliJ 项目级 MCP 连接：共 {total} 个 · 已开启 {enabled} · 已连接 {connected}',
        subtitleEmpty: '还没有托管的 IDE MCP 项目。',
        refresh: '刷新',
        probeAll: '全部体检',
        probingAll: '体检中 {done}/{total}…',
        probeAllResult: '体检完成：{ok}/{total} 正常',
        managerMissing: '此 profile 没有启用 MCP 管理器（mcp-manager），控制台无法管理项目。',
        endpointTitle: 'IDE 端点',
        endpointApply: '应用到全部',
        endpointApplied: '已把 {count} 个项目指向 {url}。',
        endpointHint: 'IntelliJ 重启后 MCP 端口会变化。把 Settings | Tools | MCP Server 里的新地址填到上面并应用，一次恢复全部项目。',
        endpointMultiple: '检测到 {count} 个不同端点，上方默认使用最常用的那个。',
        legacyTitle: '发现 {count} 个未接管的静态 IDE MCP 项目',
        legacyHint: '它们由 profile 的 cordis.patch.yml 直接声明，只能跟随重启生效。接管后由本控制台托管，可热插拔、体检和统一端口。',
        adoptAll: '一键接管',
        adopted: '已接管 {ok} 个，跳过 {skipped} 个，失败 {failed} 个。',
        projectsTitle: '项目',
        emptyTitle: '还没有 IDE MCP 项目',
        emptyHint: '在下面“新增项目”里填写项目目录，或用“从目录批量导入”一次加入多个 IntelliJ 工程。',
        addTitle: '新增项目',
        addPath: '项目目录',
        addPathPlaceholder: 'D:\\projects\\your-project',
        addName: '项目名（用于工具命名）',
        addNamePlaceholder: '留空则用目录名',
        addUrl: '端点（可选）',
        addUrlPlaceholder: '留空使用上方端点',
        addSubmit: '添加',
        addHint: '工具名形如 mcp__{name}__execute_tool；项目名只能使用字母、数字、- 和 _。',
        added: '已添加 {name}，正在连接。',
        scanTitle: '从目录批量导入',
        scanRootPlaceholder: 'D:\\projects',
        scanRun: '扫描',
        scanEmpty: '该目录下没有检测到 IntelliJ 工程（.idea / pom.xml / gradle 标记）。',
        scanFound: '扫描到 {count} 个工程',
        scanTruncated: '（结果已截断到上限）',
        importSelected: '导入所选（{count}）',
        imported: '已导入 {ok} 个，跳过 {skipped} 个，失败 {failed} 个。',
        switchOn: '关闭',
        switchOff: '开启',
        restart: '重启',
        probe: '体检',
        remove: '删除',
        confirmRemove: '确认删除',
        cancel: '取消',
        removed: '已删除项目 {name}。',
        toggledOn: '已开启 {name}，正在连接。',
        toggledOff: '已关闭 {name}。',
        restarted: '已重启 {name}。',
        probePassed: '{name} 连接正常，{count} 个工具，用时 {ms}ms。',
        probeFailedToast: '{name} 体检失败：{message}',
        statusConnected: '已连接 · {count} 个工具',
        statusConnecting: '连接中…',
        statusReconnecting: '重连中（第 {attempt}/{max} 次）',
        statusCredentials: '等待凭据',
        statusClosed: '连接已关闭',
        statusDisabled: '已关闭',
        unknownState: '状态未知：{state}',
        failedLoad: '加载失败：{message}',
        failedCleanup: '上次连接清理未完成，需要重启 Harness',
        failedGaveUp: '重连次数用尽：{message}',
        failedReconnectOff: '连接已断开（自动重连关闭）',
        failedUnclosed: '上次连接未确认关闭，需要重启 Harness',
        probeOk: '体检正常 · {count} 个工具 · {ms}ms · {time}',
        probeFailed: '体检失败（{stage}）· {time}',
        probeHint: '体检只验证 MCP 链路（连接 + 工具清单）；若工具调用提示 “Unable to determine the target project”，说明该工程没在 IntelliJ 中打开。',
        footNote: 'IDE MCP 由 mcp-manager 托管：开关和增删都会立即生效，并写入 profile 的插件配置。',
        unknownError: '未知错误',
        enabledBadge: '已开启',
        disabledBadge: '已关闭',
        errorPrefix: '操作失败：',
        toolNames: '工具',
        taken: '已存在',
      },
      en: {
        panel: 'IDE MCP',
        title: 'IDE MCP console',
        subtitle: '{total} IntelliJ project MCP connections · {enabled} on · {connected} connected',
        subtitleEmpty: 'No managed IDE MCP project yet.',
        refresh: 'Refresh',
        probeAll: 'Probe all',
        probingAll: 'Probing {done}/{total}…',
        probeAllResult: 'Probe finished: {ok}/{total} healthy',
        managerMissing: 'This profile does not compose the MCP manager (mcp-manager), so the console cannot manage projects.',
        endpointTitle: 'IDE endpoint',
        endpointApply: 'Apply to all',
        endpointApplied: 'Pointed {count} projects at {url}.',
        endpointHint: 'IntelliJ picks a new MCP port when it restarts. Paste the address from Settings | Tools | MCP Server above and apply it once to recover every project.',
        endpointMultiple: '{count} distinct endpoints found; the applier uses the most common one.',
        legacyTitle: '{count} static IDE MCP projects are not adopted yet',
        legacyHint: 'They are declared directly in the profile cordis.patch.yml and only change on restart. Adopting hands them to this console for hot switching, probing and one shared endpoint.',
        adoptAll: 'Adopt all',
        adopted: 'Adopted {ok}, skipped {skipped}, failed {failed}.',
        projectsTitle: 'Projects',
        emptyTitle: 'No IDE MCP project yet',
        emptyHint: 'Add a project directory below, or import every IntelliJ project under a workspace root at once.',
        addTitle: 'Add project',
        addPath: 'Project directory',
        addPathPlaceholder: 'D:\\projects\\your-project',
        addName: 'Project name (tool namespace)',
        addNamePlaceholder: 'Directory name when empty',
        addUrl: 'Endpoint (optional)',
        addUrlPlaceholder: 'Uses the endpoint above when empty',
        addSubmit: 'Add',
        addHint: 'Tools are named mcp__{name}__execute_tool; the name allows letters, digits, "-" and "_" only.',
        added: 'Added {name}; connecting.',
        scanTitle: 'Import from a directory',
        scanRootPlaceholder: 'D:\\projects',
        scanRun: 'Scan',
        scanEmpty: 'No IntelliJ project found under that directory (.idea / pom.xml / gradle markers).',
        scanFound: '{count} projects found',
        scanTruncated: ' (truncated at the limit)',
        importSelected: 'Import selected ({count})',
        imported: 'Imported {ok}, skipped {skipped}, failed {failed}.',
        switchOn: 'Turn off',
        switchOff: 'Turn on',
        restart: 'Restart',
        probe: 'Probe',
        remove: 'Remove',
        confirmRemove: 'Confirm remove',
        cancel: 'Cancel',
        removed: 'Removed project {name}.',
        toggledOn: 'Turned on {name}; connecting.',
        toggledOff: 'Turned off {name}.',
        restarted: 'Restarted {name}.',
        probePassed: '{name} is healthy with {count} tools in {ms}ms.',
        probeFailedToast: '{name} probe failed: {message}',
        statusConnected: 'Connected · {count} tools',
        statusConnecting: 'Connecting…',
        statusReconnecting: 'Reconnecting ({attempt}/{max})',
        statusCredentials: 'Waiting for credentials',
        statusClosed: 'Connection closed',
        statusDisabled: 'Off',
        unknownState: 'Unknown state: {state}',
        failedLoad: 'Load failed: {message}',
        failedCleanup: 'Previous connection did not clean up; restart the Harness',
        failedGaveUp: 'Reconnect budget exhausted: {message}',
        failedReconnectOff: 'Disconnected (automatic reconnect is off)',
        failedUnclosed: 'Previous connection did not close; restart the Harness',
        probeOk: 'Probe OK · {count} tools · {ms}ms · {time}',
        probeFailed: 'Probe failed ({stage}) · {time}',
        probeHint: 'A probe validates the MCP link (connect + tool listing) only. If a tool call reports "Unable to determine the target project", that project is not open in IntelliJ.',
        footNote: 'IDE MCP is owned by mcp-manager: switches and edits apply immediately and persist in the profile plugin configuration.',
        unknownError: 'Unknown error',
        enabledBadge: 'On',
        disabledBadge: 'Off',
        errorPrefix: 'Action failed: ',
        toolNames: 'Tools',
        taken: 'exists',
      },
    }

    /**
     * Replace `{key}` placeholders in one dictionary string.
     * @param text - template text.
     * @param values - replacement values.
     * @returns the rendered text.
     */
    function fill(text, values) {
      return String(text).replace(/\{(\w+)\}/g, (match, key) => (
        values !== null && values !== undefined && Object.hasOwn(values, key) ? String(values[key]) : match
      ))
    }

    /**
     * Render a thrown value as a short message.
     * @param cause - any thrown value.
     * @returns message text.
     */
    function messageOf(cause) {
      return cause instanceof Error ? cause.message : String(cause)
    }

    /**
     * Format an epoch timestamp as a local clock time.
     * @param at - epoch milliseconds.
     * @returns `HH:MM:SS`, or ''.
     */
    function clockTime(at) {
      if (typeof at !== 'number' || !Number.isFinite(at)) return ''
      const date = new Date(at)
      const pad = value => String(value).padStart(2, '0')
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    }

    /**
     * POST/GET one console endpoint and unwrap its envelope.
     * @param method - HTTP method.
     * @param path - route suffix.
     * @param body - JSON body for POST.
     * @returns the parsed payload.
     */
    async function request(method, path, body) {
      const response = await fetch(`${API}${path}`, {
        method,
        cache: 'no-store',
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) throw new Error(payload?.error ?? `HTTP ${response.status}`)
      if (payload !== null && payload.ok === false) throw new Error(payload.error ?? 'unknown error')
      return payload
    }

    /**
     * Sort enabled projects first, then by connection trouble, then by name.
     * @param projects - state projects.
     * @returns a new sorted array.
     */
    function sortProjects(projects) {
      const rank = project => {
        if (!project.enabled) return 8
        const state = project.status?.state
        if (state === 'connected') return 0
        if (state === 'connecting') return 1
        if (state === 'reconnecting') return 2
        if (state === 'failed') return 3
        return 4
      }
      return [...projects].sort((left, right) => rank(left) - rank(right) || left.name.localeCompare(right.name))
    }

    /**
     * Derive a legal server name from a directory path.
     * @param path - project directory.
     * @returns the candidate name, possibly empty.
     */
    function nameFromPath(path) {
      const parts = String(path ?? '').trim().replace(/\\/g, '/').split('/').filter(Boolean)
      const last = parts[parts.length - 1] ?? ''
      return last.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32)
    }

    /** The stylesheet, injected once per apply. */
    const CSS = [
      '.imx-root{flex:1;min-height:0;display:flex;flex-direction:column;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base)}',
      '.imx-head{flex:none;display:flex;align-items:flex-start;gap:12px;padding:18px 24px 14px;border-bottom:1px solid var(--dsw-alias-border-l1)}',
      '.imx-head-main{flex:1;min-width:0}',
      '.imx-title{font-size:16px;font-weight:650;line-height:22px}',
      '.imx-sub{margin-top:3px;font-size:12px;line-height:17px;color:var(--dsw-alias-label-secondary)}',
      '.imx-head-actions{flex:none;display:flex;align-items:center;gap:8px}',
      '.imx-body{flex:1;min-height:0;overflow:auto;padding:12px 16px 20px;display:flex;flex-direction:column;gap:12px}',
      '.imx-card{border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-1);padding:12px 14px}',
      '.imx-card.warn{border-color:var(--dsw-alias-state-warn-primary)}',
      '.imx-card.error{border-color:var(--dsw-alias-state-error-primary)}',
      '.imx-card-title{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;line-height:19px}',
      '.imx-card-body{margin-top:8px;display:flex;flex-direction:column;gap:8px}',
      '.imx-inline{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.imx-inline .imx-input{flex:1;min-width:240px}',
      '.imx-input{height:30px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm,6px);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;outline:0}',
      '.imx-input:focus{border-color:var(--dsw-alias-brand-primary)}',
      '.imx-input::placeholder{color:var(--dsw-alias-label-secondary)}',
      '.imx-hint{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary)}',
      '.imx-hint.warn{color:var(--dsw-alias-state-warn-primary)}',
      '.imx-grid{display:grid;grid-template-columns:minmax(220px,2fr) minmax(150px,1fr) minmax(180px,1.2fr) auto;gap:8px;align-items:end}',
      '@media (max-width:900px){.imx-grid{grid-template-columns:1fr 1fr}}',
      '.imx-field{display:flex;flex-direction:column;gap:4px;min-width:0}',
      '.imx-field > span{font-size:11px;color:var(--dsw-alias-label-secondary)}',
      '.imx-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 11px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}',
      '.imx-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l2)}',
      '.imx-btn:disabled{opacity:.45;cursor:default}',
      '.imx-btn.primary{border-color:transparent;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base)}',
      '.imx-btn.danger{color:var(--dsw-alias-state-error-primary)}',
      '.imx-btn.danger:hover:not(:disabled){border-color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-bg-layer-2)}',
      '.imx-btn.small{height:26px;padding:0 9px;font-size:11.5px}',
      '.imx-btn:focus-visible,.imx-input:focus{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.imx-list{display:flex;flex-direction:column;gap:6px;margin-top:8px}',
      '.imx-row{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-radius:var(--dsw-radius-md,8px);border:1px solid transparent}',
      '.imx-row:hover{background:var(--dsw-alias-bg-layer-2)}',
      '.imx-row[data-off=true]{opacity:.72}',
      '.imx-dot{flex:none;width:8px;height:8px;border-radius:50%;margin-top:6px;background:var(--dsw-alias-state-idle-primary)}',
      '.imx-dot[data-tone=ok]{background:var(--dsw-alias-state-success-primary)}',
      '.imx-dot[data-tone=warn]{background:var(--dsw-alias-state-warn-primary)}',
      '.imx-dot[data-tone=error]{background:var(--dsw-alias-state-error-primary)}',
      '.imx-dot[data-tone=wait]{background:var(--dsw-alias-brand-primary)}',
      '.imx-row-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}',
      '.imx-row-title{display:flex;align-items:center;gap:8px;font-size:13px;line-height:19px;font-weight:600}',
      '.imx-row-path{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.imx-row-status{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary)}',
      '.imx-state-ok{color:var(--dsw-alias-state-success-primary)}',
      '.imx-state-warn{color:var(--dsw-alias-state-warn-primary)}',
      '.imx-state-error{color:var(--dsw-alias-state-error-primary)}',
      '.imx-row-actions{flex:none;display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end}',
      '.imx-badge{font-size:10.5px;line-height:1;padding:3px 7px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary)}',
      '.imx-switch{position:relative;flex:none;width:34px;height:20px;padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-2);cursor:pointer}',
      '.imx-switch[aria-checked=true]{border-color:transparent;background:var(--dsw-alias-brand-primary)}',
      '.imx-switch:disabled{opacity:.45;cursor:default}',
      '.imx-switch-thumb{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-bg-base);transition:transform .12s ease}',
      '.imx-switch[aria-checked=false] .imx-switch-thumb{background:var(--dsw-alias-label-secondary)}',
      '.imx-switch[aria-checked=true] .imx-switch-thumb{transform:translateX(14px)}',
      '.imx-switch:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.imx-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:36px 16px;color:var(--dsw-alias-label-secondary);text-align:center}',
      '.imx-empty-title{font-size:13px;color:var(--dsw-alias-label-primary)}',
      '.imx-empty-hint{font-size:11.5px;line-height:17px;max-width:460px}',
      '.imx-notice{padding:9px 12px;border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-2);font-size:12px;line-height:18px}',
      '.imx-notice.error{color:var(--dsw-alias-state-error-primary)}',
      '.imx-notice.info{color:var(--dsw-alias-label-secondary)}',
      '.imx-notice.warn{color:var(--dsw-alias-state-warn-primary)}',
      '.imx-scan{max-height:260px;overflow:auto;display:flex;flex-direction:column;gap:2px;padding:6px;border-radius:var(--dsw-radius-sm,6px);background:var(--dsw-alias-bg-base)}',
      '.imx-scan-row{display:flex;align-items:center;gap:8px;padding:4px 6px;border-radius:var(--dsw-radius-sm,6px);font-size:12px}',
      '.imx-scan-row[data-disabled=true]{opacity:.5}',
      '.imx-scan-row code{font-size:10.5px;color:var(--dsw-alias-label-secondary)}',
      '.imx-details summary{cursor:pointer;font-size:11.5px;color:var(--dsw-alias-label-secondary)}',
      '.imx-tools{margin:4px 0 0;padding:6px 8px;list-style:none;border-radius:var(--dsw-radius-sm,6px);background:var(--dsw-alias-bg-base);font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);max-height:160px;overflow:auto}',
      '.imx-foot{flex:none;padding:9px 24px 12px;border-top:1px solid var(--dsw-alias-border-l1);font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary)}',
      '.imx-spin{display:inline-block;width:11px;height:11px;border:1.5px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-brand-primary);border-radius:50%;animation:imx-spin .8s linear infinite}',
      '@keyframes imx-spin{to{transform:rotate(360deg)}}',
      '@media (prefers-reduced-motion:reduce){.imx-spin{animation:none}.imx-switch-thumb{transition:none}}',
    ].join('\n')

    /**
     * The status line one project shows.
     * @param project - project row from `/state`.
     * @param t - locale seat.
     * @returns `{ tone, text }`.
     */
    function statusView(project, t) {
      const status = project.status ?? { state: 'disabled' }
      switch (status.state) {
        case 'connected':
          return { tone: 'ok', text: fill(t('statusConnected'), { count: status.toolCount ?? 0 }) }
        case 'connecting':
          return { tone: 'wait', text: t('statusConnecting') }
        case 'reconnecting':
          return { tone: 'warn', text: fill(t('statusReconnecting'), { attempt: status.attempt ?? 0, max: status.maxAttempts ?? 10 }) }
        case 'waiting-credentials':
          return { tone: 'warn', text: t('statusCredentials') }
        case 'closed':
          return { tone: 'idle', text: t('statusClosed') }
        case 'disabled':
          return { tone: 'idle', text: t('statusDisabled') }
        case 'failed': {
          if (status.reason === 'load') return { tone: 'error', text: fill(t('failedLoad'), { message: status.lastError ?? '' }) }
          if (status.reason === 'cleanup') return { tone: 'error', text: t('failedCleanup') }
          if (status.reason === 'gave-up') return { tone: 'error', text: fill(t('failedGaveUp'), { message: status.lastError ?? '' }) }
          if (status.reason === 'reconnect-disabled') return { tone: 'error', text: t('failedReconnectOff') }
          if (status.reason === 'unclosed-generation') return { tone: 'error', text: t('failedUnclosed') }
          return { tone: 'error', text: fill(t('unknownState'), { state: String(status.reason ?? 'failed') }) }
        }
        default:
          return { tone: 'idle', text: fill(t('unknownState'), { state: String(status.state) }) }
      }
    }

    /**
     * The last probe one project shows.
     * @param probe - `{ at, result }` from `/state`.
     * @param t - locale seat.
     * @returns `{ tone, text, detail, tools }`, or null.
     */
    function probeView(probe, t) {
      if (probe === null || probe === undefined || probe.result === null || probe.result === undefined) return null
      const result = probe.result
      const time = clockTime(probe.at)
      if (result.ok === true) {
        return {
          tone: 'ok',
          text: fill(t('probeOk'), { count: (result.toolNames ?? []).length, ms: result.durationMs ?? 0, time }),
          detail: '',
          tools: result.toolNames ?? [],
        }
      }
      return {
        tone: 'error',
        text: fill(t('probeFailed'), { stage: result.stage ?? 'probe', time }),
        detail: result.message ?? '',
        tools: [],
      }
    }

    /**
     * One project row with its switch and actions.
     * @param props - project, locale seat, busy token, confirm state and callbacks.
     * @returns the row element.
     */
    function ProjectRow(props) {
      const { project, t, busyKey, confirming } = props
      const status = statusView(project, t)
      const probe = probeView(project.probe, t)
      const busy = busyKey !== ''
      const probing = busyKey === `probe:${project.name}`
      const restarting = busyKey === `restart:${project.name}`
      const children = [
        h('span', { key: 'dot', className: 'imx-dot', 'data-tone': status.tone }),
        h('div', { key: 'main', className: 'imx-row-main' },
          h('div', { className: 'imx-row-title' },
            project.name,
            project.enabled ? null : h('span', { className: 'imx-badge' }, t('disabledBadge'))),
          h('div', { className: 'imx-row-path', title: project.path }, project.path),
          h('div', { className: 'imx-row-status' },
            h('span', { className: `imx-state-${status.tone}` }, status.text),
            probe === null
              ? null
              : h('span', { className: `imx-state-${probe.tone}`, title: probe.detail }, `· ${probe.text}`)),
          probe !== null && probe.tools.length > 0
            ? h('details', { className: 'imx-details' },
              h('summary', null, `${t('toolNames')}（${probe.tools.length}）`),
              h('ul', { className: 'imx-tools' }, probe.tools.map(name => h('li', { key: name }, name))))
            : null),
        h('div', { key: 'actions', className: 'imx-row-actions' },
          h('button', {
            type: 'button',
            className: 'imx-switch',
            role: 'switch',
            'aria-checked': project.enabled ? 'true' : 'false',
            'aria-busy': busyKey === `toggle:${project.name}` ? 'true' : 'false',
            title: project.enabled ? t('switchOn') : t('switchOff'),
            disabled: busy,
            onClick: () => props.onToggle(project),
          }, h('span', { className: 'imx-switch-thumb' })),
          h('button', {
            type: 'button',
            className: 'imx-btn small',
            disabled: busy || !project.enabled,
            onClick: () => props.onRestart(project),
          }, restarting ? h('span', { className: 'imx-spin' }) : null, t('restart')),
          h('button', {
            type: 'button',
            className: 'imx-btn small',
            disabled: busy,
            onClick: () => props.onProbe(project),
          }, probing ? h('span', { className: 'imx-spin' }) : null, t('probe')),
          confirming
            ? [
              h('button', {
                key: 'confirm',
                type: 'button',
                className: 'imx-btn small danger',
                disabled: busy,
                onClick: () => props.onRemove(project),
              }, t('confirmRemove')),
              h('button', {
                key: 'cancel',
                type: 'button',
                className: 'imx-btn small',
                disabled: busy,
                onClick: props.onCancelRemove,
              }, t('cancel')),
            ]
            : h('button', {
              type: 'button',
              className: 'imx-btn small danger',
              disabled: busy,
              onClick: () => props.onAskRemove(project.name),
            }, t('remove'))),
      ]
      return h('div', { className: 'imx-row', 'data-off': project.enabled ? 'false' : 'true' }, children)
    }

    /**
     * Build the page component bound to one plugin context.
     * @param t - the locale seat for this namespace.
     * @returns the React component registered on the `main` slot.
     */
    function createPage(t) {
      return function IdeMcpPage() {
        const [state, setState] = React.useState(null)
        const [error, setError] = React.useState('')
        const [notice, setNotice] = React.useState(null)
        const [busyKey, setBusyKey] = React.useState('')
        const [endpointDraft, setEndpointDraft] = React.useState('')
        const [endpointTouched, setEndpointTouched] = React.useState(false)
        const [addPath, setAddPath] = React.useState('')
        const [addName, setAddName] = React.useState('')
        const [addUrl, setAddUrl] = React.useState('')
        const [scanRoot, setScanRoot] = React.useState('')
        const [scan, setScan] = React.useState(null)
        const [selected, setSelected] = React.useState(() => new Set())
        const [confirmRemove, setConfirmRemove] = React.useState('')
        const [progress, setProgress] = React.useState(null)

        const load = React.useCallback(async () => {
          try {
            const payload = await request('GET', '/state')
            setState(payload.state)
            setError('')
            return payload.state
          } catch (cause) {
            setError(messageOf(cause))
            return null
          }
        }, [])

        React.useEffect(() => {
          let alive = true
          let timer = null
          const tick = async () => {
            if (!alive) return
            await load()
            if (!alive) return
            timer = window.setTimeout(tick, document.hidden ? HIDDEN_REFRESH_MS : REFRESH_MS)
          }
          void tick()
          return () => {
            alive = false
            if (timer !== null) window.clearTimeout(timer)
          }
        }, [load])

        React.useEffect(() => {
          if (!endpointTouched && state !== null) setEndpointDraft(state.endpoint ?? '')
        }, [state, endpointTouched])

        const act = React.useCallback(async (action, payload, key) => {
          setBusyKey(key ?? `${action}:${payload?.name ?? ''}`)
          setNotice(null)
          try {
            const answer = await request('POST', '/action', { action, ...payload })
            await load()
            return answer.result
          } catch (cause) {
            setNotice({ kind: 'error', text: messageOf(cause) })
            return null
          } finally {
            setBusyKey('')
          }
        }, [load])

        const projects = React.useMemo(() => sortProjects(state?.projects ?? []), [state])
        const legacy = state?.legacy ?? []
        const managerReady = state?.manager?.ready === true
        const counts = state?.counts ?? { total: 0, enabled: 0, connected: 0, failed: 0, disabled: 0, other: 0 }
        const suggestedName = React.useMemo(() => nameFromPath(addPath), [addPath])
        const effectiveName = addName.trim() === '' ? suggestedName : addName.trim()
        const endpointGroups = state?.endpoints ?? []
        const selectedNames = React.useMemo(
          () => [...selected].filter(name => (scan?.candidates ?? []).some(item => item.name === name)),
          [selected, scan],
        )

        const toggle = async project => {
          setConfirmRemove('')
          const result = await act(project.enabled ? 'disable' : 'enable', { name: project.name }, `toggle:${project.name}`)
          if (result !== null) {
            setNotice({
              kind: 'info',
              text: project.enabled ? fill(t('toggledOff'), { name: project.name }) : fill(t('toggledOn'), { name: project.name }),
            })
          }
        }

        const restart = async project => {
          setConfirmRemove('')
          setBusyKey(`restart:${project.name}`)
          try {
            await request('POST', '/action', { action: 'restart', name: project.name })
            setNotice({ kind: 'info', text: fill(t('restarted'), { name: project.name }) })
          } catch (cause) {
            setNotice({ kind: 'error', text: messageOf(cause) })
          } finally {
            setBusyKey('')
            await load()
          }
        }

        const probe = async project => {
          setBusyKey(`probe:${project.name}`)
          try {
            const answer = await request('POST', '/action', { action: 'probe', name: project.name })
            const result = answer?.result?.probe
            if (result?.ok === true) {
              setNotice({
                kind: 'info',
                text: fill(t('probePassed'), { name: project.name, count: (result.toolNames ?? []).length, ms: result.durationMs ?? 0 }),
              })
            } else {
              setNotice({ kind: 'warn', text: fill(t('probeFailedToast'), { name: project.name, message: result?.message ?? t('unknownError') }) })
            }
          } catch (cause) {
            setNotice({ kind: 'error', text: messageOf(cause) })
          } finally {
            setBusyKey('')
            await load()
          }
        }

        const probeAll = async () => {
          const targets = projects.filter(project => project.enabled).map(project => project.name)
          if (targets.length === 0) return
          let healthy = 0
          for (const [index, name] of targets.entries()) {
            setProgress({ done: index, total: targets.length })
            setBusyKey(`probe:${name}`)
            try {
              const answer = await request('POST', '/action', { action: 'probe', name })
              if (answer?.result?.probe?.ok === true) healthy += 1
            } catch {
              /* counted as unhealthy */
            }
          }
          setProgress(null)
          setBusyKey('')
          await load()
          setNotice({
            kind: healthy === targets.length ? 'info' : 'warn',
            text: fill(t('probeAllResult'), { ok: healthy, total: targets.length }),
          })
        }

        const submitAdd = async () => {
          const result = await act('add', {
            path: addPath,
            name: effectiveName,
            url: addUrl.trim() === '' ? undefined : addUrl.trim(),
          }, 'add')
          if (result?.created !== undefined) {
            setAddPath('')
            setAddName('')
            setAddUrl('')
            setNotice({ kind: 'info', text: fill(t('added'), { name: result.created.name }) })
          }
        }

        const applyEndpoint = async () => {
          const result = await act('endpoint', { url: endpointDraft }, 'endpoint')
          if (result?.endpoint !== undefined) {
            setEndpointTouched(false)
            setNotice({ kind: 'info', text: fill(t('endpointApplied'), { count: result.endpoint.changed, url: result.endpoint.url }) })
          }
        }

        const adoptAll = async () => {
          const result = await act('adopt', { ids: legacy.map(row => row.id) }, 'adopt')
          if (result?.adopted !== undefined) {
            const rows = result.adopted.results ?? []
            const ok = rows.filter(row => row.status === 'adopted').length
            const failed = rows.filter(row => row.status === 'failed').length
            setNotice({
              kind: failed === 0 ? 'info' : 'warn',
              text: fill(t('adopted'), { ok, skipped: rows.length - ok - failed, failed }),
            })
          }
        }

        const runScan = async () => {
          setSelected(new Set())
          const result = await act('scan', { root: scanRoot }, 'scan')
          if (result?.scan !== undefined) setScan(result.scan)
        }

        const runImport = async () => {
          const url = addUrl.trim() !== '' ? addUrl.trim() : (endpointDraft.trim() === '' ? undefined : endpointDraft.trim())
          const result = await act('import', { root: scanRoot, names: selectedNames, url }, 'import')
          if (result?.imported !== undefined) {
            const rows = result.imported.results ?? []
            const ok = rows.filter(row => row.status === 'added').length
            const failed = rows.filter(row => row.status === 'failed').length
            setNotice({
              kind: failed === 0 ? 'info' : 'warn',
              text: fill(t('imported'), { ok, skipped: rows.length - ok - failed, failed }),
            })
            setScan(null)
            setSelected(new Set())
          }
        }

        const remove = async project => {
          const result = await act('remove', { name: project.name }, `remove:${project.name}`)
          setConfirmRemove('')
          if (result !== null) setNotice({ kind: 'info', text: fill(t('removed'), { name: project.name }) })
        }

        const subtitle = counts.total === 0
          ? t('subtitleEmpty')
          : fill(t('subtitle'), { total: counts.total, enabled: counts.enabled, connected: counts.connected })

        const notices = []
        if (error !== '') notices.push(h('div', { key: 'error', className: 'imx-notice error' }, `${t('errorPrefix')}${error}`))
        if (notice !== null) notices.push(h('div', { key: 'notice', className: `imx-notice ${notice.kind}` }, notice.text))

        const endpointCard = h('section', { key: 'endpoint', className: 'imx-card' },
          h('div', { className: 'imx-card-title' }, t('endpointTitle')),
          h('div', { className: 'imx-card-body' },
            h('div', { className: 'imx-inline' },
              h('input', {
                className: 'imx-input',
                value: endpointDraft,
                placeholder: 'http://127.0.0.1:64342/stream',
                spellCheck: false,
                onChange: event => {
                  setEndpointTouched(true)
                  setEndpointDraft(event.target.value)
                },
              }),
              h('button', {
                type: 'button',
                className: 'imx-btn primary',
                disabled: busyKey !== '' || endpointDraft.trim() === '',
                onClick: () => { void applyEndpoint() },
              }, busyKey === 'endpoint' ? h('span', { className: 'imx-spin' }) : null, t('endpointApply'))),
            h('div', { className: 'imx-hint' }, t('endpointHint')),
            endpointGroups.length > 1
              ? h('div', { className: 'imx-hint warn' }, fill(t('endpointMultiple'), { count: endpointGroups.length }))
              : null))

        const legacyCard = legacy.length === 0
          ? null
          : h('section', { key: 'legacy', className: 'imx-card warn' },
            h('div', { className: 'imx-card-title' }, fill(t('legacyTitle'), { count: legacy.length })),
            h('div', { className: 'imx-card-body' },
              h('div', { className: 'imx-hint' }, t('legacyHint')),
              h('ul', { className: 'imx-tools' }, legacy.map(row => h('li', { key: row.id }, `${row.name} — ${row.path}`))),
              h('div', { className: 'imx-inline' },
                h('button', {
                  type: 'button',
                  className: 'imx-btn primary',
                  disabled: busyKey !== '' || !managerReady,
                  onClick: () => { void adoptAll() },
                }, busyKey === 'adopt' ? h('span', { className: 'imx-spin' }) : null, t('adoptAll')))))

        const scanResult = scan === null
          ? null
          : h('div', { key: 'scan-result', className: 'imx-card-body' },
            h('div', { className: 'imx-hint' }, scan.candidates.length === 0
              ? t('scanEmpty')
              : `${fill(t('scanFound'), { count: scan.candidates.length })}${scan.truncated ? t('scanTruncated') : ''}`),
            scan.candidates.length === 0
              ? null
              : h('div', { className: 'imx-scan' }, scan.candidates.map(candidate => h('label', {
                key: candidate.name,
                className: 'imx-scan-row',
                'data-disabled': candidate.taken || !candidate.validName ? 'true' : 'false',
              },
              h('input', {
                type: 'checkbox',
                checked: selected.has(candidate.name),
                disabled: candidate.taken || !candidate.validName,
                onChange: event => {
                  const next = new Set(selected)
                  if (event.target.checked) next.add(candidate.name)
                  else next.delete(candidate.name)
                  setSelected(next)
                },
              }),
              h('span', null, candidate.name),
              h('code', null, candidate.markers.join(' · ')),
              candidate.taken ? h('span', { className: 'imx-badge' }, t('taken')) : null))),
            h('div', { className: 'imx-inline' },
              h('button', {
                type: 'button',
                className: 'imx-btn primary',
                disabled: busyKey !== '' || selectedNames.length === 0,
                onClick: () => { void runImport() },
              }, busyKey === 'import' ? h('span', { className: 'imx-spin' }) : null, fill(t('importSelected'), { count: selectedNames.length }))))

        const addCard = h('section', { key: 'add', className: 'imx-card' },
          h('div', { className: 'imx-card-title' }, t('addTitle')),
          h('div', { className: 'imx-card-body' },
            h('div', { className: 'imx-grid' },
              h('label', { className: 'imx-field' },
                h('span', null, t('addPath')),
                h('input', {
                  className: 'imx-input',
                  value: addPath,
                  placeholder: t('addPathPlaceholder'),
                  spellCheck: false,
                  onChange: event => setAddPath(event.target.value),
                })),
              h('label', { className: 'imx-field' },
                h('span', null, t('addName')),
                h('input', {
                  className: 'imx-input',
                  value: addName,
                  placeholder: suggestedName === '' ? t('addNamePlaceholder') : suggestedName,
                  spellCheck: false,
                  onChange: event => setAddName(event.target.value),
                })),
              h('label', { className: 'imx-field' },
                h('span', null, t('addUrl')),
                h('input', {
                  className: 'imx-input',
                  value: addUrl,
                  placeholder: state?.endpoint ?? t('addUrlPlaceholder'),
                  spellCheck: false,
                  onChange: event => setAddUrl(event.target.value),
                })),
              h('button', {
                type: 'button',
                className: 'imx-btn primary',
                disabled: busyKey !== '' || addPath.trim() === '' || effectiveName === '',
                onClick: () => { void submitAdd() },
              }, busyKey === 'add' ? h('span', { className: 'imx-spin' }) : null, t('addSubmit'))),
            h('div', { className: 'imx-hint' }, fill(t('addHint'), { name: effectiveName === '' ? 'project' : effectiveName })),
            h('details', { className: 'imx-details' },
              h('summary', null, t('scanTitle')),
              h('div', { className: 'imx-card-body' },
                h('div', { className: 'imx-inline' },
                  h('input', {
                    className: 'imx-input',
                    value: scanRoot,
                    placeholder: t('scanRootPlaceholder'),
                    spellCheck: false,
                    onChange: event => setScanRoot(event.target.value),
                  }),
                  h('button', {
                    type: 'button',
                    className: 'imx-btn',
                    disabled: busyKey !== '' || scanRoot.trim() === '',
                    onClick: () => { void runScan() },
                  }, busyKey === 'scan' ? h('span', { className: 'imx-spin' }) : null, t('scanRun'))),
                scanResult))))

        const projectList = projects.length === 0
          ? h('div', { className: 'imx-empty' },
            h('div', { className: 'imx-empty-title' }, t('emptyTitle')),
            h('div', { className: 'imx-empty-hint' }, t('emptyHint')))
          : h('div', { className: 'imx-list' }, projects.map(project => h(ProjectRow, {
            key: project.name,
            project,
            t,
            busyKey,
            confirming: confirmRemove === project.name,
            onToggle: projectRow => { void toggle(projectRow) },
            onRestart: projectRow => { void restart(projectRow) },
            onProbe: projectRow => { void probe(projectRow) },
            onAskRemove: name => setConfirmRemove(name),
            onCancelRemove: () => setConfirmRemove(''),
            onRemove: projectRow => { void remove(projectRow) },
          })))

        const projectsCard = h('section', { key: 'projects', className: 'imx-card' },
          h('div', { className: 'imx-card-title' }, t('projectsTitle')),
          h('div', { className: 'imx-hint' }, t('probeHint')),
          projectList)

        const bodyChildren = [...notices]
        if (!managerReady) {
          bodyChildren.push(h('div', { key: 'manager', className: 'imx-notice error' }, t('managerMissing')))
        }
        bodyChildren.push(endpointCard)
        if (legacyCard !== null) bodyChildren.push(legacyCard)
        bodyChildren.push(addCard, projectsCard)

        return h('div', { className: 'imx-root' },
          h('header', { className: 'imx-head' },
            h('div', { className: 'imx-head-main' },
              h('div', { className: 'imx-title' }, t('title')),
              h('div', { className: 'imx-sub' }, subtitle)),
            h('div', { className: 'imx-head-actions' },
              progress === null
                ? null
                : h('span', { className: 'imx-hint' }, fill(t('probingAll'), { done: progress.done, total: progress.total })),
              h('button', {
                type: 'button',
                className: 'imx-btn',
                disabled: busyKey !== '' || progress !== null,
                onClick: () => { void load() },
              }, t('refresh')),
              h('button', {
                type: 'button',
                className: 'imx-btn primary',
                disabled: busyKey !== '' || progress !== null || counts.enabled === 0,
                onClick: () => { void probeAll() },
              }, progress !== null ? h('span', { className: 'imx-spin' }) : null, t('probeAll')))),
          h('div', { className: 'imx-body' }, bodyChildren),
          h('footer', { className: 'imx-foot' }, t('footNote')))
      }
    }

    /**
     * The sidebar panel icon.
     * @param props - owner props with `size`.
     * @returns the icon element.
     */
    function IdeMcpIcon(props) {
      const size = props?.size ?? 16
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.3,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        style: { display: 'block' },
      },
      h('rect', { x: 2.1, y: 2.1, width: 11.8, height: 11.8, rx: 2.4 }),
      h('path', { d: 'M5.5 5.6h1.7v1.7H5.5zM8.8 5.6h1.7v1.7H8.8zM5.5 8.9h1.7v1.7H5.5zM8.8 8.9h1.7v1.7H8.8z' }))
    }

    /**
     * Register the sidebar entry, the page and the locale dictionary.
     * @param ctx - the browser plugin context.
     */
    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      const style = document.createElement('style')
      style.dataset.dshIdeMcpConsole = 'true'
      style.textContent = CSS
      document.head.appendChild(style)
      ctx.effect(() => () => style.remove(), 'ide-mcp-console: styles')
      ctx.effect(() => ctx.locale.register(NS, DICT), 'ide-mcp-console: dictionaries')

      const Page = createPage(t)

      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 20,
        label: () => t('panel'),
        locale: NS,
      }, IdeMcpIcon))

      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
      }, Page))
    }

    module.exports.apply = apply
    module.exports.inject = inject
    module.exports.ProjectRow = ProjectRow
    return module.exports
  },
})
