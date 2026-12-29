/**
 * What Settings' search finds: each setting by the name its page shows, with other words for it,
 * Arabic ones too. `section` is the heading on the page to scroll to. Activity has its own page
 * outside Settings, but it's looked for here too.
 */
import { foldForSearch, searchWords } from '@/lib/arabicSearch'
import type { SettingsPage } from '@/features/settings/settingsPages'

export interface SettingsEntry {
  title: string
  page: SettingsPage | 'activity'
  section?: string
  /** The rest of the address, such as `?page=models`. */
  search?: string
  words: string
  /** Not on a phone, whose page leaves it out. */
  wideOnly?: boolean
  /** Only with a gateway in use, or with a real one: the demo's page leaves it out. */
  needs?: 'gateway' | 'realGateway'
}

export const settingsEntries: SettingsEntry[] = [
  { title: 'Simple or Advanced view', page: 'general', section: 'View', words: 'mode tools steps tokens عرض بسيط متقدم' },
  { title: 'Theme', page: 'general', section: 'Appearance', words: 'dark light system colour color المظهر داكن ليلي فاتح' },
  { title: 'Reduce motion', page: 'general', section: 'Appearance', words: 'animation accessibility تقليل الحركة' },
  { title: 'Wider reading column', page: 'general', section: 'Sessions', words: 'width layout عرض الجلسات', wideOnly: true },
  { title: 'Show replies instantly', page: 'general', section: 'Sessions', words: 'stream typing live smooth text بث الرد' },
  { title: 'Sync session names, pins and archive', page: 'general', section: 'Sessions', words: 'browsers devices مزامنة أسماء الجلسات تثبيت أرشيف', needs: 'realGateway' },
  { title: 'Sync unsent session drafts', page: 'general', section: 'Sessions', words: 'browsers devices unsaved delete synced message box مزامنة مسودات مسودة الجلسات غير مرسلة حذف', needs: 'realGateway' },
  { title: 'Bot replies, routine results and links', page: 'general', section: 'Chat', words: 'stream preview chat محادثة روابط' },
  { title: 'Send messages with', page: 'general', section: 'Chat', words: 'return enter key keyboard إرسال', wideOnly: true },
  { title: 'Push to Talk', page: 'general', section: 'Push to Talk', words: 'microphone key voice تحدث', wideOnly: true },
  { title: 'Hidden Bots', page: 'general', section: 'Hidden Bots', words: 'show restore unhide مخفي', needs: 'gateway' },
  { title: 'Pause', page: 'general', section: 'Pause', words: 'stop all bots إيقاف', needs: 'gateway' },
  { title: 'Notifications', page: 'notifications', words: 'alerts push sound previews إشعارات تنبيهات صوت معاينة' },
  { title: 'Background task completions', page: 'notifications', section: 'Alerts', words: 'notifications finished done work إشعارات تنبيهات مهام الخلفية اكتمال انتهاء' },
  { title: 'Send a test notification', page: 'notifications', section: 'This browser', words: 'push try check always إشعارات إشعار تجريبي اختبار تجربة المتصفح', needs: 'gateway' },
  { title: 'Dictation', page: 'voice', section: 'Dictation', words: 'microphone speech transcribe إملاء صوت' },
  { title: 'Voice calls', page: 'voice', section: 'Voice calls', words: 'call realtime مكالمات' },
  { title: 'Read Aloud', page: 'voice', section: 'Read Aloud', words: 'speech tts قراءة' },
  { title: 'Models and keys', page: 'gateway', search: '?page=models', words: 'provider api key openrouter llm نموذج مفاتيح مزود' },
  { title: 'Gateways', page: 'gateway', section: 'Gateways', words: 'switch add server hermes بوابة خادم' },
  { title: 'Connection and sign-in', page: 'gateway', section: 'Connection', words: 'status version address sign out account اتصال تسجيل الخروج' },
  { title: 'Ask Hermes', page: 'gateway', section: 'Ask Hermes', words: 'set up help email messaging مساعدة إعداد' },
  { title: 'Bring Over', page: 'gateway', section: 'Bring Over', words: 'import migrate نقل استيراد' },
  { title: 'Apps by Bot', page: 'connections', search: '?view=bots', words: 'mcp servers connectors connections integrations tools status موصلات تطبيقات ربط اتصالات' },
  { title: 'Connect and manage apps', page: 'connections', words: 'connected accounts connectors connections integrations discover mcp servers oauth sign in gmail slack github nous portal تطبيقات موصلات حسابات ربط اتصالات' },
  { title: 'Hermes plugins', page: 'plugins', words: 'extensions enable disable installed إضافات ملحقات تفعيل' },
  { title: 'Apps for a Bot', page: 'bots', search: '?section=apps', words: 'mcp connector add catalog server موصل تطبيق' },
  { title: 'Skills', page: 'skills', words: 'capabilities abilities hub install add enable disable مهارات قدرات إضافة تفعيل' },
  { title: 'What a Bot remembers', page: 'memory', words: 'memory memories notes forget delete edit about me approve waiting pending ذاكرة ذكريات ملاحظات نسيان حذف تعديل موافقة انتظار' },
  { title: 'A Bot’s model and backups', page: 'bots', search: '?section=model', words: 'provider switch fallback unavailable limit recovery default change نموذج نماذج موديل مزود احتياطي بديل حدود تغيير تبديل' },
  { title: 'Approvals', page: 'bots', search: '?section=approvals', words: 'approve permission permissions ask asking always allow allowed rules commands yolo smart never manual deny revoke موافقة موافقات إذن أذونات صلاحيات سماح السماح دائما أوامر قواعد طلب تأكيد', needs: 'gateway' },
  { title: 'Bot profile and instructions', page: 'bots', words: 'instructions thinking context edit routines vault allowed machine تعليمات ملف' },
  { title: 'Usage', page: 'usage', words: 'tokens cost limits plan subscription quota استخدام استهلاك تكلفة توكن حدود الخطة اشتراك رصيد' },
  { title: 'Activity', page: 'activity', words: 'work tasks jobs approvals running waiting failed history scheduled نشاط مهام جارية موافقات فشل سجل مجدولة', needs: 'gateway' },
  { title: 'Usual Bot plugin', page: 'plugins', words: 'install update إضافة تثبيت تحديث' },
  { title: 'Bot’s Browser and Computer', page: 'plugins', words: 'browse screen desktop متصفح حاسوب' }
]

/** Whether every word of `query` is somewhere in `texts`, an Arabic one with or without its “the” (ال). */
export function matchesSearch(query: string, ...texts: Array<string | undefined>): boolean {
  const text = foldForSearch(texts.filter(Boolean).join(' '))
  return searchWords(query).every((word) => text.includes(word) || (/^ال..../.test(word) && text.includes(word.slice(2))))
}

/** `gateway`: the one in use, if any. */
export function findSettings(query: string, isPhone: boolean, gateway: { isDemo: boolean } | null): SettingsEntry[] {
  const isShown = ({ wideOnly, needs }: SettingsEntry) => !(isPhone && wideOnly) && (!needs || (gateway !== null && !(needs === 'realGateway' && gateway.isDemo)))
  return settingsEntries.filter((entry) => isShown(entry) && matchesSearch(query, entry.title, entry.section, entry.words))
}
