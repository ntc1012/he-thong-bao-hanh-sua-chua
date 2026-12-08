import express from 'express';
import mysql from 'mysql2/promise';

const db = mysql.createPool({host:process.env.DB_HOST, user:process.env.DB_USER, database:process.env.DB_NAME, password:process.env.DB_PASSWORD});
const app = express();
app.use(express.json({limit:'16kb'}));
await db.query('CREATE TABLE IF NOT EXISTS assignments(ticket_id INT UNSIGNED PRIMARY KEY, technician_id INT UNSIGNED NOT NULL, assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
await db.query('CREATE TABLE IF NOT EXISTS diagnoses(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,ticket_id INT UNSIGNED NOT NULL,content TEXT NOT NULL,est_days INT UNSIGNED NOT NULL,created_by INT UNSIGNED NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
await db.query('CREATE TABLE IF NOT EXISTS progress_logs(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,ticket_id INT UNSIGNED NOT NULL,note VARCHAR(1000) NOT NULL,created_by INT UNSIGNED NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');

async function request(url, token) {
  const response = await fetch(url, {headers:{authorization:token || ''},signal:AbortSignal.timeout(3000)});
  if (!response.ok) {
    const error = new Error('Upstream failure');
    error.status = response.status;
    throw error;
  }
  return response.json();
}
app.get('/health', async (req,res) => { await db.query('SELECT 1'); res.json({status:'ready'}); });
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
  const ticket = await request(process.env.TICKET_URL+'/tickets/'+ticket_id,req.headers.authorization);
  if (!['RECEIVED','DIAGNOSING'].includes(ticket.status)) return res.status(409).json({error:'INVALID_TICKET_STATUS'});
  const users = await request(process.env.AUTH_URL+'/auth/technicians',req.headers.authorization);
  if (!users.some(user => user.id===technician_id)) return res.status(422).json({error:'INVALID_TECHNICIAN'});
  await db.execute('INSERT INTO assignments(ticket_id,technician_id) VALUES(?,?) ON DUPLICATE KEY UPDATE technician_id=?,assigned_at=CURRENT_TIMESTAMP',[ticket_id,technician_id,technician_id]);
  res.status(201).json({ticket_id,technician_id});
});
app.get('/assignments/:ticketId', async (req,res) => {
  const [[assignment]] = await db.execute('SELECT * FROM assignments WHERE ticket_id=?',[req.params.ticketId]);
  if (!assignment) return res.status(404).json({error:'NOT_FOUND'});
  if (req.user.role==='TECHNICIAN' && assignment.technician_id!==req.user.id) return res.status(403).json({error:'FORBIDDEN'});
  res.json(assignment);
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
  if (ticket.status!=='DIAGNOSING') return res.status(409).json({error:'INVALID_TICKET_STATUS'});
  const [result] = await db.execute('INSERT INTO diagnoses(ticket_id,content,est_days,created_by) VALUES(?,?,?,?)',[ticket_id,content.trim(),est_days,req.user.id]);
  res.status(201).json({id:result.insertId,ticket_id,content,est_days});
});
app.post('/progress', requireAssignment, async (req,res) => {
  const {ticket_id,note} = req.body;
  if (typeof note!=='string' || !note.trim() || note.length>1000) return res.status(400).json({error:'INVALID_FIELDS'});
  const ticket = await request(process.env.TICKET_URL+'/tickets/'+ticket_id,req.headers.authorization);
  if (!['DIAGNOSING','REPAIRING'].includes(ticket.status)) return res.status(409).json({error:'INVALID_TICKET_STATUS'});
  const [result] = await db.execute('INSERT INTO progress_logs(ticket_id,note,created_by) VALUES(?,?,?)',[ticket_id,note.trim(),req.user.id]);
  res.status(201).json({id:result.insertId,ticket_id,note});
});
app.get('/technician-tickets/:id', requireAssignment, async (req,res) => {
  const [diagnoses] = await db.execute('SELECT * FROM diagnoses WHERE ticket_id=? ORDER BY id',[req.params.id]);
  const [progress] = await db.execute('SELECT * FROM progress_logs WHERE ticket_id=? ORDER BY id',[req.params.id]);
  res.json({diagnoses,progress});
});
app.use((err,req,res,next) => { res.status(err.status || 503).json({error:'REQUEST_FAILED'}); });
app.listen(Number(process.env.PORT));
