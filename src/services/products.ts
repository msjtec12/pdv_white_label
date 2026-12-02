/**
 * Konnexy PDV Core — Camada de Produtos, Variantes e Estoque (Fase 2)
 */

export interface CategoryItem {
  id: string;
  name: string;
  color_hex?: string;
}

export interface VariantDetail {
  id: string;
  product_id: string;
  name: string;
  sku?: string;
  barcode?: string;
  cost_price_cents?: number;
  sale_price_cents?: number;
  current_stock: number;
  min_stock: number;
  active: boolean;
}

export interface ProductDetail {
  id: string;
  category_id?: string;
  category_name?: string;
  name: string;
  description?: string;
  sku?: string;
  barcode?: string;
  unit_type: string; // UN, KG, LT, MT, CX
  cost_price_cents: number; // Centavos inteiros
  sale_price_cents: number; // Centavos inteiros
  min_stock: number;
  current_stock: number;
  allow_fractional: boolean;
  active: boolean;
  variants: VariantDetail[];
}

export interface CreateProductPayload {
  category_id?: string;
  name: string;
  description?: string;
  sku?: string;
  barcode?: string;
  unit_type: string;
  cost_price_cents: number;
  sale_price_cents: number;
  min_stock: number;
  initial_stock: number;
  allow_fractional: boolean;
}

export interface CreateVariantPayload {
  product_id: string;
  name: string;
  sku?: string;
  barcode?: string;
  cost_price_cents?: number;
  sale_price_cents?: number;
  initial_stock: number;
  min_stock: number;
}

export interface UpdateProductPayload {
  id: string;
  category_id?: string;
  name: string;
  description?: string;
  sku?: string;
  barcode?: string;
  unit_type: string;
  cost_price_cents: number;
  sale_price_cents: number;
  min_stock: number;
  allow_fractional: boolean;
  active?: boolean;
}

export interface UpdateVariantPayload {
  id: string;
  name: string;
  sku?: string;
  barcode?: string;
  cost_price_cents?: number;
  sale_price_cents?: number;
  min_stock: number;
  active?: boolean;
}

export interface StockMovementPayload {
  product_id: string;
  variant_id?: string;
  movement_type: "purchase" | "adjustment_positive" | "adjustment_negative" | "loss" | "return";
  quantity: number;
  reason: string;
  user_id: string;
}

export interface StockMovementRecord {
  id: string;
  product_id: string;
  product_name: string;
  movement_type: string;
  quantity: number;
  previous_stock: number;
  new_stock: number;
  reason?: string;
  user_name: string;
  created_at: string;
}

const isTauriEnv = () => {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
};

// Mocks iniciais para desenvolvimento web / browser fallback
let mockCategories: CategoryItem[] = [
  { id: "cat-1", name: "Bebidas", color_hex: "#0284c7" },
  { id: "cat-2", name: "Panificação & Café", color_hex: "#d97706" },
  { id: "cat-3", name: "Mercearia", color_hex: "#10b981" },
  { id: "cat-4", name: "Hortifrúti / Balança", color_hex: "#16a34a" },
];

let mockProducts: ProductDetail[] = [
  {
    id: "prod-001",
    category_id: "cat-2",
    category_name: "Panificação & Café",
    name: "Café Especial Torrado em Grãos",
    description: "Café arábica 100% especial, notas de chocolate e caramelo",
    sku: "CAF-GRAO",
    barcode: "7891000100011",
    unit_type: "UN",
    cost_price_cents: 1400,
    sale_price_cents: 2890,
    min_stock: 10,
    current_stock: 45,
    allow_fractional: false,
    active: true,
    variants: [
      {
        id: "var-001",
        product_id: "prod-001",
        name: "Pacote 250g",
        sku: "CAF-250G",
        barcode: "7891000100012",
        cost_price_cents: 1400,
        sale_price_cents: 2890,
        current_stock: 25,
        min_stock: 5,
        active: true,
      },
      {
        id: "var-002",
        product_id: "prod-001",
        name: "Pacote 500g",
        sku: "CAF-500G",
        barcode: "7891000100013",
        cost_price_cents: 2600,
        sale_price_cents: 4990,
        current_stock: 20,
        min_stock: 5,
        active: true,
      },
    ],
  },
  {
    id: "prod-002",
    category_id: "cat-4",
    category_name: "Hortifrúti / Balança",
    name: "Maçã Gala Nacional",
    description: "Fruta fresca comercializada por quilo",
    sku: "FRU-MACA",
    barcode: "2000000000015",
    unit_type: "KG",
    cost_price_cents: 450,
    sale_price_cents: 890,
    min_stock: 15,
    current_stock: 38.5,
    allow_fractional: true,
    active: true,
    variants: [],
  },
  {
    id: "prod-003",
    category_id: "cat-1",
    category_name: "Bebidas",
    name: "Água Mineral Natural 500ml",
    description: "Sem gás, garrafa PET",
    sku: "AGU-500",
    barcode: "7891000100028",
    unit_type: "UN",
    cost_price_cents: 150,
    sale_price_cents: 450,
    min_stock: 24,
    current_stock: 96,
    allow_fractional: false,
    active: true,
    variants: [],
  },
];

let mockMovements: StockMovementRecord[] = [
  {
    id: "mov-001",
    product_id: "prod-001",
    product_name: "Café Especial Torrado em Grãos",
    movement_type: "purchase",
    quantity: 50,
    previous_stock: 0,
    new_stock: 50,
    reason: "Entrada de pedido fornecedor #1042",
    user_name: "Administrador do Sistema",
    created_at: new Date(Date.now() - 86400000).toISOString(),
  },
];

export async function listCategoriesIpc(): Promise<CategoryItem[]> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<CategoryItem[]>("list_categories");
  }
  return mockCategories;
}

export async function createCategoryIpc(name: String, colorHex?: string): Promise<CategoryItem> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<CategoryItem>("create_category", { name, colorHex });
  }
  const newCat = { id: `cat-${Date.now()}`, name: name as string, color_hex: colorHex };
  mockCategories.push(newCat);
  return newCat;
}

export async function listProductsIpc(): Promise<ProductDetail[]> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<ProductDetail[]>("list_products");
  }
  return mockProducts;
}

export async function createProductIpc(payload: CreateProductPayload): Promise<ProductDetail> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<ProductDetail>("create_product", { payload });
  }

  const category = mockCategories.find((c) => c.id === payload.category_id);
  const newProd: ProductDetail = {
    id: `prod-${Date.now()}`,
    category_id: payload.category_id,
    category_name: category?.name,
    name: payload.name,
    description: payload.description,
    sku: payload.sku,
    barcode: payload.barcode,
    unit_type: payload.unit_type,
    cost_price_cents: payload.cost_price_cents,
    sale_price_cents: payload.sale_price_cents,
    min_stock: payload.min_stock,
    current_stock: payload.initial_stock,
    allow_fractional: payload.allow_fractional,
    active: true,
    variants: [],
  };

  mockProducts.unshift(newProd);

  if (payload.initial_stock > 0) {
    mockMovements.unshift({
      id: `mov-${Date.now()}`,
      product_id: newProd.id,
      product_name: newProd.name,
      movement_type: "adjustment_positive",
      quantity: payload.initial_stock,
      previous_stock: 0,
      new_stock: payload.initial_stock,
      reason: "Estoque inicial no cadastro",
      user_name: "Administrador do Sistema",
      created_at: new Date().toISOString(),
    });
  }

  return newProd;
}

export async function createVariantIpc(payload: CreateVariantPayload): Promise<VariantDetail> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<VariantDetail>("create_variant", { payload });
  }

  const newVar: VariantDetail = {
    id: `var-${Date.now()}`,
    product_id: payload.product_id,
    name: payload.name,
    sku: payload.sku,
    barcode: payload.barcode,
    cost_price_cents: payload.cost_price_cents,
    sale_price_cents: payload.sale_price_cents,
    current_stock: payload.initial_stock,
    min_stock: payload.min_stock,
    active: true,
  };

  mockProducts = mockProducts.map((p) => {
    if (p.id === payload.product_id) {
      return {
        ...p,
        variants: [...p.variants, newVar],
      };
    }
    return p;
  });

  return newVar;
}

export async function recordStockMovementIpc(payload: StockMovementPayload): Promise<boolean> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("record_stock_movement", { payload });
  }

  const prod = mockProducts.find((p) => p.id === payload.product_id);
  if (!prod) throw new Error("Produto não encontrado");

  const delta =
    payload.movement_type === "purchase" ||
    payload.movement_type === "adjustment_positive" ||
    payload.movement_type === "return"
      ? Math.abs(payload.quantity)
      : -Math.abs(payload.quantity);

  const newStock = prod.current_stock + delta;
  if (newStock < 0 && (payload.movement_type === "loss" || payload.movement_type === "adjustment_negative")) {
    throw new Error(`Estoque insuficiente (Saldo atual: ${prod.current_stock})`);
  }

  prod.current_stock = newStock;

  mockMovements.unshift({
    id: `mov-${Date.now()}`,
    product_id: prod.id,
    product_name: prod.name,
    movement_type: payload.movement_type,
    quantity: Math.abs(payload.quantity),
    previous_stock: prod.current_stock - delta,
    new_stock: newStock,
    reason: payload.reason,
    user_name: "Administrador do Sistema",
    created_at: new Date().toISOString(),
  });

  return true;
}

export async function listStockMovementsIpc(productId?: string): Promise<StockMovementRecord[]> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<StockMovementRecord[]>("list_stock_movements", { productId });
  }

  if (productId) {
    return mockMovements.filter((m) => m.product_id === productId);
  }
  return mockMovements;
}

export async function deleteProductIpc(productId: string): Promise<boolean> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("delete_product", { productId });
  }

  mockProducts = mockProducts.filter((p) => p.id !== productId);
  return true;
}

export async function deleteVariantIpc(variantId: string): Promise<boolean> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("delete_variant", { variantId });
  }

  mockProducts = mockProducts.map((p) => ({
    ...p,
    variants: p.variants.filter((v) => v.id !== variantId),
  }));
  return true;
}

export async function updateProductIpc(payload: UpdateProductPayload): Promise<ProductDetail> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<ProductDetail>("update_product", { payload });
  }

  const idx = mockProducts.findIndex((p) => p.id === payload.id);
  if (idx === -1) throw new Error("Produto não encontrado");
  const updated: ProductDetail = {
    ...mockProducts[idx],
    ...payload,
    active: payload.active ?? mockProducts[idx].active,
  };
  mockProducts[idx] = updated;
  return updated;
}

export async function updateVariantIpc(payload: UpdateVariantPayload): Promise<VariantDetail> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<VariantDetail>("update_variant", { payload });
  }

  for (const prod of mockProducts) {
    const idx = prod.variants.findIndex((v) => v.id === payload.id);
    if (idx !== -1) {
      const updated: VariantDetail = {
        ...prod.variants[idx],
        ...payload,
        active: payload.active ?? prod.variants[idx].active,
      };
      prod.variants[idx] = updated;
      return updated;
    }
  }
  throw new Error("Variante não encontrada");
}

export interface CsvImportSummary {
  imported_count: number;
  skipped_count: number;
  errors: string[];
}

export async function importProductsCsvIpc(csvContent: string): Promise<CsvImportSummary> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<CsvImportSummary>("import_products_csv", { csvContent });
  }
  const lines = csvContent
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return { imported_count: Math.max(0, lines.length - 1), skipped_count: 0, errors: [] };
}
