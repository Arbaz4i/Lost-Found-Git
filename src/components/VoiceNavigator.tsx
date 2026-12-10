import React, { useEffect, useRef, useState } from 'react';
import { Contrast, HelpCircle, Mic, MicOff, Moon, Sun, Volume2, VolumeX } from 'lucide-react';
import { AppView, ItemCategory, ITEM_CATEGORIES } from '../types';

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
  const [listening, setListening] = useState(false);
  const [speakBack, setSpeakBack] = useState(true);
  const [transcript, setTranscript] = useState('');
  const [feedback, setFeedback] = useState('Voice commands ready (Alt + V).');
  const [showHelp, setShowHelp] = useState(false);
  const [manualCommand, setManualCommand] = useState('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const toggleListeningRef = useRef<() => void>(() => {});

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
      utterance.rate = 1.02;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Ignore speech synthesis failures
    }
  };

  const executeVoiceCommand = (raw: string) => {
    const cmd = raw.trim().toLowerCase();
    if (!cmd) return;

    if (cmd.includes('stop listening') || cmd === 'stop voice') {
      recognitionRef.current?.stop();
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
        speak('Admin dashboard is restricted to administrator accounts.');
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
      speak('Opened notifications and campus announcements.');
      return;
    }

    if (cmd.includes('my item') || cmd.includes('match')) {
      onNavigate('my-items');
      speak('Opened your posted items and smart matches.');
      return;
    }

    if (cmd.includes('browse') || cmd.includes('home') || cmd.includes('catalog')) {
      onNavigate('browse');
      speak('Opened campus lost and found catalog.');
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

    speak(`Command not recognized: "${raw}". Say "help" or open the commands guide.`);
  };

  const toggleListening = () => {
    if (!speechSupported) {
      setFeedback('Microphone speech recognition is not supported in this browser; use the command box.');
      return;
    }

    if (listening) {
      recognitionRef.current?.stop();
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

    const recognition = new SpeechCtor();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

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
      setFeedback(`Microphone notice: ${e.error}. You can also type commands directly.`);
    };

    recognition.onend = () => {
      setListening(false);
    };

    recognitionRef.current = recognition;
    recognition.start();
    setListening(true);
    setFeedback('Listening for voice command...');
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
      recognitionRef.current?.stop();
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
      aria-label="Accessibility, Theme, and Voice Navigation Bar"
      className="liquid-glass rounded-2xl px-4 py-3 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={toggleListening}
            aria-pressed={listening}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 ${
              listening
                ? 'bg-red-600 text-white hover:bg-red-500'
                : 'bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-500'
            }`}
          >
            {listening ? (
              <MicOff className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Mic className="w-4 h-4" aria-hidden="true" />
            )}
            {listening ? 'Stop Voice' : 'Voice Navigate'}
          </button>

          <form onSubmit={handleManualSubmit} className="flex items-center gap-1.5">
            <input
              type="text"
              value={manualCommand}
              onChange={(e) => setManualCommand(e.target.value)}
              placeholder='Try "search backpack" or "open claims"'
              aria-label="Run voice or text navigation command"
              className="w-52 sm:w-64 px-3 py-1.5 text-xs bg-white/80 dark:bg-slate-950/60 text-slate-900 dark:text-slate-100 border border-slate-300/80 dark:border-white/15 rounded-xl focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white/70 dark:bg-white/10 border border-slate-200/80 dark:border-white/10 rounded-xl hover:bg-white dark:hover:bg-white/15 whitespace-nowrap shrink-0"
            >
              Run
            </button>
          </form>

          <span className="text-xs text-slate-600 dark:text-slate-300 truncate max-w-md" role="status" aria-live="polite">
            {transcript ? `"${transcript}" — ` : ''}
            {feedback}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-pressed={darkMode}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white/70 dark:bg-white/10 border border-slate-200/80 dark:border-white/10 rounded-xl hover:bg-white dark:hover:bg-white/15 whitespace-nowrap"
          >
            {darkMode ? (
              <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-slate-700" aria-hidden="true" />
            )}
            {darkMode ? 'Light Mode' : 'Dark Mode'}
          </button>

          <button
            type="button"
            onClick={() => setSpeakBack((s) => !s)}
            aria-pressed={speakBack}
            title="Toggle spoken voice confirmations"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white/70 dark:bg-white/10 border border-slate-200/80 dark:border-white/10 rounded-xl hover:bg-white dark:hover:bg-white/15 whitespace-nowrap"
          >
            {speakBack ? (
              <Volume2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            )}
            Audio Feedback
          </button>

          <button
            type="button"
            onClick={onToggleHighContrast}
            aria-pressed={highContrast}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white/70 dark:bg-white/10 border border-slate-200/80 dark:border-white/10 rounded-xl hover:bg-white dark:hover:bg-white/15 whitespace-nowrap"
          >
            <Contrast className="w-3.5 h-3.5" aria-hidden="true" />
            {highContrast ? 'Standard Contrast' : 'High Contrast'}
          </button>

          <button
            type="button"
            onClick={() => setShowHelp((h) => !h)}
            aria-expanded={showHelp}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
          >
            <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            Commands
          </button>
        </div>
      </div>

      {showHelp && (
        <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 text-xs text-slate-600 dark:text-slate-300 grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <span className="font-semibold text-slate-800 dark:text-slate-100 block">Navigation</span>
            "Go to browse", "Show my matches", "Open claims", "Open alerts", "Open admin"
          </div>
          <div>
            <span className="font-semibold text-slate-800 dark:text-slate-100 block">Search &amp; Filters</span>
            "Search water bottle", "Show lost", "Show found", "Filter electronics", "Clear filters"
          </div>
          <div>
            <span className="font-semibold text-slate-800 dark:text-slate-100 block">Actions &amp; Accessibility</span>
            "Report lost item", "Report found item", "Dark mode", "Read summary", "Toggle high contrast"
          </div>
        </div>
      )}
    </section>
  );
};
