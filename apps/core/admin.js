import { neon } from '@neondatabase/serverless';
import { randomBytes, createHash, timingSafeEqual, scrypt as scryptCb } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt=promisify(scryptCb);
const hash=v=>createHash('sha256').update(v).digest('hex');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const db=()=>neon(process.env.DATABASE_URL);
const cookie=req=>String(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('__Host-pdv_session='))?.split('=')[1]||'';
const setCookie=(res,value,max)=>res.setHeader('Set-Cookie','__Host-pdv_session='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+max);
const safe=(a,b)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)};
export function registerAdmin(app){
 app.use('/api/admin', (req,res,next)=>{res.setHeader('Cache-Control','no-store');if(!['GET','HEAD'].includes(req.method)&&req.headers['x-pdv-request']!=='1')return res.status(403).json({error:'Solicitação inválida'});next();});
 app.post('/api/admin/login',async(req,res)=>{
  const configured=process.env.ADMIN_PASSWORD_HASH;
  if(!configured||!process.env.ADMIN_EMAIL)return res.status(503).json({error:'Acesso administrativo não configurado'});
  const [salt,digest]=configured.split(':');
  if(!/^[0-9a-f]{32}$/.test(salt||'')||! /^[0-9a-f]{128}$/.test(digest||''))return res.status(503).json({error:'Acesso administrativo não configurado'});
  const {email,password}=req.body||{};
  if(typeof email!=='string'||typeof password!=='string'||password.length>256||email.length>254)return res.status(400).json({error:'Credenciais inválidas'});
  const sql=db();
  const [limit]=await sql`INSERT INTO admin_login_limits(bucket,attempts) VALUES ('admin',1) ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN admin_login_limits.window_start < now()-interval '15 minutes' THEN 1 ELSE admin_login_limits.attempts+1 END, window_start=CASE WHEN admin_login_limits.window_start < now()-interval '15 minutes' THEN now() ELSE admin_login_limits.window_start END RETURNING attempts`;
  if(limit.attempts>10)return res.status(429).json({error:'Limite temporário de tentativas atingido'});
  const derived=(await scrypt(password,Buffer.from(salt,'hex'),64,{N:32768,r:8,p:1,maxmem:64*1024*1024})).toString('hex');
  if(!safe(email.trim().toLowerCase(),process.env.ADMIN_EMAIL.trim().toLowerCase())||!safe(derived,digest))return res.status(401).json({error:'Credenciais inválidas'});
  const token=randomBytes(32).toString('hex');
  await sql.transaction([sql`INSERT INTO admin_sessions(token_hash,expires_at) VALUES (${hash(token)},now()+interval '8 hours')`,sql`INSERT INTO admin_audit_logs(action) VALUES ('LOGIN')`]);
  setCookie(res,token,28800);return res.json({ok:true});
 });
 app.use('/api/admin',async(req,res,next)=>{
  const token=cookie(req);if(!/^[0-9a-f]{64}$/.test(token))return res.status(401).json({error:'Autenticação necessária'});
  const sql=db();const rows=await sql`SELECT 1 FROM admin_sessions WHERE token_hash=${hash(token)} AND expires_at>now()`;
  if(!rows.length)return res.status(401).json({error:'Sessão expirada'});next();
 });
 app.post('/api/admin/logout',async(req,res)=>{const sql=db();await sql`DELETE FROM admin_sessions WHERE token_hash=${hash(cookie(req))}`;setCookie(res,'',0);res.json({ok:true});});
 app.get('/api/admin/companies',async(req,res)=>{const sql=db();res.json(await sql`SELECT id,name,tax_id,created_at FROM companies ORDER BY created_at DESC LIMIT 500`);});
 app.post('/api/admin/companies',async(req,res)=>{
  const {name,tax_id}=req.body||{};if(typeof name!=='string'||!name.trim()||name.length>160|| (tax_id!=null&&(typeof tax_id!=='string'||!/^\d{14}$/.test(tax_id))))return res.status(400).json({error:'Informe nome e CNPJ válido em formato de 14 dígitos (opcional)'});
  const sql=db();const id=randomUUID();await sql.transaction([sql`INSERT INTO companies(id,name,tax_id) VALUES (${id},${name.trim()},${tax_id||null})`,sql`INSERT INTO admin_audit_logs(action,entity_id) VALUES ('COMPANY_CREATED',${id})`]);res.status(201).json({id});
 });
 app.get('/api/admin/installations',async(req,res)=>{const sql=db();res.json(await sql`SELECT i.id,i.company_id,i.machine_id,i.active,i.created_at,c.name AS company_name FROM installations i JOIN companies c ON c.id=i.company_id ORDER BY i.created_at DESC LIMIT 500`);});
 app.post('/api/admin/installations',async(req,res)=>{
 const {company_id,machine_id}=req.body||{};if(!uuid.test(company_id||'')||typeof machine_id!=='string'||!machine_id.trim()||machine_id.length>128)return res.status(400).json({error:'Empresa ou identificador inválido'});
 const sql=db();const id=randomUUID();await sql.transaction([sql`INSERT INTO installations(id,company_id,machine_id) VALUES (${id},${company_id},${machine_id.trim()})`,sql`INSERT INTO admin_audit_logs(action,entity_id) VALUES ('INSTALLATION_CREATED',${id})`]);res.status(201).json({id});
 });
}
function randomUUID(){return globalThis.crypto.randomUUID();}
