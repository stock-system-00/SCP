import React from "react";
import { PageHeader } from "@/components/PageHeader";
import { ImportVendasForm } from "@/components/vendas/ImportVendasForm";
import { HistoricoVendasList } from "@/components/vendas/HistoricoVendasList";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function VendasPage() {
  const session = await getSession();
  const ownerId = session?.ownerId || session?.id || "";

  // Busca apenas os cabeçalhos das vendas diárias e agrega os totais no banco
  const vendasDiarias = await prisma.vendaDiaria.findMany({
    where: {
      ownerId,
      ...(session?.activeLojaId && { lojaId: session.activeLojaId }),
    },
    select: {
      id: true,
      data: true,
      dataImportacao: true,
    },
    orderBy: {
      data: "desc",
    },
  });

  const vendaIds = vendasDiarias.map((v) => v.id);
  const totaisPorVenda =
    vendaIds.length > 0
      ? await prisma.vendaItem.groupBy({
          by: ["vendaDiariaId"],
          where: { vendaDiariaId: { in: vendaIds } },
          _sum: { valorLiquido: true },
          _count: { _all: true },
        })
      : [];

  const totaisMap = new Map(
    totaisPorVenda.map((t) => [
      t.vendaDiariaId,
      {
        totalItens: t._count._all,
        valorTotal: Number(t._sum.valorLiquido ?? 0),
      },
    ])
  );

  const resumoVendas = vendasDiarias.map((venda) => {
    const resumo = totaisMap.get(venda.id);
    return {
      id: venda.id,
      data: venda.data,
      dataImportacao: venda.dataImportacao,
      totalItens: resumo?.totalItens ?? 0,
      valorTotal: resumo?.valorTotal ?? 0,
    };
  });

  return (
    <>
      <PageHeader
        title="Vendas"
        description="Importe planilhas de vendas e visualize o histórico."
      />
      <main className="flex-1 space-y-6 px-4 py-5 md:px-8 md:py-6 overflow-y-auto">
        {}
        <div className="hidden md:block">
          <ImportVendasForm />
        </div>

        {}
        <div className="md:hidden bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 p-4 rounded-xl text-sm font-medium text-center">
          A importação de planilhas só está disponível pelo computador.
        </div>

        {}
        <div>
          <HistoricoVendasList vendas={resumoVendas} />
        </div>

      </main>
    </>
  );
}
