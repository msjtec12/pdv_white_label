import { neon } from '@neondatabase/serverless';
export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET') return res.status(405).json({ok:false});
  try {
    if(!process.env.DATABASE_URL) return res.status(503).json({ok:false});
    const sql=neon(process.env.DATABASE_URL);
    await sql`SELECT 1`;
    return res.status(200).json({ok:true});
  } catch {return res.status(503).json({ok:false});}
}