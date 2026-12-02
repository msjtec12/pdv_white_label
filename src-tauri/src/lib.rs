pub mod auth;
pub mod commands;
pub mod db;
pub mod domain;
pub mod hardware;
pub mod security;
pub mod white_label;

use std::path::PathBuf;
use std::sync::Arc;
use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            // Localização do banco de dados SQLite local
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("./data"));
            
            let db_path = app_data_dir.join("pdv_core.db");
            let backup_dir = app_data_dir.join("backups");
            
            let db_manager = db::DatabaseManager::new(db_path.clone())
                .expect("Falha crítica ao inicializar banco de dados SQLite e migrações");

            let sync_worker_state = Arc::new(commands::sync::SyncWorkerState::new());
            commands::sync::spawn_background_sync_worker(
                db_path,
                backup_dir,
                Arc::clone(&sync_worker_state),
            );

            app.manage(db_manager);
            app.manage(auth::session::SessionManager::new());
            app.manage(sync_worker_state);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // Comandos de Sistema e White Label
            commands::db::get_system_status,
            commands::white_label::get_white_label_config,
            commands::white_label::save_company_settings,
            // Comandos de Primeiro Acesso, Sessão, Autenticação e Usuários (P0 Hardening)
            commands::auth::get_setup_status,
            commands::auth::complete_initial_setup,
            commands::auth::get_active_session,
            commands::auth::logout_session,
            commands::auth::lock_session,
            commands::auth::unlock_session_with_pin,
            commands::auth::change_own_password,
            commands::auth::login,
            commands::auth::verify_pin,
            commands::auth::list_users,
            commands::auth::create_user,
            commands::auth::update_user,
            // Comandos de Produtos, Variantes e Estoque (Fase 2)
            commands::products::list_categories,
            commands::products::create_category,
            commands::products::list_products,
            commands::products::create_product,
            commands::products::update_product,
            commands::products::delete_product,
            commands::products::create_variant,
            commands::products::update_variant,
            commands::products::delete_variant,
            commands::products::record_stock_movement,
            commands::products::list_stock_movements,
            commands::products::import_products_csv,
            // Comandos de Caixa e Sessões (Fase 3)
            commands::pos_session::get_current_pos_session,
            commands::pos_session::open_pos_session,
            commands::pos_session::record_cash_movement,
            commands::pos_session::close_pos_session,
            // Comandos de Vendas e Cancelamento Atômico (Fase 3)
            commands::sales::create_sale,
            commands::sales::cancel_sale,
            commands::sales::suspend_sale,
            commands::sales::list_suspended_sales,
            commands::sales::resume_suspended_sale,
            commands::sales::list_recent_sales,
            // Comandos de Hardware e Impressão ESC/POS (Fase 3)
            commands::hardware::list_system_printers,
            commands::hardware::test_printer,
            commands::hardware::print_sale_receipt,
            commands::hardware::trigger_cash_drawer,
            // Comandos de CRM e Clientes (Fase 4)
            commands::customers::list_customers,
            commands::customers::create_customer,
            commands::customers::update_customer,
            commands::customers::delete_customer,
            commands::customers::adjust_loyalty_points,
            // Comandos de Fornecedores (Fase 4)
            commands::suppliers::list_suppliers,
            commands::suppliers::create_supplier,
            commands::suppliers::update_supplier,
            commands::suppliers::delete_supplier,
            // Comandos de Compras e Entrada de Estoque (Fase 4)
            commands::purchases::list_purchases,
            commands::purchases::create_purchase,
            commands::purchases::receive_purchase,
            commands::purchases::cancel_purchase,
            // Comandos Financeiros (Fase 4)
            commands::financial::list_financial_categories,
            commands::financial::list_accounts_payable,
            commands::financial::create_account_payable,
            commands::financial::pay_account_payable,
            commands::financial::cancel_account_payable,
            commands::financial::list_accounts_receivable,
            commands::financial::create_account_receivable,
            commands::financial::receive_account_receivable,
            commands::financial::cancel_account_receivable,
            commands::financial::get_financial_summary,
            // Comandos de Relatórios e Curva ABC (Fase 4)
            commands::reports::get_sales_report,
            commands::reports::get_top_products_report,
            commands::reports::get_cash_flow_report,
            // Comandos de Licenciamento Criptográfico (Fase 5)
            commands::license::get_machine_id,
            commands::license::get_license_status,
            commands::license::install_license,
            // Comandos de Backup e Restauração Segura (Fase 5)
            commands::backup::create_backup,
            commands::backup::list_backups,
            commands::backup::verify_backup_integrity,
            commands::backup::validate_and_restore_backup,
            commands::backup::get_backup_settings,
            commands::backup::save_backup_settings,
            // Comandos de Sincronização Offline-First e Multi-Caixa (Fase 5 / Homologação)
            commands::sync::get_sync_settings,
            commands::sync::save_sync_settings,
            commands::sync::get_sync_status,
            commands::sync::enqueue_sync_item,
            commands::sync::process_sync_queue,
            commands::sync::pull_remote_sync_events,
            commands::sync::list_sync_conflicts,
            commands::sync::resolve_sync_conflict,
            commands::sync::retry_failed_sync,
            commands::sync::clear_completed_sync,
            // Comandos de Auditoria Avançada (Fase 6)
            commands::audit::list_audit_logs,
            commands::audit::record_custom_audit_log,
        ])
        .run(tauri::generate_context!())
        .expect("Erro ao executar aplicação Tauri");
}
