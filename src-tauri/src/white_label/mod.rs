use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddressConfig {
    pub street: String,
    pub number: String,
    pub neighborhood: String,
    pub city: String,
    pub state: String,
    pub zip: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeConfig {
    pub mode: String,
    pub primary_color: String,
    pub primary_hover: String,
    pub accent_color: String,
    pub border_radius: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModulesConfig {
    pub dashboard: bool,
    pub pos: bool,
    pub products: bool,
    pub inventory: bool,
    pub customers: bool,
    pub suppliers: bool,
    pub financial: bool,
    pub reports: bool,
    pub audit: bool,
    pub settings: bool,
    pub cloud_sync: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiptConfig {
    pub show_logo: bool,
    pub header_lines: Vec<String>,
    pub footer: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrandConfig {
    pub brand_id: String,
    pub app_name: String,
    pub company_name: String,
    pub trade_name: String,
    pub cnpj: String,
    pub ie: String,
    pub phone: String,
    pub email: String,
    pub address: AddressConfig,
    pub theme: ThemeConfig,
    pub modules: ModulesConfig,
    pub receipt: ReceiptConfig,
}

impl Default for BrandConfig {
    fn default() -> Self {
        Self {
            brand_id: "konnexy-default".to_string(),
            app_name: "Konnexy PDV Core".to_string(),
            company_name: "Konnexy Tecnologia Comercial Ltda".to_string(),
            trade_name: "Konnexy Automação".to_string(),
            cnpj: "12.345.678/0001-90".to_string(),
            ie: "123.456.789.000".to_string(),
            phone: "(11) 4002-8922".to_string(),
            email: "contato@konnexy.com.br".to_string(),
            address: AddressConfig {
                street: "Avenida Paulista".to_string(),
                number: "1000".to_string(),
                neighborhood: "Bela Vista".to_string(),
                city: "São Paulo".to_string(),
                state: "SP".to_string(),
                zip: "01310-100".to_string(),
            },
            theme: ThemeConfig {
                mode: "light".to_string(),
                primary_color: "#0284c7".to_string(),
                primary_hover: "#0369a1".to_string(),
                accent_color: "#0ea5e9".to_string(),
                border_radius: "0.5rem".to_string(),
            },
            modules: ModulesConfig {
                dashboard: true,
                pos: true,
                products: true,
                inventory: true,
                customers: true,
                suppliers: true,
                financial: true,
                reports: true,
                audit: true,
                settings: true,
                cloud_sync: false,
            },
            receipt: ReceiptConfig {
                show_logo: true,
                header_lines: vec![
                    "Konnexy PDV - Automação Comercial".to_string(),
                    "CNPJ: 12.345.678/0001-90".to_string(),
                ],
                footer: "Obrigado pela preferência! Volte sempre.".to_string(),
            },
        }
    }
}

pub fn load_brand_config<P: AsRef<Path>>(path: P) -> BrandConfig {
    if let Ok(content) = fs::read_to_string(path) {
        if let Ok(config) = serde_json::from_str::<BrandConfig>(&content) {
            return config;
        }
    }
    BrandConfig::default()
}
