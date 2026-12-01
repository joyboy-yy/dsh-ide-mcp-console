/**
 * Throwaway smoke test for dsh-ide-mcp-console (not shipped to the profile UI).
 *
 * Host half: mounts the plugin against stub Cordis services, then drives every
 * route/action and asserts the persisted `mcp-manager.servers` map.
 * Client half: evaluates the browser module with a fake ModuleLoader, calls
 * `apply`, and server-renders the page to catch structural errors.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const hostUrl = pathToFileURL(join(ROOT, 'index.js')).href
const clientUrl = pathToFileURL(join(ROOT, 'client.js')).href

/**
 * Resolve React for the client render checks: the package's own dependencies
 * first (`pnpm install`), then an external install named by TEMP for a quick
 * local run.
 * @returns a require function bound to a React installation.
 */
function resolveReactRequire() {
  const bases = [
    pathToFileURL(join(ROOT, 'package.json')),
    pathToFileURL(join(process.env.TEMP ?? tmpdir(), 'ide-mcp-react', 'noop.js')),
  ]
  for (const base of bases) {
    try {
      const candidate = createRequire(base)
      candidate.resolve('react')
      candidate.resolve('react-dom/server')
      return candidate
    } catch {
      /* try the next installation */
    }
  }
  throw new Error('React is not installed; run `pnpm install` in the package directory before `pnpm test`')
}

const profileRequire = resolveReactRequire()

let failures = 0
function check(label, condition, detail) {
  if (condition) {
    console.log(`ok   ${label}`)
    return
  }
  failures += 1
  console.log(`FAIL ${label}${detail === undefined ? '' : ` — ${detail}`}`)
}

async function host() {
  const hostModule = await import(hostUrl)
  const routes = new Map()
  const tools = []
  const servers = {}
  const managerEntry = {
    options: { id: 'mcp-manager', name: '@deepseek-ai/dsh-mcp-manager', config: {} },
    fiber: {},
  }
  const legacyEntry = {
    options: {
      id: 'mcp-legacy-demo',
      name: '@deepseek-ai/dsh-mcp-client',
      config: {
        serverName: 'legacy-demo',
        transport: 'streamable-http',
        url: 'http://127.0.0.1:64342/stream',
        headers: { IJ_MCP_SERVER_PROJECT_PATH: 'D:/work/legacy-demo' },
      },
    },
    disabled: false,
  }
  const probes = new Map()
  const ctx = {
    logger: { warn(message) { console.log(`warn ${message}`) } },
    effect(factory) {
      const disposer = factory()
      return () => { if (typeof disposer === 'function') disposer() }
    },
    inject(names, callback) {
      callback({ connection: ctx.connection, effect: ctx.effect })
      return () => {}
    },
    get(name) {
      if (name === 'loader') return { entries: () => [legacyEntry] }
      if (name === 'pluginManager') return undefined
      return undefined
    },
    connection: {
      fetch: {
        register(route) {
          routes.set(route.path, route)
          return () => {}
        },
      },
    },
    tools: {
      register(definition) {
        tools.push(definition)
        return () => {}
      },
    },
    mcpManager: {
      list() {
        return Object.entries(servers).map(([name, entry]) => ({
          name,
          configured: true,
          status: entry.enabled === false
            ? { state: 'disabled' }
            : { state: 'connected', toolCount: 3, connectedAt: Date.now() },
        }))
      },
      async probe(name) {
        probes.set(name, true)
        return { ok: true, toolNames: ['execute_tool', 'list_connections'], durationMs: 12, closeConfirmed: true }
      },
      async restart(name) {
        probes.set(`restart:${name}`, true)
      },
    },
    configEditor: {
      entries() { return [managerEntry] },
      async edit(entry, change) {
        const next = change(entry.options.config ?? {}, {})
        entry.options.config = next
        for (const key of Object.keys(servers)) delete servers[key]
        Object.assign(servers, next.servers ?? {})
      },
    },
  }

  hostModule.apply(ctx)
  check('host module exposes apply', typeof hostModule.apply === 'function')
  check('host declares required services', ['mcpManager', 'configEditor', 'tools'].every(name => hostModule.inject.includes(name)))
  check('two HTTP routes registered', routes.has('/api/ide-mcp/state') && routes.has('/api/ide-mcp/action'), [...routes.keys()].join(','))
  check('one agent tool registered', tools.length === 1 && tools[0].name === 'ide_mcp')

  const call = async (path, method = 'GET', body) => {
    const route = routes.get(path)
    if (route === undefined) throw new Error(`route not registered: ${path}`)
    const request = new Request(`http://127.0.0.1:52460${path}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const response = await route.fetch(request)
    return { status: response.status, payload: await response.json().catch(() => null) }
  }

  let state = (await call('/api/ide-mcp/state')).payload.state
  check('state reports the manager row', state.manager.ready === true && state.manager.entryId === 'mcp-manager')
  check('empty fleet initially', state.projects.length === 0 && state.counts.total === 0)
  check('legacy static row detected', state.legacy.length === 1 && state.legacy[0].name === 'legacy-demo', JSON.stringify(state.legacy))

  let answer = await call('/api/ide-mcp/action', 'POST', { action: 'add', path: 'D:\\work\\alpha', url: 'http://127.0.0.1:64342/stream' })
  check('add succeeds', answer.status === 200 && answer.payload.result.created.name === 'alpha', JSON.stringify(answer.payload))
  check('add writes the project header', servers.alpha.headers.IJ_MCP_SERVER_PROJECT_PATH === 'D:/work/alpha', JSON.stringify(servers.alpha))
  check('add enables the entry', servers.alpha.enabled === true && servers.alpha.transport === 'streamable-http')

  answer = await call('/api/ide-mcp/action', 'POST', { action: 'disable', name: 'alpha' })
  check('disable flips enabled', servers.alpha.enabled === false, JSON.stringify(servers.alpha))
  state = answer.payload.result
  check('disabled status surfaces', state.projects[0].status.state === 'disabled' && state.counts.disabled === 1)

  answer = await call('/api/ide-mcp/action', 'POST', { action: 'probe', name: 'alpha' })
  check('probe returns tool names', answer.payload.result.probe.ok === true && answer.payload.result.probe.toolNames.length === 2)
  state = (await call('/api/ide-mcp/state')).payload.state
  check('probe cached in state', state.projects[0].probe !== null && state.projects[0].probe.result.ok === true)

  answer = await call('/api/ide-mcp/action', 'POST', { action: 'endpoint', url: 'http://127.0.0.1:7000/stream' })
  check('endpoint rewrite', answer.payload.result.endpoint.changed === 1 && servers.alpha.url === 'http://127.0.0.1:7000/stream', JSON.stringify(servers.alpha))

  answer = await call('/api/ide-mcp/action', 'POST', { action: 'add', path: 'D:/work/alpha' })
  check('duplicate add refused', answer.status === 400 && /已被占用/.test(answer.payload.error), JSON.stringify(answer.payload))

  answer = await call('/api/ide-mcp/action', 'POST', { action: 'enable', name: 'nope' })
  check('unknown name refused', answer.status === 400 && /未找到/.test(answer.payload.error))

  answer = await call('/api/ide-mcp/action', 'POST', { action: 'remove', name: 'alpha' })
  check('remove deletes the entry', answer.status === 200 && servers.alpha === undefined)

  const root = await mkdtemp(join(tmpdir(), 'ide-mcp-scan-'))
  await mkdir(join(root, 'proj-one', '.idea'), { recursive: true })
  await mkdir(join(root, 'proj-two'), { recursive: true })
  await writeFile(join(root, 'proj-two', 'pom.xml'), '<project/>')
  await mkdir(join(root, 'plain'), { recursive: true })
  answer = await call('/api/ide-mcp/action', 'POST', { action: 'scan', root })
  const candidates = answer.payload.result.scan.candidates.map(candidate => candidate.name).sort()
  check('scan finds IntelliJ projects', JSON.stringify(candidates) === JSON.stringify(['proj-one', 'proj-two']), JSON.stringify(candidates))

  answer = await call('/api/ide-mcp/action', 'POST', { action: 'import', root, names: ['proj-one', 'proj-two'], url: 'http://127.0.0.1:64342/stream' })
  check('import adds both', answer.payload.result.imported.results.every(row => row.status === 'added'), JSON.stringify(answer.payload))
  check('import persisted', servers['proj-one'] !== undefined && servers['proj-two'] !== undefined)
  await rm(root, { recursive: true, force: true })

  answer = await call('/api/ide-mcp/action', 'POST', { action: 'status' })
  check('status action returns a snapshot', answer.payload.result.counts.total === 2)
  answer = await call('/api/ide-mcp/action', 'POST', { action: 'bogus' })
  check('unknown action refused', answer.status === 400 && /未知操作/.test(answer.payload.error))

  answer = await call('/api/ide-mcp/action', 'POST', { action: 'debug' })
  check('debug reports services', answer.payload.result.services.loader === true && answer.payload.result.build.length > 0)

  const globalObject = globalThis
  globalObject.__hostTools = tools
}

async function client() {
  let captured = null
  globalThis.window = {
    __ModuleLoader__: { load(definition) { captured = definition } },
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
  }
  globalThis.document = {
    hidden: false,
    createElement() {
      return { dataset: {}, style: {}, textContent: '' }
    },
    head: { appendChild() {} },
  }
  const React = profileRequire('react')
  await import(clientUrl)
  check('client module registered with the loader', captured !== null && captured.id === 'dsh-ide-mcp-console', captured?.id)

  const registrations = []
  const dictionaries = []
  const ctx = {
    effect(factory) { factory() },
    locale: {
      register(namespace, dictionary) { dictionaries.push({ namespace, dictionary }); return () => {} },
      bind(namespace) {
        return key => {
          const dictionary = dictionaries.find(entry => entry.namespace === namespace)?.dictionary ?? {}
          const text = dictionary.zh?.[key] ?? dictionary.en?.[key] ?? key
          return text
        }
      },
    },
    slots: {
      inject(slot, callback) { callback() },
      register(options, component) {
        registrations.push({ ...options, component })
        return { ...options, component }
      },
    },
  }

  const exports = captured.factory(name => profileRequire(name))
  check('client exports apply/inject', typeof exports.apply === 'function' && Array.isArray(exports.inject))
  exports.apply(ctx)
  check('locale dictionary registered', dictionaries.some(entry => entry.namespace === 'ideMcp'))
  const panel = registrations.find(entry => entry.name === 'sidebar.panellist')
  const main = registrations.find(entry => entry.name === 'main')
  check('sidebar entry registered', panel !== undefined && panel.id === 'ide-mcp' && typeof panel.label === 'function', JSON.stringify(panel && { id: panel.id, label: panel.label() }))
  check('main panel registered', main !== undefined && main.key === 'ide-mcp')

  const { renderToStaticMarkup } = profileRequire('react-dom/server')
  const markup = renderToStaticMarkup(React.createElement(main.component))
  check('page renders a title', markup.includes('IDE MCP 控制台'), markup.slice(0, 160))
  check('page renders the endpoint card', markup.includes('IDE 端点'))
  check('page renders the add form', markup.includes('新增项目') && markup.includes('项目目录'))
  check('page renders empty state', markup.includes('还没有 IDE MCP 项目'))
  check('empty state has no switch', !markup.includes('role="switch"'))

  const t = key => dictionaries[0].dictionary.zh[key] ?? key
  const renderRow = project => renderToStaticMarkup(React.createElement(exports.ProjectRow, {
    project,
    t,
    busyKey: '',
    confirming: false,
    onToggle() {},
    onRestart() {},
    onProbe() {},
    onAskRemove() {},
    onCancelRemove() {},
    onRemove() {},
  }))

  const healthy = renderRow({
    name: 'alpha',
    path: 'D:/work/alpha',
    url: 'http://127.0.0.1:64342/stream',
    enabled: true,
    configured: true,
    status: { state: 'connected', toolCount: 1, connectedAt: Date.now() },
    probe: { at: Date.now(), result: { ok: true, toolNames: ['execute_tool'], truncated: false, durationMs: 27, closeConfirmed: true } },
  })
  check('row renders a checked switch', healthy.includes('role="switch"') && healthy.includes('aria-checked="true"'))
  check('row renders connected status', healthy.includes('已连接') && healthy.includes('1'), healthy.slice(0, 200))
  check('row renders probe result and tools', healthy.includes('体检正常') && healthy.includes('execute_tool') && healthy.includes('27ms'))
  check('row renders actions', healthy.includes('重启') && healthy.includes('体检') && healthy.includes('删除'))

  const off = renderRow({
    name: 'beta',
    path: 'D:/work/beta',
    url: 'http://127.0.0.1:64342/stream',
    enabled: false,
    configured: true,
    status: { state: 'disabled' },
    probe: null,
  })
  check('off row renders unchecked switch', off.includes('aria-checked="false"') && off.includes('已关闭'))
  check('off row disables restart', /<button[^>]*disabled[^>]*>重启<\/button>/.test(off), off.slice(0, 200))

  const failed = renderRow({
    name: 'gamma',
    path: 'D:/work/gamma',
    url: 'http://127.0.0.1:64342/stream',
    enabled: true,
    configured: true,
    status: { state: 'failed', reason: 'load', lastError: 'serverName reserved' },
    probe: null,
  })
  check('failed row explains the load error', failed.includes('加载失败') && failed.includes('serverName reserved'))
}

const run = async () => {
  try {
    await host()
    await client()
  } catch (error) {
    failures += 1
    console.error('CRASH', error)
  }
  console.log(failures === 0 ? '\nALL SMOKE CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`)
  process.exitCode = failures === 0 ? 0 : 1
}

await run()
