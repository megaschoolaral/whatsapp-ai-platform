import { Fragment, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { apiRequest } from '@/lib/api';
import { connectSocket, disconnectSocket } from '@/lib/socket';
import { useAuthStore } from '@/stores/authStore';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface Conversation {
  id: string;
  contactIdentifier: string;
  contactName: string | null;
  status: 'ai_active' | 'human_active' | 'awaiting_human' | 'resolved';
  lastMessageAt: string;
  unreadCount: number;
  contextResetAt?: string | null;
}

interface Message {
  id: string;
  direction: 'incoming' | 'outgoing';
  sentBy: string;
  content: string | null;
  transcribedText: string | null;
  mediaType: string | null;
  createdAt: string;
}

const SENDER_LABELS: Record<string, string> = {
  ai: 'AI',
  customer: 'клиент',
  system_followup: 'follow-up',
  system_reminder: 'напоминание',
};

const STATUS_LABEL: Record<Conversation['status'], string> = {
  awaiting_human: 'нужен оператор',
  human_active: 'оператор',
  ai_active: 'AI',
  resolved: 'решён',
};

export function InboxPage() {
  const token = useAuthStore((s) => s.token);
  const tenantId = useAuthStore((s) => s.user?.tenantId);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [activeConv, setActiveConv] = useState<Conversation | null>(null);
  const [reply, setReply] = useState('');
  // Messages from before "reset chat" are hidden unless the operator asks for them.
  const [showEarlier, setShowEarlier] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  // Socket handlers are registered once per filter change; read the current chat through a ref
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;

  const loadConversations = async () => {
    const data = await apiRequest<Conversation[]>('/tenant/conversations', {
      query: statusFilter ? { status: statusFilter } : {},
    });
    setConversations(data);
  };
  useEffect(() => setShowEarlier(false), [activeId]);

  const loadMessages = async (id: string) => {
    const res = await apiRequest<{ conversation: Conversation; messages: Message[] }>(
      `/tenant/conversations/${id}/messages`,
    );
    setActiveConv(res.conversation);
    setMessages(res.messages);
  };

  useEffect(() => {
    loadConversations();
    if (!token || !tenantId) return;
    const sock = connectSocket(token, tenantId);
    sock.on('message:new', (payload: { conversationId: string }) => {
      loadConversations();
      if (activeIdRef.current === payload.conversationId) loadMessages(payload.conversationId);
    });
    sock.on('conversation:updated', () => loadConversations());
    return () => disconnectSocket();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, tenantId, statusFilter]);

  useEffect(() => {
    if (activeId) loadMessages(activeId);
  }, [activeId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendReply = async () => {
    if (!activeId || !reply.trim()) return;
    try {
      await apiRequest(`/tenant/conversations/${activeId}/reply`, {
        method: 'POST',
        body: { text: reply.trim() },
      });
      setReply('');
      await loadMessages(activeId);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const takeOver = async () => {
    if (!activeId) return;
    await apiRequest(`/tenant/conversations/${activeId}/take-over`, { method: 'POST' });
    await loadMessages(activeId);
    await loadConversations();
  };
  const returnToAi = async () => {
    if (!activeId) return;
    await apiRequest(`/tenant/conversations/${activeId}/return-to-ai`, { method: 'POST' });
    await loadMessages(activeId);
    await loadConversations();
  };
  const resetContext = async () => {
    if (!activeId) return;
    if (!window.confirm('Чатты жаңарту? Бот осы сәттен бұрынғы жазысуды ұмытады. Хабарламалар жойылмайды.')) return;
    try {
      await apiRequest(`/tenant/conversations/${activeId}/reset-context`, { method: 'POST' });
      toast.success('Бот контексті тазартылды');
      await loadMessages(activeId);
      await loadConversations();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };
  const resolve = async () => {
    if (!activeId) return;
    await apiRequest(`/tenant/conversations/${activeId}/resolve`, { method: 'POST' });
    await loadMessages(activeId);
    await loadConversations();
  };

  const resetAtMs = activeConv?.contextResetAt ? new Date(activeConv.contextResetAt).getTime() : null;
  const earlierCount =
    resetAtMs === null ? 0 : messages.filter((m) => new Date(m.createdAt).getTime() <= resetAtMs).length;

  // Layout: on md+ side-by-side. On mobile show only one panel at a time.
  // Use available viewport: header (3.5rem) + page padding (~2rem).
  const containerHeight = 'h-[calc(100vh-7rem)]';

  return (
    <div className={cn('grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-4', containerHeight)}>
      {/* List panel */}
      <div
        className={cn(
          'md:col-span-4 border rounded-lg bg-white overflow-hidden flex flex-col',
          activeId ? 'hidden md:flex' : 'flex',
        )}
      >
        <div className="p-2 sm:p-3 border-b flex items-center gap-2">
          <select
            className="h-9 rounded border px-2 text-sm flex-1 min-w-0"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">Все</option>
            <option value="awaiting_human">Нужен оператор</option>
            <option value="human_active">Оператор ведёт</option>
            <option value="ai_active">AI</option>
            <option value="resolved">Решены</option>
          </select>
          <Button size="sm" variant="outline" onClick={loadConversations}>
            ↻
          </Button>
        </div>
        <div className="flex-1 overflow-auto">
          {conversations.length === 0 && <div className="p-4 text-slate-500 text-sm">Нет разговоров</div>}
          {conversations.map((c) => (
            <button
              key={c.id}
              onClick={() => setActiveId(c.id)}
              className={cn(
                'w-full text-left border-b p-3 hover:bg-slate-50 transition-colors',
                activeId === c.id && 'bg-slate-100',
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="font-medium truncate text-sm">{c.contactName ?? c.contactIdentifier}</div>
                <Badge
                  variant={
                    c.status === 'awaiting_human'
                      ? 'danger'
                      : c.status === 'human_active'
                        ? 'warning'
                        : c.status === 'ai_active'
                          ? 'success'
                          : 'default'
                  }
                  className="shrink-0"
                >
                  {STATUS_LABEL[c.status]}
                </Badge>
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {new Date(c.lastMessageAt).toLocaleString('ru-RU', {
                  hour: '2-digit',
                  minute: '2-digit',
                  day: '2-digit',
                  month: '2-digit',
                })}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Chat panel */}
      <div
        className={cn(
          'md:col-span-8 border rounded-lg bg-white flex-col',
          activeId ? 'flex' : 'hidden md:flex',
        )}
      >
        {!activeConv ? (
          <div className="m-auto text-slate-500 hidden md:block">Выберите разговор</div>
        ) : (
          <>
            <div className="p-2 sm:p-3 border-b flex items-center gap-2">
              {/* Back button — mobile only */}
              <button
                type="button"
                className="md:hidden inline-flex items-center justify-center h-9 w-9 rounded-md border border-slate-300 hover:bg-slate-50 shrink-0"
                onClick={() => setActiveId(null)}
                aria-label="Назад"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <div className="min-w-0 flex-1">
                <div className="font-medium truncate text-sm sm:text-base">
                  {activeConv.contactName ?? activeConv.contactIdentifier}
                </div>
                <div className="text-xs text-slate-500 truncate">{activeConv.contactIdentifier}</div>
              </div>
              <div className="flex gap-1 sm:gap-2 shrink-0">
                {activeConv.status !== 'human_active' ? (
                  <Button size="sm" variant="outline" onClick={takeOver}>
                    Взять
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" onClick={returnToAi}>
                    AI
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={resetContext} title="Бот контекстін тазалау: бұрынғы жазысуды ұмытады">
                  Жаңарту
                </Button>
                <Button size="sm" variant="ghost" onClick={resolve}>
                  ✓
                </Button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-3 sm:p-4 space-y-2">
              {earlierCount > 0 && (
                <button
                  type="button"
                  className="mx-auto block text-xs text-slate-500 underline py-1"
                  onClick={() => setShowEarlier((v) => !v)}
                >
                  {showEarlier ? 'Ескі хабарламаларды жасыру' : `Ескі хабарламаларды көрсету (${earlierCount})`}
                </button>
              )}
              {messages.map((m, i) => {
                if (resetAtMs !== null && !showEarlier && new Date(m.createdAt).getTime() <= resetAtMs) return null;
                const resetAt = resetAtMs;
                const startsNewContext =
                  resetAt !== null &&
                  new Date(m.createdAt).getTime() > resetAt &&
                  (i === 0 || new Date(messages[i - 1]!.createdAt).getTime() <= resetAt);
                return (
                <Fragment key={m.id}>
                {startsNewContext && (
                  <div className="text-center text-[11px] text-slate-400 py-1">— Бот контексті тазартылды —</div>
                )}
                <div
                  className={cn(
                    'max-w-[85%] sm:max-w-[75%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap break-words',
                    m.direction === 'outgoing' ? 'ml-auto bg-emerald-100' : 'mr-auto bg-slate-100',
                  )}
                >
                  <div>{m.transcribedText ?? m.content ?? `[${m.mediaType ?? 'media'}]`}</div>
                  <div className="text-[10px] text-slate-500 mt-1">
                    {SENDER_LABELS[m.sentBy] ?? 'оператор'} ·{' '}
                    {new Date(m.createdAt).toLocaleTimeString('ru-RU', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>
                </Fragment>
                );
              })}
              {activeConv.contextResetAt &&
                (messages.length === 0 ||
                  new Date(messages[messages.length - 1]!.createdAt).getTime() <= new Date(activeConv.contextResetAt).getTime()) && (
                  <div className="text-center text-[11px] text-slate-400 py-1">— Бот контексті тазартылды —</div>
                )}
              <div ref={messagesEndRef} />
            </div>
            <div className="border-t p-2 sm:p-3 flex gap-2">
              <Input
                placeholder="Сообщение..."
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendReply();
                  }
                }}
              />
              <Button onClick={sendReply}>Отправить</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
