import express from 'express';
import mysql from 'mysql2/promise';
const db = mysql.createPool({host:process.env.DB_HOST,user:process.env.DB_USER,database:process.env.DB_NAME,password:process.env.DB_PASSWORD,dateStrings:true});
const app = express();
app.use(express.json({limit:'16kb'}));
import {randomBytes,scrypt as derive,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {SignJWT,jwtVerify} from 'jose';
const scrypt = promisify(derive);
const key = new TextEncoder().encode(process.env.JWT_SECRET);
if (key.length < 32) throw Error('JWT_SECRET requires 32 bytes');
await db.query("CREATE TABLE IF NOT EXISTS users(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, username VARCHAR(80) UNIQUE NOT NULL, salt CHAR(32) NOT NULL, hash CHAR(128) NOT NULL, role VARCHAR(16) NOT NULL)");
async function createUser(username,password,role) {
  const salt = randomBytes(16).toString('hex');
  const hash = (await scrypt(password,salt,64)).toString('hex');
  const [result] = await db.execute('INSERT INTO users(username,salt,hash,role) VALUES(?,?,?,?)',[username,salt,hash,role]);
  return result.insertId;
}
try { await createUser('reception',process.env.RECEPTION_PASSWORD,'RECEPTION'); }
catch(err){ if(err.code !== 'ER_DUP_ENTRY') throw err; }
if (process.env.ADMIN_PASSWORD) {
  try { await createUser('admin', process.env.ADMIN_PASSWORD, 'ADMIN'); }
  catch (err) { if (err.code !== 'ER_DUP_ENTRY') throw err; }
}
async function requireAdmin(req, res, next) {
  try {
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization || '')?.[1];
    const {payload} = await jwtVerify(token, key, {algorithms:['HS256'], issuer:'repair-auth', audience:'repair-gateway'});
    if (payload.role !== 'ADMIN') return res.status(403).json({error:'FORBIDDEN'});
    next();
  } catch { res.status(401).json({error:'INVALID_TOKEN'}); }
}
app.get('/auth/users', requireAdmin, async (req, res) => {
  const [users] = await db.query('SELECT id,username,role FROM users ORDER BY id');
  res.json(users);
});
app.get('/auth/technicians', async (req,res) => {
  try {
    if(process.env.SERVICE_KEY && req.headers['x-service-key']===process.env.SERVICE_KEY){
      const [users]=await db.query("SELECT id,username,role FROM users WHERE role='TECHNICIAN' ORDER BY id");
      return res.json(users);
    }
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization || '')?.[1];
    const {payload} = await jwtVerify(token,key,{algorithms:['HS256'],issuer:'repair-auth',audience:'repair-gateway'});
    if (!['ADMIN','RECEPTION'].includes(payload.role)) return res.status(403).json({error:'FORBIDDEN'});
    const [users] = await db.query("SELECT id,username,role FROM users WHERE role='TECHNICIAN' ORDER BY id");
    res.json(users);
  } catch { res.status(401).json({error:'INVALID_TOKEN'}); }
});
app.post('/auth/users', requireAdmin, async (req, res) => {
  const {username,password,role} = req.body || {};
  if (typeof username !== 'string' || !/^[A-Za-z0-9_.-]{3,80}$/.test(username) || typeof password !== 'string' || password.length < 8 || password.length > 128 || !['ADMIN','RECEPTION','TECHNICIAN','CUSTOMER'].includes(role))
    return res.status(400).json({error:'INVALID_FIELDS'});
  const id = await createUser(username,password,role);
  res.status(201).json({id,username,role});
});
app.post(['/auth/register','/auth/login'],async(req,res)=>{
  const {username,password} = req.body || {};
  if(typeof username !== 'string' || !/^[A-Za-z0-9_.-]{3,80}$/.test(username) || typeof password !== 'string' || password.length<8 || password.length>128)
    return res.status(400).json({error:'INVALID_CREDENTIAL_FORMAT'});
  if(req.path.endsWith('/register')){
    const id = await createUser(username,password,'CUSTOMER');
    return res.status(201).json({id,username,role:'CUSTOMER'});
  }
  const [[user]]=await db.execute('SELECT * FROM users WHERE username=?',[username]);
  if(!user || !timingSafeEqual(await scrypt(password,user.salt,64),Buffer.from(user.hash,'hex')))
    return res.status(401).json({error:'INVALID_CREDENTIALS'});
  const token=await new SignJWT({username:user.username,role:user.role}).setProtectedHeader({alg:'HS256'}).setSubject(String(user.id)).setIssuer('repair-auth').setAudience('repair-gateway').setIssuedAt().setExpirationTime('1h').sign(key);
  res.json({token});
});
app.get('/auth/me',async(req,res)=>{
  try {
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization || '')?.[1];
    const {payload}=await jwtVerify(token,key,{algorithms:['HS256'],issuer:'repair-auth',audience:'repair-gateway'});
    res.json({id:Number(payload.sub),username:payload.username,role:payload.role});
  }catch{res.status(401).json({error:'INVALID_TOKEN'});}
});
app.use((err, req, res, next) => {
  if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({error:'ALREADY_EXISTS'});
  res.status(err.status || 503).json({error:err.status ? 'INVALID_REQUEST' : 'SERVICE_UNAVAILABLE'});
});
app.listen(Number(process.env.PORT));
