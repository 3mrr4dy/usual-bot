import { AudioLines, Bell, Bot, ChartColumn, type LucideIcon, LayoutGrid, Network, NotebookPen, Puzzle, Settings, Sparkles } from 'lucide-react'

export type SettingsPage = 'general' | 'notifications' | 'voice' | 'gateway' | 'bots' | 'connections' | 'skills' | 'memory' | 'usage' | 'plugins'

/** `group`: what the page's settings belong to, this browser or the gateway in use. */
export const settingsPages: Array<{ id: SettingsPage; title: string; icon: LucideIcon; group: 'This browser' | 'Hermes' }> = [
  { id: 'general', title: 'General', icon: Settings, group: 'This browser' },
  { id: 'notifications', title: 'Notifications', icon: Bell, group: 'This browser' },
  { id: 'voice', title: 'Voice', icon: AudioLines, group: 'This browser' },
  { id: 'gateway', title: 'Gateway', icon: Network, group: 'Hermes' },
  { id: 'bots', title: 'Bots', icon: Bot, group: 'Hermes' },
  { id: 'connections', title: 'Apps', icon: LayoutGrid, group: 'Hermes' },
  { id: 'skills', title: 'Skills', icon: Sparkles, group: 'Hermes' },
  { id: 'memory', title: 'Memory', icon: NotebookPen, group: 'Hermes' },
  { id: 'plugins', title: 'Plugins', icon: Puzzle, group: 'Hermes' },
  { id: 'usage', title: 'Usage', icon: ChartColumn, group: 'Hermes' }
]
