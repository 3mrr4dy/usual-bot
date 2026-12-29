/**
 * What Settings' search finds: each setting by the name its page shows, with other words for it,
 * Arabic ones too. `section` is the heading on the page to scroll to.
 */
import { foldForSearch, searchWords } from '@/lib/arabicSearch'
import type { SettingsPage } from '@/features/settings/settingsPages'

export interface SettingsEntry {
  title: string
  page: SettingsPage
  section?: string
  /** The rest of the address, such as `?page=models`. */
  search?: string
  words: string
  /** Not on a phone, whose page leaves it out. */
  wideOnly?: boolean
}

export const settingsEntries: SettingsEntry[] = [
  { title: 'Simple or Advanced view', page: 'general', section: 'View', words: 'mode tools steps tokens عرض بسيط متقدم' },
  { title: 'Theme', page: 'general', section: 'Appearance', words: 'dark light system colour color المظهر داكن ليلي فاتح' },
  { title: 'Reduce motion', page: 'general', section: 'Appearance', words: 'animation accessibility تقليل الحركة' },
  { title: 'Wider reading column', page: 'general', section: 'Sessions', words: 'width layout عرض الجلسات', wideOnly: true },
  { title: 'Show replies instantly', page: 'general', section: 'Sessions', words: 'stream typing live smooth text بث الرد' },
  { title: 'Sync session names, pins and archive', page: 'general', section: 'Sessions', words: 'browsers devices مزامنة أسماء الجلسات تثبيت أرشيف' },
  { title: 'Bot replies, routine results and links', page: 'general', section: 'Chat', words: 'stream preview chat محادثة روابط' },
  { title: 'Send messages with', page: 'general', section: 'Chat', words: 'return enter key keyboard إرسال', wideOnly: true },
  { title: 'Push to Talk', page: 'general', section: 'Push to Talk', words: 'microphone key voice تحدث', wideOnly: true },
  { title: 'Hidden Bots', page: 'general', section: 'Hidden Bots', words: 'show restore unhide مخفي' },
  { title: 'Pause', page: 'general', section: 'Pause', words: 'stop all bots إيقاف' },
  { title: 'Notifications', page: 'notifications', words: 'alerts push sound إشعارات تنبيهات' },
  { title: 'Dictation', page: 'voice', section: 'Dictation', words: 'microphone speech transcribe إملاء صوت' },
  { title: 'Voice calls', page: 'voice', section: 'Voice calls', words: 'call realtime مكالمات' },
  { title: 'Read Aloud', page: 'voice', section: 'Read Aloud', words: 'speech tts قراءة' },
  { title: 'Models and keys', page: 'gateway', search: '?page=models', words: 'provider api key openrouter llm نموذج مفاتيح مزود' },
  { title: 'Gateways', page: 'gateway', section: 'Gateways', words: 'switch add server hermes بوابة خادم' },
  { title: 'Connection and sign-in', page: 'gateway', section: 'Connection', words: 'status version address sign out account اتصال تسجيل الخروج' },
  { title: 'Ask Hermes', page: 'gateway', section: 'Ask Hermes', words: 'set up help email messaging مساعدة إعداد' },
  { title: 'Bring Over', page: 'gateway', section: 'Bring Over', words: 'import migrate نقل استيراد' },
  { title: 'Apps and MCP servers by Bot', page: 'connections', words: 'connectors connections integrations tools status موصلات تطبيقات ربط اتصالات' },
  { title: 'Connected accounts', page: 'connections', search: '?view=accounts', words: 'connectors connections integrations oauth sign in gmail slack nous portal موصلات حسابات ربط اتصالات' },
  { title: 'Hermes plugins', page: 'plugins', words: 'extensions enable disable installed إضافات ملحقات تفعيل' },
  { title: 'Apps for a Bot', page: 'bots', search: '?section=apps', words: 'mcp connector add catalog server موصل تطبيق' },
  { title: 'Skills', page: 'skills', words: 'capabilities abilities hub install add enable disable مهارات قدرات إضافة تفعيل' },
  { title: 'What a Bot remembers', page: 'memory', words: 'memory memories notes forget delete edit about me ذاكرة ذكريات ملاحظات نسيان حذف' },
  { title: 'A Bot’s model and backups', page: 'bots', search: '?section=model', words: 'provider switch fallback unavailable limit recovery نموذج مزود احتياطي بديل حدود' },
  { title: 'Bot profile and instructions', page: 'bots', words: 'instructions thinking context edit routines vault allowed machine تعليمات ملف' },
  { title: 'Usage', page: 'usage', words: 'tokens cost limits plan استخدام تكلفة' },
  { title: 'Usual Bot plugin', page: 'plugins', words: 'install update إضافة تثبيت تحديث' },
  { title: 'Bot’s Browser and Computer', page: 'plugins', words: 'browse screen desktop متصفح حاسوب' }
]

/** Whether every word of `query` is somewhere in `texts`. */
export function matchesSearch(query: string, ...texts: Array<string | undefined>): boolean {
  const text = foldForSearch(texts.filter(Boolean).join(' '))
  return searchWords(query).every((word) => text.includes(word))
}

export function findSettings(query: string, isPhone: boolean): SettingsEntry[] {
  return settingsEntries.filter((entry) => !(isPhone && entry.wideOnly) && matchesSearch(query, entry.title, entry.section, entry.words))
}
