import express from 'express';
import mysql from 'mysql2/promise';
const db = mysql.createPool({host:process.env.DB_HOST,user:process.env.DB_USER || 'customer',database:process.env.DB_NAME || 'customer_db',password:process.env.DB_PASSWORD,dateStrings:true});
const app = express();
app.use(express.json({limit:'16kb'}));

await db.query('CREATE TABLE IF NOT EXISTS customers(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, name VARCHAR(120) NOT NULL,phone VARCHAR(30) NOT NULL,email VARCHAR(254),address VARCHAR(255), archived BOOLEAN NOT NULL DEFAULT FALSE)');
const fields = ["name","phone","email","address"];
const columns = ['id',...fields].join(',');
await db.query('CREATE TABLE IF NOT EXISTS customer_accounts(user_id INT UNSIGNED PRIMARY KEY,customer_id INT UNSIGNED UNIQUE NOT NULL,FOREIGN KEY(customer_id) REFERENCES customers(id))');
app.get('/customer-accounts/:userId',async(req,res)=>{
  const [[row]]=await db.execute('SELECT customer_id FROM customer_accounts WHERE user_id=?',[req.params.userId]);
  if(!row)return res.status(404).json({error:'NOT_FOUND'});
  res.json(row);
});
app.post('/customer-accounts',async(req,res)=>{
  const headers={authorization:req.headers.authorization || ''};
  const identity=await fetch(process.env.AUTH_URL+'/auth/me',{headers,signal:AbortSignal.timeout(3000)});
  if(!identity.ok)return res.status(401).json({error:'INVALID_TOKEN'});
  if((await identity.json()).role!=='ADMIN')return res.status(403).json({error:'FORBIDDEN'});
  const {user_id,customer_id}=req.body || {};
  if(!Number.isSafeInteger(user_id) || user_id<1 || !Number.isSafeInteger(customer_id) || customer_id<1)return res.status(400).json({error:'INVALID_FIELDS'});
  const users=await fetch(process.env.AUTH_URL+'/auth/users',{headers,signal:AbortSignal.timeout(3000)});
  if(!users.ok)return res.status(503).json({error:'AUTH_UNAVAILABLE'});
  if(!(await users.json()).some(user=>user.id===user_id && user.role==='CUSTOMER'))return res.status(422).json({error:'INVALID_CUSTOMER_ACCOUNT'});
  const [[customer]]=await db.execute('SELECT id FROM customers WHERE id=? AND archived=0',[customer_id]);
  if(!customer)return res.status(404).json({error:'NOT_FOUND'});
  await db.execute('INSERT INTO customer_accounts(user_id,customer_id) VALUES(?,?)',[user_id,customer_id]);
  res.status(201).json({user_id,customer_id});
});
app.get('/health',async(req,res)=>{
  try {await db.query('SELECT 1');res.json({service:'customer',status:'ready'});}
  catch {res.status(503).json({error:'CUSTOMER_DB_UNAVAILABLE'});}
});
app.get('/customers',async(req,res)=>{
  const [rows]=await db.query('SELECT '+columns+' FROM customers WHERE archived=0 ORDER BY id');
  res.json(rows);
});
app.get('/customers/:id',async(req,res)=>{
  const bySerial = req.params.serial !== undefined;
  if(!bySerial && !/^\d+$/.test(req.params.id)) return res.status(400).json({error:'INVALID_ID'});
  const [[row]]=await db.execute('SELECT '+columns+' FROM customers WHERE archived=0 AND '+(bySerial?'serial':'id')+'=?',[req.params.serial ?? req.params.id]);
  if(!row) return res.status(404).json({error:'NOT_FOUND'});
  res.json(row);
});
async function save(req,res){
  const input=req.body || {};
  const values=fields.map(k=>typeof input[k]==='string'?input[k].trim():input[k] ?? null);
  const [name,phone,email,address]=values;
  const shortText=(v,max)=>typeof v==='string' && v.length>0 && v.length<=max;
  if(!shortText(name,120) || !shortText(phone,30) || (email!==null && (!shortText(email,254) || !/^\S+@\S+\.\S+$/.test(email))) || (address!==null && !shortText(address,255)))
    return res.status(400).json({error:'INVALID_FIELDS'});
  
  let id=req.params.id;
  if(id){
    if(!/^\d+$/.test(id)) return res.status(400).json({error:'INVALID_ID'});
    const [result]=await db.execute('UPDATE customers SET '+fields.map(k=>k+'=?').join(',')+' WHERE id=? AND archived=0',[...values,id]);
    if(!result.affectedRows)return res.status(404).json({error:'NOT_FOUND'});
  }else{
    const [result]=await db.execute('INSERT INTO customers ('+fields.join(',')+') VALUES ('+fields.map(()=>'?').join(',')+')',values);
    id=result.insertId;
  }
  res.status(req.params.id?200:201).json({id:Number(id),...Object.fromEntries(fields.map((key,i)=>[key,values[i]]))});
}
app.post('/customers',save);
app.put('/customers/:id',save);
app.delete('/customers/:id',async(req,res)=>{
  if(!/^\d+$/.test(req.params.id)) return res.status(400).json({error:'INVALID_ID'});
  const [result]=await db.execute('UPDATE customers SET archived=1 WHERE id=? AND archived=0',[req.params.id]);
  if(!result.affectedRows)return res.status(404).json({error:'NOT_FOUND'});
  res.sendStatus(204);
});
app.use((err, req, res, next) => {
  if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({error:'ALREADY_EXISTS'});
  res.status(err.status || 503).json({error:err.status ? 'INVALID_REQUEST' : 'SERVICE_UNAVAILABLE'});
});
app.listen(Number(process.env.PORT || 3002));
