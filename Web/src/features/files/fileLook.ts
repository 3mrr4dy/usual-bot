/** A file's icon, its colour and what it is in a word, by its name: the same on a card, in the viewer and in the Library. */
import { File, FileArchive, FileAudio, FileChartPie, FileCode, FileImage, FileSpreadsheet, FileText, FileType, FileVideo, type LucideIcon } from 'lucide-react'
import { codeLanguage, extensionOf, fileKind } from '@/features/files/fileKind'

interface FileLook {
  Icon: LucideIcon
  /** Its icon's colour. */
  tone: string
  word: string
}

const sheets = new Set(['csv', 'tsv', 'xls', 'xlsx', 'numbers', 'ods'])
const slides = new Set(['ppt', 'pptx', 'key', 'odp'])
const documents = new Set(['doc', 'docx', 'pages', 'rtf', 'odt'])
const archives = new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'dmg'])

/** `PDF`, `Markdown`, or its extension where that says more. */
function kindWord(name: string): string {
  const kind = fileKind(name)
  const base = name.split(/[\\/]/).pop() ?? name
  const ext = base.lastIndexOf('.') > 0 ? extensionOf(base) : ''
  if (kind === 'pdf') return 'PDF'
  if (kind === 'markdown') return 'Markdown'
  if (ext === '' || ext === 'txt' || ext.length > 5) return kind === 'text' ? 'Text' : 'File'
  return ext.toUpperCase()
}

export function fileLook(name: string): FileLook {
  const word = kindWord(name)
  const ext = extensionOf(name)
  if (sheets.has(ext)) return { Icon: FileSpreadsheet, tone: 'text-online', word }
  if (slides.has(ext)) return { Icon: FileChartPie, tone: 'text-needs-you-ink', word }
  if (documents.has(ext)) return { Icon: FileText, tone: 'text-new-line', word }
  if (archives.has(ext)) return { Icon: FileArchive, tone: 'text-needs-you-ink', word }
  switch (fileKind(name)) {
    case 'pdf':
      return { Icon: FileText, tone: 'text-danger', word }
    case 'markdown':
      return { Icon: FileType, tone: 'text-new-line', word }
    case 'image':
      return { Icon: FileImage, tone: 'text-merged', word }
    case 'audio':
      return { Icon: FileAudio, tone: 'text-merged', word }
    case 'video':
      return { Icon: FileVideo, tone: 'text-merged', word }
    case 'text':
      return { Icon: codeLanguage(name) ? FileCode : FileText, tone: 'text-secondary-ink', word }
    case 'other':
      return { Icon: File, tone: 'text-secondary-ink', word }
  }
}
