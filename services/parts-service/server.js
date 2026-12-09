import express from 'express';
import mysql from 'mysql2/promise';

const db = mysql.createPool({host:process.env.DB_HOST,user:process.env.DB_USER,database:process.env.DB_NAME,password:process.env.DB_PASSWORD});
const app = express();
app.use(express.json({limit:'16kb'}));
await db.query('CREATE TABLE IF NOT EXISTS parts(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,name VARCHAR(120) NOT NULL,price INT UNSIGNED NOT NULL,stock INT UNSIGNED NOT NULL)');
await db.query('CREATE TABLE IF NOT EXISTS quotes(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,ticket_id INT UNSIGNED UNIQUE NOT NULL,total BIGINT UNSIGNED NOT NULL,status VARCHAR(20) NOT NULL)');
await db.query('CREATE TABLE IF NOT EXISTS quote_items(quote_id INT UNSIGNED NOT NULL,part_id INT UNSIGNED NOT NULL,qty INT UNSIGNED NOT NULL,price INT UNSIGNED NOT NULL,PRIMARY KEY(quote_id,part_id),FOREIGN KEY(quote_id) REFERENCES quotes(id),FOREIGN KEY(part_id) REFERENCES parts(id))');
await db.query('CREATE TABLE IF NOT EXISTS quote_ticket_state(ticket_id INT UNSIGNED PRIMARY KEY,cancelled BOOLEAN NOT NULL DEFAULT FALSE)');
await db.query('CREATE TABLE IF NOT EXISTS stock_movements(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,part_id INT UNSIGNED NOT NULL,type VARCHAR(16) NOT NULL,qty INT UNSIGNED NOT NULL,ref_type VARCHAR(32) NOT NULL,ref_id INT UNSIGNED NOT NULL,operation_key VARCHAR(100) UNIQUE NOT NULL,created_by INT UNSIGNED NULL,note VARCHAR(1000),created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(part_id) REFERENCES parts(id))');
async function lockTicket(connection,ticketId) {
  await connection.execute('INSERT IGNORE INTO quote_ticket_state(ticket_id) VALUES(?)',[ticketId]);
  const [[state]]=await connection.execute('SELECT * FROM quote_ticket_state WHERE ticket_id=? FOR UPDATE',[ticketId]);
  return state;
}

async function upstream(path,req,options={}) {
  const response=await fetch(process.env.TICKET_URL+path,{
    ...options,headers:{authorization:req.headers.authorization || '', 'content-type':'application/json','x-service-key':process.env.SERVICE_KEY},signal:AbortSignal.timeout(3000)
  });
  if(!response.ok){const error=new Error('Ticket request failed');error.status=response.status;throw error;}
  return response.json();
}
async function sync(quote,req) {
  const status={PENDING:'QUOTED',APPROVED:'APPROVED',REJECTED:'REJECTED'}[quote.status];
  await upstream('/tickets/'+quote.ticket_id+'/status',req,{method:'PATCH',body:JSON.stringify({status,note:'Báo giá #'+quote.id})});
}
app.get('/health',async(req,res)=>{await db.query('SELECT 1');res.json({status:'ready'});});
app.post('/internal/tickets/:id/cancel',async(req,res)=>{
  if(!process.env.SERVICE_KEY || req.headers['x-service-key']!==process.env.SERVICE_KEY)return res.status(403).json({error:'FORBIDDEN'});
  const ticketId=Number(req.params.id),{actor_id:actor=null,reason,expiry_only=false}=req.body || {};
  if(!Number.isSafeInteger(ticketId) || ticketId<1 || typeof expiry_only!=='boolean' || (actor!==null && (!Number.isSafeInteger(actor) || actor<1)) || typeof reason!=='string' || !reason.trim() || reason.length>1000)return res.status(400).json({error:'INVALID_FIELDS'});
  const connection=await db.getConnection();
  try {
    await connection.beginTransaction();
    await lockTicket(connection,ticketId);
    const [[quote]]=await connection.execute('SELECT * FROM quotes WHERE ticket_id=? FOR UPDATE',[ticketId]);
    if(expiry_only && ['APPROVED','REJECTED'].includes(quote?.status)){
      await connection.commit();
      return res.json({ticket_id:ticketId,outcome:'DECIDED',status:quote.status});
    }
    if(quote?.status==='APPROVED'){
      const [items]=await connection.execute('SELECT part_id,qty FROM quote_items WHERE quote_id=? ORDER BY part_id',[quote.id]);
      for(const item of items){
        await connection.execute('UPDATE parts SET stock=stock+? WHERE id=?',[item.qty,item.part_id]);
        await connection.execute("INSERT INTO stock_movements(part_id,type,qty,ref_type,ref_id,operation_key,created_by,note) VALUES(?,'RETURN',?,'QUOTE',?,?,?,?)",[item.part_id,item.qty,quote.id,'cancel:'+quote.id+':'+item.part_id,actor,reason.trim()]);
      }
    }
    if(quote && quote.status!=='CANCELLED')await connection.execute("UPDATE quotes SET status='CANCELLED' WHERE id=?",[quote.id]);
    await connection.execute('UPDATE quote_ticket_state SET cancelled=TRUE WHERE ticket_id=?',[ticketId]);
    await connection.commit();
    res.json({ticket_id:ticketId,status:'CANCELLED'});
  }catch(error){await connection.rollback();throw error;}
  finally{connection.release();}
});
app.use(async(req,res,next)=>{
  const identity=await fetch(process.env.AUTH_URL+'/auth/me',{headers:{authorization:req.headers.authorization || ''},signal:AbortSignal.timeout(3000)});
  if(!identity.ok)return res.status(401).json({error:'INVALID_TOKEN'});
  req.user=await identity.json();
  next();
});
function requireAdmin(req,res,next){
  if(req.user.role!=='ADMIN')return res.status(403).json({error:'FORBIDDEN'});
  next();
}
app.get('/parts',async(req,res)=>{
  if(!['ADMIN','RECEPTION','TECHNICIAN'].includes(req.user.role))return res.status(403).json({error:'FORBIDDEN'});
  const [rows]=await db.query('SELECT * FROM parts ORDER BY id');res.json(rows);
});
app.post('/parts',requireAdmin,async(req,res)=>{
  const {name,price,stock}=req.body || {};
  if(typeof name!=='string' || !name.trim() || name.length>120 || !Number.isSafeInteger(price) || price<0 || price>1000000000 || !Number.isSafeInteger(stock) || stock<0 || stock>1000000)
    return res.status(400).json({error:'INVALID_FIELDS'});
  const [result]=await db.execute('INSERT INTO parts(name,price,stock) VALUES(?,?,?)',[name.trim(),price,stock]);
  res.status(201).json({id:result.insertId,name:name.trim(),price,stock});
});
app.post('/quotes',async(req,res)=>{
  if(!['ADMIN','RECEPTION'].includes(req.user.role))return res.status(403).json({error:'FORBIDDEN'});
  const {ticket_id,items}=req.body || {};
  if(!Number.isSafeInteger(ticket_id) || ticket_id<1 || !Array.isArray(items) || items.length>50 || items.some(item=>!item || !Number.isSafeInteger(item.part_id) || item.part_id<1 || !Number.isSafeInteger(item.qty) || item.qty<1 || item.qty>1000000) || new Set(items.map(item=>item.part_id)).size!==items.length)
    return res.status(400).json({error:'INVALID_ITEMS'});
  const ticket=await upstream('/tickets/'+ticket_id,req);
  const [[existing]]=await db.execute('SELECT * FROM quotes WHERE ticket_id=?',[ticket_id]);
  if(existing){
    if(existing.status==='CANCELLED')return res.status(409).json({error:'QUOTE_CANCELLED'});
    const [saved]=await db.execute('SELECT part_id,qty FROM quote_items WHERE quote_id=? ORDER BY part_id',[existing.id]);
    const normalized=items.map(({part_id,qty})=>({part_id,qty})).sort((a,b)=>a.part_id-b.part_id);
    if(JSON.stringify(saved)!==JSON.stringify(normalized))return res.status(409).json({error:'QUOTE_ALREADY_EXISTS'});
    if(ticket.status==='DIAGNOSING' && existing.status==='PENDING')await sync(existing,req);
    return res.json(existing);
  }
  if(ticket.status!=='DIAGNOSING')return res.status(409).json({error:'INVALID_TICKET_STATUS'});
  const connection=await db.getConnection();
  let quote;
  try{
    await connection.beginTransaction();
    const state=await lockTicket(connection,ticket_id);
    if(state.cancelled){await connection.rollback();return res.status(409).json({error:'QUOTE_CANCELLED'});}
    const priced=[];
    let total=0;
    for(const item of [...items].sort((a,b)=>a.part_id-b.part_id)){
      const [[part]]=await connection.execute('SELECT * FROM parts WHERE id=? FOR SHARE',[item.part_id]);
      if(!part){await connection.rollback();return res.status(422).json({error:'PART_NOT_FOUND'});}
      const price=ticket.is_warranty?0:part.price;
      total+=price*item.qty;
      if(!Number.isSafeInteger(total)){await connection.rollback();return res.status(400).json({error:'TOTAL_TOO_LARGE'});}
      priced.push({...item,price});
    }
    const [result]=await connection.execute("INSERT INTO quotes(ticket_id,total,status) VALUES(?,?,'PENDING')",[ticket_id,total]);
    quote={id:result.insertId,ticket_id,total,status:'PENDING'};
    for(const item of priced)await connection.execute('INSERT INTO quote_items(quote_id,part_id,qty,price) VALUES(?,?,?,?)',[quote.id,item.part_id,item.qty,item.price]);
    await connection.commit();
  }catch(err){await connection.rollback();throw err;}
  finally{connection.release();}
  await sync(quote,req);
  res.status(201).json(quote);
});
app.get('/quotes',async(req,res)=>{
  if(!/^\d+$/.test(req.query.ticketId || ''))return res.status(400).json({error:'TICKET_ID_REQUIRED'});
  await upstream('/tickets/'+req.query.ticketId,req);
  const [quotes]=await db.execute('SELECT * FROM quotes WHERE ticket_id=?',[req.query.ticketId]);
  res.json(quotes);
});
app.get('/quotes/:id',async(req,res)=>{
  const [[quote]]=await db.execute('SELECT * FROM quotes WHERE id=?',[req.params.id]);
  if(!quote)return res.status(404).json({error:'NOT_FOUND'});
  await upstream('/tickets/'+quote.ticket_id,req);
  const [items]=await db.execute('SELECT qi.part_id,qi.qty,qi.price,p.name FROM quote_items qi JOIN parts p ON p.id=qi.part_id WHERE qi.quote_id=? ORDER BY qi.part_id',[quote.id]);
  res.json({...quote,items});
});
app.patch(['/quotes/:id/approve','/quotes/:id/reject'],async(req,res)=>{
  if(req.user.role!=='CUSTOMER')return res.status(403).json({error:'CUSTOMER_APPROVAL_REQUIRED'});
  const [[snapshot]]=await db.execute('SELECT * FROM quotes WHERE id=?',[req.params.id]);
  if(!snapshot)return res.status(404).json({error:'NOT_FOUND'});
  const ticket=await upstream('/tickets/'+snapshot.ticket_id,req);
  const desired=req.path.endsWith('/approve')?'APPROVED':'REJECTED';
  if(snapshot.status===desired && ['APPROVED','REPAIRING','DONE','DELIVERED','REJECTED'].includes(ticket.status))return res.json(snapshot);
  if(!['QUOTED',desired].includes(ticket.status))return res.status(409).json({error:'INVALID_TICKET_STATUS'});
  const connection=await db.getConnection();
  let quote;
  try{
    await connection.beginTransaction();
    const state=await lockTicket(connection,snapshot.ticket_id);
    if(state.cancelled){await connection.rollback();return res.status(409).json({error:'QUOTE_CANCELLED'});}
    [[quote]]=await connection.execute('SELECT * FROM quotes WHERE id=? FOR UPDATE',[snapshot.id]);
    if(quote.status!==desired){
      if(quote.status!=='PENDING'){await connection.rollback();return res.status(409).json({error:'QUOTE_ALREADY_DECIDED'});}
      if(desired==='APPROVED'){
        const [items]=await connection.execute('SELECT part_id,qty FROM quote_items WHERE quote_id=? ORDER BY part_id',[quote.id]);
        for(const item of items){
          const [result]=await connection.execute('UPDATE parts SET stock=stock-? WHERE id=? AND stock>=?',[item.qty,item.part_id,item.qty]);
          if(!result.affectedRows){await connection.rollback();return res.status(409).json({error:'INSUFFICIENT_STOCK'});}
          await connection.execute("INSERT INTO stock_movements(part_id,type,qty,ref_type,ref_id,operation_key,created_by,note) VALUES(?,'OUT',?,'QUOTE',?,?,?,'Khách đã duyệt báo giá')",[item.part_id,item.qty,quote.id,'approve:'+quote.id+':'+item.part_id,req.user.id]);
        }
      }
      await connection.execute('UPDATE quotes SET status=? WHERE id=?',[desired,quote.id]);
      quote.status=desired;
    }
    await connection.commit();
  }catch(err){await connection.rollback();throw err;}
  finally{connection.release();}
  // Persist the decision before HTTP synchronization so retries never deduct stock twice.
  if(ticket.status!==desired)await sync(quote,req);
  res.json(quote);
});
app.use((err,req,res,next)=>{res.status(err.code==='ER_DUP_ENTRY'?409:err.status || 503).json({error:'REQUEST_FAILED'});});
app.listen(Number(process.env.PORT));
