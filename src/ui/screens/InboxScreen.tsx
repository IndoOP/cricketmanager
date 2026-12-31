import React from 'react';
import { Mail, MessageSquare, CheckCircle2 } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';

export const InboxScreen: React.FC = () => {
  const { game, markInboxRead, answerPressConference, answerPlayerConversation, switchUserClub } = useGameStore();
  if (!game) return null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-white">Club Inbox & Media</h2>
        <span className="text-xs text-slate-400">{game.inbox.filter((m) => !m.isRead).length} unread messages</span>
      </div>

      <div className="space-y-3">
        {game.inbox.map((msg) => (
          <div
            key={msg.id}
            onClick={() => !msg.isRead && markInboxRead(msg.id)}
            className={`rounded-xl border p-4 transition ${
              msg.isRead
                ? 'border-slate-800 bg-slate-900/60'
                : 'border-emerald-500/40 bg-slate-900 shadow-md shadow-emerald-500/5'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <Mail className={`h-4 w-4 shrink-0 ${msg.isRead ? 'text-slate-500' : 'text-emerald-400'}`} />
                <span className="shrink-0 rounded bg-slate-800 px-2 py-0.5 text-xs lg:text-[10px] font-bold uppercase text-slate-300">
                  {msg.category}
                </span>
                <h3 className="min-w-0 truncate text-sm font-bold text-white">{msg.title}</h3>
              </div>
              <span className="text-xs text-slate-500">
                S{msg.seasonNumber} • Day {msg.day}
              </span>
            </div>
            <details className="mt-2 lg:hidden">
              <summary className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 cursor-pointer text-xs font-semibold text-sky-300">Read message</summary>
              <p className="mt-2 text-sm text-slate-300">{msg.body}</p>
            </details>
            <p className="mt-2 hidden text-sm text-slate-300 lg:block">{msg.body}</p>

            {msg.pressOptions && (
              <div className="mt-3 space-y-2 border-t border-slate-800 pt-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-400">
                  <MessageSquare className="h-3.5 w-3.5" /> Press Conference Response
                </div>
                <div className="grid gap-2 lg:grid-cols-3">
                  {msg.pressOptions.map((opt) => {
                    const selected = msg.selectedPressOptionId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        disabled={Boolean(msg.selectedPressOptionId)}
                        onClick={(e) => {
                          e.stopPropagation();
                          answerPressConference(msg.id, opt.id);
                        }}
                        className={`min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded-lg border p-2.5 text-xs transition ${
                          selected
                            ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                            : msg.selectedPressOptionId
                            ? 'border-slate-800 bg-slate-950/40 text-slate-500'
                            : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-sky-400'
                        }`}
                      >
                        <div className="flex items-center gap-1 font-medium">
                          {selected && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                          {opt.label}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {msg.conversationOptions && (
              <div className="mt-3 space-y-2 border-t border-slate-800 pt-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400">
                  <MessageSquare className="h-3.5 w-3.5" /> Player Conversation
                </div>
                <div className="grid gap-2 lg:grid-cols-3">
                  {msg.conversationOptions.map((opt) => {
                    const selected = msg.selectedConversationOptionId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        disabled={Boolean(msg.selectedConversationOptionId)}
                        onClick={(e) => {
                          e.stopPropagation();
                          answerPlayerConversation(msg.id, opt.id);
                        }}
                        className={`min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded-lg border p-2.5 text-xs transition ${
                          selected
                            ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                            : msg.selectedConversationOptionId
                            ? 'border-slate-800 bg-slate-950/40 text-slate-500'
                            : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-amber-400'
                        }`}
                      >
                        <div className="flex items-center gap-1 font-medium">
                          {selected && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                          {opt.label}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {msg.jobOfferTeamIds && msg.jobOfferTeamIds.length > 0 && (
              <div className="mt-3 space-y-2 border-t border-slate-800 pt-3">
                <div className="text-xs font-semibold text-emerald-400">Franchise Job Offers</div>
                <div className="flex flex-wrap gap-2">
                  {msg.jobOfferTeamIds.map((tid) => {
                    const t = game.teams[tid];
                    if (!t) return null;
                    const isCurrent = game.userTeamId === tid;
                    return (
                      <button
                        key={tid}
                        disabled={isCurrent||!game.jobOffers?.some(x=>x.teamId===tid)||!!game.offSeason}
                        onClick={(e) => {
                          e.stopPropagation();
                          switchUserClub(tid);
                        }}
                        className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40"
                      >
                        {isCurrent ? `Managing ${t.shortName}` : `Join ${t.name}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
