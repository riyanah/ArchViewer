import {useEffect, useRef, useState} from 'react'
import type {Case, Pose} from '../case'
import {Analyzer, type Result} from './index'

export function useAnalysis(
  data: Case, transforms: Pose, heat: boolean, paused: boolean, notice: (s: string) => void,
) {
  const analyzer = useRef<Analyzer | null>(null)
  const pending = useRef<Promise<Result> | null>(null)
  const [latest, set] = useState<{transforms: Pose, result: Result}>()

  useEffect(() => () => {
    analyzer.current?.dispose()
    analyzer.current = null
    pending.current = null
  }, [data])

  useEffect(() => {
    if (paused) return
    let live = true
    // Even creating the worker copies geometry. Defer it until a pose settles.
    const timer = setTimeout(async () => {
      // Don't queue stale heat maps behind a long-running query. Only the most
      // recent still-mounted effect can start another query when this one ends.
      if (pending.current) await pending.current.catch(() => {})
      if (!live) return
      let request: Promise<Result> | undefined
      try {
        const service = analyzer.current ??= new Analyzer(data.parts, data.registered)
        request = pending.current = service.analyze(transforms, heat)
        const result = await request
        if (live) set({transforms, result})
      } catch (error) {
        if (live) notice(String(error))
      } finally {
        if (pending.current === request) pending.current = null
      }
    }, 130)
    return () => {live = false; clearTimeout(timer)}
  }, [data, transforms, heat, paused, notice])
  return latest?.transforms === transforms ? latest.result : undefined
}
