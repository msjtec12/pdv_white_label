import React, { useState, useEffect } from "react";
import { 
  BarChart3, 
  TrendingUp, 
  Download, 
  Calendar, 
  CreditCard, 
  Layers
} from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { Input } from "../../design-system/components/Input";
import { formatCurrency } from "../../core/money";
import { 
  SalesReportSummary, 
  TopProductReportItem, 
  CashFlowReportItem,
  getSalesReportIpc, 
  getTopProductsReportIpc, 
  getCashFlowReportIpc 
} from "../../services/reports";

export const ReportsModule: React.FC = () => {
  const [salesSummary, setSalesSummary] = useState<SalesReportSummary | null>(null);
  const [topProducts, setTopProducts] = useState<TopProductReportItem[]>([]);
  const [cashFlow, setCashFlow] = useState<CashFlowReportItem[]>([]);

  // Filtros de Data
  const todayStr = new Date().toISOString().split("T")[0];
  const thirtyDaysAgoStr = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
  const [startDate, setStartDate] = useState(thirtyDaysAgoStr);
  const [endDate, setEndDate] = useState(todayStr);

  const loadReports = async () => {
    try {
      const [sales, prods, flow] = await Promise.all([
        getSalesReportIpc(`${startDate} 00:00:00`, `${endDate} 23:59:59`),
        getTopProductsReportIpc(10),
        getCashFlowReportIpc(14),
      ]);
      setSalesSummary(sales);
      setTopProducts(prods);
      setCashFlow(flow);
    } catch (err) {
      console.error("Erro ao carregar relatórios", err);
    }
  };

  useEffect(() => {
    loadReports();
  }, [startDate, endDate]);

  const handleExportCsv = () => {
    if (!salesSummary) return;

    let csvContent = "data:text/csv;charset=utf-8,\uFEFF";
    csvContent += "RELATÓRIO GERENCIAL DE VENDAS E RESULTADOS\r\n";
    csvContent += `Período;${startDate} a ${endDate}\r\n\r\n`;

    csvContent += "INDICADOR;VALOR\r\n";
    csvContent += `Total de Vendas Concluídas;${salesSummary.sales_count}\r\n`;
    csvContent += `Faturamento Bruto;${(salesSummary.gross_sales_cents / 100).toFixed(2)}\r\n`;
    csvContent += `Descontos Concedidos;${(salesSummary.total_discount_cents / 100).toFixed(2)}\r\n`;
    csvContent += `Faturamento Líquido;${(salesSummary.net_sales_cents / 100).toFixed(2)}\r\n`;
    csvContent += `Custo das Mercadorias (CMV);${(salesSummary.cost_of_goods_cents / 100).toFixed(2)}\r\n`;
    csvContent += `Lucro Bruto Gerencial;${(salesSummary.gross_profit_cents / 100).toFixed(2)}\r\n`;
    csvContent += `Margem Bruta (%);${salesSummary.gross_margin_percent.toFixed(2)}%\r\n\r\n`;

    csvContent += "CURVA ABC - PRODUTOS MAIS VENDIDOS\r\n";
    csvContent += "Posição;Produto;Quantidade Vendida;Receita Total (R$);Participação (%)\r\n";
    topProducts.forEach((p, idx) => {
      csvContent += `${idx + 1};${p.product_name};${p.quantity_sold};${(p.total_revenue_cents / 100).toFixed(2)};${p.percentage_of_revenue.toFixed(2)}%\r\n`;
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `relatorio_gerencial_${startDate}_${endDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="p-8 flex flex-col gap-6 max-w-7xl mx-auto select-none">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2.5">
            <BarChart3 className="w-7 h-7 text-[var(--primary)]" />
            Relatórios Gerenciais & Indicadores
          </h1>
          <p className="text-sm text-slate-500">
            Faturamento, curva ABC de vendas, margem bruta gerencial, CMV e fluxo de caixa.
          </p>
        </div>

        <Button onClick={handleExportCsv} variant="outline" className="gap-2 font-bold shrink-0">
          <Download className="w-4 h-4" /> Exportar CSV para Excel
        </Button>
      </div>

      {/* Barra de Filtro de Período */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 text-xs">
          <Calendar className="w-4 h-4 text-slate-400" />
          <span className="font-semibold text-slate-700 dark:text-slate-300">Período de Análise:</span>
          <Input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-36 h-9 text-xs"
          />
          <span className="text-slate-400">até</span>
          <Input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-36 h-9 text-xs"
          />
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <button
            onClick={() => {
              setStartDate(todayStr);
              setEndDate(todayStr);
            }}
            className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 font-medium cursor-pointer"
          >
            Hoje
          </button>
          <button
            onClick={() => {
              setStartDate(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]);
              setEndDate(todayStr);
            }}
            className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 font-medium cursor-pointer"
          >
            Últimos 7 dias
          </button>
          <button
            onClick={() => {
              setStartDate(thirtyDaysAgoStr);
              setEndDate(todayStr);
            }}
            className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 font-medium cursor-pointer"
          >
            Últimos 30 dias
          </button>
        </div>
      </div>

      {/* KPI Cards de Performance Gerencial */}
      {salesSummary && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Faturamento Líquido
            </span>
            <div className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 mt-2">
              {formatCurrency(salesSummary.net_sales_cents)}
            </div>
            <span className="text-[11px] text-slate-400 mt-1">
              {salesSummary.sales_count} venda(s) realizada(s)
            </span>
          </div>

          <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Custo das Mercadorias (CMV)
            </span>
            <div className="text-2xl font-extrabold text-slate-600 dark:text-slate-300 mt-2">
              {formatCurrency(salesSummary.cost_of_goods_cents)}
            </div>
            <span className="text-[11px] text-slate-400 mt-1">
              Custo de aquisição dos itens vendidos
            </span>
          </div>

          <div className="p-5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/30 dark:bg-emerald-950/20 shadow-xs flex flex-col justify-between">
            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
              Lucro Bruto Gerencial
            </span>
            <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-2">
              {formatCurrency(salesSummary.gross_profit_cents)}
            </div>
            <span className="text-[11px] text-emerald-600/80 mt-1">
              (Faturamento Líquido - CMV)
            </span>
          </div>

          <div className="p-5 rounded-xl border border-sky-200 dark:border-sky-900 bg-sky-50/30 dark:bg-sky-950/20 shadow-xs flex flex-col justify-between">
            <span className="text-xs font-bold text-sky-600 dark:text-sky-400 uppercase tracking-wider">
              Margem Bruta Média
            </span>
            <div className="text-2xl font-extrabold text-sky-600 dark:text-sky-400 mt-2">
              {salesSummary.gross_margin_percent.toFixed(1)}%
            </div>
            <span className="text-[11px] text-sky-600/80 mt-1">
              Rentabilidade percentual sobre vendas
            </span>
          </div>
        </div>
      )}

      {/* Seção 2: Curva ABC e Meios de Pagamento */}
      <div className="grid grid-cols-12 gap-6">
        {/* Curva ABC de Produtos */}
        <div className="col-span-8 p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-base text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <Layers className="w-5 h-5 text-[var(--primary)]" />
                Curva ABC — Produtos Mais Vendidos
              </h3>
              <span className="text-xs text-slate-400">Top 10 itens por faturamento</span>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 uppercase font-semibold">
                  <tr>
                    <th className="py-2.5 px-3 w-12 text-center">#</th>
                    <th className="py-2.5 px-3">Produto</th>
                    <th className="py-2.5 px-3 text-center">Quantidade</th>
                    <th className="py-2.5 px-3 text-right">Faturamento</th>
                    <th className="py-2.5 px-3 text-right">% Receita</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {topProducts.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Nenhuma venda registrada no período selecionado.
                      </td>
                    </tr>
                  ) : (
                    topProducts.map((p, idx) => (
                      <tr key={p.product_id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-3 text-center font-bold text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-700 dark:text-slate-200">
                          {p.product_name}
                        </td>
                        <td className="py-2.5 px-3 text-center font-medium">
                          {p.quantity_sold}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-800 dark:text-slate-100">
                          {formatCurrency(p.total_revenue_cents)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <span className="inline-block px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">
                            {p.percentage_of_revenue.toFixed(1)}%
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Meios de Pagamento */}
        <div className="col-span-4 p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-base text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-amber-500" />
                Meios de Pagamento
              </h3>
            </div>

            <div className="space-y-3">
              {salesSummary?.payments_by_method.length === 0 ? (
                <div className="text-xs text-slate-400 py-6 text-center">
                  Sem recebimentos registrados.
                </div>
              ) : (
                salesSummary?.payments_by_method.map((p) => {
                  const labelMap: Record<string, string> = {
                    cash: "Dinheiro em Espécie",
                    pix: "Pix Instantâneo",
                    debit_card: "Cartão de Débito",
                    credit_card: "Cartão de Crédito",
                  };
                  return (
                    <div
                      key={p.method}
                      className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-700 dark:text-slate-200">
                          {labelMap[p.method] || p.method}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {p.count} transação(ões)
                        </div>
                      </div>
                      <span className="font-extrabold text-slate-800 dark:text-slate-100">
                        {formatCurrency(p.total_cents)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Seção 3: Histórico de Fluxo de Caixa */}
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-base text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-emerald-500" />
            Fluxo de Caixa Diário (Entradas vs. Saídas)
          </h3>
          <span className="text-xs text-slate-400">Últimos 14 dias de movimentação</span>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 uppercase font-semibold">
              <tr>
                <th className="py-2.5 px-4">Data</th>
                <th className="py-2.5 px-4 text-right">Entradas (Vendas + Recebíveis)</th>
                <th className="py-2.5 px-4 text-right">Saídas (Despesas + Sangrias)</th>
                <th className="py-2.5 px-4 text-right">Saldo Líquido do Dia</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {cashFlow.map((cf) => (
                <tr key={cf.date} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                  <td className="py-2.5 px-4 font-mono font-semibold text-slate-700 dark:text-slate-300">
                    {new Date(cf.date + "T00:00:00").toLocaleDateString("pt-BR")}
                  </td>
                  <td className="py-2.5 px-4 text-right font-medium text-emerald-600">
                    + {formatCurrency(cf.inflows_cents)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-medium text-rose-500">
                    - {formatCurrency(cf.outflows_cents)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-bold">
                    <span className={cf.net_cents >= 0 ? "text-emerald-600" : "text-rose-500"}>
                      {cf.net_cents >= 0 ? "+ " : ""}
                      {formatCurrency(cf.net_cents)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
