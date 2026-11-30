use konnexy_pdv_core_lib::white_label::{load_brand_config, BrandConfig};
use std::path::Path;

#[test]
fn test_default_brand_config() {
    let config = BrandConfig::default();
    assert_eq!(config.app_name, "Konnexy PDV Core");
    assert_eq!(config.theme.primary_color, "#0284c7");
    assert_eq!(config.theme.accent_color, "#0ea5e9");
    assert!(config.modules.pos);
    assert!(config.modules.dashboard);
}

#[test]
fn test_load_brand_config_from_file() {
    let config = load_brand_config(Path::new("../brand.config.json"));
    assert_eq!(config.app_name, "Konnexy PDV Core");
    assert_eq!(config.theme.primary_color, "#0284c7");
    assert_eq!(config.theme.accent_color, "#0ea5e9");
}
