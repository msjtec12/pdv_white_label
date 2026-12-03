import React, { useState, useEffect } from "react";
import { 
  Plus, 
  Search, 
  Barcode, 
  Layers, 
  ChevronDown, 
  ChevronRight,
  Scale,
  Package,
  Check,
  Trash2,
  Pencil,
  AlertTriangle,
  Upload,
  Tag
} from "lucide-react";
import { Card } from "../../design-system/components/Card";
import { Button } from "../../design-system/components/Button";
import { Input } from "../../design-system/components/Input";
import { Badge } from "../../design-system/components/Badge";
import { formatCurrency, parseCurrencyToCents } from "../../core/money";
import { 
  ProductDetail, 
  VariantDetail,
  CategoryItem, 
  listProductsIpc, 
  createProductIpc, 
  updateProductIpc,
  deleteProductIpc,
  createVariantIpc, 
  updateVariantIpc,
  deleteVariantIpc,
  listCategoriesIpc,
  createCategoryIpc,
  importProductsCsvIpc,
  CsvImportSummary
} from "../../services/products";

function centsToInputValue(cents?: number | null): string {
  if (cents === undefined || cents === null) return "";
  const abs = Math.abs(cents);
  return `${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

export const ProductsModule: React.FC = () => {
  const [products, setProducts] = useState<ProductDetail[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [search, setSearch] = useState("");
  const [expandedProducts, setExpandedProducts] = useState<Record<string, boolean>>({});

  // Modal Novo / Editar Produto
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductDetail | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [unitType, setUnitType] = useState("UN");
  const [costInput, setCostInput] = useState("");
  const [saleInput, setSaleInput] = useState("");
  const [minStock, setMinStock] = useState("5");
  const [initialStock, setInitialStock] = useState("10");
  const [allowFractional, setAllowFractional] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modal Nova / Editar Variante
  const [variantModalProduct, setVariantModalProduct] = useState<ProductDetail | null>(null);
  const [editingVariant, setEditingVariant] = useState<VariantDetail | null>(null);
  const [variantName, setVariantName] = useState("");
  const [variantSku, setVariantSku] = useState("");
  const [variantBarcode, setVariantBarcode] = useState("");
  const [variantCostInput, setVariantCostInput] = useState("");
  const [variantSaleInput, setVariantSaleInput] = useState("");
  const [variantStock, setVariantStock] = useState("5");
  const [variantMinStock, setVariantMinStock] = useState("2");

  // Modal de Confirmação de Exclusão
  const [deleteTarget, setDeleteTarget] = useState<{
    type: "product" | "variant";
    id: string;
    name: string;
  } | null>(null);

  // Modal Importação CSV (P1)
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvText, setCsvText] = useState(
    "nome;sku;codigo_barras;unidade;custo;venda;estoque_inicial;estoque_minimo\n"
  );
  const [csvResult, setCsvResult] = useState<CsvImportSummary | null>(null);
  const [isImportingCsv, setIsImportingCsv] = useState(false);

  // Modal Nova Categoria
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryColor, setNewCategoryColor] = useState("#0284c7");
  const [isSavingCategory, setIsSavingCategory] = useState(false);

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    setIsSavingCategory(true);
    setErrorMsg(null);
    try {
      const created = await createCategoryIpc(trimmed, newCategoryColor);
      await loadAll();
      // Se o modal de produto estiver aberto, seleciona automaticamente a categoria recém-criada
      setCategoryId(created.id);
      setNewCategoryName("");
      setShowCategoryModal(false);
      setFeedback(`Categoria '${created.name}' cadastrada com sucesso!`);
      setTimeout(() => setFeedback(null), 3500);
    } catch (err: unknown) {
      setErrorMsg(
        typeof err === "string"
          ? err
          : err instanceof Error
          ? err.message
          : "Erro ao cadastrar categoria"
      );
    } finally {
      setIsSavingCategory(false);
    }
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCsvText(reader.result);
      }
    };
    reader.readAsText(file, "UTF-8");
  };

  const handleImportCsvSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csvText.trim()) return;
    setIsImportingCsv(true);
    setErrorMsg(null);
    setCsvResult(null);
    try {
      const summary = await importProductsCsvIpc(csvText);
      setCsvResult(summary);
      setFeedback(
        `Importação CSV concluída: ${summary.imported_count} produto(s) importado(s)` +
          (summary.skipped_count > 0 ? `, ${summary.skipped_count} ignorado(s).` : ".")
      );
      await loadAll();
    } catch (err: unknown) {
      setErrorMsg(typeof err === "string" ? err : err instanceof Error ? err.message : "Erro ao importar CSV");
    } finally {
      setIsImportingCsv(false);
    }
  };

  const loadAll = async () => {
    try {
      const [prods, cats] = await Promise.all([
        listProductsIpc(),
        listCategoriesIpc(),
      ]);
      setProducts(prods);
      setCategories(cats);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const toggleExpand = (id: string) => {
    setExpandedProducts((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const openCreateProductModal = () => {
    setEditingProduct(null);
    setName("");
    setDescription("");
    setCategoryId("");
    setSku("");
    setBarcode("");
    setUnitType("UN");
    setCostInput("");
    setSaleInput("");
    setMinStock("5");
    setInitialStock("10");
    setAllowFractional(false);
    setErrorMsg(null);
    setShowAddModal(true);
  };

  const openEditProductModal = (p: ProductDetail) => {
    setEditingProduct(p);
    setName(p.name);
    setDescription(p.description || "");
    setCategoryId(p.category_id || "");
    setSku(p.sku || "");
    setBarcode(p.barcode || "");
    setUnitType(p.unit_type || "UN");
    setCostInput(centsToInputValue(p.cost_price_cents));
    setSaleInput(centsToInputValue(p.sale_price_cents));
    setMinStock(String(p.min_stock ?? 0));
    setInitialStock(String(p.current_stock ?? 0));
    setAllowFractional(p.allow_fractional);
    setErrorMsg(null);
    setShowAddModal(true);
  };

  const openCreateVariantModal = (p: ProductDetail) => {
    setEditingVariant(null);
    setVariantModalProduct(p);
    setVariantName("");
    setVariantSku("");
    setVariantBarcode("");
    setVariantCostInput("");
    setVariantSaleInput("");
    setVariantStock("5");
    setVariantMinStock("2");
    setErrorMsg(null);
  };

  const openEditVariantModal = (p: ProductDetail, v: VariantDetail) => {
    setEditingVariant(v);
    setVariantModalProduct(p);
    setVariantName(v.name);
    setVariantSku(v.sku || "");
    setVariantBarcode(v.barcode || "");
    setVariantCostInput(centsToInputValue(v.cost_price_cents));
    setVariantSaleInput(centsToInputValue(v.sale_price_cents));
    setVariantStock(String(v.current_stock ?? 0));
    setVariantMinStock(String(v.min_stock ?? 0));
    setErrorMsg(null);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !saleInput) return;

    setIsSaving(true);
    setFeedback(null);
    setErrorMsg(null);

    try {
      if (editingProduct) {
        await updateProductIpc({
          id: editingProduct.id,
          name,
          description: description || undefined,
          category_id: categoryId || undefined,
          sku: sku || undefined,
          barcode: barcode || undefined,
          unit_type: unitType,
          cost_price_cents: parseCurrencyToCents(costInput),
          sale_price_cents: parseCurrencyToCents(saleInput),
          min_stock: parseFloat(minStock) || 0,
          allow_fractional: allowFractional,
          active: editingProduct.active,
        });
        setFeedback(`Produto '${name}' atualizado com sucesso!`);
      } else {
        await createProductIpc({
          name,
          description: description || undefined,
          category_id: categoryId || undefined,
          sku: sku || undefined,
          barcode: barcode || undefined,
          unit_type: unitType,
          cost_price_cents: parseCurrencyToCents(costInput),
          sale_price_cents: parseCurrencyToCents(saleInput),
          min_stock: parseFloat(minStock) || 0,
          initial_stock: parseFloat(initialStock) || 0,
          allow_fractional: allowFractional,
        });
        setFeedback(`Produto '${name}' cadastrado com sucesso!`);
      }

      setShowAddModal(false);
      setEditingProduct(null);
      await loadAll();
      setTimeout(() => setFeedback(null), 3500);
    } catch (err: unknown) {
      setErrorMsg(typeof err === "string" ? err : err instanceof Error ? err.message : "Erro ao salvar produto");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!variantModalProduct || !variantName) return;

    setIsSaving(true);
    setErrorMsg(null);
    try {
      if (editingVariant) {
        await updateVariantIpc({
          id: editingVariant.id,
          name: variantName,
          sku: variantSku || undefined,
          barcode: variantBarcode || undefined,
          cost_price_cents: variantCostInput ? parseCurrencyToCents(variantCostInput) : undefined,
          sale_price_cents: variantSaleInput ? parseCurrencyToCents(variantSaleInput) : undefined,
          min_stock: parseFloat(variantMinStock) || 0,
          active: editingVariant.active,
        });
        setFeedback(`Variante '${variantName}' atualizada com sucesso!`);
      } else {
        await createVariantIpc({
          product_id: variantModalProduct.id,
          name: variantName,
          sku: variantSku || undefined,
          barcode: variantBarcode || undefined,
          cost_price_cents: variantCostInput ? parseCurrencyToCents(variantCostInput) : undefined,
          sale_price_cents: variantSaleInput ? parseCurrencyToCents(variantSaleInput) : undefined,
          initial_stock: parseFloat(variantStock) || 0,
          min_stock: parseFloat(variantMinStock) || 2,
        });
        setFeedback(`Variante '${variantName}' adicionada a '${variantModalProduct.name}'!`);
      }

      setVariantModalProduct(null);
      setEditingVariant(null);
      await loadAll();
      setTimeout(() => setFeedback(null), 3500);
    } catch (err: unknown) {
      setErrorMsg(typeof err === "string" ? err : err instanceof Error ? err.message : "Erro ao salvar variante");
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsSaving(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      if (deleteTarget.type === "product") {
        await deleteProductIpc(deleteTarget.id);
        setFeedback(`Produto '${deleteTarget.name}' excluído com sucesso!`);
      } else {
        await deleteVariantIpc(deleteTarget.id);
        setFeedback(`Variante '${deleteTarget.name}' excluída com sucesso!`);
      }
      setDeleteTarget(null);
      await loadAll();
      setTimeout(() => setFeedback(null), 3500);
    } catch (err: unknown) {
      setErrorMsg(typeof err === "string" ? err : err instanceof Error ? err.message : "Erro ao excluir item");
    } finally {
      setIsSaving(false);
    }
  };

  const filteredProducts = products.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      (p.sku && p.sku.toLowerCase().includes(search.toLowerCase())) ||
      (p.barcode && p.barcode.includes(search))
  );

  return (
    <div className="p-8 max-w-7xl mx-auto flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2.5">
            <Package className="w-6 h-6 text-[var(--primary)]" />
            Catálogo de Produtos, Variantes & Preços
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Cadastro de itens simples, variantes de atributos, códigos EAN/SKU e produtos por peso para balança.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setNewCategoryName("");
              setErrorMsg(null);
              setShowCategoryModal(true);
            }}
            className="gap-2"
          >
            <Tag className="w-4 h-4" /> Nova Categoria
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setCsvResult(null);
              setErrorMsg(null);
              setShowCsvModal(true);
            }}
            className="gap-2"
          >
            <Upload className="w-4 h-4" /> Importar CSV
          </Button>
          <Button onClick={openCreateProductModal} className="gap-2">
            <Plus className="w-4 h-4" /> Novo Produto
          </Button>
        </div>
      </div>

      {feedback && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs rounded-lg flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs rounded-lg flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg(null)} className="font-bold cursor-pointer">✕</button>
        </div>
      )}

      {/* Tabela de Produtos com Variantes Expansíveis */}
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <div className="relative w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome, SKU ou código..."
              className="pl-9 h-10"
            />
          </div>
          <span className="text-xs text-slate-400">
            Total: <strong>{filteredProducts.length}</strong> produtos cadastrados
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-400 uppercase border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-3 w-8"></th>
                <th className="py-3 px-4">Produto & Detalhes</th>
                <th className="py-3 px-4">Categoria</th>
                <th className="py-3 px-4">Unidade</th>
                <th className="py-3 px-4">Preço Custo</th>
                <th className="py-3 px-4">Preço Venda</th>
                <th className="py-3 px-4">Estoque</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredProducts.map((p) => {
                const isExpanded = !!expandedProducts[p.id];
                const hasVariants = p.variants.length > 0;

                return (
                  <React.Fragment key={p.id}>
                    <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-3">
                        {hasVariants ? (
                          <button
                            onClick={() => toggleExpand(p.id)}
                            className="p-1 rounded text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          </button>
                        ) : null}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                          {p.name}
                          {p.allow_fractional && (
                            <span title="Produto fracionado por balança (KG)">
                              <Scale className="w-3.5 h-3.5 text-amber-500" />
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 flex items-center gap-2 mt-0.5">
                          {p.barcode && (
                            <span className="flex items-center gap-1">
                              <Barcode className="w-3 h-3" /> {p.barcode}
                            </span>
                          )}
                          {p.sku && <span>SKU: {p.sku}</span>}
                          {hasVariants && (
                            <span className="text-[var(--primary)] font-medium">
                              ({p.variants.length} variantes)
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant="neutral">{p.category_name || "Geral"}</Badge>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs">{p.unit_type}</td>
                      <td className="py-3 px-4 text-slate-500">{formatCurrency(p.cost_price_cents)}</td>
                      <td className="py-3 px-4 font-bold text-slate-800 dark:text-slate-100">
                        {formatCurrency(p.sale_price_cents)}
                      </td>
                      <td className="py-3 px-4 font-medium">
                        {p.current_stock} {p.unit_type.toLowerCase()}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openCreateVariantModal(p)}
                            className="text-xs gap-1"
                          >
                            <Plus className="w-3 h-3" /> Variante
                          </Button>
                          <button
                            type="button"
                            onClick={() => openEditProductModal(p)}
                            title="Editar produto"
                            className="p-2 rounded-md text-slate-400 hover:text-[var(--primary)] hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ type: "product", id: p.id, name: p.name })}
                            title="Excluir produto"
                            className="p-2 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>

                    {/* Linhas de Variantes quando Expandido */}
                    {isExpanded &&
                      p.variants.map((v) => (
                        <tr key={v.id} className="bg-slate-50/80 dark:bg-slate-900/40 text-xs">
                          <td></td>
                          <td className="py-2.5 px-4 pl-8" colSpan={2}>
                            <div className="font-medium text-slate-700 dark:text-slate-300 flex items-center gap-2">
                              <Layers className="w-3 h-3 text-[var(--primary)]" />
                              Variante: <strong>{v.name}</strong>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {v.barcode ? `EAN: ${v.barcode}` : ""} {v.sku ? `• SKU: ${v.sku}` : ""}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 font-mono">{p.unit_type}</td>
                          <td className="py-2.5 px-4 text-slate-400">
                            {v.cost_price_cents ? formatCurrency(v.cost_price_cents) : "Padrão"}
                          </td>
                          <td className="py-2.5 px-4 font-bold text-slate-700 dark:text-slate-200">
                            {v.sale_price_cents ? formatCurrency(v.sale_price_cents) : formatCurrency(p.sale_price_cents)}
                          </td>
                          <td className="py-2.5 px-4 font-semibold text-slate-600 dark:text-slate-300">
                            {v.current_stock} un
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openEditVariantModal(p, v)}
                                title="Editar variante"
                                className="p-1.5 rounded-md text-slate-400 hover:text-[var(--primary)] hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget({ type: "variant", id: v.id, name: `${p.name} — ${v.name}` })}
                                title="Excluir variante"
                                className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modal Novo / Editar Produto */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-2xl w-full p-6 max-h-[90vh] overflow-y-auto">
            <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 mb-4 pb-2 border-b border-slate-100 dark:border-slate-800">
              {editingProduct ? "Editar Produto" : "Cadastrar Novo Produto"}
            </h3>

            <form onSubmit={handleSaveProduct} className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <Input
                  label="Nome do Produto *"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Queijo Minas Artesanal"
                  required
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Categoria
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setNewCategoryName("");
                      setShowCategoryModal(true);
                    }}
                    className="text-[11px] font-semibold text-[var(--primary)] hover:underline cursor-pointer"
                  >
                    + Nova categoria
                  </button>
                </div>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="h-10 px-3 rounded-[var(--radius)] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                >
                  <option value="">Sem categoria (Geral)</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Unidade de Medida
                </label>
                <select
                  value={unitType}
                  onChange={(e) => setUnitType(e.target.value)}
                  className="h-10 px-3 rounded-[var(--radius)] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                >
                  <option value="UN">UN (Unidade)</option>
                  <option value="KG">KG (Quilo - Balança)</option>
                  <option value="LT">LT (Litro)</option>
                  <option value="MT">MT (Metro)</option>
                  <option value="CX">CX (Caixa)</option>
                </select>
              </div>

              <Input
                label="Código de Barras / EAN-13"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="Ex: 7891234567890"
              />

              <Input
                label="SKU / Código Interno"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="Ex: PROD-001"
              />

              <Input
                label="Preço de Custo (R$)"
                value={costInput}
                onChange={(e) => setCostInput(e.target.value)}
                placeholder="0,00"
              />

              <Input
                label="Preço de Venda (R$) *"
                value={saleInput}
                onChange={(e) => setSaleInput(e.target.value)}
                placeholder="0,00"
                required
              />

              {!editingProduct ? (
                <Input
                  label="Estoque Inicial"
                  type="number"
                  step="any"
                  value={initialStock}
                  onChange={(e) => setInitialStock(e.target.value)}
                />
              ) : (
                <div className="flex flex-col justify-center px-3 py-2 rounded-[var(--radius)] border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-500">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    Estoque atual: {editingProduct.current_stock} {editingProduct.unit_type.toLowerCase()}
                  </span>
                  <span>Alterações de quantidade são auditadas em Estoque & Inventário.</span>
                </div>
              )}

              <Input
                label="Estoque Mínimo para Alerta"
                type="number"
                step="any"
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
              />

              <div className="md:col-span-2">
                <label className="flex items-center gap-2 cursor-pointer text-sm font-medium text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={allowFractional}
                    onChange={(e) => setAllowFractional(e.target.checked)}
                    className="w-4 h-4 rounded text-[var(--primary)]"
                  />
                  <span>Permitir venda fracionada (Check-out com pesagem na balança comercial)</span>
                </label>
              </div>

              <div className="md:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setShowAddModal(false);
                    setEditingProduct(null);
                  }}
                >
                  Cancelar
                </Button>
                <Button type="submit" isLoading={isSaving}>
                  {editingProduct ? "Salvar Alterações" : "Cadastrar Produto"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Nova / Editar Variante */}
      {variantModalProduct && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-md w-full p-6">
            <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 mb-1">
              {editingVariant ? "Editar Variante" : "Nova Variante"}
            </h3>
            <p className="text-xs text-slate-400 mb-4 pb-2 border-b border-slate-100 dark:border-slate-800">
              Produto pai: <strong>{variantModalProduct.name}</strong>
            </p>

            <form onSubmit={handleSaveVariant} className="flex flex-col gap-4">
              <Input
                label="Nome da Variante *"
                value={variantName}
                onChange={(e) => setVariantName(e.target.value)}
                placeholder="Ex: Tamanho G / Cor Azul / 220V"
                required
                autoFocus
              />

              <Input
                label="SKU da Variante"
                value={variantSku}
                onChange={(e) => setVariantSku(e.target.value)}
                placeholder="Ex: PROD-AZUL-G"
              />

              <Input
                label="Código de Barras Específico"
                value={variantBarcode}
                onChange={(e) => setVariantBarcode(e.target.value)}
                placeholder="Ex: 7891234567891"
              />

              <Input
                label="Preço de Custo Próprio (R$ - opcional)"
                value={variantCostInput}
                onChange={(e) => setVariantCostInput(e.target.value)}
                placeholder={`Se vazio, usa ${formatCurrency(variantModalProduct.cost_price_cents)}`}
              />

              <Input
                label="Preço de Venda Próprio (R$ - opcional)"
                value={variantSaleInput}
                onChange={(e) => setVariantSaleInput(e.target.value)}
                placeholder={`Se vazio, usa ${formatCurrency(variantModalProduct.sale_price_cents)}`}
              />

              {!editingVariant && (
                <Input
                  label="Estoque Inicial da Variante"
                  type="number"
                  step="any"
                  value={variantStock}
                  onChange={(e) => setVariantStock(e.target.value)}
                />
              )}

              <Input
                label="Estoque Mínimo da Variante"
                type="number"
                step="any"
                value={variantMinStock}
                onChange={(e) => setVariantMinStock(e.target.value)}
              />

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setVariantModalProduct(null);
                    setEditingVariant(null);
                  }}
                >
                  Cancelar
                </Button>
                <Button type="submit" isLoading={isSaving}>
                  {editingVariant ? "Salvar Alterações" : "Adicionar Variante"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Importação CSV de Produtos e Estoque Inicial (P1) */}
      {showCsvModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-2xl w-full p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <Upload className="w-5 h-5 text-[var(--primary)]" />
                  Importação CSV de Produtos & Estoque Inicial
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Formato: <code className="font-mono">nome;sku;codigo_barras;unidade;custo;venda;estoque_inicial;estoque_minimo</code>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCsvModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleImportCsvSubmit} className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label className="font-semibold text-slate-600 dark:text-slate-300">
                  Carregar arquivo .csv ou colar abaixo:
                </label>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleCsvFileUpload}
                  className="text-xs text-slate-500"
                />
              </div>

              <textarea
                rows={8}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder={"nome;sku;codigo_barras;unidade;custo;venda;estoque_inicial;estoque_minimo\nCafé Torrado 500g;CAF-500;7891000100103;UN;12,50;24,90;30;5"}
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs text-slate-800 dark:text-slate-200"
              />

              {csvResult && (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs flex flex-col gap-1">
                  <div>
                    <strong className="text-emerald-600">{csvResult.imported_count} importado(s)</strong> •{" "}
                    <strong className="text-amber-600">{csvResult.skipped_count} ignorado(s)</strong>
                  </div>
                  {csvResult.errors.length > 0 && (
                    <ul className="list-disc pl-4 text-rose-500 max-h-24 overflow-y-auto">
                      {csvResult.errors.map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setShowCsvModal(false)}>
                  Fechar
                </Button>
                <Button type="submit" isLoading={isImportingCsv}>
                  Importar Catálogo CSV
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Cadastro de Categorias */}
      {showCategoryModal && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-md w-full p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <Tag className="w-5 h-5 text-[var(--primary)]" />
                Cadastrar Categoria
              </h3>
              <button
                type="button"
                onClick={() => setShowCategoryModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateCategory} className="flex flex-col gap-4">
              <Input
                label="Nome da Categoria *"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="Ex: Bebidas, Padaria, Hortifrúti..."
                required
                autoFocus
              />

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Cor da Etiqueta (opcional)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={newCategoryColor}
                    onChange={(e) => setNewCategoryColor(e.target.value)}
                    className="h-9 w-12 rounded cursor-pointer border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <span className="text-xs font-mono text-slate-500">{newCategoryColor}</span>
                </div>
              </div>

              {categories.length > 0 && (
                <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[11px] font-semibold text-slate-400 uppercase">
                    Categorias cadastradas ({categories.length})
                  </span>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {categories.map((c) => (
                      <span
                        key={c.id}
                        className="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                      >
                        {c.name}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setShowCategoryModal(false)}>
                  Cancelar
                </Button>
                <Button type="submit" isLoading={isSavingCategory}>
                  Salvar Categoria
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Confirmação de Exclusão */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-md w-full p-6">
            <h3 className="font-bold text-lg text-rose-600 flex items-center gap-2 mb-2">
              <AlertTriangle className="w-5 h-5" />
              Confirmar Exclusão
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 mb-4">
              Deseja excluir {deleteTarget.type === "product" ? "o produto" : "a variante"}{" "}
              <strong>{deleteTarget.name}</strong>?
              {deleteTarget.type === "product" &&
                " As variantes vinculadas também serão removidas do catálogo, preservando o histórico de vendas."}
            </p>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
                Cancelar
              </Button>
              <Button
                type="button"
                isLoading={isSaving}
                onClick={handleConfirmDelete}
                className="bg-rose-600 hover:bg-rose-700 text-white"
              >
                Excluir
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
