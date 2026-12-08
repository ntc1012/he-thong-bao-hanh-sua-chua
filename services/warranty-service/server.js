import express from 'express';
import mysql from 'mysql2/promise';
const db = mysql.createPool({host:process.env.DB_HOST,user:process.env.DB_USER,database:process.env.DB_NAME,password:process.env.DB_PASSWORD,dateStrings:true});
const app = express();
app.use(express.json({limit:'16kb'}));
async function get(url) {
  const response = await fetch(url,{signal:AbortSignal.timeout(3000)});
  if(!response.ok) {
    const error = new Error('Upstream failure');
    error.status = response.status===404 ? 404 : 503;
    throw error;
  }
  return response.json();
}
app.get('/health',async(req,res)=>{await db.query('SELECT 1');res.json({status:'ready'});});

await db.query('CREATE TABLE IF NOT EXISTS warranty_policies(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,brand VARCHAR(120) UNIQUE NOT NULL,months INT UNSIGNED NOT NULL)');
await db.query('CREATE TABLE IF NOT EXISTS warranty_checks(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,device_id INT UNSIGNED NOT NULL,result BOOLEAN NOT NULL,checked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
app.get('/warranty/policies',async(req,res)=>{const [rows]=await db.query('SELECT * FROM warranty_policies ORDER BY brand');res.json(rows);});
app.post('/warranty/policies',async(req,res)=>{
  const {brand,months}=req.body || {};
  if(typeof brand!=='string' || !brand.trim() || brand.length>120 || !Number.isInteger(months) || months<1 || months>120)
    return res.status(400).json({error:'INVALID_POLICY'});
  await db.execute('INSERT INTO warranty_policies(brand,months) VALUES(?,?) ON DUPLICATE KEY UPDATE months=?',[brand.trim(),months,months]);
  res.status(201).json({brand:brand.trim(),months});
});
app.get('/warranty/check',async(req,res)=>{
  if(typeof req.query.serial!=='string' || !req.query.serial || req.query.serial.length>120)
    return res.status(400).json({error:'INVALID_SERIAL'});
  const device=await get(process.env.DEVICE_URL+'/devices/serial/'+encodeURIComponent(req.query.serial));
  const [[policy]]=await db.execute('SELECT months FROM warranty_policies WHERE brand=?',[device.brand]);
  let expires=null;
  if(policy){
    const purchased=new Date(device.purchase_date+'T00:00:00Z');
    const year=purchased.getUTCFullYear();
    const month=purchased.getUTCMonth()+policy.months;
    const lastDay=new Date(Date.UTC(year,month+1,0)).getUTCDate();
    expires=new Date(Date.UTC(year,month,Math.min(purchased.getUTCDate(),lastDay))).toISOString().slice(0,10);
  }
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Bangkok'});
  const covered=Boolean(expires && device.purchase_date<=today && today<=expires);
  await db.execute('INSERT INTO warranty_checks(device_id,result) VALUES(?,?)',[device.id,covered]);
  res.json({device_id:device.id,is_warranty:covered,expires_on:expires,reason:!policy?'NO_POLICY':covered?'COVERED':'EXPIRED_OR_FUTURE_PURCHASE'});
});
app.use((err,req,res,next)=>{res.status(err.status || 503).json({error:err.status===404?'NOT_FOUND':err.status===400?'INVALID_REQUEST':'SERVICE_UNAVAILABLE'});});
app.listen(Number(process.env.PORT));
