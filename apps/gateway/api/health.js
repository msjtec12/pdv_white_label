export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET') return res.status(405).json({ok:false});
  try {
    const base=process.env.PDV_CORE_URL;
    if(!base) return res.status(503).json({ok:false});
    const response=await fetch(new URL('/api/health',base),{signal:AbortSignal.timeout(5000),redirect:'error'});
    if(!response.ok) return res.status(503).json({ok:false});
    const data=await response.json();
    return res.status(data.ok===true?200:503).json({ok:data.ok===true});
  } catch {return res.status(503).json({ok:false});}
}