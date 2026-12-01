# Serviços em nuvem

O aplicativo Tauri continua local. A Vercel hospeda apenas admin, gateway e core. A rota pública GET /api/health verifica o core pelo binding PDV_CORE_URL, que é injetado pela Vercel. O core consulta o Neon usando DATABASE_URL, configurada apenas no servidor. Não usar VITE_DATABASE_URL nem incluir credenciais no Git.

Esta primeira etapa não oferece administração autenticada, sincronização de vendas, emissão de licenças ou backup remoto. Não disponibilizar dados de clientes até implementar autorização, isolamento por empresa e testes. Aplicar a migration em cloud/migrations/001_initial.sql antes de ativar os módulos. Testar com vercel dev e verificar o endpoint de saúde no preview.
