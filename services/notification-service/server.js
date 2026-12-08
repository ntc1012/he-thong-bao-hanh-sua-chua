import express from 'express';
import mysql from 'mysql2/promise';

const db=mysql.createPool({host:process.env.DB_HOST,user:process.env.DB_USER,database:process.env.DB_NAME,password:process.env.DB_PASSWORD});
const app=express();
app.use(express.json({limit:'16kb'}));
await db.query('CREATE TABLE IF NOT EXISTS notifications(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,event_id INT UNSIGNED UNIQUE NOT NULL,ticket_id INT UNSIGNED NOT NULL,channel VARCHAR(16) NOT NULL,content VARCHAR(1000) NOT NULL,sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
app.get('/health',async(req,res)=>{await db.query('SELECT 1');res.json({status:'ready'});});
app.post('/notifications',async(req,res)=>{
  if(!process.env.SERVICE_KEY || req.headers['x-service-key']!==process.env.SERVICE_KEY)return res.status(403).json({error:'FORBIDDEN'});
  const {event_id,ticket_id,content}=req.body || {};
  if(!Number.isSafeInteger(event_id) || event_id<1 || !Number.isSafeInteger(ticket_id) || ticket_id<1 || typeof content!=='string' || !content || content.length>1000)return res.status(400).json({error:'INVALID_FIELDS'});
  await db.execute("INSERT INTO notifications(event_id,ticket_id,channel,content) VALUES(?,?,'log',?) ON DUPLICATE KEY UPDATE event_id=event_id",[event_id,ticket_id,content]);
  res.status(201).json({event_id,ticket_id,channel:'log'});
});
app.get('/notifications',async(req,res)=>{
  if(!/^\d+$/.test(req.query.ticketId || ''))return res.status(400).json({error:'TICKET_ID_REQUIRED'});
  const response=await fetch(process.env.TICKET_URL+'/tickets/'+req.query.ticketId,{headers:{authorization:req.headers.authorization || ''},signal:AbortSignal.timeout(3000)});
  if(!response.ok)return res.status(response.status).json({error:'TICKET_ACCESS_DENIED'});
  const [rows]=await db.execute('SELECT * FROM notifications WHERE ticket_id=? ORDER BY id',[req.query.ticketId]);
  res.json(rows);
});
app.use((err,req,res,next)=>res.status(err.status || 503).json({error:'REQUEST_FAILED'}));
app.listen(Number(process.env.PORT));
