import React, { useEffect, useRef, useState } from 'react';
import { Contrast, Globe, HelpCircle, Mic, MicOff, Moon, Sun, Volume2, VolumeX } from 'lucide-react';
import { AppView, ItemCategory, ITEM_CATEGORIES } from '../types';
import { SUPPORTED_LOCALES, SupportedLocale, useLocalization } from '../i18n/localization';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface VoiceNavigatorProps {
  isAdmin: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  highContrast: boolean;
  onToggleHighContrast: () => void;
  onNavigate: (view: AppView) => void;
  onOpenReport: (type: 'lost' | 'found') => void;
  onOpenAuth: () => void;
  onSetSearch: (q: string) => void;
  onSetTypeFilter: (t: 'all' | 'lost' | 'found' | 'returned') => void;
  onSetCategoryFilter: (cat: 'all' | ItemCategory) => void;
  onReadSummary: () => string;
}

export const VoiceNavigator: React.FC<VoiceNavigatorProps> = ({
  isAdmin,
  darkMode,
  onToggleDarkMode,
  highContrast,
  onToggleHighContrast,
  onNavigate,
  onOpenReport,
  onOpenAuth,
  onSetSearch,
  onSetTypeFilter,
  onSetCategoryFilter,
  onReadSummary,
}) => {
  const { locale, intlLocale, setLocale, t } = useLocalization();
  const [listening, setListening] = useState(false);
  const [speakBack, setSpeakBack] = useState(true);
  const [transcript, setTranscript] = useState('');
  const [feedback, setFeedback] = useState(t.voiceReady);
  const [showHelp, setShowHelp] = useState(false);
  const [manualCommand, setManualCommand] = useState('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const toggleListeningRef = useRef<() => void>(() => {});

  useEffect(() => {
    setFeedback(t.voiceReady);
  }, [t.voiceReady]);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
        (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
          .webkitSpeechRecognition
    );

  const speak = (text: string) => {
    setFeedback(text);
    if (!speakBack || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = intlLocale;
      utterance.rate = 1.0;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Ignore speech synthesis failures on restricted devices
    }
  };

  const executeVoiceCommand = (raw: string) => {
    const cmd = raw.trim().toLowerCase();
    if (!cmd) return;

    if (cmd.includes('stop listening') || cmd === 'stop voice' || cmd === 'stop') {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors
      }
      setListening(false);
      speak('Voice navigation stopped.');
      return;
    }

    if (cmd.includes('help') || cmd.includes('commands')) {
      setShowHelp(true);
      speak('Showing available voice commands.');
      return;
    }

    if (cmd.includes('sign in') || cmd.includes('log in') || cmd.includes('login')) {
      onOpenAuth();
      speak('Opened sign in dialog.');
      return;
    }

    if (cmd.includes('dark mode') || cmd.includes('light mode') || cmd.includes('theme')) {
      onToggleDarkMode();
      speak(`Switched to ${darkMode ? 'light' : 'dark'} mode.`);
      return;
    }

    if (cmd.includes('report lost') || cmd.includes('post lost')) {
      onOpenReport('lost');
      speak('Opened report lost item form.');
      return;
    }

    if (cmd.includes('report found') || cmd.includes('post found')) {
      onOpenReport('found');
      speak('Opened report found item form.');
      return;
    }

    if (cmd.includes('admin') || cmd.includes('dashboard') || cmd.includes('analytics')) {
      if (isAdmin) {
        onNavigate('admin');
        speak('Opened admin analytics dashboard.');
      } else {
        speak('Admin dashboard is only available for school administrators.');
      }
      return;
    }

    if (cmd.includes('claim') || cmd.includes('pickup')) {
      onNavigate('claims');
      speak('Opened pickup claims and verification codes.');
      return;
    }

    if (cmd.includes('alert') || cmd.includes('notification') || cmd.includes('announcement')) {
      onNavigate('alerts');
      speak('Opened notifications and school notices.');
      return;
    }

    if (cmd.includes('my item') || cmd.includes('match')) {
      onNavigate('my-items');
      speak('Opened your posted items and suggested matches.');
      return;
    }

    if (
      cmd.includes('live map') ||
      cmd.includes('find my device') ||
      cmd.includes('locator') ||
      cmd.includes('track')
    ) {
      onNavigate('locator');
      speak('Opened Find My Device and live campus map.');
      return;
    }

    if (cmd.includes('browse') || cmd.includes('home') || cmd.includes('catalog')) {
      onNavigate('browse');
      speak('Opened lost and found catalog.');
      return;
    }

    if (cmd.includes('show returned') || cmd.includes('filter returned')) {
      onNavigate('browse');
      onSetTypeFilter('returned');
      speak('Filtered catalog to returned items.');
      return;
    }

    if (cmd.includes('show lost') || cmd.includes('filter lost')) {
      onNavigate('browse');
      onSetTypeFilter('lost');
      speak('Filtered catalog to lost items.');
      return;
    }

    if (cmd.includes('show found') || cmd.includes('filter found')) {
      onNavigate('browse');
      onSetTypeFilter('found');
      speak('Filtered catalog to found items.');
      return;
    }

    if (cmd.includes('clear filter') || cmd.includes('reset filter')) {
      onSetSearch('');
      onSetTypeFilter('all');
      onSetCategoryFilter('all');
      speak('Cleared all search and category filters.');
      return;
    }

    if (cmd.includes('high contrast') || cmd.includes('contrast')) {
      onToggleHighContrast();
      speak(`${highContrast ? 'Disabled' : 'Enabled'} high contrast display mode.`);
      return;
    }

    if (cmd.includes('summary') || cmd.includes('read page') || cmd.includes('status')) {
      const summary = onReadSummary();
      speak(summary);
      return;
    }

    for (const cat of ITEM_CATEGORIES) {
      const keyword = cat.toLowerCase().split(' ')[0];
      if (cmd.includes(keyword)) {
        onNavigate('browse');
        onSetCategoryFilter(cat);
        speak(`Filtered items by ${cat}.`);
        return;
      }
    }

    const searchMatch = cmd.match(/^(?:search|find|look for)\s+(.+)$/);
    if (searchMatch && searchMatch[1]) {
      const term = searchMatch[1].trim();
      onNavigate('browse');
      onSetSearch(term);
      speak(`Searching campus items for ${term}.`);
      return;
    }

    speak(`Command not recognized: "${raw}". Open Commands for examples.`);
  };

  const toggleListening = () => {
    if (!speechSupported) {
      setFeedback('Voice microphone is not supported in this browser. Type a command in the box instead.');
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setFeedback('Speech recognition requires an internet connection. Type a command in the box instead.');
      return;
    }

    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
      setListening(false);
      setFeedback('Voice navigation paused.');
      return;
    }

    const SpeechCtor =
      (window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionLike;
        webkitSpeechRecognition?: new () => SpeechRecognitionLike;
      }).SpeechRecognition ||
      (window as unknown as {
        webkitSpeechRecognition?: new () => SpeechRecognitionLike;
      }).webkitSpeechRecognition;

    if (!SpeechCtor) return;

    try {
      const recognition = new SpeechCtor();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = intlLocale;

      recognition.onresult = (event) => {
        const lastIdx = event.results.length - 1;
        const result = event.results[lastIdx];
        const text = result[0].transcript;
        setTranscript(text);
        if (result.isFinal) {
          executeVoiceCommand(text);
        }
      };

      recognition.onerror = (e) => {
        setListening(false);
        const msg =
          e.error === 'not-allowed'
            ? 'Microphone permission was blocked. Allow microphone access or type commands directly.'
            : e.error === 'network'
              ? 'Voice recognition could not reach the speech service. Type commands directly.'
              : e.error === 'no-speech'
                ? 'No speech was detected. Try speaking again or type a command.'
                : `Voice notice (${e.error}). You can type commands directly.`;
        setFeedback(msg);
      };

      recognition.onend = () => {
        setListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
      setFeedback('Listening for voice command...');
    } catch {
      setListening(false);
      setFeedback('Could not start voice recognition on this device. Use the command box instead.');
    }
  };

  toggleListeningRef.current = toggleListening;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        toggleListeningRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
    };
  }, []);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCommand.trim()) return;
    setTranscript(manualCommand);
    executeVoiceCommand(manualCommand);
    setManualCommand('');
  };

  return (
    <section
      aria-label="Accessibility, Language, Theme, and Voice Navigation Bar"
      className="liquid-glass rounded-2xl px-4 py-3 space-y-3"
    >
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={toggleListening}
            aria-pressed={listening}
            className={`min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium rounded-xl transition-colors shrink-0 ${
              listening
                ? 'bg-red-700 text-white hover:bg-red-600'
                : 'bg-slate-900 dark:bg-blue-700 text-white hover:bg-slate-800 dark:hover:bg-blue-600'
            }`}
          >
            {listening ? (
              <MicOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <Mic className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{listening ? t.stopVoice : t.voiceNavigate}</span>
          </button>

          <form
            onSubmit={handleManualSubmit}
            className="flex items-center gap-1.5 w-full sm:w-auto sm:min-w-[16rem] flex-1 sm:flex-initial"
          >
            <input
              type="text"
              value={manualCommand}
              onChange={(e) => setManualCommand(e.target.value)}
              placeholder='Try "search backpack" or "open claims"'
              aria-label="Run voice or text navigation command"
              className="w-full sm:w-56 min-w-0 min-h-[2.75rem] sm:min-h-[2.5rem] px-3 py-1.5 text-xs bg-white/95 dark:bg-slate-950/80 text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-300 border border-slate-300 dark:border-white/25 rounded-xl focus:outline-none focus:border-blue-600"
            />
            <button
              type="submit"
              className="min-h-[2.75rem] sm:min-h-[2.5rem] px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white/90 dark:bg-white/10 border border-slate-300 dark:border-white/20 rounded-xl hover:bg-white dark:hover:bg-white/15 shrink-0"
            >
              {t.run}
            </button>
          </form>

          <span
            className="text-xs text-slate-700 dark:text-slate-200 min-w-0 wrap-anywhere"
            role="status"
            aria-live="polite"
          >
            {transcript ? `"${transcript}" — ` : ''}
            {feedback}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center gap-1.5 min-h-[2.75rem] sm:min-h-[2.5rem] px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white/90 dark:bg-white/10 border border-slate-300 dark:border-white/20 rounded-xl">
            <Globe className="w-3.5 h-3.5 text-slate-700 dark:text-slate-200 shrink-0" aria-hidden="true" />
            <label htmlFor="portal-language-select" className="sr-only">
              {t.languageLabel}
            </label>
            <select
              id="portal-language-select"
              aria-label={t.languageLabel}
              value={locale}
              onChange={(e) => setLocale(e.target.value as SupportedLocale)}
              className="bg-transparent text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none cursor-pointer"
            >
              {SUPPORTED_LOCALES.map((opt) => (
                <option key={opt.code} value={opt.code} className="dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-pressed={darkMode}
            className="min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white/90 dark:bg-white/10 border border-slate-300 dark:border-white/20 rounded-xl hover:bg-white dark:hover:bg-white/15"
          >
            {darkMode ? (
              <Sun className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-slate-700 shrink-0" aria-hidden="true" />
            )}
            <span>{darkMode ? t.lightMode : t.darkMode}</span>
          </button>

          <button
            type="button"
            onClick={() => setSpeakBack((s) => !s)}
            aria-pressed={speakBack}
            title="Toggle spoken voice confirmations"
            className="min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white/90 dark:bg-white/10 border border-slate-300 dark:border-white/20 rounded-xl hover:bg-white dark:hover:bg-white/15"
          >
            {speakBack ? (
              <Volume2 className="w-3.5 h-3.5 text-blue-700 dark:text-blue-300 shrink-0" aria-hidden="true" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 shrink-0" aria-hidden="true" />
            )}
            <span>{t.audioFeedback}</span>
          </button>

          <button
            type="button"
            onClick={onToggleHighContrast}
            aria-pressed={highContrast}
            className="min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white/90 dark:bg-white/10 border border-slate-300 dark:border-white/20 rounded-xl hover:bg-white dark:hover:bg-white/15"
          >
            <Contrast className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{highContrast ? t.standardContrast : t.highContrast}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowHelp((h) => !h)}
            aria-expanded={showHelp}
            aria-controls="voice-commands-help"
            className="min-h-[2.75rem] sm:min-h-[2.5rem] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white"
          >
            <HelpCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t.commands}</span>
          </button>
        </div>
      </div>

      {showHelp && (
        <div
          id="voice-commands-help"
          className="pt-2 border-t border-slate-200/80 dark:border-white/15 text-xs text-slate-700 dark:text-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3"
        >
          <div>
            <span className="font-semibold text-slate-900 dark:text-slate-100 block">Navigation</span>
            "Go to browse", "Open live map", "Show my matches", "Open claims", "Open alerts", "Open admin"
          </div>
          <div>
            <span className="font-semibold text-slate-900 dark:text-slate-100 block">Search &amp; Filters</span>
            "Search water bottle", "Show lost", "Show found", "Show returned", "Filter electronics", "Clear filters"
          </div>
          <div>
            <span className="font-semibold text-slate-900 dark:text-slate-100 block">Actions &amp; Accessibility</span>
            "Report lost item", "Report found item", "Dark mode", "Read summary", "Toggle high contrast"
          </div>
        </div>
      )}
    </section>
  );
};
