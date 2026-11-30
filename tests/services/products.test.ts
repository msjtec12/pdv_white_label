import { describe, it, expect } from "vitest";
import { 
  listProductsIpc, 
  createProductIpc, 
  createVariantIpc, 
  recordStockMovementIpc, 
  listStockMovementsIpc 
} from "../../src/services/products";

describe("Konnexy PDV Core — Produtos, Variantes e Estoque (Fase 2)", () => {
  it("deve cadastrar produto com preço em centavos inteiros e estoque inicial", async () => {
    const product = await createProductIpc({
      name: "Chocolate Artesanal 70%",
      sku: "CHO-70",
      barcode: "7899999990011",
      unit_type: "UN",
      cost_price_cents: 800,
      sale_price_cents: 1850,
      min_stock: 5,
      initial_stock: 20,
      allow_fractional: false,
    });

    expect(product.name).toBe("Chocolate Artesanal 70%");
    expect(product.sale_price_cents).toBe(1850); // R$ 18,50 em centavos
    expect(product.current_stock).toBe(20);
  });

  it("deve adicionar variante a um produto existente", async () => {
    const products = await listProductsIpc();
    const parent = products[0];

    const variant = await createVariantIpc({
      product_id: parent.id,
      name: "Tamanho Especial 1kg",
      sku: `${parent.sku}-1KG`,
      barcode: "7899999990022",
      cost_price_cents: 2000,
      sale_price_cents: 3990,
      initial_stock: 12,
      min_stock: 3,
    });

    expect(variant.name).toBe("Tamanho Especial 1kg");
    expect(variant.current_stock).toBe(12);

    const reloaded = await listProductsIpc();
    const updatedParent = reloaded.find((p) => p.id === parent.id);
    expect(updatedParent?.variants.some((v) => v.name === "Tamanho Especial 1kg")).toBe(true);
  });

  it("deve registrar movimentação de compra e atualizar saldo de estoque", async () => {
    const products = await listProductsIpc();
    const prod = products[0];
    const initial = prod.current_stock;

    await recordStockMovementIpc({
      product_id: prod.id,
      movement_type: "purchase",
      quantity: 15,
      reason: "Entrada fornecedor",
      user_id: "admin",
    });

    expect(prod.current_stock).toBe(initial + 15);

    const movements = await listStockMovementsIpc(prod.id);
    expect(movements.some((m) => m.reason === "Entrada fornecedor")).toBe(true);
  });

  it("deve impedir perda ou ajuste negativo se o estoque for insuficiente", async () => {
    const products = await listProductsIpc();
    const prod = products[0];

    await expect(
      recordStockMovementIpc({
        product_id: prod.id,
        movement_type: "loss",
        quantity: prod.current_stock + 9999,
        reason: "Perda excessiva",
        user_id: "admin",
      })
    ).rejects.toThrow(/Estoque insuficiente/);
  });
});
