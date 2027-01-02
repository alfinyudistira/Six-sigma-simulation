import { useCallback, useState } from 'react'

import { Panel } from '@/components/charts'
import { Button } from '@/components/ui/Button'
import { dataEngine } from '@/lib/dataEngine'
import {
  getAllPluginStatuses,
  getPluginMetrics,
  restartPlugins,
} from '@/lib/pluginSystem'
import { rulesEngine } from '@/lib/rulesEngine'
import { tokens as T } from '@/lib/tokens'

export function SystemDiagnostics() {
  const [statuses, setStatuses] = useState(() => getAllPluginStatuses())
  const [metricsCount, setMetricsCount] = useState(() => getPluginMetrics().length)
  const [restarting, setRestarting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [theme, setTheme] = useState<"dark" | "light">(() => (document.documentElement.dataset.theme === "light" ? "light" : "dark"))

  const handleToggleTheme = useCallback(() => {
    const next = theme === "dark" ? "light" : "dark"
    document.documentElement.dataset.theme = next
    localStorage.setItem("aurora_theme", next)
    setTheme(next)
    setMessage(next === "light" ? "Mode Terang aktif." : "Mode Gelap aktif.")
  }, [theme])

  const handleRefresh = useCallback(() => {
    setStatuses(getAllPluginStatuses())
    setMetricsCount(getPluginMetrics().length)
    setMessage('Status diperbarui.')
  }, [])

  const handleRestart = useCallback(async () => {
    setRestarting(true)
    setMessage(null)
    try {
      await restartPlugins()
      setStatuses(getAllPluginStatuses())
      setMetricsCount(getPluginMetrics().length)
      setMessage('Semua plugin berhasil di-restart.')
    } catch {
      setMessage('Gagal me-restart plugin.')
    } finally {
      setRestarting(false)
    }
  }, [])

  const pluginEntries = Object.entries(statuses)

  return (
    <Panel>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-mono text-sm font-bold tracking-wider" style={{ color: T.cyan }}>
            SYSTEM ENGINES &amp; PLUGINS
          </h3>
          <p className="mt-1 text-xs opacity-60" style={{ color: T.textDim }}>
            Status live dari dataEngine, rulesEngine, dan pluginSystem.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={handleToggleTheme}>
            {theme === "dark" ? "☀️ Light Mode" : "🌙 Dark Mode"}
          </Button>
          <Button variant="primary" onClick={handleRefresh}>
            Refresh
          </Button>
          <Button
            variant="primary"
            disabled={restarting}
            onClick={() => {
              void handleRestart()
            }}
          >
            {restarting ? 'Restarting...' : 'Restart Plugins'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div
          className="rounded-lg border p-3 font-mono text-xs"
          style={{ borderColor: T.border }}
        >
          <div className="opacity-60" style={{ color: T.textDim }}>
            dataEngine
          </div>
          <div className="mt-1 font-bold" style={{ color: T.green }}>
            {typeof dataEngine === 'object' ? 'READY' : 'OFFLINE'}
          </div>
        </div>

        <div
          className="rounded-lg border p-3 font-mono text-xs"
          style={{ borderColor: T.border }}
        >
          <div className="opacity-60" style={{ color: T.textDim }}>
            rulesEngine
          </div>
          <div className="mt-1 font-bold" style={{ color: T.green }}>
            {typeof rulesEngine === 'object' ? 'READY' : 'OFFLINE'}
          </div>
        </div>

        <div
          className="rounded-lg border p-3 font-mono text-xs"
          style={{ borderColor: T.border }}
        >
          <div className="opacity-60" style={{ color: T.textDim }}>
            pluginSystem
          </div>
          <div className="mt-1 font-bold" style={{ color: T.cyan }}>
            {pluginEntries.length} plugin · {metricsCount} metrik
          </div>
        </div>
      </div>

      {pluginEntries.length > 0 && (
        <div className="mt-3 space-y-1 font-mono text-xs">
          {pluginEntries.map(([name, status]) => (
            <div
              key={name}
              className="flex items-center justify-between rounded border px-3 py-1.5"
              style={{ borderColor: T.border }}
            >
              <span>{name}</span>
              <span style={{ color: T.cyan }}>{String(status)}</span>
            </div>
          ))}
        </div>
      )}

      {message && (
        <p className="mt-3 font-mono text-xs" style={{ color: T.textDim }}>
          {message}
        </p>
      )}
    </Panel>
  )
}
