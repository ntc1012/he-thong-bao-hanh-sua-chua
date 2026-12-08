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

import {randomBytes} from 'node:crypto';
await db.query("CREATE TABLE IF NOT EXISTS tickets(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,code CHAR(32) UNIQUE NOT NULL,customer_id INT UNSIGNED NOT NULL,device_id INT UNSIGNED NOT NULL,issue TEXT NOT NULL,status VARCHAR(20) NOT NULL,is_warranty BOOLEAN NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)");
await db.query('CREATE TABLE IF NOT EXISTS ticket_history(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,ticket_id INT UNSIGNED NOT NULL,from_status VARCHAR(20),to_status VARCHAR(20) NOT NULL,note VARCHAR(1000),changed_by INT UNSIGNED NOT NULL,changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(ticket_id) REFERENCES tickets(id))');
await db.query('CREATE TABLE IF NOT EXISTS notification_outbox(event_id INT UNSIGNED PRIMARY KEY,ticket_id INT UNSIGNED NOT NULL,content VARCHAR(1000) NOT NULL,delivered BOOLEAN NOT NULL DEFAULT FALSE)');
async function recordHistory(connection,ticketId,from,to,note,userId) {
  const [result]=await connection.execute('INSERT INTO ticket_history(ticket_id,from_status,to_status,note,changed_by) VALUES(?,?,?,?,?)',[ticketId,from,to,note,userId]);
  await connection.execute('INSERT INTO notification_outbox(event_id,ticket_id,content) VALUES(?,?,?)',[result.insertId,ticketId,'Phiếu #'+ticketId+' chuyển sang '+to]);
}
let sending=false;
setInterval(async()=>{
  if(sending || !process.env.NOTIFICATION_URL)return;
  sending=true;
  try{
    const [events]=await db.query('SELECT event_id,ticket_id,content FROM notification_outbox WHERE delivered=0 ORDER BY event_id LIMIT 20');
    for(const event of events){
      const response=await fetch(process.env.NOTIFICATION_URL+'/notifications',{method:'POST',headers:{'content-type':'application/json','x-service-key':process.env.SERVICE_KEY},body:JSON.stringify(event),signal:AbortSignal.timeout(2000)});
      if(!response.ok)break;
      await db.execute('UPDATE notification_outbox SET delivered=1 WHERE event_id=?',[event.event_id]);
    }
  }catch(err){console.error('Notification delivery pending',err.code || err.name);}
  finally{sending=false;}
},2000).unref();
app.get('/tickets/track/:code',async(req,res)=>{
  const [[row]]=await db.execute('SELECT code,status,created_at FROM tickets WHERE code=?',[req.params.code]);
  if(!row)return res.status(404).json({error:'NOT_FOUND'});
  res.json(row);
});
app.use('/tickets',async(req,res,next)=>{
  try{
    const user=await getIdentity(req.headers.authorization);
    req.user=user;
    if(!['RECEPTION','ADMIN','TECHNICIAN','CUSTOMER'].includes(user.role))return res.status(403).json({error:'FORBIDDEN'});
    if(user.role==='CUSTOMER') {
      const account=await get(process.env.CUSTOMER_URL+'/customer-accounts/'+user.id);
      req.customerId=account.customer_id;
      if(req.method==='GET' && req.url.split('?')[0]==='/')return next();
      if(!/^\/\d+(?:\/(?:history|status))?$/.test(req.url))return res.status(403).json({error:'FORBIDDEN'});
      const [[ticket]]=await db.execute('SELECT customer_id FROM tickets WHERE id=?',[req.url.split('/')[1]]);
      if(!ticket || ticket.customer_id!==req.customerId)return res.status(403).json({error:'FORBIDDEN'});
    }
    if (user.role==='TECHNICIAN') {
      if (!/^\/\d+(?:\/(?:status|history))?$/.test(req.url)) return res.status(403).json({error:'FORBIDDEN'});
      const ticketId = req.url.split('/')[1];
      const response = await fetch(process.env.TECHNICIAN_URL+'/assignments/'+ticketId,{headers:{authorization:req.headers.authorization},signal:AbortSignal.timeout(3000)});
      if (!response.ok) return res.status(response.status===503?503:403).json({error:'FORBIDDEN'});
    }
    next();
  }catch(err){next(err);}
});
async function getIdentity(token){
  const response=await fetch(process.env.AUTH_URL+'/auth/me',{headers:{authorization:token || ''},signal:AbortSignal.timeout(3000)});
  if(!response.ok){const error=new Error('Unauthorized');error.status=response.status;throw error;}
  return response.json();
}
app.post('/tickets',async(req,res)=>{
  const {customer_id,device_id,issue}=req.body || {};
  if(!Number.isSafeInteger(customer_id) || customer_id<1 || !Number.isSafeInteger(device_id) || device_id<1 || typeof issue!=='string' || !issue.trim() || issue.length>4000)
    return res.status(400).json({error:'INVALID_FIELDS'});
  const device=await get(process.env.DEVICE_URL+'/devices/'+device_id);
  if(device.customer_id!==customer_id)return res.status(422).json({error:'DEVICE_OWNER_MISMATCH'});
  await get(process.env.CUSTOMER_URL+'/customers/'+customer_id);
  const warranty=await get(process.env.WARRANTY_URL+'/warranty/check?serial='+encodeURIComponent(device.serial));
  const connection=await db.getConnection();
  try{
    await connection.beginTransaction();
    const code=randomBytes(16).toString('hex');
    const [result]=await connection.execute('INSERT INTO tickets(code,customer_id,device_id,issue,status,is_warranty) VALUES(?,?,?,?,?,?)',[code,customer_id,device_id,issue.trim(),'RECEIVED',warranty.is_warranty]);
    await recordHistory(connection,result.insertId,null,'RECEIVED',null,req.user.id);
    await connection.commit();
    res.status(201).json({id:result.insertId,code,status:'RECEIVED',is_warranty:warranty.is_warranty});
  }catch(err){await connection.rollback();throw err;}
  finally{connection.release();}
});
app.get('/tickets',async(req,res)=>{
  const status=req.query.status;
  if(status!==undefined && typeof status!=='string')return res.status(400).json({error:'INVALID_STATUS'});
  const conditions=[],values=[];
  if(status){conditions.push('status=?');values.push(status);}
  if(req.customerId){conditions.push('customer_id=?');values.push(req.customerId);}
  const [rows]=await db.execute('SELECT * FROM tickets'+(conditions.length?' WHERE '+conditions.join(' AND '):'')+' ORDER BY id DESC',values);
  res.json(rows);
});
app.get('/tickets/:id',async(req,res)=>{
  const [[row]]=await db.execute('SELECT * FROM tickets WHERE id=?',[req.params.id]);
  if(!row)return res.status(404).json({error:'NOT_FOUND'});
  const [customerResult,deviceResult]=await Promise.allSettled([
    get(process.env.CUSTOMER_URL+'/customers/'+row.customer_id),
    get(process.env.DEVICE_URL+'/devices/'+row.device_id)
  ]);
  const customer=customerResult.status==='fulfilled'?{name:customerResult.value.name,phone:customerResult.value.phone}:null;
  const device=deviceResult.status==='fulfilled'?deviceResult.value:null;
  res.json({...row,customer,device});
});
app.get('/tickets/:id/history',async(req,res)=>{
  const [[ticket]]=await db.execute('SELECT id FROM tickets WHERE id=?',[req.params.id]);
  if(!ticket)return res.status(404).json({error:'NOT_FOUND'});
  const [rows]=await db.execute('SELECT * FROM ticket_history WHERE ticket_id=? ORDER BY id',[ticket.id]);
  res.json(rows);
});
app.patch('/tickets/:id/status',async(req,res)=>{
  const {status,note=null}=req.body || {};
  if(typeof status!=='string' || (note!==null && (typeof note!=='string' || note.length>1000)))
    return res.status(400).json({error:'INVALID_FIELDS'});
  const connection=await db.getConnection();
  try{
    await connection.beginTransaction();
    const [[ticket]]=await connection.execute('SELECT * FROM tickets WHERE id=? FOR UPDATE',[req.params.id]);
    if(!ticket){await connection.rollback();return res.status(404).json({error:'NOT_FOUND'});}
    const fromParts=Boolean(process.env.SERVICE_KEY) && req.headers['x-service-key']===process.env.SERVICE_KEY;
    if(fromParts && ticket.status===status){await connection.rollback();return res.json({id:ticket.id,status});}
    const allowed = fromParts
      ? {DIAGNOSING:['QUOTED'],QUOTED:['APPROVED','REJECTED']}
      : req.user.role==='CUSTOMER' ? {}
      : req.user.role==='TECHNICIAN'
      ? {RECEIVED:['DIAGNOSING'],APPROVED:['REPAIRING'],REPAIRING:['DONE']}
      : {RECEIVED:['CANCELLED'],DIAGNOSING:['CANCELLED'],DONE:['DELIVERED'],REJECTED:['DELIVERED']};
    if(!(allowed[ticket.status] || []).includes(status)){await connection.rollback();return res.status(409).json({error:'INVALID_TRANSITION'});}
    await connection.execute('UPDATE tickets SET status=? WHERE id=?',[status,ticket.id]);
    await recordHistory(connection,ticket.id,ticket.status,status,note,req.user.id);
    await connection.commit();
    res.json({id:ticket.id,status});
  }catch(err){await connection.rollback();throw err;}
  finally{connection.release();}
});
app.use((err,req,res,next)=>{res.status(err.status || 503).json({error:err.status===404?'NOT_FOUND':err.status===400?'INVALID_REQUEST':'SERVICE_UNAVAILABLE'});});
app.listen(Number(process.env.PORT));
