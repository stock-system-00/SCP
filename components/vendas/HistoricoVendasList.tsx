"use client";

import React, { useState, useMemo, useEffect } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import Link from "next/link";
import {
  Calendar,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Loader2,
  Search,
  Trash2,
} from "lucide-react";
import { deleteVenda, deleteVendasEmLote } from "@/app/actions/import-vendas";
import { invalidateClientDashboardCache } from "@/lib/dashboard-swr";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface VendaResumo {
  id: string;
  data: Date;
  dataImportacao: Date;
  totalItens: number;
  valorTotal: number;
}

interface MonthGroup {
  key: string;
  label: string;
  ids: string[];
  count: number;
  totalItens: number;
  valorTotal: number;
}

type BatchDeleteTarget = {
  ids: string[];
  title: string;
  subtitle?: string;
} | null;

const formatCurrency = (val: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val);

export function HistoricoVendasList({ vendas }: { vendas: VendaResumo[] }) {
  const [isMounted, setIsMounted] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState("");
  const [monthFilter, setMonthFilter] = useState<string>("todos");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isDeleting, setIsDeleting] = useState<string | null>(null);
  const [vendaToDelete, setVendaToDelete] = useState<string | null>(null);
  const [batchDeleteTarget, setBatchDeleteTarget] = useState<BatchDeleteTarget>(null);
  const [isBatchDeleting, setIsBatchDeleting] = useState(false);
  const itemsPerPage = 10;

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const availableMonths = useMemo<MonthGroup[]>(() => {
    const map = new Map<string, MonthGroup>();

    for (const v of vendas) {
      const dateObj = new Date(v.data);
      const key = format(dateObj, "yyyy-MM");
      let group = map.get(key);
      if (!group) {
        const rawLabel = format(dateObj, "MMMM 'de' yyyy", { locale: ptBR });
        const label = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);
        group = { key, label, ids: [], count: 0, totalItens: 0, valorTotal: 0 };
        map.set(key, group);
      }
      group.ids.push(v.id);
      group.count += 1;
      group.totalItens += v.totalItens;
      group.valorTotal += v.valorTotal;
    }

    return Array.from(map.values()).sort((a, b) => b.key.localeCompare(a.key));
  }, [vendas]);

  // Limpa seleções e filtro de mês caso dados sejam excluídos
  useEffect(() => {
    const validIds = new Set(vendas.map((v) => v.id));
    setSelectedIds((prev) => {
      const filtered = prev.filter((id) => validIds.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });

    if (monthFilter !== "todos" && !availableMonths.some((m) => m.key === monthFilter)) {
      setMonthFilter("todos");
    }
  }, [vendas, availableMonths, monthFilter]);

  const filteredVendas = useMemo(() => {
    return vendas.filter((v) => {
      const dateObj = new Date(v.data);
      if (monthFilter !== "todos" && format(dateObj, "yyyy-MM") !== monthFilter) {
        return false;
      }
      if (searchTerm) {
        const dateStr = format(dateObj, "dd/MM/yyyy");
        if (!dateStr.includes(searchTerm)) return false;
      }
      return true;
    });
  }, [vendas, monthFilter, searchTerm]);

  const totalPages = Math.ceil(filteredVendas.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedVendas = filteredVendas.slice(startIndex, startIndex + itemsPerPage);

  useEffect(() => {
    if (currentPage > totalPages && totalPages > 0) {
      setCurrentPage(1);
    }
  }, [currentPage, totalPages]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const paginatedIds = paginatedVendas.map((v) => v.id);
  const isAllPageSelected =
    paginatedVendas.length > 0 && paginatedIds.every((id) => selectedSet.has(id));
  const isSomePageSelected =
    paginatedIds.some((id) => selectedSet.has(id)) && !isAllPageSelected;

  const selectedSummary = useMemo(() => {
    let count = 0;
    let totalItens = 0;
    let valorTotal = 0;
    for (const v of vendas) {
      if (selectedSet.has(v.id)) {
        count += 1;
        totalItens += v.totalItens;
        valorTotal += v.valorTotal;
      }
    }
    return { count, totalItens, valorTotal };
  }, [vendas, selectedSet]);

  const batchTargetSummary = useMemo(() => {
    const targetSet = new Set(batchDeleteTarget?.ids ?? []);
    let count = 0;
    let totalItens = 0;
    let valorTotal = 0;
    for (const v of vendas) {
      if (targetSet.has(v.id)) {
        count += 1;
        totalItens += v.totalItens;
        valorTotal += v.valorTotal;
      }
    }
    return { count, totalItens, valorTotal };
  }, [vendas, batchDeleteTarget]);

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectPage = () => {
    if (isAllPageSelected) {
      const pageSet = new Set(paginatedIds);
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...paginatedIds])));
    }
  };

  const selectMonthForEdit = (monthKey: string) => {
    const month = availableMonths.find((m) => m.key === monthKey);
    if (!month) return;
    setMonthFilter(monthKey);
    setCurrentPage(1);
    setSelectedIds(month.ids);
  };

  const selectAllFiltered = () => {
    setSelectedIds(filteredVendas.map((v) => v.id));
  };

  const clearSelection = () => {
    setSelectedIds([]);
  };

  const openDeleteMonthDialog = (month: MonthGroup) => {
    setBatchDeleteTarget({
      ids: month.ids,
      title: `Excluir todas as importações de ${month.label}?`,
      subtitle: `Todos os ${month.count} dia(s) importados nesse mês serão removidos.`,
    });
  };

  const openDeleteSelectedDialog = () => {
    setBatchDeleteTarget({
      ids: selectedIds,
      title: `Excluir ${selectedIds.length} ${
        selectedIds.length === 1 ? "importação selecionada" : "importações selecionadas"
      }?`,
    });
  };

  const confirmDelete = async () => {
    if (!vendaToDelete) return;

    setIsDeleting(vendaToDelete);
    try {
      const result = await deleteVenda(vendaToDelete);
      if (result.success) {
        toast.success("Importação excluída com sucesso!");
        setSelectedIds((prev) => prev.filter((id) => id !== vendaToDelete));
        invalidateClientDashboardCache();
      } else {
        toast.error(result.error || "Erro ao excluir importação.");
      }
    } catch {
      toast.error("Erro inesperado ao excluir importação.");
    } finally {
      setIsDeleting(null);
      setVendaToDelete(null);
    }
  };

  const confirmBatchDelete = async () => {
    if (!batchDeleteTarget || batchDeleteTarget.ids.length === 0) return;

    setIsBatchDeleting(true);
    try {
      const result = await deleteVendasEmLote(batchDeleteTarget.ids);
      if (result.success) {
        const deletedCount = result.count ?? batchDeleteTarget.ids.length;
        toast.success(
          `${deletedCount} ${
            deletedCount === 1 ? "importação excluída" : "importações excluídas"
          } com sucesso!`
        );
        const deletedSet = new Set(batchDeleteTarget.ids);
        setSelectedIds((prev) => prev.filter((id) => !deletedSet.has(id)));
        setBatchDeleteTarget(null);
        invalidateClientDashboardCache();
      } else {
        toast.error(result.error || "Erro ao excluir importações em lote.");
      }
    } catch {
      toast.error("Erro inesperado ao excluir importações em lote.");
    } finally {
      setIsBatchDeleting(false);
    }
  };

  if (!isMounted) {
    return <div className="h-[200px] bg-surface rounded-2xl border animate-pulse" />;
  }

  return (
    <div className="bg-surface border rounded-2xl shadow-sm overflow-hidden flex flex-col">
      <div className="p-4 md:p-6 border-b flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div>
          <h3 className="text-lg font-semibold">Histórico de Importações</h3>
          <p className="text-sm text-muted-foreground">Vendas processadas anteriormente</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          {availableMonths.length > 0 && (
            <Select
              value={monthFilter}
              onValueChange={(val) => {
                setMonthFilter(val);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="w-full sm:w-48 h-9 text-sm rounded-xl bg-background">
                <SelectValue placeholder="Filtrar por mês" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os meses</SelectItem>
                {availableMonths.map((m) => (
                  <SelectItem key={m.key} value={m.key}>
                    {m.label} ({m.count})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <div className="relative w-full sm:w-52">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Buscar por data (dd/mm)..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full h-9 pl-9 pr-4 text-sm bg-background border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary shadow-sm"
            />
          </div>

          {availableMonths.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 rounded-xl text-xs gap-1.5 w-full sm:w-auto"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  Por mês
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel className="text-xs text-muted-foreground font-medium">
                  Apagar mês inteiro
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {availableMonths.map((m) => (
                  <DropdownMenuItem
                    key={`del-${m.key}`}
                    onClick={() => openDeleteMonthDialog(m)}
                    className="flex items-center justify-between gap-2 cursor-pointer focus:text-destructive"
                  >
                    <span className="truncate font-medium">{m.label}</span>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {m.count}d · {formatCurrency(m.valorTotal)}
                    </span>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs text-muted-foreground font-medium">
                  Selecionar para revisar
                </DropdownMenuLabel>
                {availableMonths.map((m) => (
                  <DropdownMenuItem
                    key={`sel-${m.key}`}
                    onClick={() => selectMonthForEdit(m.key)}
                    className="cursor-pointer"
                  >
                    <CheckSquare className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
                    <span className="truncate">Selecionar {m.label}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {selectedIds.length > 0 && (
        <div className="border-b bg-muted/30 px-4 md:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Badge variant="secondary" className="font-medium text-xs">
              {selectedSummary.count}{" "}
              {selectedSummary.count === 1 ? "dia selecionado" : "dias selecionados"}
            </Badge>
            <span className="text-xs text-muted-foreground">
              {formatCurrency(selectedSummary.valorTotal)}
            </span>
            {selectedIds.length < filteredVendas.length && (
              <Button
                variant="ghost"
                size="sm"
                onClick={selectAllFiltered}
                className="h-7 text-xs px-2"
              >
                Selecionar todos ({filteredVendas.length})
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={clearSelection}
              className="h-7 text-xs px-2 text-muted-foreground"
            >
              Desmarcar
            </Button>
          </div>
          <Button
            variant="destructive"
            size="sm"
            className="h-8 text-xs rounded-lg"
            onClick={openDeleteSelectedDialog}
            disabled={isBatchDeleting}
          >
            <Trash2 className="w-3.5 h-3.5 mr-1.5" />
            Excluir selecionados ({selectedIds.length})
          </Button>
        </div>
      )}

      <div>
        {paginatedVendas.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground flex flex-col items-center">
            <FileSpreadsheet className="w-10 h-10 mb-3 opacity-20" />
            <p>Nenhuma importação encontrada.</p>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-surface-2/50 text-muted-foreground border-b">
                  <tr>
                    <th className="w-12 px-4 py-4 text-center">
                      <Checkbox
                        checked={
                          isAllPageSelected
                            ? true
                            : isSomePageSelected
                            ? "indeterminate"
                            : false
                        }
                        onCheckedChange={toggleSelectPage}
                        aria-label="Selecionar todos da página"
                      />
                    </th>
                    <th className="px-6 py-4 font-medium">Data das Vendas</th>
                    <th className="px-6 py-4 font-medium">Importado em</th>
                    <th className="px-6 py-4 font-medium text-right">Qtd. Itens Diferentes</th>
                    <th className="px-6 py-4 font-medium text-right">Valor Total</th>
                    <th className="px-6 py-4 font-medium text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {paginatedVendas.map((v) => {
                    const isSelected = selectedSet.has(v.id);
                    return (
                      <tr
                        key={v.id}
                        className={`transition-colors group cursor-pointer ${
                          isSelected
                            ? "bg-primary/5 hover:bg-primary/10"
                            : "hover:bg-surface-2"
                        }`}
                        onClick={() => (window.location.href = `/vendas/${v.id}`)}
                      >
                        <td
                          className="w-12 px-4 py-4 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggleSelectOne(v.id)}
                            aria-label={`Selecionar vendas de ${format(
                              new Date(v.data),
                              "dd/MM/yyyy"
                            )}`}
                          />
                        </td>
                        <td className="px-6 py-4 font-medium whitespace-nowrap">
                          {format(new Date(v.data), "dd 'de' MMMM, yyyy", { locale: ptBR })}
                        </td>
                        <td className="px-6 py-4 text-muted-foreground">
                          {format(new Date(v.dataImportacao), "dd/MM/yy 'às' HH:mm")}
                        </td>
                        <td className="px-6 py-4 text-right">{v.totalItens}</td>
                        <td className="px-6 py-4 text-right font-medium text-green-600 dark:text-green-400">
                          {formatCurrency(v.valorTotal)}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-3">
                            <Link
                              href={`/vendas/${v.id}`}
                              className="text-primary hover:underline font-medium"
                              onClick={(e) => e.stopPropagation()}
                            >
                              Ver Detalhes
                            </Link>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setVendaToDelete(v.id);
                              }}
                              disabled={isDeleting === v.id}
                              className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10 opacity-0 group-hover:opacity-100 transition-opacity"
                              title="Excluir Importação"
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="md:hidden flex flex-col gap-4 p-4 bg-background/50">
              {paginatedVendas.map((v) => {
                const isSelected = selectedSet.has(v.id);
                return (
                  <Link key={v.id} href={`/vendas/${v.id}`} className="block group">
                    <div
                      className={`border rounded-2xl p-5 shadow-sm hover:shadow-md hover:border-primary/50 active:scale-[0.98] active:bg-surface-2 transition-all flex flex-col gap-2 relative ${
                        isSelected ? "border-primary/40 bg-primary/5" : "bg-surface"
                      }`}
                    >
                      <div className="flex justify-between items-start gap-3">
                        <div className="flex items-start gap-3">
                          <div
                            className="pt-1 z-10 relative"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                          >
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={() => toggleSelectOne(v.id)}
                              aria-label={`Selecionar vendas de ${format(
                                new Date(v.data),
                                "dd/MM/yyyy"
                              )}`}
                            />
                          </div>
                          <div>
                            <h4 className="font-semibold text-lg">
                              {format(new Date(v.data), "dd 'de' MMMM, yyyy", { locale: ptBR })}
                            </h4>
                            <p className="text-xs text-muted-foreground">
                              Importado em {format(new Date(v.dataImportacao), "dd/MM/yy 'às' HH:mm")}
                            </p>
                          </div>
                        </div>

                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setVendaToDelete(v.id);
                          }}
                          disabled={isDeleting === v.id}
                          className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10 -mt-1 -mr-1 z-10 relative shrink-0"
                          title="Excluir Importação"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>

                      <div className="mt-4 pt-4 border-t flex items-center justify-between">
                        <div className="flex flex-col">
                          <span className="text-xs text-muted-foreground uppercase tracking-wider font-medium">
                            Itens Diferentes
                          </span>
                          <span className="font-semibold">{v.totalItens}</span>
                        </div>
                        <div className="flex flex-col items-end">
                          <span className="text-xs text-muted-foreground uppercase tracking-wider font-medium">
                            Valor Total
                          </span>
                          <span className="font-semibold text-green-600 dark:text-green-400 text-lg">
                            {formatCurrency(v.valorTotal)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </>
        )}
      </div>

      {totalPages > 1 && (
        <div className="p-4 border-t flex items-center justify-between text-sm text-muted-foreground bg-surface/50">
          <div>
            Página {currentPage} de {totalPages}
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="p-2 border rounded-lg hover:bg-surface disabled:opacity-50"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="p-2 border rounded-lg hover:bg-surface disabled:opacity-50"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <AlertDialog
        open={!!vendaToDelete}
        onOpenChange={(open) => !open && setVendaToDelete(null)}
      >
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir Importação?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. Você removerá permanentemente os dados de vendas deste dia.
              Isso pode impactar diretamente seus relatórios financeiros e de estoque.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmDelete();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? "Excluindo..." : "Sim, Excluir"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!batchDeleteTarget}
        onOpenChange={(open) => !open && !isBatchDeleting && setBatchDeleteTarget(null)}
      >
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{batchDeleteTarget?.title}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                {batchDeleteTarget?.subtitle && <p>{batchDeleteTarget.subtitle}</p>}
                <p>
                  Esta ação não pode ser desfeita e removerá permanentemente todos os registros de vendas desses dias.
                </p>
                <div className="rounded-lg border bg-muted/40 p-3 text-xs space-y-1 text-foreground">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Dias selecionados:</span>
                    <span className="font-semibold">{batchTargetSummary.count}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Total de registros de itens:</span>
                    <span className="font-semibold">{batchTargetSummary.totalItens}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Valor total somado:</span>
                    <span className="font-semibold text-green-600 dark:text-green-400">
                      {formatCurrency(batchTargetSummary.valorTotal)}
                    </span>
                  </div>
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBatchDeleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={isBatchDeleting}
              onClick={(e) => {
                e.preventDefault();
                confirmBatchDelete();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isBatchDeleting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Excluindo...
                </>
              ) : (
                "Sim, Excluir"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
