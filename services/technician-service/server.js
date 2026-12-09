import express from 'express';
import mysql from 'mysql2/promise';

const db = mysql.createPool({host:process.env.DB_HOST, user:process.env.DB_USER, database:process.env.DB_NAME, password:process.env.DB_PASSWORD});
const app = express();
app.use(express.json({limit:'16kb'}));
await db.query('CREATE TABLE IF NOT EXISTS assignments(ticket_id INT UNSIGNED PRIMARY KEY, technician_id INT UNSIGNED NOT NULL, assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
await db.query('CREATE TABLE IF NOT EXISTS diagnoses(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,ticket_id INT UNSIGNED NOT NULL,content TEXT NOT NULL,est_days INT UNSIGNED NOT NULL,created_by INT UNSIGNED NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
await db.query('CREATE TABLE IF NOT EXISTS progress_logs(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,ticket_id INT UNSIGNED NOT NULL,note VARCHAR(1000) NOT NULL,created_by INT UNSIGNED NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
await db.query('CREATE TABLE IF NOT EXISTS assignment_history(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,event_key VARCHAR(100) UNIQUE NOT NULL,ticket_id INT UNSIGNED NOT NULL,from_technician_id INT UNSIGNED NULL,to_technician_id INT UNSIGNED NOT NULL,from_username VARCHAR(80),to_username VARCHAR(80),assigned_by INT UNSIGNED NULL,assigned_by_username VARCHAR(80),reason VARCHAR(1000),assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX(ticket_id,assigned_at))');
await db.query('CREATE TABLE IF NOT EXISTS assignment_operations(operation_id CHAR(36) PRIMARY KEY,ticket_id INT UNSIGNED NOT NULL,technician_id INT UNSIGNED NOT NULL,completed BOOLEAN NOT NULL DEFAULT FALSE)');
await db.query("INSERT IGNORE INTO assignment_history(event_key,ticket_id,to_technician_id,reason,assigned_at) SELECT CONCAT('legacy:',ticket_id),ticket_id,technician_id,'Phân công hiện có trước khi nâng cấp',assigned_at FROM assignments WHERE NOT EXISTS(SELECT 1 FROM assignment_history h WHERE h.ticket_id=assignments.ticket_id)");

async function request(url, token, internal=false) {
  const response = await fetch(url, {headers:{authorization:token || '',...(internal?{'x-service-key':process.env.SERVICE_KEY}:{})},signal:AbortSignal.timeout(3000)});
  if (!response.ok) {
    const error = new Error('Upstream failure');
    error.status = response.status;
    throw error;
  }
  return response.json();
}
app.get('/health', async (req,res) => { await db.query('SELECT 1'); res.json({status:'ready'}); });
app.post('/internal/assignments',async(req,res)=>{
  if(!process.env.SERVICE_KEY || req.headers['x-service-key']!==process.env.SERVICE_KEY)return res.status(403).json({error:'FORBIDDEN'});
  const {ticket_id,technician_id,reason=null,operation_id,assigned_by,assigned_by_username}=req.body || {};
  if(typeof operation_id!=='string' || !/^[a-f0-9-]{36}$/.test(operation_id) || !Number.isSafeInteger(assigned_by) || assigned_by<1 || typeof assigned_by_username!=='string' || !assigned_by_username || assigned_by_username.length>80 || !Number.isSafeInteger(ticket_id) || ticket_id<1 || !Number.isSafeInteger(technician_id) || technician_id<1 || (reason!==null && (typeof reason!=='string' || reason.length>1000)))return res.status(400).json({error:'INVALID_FIELDS'});
  const users=await request(process.env.AUTH_URL+'/auth/technicians',null,true);
  const technician=users.find((user)=>user.id===technician_id);
  if(!technician)return res.status(422).json({error:'INVALID_TECHNICIAN'});
  const connection=await db.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute('INSERT IGNORE INTO assignment_operations(operation_id,ticket_id,technician_id) VALUES(?,?,?)',[operation_id,ticket_id,technician_id]);
    const [[operation]]=await connection.execute('SELECT * FROM assignment_operations WHERE operation_id=? FOR UPDATE',[operation_id]);
    if(operation.ticket_id!==ticket_id || operation.technician_id!==technician_id){await connection.rollback();return res.status(409).json({error:'INVALID_OPERATION'});}
    if(operation.completed){await connection.rollback();return res.json({ticket_id,technician_id});}
    const [[old]]=await connection.execute('SELECT * FROM assignments WHERE ticket_id=? FOR UPDATE',[ticket_id]);
    if(old?.technician_id===technician_id){await connection.execute('UPDATE assignment_operations SET completed=TRUE WHERE operation_id=?',[operation_id]);await connection.commit();return res.json(old);}
    if(old && (typeof reason!=='string' || !reason.trim())){await connection.rollback();return res.status(400).json({error:'REASSIGN_REASON_REQUIRED'});}
    await connection.execute('INSERT INTO assignments(ticket_id,technician_id) VALUES(?,?) ON DUPLICATE KEY UPDATE technician_id=?,assigned_at=CURRENT_TIMESTAMP',[ticket_id,technician_id,technician_id]);
    await connection.execute('INSERT INTO assignment_history(event_key,ticket_id,from_technician_id,to_technician_id,from_username,to_username,assigned_by,assigned_by_username,reason) VALUES(?,?,?,?,?,?,?,?,?)',[operation_id,ticket_id,old?.technician_id || null,technician_id,users.find((user)=>user.id===old?.technician_id)?.username || null,technician.username,assigned_by,assigned_by_username,reason?.trim() || null]);
    await connection.execute('UPDATE assignment_operations SET completed=TRUE WHERE operation_id=?',[operation_id]);
    await connection.commit();
    res.status(201).json({ticket_id,technician_id});
  }catch(error){await connection.rollback();throw error;}
  finally{connection.release();}
});
app.use(async (req,res,next) => {
  req.user = await request(process.env.AUTH_URL+'/auth/me',req.headers.authorization);
  const customerRead=req.user.role==='CUSTOMER' && req.method==='GET' && /^\/technician-tickets\/\d+$/.test(req.path);
  if (!['ADMIN','RECEPTION','TECHNICIAN'].includes(req.user.role) && !customerRead) return res.status(403).json({error:'FORBIDDEN'});
  next();
});
app.post('/assignments', async (req,res) => {
  if (!['ADMIN','RECEPTION'].includes(req.user.role)) return res.status(403).json({error:'FORBIDDEN'});
  const {ticket_id,technician_id} = req.body || {};
  if (!Number.isSafeInteger(ticket_id) || ticket_id<1 || !Number.isSafeInteger(technician_id) || technician_id<1)
    return res.status(400).json({error:'INVALID_FIELDS'});
  const result=await fetch(process.env.TICKET_URL+'/tickets/'+ticket_id+'/assignment',{method:'POST',headers:{authorization:req.headers.authorization,'content-type':'application/json'},body:JSON.stringify(req.body),signal:AbortSignal.timeout(4000)});
  res.status(result.status).json(await result.json());
});
app.get('/assignments/:ticketId', async (req,res) => {
  const [[assignment]] = await db.execute('SELECT * FROM assignments WHERE ticket_id=?',[req.params.ticketId]);
  if (!assignment) return res.status(404).json({error:'NOT_FOUND'});
  if (req.user.role==='TECHNICIAN' && assignment.technician_id!==req.user.id) return res.status(403).json({error:'FORBIDDEN'});
  const [history]=await db.execute('SELECT * FROM assignment_history WHERE ticket_id=? ORDER BY id DESC',[assignment.ticket_id]);
  res.json({...assignment,history});
});
app.get('/technicians/:id/tickets', async (req,res) => {
  if (req.user.role==='TECHNICIAN' && String(req.user.id)!==req.params.id) return res.status(403).json({error:'FORBIDDEN'});
  const [rows] = await db.execute('SELECT * FROM assignments WHERE technician_id=? ORDER BY assigned_at DESC',[req.params.id]);
  res.json(rows);
});
async function requireAssignment(req,res,next) {
  const ticketId = req.body?.ticket_id ?? Number(req.params.id);
  if (!Number.isSafeInteger(ticketId) || ticketId<1) return res.status(400).json({error:'INVALID_TICKET'});
  if(req.method==='GET' && ['ADMIN','RECEPTION','CUSTOMER'].includes(req.user.role)) {
    await request(process.env.TICKET_URL+'/tickets/'+ticketId,req.headers.authorization);
    return next();
  }
  const [[assignment]] = await db.execute('SELECT * FROM assignments WHERE ticket_id=?',[ticketId]);
  if (!assignment || (req.user.role!=='ADMIN' && assignment.technician_id!==req.user.id)) return res.status(403).json({error:'FORBIDDEN'});
  next();
}
app.post('/diagnoses', requireAssignment, async (req,res) => {
  const {ticket_id,content,est_days} = req.body;
  if (typeof content!=='string' || !content.trim() || content.length>4000 || !Number.isInteger(est_days) || est_days<0 || est_days>365)
    return res.status(400).json({error:'INVALID_FIELDS'});
  const ticket = await request(process.env.TICKET_URL+'/tickets/'+ticket_id,req.headers.authorization);
  if (ticket.status!=='DIAGNOSING' || ticket.assignment_pending) return res.status(409).json({error:'INVALID_TICKET_STATUS'});
  const [result] = await db.execute("INSERT INTO diagnoses(ticket_id,content,est_days,created_by) SELECT ?,?,?,? FROM assignments WHERE ticket_id=? AND (?='ADMIN' OR technician_id=?)",[ticket_id,content.trim(),est_days,req.user.id,ticket_id,req.user.role,req.user.id]);
  if(!result.affectedRows)return res.status(403).json({error:'FORBIDDEN'});
  res.status(201).json({id:result.insertId,ticket_id,content,est_days});
});
app.post('/progress', requireAssignment, async (req,res) => {
  const {ticket_id,note} = req.body;
  if (typeof note!=='string' || !note.trim() || note.length>1000) return res.status(400).json({error:'INVALID_FIELDS'});
  const ticket = await request(process.env.TICKET_URL+'/tickets/'+ticket_id,req.headers.authorization);
  if (!['DIAGNOSING','REPAIRING'].includes(ticket.status) || ticket.assignment_pending) return res.status(409).json({error:'INVALID_TICKET_STATUS'});
  const [result] = await db.execute("INSERT INTO progress_logs(ticket_id,note,created_by) SELECT ?,?,? FROM assignments WHERE ticket_id=? AND (?='ADMIN' OR technician_id=?)",[ticket_id,note.trim(),req.user.id,ticket_id,req.user.role,req.user.id]);
  if(!result.affectedRows)return res.status(403).json({error:'FORBIDDEN'});
  res.status(201).json({id:result.insertId,ticket_id,note});
});
app.get('/technician-tickets/:id', requireAssignment, async (req,res) => {
  const [diagnoses] = await db.execute('SELECT * FROM diagnoses WHERE ticket_id=? ORDER BY id',[req.params.id]);
  const [progress] = await db.execute('SELECT * FROM progress_logs WHERE ticket_id=? ORDER BY id',[req.params.id]);
  res.json({diagnoses,progress});
});
app.use((err,req,res,next) => { res.status(err.status || 503).json({error:'REQUEST_FAILED'}); });
app.listen(Number(process.env.PORT));
