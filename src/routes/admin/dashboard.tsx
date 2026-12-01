import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import {
  Users, TrendingUp, MessageSquare, DollarSign, Brain,
  AlertTriangle, Zap, ChevronDown,
} from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { supabase } from "@/lib/supabase";

export const Route = createFileRoute("/admin/dashboard")({ component: Dashboard });

const PERIODS: Record<string, number> = {
  "Hoje": 1, "7 dias": 7, "30 dias": 30, "90 dias": 90, "12 meses": 365,
};

type Stats = {
  totalUsers: number;
  newUsers: number;
  activeUsers: number;
  totalConversations: number;
  tokens: number;
  brainPublished: boolean;
};

function MiniChart({ color }: { color: string }) {
  const pts = [20, 35, 28, 45, 38, 55, 48].map((y, i) => `${i * 16},${60 - y}`).join(" ");
  return (
    <svg viewBox="0 0 96 60" className="admin-sparkline" aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" opacity="0.5" />
    </svg>
  );
}

export default function Dashboard() {
  const [period, setPeriod] = useState("30 dias");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<Stats>({
    totalUsers: 0, newUsers: 0, activeUsers: 0,
    totalConversations: 0, tokens: 0, brainPublished: false,
  });

  useEffect(() => {
    (async () => {
      setLoading(true);
      const days = PERIODS[period] ?? 30;
      const since = new Date(Date.now() - days * 86400000).toISOString();
      const since7 = new Date(Date.now() - 7 * 86400000).toISOString();

      const [totalU, newU, convCount, convPeriod, active7, pillars] = await Promise.all([
        supabase.from("profiles").select("*", { count: "exact", head: true }),
        supabase.from("profiles").select("*", { count: "exact", head: true }).gte("created_at", since),
        supabase.from("conversations").select("*", { count: "exact", head: true }).gte("created_at", since),
        supabase.from("conversations").select("tokens").gte("created_at", since),
        supabase.from("conversations").select("user_id").gte("created_at", since7),
        supabase.from("brain_pillars").select("id, published"),
      ]);

      const tokens = (convPeriod.data ?? []).reduce((s, r) => s + (r.tokens ?? 0), 0);
      const activeSet = new Set((active7.data ?? []).map(r => r.user_id));
      const brainPublished = (pillars.data ?? []).some(p => p.published && p.published.trim().length > 0);

      setStats({
        totalUsers: totalU.count ?? 0,
        newUsers: newU.count ?? 0,
        activeUsers: activeSet.size,
        totalConversations: convCount.count ?? 0,
        tokens,
        brainPublished,
      });
      setLoading(false);
    })();
  }, [period]);

  const v = (n: number) => loading ? "…" : n.toLocaleString("pt-BR");

  const cards = [
    { label: "Total de Usuários",    value: v(stats.totalUsers),         sub: "cadastrados",            icon: Users,         color: "#6B5744" },
    { label: "Novos Cadastros",      value: v(stats.newUsers),           sub: `no período (${period})`, icon: TrendingUp,    color: "#7A6552" },
    { label: "Usuários Ativos",      value: v(stats.activeUsers),        sub: "últimos 7 dias",         icon: Users,         color: "#5A7A6A" },
    { label: "Receita Mensal (MRR)", value: "—",                         sub: "Aguardando Stripe",      icon: DollarSign,    color: "#7A6A3A" },
    { label: "Conversas Totais",     value: v(stats.totalConversations), sub: `no período (${period})`, icon: MessageSquare, color: "#6A5A7A" },
    { label: "Tokens Consumidos",    value: v(stats.tokens),             sub: `no período (${period})`, icon: Zap,           color: "#7A5A5A" },
    { label: "Custo de IA",          value: "R$ 0,00",                   sub: "Workers AI (grátis)",    icon: DollarSign,    color: "#7A6552" },
    { label: "Versão do Cérebro",    value: loading ? "…" : (stats.brainPublished ? "1.0" : "0.1"), sub: stats.brainPublished ? "publicado" : "rascunho", icon: Brain, color: "#5A6A7A" },
  ];

  const alerts: string[] = [];
  if (!loading && !stats.brainPublished)
    alerts.push("Cérebro ainda não publicado — publique os pilares em Cérebro.");
  if (!loading)
    alerts.push("Nenhum plano de assinatura publicado — configure em Assinaturas.");

  return (
    <AdminShell>
      <div className="admin-page">
        <div className="admin-page-header">
          <div>
            <h1 className="admin-page-title">Dashboard</h1>
            <p className="admin-page-sub">Visão geral do OVELHA</p>
          </div>
          <div className="admin-period-select" style={{ position: "relative" }}>
            <button className="admin-select-btn" onClick={() => setOpen(o => !o)}>
              {period} <ChevronDown size={14} />
            </button>
            {open && (
              <div className="admin-dropdown">
                {Object.keys(PERIODS).map(p => (
                  <button key={p} className={`admin-dropdown-item${p === period ? " admin-dropdown-item--active" : ""}`}
                    onClick={() => { setPeriod(p); setOpen(false); }}>
                    {p}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Alertas */}
        {alerts.length > 0 && (
          <div className="admin-alerts">
            {alerts.map((msg, i) => (
              <div key={i} className="admin-alert admin-alert--warn">
                <AlertTriangle size={15} /> {msg}
              </div>
            ))}
          </div>
        )}

        {/* Métricas */}
        <div className="admin-cards">
          {cards.map(({ label, value, sub, icon: Icon, color }) => (
            <div key={label} className="admin-card">
              <div className="admin-card-top">
                <div className="admin-card-icon" style={{ background: color + "20", color }}>
                  <Icon size={18} />
                </div>
                <MiniChart color={color} />
              </div>
              <p className="admin-card-value">{value}</p>
              <p className="admin-card-label">{label}</p>
              <p className="admin-card-sub">{sub}</p>
            </div>
          ))}
        </div>

        {/* Gráfico placeholder */}
        <div className="admin-chart-card">
          <h2 className="admin-section-title">Evolução de Usuários</h2>
          <div className="admin-chart-placeholder">
            <Brain size={32} style={{ color: "var(--admin-muted)" }} />
            <p>{stats.totalUsers > 0 ? `${stats.totalUsers} usuário(s) cadastrado(s)` : "Nenhum usuário cadastrado ainda"}</p>
          </div>
        </div>

        <div className="admin-two-col">
          <div className="admin-chart-card">
            <h2 className="admin-section-title">Planos e Assinaturas</h2>
            <div className="admin-chart-placeholder" style={{ height: 140 }}>
              <p>Aguardando integração com Stripe / provedor de pagamento</p>
            </div>
          </div>
          <div className="admin-chart-card">
            <h2 className="admin-section-title">Consumo de IA</h2>
            <div className="admin-chart-placeholder" style={{ height: 140 }}>
              <p>{stats.tokens > 0 ? `${stats.tokens.toLocaleString("pt-BR")} tokens no período` : "Nenhum consumo de IA no período"}</p>
            </div>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
