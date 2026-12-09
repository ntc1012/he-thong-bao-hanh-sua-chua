import express from 'express';
import mysql from 'mysql2/promise';
import {randomUUID} from 'node:crypto';
import {migrateQuotes} from './quote-schema.mjs';
import {priceQuote,decisionStatus,fail} from './quote-rules.mjs';

const db=mysql.createPool({host:process.env.DB_HOST,user:process.env.DB_USER,database:process.env.DB_NAME,password:process.env.DB_PASSWORD,dateStrings:true});
const app=express();
app.use(express.json({limit:'16kb'}));
await db.query('CREATE TABLE IF NOT EXISTS parts(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,name VARCHAR(120) NOT NULL,price INT UNSIGNED NOT NULL,stock INT UNSIGNED NOT NULL)');
await db.query('CREATE TABLE IF NOT EXISTS quotes(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,ticket_id INT UNSIGNED UNIQUE NOT NULL,total BIGINT UNSIGNED NOT NULL,status VARCHAR(20) NOT NULL)');
await db.query('CREATE TABLE IF NOT EXISTS quote_items(quote_id INT UNSIGNED NOT NULL,part_id INT UNSIGNED NOT NULL,qty INT UNSIGNED NOT NULL,price INT UNSIGNED NOT NULL,PRIMARY KEY(quote_id,part_id),FOREIGN KEY(quote_id) REFERENCES quotes(id),FOREIGN KEY(part_id) REFERENCES parts(id))');
await db.query('CREATE TABLE IF NOT EXISTS quote_ticket_state(ticket_id INT UNSIGNED PRIMARY KEY,cancelled BOOLEAN NOT NULL DEFAULT FALSE)');
await db.query('CREATE TABLE IF NOT EXISTS stock_movements(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,part_id INT UNSIGNED NOT NULL,type VARCHAR(16) NOT NULL,qty INT UNSIGNED NOT NULL,ref_type VARCHAR(32) NOT NULL,ref_id INT UNSIGNED NOT NULL,operation_key VARCHAR(100) UNIQUE NOT NULL,created_by INT UNSIGNED NULL,note VARCHAR(1000),created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(part_id) REFERENCES parts(id))');
await migrateQuotes(db);
const staff=user=>['ADMIN','RECEPTION'].includes(user.role);
const serviceKey=(req,res,next)=>{
  if(!process.env.SERVICE_KEY || req.headers['x-service-key']!==process.env.SERVICE_KEY)return res.status(403).json({error:'FORBIDDEN'});
  next();
};
async function transaction(fn){
  const connection=await db.getConnection();
  try{await connection.beginTransaction();const value=await fn(connection);await connection.commit();return value;}
  catch(error){await connection.rollback();throw error;}finally{connection.release();}
}
async function lockTicket(connection,ticketId){
  await connection.execute('INSERT IGNORE INTO quote_ticket_state(ticket_id) VALUES(?)',[ticketId]);
  const [[state]]=await connection.execute('SELECT * FROM quote_ticket_state WHERE ticket_id=? FOR UPDATE',[ticketId]);
  return state;
}
async function upstream(path,req,options={}){
  const response=await fetch(process.env.TICKET_URL+path,{...options,headers:{authorization:req.headers.authorization || '','content-type':'application/json','x-service-key':process.env.SERVICE_KEY},signal:AbortSignal.timeout(3500)});
  const data=await response.json();
  if(!response.ok)fail(data.error || 'SERVICE_UNAVAILABLE',response.status);
  return {data,status:response.status};
}
async function ticketFor(ticketId,req){return (await upstream('/tickets/'+ticketId,req)).data;}
async function quoteFor(id,req){
  const [[quote]]=await db.execute('SELECT * FROM quotes WHERE id=?',[id]);
  if(!quote)fail('NOT_FOUND',404);
  await ticketFor(quote.ticket_id,req);
  if(req.user.role==='CUSTOMER' && !quote.published_at && !(quote.version===1 && quote.created_at===null))fail('NOT_FOUND',404);
  return quote;
}
async function linesFor(connection,id){
  const [rows]=await connection.execute('SELECT id,kind,part_id,description AS name,description,qty,price FROM quote_lines WHERE quote_id=? ORDER BY id',[id]);
  return rows;
}
async function command(quote,action,req,res,success=200){
  const result=await upstream('/internal/tickets/'+quote.ticket_id+'/quote-command',req,{method:'POST',body:JSON.stringify({quote_id:quote.id,command:action,actor_id:req.user.id,actor_role:req.user.role,expected_revision:req.body?.draft_revision ?? quote.draft_revision})});
  const [[saved]]=await db.execute('SELECT * FROM quotes WHERE id=?',[quote.id]);
  res.status(result.status===202?202:success).json({...saved,...(result.status===202?{quote_pending:true}:{})});
}
async function pricedItems(connection,items,warranty){
  if(!Array.isArray(items) || items.length>50)fail('INVALID_ITEMS',400);
  const result=[];
  // Catalog locks use one order even when displayed lines use another.
  const partIds=items.filter(row=>row && (row.kind || 'PART')==='PART').map(row=>row.part_id);
  if(partIds.some(id=>!Number.isSafeInteger(id) || id<1) || new Set(partIds).size!==partIds.length)fail('INVALID_ITEMS',400);
  const catalog=new Map();
  for(const id of [...partIds].sort((a,b)=>a-b)){
    const [[part]]=await connection.execute('SELECT * FROM parts WHERE id=? FOR SHARE',[id]);
    if(!part)fail('PART_NOT_FOUND',422);
    catalog.set(id,part);
  }
  for(const row of items){
    if(!row)fail('INVALID_ITEMS',400);
    const kind=row.kind || 'PART';
    if(kind==='PART'){
      const part=catalog.get(row.part_id);
      result.push({kind,part_id:part.id,description:part.name,qty:row.qty,price:warranty?0:part.price});
    }else{
      if(!['LABOR','FEE'].includes(kind) || typeof row.description!=='string' || !row.description.trim() || row.description.length>240)fail('INVALID_ITEMS',400);
      result.push({kind,part_id:null,description:row.description.trim(),qty:row.qty,price:row.unit_price});
    }
  }
  return result;
}
function deadline(value){
  if(value===undefined)return new Date(Date.now()+7*86400000).toISOString().slice(0,19).replace('T',' ');
  if(typeof value!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value))fail('INVALID_EXPIRY',400);
  const time=Date.parse(value);
  if(!Number.isFinite(time) || time<=Date.now() || time>Date.now()+365*86400000)fail('INVALID_EXPIRY',400);
  return new Date(time).toISOString().slice(0,19).replace('T',' ');
}
async function saveLines(connection,id,items){
  await connection.execute('DELETE FROM quote_lines WHERE quote_id=?',[id]);
  for(const item of items)await connection.execute('INSERT INTO quote_lines(quote_id,kind,part_id,description,qty,price) VALUES(?,?,?,?,?,?)',[id,item.kind,item.part_id,item.description,item.qty,item.price]);
}

app.get('/health',async(req,res)=>{await db.query('SELECT 1');res.json({status:'ready'});});
app.get('/internal/quotes/expired',serviceKey,async(req,res)=>{
  const [rows]=await db.query("SELECT ticket_id FROM quotes WHERE status='PENDING' AND valid_until IS NOT NULL AND valid_until<=UTC_TIMESTAMP() ORDER BY valid_until LIMIT 20");
  res.json(rows);
});
app.post('/internal/quotes/:id/apply',serviceKey,async(req,res)=>{
  const {operation_id,ticket_id,quote_id,command:action,origin_status,actor_id,expected_revision}=req.body || {};
  if(typeof operation_id!=='string' || !/^[a-f0-9-]{36}$/.test(operation_id) || !Number.isSafeInteger(ticket_id) || !Number.isSafeInteger(quote_id) || quote_id!==Number(req.params.id) || !Number.isSafeInteger(actor_id) || !['PUBLISH','APPROVE','REJECT','RETRACT'].includes(action))return res.status(400).json({error:'INVALID_FIELDS'});
  const result=await transaction(async connection=>{
    const state=await lockTicket(connection,ticket_id);
    const [[stored]]=await connection.execute('SELECT * FROM quote_operations WHERE operation_id=?',[operation_id]);
    if(stored){
      if(stored.ticket_id!==ticket_id || stored.quote_id!==quote_id || stored.command!==action)fail('INVALID_OPERATION');
      return typeof stored.result==='string'?JSON.parse(stored.result):stored.result;
    }
    await connection.query('SAVEPOINT quote_command');
    let response;
    try{
      if(state.cancelled)fail('QUOTE_CANCELLED');
      const [[quote]]=await connection.execute('SELECT * FROM quotes WHERE id=? AND ticket_id=? FOR UPDATE',[quote_id,ticket_id]);
      if(!quote)fail('NOT_FOUND',404);
      const [[pending]]=await connection.execute("SELECT * FROM quotes WHERE ticket_id=? AND status='PENDING' ORDER BY version DESC LIMIT 1 FOR UPDATE",[ticket_id]);
      let target;
      if(action==='PUBLISH'){
        if(quote.status!=='DRAFT')fail('QUOTE_NOT_DRAFT');
        if(quote.draft_revision!==expected_revision)fail('STALE_DRAFT');
        if(quote.valid_until<=new Date().toISOString().slice(0,19).replace('T',' '))fail('QUOTE_EXPIRED');
        if((pending?.id || null)!==quote.replaces_quote_id)fail('STALE_QUOTE');
        const [[approved]]=await connection.execute("SELECT id FROM quotes WHERE ticket_id=? AND status='APPROVED' LIMIT 1",[ticket_id]);
        const type=approved?'SUPPLEMENT':'BASE';
        if(type!==quote.quote_type)fail('STALE_QUOTE');
        const resume=type==='SUPPLEMENT'?(pending?.resume_status || origin_status):null;
        if(type==='BASE' && !['DIAGNOSING','QUOTED'].includes(origin_status))fail('INVALID_TICKET_STATUS');
        if(type==='SUPPLEMENT' && !['APPROVED','REPAIRING'].includes(resume))fail('INVALID_TICKET_STATUS');
        if(pending)await connection.execute("UPDATE quotes SET status='SUPERSEDED' WHERE id=?",[pending.id]);
        await connection.execute("UPDATE quotes SET status='PENDING',published_at=UTC_TIMESTAMP(),published_by=?,resume_status=? WHERE id=?",[actor_id,resume,quote_id]);
        target='QUOTED';
      }else{
        const desired={APPROVE:'APPROVED',REJECT:'REJECTED',RETRACT:'WITHDRAWN'}[action];
        if(quote.status!=='PENDING' || pending?.id!==quote_id || origin_status!=='QUOTED')fail('QUOTE_ALREADY_DECIDED');
        if(action!=='RETRACT' && quote.valid_until && quote.valid_until<=new Date().toISOString().slice(0,19).replace('T',' '))fail('QUOTE_EXPIRED');
        if(action==='APPROVE'){
          const items=(await linesFor(connection,quote_id)).filter(row=>row.kind==='PART').sort((a,b)=>a.part_id-b.part_id);
          for(const item of items){
            const [changed]=await connection.execute('UPDATE parts SET stock=stock-? WHERE id=? AND stock>=?',[item.qty,item.part_id,item.qty]);
            if(!changed.affectedRows)fail('INSUFFICIENT_STOCK');
            await connection.execute("INSERT INTO stock_movements(part_id,type,qty,ref_type,ref_id,operation_key,created_by,note) VALUES(?,'OUT',?,'QUOTE',?,?,?,'Khách đã duyệt báo giá')",[item.part_id,item.qty,quote_id,'approve:'+quote_id+':'+item.part_id,actor_id]);
          }
        }
        await connection.execute('UPDATE quotes SET status=?,decided_at=UTC_TIMESTAMP() WHERE id=?',[desired,quote_id]);
        target=decisionStatus(quote,action==='RETRACT'?'DIAGNOSING':desired);
      }
      response={http_status:200,status:target,note:({PUBLISH:'Phát hành',APPROVE:'Khách duyệt',REJECT:'Khách từ chối',RETRACT:'Thu hồi'})[action]+' báo giá #'+quote_id+' · phiên bản '+quote.version};
    }catch(error){
      if(!error.status || error.status>=500)throw error;
      await connection.query('ROLLBACK TO SAVEPOINT quote_command');
      response={http_status:error.status,error:error.code};
    }
    await connection.execute('INSERT INTO quote_operations(operation_id,ticket_id,quote_id,command,result) VALUES(?,?,?,?,?)',[operation_id,ticket_id,quote_id,action,JSON.stringify(response)]);
    return response;
  });
  res.status(result.http_status).json(result);
});
app.post('/internal/tickets/:id/cancel',serviceKey,async(req,res)=>{
  const ticketId=Number(req.params.id),{actor_id:actor=null,reason,expiry_only=false}=req.body || {};
  if(!Number.isSafeInteger(ticketId) || ticketId<1 || typeof expiry_only!=='boolean' || (actor!==null && (!Number.isSafeInteger(actor) || actor<1)) || typeof reason!=='string' || !reason.trim() || reason.length>1000)return res.status(400).json({error:'INVALID_FIELDS'});
  const result=await transaction(async connection=>{
    const state=await lockTicket(connection,ticketId);
    if(state.cancelled)return {ticket_id:ticketId,status:'CANCELLED'};
    const [quotes]=await connection.execute('SELECT * FROM quotes WHERE ticket_id=? ORDER BY version DESC FOR UPDATE',[ticketId]);
    const pending=quotes.find(row=>row.status==='PENDING');
    const latest=quotes.find(row=>!['DRAFT','DISCARDED','SUPERSEDED'].includes(row.status));
    if(expiry_only){
      if(pending?.valid_until && pending.valid_until>new Date().toISOString().slice(0,19).replace('T',' '))return {outcome:'DECIDED',status:'QUOTED'};
      if(!pending && latest && ['APPROVED','REJECTED','EXPIRED','WITHDRAWN'].includes(latest.status))return {outcome:'DECIDED',status:decisionStatus(latest,latest.status==='WITHDRAWN'?'DIAGNOSING':latest.status)};
      if(pending?.quote_type==='SUPPLEMENT'){
        await connection.execute("UPDATE quotes SET status='EXPIRED',decided_at=UTC_TIMESTAMP() WHERE id=?",[pending.id]);
        return {outcome:'DECIDED',status:pending.resume_status};
      }
    }
    for(const quote of quotes){
      if(quote.status==='APPROVED'){
        const items=(await linesFor(connection,quote.id)).filter(row=>row.kind==='PART').sort((a,b)=>a.part_id-b.part_id);
        for(const item of items){
          await connection.execute('UPDATE parts SET stock=stock+? WHERE id=?',[item.qty,item.part_id]);
          await connection.execute("INSERT INTO stock_movements(part_id,type,qty,ref_type,ref_id,operation_key,created_by,note) VALUES(?,'RETURN',?,'QUOTE',?,?,?,?)",[item.part_id,item.qty,quote.id,'cancel:'+quote.id+':'+item.part_id,actor,reason.trim()]);
        }
      }
      if(!['CANCELLED','SUPERSEDED','DISCARDED'].includes(quote.status))await connection.execute("UPDATE quotes SET status=?,decided_at=COALESCE(decided_at,UTC_TIMESTAMP()) WHERE id=?",[expiry_only && quote.status==='PENDING'?'EXPIRED':'CANCELLED',quote.id]);
    }
    await connection.execute('UPDATE quote_ticket_state SET cancelled=TRUE WHERE ticket_id=?',[ticketId]);
    return {ticket_id:ticketId,status:'CANCELLED'};
  });
  res.json(result);
});
app.use(async(req,res,next)=>{
  const identity=await fetch(process.env.AUTH_URL+'/auth/me',{headers:{authorization:req.headers.authorization || ''},signal:AbortSignal.timeout(3000)});
  if(!identity.ok)return res.status(401).json({error:'INVALID_TOKEN'});
  req.user=await identity.json();next();
});
app.get('/parts',async(req,res)=>{
  if(!staff(req.user) && req.user.role!=='TECHNICIAN')return res.status(403).json({error:'FORBIDDEN'});
  const [rows]=await db.query('SELECT * FROM parts ORDER BY id');res.json(rows);
});
app.post('/parts',async(req,res)=>{
  if(req.user.role!=='ADMIN')return res.status(403).json({error:'FORBIDDEN'});
  const {name,price,stock}=req.body || {};
  if(typeof name!=='string' || !name.trim() || name.length>120 || !Number.isSafeInteger(price) || price<0 || price>1e9 || !Number.isSafeInteger(stock) || stock<0 || stock>1e6)return res.status(400).json({error:'INVALID_FIELDS'});
  const [result]=await db.execute('INSERT INTO parts(name,price,stock) VALUES(?,?,?)',[name.trim(),price,stock]);
  res.status(201).json({id:result.insertId,name:name.trim(),price,stock});
});
app.post('/quotes',async(req,res)=>{
  if(!staff(req.user) && !(req.user.role==='TECHNICIAN' && req.body?.draft===true))return res.status(403).json({error:'FORBIDDEN'});
  const {ticket_id,items,draft=false,request_key=randomUUID(),discount=0,tax=0,valid_until}=req.body || {};
  if(!Number.isSafeInteger(ticket_id) || ticket_id<1 || typeof draft!=='boolean' || typeof request_key!=='string' || !/^[a-f0-9-]{36}$/.test(request_key))fail('INVALID_FIELDS',400);
  const ticket=await ticketFor(ticket_id,req);
  const result=await transaction(async connection=>{
    const state=await lockTicket(connection,ticket_id);
    if(state.cancelled)fail('QUOTE_CANCELLED');
    const [[retry]]=await connection.execute('SELECT * FROM quotes WHERE request_key=?',[request_key]);
    if(retry){if(retry.ticket_id!==ticket_id || retry.created_by!==req.user.id)fail('INVALID_OPERATION');return {quote:retry,retry:true};}
    if(ticket.assignment_pending || ticket.quote_pending)fail('TICKET_BUSY');
    if(!['DIAGNOSING','QUOTED','APPROVED','REPAIRING'].includes(ticket.status))fail('INVALID_TICKET_STATUS');
    const priced=await pricedItems(connection,items,ticket.is_warranty);
    const totals=priceQuote(priced,discount,tax);
    const [quotes]=await connection.execute('SELECT * FROM quotes WHERE ticket_id=? ORDER BY version DESC',[ticket_id]);
    const pending=quotes.find(row=>row.status==='PENDING');
    // Preserve POST retries from setup and older clients.
    if(!draft && pending && req.body.request_key===undefined && req.body.valid_until===undefined && req.body.discount===undefined && req.body.tax===undefined && items.every(row=>(row.kind || 'PART')==='PART')){
      const saved=await linesFor(connection,pending.id);
      const normalize=rows=>rows.map(({kind,part_id,qty,price})=>({kind,part_id,qty,price})).sort((a,b)=>(a.part_id || 0)-(b.part_id || 0));
      if(pending.total===totals.total && JSON.stringify(normalize(saved))===JSON.stringify(normalize(priced)))return {quote:pending,retry:true};
    }
    if(quotes.some(row=>row.status==='DRAFT'))fail('DRAFT_ALREADY_EXISTS');
    const type=quotes.some(row=>row.status==='APPROVED')?'SUPPLEMENT':'BASE';
    const version=(quotes[0]?.version || 0)+1;
    const expires=deadline(valid_until);
    const [insert]=await connection.execute("INSERT INTO quotes(ticket_id,total,status,version,quote_type,parts_total,labor_total,fee_total,discount,tax,valid_until,created_at,created_by,replaces_quote_id,request_key) VALUES(?,?,'DRAFT',?,?,?,?,?,?,?,?,UTC_TIMESTAMP(),?,?,?)",[ticket_id,totals.total,version,type,totals.parts_total,totals.labor_total,totals.fee_total,discount,tax,expires,req.user.id,pending?.id || null,request_key]);
    await saveLines(connection,insert.insertId,priced);
    const [[quote]]=await connection.execute('SELECT * FROM quotes WHERE id=?',[insert.insertId]);
    return {quote,retry:false};
  });
  if(!draft && result.quote.status==='DRAFT')return command(result.quote,'PUBLISH',req,res,result.retry?200:201);
  res.status(result.retry?200:201).json(result.quote);
});
app.patch('/quotes/:id',async(req,res)=>{
  if(!staff(req.user) && req.user.role!=='TECHNICIAN')return res.status(403).json({error:'FORBIDDEN'});
  const snapshot=await quoteFor(req.params.id,req),ticket=await ticketFor(snapshot.ticket_id,req);
  const quote=await transaction(async connection=>{
    const state=await lockTicket(connection,snapshot.ticket_id);
    if(state.cancelled)fail('QUOTE_CANCELLED');
    if(ticket.quote_pending || ticket.assignment_pending)fail('TICKET_BUSY');
    if(!['DIAGNOSING','QUOTED','APPROVED','REPAIRING'].includes(ticket.status))fail('INVALID_TICKET_STATUS');
    const [[current]]=await connection.execute('SELECT * FROM quotes WHERE id=? FOR UPDATE',[snapshot.id]);
    if(current.status!=='DRAFT')fail('QUOTE_NOT_DRAFT');
    if(req.user.role==='TECHNICIAN' && current.created_by!==req.user.id)fail('FORBIDDEN',403);
    if(req.body.draft_revision!==current.draft_revision)fail('STALE_DRAFT');
    const priced=await pricedItems(connection,req.body.items,ticket.is_warranty);
    const totals=priceQuote(priced,req.body.discount ?? 0,req.body.tax ?? 0);
    const expires=deadline(req.body.valid_until);
    const [[pending]]=await connection.execute("SELECT id FROM quotes WHERE ticket_id=? AND status='PENDING'",[snapshot.ticket_id]);
    const [[approved]]=await connection.execute("SELECT id FROM quotes WHERE ticket_id=? AND status='APPROVED' LIMIT 1",[snapshot.ticket_id]);
    if((approved?'SUPPLEMENT':'BASE')!==current.quote_type)fail('STALE_QUOTE');
    await saveLines(connection,current.id,priced);
    await connection.execute('UPDATE quotes SET total=?,parts_total=?,labor_total=?,fee_total=?,discount=?,tax=?,valid_until=?,replaces_quote_id=?,draft_revision=draft_revision+1 WHERE id=?',[totals.total,totals.parts_total,totals.labor_total,totals.fee_total,totals.discount,totals.tax,expires,pending?.id || null,current.id]);
    const [[saved]]=await connection.execute('SELECT * FROM quotes WHERE id=?',[current.id]);return saved;
  });
  res.json(quote);
});
app.get('/quotes',async(req,res)=>{
  if(!/^\d+$/.test(req.query.ticketId || ''))return res.status(400).json({error:'TICKET_ID_REQUIRED'});
  await ticketFor(req.query.ticketId,req);
  const [quotes]=await db.execute("SELECT * FROM quotes WHERE ticket_id=?"+(req.user.role==='CUSTOMER'?" AND status NOT IN ('DRAFT','DISCARDED') AND (published_at IS NOT NULL OR version=1 AND created_at IS NULL)":'')+' ORDER BY version DESC',[req.query.ticketId]);
  res.json(quotes);
});
app.get('/quotes/:id',async(req,res)=>{
  const quote=await quoteFor(req.params.id,req);
  res.json({...quote,items:await linesFor(db,quote.id)});
});
app.post('/quotes/:id/publish',async(req,res)=>{
  if(!staff(req.user))return res.status(403).json({error:'FORBIDDEN'});
  const quote=await quoteFor(req.params.id,req);
  if(quote.status==='PENDING')return res.json(quote);
  await command(quote,'PUBLISH',req,res);
});
app.post('/quotes/:id/retract',async(req,res)=>{
  const quote=await quoteFor(req.params.id,req);
  if(!staff(req.user) && !(req.user.role==='TECHNICIAN' && quote.created_by===req.user.id && quote.status==='DRAFT'))return res.status(403).json({error:'FORBIDDEN'});
  if(quote.status==='DRAFT'){
    await transaction(async connection=>{
      await lockTicket(connection,quote.ticket_id);
      const [result]=await connection.execute("UPDATE quotes SET status='DISCARDED' WHERE id=? AND status='DRAFT'",[quote.id]);
      if(!result.affectedRows)fail('QUOTE_NOT_DRAFT');
    });
    return res.json({...quote,status:'DISCARDED'});
  }
  await command(quote,'RETRACT',req,res);
});
app.patch(['/quotes/:id/approve','/quotes/:id/reject'],async(req,res)=>{
  if(req.user.role!=='CUSTOMER')return res.status(403).json({error:'CUSTOMER_APPROVAL_REQUIRED'});
  const quote=await quoteFor(req.params.id,req);
  const action=req.path.endsWith('/approve')?'APPROVE':'REJECT';
  if(quote.status===(action==='APPROVE'?'APPROVED':'REJECTED'))return res.json(quote);
  await command(quote,action,req,res);
});
app.use((error,req,res,next)=>{res.status(error.code==='ER_DUP_ENTRY'?409:error.status || 503).json({error:error.status?error.code:'REQUEST_FAILED'});});
app.listen(Number(process.env.PORT));
