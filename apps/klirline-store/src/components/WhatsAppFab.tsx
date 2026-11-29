import { MessageCircle } from 'lucide-react';
import { useI18n } from '../i18n';
import { STICKY_BUY_BAR_CSS_VAR } from '../lib/stickyBuyBar';
import { formatSupportWhatsAppDisplay, supportWhatsAppUrl } from '../lib/whatsapp';

export function WhatsAppFab() {
  const { locale, t } = useI18n();
  const number = formatSupportWhatsAppDisplay();
  return (
    <a
      href={supportWhatsAppUrl(locale)}
      target="_blank"
      rel="noopener noreferrer"
      className="whatsapp-fab fixed right-5 z-30 flex items-center gap-2 bg-[#25D366] hover:bg-[#1ebe57] text-white font-semibold text-sm px-4 py-3 rounded-full shadow-lg transition-[bottom,colors]"
      style={{ bottom: `calc(1.25rem + var(${STICKY_BUY_BAR_CSS_VAR}, 0px))` }}
      aria-label={`${t('whatsappHelp')} ${number}`}
      title={`${t('whatsappHelp')} ${number}`}
    >
      <MessageCircle className="w-5 h-5" />
      <span className="hidden sm:inline">{t('whatsappHelp')}</span>
    </a>
  );
}
