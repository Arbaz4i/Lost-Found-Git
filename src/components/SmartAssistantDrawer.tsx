import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  FilePlus2,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  AssistantAction,
  AssistantContextSnapshot,
  AssistantDraftReport,
  AssistantMessage,
} from '../types';
import {
  askRecoveryAssistant,
  getContextQuickPrompts,
} from '../services/assistantService';
import { useAccessibleModal } from '../hooks/useAccessibleModal';
import { useLocalization } from '../i18n/localization';

interface SmartAssistantDrawerProps {
  context: AssistantContextSnapshot;
  isOnline: boolean;
  onClose: () => void;
  onExecuteAction: (action: AssistantAction) => void;
  onApplyDraft: (draft: AssistantDraftReport) => void;
}

export const SmartAssistantDrawer: React.FC<SmartAssistantDrawerProps> = ({
  context,
  isOnline,
  onClose,
  onExecuteAction,
  onApplyDraft,
}) => {
  const { formatNumber } = useLocalization();
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  useAccessibleModal(drawerRef, onClose);

  const quickPrompts = useMemo(() => getContextQuickPrompts(context), [context]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading]);

  const roleSummary =
    context.user.role === 'admin'
      ? 'Campus Admin'
      : context.user.signedIn
        ? context.user.emailVerified
          ? 'Verified Student'
          : 'Unverified Account'
        : 'Guest Visitor';

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;

    if (!isOnline) {
      setErrorMsg('You are offline. Reconnect to ask the Smart Recovery Assistant.');
      return;
    }

    setErrorMsg(null);
    const userMessage: AssistantMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: Date.now(),
    };

    const nextHistory = [...messages, userMessage];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const response = await askRecoveryAssistant({
        message: trimmed,
        history: nextHistory,
        context,
      });

      const assistantMessage: AssistantMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: response.reply,
        reasoningSummary: response.reasoningSummary,
        actions: response.recommendedActions,
        draftPost: response.draftPost,
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, assistantMessage]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to reach the recovery assistant right now.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendPrompt(input);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-md flex justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="smart-assistant-title"
        className="liquid-glass w-full max-w-lg h-full flex flex-col border-s border-slate-200/80 dark:border-white/15 bg-white/95 dark:bg-slate-950/95 shadow-2xl"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-white/15 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-700 dark:text-blue-300 shrink-0" aria-hidden="true" />
              <h2
                id="smart-assistant-title"
                className="text-base font-bold text-slate-900 dark:text-white tracking-tight"
              >
                CampusFind Recovery Assistant
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              {roleSummary}
              <span aria-hidden="true" className="mx-1.5">·</span>
              <span>{formatNumber(context.catalogSummary.totalItems)} items</span>
              <span aria-hidden="true" className="mx-1.5">·</span>
              <span>{formatNumber(context.suggestedMatches.length)} matches</span>
              <span aria-hidden="true" className="mx-1.5">·</span>
              <span>{formatNumber(context.pendingClaims.length)} pending pickups</span>
              {context.user.signedIn && (
                <>
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  <span>{formatNumber(context.beacons.length)} devices</span>
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setErrorMsg(null);
                }}
                aria-label="Clear assistant conversation"
                className="min-h-[2.75rem] min-w-[2.75rem] sm:min-h-[2.25rem] sm:min-w-[2.25rem] inline-flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/10"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Recovery Assistant"
              className="min-h-[2.75rem] min-w-[2.75rem] sm:min-h-[2.25rem] sm:min-w-[2.25rem] inline-flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/10"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Conversation Area */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {messages.length === 0 ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50/90 dark:bg-white/5 p-4 space-y-2">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Context-aware lost &amp; found guidance
                </p>
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  Describe something you lost or found, ask about your active matches or pickup codes, or let me draft a report from a quick sentence. Decisions adapt automatically to your account status and live campus items.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Suggested for your current context
                </p>
                <div className="flex flex-col gap-2">
                  {quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={loading || !isOnline}
                      onClick={() => sendPrompt(prompt)}
                      className="min-h-[2.75rem] text-start px-3.5 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-white/5 border border-slate-200 dark:border-white/15 rounded-xl hover:border-blue-600 dark:hover:border-blue-400 transition-colors flex items-center justify-between gap-2 disabled:opacity-50"
                    >
                      <span className="wrap-anywhere">{prompt}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300 shrink-0 rtl:rotate-180" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col gap-2 ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed wrap-anywhere ${
                      msg.role === 'user'
                        ? 'bg-blue-700 text-white'
                        : 'bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-white/15'
                    }`}
                  >
                    <p className="whitespace-pre-line">{msg.content}</p>
                    {msg.role === 'assistant' && msg.reasoningSummary && (
                      <p className="mt-2 pt-2 border-t border-slate-200/80 dark:border-white/15 text-xs text-slate-600 dark:text-slate-300">
                        Decision basis: {msg.reasoningSummary}
                      </p>
                    )}
                  </div>

                  {/* Executable Recommendations */}
                  {msg.role === 'assistant' && msg.actions && msg.actions.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 max-w-[92%]">
                      {msg.actions.map((action, idx) => (
                        <button
                          key={`${msg.id}_act_${idx}`}
                          type="button"
                          onClick={() => onExecuteAction(action)}
                          className="min-h-[2.75rem] sm:min-h-[2.25rem] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 dark:text-blue-200 bg-blue-500/10 dark:bg-blue-500/20 border border-blue-600/30 dark:border-blue-400/30 rounded-xl hover:bg-blue-500/20 transition-colors"
                        >
                          <span>{action.label}</span>
                          <ArrowRight className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Pre-filled Report Draft Card */}
                  {msg.role === 'assistant' && msg.draftPost && (
                    <div className="w-full max-w-[92%] rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <span className="font-semibold text-slate-900 dark:text-slate-100 capitalize">
                          Draft {msg.draftPost.type} Report
                        </span>
                        {msg.draftPost.category && <span>{msg.draftPost.category}</span>}
                      </div>
                      {msg.draftPost.title && (
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 wrap-anywhere">
                          {msg.draftPost.title}
                        </p>
                      )}
                      <p className="text-xs text-slate-700 dark:text-slate-300 wrap-anywhere">
                        {[msg.draftPost.color, msg.draftPost.brand, msg.draftPost.location]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {msg.draftPost.description && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 wrap-anywhere">
                          {msg.draftPost.description}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => onApplyDraft(msg.draftPost!)}
                        className="min-h-[2.75rem] sm:min-h-[2.25rem] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-xl hover:bg-blue-600 transition-colors"
                      >
                        <FilePlus2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {context.user.emailVerified
                            ? 'Open Pre-Filled Report'
                            : 'Sign In to Post Draft'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              ))}

              {loading && (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 px-4 py-3 text-xs text-slate-700 dark:text-slate-200 max-w-[85%]"
                >
                  Analyzing your campus context and catalog items...
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              aria-live="assertive"
              className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-900 dark:text-red-200 wrap-anywhere"
            >
              {errorMsg}
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        {/* Input Form */}
        <form
          onSubmit={handleSubmit}
          className="px-5 py-3.5 border-t border-slate-200/80 dark:border-white/15 flex items-center gap-2"
        >
          <label htmlFor="assistant-prompt-input" className="sr-only">
            Ask the CampusFind Recovery Assistant
          </label>
          <input
            id="assistant-prompt-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={loading}
            placeholder="Describe a lost/found item or ask next steps..."
            className="flex-1 min-w-0 min-h-[2.75rem] px-3.5 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 border border-slate-300 dark:border-white/20 rounded-xl focus:outline-none focus:border-blue-600"
          />
          <button
            type="submit"
            disabled={loading || !input.trim() || !isOnline}
            aria-label="Send message to assistant"
            className="min-h-[2.75rem] min-w-[2.75rem] px-3.5 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-white bg-blue-700 rounded-xl hover:bg-blue-600 disabled:opacity-50 transition-colors shrink-0"
          >
            <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </form>
      </div>
    </div>
  );
};
