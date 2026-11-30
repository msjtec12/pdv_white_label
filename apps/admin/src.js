import './style.css';
const root = document.querySelector('#app');
root.innerHTML = '<h1>Konnexy PDV</h1><p>Infraestrutura administrativa</p><p id="status" role="status">Verificando conexão…</p><p>O gerenciamento de clientes e instalações requer autenticação administrativa e ainda não está habilitado.</p>';
fetch('/api/health', {cache:'no-store'}).then(async r => { if (!r.ok) throw Error(); const result=await r.json(); document.querySelector('#status').textContent=result.ok===true?'Serviço conectado ao banco remoto.':'Serviço indisponível.'; }).catch(()=>{document.querySelector('#status').textContent='Serviço indisponível ou não configurado.';});
