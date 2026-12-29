/** A service's own mark in a rounded square, or its first letter. The one icon for an app wherever it's named. */
import type { LucideIcon } from 'lucide-react'
import { type ServiceMark, serviceMarks } from '@/features/apps/serviceMarks'
import { cn } from '@/lib/utils'

const byAlias = new Map(Object.entries(serviceMarks).flatMap(([id, mark]) => [id, ...(mark.also ?? [])].map((name) => [name, mark] as const)))
/** What people add to a server's name that isn't the service's. */
const fillers = new Set(['mcp', 'server', 'api', 'official'])

/** The mark for an app by its ID or name: `google_drive`, `GitHub` and `mcp-server-github` alike. */
export function serviceMark(name: string): ServiceMark | null {
  const parts = name.toLowerCase().split(/[^a-z0-9]+/).filter((part) => part !== '' && !fillers.has(part))
  return byAlias.get(parts.join('')) ?? (parts.length > 1 && parts[0] !== 'x' ? byAlias.get(parts[0]) : undefined) ?? null
}

/**
 * `service` is its ID; `icon` stands in for one without a mark, in place of the letter of `name`.
 * `mark` is one the caller has, or `null` for none: a model's maker isn't looked up among the apps.
 */
export function ServiceIcon({ service, name = service, icon: Icon, size = 40, mark: given, className }: { service: string; name?: string; icon?: LucideIcon; size?: number; mark?: ServiceMark | null; className?: string }) {
  const mark = given === undefined ? (serviceMark(service) ?? serviceMark(name)) : given
  const inner = Math.round(size * (size < 28 ? 0.66 : 0.55))
  return (
    <span
      aria-hidden="true"
      className={cn('grid shrink-0 place-items-center border border-border bg-bubble font-semibold text-ink', className)}
      style={{ width: size, height: size, borderRadius: size * 0.26, fontSize: size * 0.42 }}
    >
      {mark ? (
        <svg viewBox={mark.box ?? '0 0 24 24'} width={inner} height={inner} fill="none" focusable="false">
          {mark.draw}
        </svg>
      ) : Icon ? (
        <Icon size={Math.round(size * 0.46)} strokeWidth={1.75} className="text-secondary-ink" />
      ) : (
        (Array.from(name.trim())[0] ?? '?').toUpperCase()
      )}
    </span>
  )
}
