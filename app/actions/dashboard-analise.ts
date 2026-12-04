"use server";

import { unstable_cache } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireServerPermission } from "@/lib/server-permissions";
import {
  DASHBOARD_CACHE_TTL_SECONDS,
  dashboardOwnerTag,
  dashboardStoreTag,
} from "@/lib/dashboard-cache";

export type AnaliseMode = "comparativo" | "acumulado";
export type AcumuladoPreset = "3m" | "6m" | "tudo" | "custom";

export interface AnaliseParams {
  mode: AnaliseMode;
  mesA?: string;
  mesB?: string;
  acumuladoPreset?: AcumuladoPreset;
  dataInicio?: string;
  dataFim?: string;
}

export interface PeriodoResumo {
  label: string;
  inicio: string;
  fim: string;
  faturamento: number;
  diasAlimentados: number;
  mediaDiaria: number;
  custoPerda: number;
  vendaPerda: number;
  pctPerdaSobreVenda: number;
  qtdDescartada: number;
  totalEventos: number;
}

export interface PrecoVolumeBridge {
  efeitoPreco: number;
  efeitoVolume: number;
  efeitoMix: number;
  variacaoPrecoPct: number;
  variacaoVolumePct: number;
  itensComparaveis: number;
}

export interface MotivoAnaliseRow {
  motivo: string;
  custoA: number;
  custoB: number;
  deltaR$: number;
  deltaPct: number | null;
  pctDoTotalA: number;
  qtdA: number;
  eventosA: number;
}

export type DiagnosticoTag =
  | "superproducao"
  | "preco_alto"
  | "conservacao"
  | "queda_demanda"
  | "atencao";

export interface ProdutoOfensorRow {
  itemId: string;
  nome: string;
  codigo: string;
  categoria: string;
  unidade: string;
  custoPerdaA: number;
  custoPerdaB: number;
  deltaPerdaR$: number;
  deltaPerdaPct: number | null;
  qtdPerdaA: number;
  qtdPerdaB: number;
  vendaA: number;
  vendaB: number;
  deltaVendaPct: number | null;
  qtdVendidaA: number;
  qtdVendidaB: number;
  precoMedioA: number;
  precoMedioB: number;
  deltaPrecoPct: number | null;
  pctPerdaSobreVenda: number | null;
  principalMotivo: string;
  diagnosticoTag: DiagnosticoTag;
}

export interface DiaSemanaRow {
  diaIndex: number;
  dia: string;
  faturamentoMedio: number;
  perdaMedia: number;
  perdaTotal: number;
  pctPerda: number;
  diasCount: number;
}

export interface EvolucaoMensalRow {
  mesKey: string;
  label: string;
  faturamento: number;
  custoPerda: number;
  pctPerda: number;
}

export interface DiagnosticoCard {
  id: string;
  titulo: string;
  resumo: string;
  destaque: string;
  severidade: "critico" | "atencao" | "positivo" | "info";
  categoria: "resultado" | "demanda" | "producao" | "conservacao";
}

export interface AnaliseResponseData {
  mode: AnaliseMode;
  mesA: string;
  mesB: string;
  availableMonths: { key: string; label: string }[];
  resumoA: PeriodoResumo;
  resumoB: PeriodoResumo | null;
  impactoResultado: number | null;
  bridge: PrecoVolumeBridge | null;
  motivos: MotivoAnaliseRow[];
  conservacaoSharePct: number;
  produtos: ProdutoOfensorRow[];
  diasSemana: DiaSemanaRow[];
  piorDiaSemana: DiaSemanaRow | null;
  evolucaoMensal: EvolucaoMensalRow[];
  diagnosticos: DiagnosticoCard[];
}

const MESES_LONGOS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const MESES_CURTOS = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

const CONSERVACAO_REGEX = /azed|mofad|duro|vencid|deterior|estrag/i;
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
const WEEKDAY_LABELS: Record<number, string> = {
  0: "Dom",
  1: "Seg",
  2: "Ter",
  3: "Qua",
  4: "Qui",
  5: "Sex",
  6: "Sáb",
};

function formatBRL(v: number): string {
  return Number(v || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function toYearMonth(year: number, month1To12: number): string {
  const d = new Date(Date.UTC(year, month1To12 - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function addMonths(ym: string, deltaMonths: number): string {
  const [y, m] = ym.split("-").map(Number);
  return toYearMonth(y, m + deltaMonths);
}

function formatMonthLong(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) return ym;
  return `${MESES_LONGOS[m - 1]}/${y}`;
}

function formatMonthShort(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) return ym;
  return `${MESES_CURTOS[m - 1]}/${String(y).slice(2)}`;
}

function formatDateBR(iso: string): string {
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function monthBounds(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(y, m - 1, lastDay, 23, 59, 59, 999));
  const queryStart = new Date(start.getTime() - 4 * 60 * 60 * 1000);
  const queryEnd = new Date(end.getTime() + 4 * 60 * 60 * 1000);
  return {
    start,
    end,
    queryStart,
    queryEnd,
    inicioIso: start.toISOString().slice(0, 10),
    fimIso: end.toISOString().slice(0, 10),
  };
}

function customBounds(inicioIso: string, fimIso: string) {
  const start = new Date(`${inicioIso}T00:00:00.000Z`);
  const end = new Date(`${fimIso}T23:59:59.999Z`);
  const queryStart = new Date(start.getTime() - 4 * 60 * 60 * 1000);
  const queryEnd = new Date(end.getTime() + 4 * 60 * 60 * 1000);
  return { start, end, queryStart, queryEnd, inicioIso, fimIso };
}

function safeDeltaPct(a: number, b: number): number | null {
  if (b === 0) return null;
  return ((a - b) / Math.abs(b)) * 100;
}

// Converte timestamp UTC do evento para a data no fuso de Brasília (UTC-3)
function eventoBrasiliaDateStr(dataHora: Date): string {
  const br = new Date(dataHora.getTime() - 3 * 60 * 60 * 1000);
  return br.toISOString().slice(0, 10);
}

interface PeriodStats {
  resumo: PeriodoResumo;
  motivosMap: Map<string, { custo: number; qtd: number; eventos: number }>;
  itemLossMap: Map<
    string,
    {
      custo: number;
      qtd: number;
      motivosCusto: Map<string, number>;
    }
  >;
  itemSalesMap: Map<string, { venda: number; qtd: number }>;
  dailySalesMap: Map<string, number>;
  dailyLossMap: Map<string, number>;
}

async function computePeriodStats(params: {
  ownerId: string;
  lojaFilter: { lojaId?: string };
  start: Date;
  end: Date;
  queryStart: Date;
  queryEnd: Date;
  label: string;
  inicioIso: string;
  fimIso: string;
}): Promise<PeriodStats> {
  const { ownerId, lojaFilter, start, end, queryStart, queryEnd, label, inicioIso, fimIso } =
    params;

  const [vendasHeaders, eventos] = await Promise.all([
    prisma.vendaDiaria.findMany({
      where: {
        ownerId,
        ...lojaFilter,
        data: { gte: queryStart, lte: queryEnd },
      },
      select: { id: true, data: true },
    }),
    prisma.evento.findMany({
      where: {
        ownerId,
        ...lojaFilter,
        dataHora: { gte: queryStart, lte: queryEnd },
        status: { notIn: ["rascunho", "rejeitado"] },
      },
      select: {
        dataHora: true,
        motivo: true,
        quantidade: true,
        custoSnapshot: true,
        precoVendaSnapshot: true,
        itemId: true,
      },
    }),
  ]);

  const validVendas = vendasHeaders.filter((v) => {
    const diaStr = v.data.toISOString().split("T")[0];
    const diaDate = new Date(`${diaStr}T12:00:00.000Z`);
    return diaDate >= start && diaDate <= end;
  });

  const vendaIds = validVendas.map((v) => v.id);
  const vendaDateById = new Map<string, string>(
    validVendas.map((v) => [v.id, v.data.toISOString().split("T")[0]])
  );

  const [vendasPorDiaRaw, vendasPorItemRaw] =
    vendaIds.length > 0
      ? await Promise.all([
          prisma.vendaItem.groupBy({
            by: ["vendaDiariaId"],
            where: { vendaDiariaId: { in: vendaIds } },
            _sum: { valorLiquido: true },
          }),
          prisma.vendaItem.groupBy({
            by: ["itemId"],
            where: { vendaDiariaId: { in: vendaIds } },
            _sum: { quantidade: true, valorLiquido: true },
          }),
        ])
      : [[], []];

  const dailySalesMap = new Map<string, number>();
  let faturamento = 0;

  for (const row of vendasPorDiaRaw) {
    const val = Number(row._sum.valorLiquido ?? 0);
    faturamento += val;
    const diaStr = vendaDateById.get(row.vendaDiariaId);
    if (diaStr) {
      dailySalesMap.set(diaStr, (dailySalesMap.get(diaStr) || 0) + val);
    }
  }

  const itemSalesMap = new Map<string, { venda: number; qtd: number }>();
  for (const row of vendasPorItemRaw) {
    const venda = Number(row._sum.valorLiquido ?? 0);
    const qtd = Number(row._sum.quantidade ?? 0);
    itemSalesMap.set(row.itemId, { venda, qtd });
  }

  let custoPerda = 0;
  let vendaPerda = 0;
  let qtdDescartada = 0;
  let totalEventos = 0;

  const motivosMap = new Map<string, { custo: number; qtd: number; eventos: number }>();
  const itemLossMap = new Map<
    string,
    { custo: number; qtd: number; motivosCusto: Map<string, number> }
  >();
  const dailyLossMap = new Map<string, number>();

  for (const ev of eventos) {
    const d = new Date(ev.dataHora);
    if (d < start || d > end) continue;

    const qtd = Number(ev.quantidade || 0);
    const custo = Number(ev.custoSnapshot || 0) * qtd;
    const precoVenda = Number(ev.precoVendaSnapshot || 0) * qtd;
    const motivo = ev.motivo?.trim() || "Outros";

    custoPerda += custo;
    vendaPerda += precoVenda;
    qtdDescartada += qtd;
    totalEventos += 1;

    const motEntry = motivosMap.get(motivo) || { custo: 0, qtd: 0, eventos: 0 };
    motEntry.custo += custo;
    motEntry.qtd += qtd;
    motEntry.eventos += 1;
    motivosMap.set(motivo, motEntry);

    const diaBr = eventoBrasiliaDateStr(d);
    dailyLossMap.set(diaBr, (dailyLossMap.get(diaBr) || 0) + custo);

    if (ev.itemId) {
      let itEntry = itemLossMap.get(ev.itemId);
      if (!itEntry) {
        itEntry = { custo: 0, qtd: 0, motivosCusto: new Map() };
        itemLossMap.set(ev.itemId, itEntry);
      }
      itEntry.custo += custo;
      itEntry.qtd += qtd;
      itEntry.motivosCusto.set(motivo, (itEntry.motivosCusto.get(motivo) || 0) + custo);
    }
  }

  const diasAlimentados = dailySalesMap.size;
  const mediaDiaria = diasAlimentados > 0 ? faturamento / diasAlimentados : 0;
  const pctPerdaSobreVenda = faturamento > 0 ? (custoPerda / faturamento) * 100 : 0;

  return {
    resumo: {
      label,
      inicio: inicioIso,
      fim: fimIso,
      faturamento,
      diasAlimentados,
      mediaDiaria,
      custoPerda,
      vendaPerda,
      pctPerdaSobreVenda,
      qtdDescartada,
      totalEventos,
    },
    motivosMap,
    itemLossMap,
    itemSalesMap,
    dailySalesMap,
    dailyLossMap,
  };
}

export async function getDashboardAnalise(
  params: AnaliseParams
): Promise<{ success: true; data: AnaliseResponseData } | { success: false; error: string }> {
  try {
    const auth = await requireServerPermission("dashboard:ver");
    if (!auth.success) return { success: false, error: auth.message };
    const session = auth.session;

    const ownerId = session.ownerId;
    const lojaId = session.activeLojaId || null;

    const now = new Date();
    const currentYear = now.getUTCFullYear();
    const currentMonth = now.getUTCMonth() + 1;
    const currentYm = toYearMonth(currentYear, currentMonth);
    const lastClosedMonth = toYearMonth(currentYear, currentMonth - 1);
    const prevClosedMonth = toYearMonth(currentYear, currentMonth - 2);

    const mesA = params.mesA && /^\d{4}-\d{2}$/.test(params.mesA) ? params.mesA : lastClosedMonth;
    const mesB = params.mesB && /^\d{4}-\d{2}$/.test(params.mesB) ? params.mesB : prevClosedMonth;
    const preset: AcumuladoPreset = params.acumuladoPreset || "tudo";
    const dataInicio = params.dataInicio || "";
    const dataFim = params.dataFim || "";

    const getCachedAnalise = unstable_cache(
      async () =>
        computeDashboardAnalise({
          ownerId,
          lojaId,
          currentYear,
          currentMonth,
          lastClosedMonth,
          prevClosedMonth,
          mode: params.mode,
          mesA,
          mesB,
          acumuladoPreset: preset,
          dataInicio,
          dataFim,
        }),
      [
        "dashboard-analise",
        ownerId,
        lojaId || "all",
        currentYm,
        params.mode,
        mesA,
        mesB,
        preset,
        dataInicio,
        dataFim,
      ],
      {
        tags: [dashboardStoreTag(ownerId, lojaId), dashboardOwnerTag(ownerId)],
        revalidate: DASHBOARD_CACHE_TTL_SECONDS,
      }
    );

    const data = await getCachedAnalise();
    return { success: true, data };
  } catch (error) {
    console.error("Erro ao gerar análise gerencial do dashboard:", error);
    return { success: false, error: "Falha ao calcular análise gerencial." };
  }
}

async function computeDashboardAnalise(input: {
  ownerId: string;
  lojaId: string | null;
  currentYear: number;
  currentMonth: number;
  lastClosedMonth: string;
  prevClosedMonth: string;
  mode: AnaliseMode;
  mesA: string;
  mesB: string;
  acumuladoPreset: AcumuladoPreset;
  dataInicio: string;
  dataFim: string;
}): Promise<AnaliseResponseData> {
  const {
    ownerId,
    lojaId,
    currentYear,
    currentMonth,
    lastClosedMonth,
    prevClosedMonth,
    mode,
    mesA,
    mesB,
    acumuladoPreset,
    dataInicio,
    dataFim,
  } = input;

  const lojaFilter: { lojaId?: string } = lojaId ? { lojaId } : {};

  // 1. Descobrir meses disponíveis via SQL agregado (sem varrer todas as linhas)
  const monthsRaw = await prisma.$queryRaw<{ ym: string; min_iso: string | null }[]>`
    SELECT ym, MIN(min_iso) AS min_iso
    FROM (
      SELECT TO_CHAR(data, 'YYYY-MM') AS ym,
             MIN(TO_CHAR(data, 'YYYY-MM-DD')) AS min_iso
      FROM vendas_diarias
      WHERE "ownerId" = ${ownerId}
        ${lojaId ? Prisma.sql`AND "lojaId" = ${lojaId}` : Prisma.empty}
      GROUP BY 1
      UNION ALL
      SELECT TO_CHAR(("dataHora" - INTERVAL '3 hours'), 'YYYY-MM') AS ym,
             MIN(TO_CHAR(("dataHora" - INTERVAL '3 hours'), 'YYYY-MM-DD')) AS min_iso
      FROM eventos
      WHERE "ownerId" = ${ownerId}
        ${lojaId ? Prisma.sql`AND "lojaId" = ${lojaId}` : Prisma.empty}
        AND "status"::text NOT IN ('rascunho', 'rejeitado')
      GROUP BY 1
    ) sub
    GROUP BY ym
  `;

  const monthKeysSet = new Set<string>([lastClosedMonth, prevClosedMonth]);
  let earliestIso: string | null = null;

  for (const row of monthsRaw) {
    if (row.ym && /^\d{4}-\d{2}$/.test(row.ym)) {
      monthKeysSet.add(row.ym);
    }
    if (row.min_iso && (!earliestIso || row.min_iso < earliestIso)) {
      earliestIso = row.min_iso;
    }
  }

  const availableMonths = Array.from(monthKeysSet)
    .sort((a, b) => b.localeCompare(a))
    .map((key) => ({ key, label: formatMonthLong(key) }));

  // 2. Resolver intervalo do Período A (comparativo vs acumulado) e Período B
  let boundsA: ReturnType<typeof monthBounds>;
  let labelA = formatMonthLong(mesA);

  if (mode === "comparativo") {
    boundsA = monthBounds(mesA);
  } else {
    if (acumuladoPreset === "3m") {
      const startYm = addMonths(lastClosedMonth, -2);
      const s = monthBounds(startYm);
      const e = monthBounds(lastClosedMonth);
      boundsA = customBounds(s.inicioIso, e.fimIso);
      labelA = `Últimos 3 meses (${formatMonthShort(startYm)} – ${formatMonthShort(lastClosedMonth)})`;
    } else if (acumuladoPreset === "6m") {
      const startYm = addMonths(lastClosedMonth, -5);
      const s = monthBounds(startYm);
      const e = monthBounds(lastClosedMonth);
      boundsA = customBounds(s.inicioIso, e.fimIso);
      labelA = `Últimos 6 meses (${formatMonthShort(startYm)} – ${formatMonthShort(lastClosedMonth)})`;
    } else if (
      acumuladoPreset === "custom" &&
      dataInicio &&
      dataFim &&
      dataInicio <= dataFim
    ) {
      boundsA = customBounds(dataInicio, dataFim);
      labelA = `${formatDateBR(dataInicio)} a ${formatDateBR(dataFim)}`;
    } else {
      const currentYm = toYearMonth(currentYear, currentMonth);
      const endCurrent = monthBounds(currentYm).fimIso;
      const startIso = earliestIso || monthBounds(addMonths(lastClosedMonth, -5)).inicioIso;
      boundsA = customBounds(startIso, endCurrent);
      labelA = `Acumulado (${formatDateBR(startIso)} a ${formatDateBR(endCurrent)})`;
    }
  }

  const boundsB = mode === "comparativo" ? monthBounds(mesB) : null;

  // 3. Janela de 6 meses para Evolução Mensal
  const trendEndYm = mode === "comparativo" ? mesA : lastClosedMonth;
  const trendMonths = Array.from({ length: 6 }, (_, idx) => addMonths(trendEndYm, idx - 5));
  const trendStartBounds = monthBounds(trendMonths[0]);
  const trendEndBounds = monthBounds(trendMonths[trendMonths.length - 1]);

  const [statsA, statsB, trendVendasRaw, trendEventosRaw] = await Promise.all([
    computePeriodStats({
      ownerId,
      lojaFilter,
      start: boundsA.start,
      end: boundsA.end,
      queryStart: boundsA.queryStart,
      queryEnd: boundsA.queryEnd,
      label: labelA,
      inicioIso: boundsA.inicioIso,
      fimIso: boundsA.fimIso,
    }),
    boundsB
      ? computePeriodStats({
          ownerId,
          lojaFilter,
          start: boundsB.start,
          end: boundsB.end,
          queryStart: boundsB.queryStart,
          queryEnd: boundsB.queryEnd,
          label: formatMonthLong(mesB),
          inicioIso: boundsB.inicioIso,
          fimIso: boundsB.fimIso,
        })
      : Promise.resolve(null),
    prisma.vendaDiaria.findMany({
      where: {
        ownerId,
        ...lojaFilter,
        data: { gte: trendStartBounds.queryStart, lte: trendEndBounds.queryEnd },
      },
      select: { id: true, data: true },
    }),
    prisma.evento.findMany({
      where: {
        ownerId,
        ...lojaFilter,
        dataHora: { gte: trendStartBounds.queryStart, lte: trendEndBounds.queryEnd },
        status: { notIn: ["rascunho", "rejeitado"] },
      },
      select: { dataHora: true, quantidade: true, custoSnapshot: true },
    }),
  ]);

    // 4. Montar Evolução Mensal (6 meses)
    const validTrendVendas = trendVendasRaw.filter((v) => {
      const d = new Date(`${v.data.toISOString().slice(0, 10)}T12:00:00.000Z`);
      return d >= trendStartBounds.start && d <= trendEndBounds.end;
    });
    const trendVendaIds = validTrendVendas.map((v) => v.id);
    const trendVendaSums =
      trendVendaIds.length > 0
        ? await prisma.vendaItem.groupBy({
            by: ["vendaDiariaId"],
            where: { vendaDiariaId: { in: trendVendaIds } },
            _sum: { valorLiquido: true },
          })
        : [];
    const trendMonthByVendaId = new Map(
      validTrendVendas.map((v) => [v.id, v.data.toISOString().slice(0, 7)])
    );

    const trendMap = new Map<string, { faturamento: number; custoPerda: number }>(
      trendMonths.map((m) => [m, { faturamento: 0, custoPerda: 0 }])
    );

    for (const row of trendVendaSums) {
      const mKey = trendMonthByVendaId.get(row.vendaDiariaId);
      const entry = mKey ? trendMap.get(mKey) : undefined;
      if (entry) entry.faturamento += Number(row._sum.valorLiquido ?? 0);
    }

    for (const ev of trendEventosRaw) {
      if (ev.dataHora < trendStartBounds.start || ev.dataHora > trendEndBounds.end) continue;
      const mKey = eventoBrasiliaDateStr(ev.dataHora).slice(0, 7);
      const entry = trendMap.get(mKey);
      if (entry) {
        entry.custoPerda += Number(ev.custoSnapshot || 0) * Number(ev.quantidade || 0);
      }
    }

    const evolucaoMensal: EvolucaoMensalRow[] = trendMonths.map((mesKey) => {
      const val = trendMap.get(mesKey) || { faturamento: 0, custoPerda: 0 };
      return {
        mesKey,
        label: formatMonthShort(mesKey),
        faturamento: val.faturamento,
        custoPerda: val.custoPerda,
        pctPerda: val.faturamento > 0 ? (val.custoPerda / val.faturamento) * 100 : 0,
      };
    });

    // 5. Impacto combinado & Ponte Preço × Volume
    const resumoA = statsA.resumo;
    const resumoB = statsB ? statsB.resumo : null;
    const impactoResultado = resumoB
      ? resumoA.faturamento - resumoB.faturamento - (resumoA.custoPerda - resumoB.custoPerda)
      : null;

    let bridge: PrecoVolumeBridge | null = null;
    if (statsB && resumoB) {
      let efeitoPreco = 0;
      let efeitoVolume = 0;
      let baseMatchedRev = 0;
      let matchedRevAtOldPrice = 0;
      let matchedRevAtNewPrice = 0;
      let itensComparaveis = 0;

      for (const [itemId, sA] of statsA.itemSalesMap.entries()) {
        const sB = statsB.itemSalesMap.get(itemId);
        if (!sB || sA.qtd <= 0 || sB.qtd <= 0) continue;

        const precoA = sA.venda / sA.qtd;
        const precoB = sB.venda / sB.qtd;
        efeitoPreco += (precoA - precoB) * sA.qtd;
        efeitoVolume += (sA.qtd - sB.qtd) * precoB;

        baseMatchedRev += sB.venda;
        matchedRevAtOldPrice += sA.qtd * precoB;
        matchedRevAtNewPrice += sA.venda;
        itensComparaveis += 1;
      }

      const variacaoVolumePct =
        baseMatchedRev > 0
          ? ((matchedRevAtOldPrice - baseMatchedRev) / baseMatchedRev) * 100
          : 0;
      const variacaoPrecoPct =
        matchedRevAtOldPrice > 0
          ? ((matchedRevAtNewPrice - matchedRevAtOldPrice) / matchedRevAtOldPrice) * 100
          : 0;
      const deltaFatTotal = resumoA.faturamento - resumoB.faturamento;
      const efeitoMix = deltaFatTotal - efeitoPreco - efeitoVolume;

      bridge = {
        efeitoPreco,
        efeitoVolume,
        efeitoMix,
        variacaoPrecoPct,
        variacaoVolumePct,
        itensComparaveis,
      };
    }

    // 6. Motivos de Perda
    const allMotivos = new Set<string>([
      ...statsA.motivosMap.keys(),
      ...(statsB ? statsB.motivosMap.keys() : []),
    ]);

    let conservacaoCustoA = 0;
    const motivos: MotivoAnaliseRow[] = Array.from(allMotivos)
      .map((motivo) => {
        const mA = statsA.motivosMap.get(motivo) || { custo: 0, qtd: 0, eventos: 0 };
        const mB = statsB?.motivosMap.get(motivo) || { custo: 0, qtd: 0, eventos: 0 };
        if (CONSERVACAO_REGEX.test(motivo)) conservacaoCustoA += mA.custo;
        return {
          motivo,
          custoA: mA.custo,
          custoB: mB.custo,
          deltaR$: mA.custo - mB.custo,
          deltaPct: statsB ? safeDeltaPct(mA.custo, mB.custo) : null,
          pctDoTotalA: resumoA.custoPerda > 0 ? (mA.custo / resumoA.custoPerda) * 100 : 0,
          qtdA: mA.qtd,
          eventosA: mA.eventos,
        };
      })
      .filter((m) => m.custoA > 0 || m.custoB > 0)
      .sort((a, b) => b.custoA - a.custoA);

    const conservacaoSharePct =
      resumoA.custoPerda > 0 ? (conservacaoCustoA / resumoA.custoPerda) * 100 : 0;

    // 7. Padrão por Dia da Semana (Período A)
    const weekdayAcc = new Map<
      number,
      { faturamento: number; perda: number; datas: Set<string> }
    >(WEEKDAY_ORDER.map((idx) => [idx, { faturamento: 0, perda: 0, datas: new Set() }]));

    const allPeriodoADays = new Set<string>([
      ...statsA.dailySalesMap.keys(),
      ...statsA.dailyLossMap.keys(),
    ]);

    for (const diaIso of allPeriodoADays) {
      const dow = new Date(`${diaIso}T12:00:00.000Z`).getUTCDay();
      const acc = weekdayAcc.get(dow);
      if (!acc) continue;
      acc.datas.add(diaIso);
      acc.faturamento += statsA.dailySalesMap.get(diaIso) || 0;
      acc.perda += statsA.dailyLossMap.get(diaIso) || 0;
    }

    const diasSemana: DiaSemanaRow[] = WEEKDAY_ORDER.map((diaIndex) => {
      const acc = weekdayAcc.get(diaIndex)!;
      const diasCount = acc.datas.size;
      return {
        diaIndex,
        dia: WEEKDAY_LABELS[diaIndex],
        faturamentoMedio: diasCount > 0 ? acc.faturamento / diasCount : 0,
        perdaMedia: diasCount > 0 ? acc.perda / diasCount : 0,
        perdaTotal: acc.perda,
        pctPerda: acc.faturamento > 0 ? (acc.perda / acc.faturamento) * 100 : 0,
        diasCount,
      };
    });

    const diasComDados = diasSemana.filter((d) => d.diasCount > 0);
    const piorDiaSemana =
      diasComDados.length > 0
        ? [...diasComDados].sort((a, b) => b.perdaTotal - a.perdaTotal)[0]
        : null;

    // 8. Produtos Ofensores + Tags de Diagnóstico (busca catálogo apenas dos itens com perda)
    const lossItemIds = new Set<string>([
      ...statsA.itemLossMap.keys(),
      ...(statsB ? statsB.itemLossMap.keys() : []),
    ]);

    const lossIdList = Array.from(lossItemIds);
    const itensCatalogo =
      lossIdList.length > 0
        ? await prisma.item.findMany({
            where: {
              id: { in: lossIdList },
              ownerId,
              ...lojaFilter,
            },
            select: {
              id: true,
              codigoInterno: true,
              nome: true,
              unidade: true,
              categoria: { select: { nome: true } },
            },
          })
        : [];
    const catalogMap = new Map(itensCatalogo.map((it) => [it.id, it]));

    const produtos: ProdutoOfensorRow[] = Array.from(lossItemIds)
      .map((itemId) => {
        const cat = catalogMap.get(itemId);
        const lA = statsA.itemLossMap.get(itemId);
        const lB = statsB?.itemLossMap.get(itemId);
        const sA = statsA.itemSalesMap.get(itemId) || { venda: 0, qtd: 0 };
        const sB = statsB?.itemSalesMap.get(itemId) || { venda: 0, qtd: 0 };

        const custoPerdaA = lA?.custo || 0;
        const custoPerdaB = lB?.custo || 0;
        const deltaPerdaR$ = custoPerdaA - custoPerdaB;
        const deltaPerdaPct = statsB ? safeDeltaPct(custoPerdaA, custoPerdaB) : null;

        const vendaA = sA.venda;
        const vendaB = sB.venda;
        const deltaVendaPct = statsB ? safeDeltaPct(vendaA, vendaB) : null;

        const precoMedioA = sA.qtd > 0 ? sA.venda / sA.qtd : 0;
        const precoMedioB = sB.qtd > 0 ? sB.venda / sB.qtd : 0;
        const deltaPrecoPct =
          statsB && precoMedioB > 0 && precoMedioA > 0
            ? safeDeltaPct(precoMedioA, precoMedioB)
            : null;

        let principalMotivo = "Outros";
        let maxMotivoCusto = -1;
        const motivoSource = lA?.motivosCusto.size ? lA.motivosCusto : lB?.motivosCusto;
        if (motivoSource) {
          for (const [mot, c] of motivoSource.entries()) {
            if (c > maxMotivoCusto) {
              maxMotivoCusto = c;
              principalMotivo = mot;
            }
          }
        }

        const pctPerdaSobreVenda =
          vendaA > 0 ? (custoPerdaA / vendaA) * 100 : null;

        let diagnosticoTag: DiagnosticoTag = "atencao";
        if (
          deltaPrecoPct !== null &&
          deltaPrecoPct >= 5 &&
          deltaVendaPct !== null &&
          deltaVendaPct <= -8
        ) {
          diagnosticoTag = "preco_alto";
        } else if (
          statsB
            ? (deltaPerdaR$ > 0 || (custoPerdaA > 0 && custoPerdaB === 0)) &&
              (deltaVendaPct === null || deltaVendaPct <= 2)
            : pctPerdaSobreVenda !== null && pctPerdaSobreVenda >= 6
        ) {
          diagnosticoTag = "superproducao";
        } else if (CONSERVACAO_REGEX.test(principalMotivo)) {
          diagnosticoTag = "conservacao";
        } else if (deltaVendaPct !== null && deltaVendaPct <= -10) {
          diagnosticoTag = "queda_demanda";
        }

        return {
          itemId,
          nome: cat?.nome || "Item não identificado",
          codigo: cat?.codigoInterno || "-",
          categoria: cat?.categoria?.nome || "Sem Categoria",
          unidade: cat?.unidade || "UN",
          custoPerdaA,
          custoPerdaB,
          deltaPerdaR$,
          deltaPerdaPct,
          qtdPerdaA: lA?.qtd || 0,
          qtdPerdaB: lB?.qtd || 0,
          vendaA,
          vendaB,
          deltaVendaPct,
          qtdVendidaA: sA.qtd,
          qtdVendidaB: sB.qtd,
          precoMedioA,
          precoMedioB,
          deltaPrecoPct,
          pctPerdaSobreVenda,
          principalMotivo,
          diagnosticoTag,
        };
      })
      .sort((a, b) => Math.max(b.custoPerdaA, b.custoPerdaB) - Math.max(a.custoPerdaA, a.custoPerdaB))
      .slice(0, 100);

    // 9. Diagnósticos Automáticos ("Por que aconteceu?")
    const diagnosticos: DiagnosticoCard[] = [];

    // Card 1: Resultado / Saúde Operacional
    if (resumoB && impactoResultado !== null) {
      const deltaFat = resumoA.faturamento - resumoB.faturamento;
      const deltaPerda = resumoA.custoPerda - resumoB.custoPerda;
      const duplaPressao = deltaFat < 0 && deltaPerda > 0;
      const pctDelta = resumoA.pctPerdaSobreVenda - resumoB.pctPerdaSobreVenda;

      diagnosticos.push({
        id: "resultado",
        categoria: "resultado",
        titulo: duplaPressao
          ? "Dupla pressão na margem"
          : resumoA.pctPerdaSobreVenda > 3
            ? "Índice de perda acima da meta"
            : "Operação sob controle",
        destaque: `${impactoResultado >= 0 ? "+" : ""}${formatBRL(impactoResultado)} no caixa`,
        resumo: duplaPressao
          ? `Faturamento caiu ${formatBRL(Math.abs(deltaFat))} enquanto o custo de perdas subiu ${formatBRL(deltaPerda)}, elevando o índice de ${resumoB.pctPerdaSobreVenda.toFixed(2).replace(".", ",")}% para ${resumoA.pctPerdaSobreVenda.toFixed(2).replace(".", ",")}%.`
          : `Variação de ${pctDelta >= 0 ? "+" : ""}${pctDelta.toFixed(2).replace(".", ",")} p.p. na perda sobre vendas (índice atual de ${resumoA.pctPerdaSobreVenda.toFixed(2).replace(".", ",")}% contra limite de 3,0%).`,
        severidade:
          duplaPressao || resumoA.pctPerdaSobreVenda > 3.5
            ? "critico"
            : resumoA.pctPerdaSobreVenda > 2.5
              ? "atencao"
              : "positivo",
      });
    } else {
      diagnosticos.push({
        id: "resultado",
        categoria: "resultado",
        titulo:
          resumoA.pctPerdaSobreVenda > 3
            ? "Perda acumulada acima do recomendado"
            : "Perda acumulada dentro da meta",
        destaque: `${resumoA.pctPerdaSobreVenda.toFixed(2).replace(".", ",")}% s/ vendas`,
        resumo: `No período acumulado, ${formatBRL(resumoA.custoPerda)} em custo (${formatBRL(resumoA.vendaPerda)} a preço de venda) foram descartados sobre ${formatBRL(resumoA.faturamento)} faturados.`,
        severidade:
          resumoA.pctPerdaSobreVenda > 3
            ? "critico"
            : resumoA.pctPerdaSobreVenda > 2
              ? "atencao"
              : "positivo",
      });
    }

    // Card 2: Preço vs Demanda
    if (bridge && resumoB && bridge.itensComparaveis > 0) {
      const precoDominou =
        Math.abs(bridge.variacaoPrecoPct) >= 2 &&
        bridge.variacaoPrecoPct > 0 &&
        bridge.variacaoVolumePct < -3;
      const volumeDominou = Math.abs(bridge.variacaoVolumePct) >= Math.abs(bridge.variacaoPrecoPct);

      diagnosticos.push({
        id: "demanda",
        categoria: "demanda",
        titulo: precoDominou
          ? "Alta de preço pode ter freado o giro"
          : volumeDominou && bridge.variacaoVolumePct < 0
            ? "Queda explicada por menor volume vendido"
            : "Comportamento de preço × volume",
        destaque: `Vol ${bridge.variacaoVolumePct >= 0 ? "+" : ""}${bridge.variacaoVolumePct.toFixed(1).replace(".", ",")}% · Preço ${bridge.variacaoPrecoPct >= 0 ? "+" : ""}${bridge.variacaoPrecoPct.toFixed(1).replace(".", ",")}%`,
        resumo: precoDominou
          ? `O preço médio ponderado subiu ${bridge.variacaoPrecoPct.toFixed(1).replace(".", ",")}% (${formatBRL(bridge.efeitoPreco)}) e o volume recuou ${Math.abs(bridge.variacaoVolumePct).toFixed(1).replace(".", ",")}% (${formatBRL(bridge.efeitoVolume)}).`
          : `Nos ${bridge.itensComparaveis} itens comparáveis, o volume variou ${bridge.variacaoVolumePct >= 0 ? "+" : ""}${bridge.variacaoVolumePct.toFixed(1).replace(".", ",")}% (${formatBRL(bridge.efeitoVolume)}) e o preço médio ${bridge.variacaoPrecoPct >= 0 ? "+" : ""}${bridge.variacaoPrecoPct.toFixed(1).replace(".", ",")}% (${formatBRL(bridge.efeitoPreco)}).`,
        severidade:
          bridge.variacaoVolumePct < -5 ? "atencao" : "info",
      });
    } else {
      diagnosticos.push({
        id: "demanda",
        categoria: "demanda",
        titulo: "Ritmo médio de faturamento",
        destaque: `${formatBRL(resumoA.mediaDiaria)} / dia`,
        resumo: `${resumoA.diasAlimentados} dia(s) com vendas alimentadas no período. Para manter perdas abaixo de 3%, o descarte máximo saudável seria ${formatBRL(resumoA.faturamento * 0.03)}.`,
        severidade: "info",
      });
    }

    // Card 3: Ofensores & Superprodução
    const topByIncrease = statsB
      ? [...produtos].sort((a, b) => b.deltaPerdaR$ - a.deltaPerdaR$)[0]
      : produtos[0];
    const topByLoss = produtos[0];

    if (topByLoss) {
      const superproducoes = produtos.filter((p) => p.diagnosticoTag === "superproducao");
      const foco = statsB && topByIncrease && topByIncrease.deltaPerdaR$ > 0 ? topByIncrease : topByLoss;
      diagnosticos.push({
        id: "producao",
        categoria: "producao",
        titulo:
          superproducoes.length > 0
            ? `Sinal de superprodução (${superproducoes.length} itens)`
            : "Principal ofensor de descarte",
        destaque:
          statsB && foco.deltaPerdaR$ > 0
            ? `+${formatBRL(foco.deltaPerdaR$)} em ${foco.nome}`
            : `${formatBRL(foco.custoPerdaA)} em ${foco.nome}`,
        resumo:
          statsB && foco.deltaPerdaR$ > 0
            ? `${foco.nome} passou de ${formatBRL(foco.custoPerdaB)} para ${formatBRL(foco.custoPerdaA)} em perdas${foco.deltaVendaPct !== null ? ` enquanto a venda variou ${foco.deltaVendaPct >= 0 ? "+" : ""}${foco.deltaVendaPct.toFixed(1).replace(".", ",")}%` : ""}.`
            : `${foco.nome} concentrou ${resumoA.custoPerda > 0 ? ((foco.custoPerdaA / resumoA.custoPerda) * 100).toFixed(1).replace(".", ",") : "0"}% do prejuízo total (${foco.qtdPerdaA.toFixed(2).replace(".", ",")} ${foco.unidade.toLowerCase()}).`,
        severidade:
          superproducoes.length > 0 || (statsB && foco.deltaPerdaR$ > 150) ? "critico" : "atencao",
      });
    }

    // Card 4: Conservação & Dia Crítico
    const topMotivo = motivos[0];
    if (topMotivo || piorDiaSemana) {
      diagnosticos.push({
        id: "conservacao",
        categoria: "conservacao",
        titulo:
          conservacaoSharePct >= 50
            ? "Conservação e validade dominam perdas"
            : "Motivo principal e dia crítico",
        destaque: topMotivo
          ? `${topMotivo.motivo}: ${topMotivo.pctDoTotalA.toFixed(1).replace(".", ",")}%`
          : piorDiaSemana
            ? `Pico às ${piorDiaSemana.dia}s`
            : "Sem alertas",
        resumo: `${
          topMotivo
            ? `${conservacaoSharePct.toFixed(1).replace(".", ",")}% do custo perdido está ligado a conservação/validade (principal: ${topMotivo.motivo}, ${formatBRL(topMotivo.custoA)}). `
            : ""
        }${
          piorDiaSemana
            ? `Maior descarte concentrado em ${piorDiaSemana.dia} (${formatBRL(piorDiaSemana.perdaTotal)} · ${piorDiaSemana.pctPerda.toFixed(2).replace(".", ",")}% s/ venda).`
            : ""
        }`.trim(),
        severidade: conservacaoSharePct >= 60 ? "critico" : "atencao",
      });
    }

  return {
    mode,
    mesA,
    mesB,
    availableMonths,
    resumoA,
    resumoB,
    impactoResultado,
    bridge,
    motivos,
    conservacaoSharePct,
    produtos,
    diasSemana,
    piorDiaSemana,
    evolucaoMensal,
    diagnosticos,
  };
}
