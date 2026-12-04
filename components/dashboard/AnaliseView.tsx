"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { useAuth } from "@/lib/auth-context";
import { DASHBOARD_SWR_OPTIONS } from "@/lib/dashboard-swr";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarRange,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  getDashboardAnalise,
  type AcumuladoPreset,
  type AnaliseMode,
  type AnaliseResponseData,
  type DiagnosticoTag,
  type ProdutoOfensorRow,
} from "@/app/actions/dashboard-analise";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Carousel } from "@/components/dash/Carousel";

function getClosedMonthKey(offsetFromCurrent: number): string {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetFromCurrent, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function brl2(v: number): string {
  return Number(v || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function pct2(v: number): string {
  return `${Number(v || 0).toFixed(2).replace(".", ",")}%`;
}

function pct1(v: number): string {
  return `${Number(v || 0).toFixed(1).replace(".", ",")}%`;
}

function num2(v: number): string {
  return Number(v || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

const TAG_META: Record<DiagnosticoTag, { label: string; className: string }> = {
  superproducao: {
    label: "Superprodução",
    className: "bg-rose-500/10 text-rose-400 border-rose-500/20",
  },
  preco_alto: {
    label: "Preço +Alto",
    className: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  },
  conservacao: {
    label: "Conservação",
    className: "bg-orange-500/10 text-orange-400 border-orange-500/20",
  },
  queda_demanda: {
    label: "Queda Demanda",
    className: "bg-sky-500/10 text-sky-400 border-sky-500/20",
  },
  atencao: {
    label: "Monitorar",
    className: "bg-white/5 text-slate-300 border-white/10",
  },
};

const SEVERIDADE_DOT: Record<string, string> = {
  critico: "bg-rose-500",
  atencao: "bg-amber-500",
  positivo: "bg-emerald-500",
  info: "bg-sky-500",
};

type ProductSort = "prejuizo" | "alta" | "pct_venda";
const PAGE_CHUNK = 15;

export function AnaliseView() {
  const { activeLojaId } = useAuth();
  const defaultMesA = useMemo(() => getClosedMonthKey(-1), []);
  const defaultMesB = useMemo(() => getClosedMonthKey(-2), []);

  const [mode, setMode] = useState<AnaliseMode>("comparativo");
  const [mesA, setMesA] = useState<string>(defaultMesA);
  const [mesB, setMesB] = useState<string>(defaultMesB);
  const [acumuladoPreset, setAcumuladoPreset] = useState<AcumuladoPreset>("tudo");
  const [customStart, setCustomStart] = useState<string>(`${defaultMesB}-01`);
  const [customEnd, setCustomEnd] = useState<string>(() => {
    const [y, m] = defaultMesA.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return `${defaultMesA}-${String(lastDay).padStart(2, "0")}`;
  });

  const [weekdayMetric, setWeekdayMetric] = useState<"pctPerda" | "perdaTotal">("pctPerda");
  const [productSort, setProductSort] = useState<ProductSort>("prejuizo");
  const [productSearch, setProductSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_CHUNK);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

  const { data, isLoading, isValidating, error, mutate } = useSWR<AnaliseResponseData>(
    [
      "dashboard_analise",
      activeLojaId ?? "all",
      mode,
      mesA,
      mesB,
      acumuladoPreset,
      customStart,
      customEnd,
    ],
    async () => {
      const res = await getDashboardAnalise({
        mode,
        mesA,
        mesB,
        acumuladoPreset,
        dataInicio: customStart,
        dataFim: customEnd,
      });
      if (!res.success) throw new Error(res.error);
      return res.data;
    },
    DASHBOARD_SWR_OPTIONS
  );

  const openIrisWithPrompt = (prompt: string) => {
    window.dispatchEvent(new CustomEvent("open-ai-assistant", { detail: { prompt } }));
  };

  const handleDeepDiveGlobal = () => {
    if (!data) {
      openIrisWithPrompt("Faça uma análise completa de faturamento e perdas do último mês fechado.");
      return;
    }
    const { resumoA, resumoB } = data;
    if (mode === "comparativo" && resumoB) {
      openIrisWithPrompt(
        `Analise em profundidade o comparativo entre ${resumoB.label} (faturamento ${brl2(resumoB.faturamento)}, perda ${brl2(resumoB.custoPerda)} / ${pct2(resumoB.pctPerdaSobreVenda)}) e ${resumoA.label} (faturamento ${brl2(resumoA.faturamento)}, perda ${brl2(resumoA.custoPerda)} / ${pct2(resumoA.pctPerdaSobreVenda)}). Explique as possíveis causas (preço, volume, superprodução e conservação) e o plano de ação.`
      );
    } else {
      openIrisWithPrompt(
        `Analise o desempenho acumulado de ${resumoA.inicio.split("-").reverse().join("/")} a ${resumoA.fim.split("-").reverse().join("/")} (faturamento ${brl2(resumoA.faturamento)}, custo de perdas ${brl2(resumoA.custoPerda)}, índice ${pct2(resumoA.pctPerdaSobreVenda)}). Aponte os principais gargalos por motivo e produto e recomende ações práticas.`
      );
    }
  };

  const handleDeepDiveProduct = (p: ProdutoOfensorRow) => {
    if (!data) return;
    const { resumoA, resumoB } = data;
    if (mode === "comparativo" && resumoB) {
      openIrisWithPrompt(
        `Analise o produto "${p.nome}" (código ${p.codigo}) comparando ${resumoB.label} vs ${resumoA.label}: perda foi de ${brl2(p.custoPerdaB)} para ${brl2(p.custoPerdaA)}, venda de ${brl2(p.vendaB)} para ${brl2(p.vendaA)}, motivo principal "${p.principalMotivo}". O que explica essa variação e o que ajustar na produção/preço?`
      );
    } else {
      openIrisWithPrompt(
        `Analise o produto "${p.nome}" (código ${p.codigo}) no período ${resumoA.label}: perda total de ${brl2(p.custoPerdaA)} (${num2(p.qtdPerdaA)} ${p.unidade}), venda de ${brl2(p.vendaA)}, motivo principal "${p.principalMotivo}". Quais ações tomar?`
      );
    }
  };

  const sortedProducts = useMemo(() => {
    if (!data?.produtos) return [];
    const q = productSearch.trim().toLowerCase();
    const filtered = q
      ? data.produtos.filter(
          (p) =>
            p.nome.toLowerCase().includes(q) ||
            p.codigo.toLowerCase().includes(q) ||
            p.principalMotivo.toLowerCase().includes(q)
        )
      : data.produtos;

    return [...filtered].sort((a, b) => {
      if (productSort === "alta") return b.deltaPerdaR$ - a.deltaPerdaR$;
      if (productSort === "pct_venda") {
        return (b.pctPerdaSobreVenda ?? -1) - (a.pctPerdaSobreVenda ?? -1);
      }
      return b.custoPerdaA - a.custoPerdaA;
    });
  }, [data?.produtos, productSearch, productSort]);

  useEffect(() => {
    setVisibleCount(PAGE_CHUNK);
    if (tableScrollRef.current) {
      tableScrollRef.current.scrollTop = 0;
    }
  }, [productSort, productSearch, mode, mesA, mesB, acumuladoPreset, activeLojaId]);

  const visibleProducts = useMemo(
    () => sortedProducts.slice(0, visibleCount),
    [sortedProducts, visibleCount]
  );

  useEffect(() => {
    const root = tableScrollRef.current;
    const sentinel = loadMoreSentinelRef.current;
    if (!root || !sentinel || visibleCount >= sortedProducts.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(prev + PAGE_CHUNK, sortedProducts.length));
        }
      },
      { root, rootMargin: "120px" }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [visibleCount, sortedProducts.length]);

  const resumoA = data?.resumoA;
  const resumoB = data?.resumoB ?? null;
  const isComparativo = mode === "comparativo" && resumoB !== null;

  const fatDeltaPct =
    isComparativo && resumoA && resumoB && resumoB.faturamento > 0
      ? ((resumoA.faturamento - resumoB.faturamento) / resumoB.faturamento) * 100
      : null;

  const perdaDeltaPct =
    isComparativo && resumoA && resumoB && resumoB.custoPerda > 0
      ? ((resumoA.custoPerda - resumoB.custoPerda) / resumoB.custoPerda) * 100
      : null;

  const pctPerdaDeltaPP =
    isComparativo && resumoA && resumoB
      ? resumoA.pctPerdaSobreVenda - resumoB.pctPerdaSobreVenda
      : null;

  const mediaDiariaDeltaPct =
    isComparativo && resumoA && resumoB && resumoB.mediaDiaria > 0
      ? ((resumoA.mediaDiaria - resumoB.mediaDiaria) / resumoB.mediaDiaria) * 100
      : null;

  const maxMotivoCusto = useMemo(() => {
    if (!data?.motivos.length) return 1;
    return Math.max(...data.motivos.map((m) => m.custoA), 1);
  }, [data?.motivos]);

  const lossToneClass = !resumoA
    ? "text-foreground"
    : resumoA.pctPerdaSobreVenda <= 2
      ? "text-positive"
      : resumoA.pctPerdaSobreVenda <= 3
        ? "text-warning"
        : "text-negative";

  return (
    <div className="space-y-6">
      {/* Barra de Filtros Compacta */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Toggle Comparativo vs Acumulado */}
          <div className="flex items-center gap-1 rounded-lg bg-surface p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode("comparativo")}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                mode === "comparativo"
                  ? "bg-surface-3 text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Comparativo Mensal
            </button>
            <button
              type="button"
              onClick={() => setMode("acumulado")}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                mode === "acumulado"
                  ? "bg-surface-3 text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Acumulado
            </button>
          </div>

          {mode === "comparativo" ? (
            <div className="flex flex-wrap items-center gap-2">
              <Select value={mesA} onValueChange={setMesA}>
                <SelectTrigger className="h-8 w-40 text-xs bg-surface border-0">
                  <SelectValue placeholder="Mês principal" />
                </SelectTrigger>
                <SelectContent>
                  {(data?.availableMonths || [
                    { key: mesA, label: mesA },
                    { key: mesB, label: mesB },
                  ]).map((m) => (
                    <SelectItem key={`a-${m.key}`} value={m.key}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="text-xs text-muted-foreground">vs.</span>
              <Select value={mesB} onValueChange={setMesB}>
                <SelectTrigger className="h-8 w-40 text-xs bg-surface border-0">
                  <SelectValue placeholder="Mês anterior" />
                </SelectTrigger>
                <SelectContent>
                  {(data?.availableMonths || [
                    { key: mesA, label: mesA },
                    { key: mesB, label: mesB },
                  ]).map((m) => (
                    <SelectItem key={`b-${m.key}`} value={m.key}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg bg-surface p-0.5 text-xs">
                {(
                  [
                    { id: "3m", label: "3 meses" },
                    { id: "6m", label: "6 meses" },
                    { id: "tudo", label: "Todo período" },
                    { id: "custom", label: "Personalizado" },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setAcumuladoPreset(preset.id)}
                    className={`rounded-md px-2.5 py-1.5 transition-colors ${
                      acumuladoPreset === preset.id
                        ? "bg-surface-3 text-foreground font-medium"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              {acumuladoPreset === "custom" && (
                <div className="flex items-center gap-1.5 text-xs">
                  <CalendarRange className="h-3.5 w-3.5 text-muted-foreground" />
                  <input
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="h-8 rounded-md bg-surface px-2 text-xs text-foreground outline-none"
                  />
                  <span className="text-muted-foreground">até</span>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="h-8 rounded-md bg-surface px-2 text-xs text-foreground outline-none"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => void mutate()}
            disabled={isValidating}
            className="h-8 w-8 rounded-lg bg-surface hover:bg-surface-2 text-muted-foreground hover:text-foreground"
            title="Atualizar dados agora"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isValidating ? "animate-spin" : ""}`} />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleDeepDiveGlobal}
            className="h-8 gap-1.5 rounded-lg text-xs border-white/10 bg-surface hover:bg-surface-2"
          >
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            Aprofundar com a Iris
          </Button>
        </div>
      </div>

      {isLoading && !data ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3 bg-surface rounded-xl">
          <Loader2 className="h-7 w-7 animate-spin text-primary" />
          <p className="text-xs text-muted-foreground">
            Consolidando faturamento, perdas e diagnósticos...
          </p>
        </div>
      ) : error ? (
        <div className="rounded-xl bg-surface p-6 text-center space-y-2">
          <AlertTriangle className="h-6 w-6 text-rose-400 mx-auto" />
          <p className="text-sm font-medium">Não foi possível carregar a análise</p>
          <p className="text-xs text-muted-foreground">
            Verifique sua conexão e tente atualizar o período.
          </p>
        </div>
      ) : !data || !resumoA ? null : (
        <>
          {/* Bloco 1 — 4 KPIs Executivos */}
          <section>
            <Carousel gridClass="md:grid-cols-2 lg:grid-cols-4">
              {[
                <div key="fat" className="rounded-xl bg-surface px-4 py-3.5 h-full">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Faturamento · {resumoA.label}
                  </p>
                  <p className="mt-1.5 text-[22px] font-semibold leading-none tabular-nums md:text-2xl text-foreground">
                    {brl2(resumoA.faturamento)}
                  </p>
                  <div className="mt-2 flex items-center gap-1.5 text-[11px]">
                    {fatDeltaPct !== null && (
                      <span
                        className={`inline-flex items-center gap-0.5 tabular-nums ${
                          fatDeltaPct >= 0 ? "text-positive" : "text-negative"
                        }`}
                      >
                        {fatDeltaPct >= 0 ? (
                          <ArrowUpRight className="h-3 w-3" />
                        ) : (
                          <ArrowDownRight className="h-3 w-3" />
                        )}
                        {pct1(Math.abs(fatDeltaPct))}
                      </span>
                    )}
                    <span className="truncate text-muted-foreground">
                      média {brl2(resumoA.mediaDiaria)}/dia · {resumoA.diasAlimentados}d
                    </span>
                  </div>
                </div>,

                <div key="perda" className="rounded-xl bg-surface px-4 py-3.5 h-full">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Custo de Perdas
                  </p>
                  <p className="mt-1.5 text-[22px] font-semibold leading-none tabular-nums md:text-2xl text-warning">
                    {brl2(resumoA.custoPerda)}
                  </p>
                  <div className="mt-2 flex items-center gap-1.5 text-[11px]">
                    {perdaDeltaPct !== null && (
                      <span
                        className={`inline-flex items-center gap-0.5 tabular-nums ${
                          perdaDeltaPct <= 0 ? "text-positive" : "text-negative"
                        }`}
                      >
                        {perdaDeltaPct > 0 ? (
                          <ArrowUpRight className="h-3 w-3" />
                        ) : (
                          <ArrowDownRight className="h-3 w-3" />
                        )}
                        {pct1(Math.abs(perdaDeltaPct))}
                      </span>
                    )}
                    <span className="truncate text-muted-foreground">
                      venda {brl2(resumoA.vendaPerda)} · {resumoA.totalEventos} reg.
                    </span>
                  </div>
                </div>,

                <div key="pct" className="rounded-xl bg-surface px-4 py-3.5 h-full">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    % Perda s/ Faturamento
                  </p>
                  <p
                    className={`mt-1.5 text-[22px] font-semibold leading-none tabular-nums md:text-2xl ${lossToneClass}`}
                  >
                    {pct2(resumoA.pctPerdaSobreVenda)}
                  </p>
                  <div className="mt-2 flex items-center gap-1.5 text-[11px]">
                    {pctPerdaDeltaPP !== null && (
                      <span
                        className={`inline-flex items-center gap-0.5 tabular-nums ${
                          pctPerdaDeltaPP <= 0 ? "text-positive" : "text-negative"
                        }`}
                      >
                        {pctPerdaDeltaPP > 0 ? (
                          <ArrowUpRight className="h-3 w-3" />
                        ) : (
                          <ArrowDownRight className="h-3 w-3" />
                        )}
                        {pctPerdaDeltaPP >= 0 ? "+" : ""}
                        {pctPerdaDeltaPP.toFixed(2).replace(".", ",")} p.p.
                      </span>
                    )}
                    <span className="truncate text-muted-foreground">meta: até 3,0%</span>
                  </div>
                </div>,

                isComparativo && data.impactoResultado !== null ? (
                  <div key="impacto" className="rounded-xl bg-surface px-4 py-3.5 h-full">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      Impacto no Resultado
                    </p>
                    <p
                      className={`mt-1.5 text-[22px] font-semibold leading-none tabular-nums md:text-2xl ${
                        data.impactoResultado >= 0 ? "text-positive" : "text-negative"
                      }`}
                    >
                      {data.impactoResultado >= 0 ? "+" : ""}
                      {brl2(data.impactoResultado)}
                    </p>
                    <div className="mt-2 flex items-center gap-1.5 text-[11px]">
                      <span className="truncate text-muted-foreground">
                        variação venda + variação perda
                      </span>
                    </div>
                  </div>
                ) : (
                  <div key="volume" className="rounded-xl bg-surface px-4 py-3.5 h-full">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      Volume Descartado
                    </p>
                    <p className="mt-1.5 text-[22px] font-semibold leading-none tabular-nums md:text-2xl text-foreground">
                      {num2(resumoA.qtdDescartada)}{" "}
                      <span className="text-xs font-normal text-muted-foreground">kg / un</span>
                    </p>
                    <div className="mt-2 flex items-center gap-1.5 text-[11px]">
                      <span className="truncate text-muted-foreground">
                        {resumoA.totalEventos} eventos no período
                      </span>
                    </div>
                  </div>
                ),
              ]}
            </Carousel>
          </section>

          {resumoA.faturamento === 0 && resumoA.totalEventos === 0 ? (
            <div className="rounded-xl bg-surface p-10 text-center space-y-2">
              <p className="text-sm font-medium">Sem dados para o período selecionado</p>
              <p className="text-xs text-muted-foreground">
                Importe planilhas de vendas ou selecione outro mês nos filtros acima.
              </p>
            </div>
          ) : (
            <>
              {/* Bloco 2 — Diagnóstico Automático ("Por que aconteceu?") */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[13px] font-medium text-foreground">
                    Diagnóstico automático · Por que aconteceu?
                  </h2>
                  {isLoading && (
                    <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Loader2 className="h-3 w-3 animate-spin" /> Atualizando...
                    </span>
                  )}
                </div>

                <div className="grid gap-2.5 md:grid-cols-2">
                  {data.diagnosticos.map((card) => (
                    <div
                      key={card.id}
                      className="rounded-xl bg-surface p-4 flex flex-col justify-between gap-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`h-2 w-2 rounded-full shrink-0 ${
                              SEVERIDADE_DOT[card.severidade] || "bg-slate-400"
                            }`}
                          />
                          <h3 className="text-[13px] font-medium text-foreground truncate">
                            {card.titulo}
                          </h3>
                        </div>
                        <span className="text-[11px] font-medium tabular-nums text-foreground/90 bg-white/5 px-2 py-0.5 rounded shrink-0">
                          {card.destaque}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {card.resumo}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Ponte Preço × Volume (apenas em Comparativo com itens comparáveis) */}
                {isComparativo && data.bridge && data.bridge.itensComparaveis > 0 && (
                  <div className="rounded-xl bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <span className="font-medium text-foreground">
                        Decomposição da Venda ({data.bridge.itensComparaveis} itens comparáveis):
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-5 tabular-nums">
                      <div className="flex items-center gap-1.5">
                        <span className="text-muted-foreground">Efeito Volume:</span>
                        <span
                          className={`font-medium inline-flex items-center gap-0.5 ${
                            data.bridge.efeitoVolume >= 0 ? "text-positive" : "text-negative"
                          }`}
                        >
                          {data.bridge.efeitoVolume >= 0 ? (
                            <TrendingUp className="h-3 w-3" />
                          ) : (
                            <TrendingDown className="h-3 w-3" />
                          )}
                          {data.bridge.efeitoVolume >= 0 ? "+" : ""}
                          {brl2(data.bridge.efeitoVolume)} ({data.bridge.variacaoVolumePct >= 0 ? "+" : ""}
                          {pct1(data.bridge.variacaoVolumePct)})
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-muted-foreground">Efeito Preço:</span>
                        <span
                          className={`font-medium ${
                            data.bridge.efeitoPreco >= 0 ? "text-positive" : "text-negative"
                          }`}
                        >
                          {data.bridge.efeitoPreco >= 0 ? "+" : ""}
                          {brl2(data.bridge.efeitoPreco)} ({data.bridge.variacaoPrecoPct >= 0 ? "+" : ""}
                          {pct1(data.bridge.variacaoPrecoPct)})
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-muted-foreground">Mix / Outros:</span>
                        <span className="font-medium text-slate-300">
                          {data.bridge.efeitoMix >= 0 ? "+" : ""}
                          {brl2(data.bridge.efeitoMix)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </section>

              {/* Bloco 3 — Evolução Mensal (6 meses) + Motivos de Perda */}
              <section className="grid gap-2.5 lg:grid-cols-12">
                <div className="rounded-xl bg-surface p-4 lg:col-span-7">
                  <div className="mb-3 flex items-baseline justify-between gap-2">
                    <h2 className="text-[13px] font-medium">
                      Evolução mensal · Perda (R$) × % s/ Venda
                    </h2>
                    <span className="text-[11px] text-muted-foreground">
                      últimos 6 meses · meta 3%
                    </span>
                  </div>
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        data={data.evolucaoMensal}
                        margin={{ top: 8, right: 8, bottom: 0, left: -6 }}
                      >
                        <CartesianGrid stroke="var(--surface-3)" vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          yAxisId="left"
                          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                          width={46}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={(val: number) =>
                            val >= 1000 ? `${(val / 1000).toFixed(1)}k` : String(Math.round(val))
                          }
                        />
                        <YAxis
                          yAxisId="right"
                          orientation="right"
                          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                          width={38}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={(val: number) => `${val.toFixed(1)}%`}
                        />
                        <Tooltip
                          cursor={{ fill: "rgba(255,255,255,0.04)" }}
                          contentStyle={{
                            background: "#0f172a",
                            border: "1px solid #1e293b",
                            borderRadius: 10,
                            fontSize: 12,
                            color: "#f1f5f9",
                          }}
                          formatter={(value: unknown, name: unknown) => {
                            const v = Number(value ?? 0);
                            const label = String(name ?? "");
                            if (label === "pctPerda") return [pct2(v), "% Perda s/ Venda"];
                            if (label === "custoPerda") return [brl2(v), "Custo de Perda"];
                            return [brl2(v), label];
                          }}
                          labelFormatter={(label, payload) => {
                            const row = payload?.[0]?.payload as
                              | { faturamento?: number }
                              | undefined;
                            return row?.faturamento
                              ? `${label} · Faturamento: ${brl2(row.faturamento)}`
                              : String(label);
                          }}
                        />
                        <ReferenceLine
                          yAxisId="right"
                          y={3}
                          stroke="#f59e0b"
                          strokeDasharray="4 4"
                          strokeOpacity={0.7}
                        />
                        <Bar
                          yAxisId="left"
                          dataKey="custoPerda"
                          name="custoPerda"
                          fill="var(--chart-3)"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={36}
                        />
                        <Line
                          yAxisId="right"
                          type="monotone"
                          dataKey="pctPerda"
                          name="pctPerda"
                          stroke="var(--chart-1)"
                          strokeWidth={2}
                          dot={{ r: 3, fill: "var(--chart-1)" }}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Motivos de Perda */}
                <div className="rounded-xl bg-surface p-4 lg:col-span-5 flex flex-col">
                  <div className="mb-3 flex items-baseline justify-between gap-2">
                    <h2 className="text-[13px] font-medium">Principais motivos de perda</h2>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      conservação: {pct1(data.conservacaoSharePct)}
                    </span>
                  </div>

                  {data.motivos.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground py-12">
                      Sem registros de perda no período.
                    </div>
                  ) : (
                    <div className="space-y-3 overflow-y-auto max-h-60 pr-1">
                      {data.motivos.slice(0, 7).map((m) => {
                        const widthPct = Math.max(4, (m.custoA / maxMotivoCusto) * 100);
                        return (
                          <div key={m.motivo} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-foreground truncate">
                                {m.motivo}
                              </span>
                              <div className="flex items-center gap-2 shrink-0 tabular-nums">
                                {isComparativo && m.deltaR$ !== 0 && (
                                  <span
                                    className={`text-[11px] ${
                                      m.deltaR$ > 0 ? "text-negative" : "text-positive"
                                    }`}
                                  >
                                    {m.deltaR$ > 0 ? "+" : ""}
                                    {brl2(m.deltaR$)}
                                  </span>
                                )}
                                <span className="font-semibold text-foreground">
                                  {brl2(m.custoA)}
                                </span>
                                <span className="text-[11px] text-muted-foreground w-11 text-right">
                                  {pct1(m.pctDoTotalA)}
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-white/5 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-chart-3/80"
                                style={{ width: `${widthPct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>

              {/* Bloco 4 — Padrão por Dia da Semana + Comparativo Direto */}
              <section className="grid gap-2.5 lg:grid-cols-12">
                <div
                  className={`rounded-xl bg-surface p-4 ${
                    isComparativo ? "lg:col-span-7" : "lg:col-span-12"
                  }`}
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[13px] font-medium">Padrão por dia da semana</h2>
                      {data.piorDiaSemana && data.piorDiaSemana.perdaTotal > 0 && (
                        <span className="text-[11px] text-muted-foreground bg-white/5 px-2 py-0.5 rounded">
                          pico: {data.piorDiaSemana.dia} ({brl2(data.piorDiaSemana.perdaTotal)})
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 rounded-md bg-white/5 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setWeekdayMetric("pctPerda")}
                        className={`rounded px-2 py-1 transition-colors ${
                          weekdayMetric === "pctPerda"
                            ? "bg-surface-3 text-foreground font-medium"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        % Perda
                      </button>
                      <button
                        type="button"
                        onClick={() => setWeekdayMetric("perdaTotal")}
                        className={`rounded px-2 py-1 transition-colors ${
                          weekdayMetric === "perdaTotal"
                            ? "bg-surface-3 text-foreground font-medium"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Custo R$
                      </button>
                    </div>
                  </div>
                  <div className="h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={data.diasSemana}
                        margin={{ top: 6, right: 8, bottom: 0, left: -10 }}
                      >
                        <CartesianGrid stroke="var(--surface-3)" vertical={false} />
                        <XAxis
                          dataKey="dia"
                          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                          width={44}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={(val: number) =>
                            weekdayMetric === "pctPerda"
                              ? `${val.toFixed(1)}%`
                              : val >= 1000
                                ? `${(val / 1000).toFixed(1)}k`
                                : String(Math.round(val))
                          }
                        />
                        <Tooltip
                          cursor={{ fill: "rgba(255,255,255,0.04)" }}
                          contentStyle={{
                            background: "#0f172a",
                            border: "1px solid #1e293b",
                            borderRadius: 10,
                            fontSize: 12,
                            color: "#f1f5f9",
                          }}
                          formatter={(value: unknown) => {
                            const v = Number(value ?? 0);
                            return weekdayMetric === "pctPerda"
                              ? [pct2(v), "% Perda s/ Venda"]
                              : [brl2(v), "Perda Total"];
                          }}
                          labelFormatter={(label, payload) => {
                            const row = payload?.[0]?.payload as
                              | { faturamentoMedio?: number; perdaMedia?: number }
                              | undefined;
                            return row
                              ? `${label} · Venda média ${brl2(row.faturamentoMedio || 0)} · Perda média ${brl2(row.perdaMedia || 0)}`
                              : String(label);
                          }}
                        />
                        <Bar
                          dataKey={weekdayMetric}
                          fill="var(--chart-2)"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={42}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {isComparativo && resumoB && (
                  <div className="rounded-xl bg-surface p-4 lg:col-span-5 flex flex-col">
                    <h2 className="text-[13px] font-medium mb-3">Comparativo direto</h2>
                    <div className="overflow-x-auto flex-1">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-muted-foreground border-b border-white/5">
                            <th className="py-2 text-left font-medium">Métrica</th>
                            <th className="py-2 text-right font-medium">{resumoB.label}</th>
                            <th className="py-2 text-right font-medium">{resumoA.label}</th>
                            <th className="py-2 text-right font-medium">Variação</th>
                          </tr>
                        </thead>
                        <tbody className="tabular-nums">
                          <tr>
                            <td className="py-2.5 text-muted-foreground">Faturamento</td>
                            <td className="py-2.5 text-right">{brl2(resumoB.faturamento)}</td>
                            <td className="py-2.5 text-right font-medium">
                              {brl2(resumoA.faturamento)}
                            </td>
                            <td
                              className={`py-2.5 text-right font-medium ${
                                fatDeltaPct !== null && fatDeltaPct >= 0
                                  ? "text-positive"
                                  : "text-negative"
                              }`}
                            >
                              {fatDeltaPct !== null
                                ? `${fatDeltaPct >= 0 ? "+" : ""}${pct1(fatDeltaPct)}`
                                : "—"}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-2.5 text-muted-foreground">Média/dia</td>
                            <td className="py-2.5 text-right">{brl2(resumoB.mediaDiaria)}</td>
                            <td className="py-2.5 text-right font-medium">
                              {brl2(resumoA.mediaDiaria)}
                            </td>
                            <td
                              className={`py-2.5 text-right font-medium ${
                                mediaDiariaDeltaPct !== null && mediaDiariaDeltaPct >= 0
                                  ? "text-positive"
                                  : "text-negative"
                              }`}
                            >
                              {mediaDiariaDeltaPct !== null
                                ? `${mediaDiariaDeltaPct >= 0 ? "+" : ""}${pct1(mediaDiariaDeltaPct)}`
                                : "—"}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-2.5 text-muted-foreground">Custo Perda</td>
                            <td className="py-2.5 text-right">{brl2(resumoB.custoPerda)}</td>
                            <td className="py-2.5 text-right font-medium">
                              {brl2(resumoA.custoPerda)}
                            </td>
                            <td
                              className={`py-2.5 text-right font-medium ${
                                perdaDeltaPct !== null && perdaDeltaPct <= 0
                                  ? "text-positive"
                                  : "text-negative"
                              }`}
                            >
                              {perdaDeltaPct !== null
                                ? `${perdaDeltaPct >= 0 ? "+" : ""}${pct1(perdaDeltaPct)}`
                                : "—"}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-2.5 text-muted-foreground">% Perda</td>
                            <td className="py-2.5 text-right">
                              {pct2(resumoB.pctPerdaSobreVenda)}
                            </td>
                            <td className="py-2.5 text-right font-medium">
                              {pct2(resumoA.pctPerdaSobreVenda)}
                            </td>
                            <td
                              className={`py-2.5 text-right font-medium ${
                                pctPerdaDeltaPP !== null && pctPerdaDeltaPP <= 0
                                  ? "text-positive"
                                  : "text-negative"
                              }`}
                            >
                              {pctPerdaDeltaPP !== null
                                ? `${pctPerdaDeltaPP >= 0 ? "+" : ""}${pctPerdaDeltaPP
                                    .toFixed(2)
                                    .replace(".", ",")} p.p.`
                                : "—"}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-2.5 text-muted-foreground">Registros</td>
                            <td className="py-2.5 text-right">{resumoB.totalEventos}</td>
                            <td className="py-2.5 text-right font-medium">
                              {resumoA.totalEventos}
                            </td>
                            <td className="py-2.5 text-right text-muted-foreground">
                              {resumoA.totalEventos - resumoB.totalEventos >= 0 ? "+" : ""}
                              {resumoA.totalEventos - resumoB.totalEventos}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </section>

              {/* Bloco 5 — Produtos Ofensores */}
              <section className="hidden md:block rounded-xl bg-surface p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[13px] font-medium">
                      Produtos ofensores e diagnóstico por item
                    </h2>
                    <p className="text-[11px] text-muted-foreground">
                      Cruzamento de perda, faturamento, preço médio e motivo dominante
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 rounded-lg bg-white/5 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setProductSort("prejuizo")}
                        className={`rounded px-2.5 py-1 transition-colors ${
                          productSort === "prejuizo"
                            ? "bg-surface-3 text-foreground font-medium"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Maior Prejuízo
                      </button>
                      {isComparativo && (
                        <button
                          type="button"
                          onClick={() => setProductSort("alta")}
                          className={`rounded px-2.5 py-1 transition-colors ${
                            productSort === "alta"
                              ? "bg-surface-3 text-foreground font-medium"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          Maior Alta (Δ)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setProductSort("pct_venda")}
                        className={`rounded px-2.5 py-1 transition-colors ${
                          productSort === "pct_venda"
                            ? "bg-surface-3 text-foreground font-medium"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        % s/ Venda
                      </button>
                    </div>

                    <div className="relative w-48">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                      <Input
                        value={productSearch}
                        onChange={(e) => setProductSearch(e.target.value)}
                        placeholder="Filtrar produto..."
                        className="h-8 pl-8 text-xs bg-white/5 border-0"
                      />
                    </div>
                  </div>
                </div>

                {sortedProducts.length === 0 ? (
                  <p className="py-8 text-center text-xs text-muted-foreground">
                    Nenhum produto com perda encontrado para este filtro.
                  </p>
                ) : (
                  <div className="space-y-2">
                    <div
                      ref={tableScrollRef}
                      className="max-h-[420px] overflow-y-auto overflow-x-auto rounded-lg border border-white/5"
                    >
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 z-10 bg-slate-950/95 backdrop-blur-sm">
                          <tr className="text-muted-foreground border-b border-white/5">
                            <th className="py-2.5 px-2 text-left font-medium">Produto</th>
                            <th className="py-2.5 px-2 text-right font-medium">Venda</th>
                            <th className="py-2.5 px-2 text-right font-medium">Preço Médio</th>
                            <th className="py-2.5 px-2 text-right font-medium">Perda</th>
                            <th className="py-2.5 px-2 text-right font-medium">% s/ Venda</th>
                            <th className="py-2.5 px-2 text-left font-medium">Diagnóstico</th>
                            <th className="py-2.5 px-2 text-right font-medium">Iris</th>
                          </tr>
                        </thead>
                        <tbody className="tabular-nums">
                          {visibleProducts.map((p) => {
                            const tag = TAG_META[p.diagnosticoTag];
                            return (
                              <tr key={p.itemId} className="hover:bg-white/5 transition-colors">
                                <td className="py-2.5 px-2 max-w-[240px]">
                                  <p className="font-medium text-foreground truncate">{p.nome}</p>
                                  <p className="text-[11px] text-muted-foreground truncate">
                                    {p.principalMotivo} · {p.categoria}
                                  </p>
                                </td>
                                <td className="py-2.5 px-2 text-right whitespace-nowrap">
                                  <p className="text-foreground">{brl2(p.vendaA)}</p>
                                  {isComparativo && p.deltaVendaPct !== null && (
                                    <p
                                      className={`text-[11px] ${
                                        p.deltaVendaPct >= 0 ? "text-positive" : "text-negative"
                                      }`}
                                    >
                                      {p.deltaVendaPct >= 0 ? "+" : ""}
                                      {pct1(p.deltaVendaPct)}
                                    </p>
                                  )}
                                </td>
                                <td className="py-2.5 px-2 text-right whitespace-nowrap">
                                  <p className="text-slate-300">
                                    {p.precoMedioA > 0 ? brl2(p.precoMedioA) : "—"}
                                  </p>
                                  {isComparativo && p.deltaPrecoPct !== null && (
                                    <p
                                      className={`text-[11px] ${
                                        p.deltaPrecoPct > 0 ? "text-amber-400" : "text-slate-400"
                                      }`}
                                    >
                                      {p.deltaPrecoPct >= 0 ? "+" : ""}
                                      {pct1(p.deltaPrecoPct)}
                                    </p>
                                  )}
                                </td>
                                <td className="py-2.5 px-2 text-right whitespace-nowrap">
                                  <p className="font-semibold text-foreground">
                                    {brl2(p.custoPerdaA)}
                                  </p>
                                  <p className="text-[11px] text-muted-foreground">
                                    {num2(p.qtdPerdaA)} {p.unidade.toLowerCase()}
                                    {isComparativo && p.deltaPerdaR$ !== 0 && (
                                      <span
                                        className={`ml-1 ${
                                          p.deltaPerdaR$ > 0 ? "text-negative" : "text-positive"
                                        }`}
                                      >
                                        ({p.deltaPerdaR$ > 0 ? "+" : ""}
                                        {brl2(p.deltaPerdaR$)})
                                      </span>
                                    )}
                                  </p>
                                </td>
                                <td className="py-2.5 px-2 text-right whitespace-nowrap">
                                  {p.pctPerdaSobreVenda !== null ? (
                                    <span
                                      className={
                                        p.pctPerdaSobreVenda > 5
                                          ? "text-negative font-medium"
                                          : p.pctPerdaSobreVenda > 3
                                            ? "text-warning"
                                            : "text-slate-300"
                                      }
                                    >
                                      {pct2(p.pctPerdaSobreVenda)}
                                    </span>
                                  ) : (
                                    <span className="text-muted-foreground">—</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-2 whitespace-nowrap">
                                  <Badge
                                    variant="outline"
                                    className={`text-[10px] font-medium h-5 ${tag.className}`}
                                  >
                                    {tag.label}
                                  </Badge>
                                </td>
                                <td className="py-2.5 px-2 text-right">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => handleDeepDiveProduct(p)}
                                    className="h-7 w-7 rounded-lg text-muted-foreground hover:text-primary"
                                    title={`Perguntar à Iris sobre ${p.nome}`}
                                  >
                                    <Sparkles className="h-3.5 w-3.5" />
                                  </Button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      {visibleCount < sortedProducts.length && (
                        <div ref={loadMoreSentinelRef} className="h-4 w-full" />
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground px-1">
                      <span>
                        Exibindo {visibleProducts.length} de {sortedProducts.length} produtos
                      </span>
                      {visibleProducts.length < sortedProducts.length && (
                        <button
                          type="button"
                          onClick={() => setVisibleCount(sortedProducts.length)}
                          className="text-primary hover:underline"
                        >
                          Ver todos
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
