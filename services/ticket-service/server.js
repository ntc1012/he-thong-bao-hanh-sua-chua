import express from 'express';
import mysql from 'mysql2/promise';
import {actionsFor,canTransition} from './workflow.mjs';
import {installQuoteWorkflow} from './quote-workflow.mjs';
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

import {randomBytes,randomUUID} from 'node:crypto';
await db.query("CREATE TABLE IF NOT EXISTS tickets(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,code CHAR(32) UNIQUE NOT NULL,customer_id INT UNSIGNED NOT NULL,device_id INT UNSIGNED NOT NULL,issue TEXT NOT NULL,status VARCHAR(20) NOT NULL,is_warranty BOOLEAN NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)");
await db.query('CREATE TABLE IF NOT EXISTS ticket_history(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,ticket_id INT UNSIGNED NOT NULL,from_status VARCHAR(20),to_status VARCHAR(20) NOT NULL,note VARCHAR(1000),changed_by INT UNSIGNED NOT NULL,changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(ticket_id) REFERENCES tickets(id))');
await db.query('CREATE TABLE IF NOT EXISTS notification_outbox(event_id INT UNSIGNED PRIMARY KEY,ticket_id INT UNSIGNED NOT NULL,content VARCHAR(1000) NOT NULL,delivered BOOLEAN NOT NULL DEFAULT FALSE)');
const [[historyActor]]=await db.query("SELECT IS_NULLABLE AS nullable FROM information_schema.columns WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='ticket_history' AND COLUMN_NAME='changed_by'");
if(historyActor.nullable==='NO')await db.query('ALTER TABLE ticket_history MODIFY changed_by INT UNSIGNED NULL');
await db.query('CREATE TABLE IF NOT EXISTS cancellation_intents(ticket_id INT UNSIGNED PRIMARY KEY,reason VARCHAR(1000) NOT NULL,requested_by INT UNSIGNED NULL,requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,completed_at TIMESTAMP NULL,last_error VARCHAR(1000) NULL,FOREIGN KEY(ticket_id) REFERENCES tickets(id))');
for(const [name,definition] of [['mode',"VARCHAR(16) NOT NULL DEFAULT 'MANUAL'"],['outcome','VARCHAR(24) NULL'],['operation_id','CHAR(36) NULL']]){
  const [[column]]=await db.execute("SELECT COUNT(*) AS count FROM information_schema.columns WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='cancellation_intents' AND COLUMN_NAME=?",[name]);
  if(!column.count)await db.query('ALTER TABLE cancellation_intents ADD COLUMN '+name+' '+definition);
}
await db.query('CREATE TABLE IF NOT EXISTS assignment_intents(ticket_id INT UNSIGNED PRIMARY KEY,operation_id CHAR(36) UNIQUE NOT NULL,technician_id INT UNSIGNED NOT NULL,reason VARCHAR(1000),requested_by INT UNSIGNED NOT NULL,requested_by_username VARCHAR(80) NOT NULL,requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,completed_at TIMESTAMP NULL,last_error VARCHAR(1000),FOREIGN KEY(ticket_id) REFERENCES tickets(id))');
const responseDays=Number(process.env.QUOTE_RESPONSE_DAYS || 7);
if(!Number.isInteger(responseDays) || responseDays<1 || responseDays>365)throw Error('QUOTE_RESPONSE_DAYS must be 1..365');
async function recordHistory(connection,ticketId,from,to,note,userId) {
  const [result]=await connection.execute('INSERT INTO ticket_history(ticket_id,from_status,to_status,note,changed_by) VALUES(?,?,?,?,?)',[ticketId,from,to,note,userId]);
  await connection.execute('INSERT INTO notification_outbox(event_id,ticket_id,content) VALUES(?,?,?)',[result.insertId,ticketId,'Phiếu #'+ticketId+' chuyển sang '+to]);
}
const quoteWorkflow=await installQuoteWorkflow(db,app,recordHistory);
async function requestCancellation(ticketId,reason,user,expiredOnly=false,deadlineExpired=false) {
  const connection=await db.getConnection();
  try {
    await connection.beginTransaction();
    const [[ticket]]=await connection.execute('SELECT * FROM tickets WHERE id=? FOR UPDATE',[ticketId]);
    if(!ticket){const error=new Error('Missing ticket');error.status=404;throw error;}
    if(ticket.status==='CANCELLED'){await connection.rollback();return ticket;}
    if(ticket.status==='CANCELLING'){
      const [[intent]]=await connection.execute('SELECT mode FROM cancellation_intents WHERE ticket_id=?',[ticketId]);
      if(!expiredOnly && intent.mode==='EXPIRY'){const error=new Error('Expiry being reconciled');error.status=409;error.code='TICKET_BUSY';throw error;}
      await connection.rollback();return ticket;
    }
    const [[assigning]]=await connection.execute('SELECT ticket_id FROM assignment_intents WHERE ticket_id=? AND completed_at IS NULL',[ticketId]);
    if(assigning || await quoteWorkflow.pending(connection,ticketId)){const error=new Error('Operation pending');error.status=409;error.code='TICKET_BUSY';throw error;}
    if(!canTransition(user.role,ticket.status,'CANCELLED')){const error=new Error('Invalid transition');error.status=409;throw error;}
    if(expiredOnly){
      const [[expired]]=await connection.execute(`SELECT MAX(changed_at)<=DATE_SUB(UTC_TIMESTAMP(),INTERVAL ${responseDays} DAY) AS expired FROM ticket_history WHERE ticket_id=? AND to_status='QUOTED'`,[ticketId]);
      if(ticket.status!=='QUOTED' || (!deadlineExpired && !expired.expired)){await connection.rollback();return null;}
    }
    await connection.execute('INSERT INTO cancellation_intents(ticket_id,reason,requested_by,mode,operation_id) VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE reason=VALUES(reason),requested_by=VALUES(requested_by),mode=VALUES(mode),operation_id=VALUES(operation_id),requested_at=CURRENT_TIMESTAMP,completed_at=NULL,last_error=NULL,outcome=NULL',[ticketId,reason,user.id,expiredOnly?'EXPIRY':'MANUAL',randomUUID()]);
    await connection.execute("UPDATE tickets SET status='CANCELLING' WHERE id=?",[ticketId]);
    await recordHistory(connection,ticketId,ticket.status,'CANCELLING',reason,user.id);
    await connection.commit();
    return {...ticket,status:'CANCELLING'};
  }catch(error){await connection.rollback();throw error;}
  finally{connection.release();}
}
async function finishCancellation(ticketId) {
  const [[intent]]=await db.execute('SELECT * FROM cancellation_intents WHERE ticket_id=? AND completed_at IS NULL',[ticketId]);
  if(!intent)return;
  try {
    const result=await fetch(process.env.PARTS_URL+'/internal/tickets/'+ticketId+'/cancel',{
      method:'POST',headers:{'content-type':'application/json','x-service-key':process.env.SERVICE_KEY},
      body:JSON.stringify({actor_id:intent.requested_by,reason:intent.reason,expiry_only:intent.mode==='EXPIRY'}),signal:AbortSignal.timeout(2500)
    });
    if(!result.ok)throw Error('Parts cancellation returned '+result.status);
    const outcome=await result.json();
    const decided=outcome.outcome==='DECIDED';
    if(decided && !['APPROVED','REJECTED','REPAIRING','QUOTED','DIAGNOSING'].includes(outcome.status))throw Error('Unexpected persisted quote decision');
    const connection=await db.getConnection();
    try {
      await connection.beginTransaction();
      const [[ticket]]=await connection.execute('SELECT status FROM tickets WHERE id=? FOR UPDATE',[ticketId]);
      const [[current]]=await connection.execute('SELECT operation_id FROM cancellation_intents WHERE ticket_id=? AND completed_at IS NULL',[ticketId]);
      if(ticket.status==='CANCELLING' && current && current.operation_id===intent.operation_id) {
        const status=decided?outcome.status:'CANCELLED';
        const note=decided?'Đã đối chiếu phiên bản báo giá: giữ tiến trình sửa chữa.':intent.mode==='EXPIRY'?'Tự động hủy: quá hạn phản hồi báo giá.':intent.reason;
        await connection.execute('UPDATE tickets SET status=? WHERE id=?',[status,ticketId]);
        await recordHistory(connection,ticketId,'CANCELLING',status,note,intent.requested_by);
        await connection.execute('UPDATE cancellation_intents SET completed_at=CURRENT_TIMESTAMP,last_error=NULL,outcome=? WHERE ticket_id=?',[decided?'NOT_EXPIRED':'CANCELLED',ticketId]);
      }
      await connection.commit();
    }catch(error){await connection.rollback();throw error;}
    finally{connection.release();}
  }catch(error){
    await db.execute('UPDATE cancellation_intents SET last_error=? WHERE ticket_id=? AND operation_id<=>? AND completed_at IS NULL',[String(error.message).slice(0,1000),ticketId,intent.operation_id]);
    console.error('Cancellation pending',ticketId,error.name);
  }
}
async function finishAssignment(ticketId) {
  const [[intent]]=await db.execute('SELECT * FROM assignment_intents WHERE ticket_id=? AND completed_at IS NULL',[ticketId]);
  if(!intent)return {status:201,data:{ticket_id:ticketId}};
  try {
    const response=await fetch(process.env.TECHNICIAN_URL+'/internal/assignments',{
      method:'POST',headers:{'content-type':'application/json','x-service-key':process.env.SERVICE_KEY},
      body:JSON.stringify({operation_id:intent.operation_id,ticket_id:ticketId,technician_id:intent.technician_id,reason:intent.reason,assigned_by:intent.requested_by,assigned_by_username:intent.requested_by_username}),signal:AbortSignal.timeout(2500)
    });
    const data=await response.json();
    if(!response.ok && response.status>=500)throw Error('Assignment returned '+response.status);
    const connection=await db.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute('SELECT id FROM tickets WHERE id=? FOR UPDATE',[ticketId]);
      await connection.execute('UPDATE assignment_intents SET completed_at=CURRENT_TIMESTAMP,last_error=? WHERE ticket_id=? AND operation_id=? AND completed_at IS NULL',[response.ok?null:data.error,ticketId,intent.operation_id]);
      await connection.commit();
    }catch(error){await connection.rollback();throw error;}
    finally{connection.release();}
    return {status:response.ok?201:response.status,data};
  }catch(error){
    await db.execute('UPDATE assignment_intents SET last_error=? WHERE ticket_id=? AND operation_id=? AND completed_at IS NULL',[String(error.message).slice(0,1000),ticketId,intent.operation_id]);
    return {status:202,data:{ticket_id:ticketId,assignment_pending:true}};
  }
}
let cancelling=false,lastExpiration=0;
setInterval(async()=>{
  if(cancelling)return;
  cancelling=true;
  try {
    if(Date.now()-lastExpiration>60000){
      lastExpiration=Date.now();
      const [expired]=await db.query(`SELECT t.id FROM tickets t JOIN ticket_history h ON h.ticket_id=t.id AND h.to_status='QUOTED' WHERE t.status='QUOTED' GROUP BY t.id HAVING MAX(h.changed_at)<=DATE_SUB(UTC_TIMESTAMP(),INTERVAL ${responseDays} DAY) LIMIT 20`);
      const deadlines=new Set();
      try{
        const response=await fetch(process.env.PARTS_URL+'/internal/quotes/expired',{headers:{'x-service-key':process.env.SERVICE_KEY},signal:AbortSignal.timeout(2500)});
        if(response.ok)for(const row of await response.json())deadlines.add(row.ticket_id);
      }catch(error){console.error('Quote deadlines unavailable',error.name);}
      for(const id of deadlines)if(!expired.some(row=>row.id===id))expired.push({id});
      for(const row of expired){
        try{await requestCancellation(row.id,'Kiểm tra thời hạn phản hồi báo giá.',{id:null,role:'ADMIN'},true,deadlines.has(row.id));}
        catch(error){if(error.status!==409)console.error('Quote expiry pending',row.id,error.name);}
      }
    }
    const [pending]=await db.query('SELECT ticket_id FROM cancellation_intents WHERE completed_at IS NULL ORDER BY requested_at LIMIT 20');
    for(const row of pending)await finishCancellation(row.ticket_id);
    const [assignments]=await db.query('SELECT ticket_id FROM assignment_intents WHERE completed_at IS NULL ORDER BY requested_at LIMIT 20');
    for(const row of assignments)await finishAssignment(row.ticket_id);
  }catch(error){console.error('Cancellation worker pending',error.name);}
  finally{cancelling=false;}
},2000).unref();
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
  const [[pending]]=await db.execute('SELECT ticket_id FROM assignment_intents WHERE ticket_id=? AND completed_at IS NULL',[row.id]);
  const quotePending=await quoteWorkflow.pending(db,row.id);
  res.json({...row,customer,device,assignment_pending:Boolean(pending),quote_pending:quotePending,actions:pending || quotePending?{transitions:[],can_reassign:false}:actionsFor(req.user.role,row.status)});
});
app.post('/tickets/:id/assignment',async(req,res)=>{
  if(!['ADMIN','RECEPTION'].includes(req.user.role))return res.status(403).json({error:'FORBIDDEN'});
  const {technician_id,reason=null}=req.body || {};
  if(!Number.isSafeInteger(technician_id) || technician_id<1 || (reason!==null && (typeof reason!=='string' || reason.length>1000)))return res.status(400).json({error:'INVALID_FIELDS'});
  const connection=await db.getConnection();
  try {
    await connection.beginTransaction();
    const [[ticket]]=await connection.execute('SELECT * FROM tickets WHERE id=? FOR UPDATE',[req.params.id]);
    if(!ticket){await connection.rollback();return res.status(404).json({error:'NOT_FOUND'});}
    if(!actionsFor(req.user.role,ticket.status).can_reassign){await connection.rollback();return res.status(409).json({error:'INVALID_TICKET_STATUS'});}
    if(await quoteWorkflow.pending(connection,ticket.id)){await connection.rollback();return res.status(409).json({error:'TICKET_BUSY'});}
    const [[pending]]=await connection.execute('SELECT technician_id FROM assignment_intents WHERE ticket_id=? AND completed_at IS NULL',[ticket.id]);
    if(pending && pending.technician_id!==technician_id){await connection.rollback();return res.status(409).json({error:'TICKET_BUSY'});}
    if(!pending)await connection.execute('INSERT INTO assignment_intents(ticket_id,operation_id,technician_id,reason,requested_by,requested_by_username) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE operation_id=VALUES(operation_id),technician_id=VALUES(technician_id),reason=VALUES(reason),requested_by=VALUES(requested_by),requested_by_username=VALUES(requested_by_username),requested_at=CURRENT_TIMESTAMP,completed_at=NULL,last_error=NULL',[ticket.id,randomUUID(),technician_id,reason,req.user.id,req.user.username]);
    await connection.commit();
  }catch(error){await connection.rollback();throw error;}
  finally{connection.release();}
  const result=await finishAssignment(Number(req.params.id));
  res.status(result.status).json(result.data);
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
  if(status==='CANCELLED'){
    if(!['ADMIN','RECEPTION'].includes(req.user.role))return res.status(403).json({error:'FORBIDDEN'});
    if(typeof note!=='string' || !note.trim())return res.status(400).json({error:'CANCEL_REASON_REQUIRED'});
    await requestCancellation(Number(req.params.id),note.trim(),req.user);
    await finishCancellation(Number(req.params.id));
    const [[ticket]]=await db.execute('SELECT id,status FROM tickets WHERE id=?',[req.params.id]);
    return res.status(ticket.status==='CANCELLING'?202:200).json(ticket);
  }
  const connection=await db.getConnection();
  try{
    await connection.beginTransaction();
    const [[ticket]]=await connection.execute('SELECT * FROM tickets WHERE id=? FOR UPDATE',[req.params.id]);
    if(!ticket){await connection.rollback();return res.status(404).json({error:'NOT_FOUND'});}
    const [[pending]]=await connection.execute('SELECT ticket_id FROM assignment_intents WHERE ticket_id=? AND completed_at IS NULL',[ticket.id]);
    if(pending || await quoteWorkflow.pending(connection,ticket.id)){await connection.rollback();return res.status(409).json({error:'TICKET_BUSY'});}
    const fromParts=Boolean(process.env.SERVICE_KEY) && req.headers['x-service-key']===process.env.SERVICE_KEY;
    if(fromParts && ticket.status===status){await connection.rollback();return res.json({id:ticket.id,status});}
    if(!canTransition(req.user.role,ticket.status,status,{fromParts})){await connection.rollback();return res.status(409).json({error:'INVALID_TRANSITION'});}
    if(req.user.role==='TECHNICIAN'){
      const assignment=await fetch(process.env.TECHNICIAN_URL+'/assignments/'+ticket.id,{headers:{authorization:req.headers.authorization},signal:AbortSignal.timeout(2000)});
      if(!assignment.ok){await connection.rollback();return res.status(assignment.status===503?503:403).json({error:'FORBIDDEN'});}
    }
    await connection.execute('UPDATE tickets SET status=? WHERE id=?',[status,ticket.id]);
    await recordHistory(connection,ticket.id,ticket.status,status,note,req.user.id);
    await connection.commit();
    res.json({id:ticket.id,status});
  }catch(err){await connection.rollback();throw err;}
  finally{connection.release();}
});
app.use((err,req,res,next)=>{res.status(err.status || 503).json({error:err.code==='TICKET_BUSY'?'TICKET_BUSY':err.status===409?'INVALID_TRANSITION':err.status===404?'NOT_FOUND':err.status===400?'INVALID_REQUEST':'SERVICE_UNAVAILABLE'});});
app.listen(Number(process.env.PORT));
