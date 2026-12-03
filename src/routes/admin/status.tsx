import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import {
  CircleDot, Eye, Heart, RefreshCw, Trash2, AlertTriangle,
  CheckCircle, Clock, Zap, ChevronDown,
} from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { supabase } from "@/lib/supabase";

export const Route = createFileRoute("/admin/status")({ component: StatusAdmin });

type StatusItem = {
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
  active: boolean;
  error_log?: string;
  created_at: string;
  view_count?: number;
  reaction_count?: number;
};

function StatusAdmin() {
  const [statuses, setStatuses] = useState<StatusItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [limit, setLimit] = useState(20);

  async function load() {
    setLoading(true);
    const { data } = await supabase
      .from("statuses")
      .select("*")
      .order("published_at", { ascending: false })
      .limit(limit);

    const items: StatusItem[] = data ?? [];

    for (const item of items) {
      const { count: viewCount } = await supabase
        .from("status_views")
        .select("*", { count: "exact", head: true })
        .eq("status_id", item.id);
      item.view_count = viewCount ?? 0;

      const { count: reactionCount } = await supabase
        .from("status_reactions")
        .select("*", { count: "exact", head: true })
        .eq("status_id", item.id);
      item.reaction_count = reactionCount ?? 0;
    }

    setStatuses(items);
    setLoading(false);
  }

  useEffect(() => { load(); }, [limit]);

  async function generate() {
    setGenerating(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/generate-status", { method: "POST" });
      const json = await res.json();
      if (res.ok) {
        setSuccess(json.message ?? "Status gerado!");
        load();
      } else {
        setError(json.error ?? "Erro ao gerar status");
      }
    } catch (err) {
      setError("Erro de conexão");
    } finally {
      setGenerating(false);
    }
  }

  async function deleteStatus(id: string) {
    if (!confirm("Excluir este status permanentemente?")) return;
    await supabase.from("status_views").delete().eq("status_id", id);
    await supabase.from("status_reactions").delete().eq("status_id", id);
    await supabase.from("statuses").delete().eq("id", id);
    setStatuses(s => s.filter(x => x.id !== id));
  }

  async function toggleActive(id: string, active: boolean) {
    await supabase.from("statuses").update({ active: !active }).eq("id", id);
    setStatuses(s => s.map(x => x.id === id ? { ...x, active: !active } : x));
  }

  const now = new Date();
  const current = statuses.find(s => s.active && new Date(s.expires_at) > now && new Date(s.published_at) <= now);

  const categoryStats = statuses.reduce<Record<string, number>>((acc, s) => {
    acc[s.category] = (acc[s.category] ?? 0) + 1;
    return acc;
  }, {});

  const totalViews = statuses.reduce((s, x) => s + (x.view_count ?? 0), 0);
  const totalReactions = statuses.reduce((s, x) => s + (x.reaction_count ?? 0), 0);

  return (
    <AdminShell>
      <div className="admin-page">
        <div className="admin-page-header">
          <div>
            <h1 className="admin-page-title">Status</h1>
            <p className="admin-page-desc">Geração automática de status diários do JC</p>
          </div>
          <button className="admin-btn admin-btn--primary" onClick={generate} disabled={generating}>
            {generating ? <RefreshCw size={16} className="spin" /> : <Zap size={16} />}
            {generating ? "Gerando..." : "Gerar agora"}
          </button>
        </div>

        {error && <div className="admin-alert admin-alert--error"><AlertTriangle size={16} />{error}</div>}
        {success && <div className="admin-alert admin-alert--success"><CheckCircle size={16} />{success}</div>}

        {/* Stats cards */}
        <div className="admin-stats-row">
          <div className="admin-stat-card">
            <CircleDot size={20} />
            <div>
              <span className="admin-stat-value">{statuses.length}</span>
              <span className="admin-stat-label">Total de status</span>
            </div>
          </div>
          <div className="admin-stat-card">
            <Eye size={20} />
            <div>
              <span className="admin-stat-value">{totalViews}</span>
              <span className="admin-stat-label">Visualizações</span>
            </div>
          </div>
          <div className="admin-stat-card">
            <Heart size={20} />
            <div>
              <span className="admin-stat-value">{totalReactions}</span>
              <span className="admin-stat-label">Reações</span>
            </div>
          </div>
          <div className="admin-stat-card">
            <Clock size={20} />
            <div>
              <span className="admin-stat-value">{Object.keys(categoryStats).length}</span>
              <span className="admin-stat-label">Categorias usadas</span>
            </div>
          </div>
        </div>

        {/* Current status */}
        {current && (
          <div className="admin-section">
            <h2 className="admin-section-title">Status ativo agora</h2>
            <div className="status-admin-preview" style={{ background: current.bg_color, color: current.text_color }}>
              {current.emoji && <span className="status-admin-emoji">{current.emoji}</span>}
              <p className="status-admin-text">{current.content}</p>
              {current.bible_ref && <p className="status-admin-ref">— {current.bible_ref}</p>}
              <div className="status-admin-meta">
                <span>📂 {current.category}</span>
                <span>👁 {current.view_count ?? 0} views</span>
                <span>🤎 {current.reaction_count ?? 0} reações</span>
                <span>⏰ Expira: {new Date(current.expires_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span>
              </div>
            </div>
          </div>
        )}

        {/* Automation info */}
        <div className="admin-section">
          <h2 className="admin-section-title">Automação</h2>
          <div className="admin-info-box">
            <p><strong>Cron:</strong> Status gerado automaticamente todos os dias às 7h (BRT) / 10:00 UTC</p>
            <p><strong>Endpoint:</strong> <code>POST /api/generate-status</code></p>
            <p><strong>Proteção:</strong> Header <code>Authorization: Bearer STATUS_SECRET</code> (se configurado)</p>
            <p><strong>Duplicatas:</strong> Se já existe um status para hoje, o endpoint retorna o existente</p>
            <p><strong>Retentativas:</strong> 3 tentativas de geração por chamada</p>
          </div>
        </div>

        {/* History */}
        <div className="admin-section">
          <h2 className="admin-section-title">Histórico</h2>
          {loading ? (
            <p className="admin-loading-text">Carregando...</p>
          ) : statuses.length === 0 ? (
            <p className="admin-empty-text">Nenhum status gerado ainda.</p>
          ) : (
            <div className="status-admin-list">
              {statuses.map(s => {
                const isExpired = new Date(s.expires_at) < now;
                return (
                  <div key={s.id} className={`status-admin-item${!s.active ? " status-admin-item--inactive" : ""}${isExpired ? " status-admin-item--expired" : ""}`}>
                    <div className="status-admin-item-preview" style={{ background: s.bg_color, color: s.text_color }}>
                      {s.emoji && <span>{s.emoji}</span>}
                      <p>{s.content}</p>
                    </div>
                    <div className="status-admin-item-info">
                      <span className="status-admin-category">{s.category}</span>
                      <span className="status-admin-date">
                        {new Date(s.published_at).toLocaleDateString("pt-BR")}
                      </span>
                      <span className="status-admin-metrics">
                        👁 {s.view_count ?? 0} · 🤎 {s.reaction_count ?? 0}
                      </span>
                      {!s.active && <span className="status-admin-badge status-admin-badge--inactive">Inativo</span>}
                      {isExpired && s.active && <span className="status-admin-badge status-admin-badge--expired">Expirado</span>}
                      {s.error_log && <span className="status-admin-badge status-admin-badge--error">Erro</span>}
                    </div>
                    <div className="status-admin-item-actions">
                      <button onClick={() => toggleActive(s.id, s.active)} title={s.active ? "Desativar" : "Ativar"}>
                        {s.active ? <Eye size={15} /> : <CircleDot size={15} />}
                      </button>
                      <button onClick={() => deleteStatus(s.id)} title="Excluir" className="status-admin-delete">
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {statuses.length >= limit && (
            <button className="admin-btn admin-btn--outline" onClick={() => setLimit(l => l + 20)} style={{ marginTop: 16 }}>
              <ChevronDown size={16} /> Carregar mais
            </button>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
