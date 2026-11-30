//! Módulo de Domínio — Regras e Modelos de Negócio Rust
//!
//! Na Fase 1, este módulo estabelece os tipos fundamentais,
//! garantindo que valores monetários sejam estritamente inteiros (centavos)
//! e que as entidades reflitam a modelagem offline-first.

use serde::{Deserialize, Serialize};

/// Representação estrita de dinheiro em centavos inteiros (ex: R$ 10,50 = 1050).
/// NUNCA utilizar ponto flutuante para dinheiro.
pub type MoneyCents = i64;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProductModel {
    pub id: String,
    pub name: String,
    pub barcode: Option<String>,
    pub sku: Option<String>,
    pub cost_price_cents: MoneyCents,
    pub sale_price_cents: MoneyCents,
    pub current_stock: f64,
    pub active: bool,
}
