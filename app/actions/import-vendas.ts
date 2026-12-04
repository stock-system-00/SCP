"use server";

import { getSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { invalidateDashboardCache } from "@/lib/dashboard-cache";

export async function importVendasCSV(formData: FormData) {
  const user = await getSession();
  if (!user) {
    return { success: false, error: "Não autorizado." };
  }

  const ownerId = user.ownerId || user.id;
  const lojaFilter = user.activeLojaId ? { lojaId: user.activeLojaId } : {};

  const file = formData.get("file") as File;
  const mode = (formData.get("mode") as string) || "lote";
  const dataManual = formData.get("data") as string;

  if (!file) {
    return { success: false, error: "Arquivo é obrigatório." };
  }

  if (mode === "isolado" && !dataManual) {
    return { success: false, error: "A data é obrigatória para importação isolada." };
  }

  try {
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");

    const startIndex = 1; // Pular cabeçalho

    if (lines.length < 2) {
      return { success: false, error: "O arquivo parece estar vazio ou não possui dados suficientes." };
    }

    const parseBrazilianDecimal = (val: string) => {
      if (!val) return 0;
      const cleanVal = val.replace(/\./g, "").replace(",", ".");
      const parsed = parseFloat(cleanVal);
      return isNaN(parsed) ? 0 : parsed;
    };

    let dateObjIsolado: Date | null = null;
    let dateKeyIsolado = "";
    if (mode === "isolado") {
      const [year, month, day] = dataManual.split("-").map(Number);
      if (isNaN(year) || isNaN(month) || isNaN(day)) {
        return { success: false, error: "Data inválida para importação isolada." };
      }
      dateObjIsolado = new Date(Date.UTC(year, month - 1, day, 12, 0, 0, 0));
      dateKeyIsolado = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }

    // 1. Parsear todas as linhas em memória sem consultas ao banco
    interface ParsedVendaRow {
      dateKey: string;
      dateObj: Date;
      codItem: string;
      qtd: number;
      valLiquido: number;
    }

    const parsedRows: ParsedVendaRow[] = [];
    const uniqueCodItems = new Set<string>();

    for (let i = startIndex; i < lines.length; i++) {
      const line = lines[i];
      const separator = line.includes(";") ? ";" : line.includes("\t") ? "\t" : ",";
      const cols = line.split(separator).map((c) => c.trim().replace(/^"|"$/g, ""));

      if (cols.length < 5) continue;

      let codItem = "";
      let qtdStr = "";
      let valLiquidoStr = "";
      let dateKey = "";
      let dateObj: Date;

      if (mode === "lote") {
        const dtaEmissao = cols[0]; // A
        codItem = cols[1];          // B
        qtdStr = cols[5];           // F
        valLiquidoStr = cols[8];    // I

        if (!dtaEmissao || !codItem) continue;

        const dateParts = dtaEmissao.split("/");
        if (dateParts.length !== 3) continue;
        const day = parseInt(dateParts[0], 10);
        const month = parseInt(dateParts[1], 10);
        const year = parseInt(dateParts[2], 10);

        if (
          isNaN(day) ||
          isNaN(month) ||
          isNaN(year) ||
          day < 1 ||
          day > 31 ||
          month < 1 ||
          month > 12
        ) {
          continue;
        }

        dateKey = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        dateObj = new Date(Date.UTC(year, month - 1, day, 12, 0, 0, 0));
      } else {
        codItem = cols[2];
        qtdStr = cols[4];
        valLiquidoStr = cols[7];

        if (!codItem) continue;
        dateKey = dateKeyIsolado;
        dateObj = dateObjIsolado!;
      }

      parsedRows.push({
        dateKey,
        dateObj,
        codItem,
        qtd: parseBrazilianDecimal(qtdStr),
        valLiquido: parseBrazilianDecimal(valLiquidoStr),
      });
      uniqueCodItems.add(codItem);
    }

    if (parsedRows.length === 0) {
      return { success: true, count: 0 };
    }

    // 2. Buscar todos os itens em lote (chunks de 2000 para respeitar limite de parâmetros)
    const itemMap = new Map<string, string>();
    const codItemList = Array.from(uniqueCodItems);
    const ITEM_LOOKUP_CHUNK = 2000;

    for (let i = 0; i < codItemList.length; i += ITEM_LOOKUP_CHUNK) {
      const chunk = codItemList.slice(i, i + ITEM_LOOKUP_CHUNK);
      const foundItems = await prisma.item.findMany({
        where: {
          ownerId,
          ...lojaFilter,
          codigoInterno: { in: chunk },
        },
        select: { id: true, codigoInterno: true },
      });

      for (const item of foundItems) {
        if (!itemMap.has(item.codigoInterno)) {
          itemMap.set(item.codigoInterno, item.id);
        }
      }
    }

    // 3. Filtrar linhas com item válido no catálogo e coletar datas necessárias
    const matchedRows = parsedRows.filter((row) => itemMap.has(row.codItem));
    if (matchedRows.length === 0) {
      return { success: true, count: 0 };
    }

    const neededDatesMap = new Map<string, Date>();
    for (const row of matchedRows) {
      if (!neededDatesMap.has(row.dateKey)) {
        neededDatesMap.set(row.dateKey, row.dateObj);
      }
    }

    // 4. Buscar VendaDiaria existentes e criar apenas as faltantes em lote
    const existingVendas = await prisma.vendaDiaria.findMany({
      where: {
        ownerId,
        ...lojaFilter,
        data: { in: Array.from(neededDatesMap.values()) },
      },
      select: { id: true, data: true },
    });

    const vendaDiariaMap = new Map<string, string>();
    for (const v of existingVendas) {
      const key = v.data.toISOString().slice(0, 10);
      if (!vendaDiariaMap.has(key)) {
        vendaDiariaMap.set(key, v.id);
      }
    }

    const missingDatesData = Array.from(neededDatesMap.entries())
      .filter(([dateKey]) => !vendaDiariaMap.has(dateKey))
      .map(([, dateObj]) => ({
        data: dateObj,
        ownerId,
        lojaId: user.activeLojaId || null,
      }));

    if (missingDatesData.length > 0) {
      const createdVendas = await prisma.vendaDiaria.createManyAndReturn({
        data: missingDatesData,
        select: { id: true, data: true },
      });

      for (const v of createdVendas) {
        const key = v.data.toISOString().slice(0, 10);
        if (!vendaDiariaMap.has(key)) {
          vendaDiariaMap.set(key, v.id);
        }
      }
    }

    // 5. Inserir VendaItem em lotes de 1000
    const vendaItensToInsert = matchedRows.map((row) => ({
      vendaDiariaId: vendaDiariaMap.get(row.dateKey)!,
      itemId: itemMap.get(row.codItem)!,
      quantidade: row.qtd,
      valorLiquido: row.valLiquido,
      precoMedio: 0,
    }));

    const INSERT_CHUNK = 1000;
    for (let i = 0; i < vendaItensToInsert.length; i += INSERT_CHUNK) {
      const chunk = vendaItensToInsert.slice(i, i + INSERT_CHUNK);
      await prisma.vendaItem.createMany({
        data: chunk,
      });
    }

    revalidatePath("/vendas");
    invalidateDashboardCache(ownerId, user.activeLojaId);
    return { success: true, count: vendaItensToInsert.length };
  } catch (error: any) {
    console.error("Erro ao importar vendas:", error);
    return { success: false, error: "Erro interno ao processar o arquivo CSV. " + (error.message || "") };
  }
}

export async function deleteVenda(id: string) {
  const session = await getSession();
  if (!session) return { success: false, error: "Não autorizado." };
  
  const ownerId = session.ownerId || session.id;

  try {
    const venda = await prisma.vendaDiaria.findUnique({ where: { id } });
    if (!venda || venda.ownerId !== ownerId || (session.activeLojaId && venda.lojaId !== session.activeLojaId)) {
      return { success: false, error: "Venda não encontrada ou sem permissão." };
    }

    await prisma.vendaDiaria.delete({
      where: { id }
    });

    revalidatePath("/vendas");
    invalidateDashboardCache(ownerId, session.activeLojaId);
    return { success: true };
  } catch (error: any) {
    console.error("Erro ao excluir venda:", error);
    return { success: false, error: "Erro interno ao excluir a venda. " + (error.message || "") };
  }
}

export async function deleteVendasEmLote(ids: string[]) {
  const session = await getSession();
  if (!session) return { success: false, error: "Não autorizado." };

  const uniqueIds = Array.from(
    new Set((ids || []).filter((id) => typeof id === "string" && id.trim().length > 0))
  );

  if (uniqueIds.length === 0) {
    return { success: false, error: "Nenhuma importação selecionada." };
  }

  const ownerId = session.ownerId || session.id;

  try {
    const result = await prisma.vendaDiaria.deleteMany({
      where: {
        id: { in: uniqueIds },
        ownerId,
        ...(session.activeLojaId && { lojaId: session.activeLojaId }),
      },
    });

    if (result.count === 0) {
      return { success: false, error: "Nenhuma importação encontrada ou sem permissão." };
    }

    revalidatePath("/vendas");
    invalidateDashboardCache(ownerId, session.activeLojaId);
    return { success: true, count: result.count };
  } catch (error: any) {
    console.error("Erro ao excluir vendas em lote:", error);
    return {
      success: false,
      error: "Erro interno ao excluir as vendas selecionadas. " + (error.message || ""),
    };
  }
}
