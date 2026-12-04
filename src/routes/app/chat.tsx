import { createFileRoute } from "@tanstack/react-router";
import { useState, useRef, useEffect, useCallback, type ReactNode } from "react";
import {
  Send, Smile, Mic, MoreVertical, X, Search, Copy, Share2,
  Heart, RefreshCw, Volume2, Flag, Trash2, MessageSquarePlus,
  Type, Info, Pause, Play, Square, VolumeX, Check, ChevronLeft,
  Download, MessageCircle,
} from "lucide-react";
import { AppShell } from "@/components/app/AppShell";
import { supabase } from "@/lib/supabase";
import jesusOvelha from "@/assets/jesus-ovelha.webp";
import { EMOJI_CATEGORIES, getRecentEmojis, addRecentEmoji } from "@/lib/emoji-data";

export const Route = createFileRoute("/app/chat")({ component: ChatScreen });

/* ═══════════════════════════════════════════════════════════════
   TYPES
   ═══════════════════════════════════════════════════════════════ */

type Msg = {
  id?: string;
  role: "user" | "ai";
  content: string;
  created_at?: string;
  favorited?: boolean;
  reaction?: string;
  status_preview?: StatusData | null;
};

type SupabaseMsg = {
  id: string;
  role: string;
  content: string;
  created_at: string;
  favorited?: boolean;
};

type StatusData = {
  id: string;
  content: string;
  bible_ref?: string;
  category: string;
  bg_color: string;
  text_color: string;
  font_style: string;
  emoji?: string;
  published_at: string;
  expires_at: string;
};

/* ═══════════════════════════════════════════════════════════════
   SUPABASE HELPERS
   ═══════════════════════════════════════════════════════════════ */

const LS_KEY = "ovelha-chat-history";
const LS_MAX = 200;

function saveToLS(msgs: Msg[]) {
  try {
    const slim = msgs.slice(-LS_MAX).map(m => ({
      role: m.role, content: m.content, created_at: m.created_at, favorited: m.favorited,
    }));
    localStorage.setItem(LS_KEY, JSON.stringify(slim));
  } catch {}
}

function loadFromLS(): Msg[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return [];
    return (JSON.parse(raw) as Msg[]).map(m => ({
      role: m.role, content: m.content, created_at: m.created_at, favorited: m.favorited ?? false,
    }));
  } catch { return []; }
}

async function getUserId(): Promise<string | null> {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) console.error("[ovelha] getSession error:", error.message);
    const uid = data.session?.user.id ?? null;
    console.log("[ovelha] userId:", uid ? uid.slice(0, 8) + "…" : "null");
    return uid;
  } catch (e) {
    console.error("[ovelha] getSession crash:", e);
    return null;
  }
}

async function loadHistory(userId: string): Promise<Msg[]> {
  try {
    const { data, error } = await supabase
      .from("conversations")
      .select("id, role, content, created_at, favorited")
      .eq("user_id", userId)
      .order("created_at", { ascending: true })
      .limit(200);
    if (error) {
      console.error("[ovelha] loadHistory error:", error.message);
      return loadFromLS();
    }
    console.log("[ovelha] loaded", data?.length ?? 0, "messages from Supabase");
    const msgs = (data as SupabaseMsg[] ?? []).map(r => ({
      id: r.id,
      role: r.role as "user" | "ai",
      content: r.content,
      created_at: r.created_at,
      favorited: r.favorited ?? false,
    }));
    saveToLS(msgs);
    return msgs;
  } catch (e) {
    console.error("[ovelha] loadHistory crash:", e);
    return loadFromLS();
  }
}

async function saveMsg(userId: string, role: "user" | "ai", content: string): Promise<{ id: string | null; created_at: string | null }> {
  try {
    const { data, error } = await supabase
      .from("conversations")
      .insert({ user_id: userId, role, content })
      .select("id, created_at")
      .single();
    if (error) {
      console.error("[ovelha] saveMsg error:", error.message);
      return { id: null, created_at: null };
    }
    return { id: data?.id ?? null, created_at: data?.created_at ?? null };
  } catch (e) {
    console.error("[ovelha] saveMsg crash:", e);
    return { id: null, created_at: null };
  }
}

async function toggleFavorite(msgId: string, val: boolean) {
  await supabase.from("conversations").update({ favorited: val }).eq("id", msgId);
}

async function callAI(message: string, history: Msg[]): Promise<string> {
  const aiHistory = history.slice(-10).map(m => ({
    role: m.role === "ai" ? "assistant" : "user",
    content: m.content,
  }));
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, history: aiHistory }),
  });
  if (!res.ok) throw new Error("API error");
  const json = await res.json();
  return json.response ?? "Não consegui responder agora. Tente novamente!";
}

async function fetchActiveStatus(): Promise<StatusData | null> {
  const now = new Date().toISOString();
  const { data } = await supabase
    .from("statuses")
    .select("*")
    .eq("active", true)
    .lte("published_at", now)
    .gte("expires_at", now)
    .order("published_at", { ascending: false })
    .limit(1);
  return (data && data.length > 0) ? data[0] as StatusData : null;
}

async function checkStatusViewed(statusId: string, userId: string): Promise<boolean> {
  const { data } = await supabase
    .from("status_views")
    .select("id")
    .eq("status_id", statusId)
    .eq("user_id", userId)
    .limit(1);
  return (data?.length ?? 0) > 0;
}

async function markStatusViewed(statusId: string, userId: string) {
  await supabase.from("status_views").upsert(
    { status_id: statusId, user_id: userId },
    { onConflict: "status_id,user_id" },
  );
}

async function reactToStatus(statusId: string, userId: string, reaction: string) {
  await supabase.from("status_reactions").upsert(
    { status_id: statusId, user_id: userId, reaction },
    { onConflict: "status_id,user_id" },
  );
}

/* ═══════════════════════════════════════════════════════════════
   UI HELPERS
   ═══════════════════════════════════════════════════════════════ */

function formatTime(iso?: string) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function formatDate(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return "Hoje";
  const y = new Date(today);
  y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "Ontem";
  return d.toLocaleDateString("pt-BR", { day: "numeric", month: "long" });
}

function shouldShowDate(msgs: Msg[], i: number) {
  if (i === 0) return true;
  const p = msgs[i - 1].created_at;
  const c = msgs[i].created_at;
  if (!p || !c) return false;
  return new Date(p).toDateString() !== new Date(c).toDateString();
}

function speakText(text: string, rate: number, onEnd?: () => void) {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "pt-BR";
  u.rate = rate;
  const voices = speechSynthesis.getVoices();
  const ptVoice = voices.find(v => v.lang.startsWith("pt-BR")) || voices.find(v => v.lang.startsWith("pt"));
  if (ptVoice) u.voice = ptVoice;
  if (onEnd) u.onend = onEnd;
  if (onEnd) u.onerror = () => onEnd();
  speechSynthesis.speak(u);
}

function copyText(text: string) {
  navigator.clipboard.writeText(text).catch(() => {});
}

async function shareText(text: string) {
  if (navigator.share) {
    try { await navigator.share({ text }); } catch {}
  } else {
    copyText(text);
  }
}

function statusTimeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "agora";
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h atrás`;
}

/* ═══════════════════════════════════════════════════════════════
   EMOJI PICKER
   ═══════════════════════════════════════════════════════════════ */

function EmojiPicker({ onSelect }: { onSelect: (e: string) => void; onClose: () => void }) {
  const [activeTab, setActiveTab] = useState("smileys");
  const [search, setSearch] = useState("");
  const contentRef = useRef<HTMLDivElement>(null);

  const categories = EMOJI_CATEGORIES.map(c => {
    if (c.id === "recent") return { ...c, emojis: getRecentEmojis() };
    return c;
  }).filter(c => c.id !== "recent" || c.emojis.length > 0);

  function handleSelect(emoji: string) {
    addRecentEmoji(emoji);
    onSelect(emoji);
  }

  function scrollToCategory(id: string) {
    setActiveTab(id);
    setSearch("");
    const el = contentRef.current?.querySelector(`[data-cat="${id}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="emoji-picker">
      <div className="emoji-picker-header">
        <div className="emoji-search-row">
          <Search size={14} />
          <input type="text" placeholder="Buscar emoji..." value={search}
            onChange={e => setSearch(e.target.value)} className="emoji-search-input" autoFocus />
          {search && <button className="emoji-search-clear" onClick={() => setSearch("")}><X size={12} /></button>}
        </div>
        <div className="emoji-tabs">
          {categories.map(c => (
            <button key={c.id} className={`emoji-tab${activeTab === c.id ? " emoji-tab--active" : ""}`}
              onClick={() => scrollToCategory(c.id)} title={c.label}>{c.icon}</button>
          ))}
        </div>
      </div>
      <div className="emoji-picker-content" ref={contentRef}>
        {search ? (
          <div className="emoji-grid">
            {categories.flatMap(c => c.emojis).filter(e => e.includes(search) || search.length < 2)
              .slice(0, 80).map((e, i) => (
                <button key={i} className="emoji-btn" onClick={() => handleSelect(e)}>{e}</button>
              ))}
          </div>
        ) : (
          categories.map(c => (
            <div key={c.id} data-cat={c.id}>
              <p className="emoji-cat-label">{c.label}</p>
              <div className="emoji-grid">
                {c.emojis.map((e, i) => (
                  <button key={i} className="emoji-btn" onClick={() => handleSelect(e)}>{e}</button>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   AUDIO RECORDER
   ═══════════════════════════════════════════════════════════════ */

function AudioRecorder({ onSend, onCancel }: { onSend: (blob: Blob) => void; onCancel: () => void }) {
  const [state, setState] = useState<"recording" | "paused" | "preview">("recording");
  const [seconds, setSeconds] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const mediaRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number>(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        mediaRef.current = recorder;
        chunksRef.current = [];
        recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
        recorder.onstop = () => {
          const blob = new Blob(chunksRef.current, { type: "audio/webm" });
          setAudioUrl(URL.createObjectURL(blob));
          setState("preview");
        };
        recorder.start();
        timerRef.current = window.setInterval(() => setSeconds(s => s + 1), 1000);
      } catch { onCancel(); }
    })();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      stream?.getTracks().forEach(t => t.stop());
    };
  }, [onCancel]);

  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");

  function stop() { clearInterval(timerRef.current); mediaRef.current?.stop(); mediaRef.current?.stream.getTracks().forEach(t => t.stop()); }
  function cancel() { clearInterval(timerRef.current); if (mediaRef.current && mediaRef.current.state !== "inactive") { mediaRef.current.stop(); mediaRef.current.stream.getTracks().forEach(t => t.stop()); } onCancel(); }
  function send() { if (chunksRef.current.length > 0) onSend(new Blob(chunksRef.current, { type: "audio/webm" })); }

  return (
    <div className="audio-recorder">
      {state === "preview" ? (
        <>
          <button className="audio-rec-btn audio-rec-btn--cancel" onClick={cancel}><Trash2 size={16} /></button>
          <audio ref={audioRef} src={audioUrl ?? undefined} controls className="audio-preview" />
          <button className="audio-rec-btn audio-rec-btn--send" onClick={send}><Send size={16} /></button>
        </>
      ) : (
        <>
          <button className="audio-rec-btn audio-rec-btn--cancel" onClick={cancel}><X size={16} /></button>
          <div className="audio-rec-wave"><span /><span /><span /><span /><span /></div>
          <span className="audio-rec-timer">{mm}:{ss}</span>
          {state === "recording" ? (
            <button className="audio-rec-btn" onClick={() => { mediaRef.current?.pause(); clearInterval(timerRef.current); setState("paused"); }}><Pause size={16} /></button>
          ) : (
            <button className="audio-rec-btn" onClick={() => { mediaRef.current?.resume(); timerRef.current = window.setInterval(() => setSeconds(s => s + 1), 1000); setState("recording"); }}><Play size={16} /></button>
          )}
          <button className="audio-rec-btn audio-rec-btn--stop" onClick={stop}><Square size={14} fill="currentColor" /></button>
        </>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   MESSAGE ACTIONS / CHAT MENU / MODALS (unchanged)
   ═══════════════════════════════════════════════════════════════ */

type MsgAction = { icon: ReactNode; label: string; action: () => void; danger?: boolean };

function MessageActions({ actions, onClose }: { actions: MsgAction[]; onClose: () => void }) {
  useEffect(() => { const h = () => onClose(); window.addEventListener("click", h); return () => window.removeEventListener("click", h); }, [onClose]);
  return (
    <div className="msg-actions-menu" onClick={e => e.stopPropagation()}>
      {actions.map((a, i) => (
        <button key={i} className={`msg-action-item${a.danger ? " msg-action-item--danger" : ""}`}
          onClick={() => { a.action(); onClose(); }}>{a.icon}<span>{a.label}</span></button>
      ))}
    </div>
  );
}

function ChatMenu({ onAction, onClose }: { onAction: (a: string) => void; onClose: () => void }) {
  useEffect(() => { const h = () => onClose(); window.addEventListener("click", h); return () => window.removeEventListener("click", h); }, [onClose]);
  const items = [
    { icon: <MessageSquarePlus size={16} />, label: "Nova conversa", action: "new" },
    { icon: <Heart size={16} />, label: "Mensagens do coração", action: "favorites" },
    { icon: <Search size={16} />, label: "Buscar na conversa", action: "search" },
    { icon: <Volume2 size={16} />, label: "Configurações de voz", action: "voice" },
    { icon: <Type size={16} />, label: "Tamanho do texto", action: "textsize" },
    { icon: <Info size={16} />, label: "Sobre esta experiência", action: "about" },
    { icon: <Trash2 size={16} />, label: "Excluir conversa", action: "delete" },
  ];
  return (
    <div className="chat-menu" onClick={e => e.stopPropagation()}>
      {items.map(item => (
        <button key={item.action} className={`chat-menu-item${item.action === "delete" ? " chat-menu-item--danger" : ""}`}
          onClick={() => { onAction(item.action); onClose(); }}>{item.icon}<span>{item.label}</span></button>
      ))}
    </div>
  );
}

function AboutModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="chat-modal-overlay" onClick={onClose}>
      <div className="chat-modal" onClick={e => e.stopPropagation()}>
        <div className="chat-modal-header">
          <img src={jesusOvelha} alt="" className="chat-modal-avatar" />
          <h3>Sobre esta experiência</h3>
        </div>
        <div className="chat-modal-body">
          <p>O <strong>JC</strong> é uma experiência de inteligência artificial inspirada nos
            ensinamentos de Jesus Cristo. Ele foi criado para ser um companheiro na sua
            caminhada de fé — oferecendo acolhimento, escuta e orientação com base na Bíblia.</p>
          <p>As respostas são geradas por IA e não substituem aconselhamento pastoral,
            psicológico ou profissional. Busque sempre um líder espiritual ou profissional
            de saúde quando necessário.</p>
          <p className="chat-modal-note">🤎 Feito com carinho pelo time Ovelha</p>
        </div>
        <button className="chat-modal-close" onClick={onClose}>Entendi</button>
      </div>
    </div>
  );
}

function FavoritesModal({ msgs, onClose }: { msgs: Msg[]; onClose: () => void }) {
  const favs = msgs.filter(m => m.favorited);
  return (
    <div className="chat-modal-overlay" onClick={onClose}>
      <div className="chat-modal chat-modal--wide" onClick={e => e.stopPropagation()}>
        <div className="chat-modal-header"><Heart size={20} fill="var(--cocoa)" color="var(--cocoa)" /><h3>Mensagens do coração</h3></div>
        <div className="chat-modal-body chat-modal-scroll">
          {favs.length === 0 ? (
            <p className="chat-modal-empty">Você ainda não tem mensagens favoritas. Toque em uma mensagem para salvar.</p>
          ) : favs.map((m, i) => (
            <div key={m.id ?? i} className="fav-msg"><p className="fav-msg-text">{m.content}</p><span className="fav-msg-time">{formatTime(m.created_at)}</span></div>
          ))}
        </div>
        <button className="chat-modal-close" onClick={onClose}>Fechar</button>
      </div>
    </div>
  );
}

function VoiceModal({ rate, setRate, autoPlay, setAutoPlay, onClose }: {
  rate: number; setRate: (r: number) => void; autoPlay: boolean; setAutoPlay: (v: boolean) => void; onClose: () => void;
}) {
  return (
    <div className="chat-modal-overlay" onClick={onClose}>
      <div className="chat-modal" onClick={e => e.stopPropagation()}>
        <div className="chat-modal-header"><Volume2 size={20} /><h3>Configurações de voz</h3></div>
        <div className="chat-modal-body">
          <label className="voice-setting"><span>Velocidade de leitura</span>
            <div className="voice-speed-row">
              {[0.75, 1, 1.25, 1.5].map(r => (
                <button key={r} className={`voice-speed-btn${rate === r ? " voice-speed-btn--active" : ""}`} onClick={() => setRate(r)}>{r}x</button>
              ))}
            </div>
          </label>
          <label className="voice-setting voice-toggle-row"><span>Reprodução automática</span>
            <button className={`voice-toggle${autoPlay ? " voice-toggle--on" : ""}`} onClick={() => setAutoPlay(!autoPlay)}>
              <span className="voice-toggle-thumb" /></button>
          </label>
          <p className="voice-disclaimer">Voz gerada por inteligência artificial. Qualidade pode variar conforme o dispositivo.</p>
        </div>
        <button className="chat-modal-close" onClick={onClose}>Fechar</button>
      </div>
    </div>
  );
}

function TextSizeModal({ size, setSize, onClose }: { size: number; setSize: (s: number) => void; onClose: () => void }) {
  return (
    <div className="chat-modal-overlay" onClick={onClose}>
      <div className="chat-modal" onClick={e => e.stopPropagation()}>
        <div className="chat-modal-header"><Type size={20} /><h3>Tamanho do texto</h3></div>
        <div className="chat-modal-body">
          <div className="text-size-preview" style={{ fontSize: size }}>Exemplo de como o texto vai aparecer nas mensagens.</div>
          <input type="range" min={12} max={22} step={1} value={size} onChange={e => setSize(Number(e.target.value))} className="text-size-slider" />
          <div className="text-size-labels"><span>A</span><span style={{ fontSize: 18 }}>A</span></div>
        </div>
        <button className="chat-modal-close" onClick={onClose}>Fechar</button>
      </div>
    </div>
  );
}

function SearchBar({ query, setQuery, count, onClose }: {
  query: string; setQuery: (q: string) => void; count: number; onClose: () => void;
}) {
  return (
    <div className="chat-search-bar">
      <Search size={14} />
      <input type="text" placeholder="Buscar na conversa..." value={query}
        onChange={e => setQuery(e.target.value)} autoFocus className="chat-search-input" />
      {query && <span className="chat-search-count">{count} resultado{count !== 1 ? "s" : ""}</span>}
      <button className="chat-search-close" onClick={onClose}><X size={16} /></button>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   PROFILE SHEET
   ═══════════════════════════════════════════════════════════════ */

function ProfileSheet({ status, onClose, onViewPhoto, onViewStatus }: {
  status: StatusData | null;
  onClose: () => void;
  onViewPhoto: () => void;
  onViewStatus: () => void;
}) {
  return (
    <div className="chat-modal-overlay" onClick={onClose}>
      <div className="profile-sheet" onClick={e => e.stopPropagation()}>
        <button className="profile-sheet-back" onClick={onClose}><ChevronLeft size={22} /></button>
        <div className="profile-sheet-content">
          <button className="profile-photo-btn" onClick={onViewPhoto}>
            <img src={jesusOvelha} alt="JC" className="profile-photo" />
          </button>
          <h2 className="profile-name">JC 🤎</h2>
          <p className="profile-subtitle">O melhor amigo</p>
          <div className="profile-status-badge">
            <span className="profile-online-dot" />
            <span>Disponível</span>
          </div>
          {status && (
            <button className="profile-status-card" onClick={onViewStatus}
              style={{ background: status.bg_color, color: status.text_color }}>
              <span className="profile-status-emoji">{status.emoji}</span>
              <p className="profile-status-text">{status.content}</p>
              <span className="profile-status-time">{statusTimeAgo(status.published_at)}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   PHOTO FULLSCREEN
   ═══════════════════════════════════════════════════════════════ */

function PhotoFullscreen({ onClose }: { onClose: () => void }) {
  return (
    <div className="photo-fullscreen" onClick={onClose}>
      <button className="photo-fs-close"><X size={24} /></button>
      <img src={jesusOvelha} alt="JC" className="photo-fs-img" />
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   STATUS VIEWER
   ═══════════════════════════════════════════════════════════════ */

function StatusViewer({ status, userId, onClose, onReply }: {
  status: StatusData;
  userId: string | null;
  onClose: () => void;
  onReply: (text: string, statusPreview: StatusData) => void;
}) {
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reacted, setReacted] = useState(false);
  const [showReplyInput, setShowReplyInput] = useState(false);
  const [replyText, setReplyText] = useState("");
  const intervalRef = useRef<number>(0);
  const DURATION = 15000;

  useEffect(() => {
    if (userId) markStatusViewed(status.id, userId);
  }, [status.id, userId]);

  useEffect(() => {
    if (paused) return;
    const start = Date.now() - (progress / 100) * DURATION;
    intervalRef.current = window.setInterval(() => {
      const elapsed = Date.now() - start;
      const pct = Math.min((elapsed / DURATION) * 100, 100);
      setProgress(pct);
      if (pct >= 100) { clearInterval(intervalRef.current); onClose(); }
    }, 50);
    return () => clearInterval(intervalRef.current);
  }, [paused, onClose, progress]);

  function handleReact(emoji: string) {
    setReacted(true);
    if (userId) reactToStatus(status.id, userId, emoji);
  }

  function handleSendReply() {
    if (!replyText.trim()) return;
    onReply(replyText.trim(), status);
    onClose();
  }

  const fontFamily = status.font_style === "serif" ? "Georgia, serif"
    : status.font_style === "handwritten" ? "'Caveat', cursive"
    : status.font_style === "display" ? "var(--font-display)"
    : "var(--font-sans)";

  return (
    <div className="status-viewer" onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)}>
      <div className="status-viewer-bar">
        <div className="status-viewer-bar-fill" style={{ width: `${progress}%` }} />
      </div>

      <div className="status-viewer-header">
        <button className="status-viewer-close" onClick={onClose}><X size={22} color="#fff" /></button>
        <img src={jesusOvelha} alt="" className="status-viewer-avatar" />
        <div>
          <span className="status-viewer-name">JC 🤎</span>
          <span className="status-viewer-time">{statusTimeAgo(status.published_at)}</span>
        </div>
      </div>

      <div className="status-viewer-content" style={{ background: status.bg_color }}>
        {status.emoji && <span className="status-viewer-emoji">{status.emoji}</span>}
        <p className="status-viewer-text" style={{ color: status.text_color, fontFamily }}>{status.content}</p>
        {status.bible_ref && <p className="status-viewer-ref" style={{ color: status.text_color }}>{status.bible_ref}</p>}
      </div>

      <div className="status-viewer-actions" onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
        {showReplyInput ? (
          <div className="status-reply-row">
            <input type="text" value={replyText} onChange={e => setReplyText(e.target.value)}
              placeholder="Responder ao status..." className="status-reply-input" autoFocus
              onKeyDown={e => { if (e.key === "Enter") handleSendReply(); }} />
            <button className="status-reply-send" onClick={handleSendReply} disabled={!replyText.trim()}><Send size={16} /></button>
          </div>
        ) : (
          <div className="status-action-row">
            <button className="status-action-btn" onClick={() => handleReact("🤎")} title="Curtir">
              {reacted ? <Heart size={22} fill="#8B7563" color="#8B7563" /> : <Heart size={22} color="#fff" />}
            </button>
            <button className="status-action-btn" onClick={() => setShowReplyInput(true)} title="Responder">
              <MessageCircle size={22} color="#fff" />
            </button>
            <button className="status-action-btn" onClick={() => shareText(status.content)} title="Compartilhar">
              <Share2 size={22} color="#fff" />
            </button>
            <button className="status-action-btn" onClick={() => {
              const text = status.content + (status.bible_ref ? `\n— ${status.bible_ref}` : "");
              copyText(text);
            }} title="Salvar"><Download size={22} color="#fff" /></button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   MAIN CHAT SCREEN
   ═══════════════════════════════════════════════════════════════ */

function ChatScreen() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const msgsRef = useRef<Msg[]>([]);
  msgsRef.current = msgs;
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [showEmoji, setShowEmoji] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [activeActions, setActiveActions] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);

  const [showAbout, setShowAbout] = useState(false);
  const [showFavorites, setShowFavorites] = useState(false);
  const [showVoice, setShowVoice] = useState(false);
  const [showTextSize, setShowTextSize] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [textSize, setTextSize] = useState(14);
  const [ttsRate, setTtsRate] = useState(1);
  const [ttsAutoPlay, setTtsAutoPlay] = useState(false);
  const [playingTTS, setPlayingTTS] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Status + Profile states
  const [activeStatus, setActiveStatus] = useState<StatusData | null>(null);
  const [statusViewed, setStatusViewed] = useState(true);
  const [showStatus, setShowStatus] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showPhotoFS, setShowPhotoFS] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const replyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingUserMsgs = useRef<string[]>([]);

  const scrollToBottom = useCallback(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => { scrollToBottom(); }, [msgs, typing, scrollToBottom]);

  useEffect(() => {
    (async () => {
      const uid = await getUserId();
      setUserId(uid);
      if (uid) {
        const hist = await loadHistory(uid);
        setMsgs(hist);
      } else {
        const local = loadFromLS();
        if (local.length > 0) {
          console.log("[ovelha] loaded", local.length, "messages from localStorage (not logged in)");
          setMsgs(local);
        }
      }
      const st = await fetchActiveStatus();
      setActiveStatus(st);
      if (st && uid) {
        const viewed = await checkStatusViewed(st.id, uid);
        setStatusViewed(viewed);
      } else {
        setStatusViewed(true);
      }
      setLoading(false);
    })();
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("ovelha-chat-prefs");
      if (saved) {
        const p = JSON.parse(saved);
        if (p.textSize) setTextSize(p.textSize);
        if (p.ttsRate) setTtsRate(p.ttsRate);
        if (p.ttsAutoPlay !== undefined) setTtsAutoPlay(p.ttsAutoPlay);
      }
    } catch {}
  }, []);

  useEffect(() => {
    try { localStorage.setItem("ovelha-chat-prefs", JSON.stringify({ textSize, ttsRate, ttsAutoPlay })); } catch {}
  }, [textSize, ttsRate, ttsAutoPlay]);

  /* ── Avatar click logic ── */
  function handleAvatarClick() {
    if (activeStatus && !statusViewed) {
      setShowStatus(true);
    } else if (activeStatus) {
      setShowStatus(true);
    } else {
      setShowPhotoFS(true);
    }
  }

  function handleStatusClose() {
    setShowStatus(false);
    setStatusViewed(true);
  }

  /* ── Status reply ── */
  function handleStatusReply(text: string, statusPreview: StatusData) {
    const content = `[Em resposta ao status] ${text}`;
    send(content);
  }

  /* ── Send message ── */
  async function send(text?: string) {
    const content = (text ?? input).trim();
    if (!content) return;

    setInput("");
    setShowEmoji(false);
    if (textareaRef.current) textareaRef.current.style.height = "auto";

    const now = new Date().toISOString();
    const userMsg: Msg = { role: "user", content, created_at: now };
    setMsgs(prev => { const next = [...prev, userMsg]; saveToLS(next); return next; });

    if (userId) {
      const { id, created_at } = await saveMsg(userId, "user", content);
      if (id) {
        userMsg.id = id;
        if (created_at) userMsg.created_at = created_at;
        setMsgs(prev => prev.map(m => m.role === "user" && m.content === content && !m.id ? { ...m, id, created_at: created_at ?? now } : m));
      }
    }

    pendingUserMsgs.current.push(content);
    if (replyTimerRef.current) clearTimeout(replyTimerRef.current);
    replyTimerRef.current = setTimeout(() => triggerAIReply(), 10000);
  }

  async function triggerAIReply() {
    replyTimerRef.current = null;
    const batch = pendingUserMsgs.current.splice(0);
    if (batch.length === 0) return;

    const combined = batch.join("\n");
    setTyping(true);

    try {
      const allMsgs = [...msgsRef.current];
      const aiText = await callAI(combined, allMsgs);
      const parts = aiText.split(/\n\n+/).map(p => p.trim()).filter(Boolean);
      const bubbles = parts.length > 1 ? parts : [aiText];

      for (let b = 0; b < bubbles.length; b++) {
        if (b > 0) {
          setTyping(true);
          await new Promise(r => setTimeout(r, 600 + Math.random() * 800));
        }
        const bNow = new Date().toISOString();
        const aiMsg: Msg = { role: "ai", content: bubbles[b], created_at: bNow };
        if (userId) {
          const { id, created_at } = await saveMsg(userId, "ai", bubbles[b]);
          if (id) { aiMsg.id = id; if (created_at) aiMsg.created_at = created_at; }
        }
        setMsgs(prev => { const next = [...prev, aiMsg]; saveToLS(next); return next; });
      }
    } catch {
      const errMsg: Msg = { role: "ai", content: "Ops, tive um problema técnico. Tente de novo daqui a pouco 🙏", created_at: new Date().toISOString() };
      setMsgs(prev => { const next = [...prev, errMsg]; saveToLS(next); return next; });
    } finally {
      setTyping(false);
    }
  }

  async function regenerate(msgIndex: number) {
    const msg = msgs[msgIndex];
    if (!msg || msg.role !== "ai") return;
    const userMsgsBefore = msgs.slice(0, msgIndex);
    const lastUser = [...userMsgsBefore].reverse().find(m => m.role === "user");
    if (!lastUser) return;
    setTyping(true);
    try {
      const aiText = await callAI(lastUser.content, userMsgsBefore);
      setMsgs(m => { const copy = [...m]; copy[msgIndex] = { ...copy[msgIndex], content: aiText }; return copy; });
      if (msg.id) await supabase.from("conversations").update({ content: aiText }).eq("id", msg.id);
    } catch {}
    setTyping(false);
  }

  async function handleAudioSend(blob: Blob) {
    setRecording(false);
    const formData = new FormData();
    formData.append("audio", blob, "recording.webm");
    try {
      const res = await fetch("/api/transcribe", { method: "POST", body: formData });
      if (res.ok) { const { text } = await res.json(); if (text) await send(text); }
      else await send("[Áudio não transcrito — tente digitar a mensagem]");
    } catch { await send("[Áudio não transcrito — tente digitar a mensagem]"); }
  }

  function handleTTS(msgId: string, text: string) {
    if (playingTTS === msgId) { speechSynthesis.cancel(); setPlayingTTS(null); }
    else { setPlayingTTS(msgId); speakText(text, ttsRate, () => setPlayingTTS(null)); }
  }

  function handleFavorite(msg: Msg, index: number) {
    const v = !msg.favorited;
    setMsgs(m => { const c = [...m]; c[index] = { ...c[index], favorited: v }; saveToLS(c); return c; });
    if (msg.id) toggleFavorite(msg.id, v);
  }

  function handleCopy(msg: Msg) {
    copyText(msg.content);
    setCopiedId(msg.id ?? null);
    setTimeout(() => setCopiedId(null), 2000);
  }

  function handleMenuAction(action: string) {
    switch (action) {
      case "new": if (msgs.length > 0 && confirm("Iniciar uma nova conversa?")) { setMsgs([]); try { localStorage.removeItem(LS_KEY); } catch {} } break;
      case "favorites": setShowFavorites(true); break;
      case "search": setShowSearch(true); break;
      case "voice": setShowVoice(true); break;
      case "textsize": setShowTextSize(true); break;
      case "about": setShowAbout(true); break;
      case "delete":
        if (msgs.length > 0 && confirm("Excluir toda a conversa? Essa ação não pode ser desfeita.")) {
          if (userId) supabase.from("conversations").delete().eq("user_id", userId).then(() => {});
          setMsgs([]);
          try { localStorage.removeItem(LS_KEY); } catch {}
        }
        break;
    }
  }

  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
  }

  function onInput(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setInput(e.target.value);
    e.target.style.height = "auto";
    e.target.style.height = Math.min(e.target.scrollHeight, 120) + "px";
  }

  function handleReaction(index: number, emoji: string) {
    setMsgs(m => {
      const c = [...m];
      c[index] = { ...c[index], reaction: c[index].reaction === emoji ? undefined : emoji };
      saveToLS(c);
      return c;
    });
    setActiveActions(null);
  }

  function getActions(msg: Msg, index: number): MsgAction[] {
    const a: MsgAction[] = [];
    a.push({ icon: <Smile size={15} />, label: "Reagir", action: () => setActiveActions(`react-${msg.id ?? `m${index}`}`) });
    a.push({ icon: copiedId === msg.id ? <Check size={15} /> : <Copy size={15} />, label: copiedId === msg.id ? "Copiado!" : "Copiar", action: () => handleCopy(msg) });
    a.push({ icon: <Share2 size={15} />, label: "Compartilhar", action: () => shareText(msg.content) });
    a.push({ icon: <Heart size={15} fill={msg.favorited ? "var(--cocoa)" : "none"} />, label: msg.favorited ? "Remover dos favoritos" : "Favoritar", action: () => handleFavorite(msg, index) });
    return a;
  }

  const searchLower = searchQuery.toLowerCase();
  const searchCount = searchQuery ? msgs.filter(m => m.content.toLowerCase().includes(searchLower)).length : 0;

  const avatarRingClass = activeStatus
    ? (statusViewed ? "app-chat-avatar--ring-viewed" : "app-chat-avatar--ring-active")
    : "";

  if (loading) {
    return (<AppShell><div className="app-chat-screen"><div className="app-chat-loading"><span /><span /><span /></div></div></AppShell>);
  }

  return (
    <AppShell>
      <div className="app-chat-screen">
        {/* Header */}
        <header className="app-chat-header">
          <button className={`app-chat-avatar ${avatarRingClass}`} onClick={handleAvatarClick}>
            <img src={jesusOvelha} alt="JC" />
          </button>
          <button className="app-chat-header-info" onClick={() => setShowProfile(true)}>
            <div className="app-chat-name">JC 🤎</div>
            <div className="app-chat-status">O melhor amigo</div>
          </button>
          <button className="app-chat-menu-btn" onClick={(e) => { e.stopPropagation(); setShowMenu(m => !m); }} aria-label="Menu">
            <MoreVertical size={20} />
          </button>
          {showMenu && <ChatMenu onAction={handleMenuAction} onClose={() => setShowMenu(false)} />}
        </header>

        {showSearch && <SearchBar query={searchQuery} setQuery={setSearchQuery} count={searchCount} onClose={() => { setShowSearch(false); setSearchQuery(""); }} />}

        {/* Messages */}
        <div className="app-chat-msgs">
          {msgs.length === 0 && !typing && (
            <div className="app-chat-empty">
              <img src={jesusOvelha} alt="" className="app-chat-empty-img" />
              <p>Olá! Estou aqui para caminhar com você na fé. O que está no seu coração hoje? 🙏</p>
            </div>
          )}

          {msgs.map((m, i) => {
            const isHL = searchQuery && m.content.toLowerCase().includes(searchLower);
            const mk = m.id ?? `m${i}`;
            return (
              <div key={mk}>
                {shouldShowDate(msgs, i) && m.created_at && <div className="chat-date-sep"><span>{formatDate(m.created_at)}</span></div>}
                <div className={`app-chat-msg app-chat-msg--${m.role}${isHL ? " app-chat-msg--highlight" : ""}`}
                  onClick={(e) => { e.stopPropagation(); setActiveActions(activeActions === mk ? null : mk); }}>
                  {m.role === "ai" && <div className="app-chat-ai-avatar"><img src={jesusOvelha} alt="" /></div>}
                  <div className="app-chat-bubble-wrap">
                    <div className="app-chat-bubble" style={{ fontSize: textSize }}>{m.content.split(/\n\n+/).map((p, j) => <p key={j} style={{ margin: j > 0 ? "8px 0 0" : 0 }}>{p.split("\n").reduce<ReactNode[]>((acc, line, k) => k === 0 ? [line] : [...acc, <br key={k} />, line], [])}</p>)}</div>
                    {m.reaction && <span className="app-chat-reaction">{m.reaction}</span>}
                    <div className="app-chat-msg-meta">
                      <span className="app-chat-msg-time">{formatTime(m.created_at)}</span>
                      {m.favorited && <Heart size={10} fill="var(--cocoa)" color="var(--cocoa)" />}
                    </div>
                    {activeActions === `react-${mk}` && (
                      <div className="app-chat-react-picker" onClick={e => e.stopPropagation()}>
                        {["🤎", "🙏", "❤️", "😂", "😢", "✨"].map(em => (
                          <button key={em} className={`app-chat-react-btn${m.reaction === em ? " app-chat-react-btn--active" : ""}`} onClick={() => handleReaction(i, em)}>{em}</button>
                        ))}
                      </div>
                    )}
                    {activeActions === mk && <MessageActions actions={getActions(m, i)} onClose={() => setActiveActions(null)} />}
                  </div>
                </div>
              </div>
            );
          })}

          {typing && (
            <div className="app-chat-msg app-chat-msg--ai">
              <div className="app-chat-ai-avatar"><img src={jesusOvelha} alt="" /></div>
              <div className="app-chat-bubble app-chat-bubble--typing"><span /><span /><span /></div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {showEmoji && <EmojiPicker onSelect={(emoji) => { setInput(p => p + emoji); textareaRef.current?.focus(); }} onClose={() => setShowEmoji(false)} />}

        {recording ? (
          <AudioRecorder onSend={handleAudioSend} onCancel={() => setRecording(false)} />
        ) : (
          <div className="app-chat-input-row">
            <button className="app-chat-icon-btn" onClick={() => setShowEmoji(e => !e)} aria-label="Emojis">
              {showEmoji ? <X size={20} /> : <Smile size={20} />}
            </button>
            <textarea ref={textareaRef} className="app-chat-input" rows={1} placeholder="Pode me contar..."
              value={input} onChange={onInput} onKeyDown={onKey} disabled={typing} />
            {input.trim() ? (
              <button className="app-chat-send" onClick={() => send()} disabled={typing} aria-label="Enviar"><Send size={18} /></button>
            ) : (
              <button className="app-chat-mic-btn" onClick={() => setRecording(true)} disabled={typing} aria-label="Gravar áudio"><Mic size={20} /></button>
            )}
          </div>
        )}

        {/* Modals */}
        {showAbout && <AboutModal onClose={() => setShowAbout(false)} />}
        {showFavorites && <FavoritesModal msgs={msgs} onClose={() => setShowFavorites(false)} />}
        {showVoice && <VoiceModal rate={ttsRate} setRate={setTtsRate} autoPlay={ttsAutoPlay} setAutoPlay={setTtsAutoPlay} onClose={() => setShowVoice(false)} />}
        {showTextSize && <TextSizeModal size={textSize} setSize={setTextSize} onClose={() => setShowTextSize(false)} />}
        {showProfile && <ProfileSheet status={activeStatus} onClose={() => setShowProfile(false)} onViewPhoto={() => { setShowProfile(false); setShowPhotoFS(true); }} onViewStatus={() => { setShowProfile(false); if (activeStatus) setShowStatus(true); }} />}
        {showPhotoFS && <PhotoFullscreen onClose={() => setShowPhotoFS(false)} />}
        {showStatus && activeStatus && <StatusViewer status={activeStatus} userId={userId} onClose={handleStatusClose} onReply={handleStatusReply} />}
      </div>
    </AppShell>
  );
}
