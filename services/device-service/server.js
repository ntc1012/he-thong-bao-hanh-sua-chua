import express from 'express';
import mysql from 'mysql2/promise';
const db = mysql.createPool({host:process.env.DB_HOST,user:process.env.DB_USER || 'device',database:process.env.DB_NAME || 'device_db',password:process.env.DB_PASSWORD,dateStrings:true});
const app = express();
app.use(express.json({limit:'16kb'}));

await db.query('CREATE TABLE IF NOT EXISTS devices(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, customer_id INT UNSIGNED NOT NULL,name VARCHAR(120) NOT NULL,brand VARCHAR(120) NOT NULL,serial VARCHAR(120) UNIQUE NOT NULL,purchase_date DATE NOT NULL, archived BOOLEAN NOT NULL DEFAULT FALSE)');
const fields = ["customer_id","name","brand","serial","purchase_date"];
const columns = ['id',...fields].join(',');
app.get('/health',async(req,res)=>{
  try {await db.query('SELECT 1');res.json({service:'device',status:'ready'});}
  catch {res.status(503).json({error:'DEVICE_DB_UNAVAILABLE'});}
});
app.get('/devices',async(req,res)=>{
  const [rows]=await db.query('SELECT '+columns+' FROM devices WHERE archived=0 ORDER BY id');
  res.json(rows);
});
app.get(['/devices/:id','/devices/serial/:serial'],async(req,res)=>{
  const bySerial = req.params.serial !== undefined;
  if(!bySerial && !/^\d+$/.test(req.params.id)) return res.status(400).json({error:'INVALID_ID'});
  const [[row]]=await db.execute('SELECT '+columns+' FROM devices WHERE archived=0 AND '+(bySerial?'serial':'id')+'=?',[req.params.serial ?? req.params.id]);
  if(!row) return res.status(404).json({error:'NOT_FOUND'});
  res.json(row);
});
async function save(req,res){
  const input=req.body || {};
  const values=fields.map(k=>typeof input[k]==='string'?input[k].trim():input[k] ?? null);
  const [customerId,name,brand,serial,date]=values;
  const shortText=(v,max)=>typeof v==='string' && v.length>0 && v.length<=max;
  if(!shortText(name,120) || !Number.isSafeInteger(customerId) || customerId<1 || !shortText(brand,120) || !shortText(serial,120) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date || date<'1000-01-01')
    return res.status(400).json({error:'INVALID_FIELDS'});
  const customer=await fetch(process.env.CUSTOMER_URL+'/customers/'+customerId,{signal:AbortSignal.timeout(3000)});
  if(!customer.ok) return res.status(customer.status===404?422:503).json({error:'CUSTOMER_UNAVAILABLE'});
  let id=req.params.id;
  if(id){
    if(!/^\d+$/.test(id)) return res.status(400).json({error:'INVALID_ID'});
    const [result]=await db.execute('UPDATE devices SET '+fields.map(k=>k+'=?').join(',')+' WHERE id=? AND archived=0',[...values,id]);
    if(!result.affectedRows)return res.status(404).json({error:'NOT_FOUND'});
  }else{
    const [result]=await db.execute('INSERT INTO devices ('+fields.join(',')+') VALUES ('+fields.map(()=>'?').join(',')+')',values);
    id=result.insertId;
  }
  res.status(req.params.id?200:201).json({id:Number(id),...Object.fromEntries(fields.map((key,i)=>[key,values[i]]))});
}
app.post('/devices',save);
app.put('/devices/:id',save);
app.delete('/devices/:id',async(req,res)=>{
  if(!/^\d+$/.test(req.params.id)) return res.status(400).json({error:'INVALID_ID'});
  const [result]=await db.execute('UPDATE devices SET archived=1 WHERE id=? AND archived=0',[req.params.id]);
  if(!result.affectedRows)return res.status(404).json({error:'NOT_FOUND'});
  res.sendStatus(204);
});
app.use((err, req, res, next) => {
  if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({error:'ALREADY_EXISTS'});
  res.status(err.status || 503).json({error:err.status ? 'INVALID_REQUEST' : 'SERVICE_UNAVAILABLE'});
});
app.listen(Number(process.env.PORT || 3003));
