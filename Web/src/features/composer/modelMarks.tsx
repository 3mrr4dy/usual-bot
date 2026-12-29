/**
 * The marks of who makes models and who serves them, drawn here so that a list of models asks no
 * other site for a picture. One without a mark gets its first letter (`ServiceIcon`).
 */
import type { LucideIcon } from 'lucide-react'
import { ServiceIcon } from '@/features/apps/ServiceIcon'
import { type ServiceMark, serviceMarks } from '@/features/apps/serviceMarks'
import { type ModelAuthor, providerAuthor } from '@/features/composer/modelAuthors'

const rays = Array.from({ length: 12 }, (_, index) => index * 30)

const marks: Record<string, ServiceMark> = {
  openai: {
    draw: <path fill="currentColor" d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.073zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z" />
  },
  anthropic: {
    draw: (
      <g stroke="#d97757" strokeWidth="2.3" strokeLinecap="round">
        {rays.map((turn) => (
          <path key={turn} d={turn % 60 === 0 ? 'M12 9.8V1.8' : 'M12 9.8V3'} transform={`rotate(${turn + 8} 12 12)`} />
        ))}
      </g>
    )
  },
  google: {
    draw: <path fill="#3b86f7" d="M12 .5c.8 6.5 5 10.7 11.5 11.5-6.5.8-10.7 5-11.5 11.5C11.2 17 7 12.8.5 12 7 11.2 11.2 7 12 .5z" />
  },
  xai: {
    draw: <path fill="currentColor" d="M2 8.4h4.6L17.5 23h-4.6zM2 23l5-6.7 2.3 3.1L6.6 23zM17.5 1H22L11.3 15.3 9 12.2zM18.3 8.1 22 3.2V23h-3.7z" />
  },
  meta: {
    draw: <path stroke="#0081fb" strokeWidth="3" strokeLinejoin="round" d="M12 9.7C10 6.7 8.3 5.5 6.6 5.5 3.8 5.5 1.8 9 1.8 13c0 3.2 1.5 5 3.7 5 2.5 0 4.1-3 6.5-7.3 1.9-3.5 3.5-5.2 5.5-5.2 2.7 0 4.7 3.5 4.7 7.5 0 3.2-1.4 5-3.6 5-2.5 0-4.1-3.2-6.6-8.3z" />
  },
  mistral: {
    draw: (
      <>
        <path fill="#ffd800" d="M3.4 3.5h3.45v3.4H3.4zM17.2 3.5h3.45v3.4H17.2z" />
        <path fill="#ffaf00" d="M3.4 6.9h6.9v3.4H3.4zM13.75 6.9h6.9v3.4h-6.9z" />
        <path fill="#ff8205" d="M3.4 10.3h17.25v3.4H3.4z" />
        <path fill="#fa500f" d="M3.4 13.7h3.45v3.4H3.4zM10.3 13.7h3.45v3.4H10.3zM17.2 13.7h3.45v3.4H17.2z" />
        <path fill="#e10500" d="M0 17.1h10.3v3.4H0zM13.75 17.1H24v3.4H13.75z" />
      </>
    )
  },
  deepseek: {
    draw: (
      <>
        <path fill="#4d6bfe" d="M23.5 5.3c-.9.3-1.5.1-2.2-.5-.5-.4-1-.9-1.4-1.5-.3 1.7.2 3 1.3 4-1 .5-2.1.4-3.1-.3-1.8-1.2-3.7-2-6-1.8C6.2 5.6 1.3 8.5.6 13.2c-.6 4 2.6 7.5 7.3 7.5 2.3 0 4-.6 5.5-1.7 1.2.8 2.5 1.2 4.1 1-.9-.5-1.5-1.2-1.8-2.2 2.9-2.6 4.3-5.8 4.5-9 1.9-.5 3-1.7 3.3-3.5z" />
        <path fill="#fff" d="M4.2 12.4c2.7-.6 6.2 1.5 8.2 5.2-3.5 1.7-7.8-.5-8.2-5.2z" />
        <circle cx="14.8" cy="11.6" r="1.4" fill="#fff" />
      </>
    )
  },
  qwen: {
    draw: (
      <g stroke="#6f5cf0" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round">
        <path d="M8.2 2.8h7.6l-3.8 6.5zM20.2 8.1l1.8 3.9-3.8 6.5-3.7-6.5zM15.8 21.2H8.2l3.8-6.5zM3.8 15.9 2 12l3.8-6.5L9.5 12z" />
      </g>
    )
  },
  moonshot: {
    draw: (
      <>
        <path fill="currentColor" d="M3 4h4.3v6.9L13 4h5.1l-6 7.1c4 .3 6.3 2.7 6.3 6.7V21h-4.3v-2.7c0-2.2-1.1-3.3-3.3-3.3H7.3v6H3z" />
        <circle cx="20.6" cy="4.6" r="2.2" fill="#1783ff" />
      </>
    )
  },
  zai: {
    draw: (
      <>
        <rect width="22" height="22" x="1" y="1" rx="5" fill="#45454d" />
        <path fill="#fff" d="M12.6 6.3 11.3 8.2H5.6l1.3-1.9zM18.7 6.3l-8 11.4H5.3l8-11.4zM11.4 17.7l1.3-1.9h5.7l-1.3 1.9z" />
      </>
    )
  },
  minimax: {
    draw: <path stroke="#ee3a6a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" d="M2 10v4.5M6 14.5V6.3a2 2 0 0 1 4 0v11.4a2 2 0 0 0 4 0V6.3a2 2 0 0 1 4 0v8.2M22 14.5V10" />
  },
  nous: {
    draw: (
      <g stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2v20M8 22h8M12 7.5C9 4.5 5 4.3 2.5 6c2.3.3 3.2 1.3 4 2.5 1.4 1.7 3.3 2 5.5 1.5M12 7.5c3-3 7-3.2 9.5-1.5-2.3.3-3.2 1.3-4 2.5-1.4 1.7-3.3 2-5.5 1.5M8.5 13c4.5 1 7 1.8 7 3.2S8.5 17.5 8.5 19.5" />
      </g>
    )
  },
  nvidia: {
    draw: (
      <>
        <path stroke="#76b900" strokeWidth="2.2" d="M1.5 12C4 7.5 7.7 5.3 12 5.3S20 7.5 22.5 12c-2.5 4.5-6.2 6.7-10.5 6.7S4 16.5 1.5 12z" />
        <path fill="#76b900" d="M12 8.2a3.8 3.8 0 1 1 0 7.6z" />
        <path stroke="#76b900" strokeWidth="2" d="M12 8.2a3.8 3.8 0 0 0 0 7.6" />
      </>
    )
  },
  microsoft: serviceMarks.microsoft,
  huggingface: {
    draw: (
      <>
        <circle cx="12" cy="11.5" r="10" fill="#ffd21e" />
        <path stroke="#3a3b45" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" d="M7 9.8c.4-1 1.9-1 2.3 0M14.7 9.8c.4-1 1.9-1 2.3 0" />
        <path fill="#3a3b45" d="M7.8 13h8.4c-.3 2.7-2 4.2-4.2 4.2S8.1 15.7 7.8 13z" />
      </>
    )
  },
  opencode: { draw: <path fill="currentColor" fillRule="evenodd" d="M4 2h16v20H4zm4 4v12h8V6z" /> },
  openrouter: {
    draw: (
      <g stroke="#7c83f5" strokeWidth="2.6" strokeLinejoin="round">
        <path d="M1 12c5 0 6-5.5 11-5.5h5M1 12c5 0 6 5.5 11 5.5h5" />
        <path fill="#7c83f5" strokeWidth="1.2" d="m16.5 3.3 5.7 3.2-5.7 3.2zM16.5 14.3l5.7 3.2-5.7 3.2z" />
      </g>
    )
  },
  github: serviceMarks.github,
  vercel: serviceMarks.vercel
}

/** Who made a model. */
export function AuthorIcon({ author, size = 20, className }: { author: ModelAuthor; size?: number; className?: string }) {
  return <ServiceIcon service={author.id} name={author.name} mark={marks[author.id] ?? null} size={size} className={className} />
}

/** Who serves it, which can be the one who made it. */
export function ProviderIcon({ slug, name, icon, size = 24, className }: { slug: string; name: string; icon?: LucideIcon; size?: number; className?: string }) {
  return <ServiceIcon service={slug} name={name} icon={icon} mark={marks[providerAuthor(slug)] ?? null} size={size} className={className} />
}
