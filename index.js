/**
 * dsh-ide-mcp-console — Host half.
 *
 * One control plane for the IntelliJ IDEA project MCP servers of this Host.
 *
 * The fleet itself lives in `@deepseek-ai/dsh-mcp-manager` (`servers`, one
 * `streamable-http` entry per IDE project, keyed by the project's directory
 * name). This plugin never mounts an MCP client of its own: it reads and writes
 * that manager entry's volatile `servers` map through `ctx.configEditor`, so a
 * switch, a new project or a removed project is persisted in the profile patch
 * and applied by the running manager without a restart. Health comes from
 * `ctx.mcpManager`: the live status registry for the list, `probe()` for an
 * on-demand negotiation that leaves the live instance untouched, and
 * `restart()` to reset a reconnect budget that ran out.
 *
 * A deployment that still declares standalone `@deepseek-ai/dsh-mcp-client`
 * rows carrying `IJ_MCP_SERVER_PROJECT_PATH` cannot also manage those names —
 * both instances reserve the same tool namespace. `adopt` therefore retires
 * the static row through `ctx.pluginManager` (a persisted `disabled` override,
 * reversible from the Plugins page) and then writes the equivalent managed
 * entry, one project at a time, restoring the row if the write fails.
 *
 * @module dsh-ide-mcp-console
 */
import { promises as fs } from 'node:fs'
import { basename, isAbsolute, join, resolve } from 'node:path'

/** Loader row id of the MCP manager this console drives. */
const MANAGER_ENTRY_ID = 'mcp-manager'
/** Module name a row must carry to be that manager. */
const MANAGER_MODULE = '@deepseek-ai/dsh-mcp-manager'
/** Module name of a standalone MCP client row that may predate the console. */
const MCP_CLIENT_MODULE = '@deepseek-ai/dsh-mcp-client'
/** The request header that alone selects the IDE project on the shared endpoint. */
const PROJECT_HEADER = 'IJ_MCP_SERVER_PROJECT_PATH'
/** Names the manager accepts as a server key, and therefore as a tool namespace. */
const SERVER_NAME = /^[A-Za-z0-9_-]{1,32}$/
/** Route prefix owned by this plugin. */
const ROUTE = '/api/ide-mcp'
/** Budget for one health probe, covering negotiation and the initial listing. */
const PROBE_TIMEOUT_MS = 20_000
/** Bound on one directory scan. */
const SCAN_LIMIT = 200
/** Markers that identify a directory as an IDE-managed project. */
const PROJECT_MARKERS = ['.idea', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts']

/** Build marker, reported by `state` so a stale Host module is recognizable. */
export const BUILD = '2026-12-01.4'

/** Cordis services this plugin needs; `tools` carries the agent-facing tool. */
export const inject = ['mcpManager', 'configEditor', 'tools']

/**
 * Render one thrown value as a stable message.
 * @param error - any thrown value.
 * @returns its message text.
 */
function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Read a header value from one managed server entry.
 * @param entry - a raw `servers.<name>` value.
 * @param header - header name to read.
 * @returns the string value, or undefined.
 */
function headerValue(entry, header) {
  if (entry === null || typeof entry !== 'object') return undefined
  const headers = entry.headers
  if (headers === null || typeof headers !== 'object') return undefined
  const value = headers[header]
  return typeof value === 'string' ? value : undefined
}

/**
 * Validate one server key.
 * @param value - candidate name.
 * @returns the trimmed name.
 * @throws when the name cannot be a server key.
 */
function normalizeName(value) {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!SERVER_NAME.test(name)) {
    throw new Error(`项目名 "${name || '（空）'}" 不合法：只能使用字母、数字、"-" 和 "_"，长度 1-32`)
  }
  return name
}

/**
 * Validate and normalize one project directory into the header form the IDE
 * compares: absolute, forward slashes, no trailing separator.
 * @param value - candidate directory.
 * @returns the normalized path.
 * @throws when the value is not an absolute path.
 */
function normalizeProjectPath(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (raw === '') throw new Error('请填写项目目录（绝对路径）')
  const windowsDrive = /^[A-Za-z]:[\\/]/.test(raw)
  if (!windowsDrive && !isAbsolute(raw)) throw new Error(`项目目录必须是绝对路径：${raw}`)
  return raw.replace(/\\/g, '/').replace(/\/+$/, '')
}

/**
 * Validate one IDE MCP endpoint.
 * @param value - candidate URL.
 * @returns the URL without a trailing slash.
 * @throws when it is not an http(s) URL.
 */
function normalizeUrl(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (raw === '') throw new Error('请填写 IDE MCP 端点地址')
  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error(`端点不是合法 URL：${raw}`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('端点必须以 http:// 或 https:// 开头')
  }
  return raw.replace(/\/+$/, '')
}

/**
 * Deep-copy plain configuration data.
 * @param value - JSON-shaped value.
 * @returns a detached copy.
 */
function cloneConfig(value) {
  return value === undefined ? {} : JSON.parse(JSON.stringify(value))
}

/**
 * Whether a path exists, without throwing.
 * @param path - absolute path.
 * @returns whether it exists.
 */
async function exists(path) {
  try {
    await fs.access(path)
    return true
  } catch {
    return false
  }
}

/**
 * Mount the console: HTTP routes for the browser half, one agent tool, and one
 * small in-memory cache of the last health probe per project.
 * @param ctx - the Host plugin context.
 */
export function apply(ctx) {
  const log = ctx.logger ?? console
  /** Last probe per project name; display only, never persisted. */
  const probes = new Map()

  /**
   * The live/profile Loader entry of the MCP manager.
   * @returns the entry, or undefined when this profile does not compose it.
   */
  function managerEntry() {
    try {
      return ctx.configEditor.entries().find(entry => entry.options.id === MANAGER_ENTRY_ID)
    } catch {
      return undefined
    }
  }

  /**
   * The manager entry's raw `servers` map as written in the winning layer.
   * @returns the map, or an empty object.
   */
  function rawServers() {
    const entry = managerEntry()
    const config = entry?.options.config
    if (config === null || typeof config !== 'object') return {}
    const servers = config.servers
    return servers !== null && typeof servers === 'object' && !Array.isArray(servers) ? servers : {}
  }

  /**
   * Live manager views keyed by server name, or an empty map when the manager
   * is unavailable.
   * @returns name → view.
   */
  function managerViews() {
    try {
      return new Map(ctx.mcpManager.list().map(view => [view.name, view]))
    } catch {
      return new Map()
    }
  }

  /**
   * One raw entry's IDE project path, when it has one.
   * @param entry - raw `servers` value.
   * @returns the header value.
   */
  function projectPathOf(entry) {
    return headerValue(entry, PROJECT_HEADER)
  }

  /**
   * The projects this console manages: every configured server entry carrying
   * `IJ_MCP_SERVER_PROJECT_PATH`.
   * @returns project rows in configuration order.
   */
  function projectRows() {
    const servers = rawServers()
    const views = managerViews()
    const rows = []
    for (const [name, entry] of Object.entries(servers)) {
      const projectPath = projectPathOf(entry)
      if (projectPath === undefined || projectPath === '') continue
      const view = views.get(name)
      rows.push({
        name,
        path: projectPath,
        url: typeof entry.url === 'string' ? entry.url : '',
        enabled: entry.enabled !== false,
        configured: view?.configured ?? true,
        status: view?.status ?? { state: entry.enabled === false ? 'disabled' : 'connecting', attempt: 0 },
        probe: probes.get(name) ?? null,
      })
    }
    return rows
  }

  /**
   * Standalone MCP client rows that still select an IDE project.
   * @returns legacy rows with the Loader entry id and patch id.
   */
  function legacyRows() {
    const loader = ctx.get('loader')
    const entries = loader === undefined ? [] : [...loader.entries()]
    const rows = []
    for (const entry of entries) {
      if (entry.options?.name !== MCP_CLIENT_MODULE) continue
      if (entry.disabled) continue
      const config = entry.options.config
      if (config === null || typeof config !== 'object') continue
      const projectPath = headerValue(config, PROJECT_HEADER)
      const name = config.serverName
      if (typeof projectPath !== 'string' || projectPath === '') continue
      if (typeof name !== 'string' || name === '') continue
      rows.push({
        id: entry.options.id,
        name,
        path: projectPath,
        url: typeof config.url === 'string' ? config.url : '',
        enabled: !entry.disabled,
      })
    }
    return rows
  }

  /**
   * Distinct endpoints across the managed projects.
   * @returns [{ url, count }] ordered by use.
   */
  function endpointGroups() {
    const counts = new Map()
    for (const row of projectRows()) {
      if (row.url === '') continue
      counts.set(row.url, (counts.get(row.url) ?? 0) + 1)
    }
    return [...counts.entries()]
      .map(([url, count]) => ({ url, count }))
      .sort((left, right) => right.count - left.count)
  }

  /**
   * The endpoint a new project inherits: the one most managed projects use.
   * @returns the URL, or '' when none is known.
   */
  function defaultEndpoint() {
    return endpointGroups()[0]?.url ?? ''
  }

  /**
   * The complete console state the page renders.
   * @returns a JSON-safe snapshot.
   */
  async function state() {
    const entry = managerEntry()
    const projects = projectRows()
    const legacy = legacyRows()
    const endpoints = endpointGroups()
    const allViews = [...managerViews().values()]
    const counts = {
      total: projects.length,
      enabled: projects.filter(row => row.enabled).length,
      connected: projects.filter(row => row.status?.state === 'connected').length,
      failed: projects.filter(row => row.status?.state === 'failed' || row.status?.state === 'reconnecting').length,
      disabled: projects.filter(row => !row.enabled).length,
      other: projects.filter(row => row.enabled && row.status?.state !== 'connected' && row.status?.state !== 'failed' && row.status?.state !== 'reconnecting').length,
    }
    return {
      build: BUILD,
      manager: {
        ready: entry !== undefined,
        entryId: entry?.options.id ?? null,
        module: typeof entry?.options.name === 'string' ? entry.options.name : null,
      },
      endpoint: endpoints[0]?.url ?? '',
      endpoints,
      projects,
      legacy,
      registered: allViews.filter(view => !view.configured).map(view => view.name),
      serverCount: Object.keys(rawServers()).length,
      otherServers: Math.max(0, Object.keys(rawServers()).length - projects.length),
      counts,
      updatedAt: Date.now(),
    }
  }

  /**
   * Persist one change to the manager's `servers` map. The mutation runs
   * against a detached copy; a throw aborts the write before it reaches disk.
   * @param mutate - receives the mutable map.
   */
  async function writeServers(mutate) {
    const entry = managerEntry()
    if (entry === undefined) {
      throw new Error('此 profile 未启用 MCP 管理器（mcp-manager），无法管理项目')
    }
    await ctx.configEditor.edit(entry, (current) => {
      const next = { ...current, servers: cloneConfig(current.servers) }
      mutate(next.servers)
      return next
    })
  }

  /**
   * Add one IDE project as a managed server.
   * @param input - name, path, optional endpoint.
   * @returns the created entry facts.
   */
  async function addProject(input) {
    const path = normalizeProjectPath(input?.path)
    const name = normalizeName(input?.name === undefined || input.name === '' ? basename(path) : input.name)
    const fallback = defaultEndpoint()
    const rawUrl = input?.url === undefined || input.url === '' ? fallback : input.url
    if (rawUrl === '') throw new Error('请填写 IDE 端点地址（可在“IDE 端点”或“新增项目”的端点里填写）')
    const url = normalizeUrl(rawUrl)
    if (managerViews().has(name)) throw new Error(`服务器名 "${name}" 已被占用`)
    await writeServers((servers) => {
      if (servers[name] !== undefined) throw new Error(`项目 "${name}" 已存在`)
      servers[name] = {
        transport: 'streamable-http',
        url,
        headers: { [PROJECT_HEADER]: path },
        enabled: true,
      }
    })
    return { name, path, url }
  }

  /**
   * Persist one project's on/off switch.
   * @param name - managed server name.
   * @param enabled - desired state.
   */
  async function setEnabled(name, enabled) {
    const target = normalizeName(name)
    await writeServers((servers) => {
      const entry = servers[target]
      if (entry === undefined) throw new Error(`未找到项目 "${target}"`)
      entry.enabled = enabled === true
    })
  }

  /**
   * Edit one project's path or endpoint.
   * @param input - name plus optional path and endpoint.
   */
  async function updateProject(input) {
    const target = normalizeName(input?.name)
    const path = input?.path === undefined || input.path === '' ? undefined : normalizeProjectPath(input.path)
    const url = input?.url === undefined || input.url === '' ? undefined : normalizeUrl(input.url)
    if (path === undefined && url === undefined) throw new Error('没有要修改的字段')
    await writeServers((servers) => {
      const entry = servers[target]
      if (entry === undefined) throw new Error(`未找到项目 "${target}"`)
      if (path !== undefined) entry.headers = { ...(entry.headers ?? {}), [PROJECT_HEADER]: path }
      if (url !== undefined) entry.url = url
    })
  }

  /**
   * Remove one managed project.
   * @param name - managed server name.
   */
  async function removeProject(name) {
    const target = normalizeName(name)
    await writeServers((servers) => {
      if (servers[target] === undefined) throw new Error(`未找到项目 "${target}"`)
      delete servers[target]
    })
    probes.delete(target)
  }

  /**
   * Point every managed IDE project at one endpoint.
   * @param url - new endpoint.
   * @returns how many entries changed.
   */
  async function setEndpoint(url) {
    const clean = normalizeUrl(url)
    let changed = 0
    await writeServers((servers) => {
      for (const entry of Object.values(servers)) {
        if (projectPathOf(entry) === undefined) continue
        entry.url = clean
        changed += 1
      }
      if (changed === 0) throw new Error('没有可更新的 IDE 项目')
    })
    return { url: clean, changed }
  }

  /**
   * Restart one project's MCP instance with a fresh reconnect budget.
   * @param name - managed server name.
   */
  async function restartProject(name) {
    const target = normalizeName(name)
    await ctx.mcpManager.restart(target)
  }

  /**
   * Probe one project without touching its live instance, and remember the
   * outcome for the list.
   * @param name - managed server name.
   * @returns the probe result.
   */
  async function probeProject(name, signal) {
    const target = normalizeName(name)
    let result
    try {
      result = await ctx.mcpManager.probe(target, { timeoutMs: PROBE_TIMEOUT_MS, signal })
    } catch (error) {
      const failure = { at: Date.now(), result: { ok: false, stage: 'probe', message: messageOf(error) } }
      probes.set(target, failure)
      return failure.result
    }
    const record = { at: Date.now(), result }
    probes.set(target, record)
    return result
  }

  /**
   * Scan one directory for project directories this console could add.
   * @param root - absolute directory whose immediate children are projects.
   * @returns candidates with their markers and name collisions.
   */
  async function scanRoot(root) {
    const raw = typeof root === 'string' ? root.trim() : ''
    if (raw === '') throw new Error('请填写要扫描的目录')
    const directory = resolve(normalizeProjectPath(raw))
    let listing
    try {
      listing = await fs.readdir(directory, { withFileTypes: true })
    } catch (error) {
      throw new Error(`无法读取目录 ${directory}：${messageOf(error)}`)
    }
    const taken = new Set(managerViews().keys())
    const candidates = []
    for (const item of listing.sort((left, right) => left.name.localeCompare(right.name))) {
      if (!item.isDirectory() || item.name.startsWith('.')) continue
      const full = join(directory, item.name)
      const markers = []
      for (const marker of PROJECT_MARKERS) {
        if (await exists(join(full, marker))) markers.push(marker)
      }
      if (markers.length === 0) continue
      candidates.push({
        name: item.name,
        path: full.replace(/\\/g, '/'),
        markers,
        validName: SERVER_NAME.test(item.name),
        taken: taken.has(item.name),
      })
      if (candidates.length >= SCAN_LIMIT) break
    }
    return { root: directory.replace(/\\/g, '/'), candidates, truncated: candidates.length >= SCAN_LIMIT }
  }

  /**
   * Add every named candidate of one scan result.
   * @param input - root plus the candidate names to add.
   * @returns per-candidate outcomes.
   */
  async function importProjects(input) {
    const scan = await scanRoot(input?.root)
    const wanted = Array.isArray(input?.names) ? input.names.filter(name => typeof name === 'string') : []
    if (wanted.length === 0) throw new Error('请选择要导入的项目')
    const results = []
    for (const name of wanted) {
      const candidate = scan.candidates.find(entry => entry.name === name)
      if (candidate === undefined) {
        results.push({ name, status: 'failed', reason: '扫描结果中不存在该项目' })
        continue
      }
      if (!candidate.validName) {
        results.push({ name, status: 'failed', reason: '项目名含非法字符，无法作为服务器名' })
        continue
      }
      if (candidate.taken) {
        results.push({ name, status: 'skipped', reason: '已存在同名项目' })
        continue
      }
      try {
        const created = await addProject({ name: candidate.name, path: candidate.path, url: input?.url })
        results.push({ name: candidate.name, status: 'added', url: created.url })
      } catch (error) {
        results.push({ name, status: 'failed', reason: messageOf(error) })
      }
    }
    return { results }
  }

  /**
   * Adopt standalone IDE MCP rows: retire each static row, then declare the
   * same project as a managed server. One project at a time, with the static
   * row restored when the managed write fails.
   * @param ids - patch ids of the rows to adopt; defaults to every legacy row.
   * @returns per-row outcomes.
   */
  async function adopt(ids) {
    const pluginManager = ctx.get('pluginManager')
    if (pluginManager === undefined) throw new Error('pluginManager 服务不可用，无法接管静态项目')
    const legacy = legacyRows()
    const wanted = Array.isArray(ids) && ids.length > 0 ? ids : legacy.map(row => row.id)
    let infos = await pluginManager.listPlugins()
    const results = []
    for (const id of wanted) {
      const row = legacy.find(entry => entry.id === id)
      if (row === undefined) {
        results.push({ id, status: 'skipped', reason: '该静态项目行已不存在' })
        continue
      }
      const info = infos.find(entry => entry.patchId === id)
      if (info === undefined) {
        results.push({ id, status: 'skipped', reason: '插件管理器不认为该行可接管' })
        continue
      }
      try {
        const change = await pluginManager.setPluginEnabled(info.entryId, false)
        if (change?.application !== 'applied') {
          results.push({
            id,
            status: 'failed',
            reason: `停用静态行未生效：${change?.application ?? 'unknown'}${change?.restartReason === undefined ? '' : `（${change.restartReason}）`}`,
          })
          continue
        }
        const created = await addProject({ name: row.name, path: row.path, url: row.url === '' ? undefined : row.url })
        results.push({ id, status: 'adopted', name: created.name })
      } catch (error) {
        try {
          await pluginManager.setPluginEnabled(info.entryId, true)
        } catch (restoreError) {
          log.warn?.(`ide-mcp-console: could not restore "${id}": ${messageOf(restoreError)}`)
        }
        results.push({ id, status: 'failed', reason: messageOf(error) })
      }
      infos = await pluginManager.listPlugins()
    }
    return { results }
  }

  /**
   * Route one console action. Every action is one Host operation shared by the
   * browser page and the `ide_mcp` agent tool.
   * @param action - action name.
   * @param payload - action arguments.
   * @param signal - caller cancellation.
   * @returns a JSON-safe result.
   */
  async function runAction(action, payload, signal) {
    switch (action) {
      case 'status': return state()
      case 'enable': await setEnabled(payload?.name, true); return state()
      case 'disable': await setEnabled(payload?.name, false); return state()
      case 'restart': await restartProject(payload?.name); return { name: payload?.name, restarted: true }
      case 'probe': return { name: payload?.name, probe: await probeProject(payload?.name, signal) }
      case 'add': return { created: await addProject(payload) }
      case 'update': await updateProject(payload); return { updated: payload?.name }
      case 'remove': await removeProject(payload?.name); return { removed: payload?.name }
      case 'endpoint': return { endpoint: await setEndpoint(payload?.url) }
      case 'scan': return { scan: await scanRoot(payload?.root) }
      case 'import': return { imported: await importProjects(payload) }
      case 'adopt': return { adopted: await adopt(payload?.ids) }
      case 'debug': {
        const loader = ctx.get('loader')
        return {
          build: BUILD,
          manager: managerEntry() === undefined ? null : { id: MANAGER_ENTRY_ID, module: MANAGER_MODULE },
          services: {
            pluginManager: ctx.get('pluginManager') !== undefined,
            loader: loader !== undefined,
            hmr: ctx.get('hmr') !== undefined,
          },
          managed: Object.keys(rawServers()),
          probes: [...probes.entries()].map(([name, record]) => ({ name, at: record.at })),
        }
      }
      default: throw new Error(`未知操作：${String(action)}`)
    }
  }

  // ---- HTTP surface for the browser half ------------------------------------
  //
  // These routes live on Connection's exact-Fetch registry (`/api` bridge),
  // which admits only an authenticated browser or API peer. A raw
  // `webServer.register` route would be public, and this surface can switch MCP
  // servers off, so it must share the GUI's request trust.

  /**
   * Write one JSON Fetch response.
   * @param value - JSON-safe payload.
   * @param status - HTTP status code.
   * @returns the response.
   */
  function jsonResponse(value, status = 200) {
    return new Response(JSON.stringify(value), {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    })
  }

  ctx.inject(['connection'], (scope) => {
    scope.effect(() => scope.connection.fetch.register({
      path: `${ROUTE}/state`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async () => {
        try {
          return jsonResponse({ ok: true, state: await state() })
        } catch (error) {
          log.warn?.(`ide-mcp-console: ${messageOf(error)}`)
          return jsonResponse({ ok: false, error: messageOf(error) }, 400)
        }
      },
    }), 'ide-mcp-console: state route')

    scope.effect(() => scope.connection.fetch.register({
      path: `${ROUTE}/action`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          let body
          try {
            body = await request.json()
          } catch {
            throw new Error('请求体不是合法 JSON')
          }
          if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error('请求体必须是 JSON 对象')
          const action = typeof body.action === 'string' ? body.action : ''
          return jsonResponse({ ok: true, result: await runAction(action, body, request.signal) })
        } catch (error) {
          log.warn?.(`ide-mcp-console: ${messageOf(error)}`)
          return jsonResponse({ ok: false, error: messageOf(error) }, 400)
        }
      },
    }), 'ide-mcp-console: action route')
  })

  // ---- agent surface -------------------------------------------------------

  /** One compact tool; the page and the model change the same managed fleet. */
  const tool = {
    name: 'ide_mcp',
    description: 'Manage the IDE MCP console: list IntelliJ project MCP connections and their health, switch one on or off, restart or probe one, add or remove a project, change the shared IDE endpoint, or adopt legacy static rows.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'enable', 'disable', 'restart', 'probe', 'add', 'update', 'remove', 'endpoint', 'scan', 'import', 'adopt'],
          description: 'Operation to run. "status" lists projects with live connection state.',
        },
        name: { type: 'string', description: 'Project name (the server key). Required by enable, disable, restart, probe, update and remove.' },
        path: { type: 'string', description: 'Absolute project directory; required by add and optional for update.' },
        url: { type: 'string', description: 'IDE MCP endpoint URL for add, update, endpoint, or the endpoint new imported projects use.' },
        root: { type: 'string', description: 'Directory whose immediate subdirectories are scanned by scan or import.' },
        names: { type: 'array', items: { type: 'string' }, description: 'Candidate project names an import adds.' },
        ids: { type: 'array', items: { type: 'string' }, description: 'Legacy row ids to adopt; omit to adopt every remaining static row.' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    async execute(args, exec) {
      return runAction(args.action, args, exec.signal)
    },
  }

  ctx.effect(() => ctx.tools.register(tool), 'ide-mcp-console: agent tool')
}
