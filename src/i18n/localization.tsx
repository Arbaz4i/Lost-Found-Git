import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { ItemCategory } from '../types';

export type SupportedLocale = 'en' | 'es' | 'fr' | 'de' | 'ar';

export interface LocaleOption {
  code: SupportedLocale;
  intlLocale: string;
  label: string;
  dir: 'ltr' | 'rtl';
}

export const SUPPORTED_LOCALES: LocaleOption[] = [
  { code: 'en', intlLocale: 'en-US', label: 'English', dir: 'ltr' },
  { code: 'es', intlLocale: 'es-ES', label: 'Español', dir: 'ltr' },
  { code: 'fr', intlLocale: 'fr-FR', label: 'Français', dir: 'ltr' },
  { code: 'de', intlLocale: 'de-DE', label: 'Deutsch', dir: 'ltr' },
  { code: 'ar', intlLocale: 'ar-SA', label: 'العربية', dir: 'rtl' },
];

const PICKUP_SLOT_DEFINITIONS: Array<{
  id: string;
  legacyLabel: string;
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
}> = [
  { id: 'morning', legacyLabel: 'Morning Homeroom (7:45 AM – 8:15 AM)', startHour: 7, startMinute: 45, endHour: 8, endMinute: 15 },
  { id: 'break', legacyLabel: 'Mid-Morning Break (10:15 AM – 10:35 AM)', startHour: 10, startMinute: 15, endHour: 10, endMinute: 35 },
  { id: 'lunch_a', legacyLabel: 'Lunch Period A (11:45 AM – 12:25 PM)', startHour: 11, startMinute: 45, endHour: 12, endMinute: 25 },
  { id: 'lunch_b', legacyLabel: 'Lunch Period B (12:30 PM – 1:10 PM)', startHour: 12, startMinute: 30, endHour: 13, endMinute: 10 },
  { id: 'after_school', legacyLabel: 'After School (3:15 PM – 4:00 PM)', startHour: 15, startMinute: 15, endHour: 16, endMinute: 0 },
];

interface TranslationBundle {
  skipToMain: string;
  brandName: string;
  navBrowse: string;
  navLocator: string;
  navMyItems: string;
  navClaims: string;
  navAlerts: string;
  navAdmin: string;
  reportItem: string;
  signIn: string;
  verifyEmail: string;
  signOut: string;
  postFoundItem: string;
  verificationRequired: string;
  studentAccount: string;
  campusAdmin: string;
  guestBanner: string;
  offlineNotice: string;
  retry: string;
  dismiss: string;
  viewAllAlerts: string;
  heroTitle: string;
  heroSubtitle: string;
  reportLost: string;
  reportFound: string;
  kpiOpenLost: string;
  kpiFoundAwaiting: string;
  kpiReturned: string;
  kpiActiveMatches: string;
  allItems: string;
  lost: string;
  found: string;
  returned: string;
  allCategories: string;
  searchPlaceholder: string;
  searchAria: string;
  loadingCatalog: string;
  inspect: string;
  matchSuffix: string;
  languageLabel: string;
  darkMode: string;
  lightMode: string;
  highContrast: string;
  standardContrast: string;
  audioFeedback: string;
  commands: string;
  voiceNavigate: string;
  stopVoice: string;
  voiceReady: string;
  run: string;
  myItemsHeading: string;
  myItemsSubheading: string;
  postNewItem: string;
  suggestedMatchesHeading: string;
  yourReportsHeading: string;
  claimsHeading: string;
  claimsSubheading: string;
  alertsHeading: string;
  alertsSubheading: string;
  footerBrand: string;
  footerHours: string;
  assistantLabel: string;
  pickupSlots: Record<string, string>;
  categories: Record<ItemCategory, string>;
}

const TRANSLATIONS: Record<SupportedLocale, TranslationBundle> = {
  en: {
    skipToMain: 'Skip to main content',
    brandName: 'CampusFind',
    navBrowse: 'Browse',
    navLocator: 'Live Map',
    navMyItems: 'My Items',
    navClaims: 'Claims',
    navAlerts: 'Alerts',
    navAdmin: 'Admin',
    reportItem: 'Report Item',
    signIn: 'Sign In',
    verifyEmail: 'Verify Email',
    signOut: 'Sign Out',
    postFoundItem: 'Post a Found Item',
    verificationRequired: 'Verification Required',
    studentAccount: 'Student Account',
    campusAdmin: 'Campus Administrator',
    guestBanner: 'Browsing campus lost and found items. Sign in to report items or schedule a pickup.',
    offlineNotice:
      'You are offline or on an unstable connection. Showing saved items; new posts and claims require an internet connection.',
    retry: 'Retry',
    dismiss: 'Dismiss',
    viewAllAlerts: 'View All Alerts',
    heroTitle: 'Find lost school items faster with photo matching and verified pickup codes',
    heroSubtitle:
      'Post lost or found items with photos, get automatic match suggestions, and confirm pickup at the school office with a 6-character code.',
    reportLost: 'Report Lost Item',
    reportFound: 'Report Found Item',
    kpiOpenLost: 'Open Lost Reports',
    kpiFoundAwaiting: 'Found Items Waiting',
    kpiReturned: 'Items Returned',
    kpiActiveMatches: 'Match Suggestions',
    allItems: 'All Items',
    lost: 'Lost',
    found: 'Found',
    returned: 'Returned',
    allCategories: 'All Categories',
    searchPlaceholder: 'Search item, color, brand, or place...',
    searchAria: 'Search campus lost and found items',
    loadingCatalog: 'Loading campus catalog...',
    inspect: 'View Details',
    matchSuffix: 'Match',
    languageLabel: 'Language',
    darkMode: 'Dark Mode',
    lightMode: 'Light Mode',
    highContrast: 'High Contrast',
    standardContrast: 'Standard Contrast',
    audioFeedback: 'Audio Feedback',
    commands: 'Commands',
    voiceNavigate: 'Voice Navigate',
    stopVoice: 'Stop Voice',
    voiceReady: 'Voice commands ready (Alt + V).',
    run: 'Run',
    myItemsHeading: 'My Items & Suggested Matches',
    myItemsSubheading: 'Track your posted items and review possible matches found across campus.',
    postNewItem: 'Post New Item',
    suggestedMatchesHeading: 'Suggested Matches',
    yourReportsHeading: 'Your Posted Items',
    claimsHeading: 'Pickup Claims & Verification Codes',
    claimsSubheading: 'Show your 6-character code at pickup, or enter the owner’s code to confirm return.',
    alertsHeading: 'Alerts & Email Preferences',
    alertsSubheading: 'View email alerts for new items, possible matches, pickup updates, and school notices.',
    footerBrand: 'CampusFind — School Lost & Found Portal',
    footerHours: 'Main Office Pickup Hours: Monday–Friday · Voice Shortcut: Alt + V',
    assistantLabel: 'Recovery Assistant',
    pickupSlots: {
      morning: 'Morning Homeroom',
      break: 'Mid-Morning Break',
      lunch_a: 'Lunch Period A',
      lunch_b: 'Lunch Period B',
      after_school: 'After School',
    },
    categories: {
      Electronics: 'Electronics',
      Apparel: 'Clothing & Apparel',
      'Bags & Books': 'Bags & Books',
      'Keys & IDs': 'Keys & IDs',
      'Bottles & Gear': 'Bottles & Gear',
      Other: 'Other',
    },
  },
  es: {
    skipToMain: 'Saltar al contenido principal',
    brandName: 'CampusFind',
    navBrowse: 'Explorar',
    navLocator: 'Mapa en Vivo',
    navMyItems: 'Mis Artículos',
    navClaims: 'Reclamos',
    navAlerts: 'Alertas',
    navAdmin: 'Administración',
    reportItem: 'Reportar Artículo',
    signIn: 'Iniciar Sesión',
    verifyEmail: 'Verificar Correo',
    signOut: 'Cerrar Sesión',
    postFoundItem: 'Publicar Artículo Encontrado',
    verificationRequired: 'Verificación Requerida',
    studentAccount: 'Cuenta de Estudiante',
    campusAdmin: 'Administrador Escolar',
    guestBanner: 'Explorando objetos perdidos y encontrados. Inicia sesión para publicar o solicitar una entrega.',
    offlineNotice:
      'Estás sin conexión o con red lenta. Mostrando datos guardados; las nuevas publicaciones requieren internet.',
    retry: 'Reintentar',
    dismiss: 'Cerrar',
    viewAllAlerts: 'Ver Todas las Alertas',
    heroTitle: 'Recupera objetos escolares perdidos con búsqueda visual y códigos de entrega',
    heroSubtitle:
      'Publica objetos perdidos o encontrados con fotos, recibe coincidencias automáticas y confirma la entrega en secretaría con un código de 6 caracteres.',
    reportLost: 'Reportar Perdido',
    reportFound: 'Reportar Encontrado',
    kpiOpenLost: 'Reportes Perdidos',
    kpiFoundAwaiting: 'Encontrados en Espera',
    kpiReturned: 'Artículos Devueltos',
    kpiActiveMatches: 'Coincidencias Activas',
    allItems: 'Todos',
    lost: 'Perdidos',
    found: 'Encontrados',
    returned: 'Devueltos',
    allCategories: 'Todas las Categorías',
    searchPlaceholder: 'Buscar nombre, color, marca o lugar...',
    searchAria: 'Buscar artículos perdidos y encontrados',
    loadingCatalog: 'Cargando catálogo escolar...',
    inspect: 'Ver Detalles',
    matchSuffix: 'Coincidencia',
    languageLabel: 'Idioma',
    darkMode: 'Modo Oscuro',
    lightMode: 'Modo Claro',
    highContrast: 'Alto Contraste',
    standardContrast: 'Contraste Estándar',
    audioFeedback: 'Audio',
    commands: 'Comandos',
    voiceNavigate: 'Voz',
    stopVoice: 'Detener Voz',
    voiceReady: 'Comandos de voz listos (Alt + V).',
    run: 'Ejecutar',
    myItemsHeading: 'Mis Artículos y Coincidencias',
    myItemsSubheading: 'Revisa tus reportes y las posibles coincidencias encontradas en la escuela.',
    postNewItem: 'Nuevo Reporte',
    suggestedMatchesHeading: 'Coincidencias Sugeridas',
    yourReportsHeading: 'Tus Artículos Publicados',
    claimsHeading: 'Entregas y Códigos de Verificación',
    claimsSubheading: 'Muestra tu código de 6 caracteres al recoger o ingrésalo para confirmar la devolución.',
    alertsHeading: 'Alertas y Preferencias de Correo',
    alertsSubheading: 'Consulta avisos por correo sobre artículos nuevos, coincidencias y comunicados escolares.',
    footerBrand: 'CampusFind — Portal Escolar de Objetos Perdidos',
    footerHours: 'Horario de Oficina: Lunes–Viernes · Atajo de Voz: Alt + V',
    assistantLabel: 'Asistente',
    pickupSlots: {
      morning: 'Primera Hora',
      break: 'Descanso de Mañana',
      lunch_a: 'Almuerzo Turno A',
      lunch_b: 'Almuerzo Turno B',
      after_school: 'Salida Escolar',
    },
    categories: {
      Electronics: 'Electrónica',
      Apparel: 'Ropa',
      'Bags & Books': 'Mochilas y Libros',
      'Keys & IDs': 'Llaves y Credenciales',
      'Bottles & Gear': 'Botellas y Equipo',
      Other: 'Otros',
    },
  },
  fr: {
    skipToMain: 'Aller au contenu principal',
    brandName: 'CampusFind',
    navBrowse: 'Parcourir',
    navLocator: 'Carte en Direct',
    navMyItems: 'Mes Objets',
    navClaims: 'Retraits',
    navAlerts: 'Alertes',
    navAdmin: 'Gestion',
    reportItem: 'Signaler un Objet',
    signIn: 'Connexion',
    verifyEmail: 'Vérifier l’E-mail',
    signOut: 'Déconnexion',
    postFoundItem: 'Publier un Objet Trouvé',
    verificationRequired: 'Vérification Requise',
    studentAccount: 'Compte Élève',
    campusAdmin: 'Administrateur Scolaire',
    guestBanner: 'Consultation des objets trouvés et perdus. Connectez-vous pour signaler ou réserver un retrait.',
    offlineNotice:
      'Vous êtes hors ligne ou sur une connexion lente. Affichage des données enregistrées ; l’envoi nécessite internet.',
    retry: 'Réessayer',
    dismiss: 'Fermer',
    viewAllAlerts: 'Voir Toutes les Alertes',
    heroTitle: 'Retrouvez les objets perdus grâce à l’analyse visuelle et aux codes de retrait',
    heroSubtitle:
      'Signalez des objets perdus ou trouvés avec photos, obtenez des correspondances automatiques et confirmez la remise au bureau avec un code à 6 caractères.',
    reportLost: 'Objet Perdu',
    reportFound: 'Objet Trouvé',
    kpiOpenLost: 'Signalements Perdus',
    kpiFoundAwaiting: 'Objets Trouvés',
    kpiReturned: 'Objets Rendus',
    kpiActiveMatches: 'Correspondances',
    allItems: 'Tous',
    lost: 'Perdus',
    found: 'Trouvés',
    returned: 'Rendus',
    allCategories: 'Toutes Catégories',
    searchPlaceholder: 'Rechercher objet, couleur, marque ou lieu...',
    searchAria: 'Rechercher dans les objets perdus et trouvés',
    loadingCatalog: 'Chargement du catalogue...',
    inspect: 'Voir Détails',
    matchSuffix: 'Score',
    languageLabel: 'Langue',
    darkMode: 'Mode Sombre',
    lightMode: 'Mode Clair',
    highContrast: 'Contraste Élevé',
    standardContrast: 'Contraste Standard',
    audioFeedback: 'Retour Audio',
    commands: 'Commandes',
    voiceNavigate: 'Navigation Vocale',
    stopVoice: 'Arrêter',
    voiceReady: 'Commandes vocales prêtes (Alt + V).',
    run: 'Valider',
    myItemsHeading: 'Mes Objets et Correspondances',
    myItemsSubheading: 'Suivez vos signalements et consultez les correspondances détectées sur le campus.',
    postNewItem: 'Nouveau Signalement',
    suggestedMatchesHeading: 'Correspondances Suggérées',
    yourReportsHeading: 'Vos Objets Publiés',
    claimsHeading: 'Retraits et Codes de Vérification',
    claimsSubheading: 'Présentez votre code à 6 caractères lors du retrait ou saisissez-le pour confirmer la remise.',
    alertsHeading: 'Alertes et Préférences E-mail',
    alertsSubheading: 'Consultez les notifications par e-mail et les annonces de l’établissement.',
    footerBrand: 'CampusFind — Portail des Objets Trouvés',
    footerHours: 'Horaires du Bureau : Lundi–Vendredi · Raccourci Vocal : Alt + V',
    assistantLabel: 'Assistant',
    pickupSlots: {
      morning: 'Accueil du Matin',
      break: 'Pause du Matin',
      lunch_a: 'Déjeuner Service A',
      lunch_b: 'Déjeuner Service B',
      after_school: 'Fin des Cours',
    },
    categories: {
      Electronics: 'Électronique',
      Apparel: 'Vêtements',
      'Bags & Books': 'Sacs et Livres',
      'Keys & IDs': 'Clés et Cartes',
      'Bottles & Gear': 'Gourdes et Matériel',
      Other: 'Autre',
    },
  },
  de: {
    skipToMain: 'Zum Hauptinhalt springen',
    brandName: 'CampusFind',
    navBrowse: 'Durchsuchen',
    navLocator: 'Live-Karte',
    navMyItems: 'Meine Einträge',
    navClaims: 'Abholungen',
    navAlerts: 'Mitteilungen',
    navAdmin: 'Verwaltung',
    reportItem: 'Gegenstand Melden',
    signIn: 'Anmelden',
    verifyEmail: 'E-Mail Bestätigen',
    signOut: 'Abmelden',
    postFoundItem: 'Fundstück Melden',
    verificationRequired: 'Bestätigung Erforderlich',
    studentAccount: 'Schülerkonto',
    campusAdmin: 'Schulverwaltung',
    guestBanner: 'Öffentlicher Fundkatalog. Melden Sie sich an, um Gegenstände zu melden oder abzuholen.',
    offlineNotice:
      'Keine Internetverbindung oder langsames Netz. Gespeicherte Einträge werden angezeigt.',
    retry: 'Erneut versuchen',
    dismiss: 'Ausblenden',
    viewAllAlerts: 'Alle Mitteilungen',
    heroTitle: 'Verlorene Schulsachen schneller finden mit Bildabgleich und Abholcode',
    heroSubtitle:
      'Melden Sie verlorene oder gefundene Gegenstände mit Fotos, erhalten Sie automatische Treffer und bestätigen Sie die Rückgabe per 6-stelligem Code.',
    reportLost: 'Verlust Melden',
    reportFound: 'Fund Melden',
    kpiOpenLost: 'Offene Verlustmeldungen',
    kpiFoundAwaiting: 'Bereite Fundstücke',
    kpiReturned: 'Zurückgegeben',
    kpiActiveMatches: 'Mögliche Treffer',
    allItems: 'Alle Einträge',
    lost: 'Verloren',
    found: 'Gefunden',
    returned: 'Zurückgegeben',
    allCategories: 'Alle Kategorien',
    searchPlaceholder: 'Titel, Farbe, Marke oder Ort suchen...',
    searchAria: 'Fundkatalog durchsuchen',
    loadingCatalog: 'Schulkatalog wird geladen...',
    inspect: 'Details ansehen',
    matchSuffix: 'Treffer',
    languageLabel: 'Sprache',
    darkMode: 'Dunkelmodus',
    lightMode: 'Hellmodus',
    highContrast: 'Hoher Kontrast',
    standardContrast: 'Standardkontrast',
    audioFeedback: 'Sprachausgabe',
    commands: 'Befehle',
    voiceNavigate: 'Sprachsteuerung',
    stopVoice: 'Stoppen',
    voiceReady: 'Sprachbefehle bereit (Alt + V).',
    run: 'Start',
    myItemsHeading: 'Meine Einträge & Treffer',
    myItemsSubheading: 'Verfolgen Sie Ihre Meldungen und prüfen Sie automatische Übereinstimmungen.',
    postNewItem: 'Neuer Eintrag',
    suggestedMatchesHeading: 'Vorgeschlagene Treffer',
    yourReportsHeading: 'Ihre Gemeldeten Gegenstände',
    claimsHeading: 'Abholungen & Bestätigungscodes',
    claimsSubheading: 'Zeigen Sie Ihren 6-stelligen Code bei der Abholung oder bestätigen Sie die Übergabe.',
    alertsHeading: 'Benachrichtigungen & E-Mail-Einstellungen',
    alertsSubheading: 'Übersicht über E-Mail-Benachrichtigungen, Treffer und Schulmitteilungen.',
    footerBrand: 'CampusFind — Schul-Fundbüro-Portal',
    footerHours: 'Bürozeiten: Montag–Freitag · Tastenkürzel Sprache: Alt + V',
    assistantLabel: 'Assistent',
    pickupSlots: {
      morning: 'Morgenbetreuung',
      break: 'Vormittagspause',
      lunch_a: 'Mittagspause A',
      lunch_b: 'Mittagspause B',
      after_school: 'Nach Unterrichtsende',
    },
    categories: {
      Electronics: 'Elektronik',
      Apparel: 'Kleidung',
      'Bags & Books': 'Taschen & Bücher',
      'Keys & IDs': 'Schlüssel & Ausweise',
      'Bottles & Gear': 'Flaschen & Sport',
      Other: 'Sonstiges',
    },
  },
  ar: {
    skipToMain: 'الانتقال إلى المحتوى الرئيسي',
    brandName: 'CampusFind',
    navBrowse: 'تصفح',
    navLocator: 'الخريطة المباشرة',
    navMyItems: 'مفقوداتي',
    navClaims: 'الاستلام',
    navAlerts: 'التنبيهات',
    navAdmin: 'الإدارة',
    reportItem: 'إبلاغ عن غرض',
    signIn: 'تسجيل الدخول',
    verifyEmail: 'تأكيد البريد',
    signOut: 'تسجيل الخروج',
    postFoundItem: 'نشر غرض معثور عليه',
    verificationRequired: 'مطلوب تأكيد البريد',
    studentAccount: 'حساب طالب',
    campusAdmin: 'إدارة المدرسة',
    guestBanner: 'تصفح سجل المفقودات والمعثورات بالمدرسة. سجل الدخول للإبلاغ أو حجز موعد استلام.',
    offlineNotice:
      'أنت غير متصل بالإنترنت أو الاتصال بطيء. يتم عرض العناصر المحفوظة حالياً.',
    retry: 'إعادة المحاولة',
    dismiss: 'إغلاق',
    viewAllAlerts: 'عرض كل التنبيهات',
    heroTitle: 'استعد مقتنياتك المدرسية المفقودة بسرعة عبر مطابقة الصور ورموز الاستلام',
    heroSubtitle:
      'أضف المفقودات أو المعثورات مع الصور، واحصل على مطابقات تلقائية، وأكّد التسليم في مكتب المدرسة برمز مكوّن من 6 أحرف.',
    reportLost: 'الإبلاغ عن مفقود',
    reportFound: 'الإبلاغ عن معثور عليه',
    kpiOpenLost: 'بلاغات الفقدان',
    kpiFoundAwaiting: 'معثورات بانتظار المالك',
    kpiReturned: 'أغراض مستردة',
    kpiActiveMatches: 'مطابقات مقترحة',
    allItems: 'جميع الأغراض',
    lost: 'مفقود',
    found: 'معثور عليه',
    returned: 'تم الاسترداد',
    allCategories: 'كل الفئات',
    searchPlaceholder: 'ابحث بالاسم أو اللون أو العلامة أو المكان...',
    searchAria: 'البحث في المفقودات والمعثورات',
    loadingCatalog: 'جارٍ تحميل السجل المدرسي...',
    inspect: 'عرض التفاصيل',
    matchSuffix: 'تطابق',
    languageLabel: 'اللغة',
    darkMode: 'الوضع الداكن',
    lightMode: 'الوضع الفاتح',
    highContrast: 'تباين عالٍ',
    standardContrast: 'تباين قياسي',
    audioFeedback: 'النطق الصوتي',
    commands: 'الأوامر',
    voiceNavigate: 'تنقل صوتي',
    stopVoice: 'إيقاف الصوت',
    voiceReady: 'الأوامر الصوتية جاهزة (Alt + V).',
    run: 'تنفيذ',
    myItemsHeading: 'مقتنياتي والمطابقات المقترحة',
    myItemsSubheading: 'تابع بلاغاتك وراجع المطابقات التلقائية المكتشفة في المدرسة.',
    postNewItem: 'إضافة بلاغ جديد',
    suggestedMatchesHeading: 'المطابقات المقترحة',
    yourReportsHeading: 'بلاغاتك المنشورة',
    claimsHeading: 'طلبات الاستلام ورموز التحقق',
    claimsSubheading: 'اعرض رمزك المكون من 6 أحرف عند الاستلام أو أدخل رمز المالك لتأكيد التسليم.',
    alertsHeading: 'التنبيهات وتفضيلات البريد',
    alertsSubheading: 'راجع إشعارات البريد الإلكتروني للمفقودات الجديدة والمطابقات وإعلانات المدرسة.',
    footerBrand: 'CampusFind — بوابة المفقودات والمعثورات المدرسية',
    footerHours: 'ساعات التسليم بالمكتب الرئيسي: الإثنين–الجمعة · اختصار الصوت: Alt + V',
    assistantLabel: 'المساعد الذكي',
    pickupSlots: {
      morning: 'الطابور الصباحي',
      break: 'الاستراحة الصباحية',
      lunch_a: 'فترة الغداء أ',
      lunch_b: 'فترة الغداء ب',
      after_school: 'بعد الدوام',
    },
    categories: {
      Electronics: 'إلكترونيات',
      Apparel: 'ملابس',
      'Bags & Books': 'حقائب وكتب',
      'Keys & IDs': 'مفاتيح وبطاقات',
      'Bottles & Gear': 'قوارير ومستلزمات',
      Other: 'أخرى',
    },
  },
};

function detectInitialLocale(): SupportedLocale {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem('campusfind_locale') as SupportedLocale | null;
    if (saved && TRANSLATIONS[saved]) return saved;
  } catch {
    // Ignore storage errors
  }
  const navLang = (typeof navigator !== 'undefined' ? navigator.language : 'en').toLowerCase();
  const base = navLang.split('-')[0] as SupportedLocale;
  return TRANSLATIONS[base] ? base : 'en';
}

interface LocalizationContextValue {
  locale: SupportedLocale;
  intlLocale: string;
  dir: 'ltr' | 'rtl';
  setLocale: (next: SupportedLocale) => void;
  t: TranslationBundle;
  formatNumber: (n: number) => string;
  formatPercent: (pct: number) => string;
  formatDateISO: (isoDate: string) => string;
  formatDateTime: (ts: unknown) => string;
  formatShortDate: (date: Date) => string;
  formatDayNumber: (date: Date) => string;
  formatPickupSlotLabel: (slotValue: string) => string;
  getPickupSlotOptions: () => Array<{ value: string; label: string }>;
  translateCategory: (cat: ItemCategory) => string;
}

const LocalizationContext = createContext<LocalizationContextValue | null>(null);

export const LocalizationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<SupportedLocale>(detectInitialLocale);

  const meta = useMemo(
    () => SUPPORTED_LOCALES.find((l) => l.code === locale) || SUPPORTED_LOCALES[0],
    [locale]
  );

  useEffect(() => {
    document.documentElement.lang = meta.code;
    document.documentElement.dir = meta.dir;
    try {
      window.localStorage.setItem('campusfind_locale', meta.code);
    } catch {
      // Ignore storage errors
    }
  }, [meta]);

  const value = useMemo<LocalizationContextValue>(() => {
    const intlLocale = meta.intlLocale;
    const bundle = TRANSLATIONS[locale];
    const numFmt = new Intl.NumberFormat(intlLocale);
    const pctFmt = new Intl.NumberFormat(intlLocale, {
      style: 'percent',
      maximumFractionDigits: 0,
    });
    const dateFmt = new Intl.DateTimeFormat(intlLocale, { dateStyle: 'medium' });
    const shortDateFmt = new Intl.DateTimeFormat(intlLocale, {
      month: 'short',
      day: 'numeric',
    });
    const dayNumFmt = new Intl.DateTimeFormat(intlLocale, { day: 'numeric' });
    const dateTimeFmt = new Intl.DateTimeFormat(intlLocale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    const timeOnlyFmt = new Intl.DateTimeFormat(intlLocale, {
      hour: 'numeric',
      minute: '2-digit',
    });

    const formatTimeRange = (def: (typeof PICKUP_SLOT_DEFINITIONS)[number]) => {
      const start = new Date(2026, 0, 1, def.startHour, def.startMinute);
      const end = new Date(2026, 0, 1, def.endHour, def.endMinute);
      const periodName = bundle.pickupSlots[def.id] || def.legacyLabel;
      return `${periodName} (${timeOnlyFmt.format(start)} – ${timeOnlyFmt.format(end)})`;
    };

    return {
      locale,
      intlLocale,
      dir: meta.dir,
      setLocale: setLocaleState,
      t: bundle,
      formatNumber: (n: number) => numFmt.format(n),
      formatPercent: (pct: number) => pctFmt.format(Math.max(0, pct) / 100),
      formatDateISO: (isoDate: string) => {
        if (!isoDate) return '';
        const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!match) return isoDate;
        const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
        return Number.isNaN(d.getTime()) ? isoDate : dateFmt.format(d);
      },
      formatDateTime: (ts: unknown) => {
        if (!ts) return '';
        if (typeof ts === 'string') {
          const parsed = new Date(ts);
          return Number.isNaN(parsed.getTime()) ? ts : dateTimeFmt.format(parsed);
        }
        if (typeof ts === 'object' && ts !== null && 'toDate' in ts) {
          const d = (ts as { toDate: () => Date }).toDate();
          return dateTimeFmt.format(d);
        }
        return '';
      },
      formatShortDate: (date: Date) => shortDateFmt.format(date),
      formatDayNumber: (date: Date) => dayNumFmt.format(date),
      formatPickupSlotLabel: (slotValue: string) => {
        const found = PICKUP_SLOT_DEFINITIONS.find(
          (s) => s.legacyLabel === slotValue || s.id === slotValue
        );
        return found ? formatTimeRange(found) : slotValue;
      },
      getPickupSlotOptions: () =>
        PICKUP_SLOT_DEFINITIONS.map((def) => ({
          value: def.legacyLabel,
          label: formatTimeRange(def),
        })),
      translateCategory: (cat: ItemCategory) => bundle.categories[cat] || cat,
    };
  }, [locale, meta]);

  return <LocalizationContext.Provider value={value}>{children}</LocalizationContext.Provider>;
};

export function useLocalization(): LocalizationContextValue {
  const ctx = useContext(LocalizationContext);
  if (!ctx) {
    throw new Error('useLocalization must be used within a LocalizationProvider');
  }
  return ctx;
}
