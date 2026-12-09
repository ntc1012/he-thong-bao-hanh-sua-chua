import assert from 'node:assert/strict';
import {loginForTest} from './scripts/test-login.mjs';
import {randomUUID} from 'node:crypto';

assert.equal(process.env.ALLOW_TEST_DATA, '1', 'Smoke tests create fixture records. Use a separate test environment and explicitly set ALLOW_TEST_DATA=1.');
const apiBase = process.env.API_BASE_URL || 'http://localhost:8080';

async function call(method,path,status,body,token) {
  const response=await fetch(apiBase+'/api'+path,{
    method,
    headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
    body:body?JSON.stringify(body):undefined
  });
  const text=await response.text();
  assert.equal(response.status,status,method+' '+path+' '+text);
  return text?JSON.parse(text):null;
}

// Customer and device
{
  const serial=randomUUID();
  
  await call('GET','/customers',401);
  const account={username:'test_'+serial,password:randomUUID()};
  await call('POST','/auth/register',201,{...account,role:'ADMIN'});
  const guest=(await call('POST','/auth/login',200,account)).token;
  assert.equal((await call('GET','/auth/me',200,null,guest)).role,'CUSTOMER');
  await call('GET','/customers',403,null,guest);
  const {token}=await call('POST','/auth/login',200,{username:'reception',password:process.env.RECEPTION_PASSWORD});
  const customer={name:'Smoke test',phone:'0900000000'};
  const {id}=await call('POST','/customers',201,customer,token);
  const device={customer_id:id,name:'Test device',brand:'Demo',serial,purchase_date:'2026-01-12'};
  const saved=await call('POST','/devices',201,device,token);
  await call('POST','/devices',409,device,token);
  assert.equal((await call('GET','/devices/serial/'+serial,200,null,token)).id,saved.id);
  await call('PUT','/devices/'+saved.id,200,{...device,name:'Updated'},token);
  await call('PUT','/customers/'+id,200,{...customer,name:'Updated'},token);
  for(const [resource,key] of [['devices',saved.id],['customers',id]]){
    assert.equal((await call('GET','/'+resource+'/'+key,200,null,token)).name,'Updated');
    assert.ok((await call('GET','/'+resource,200,null,token)).some(row=>row.id===key));
    await call('DELETE','/'+resource+'/'+key,204,null,token);
    await call('GET','/'+resource+'/'+key,404,null,token);
  }
  await call('POST','/devices',422,{...device,serial:randomUUID()},token);
  console.log('PASS week 2: login, permissions, customer/device CRUD, duplicate serial, archived customer');
}

// Warranty and ticket
{
  const unique=randomUUID();
  
  const {token}=await call('POST','/auth/login',200,{username:'reception',password:process.env.RECEPTION_PASSWORD});
  const customer=await call('POST','/customers',201,{name:'Week 3 test',phone:'0900000000'},token);
  const device=await call('POST','/devices',201,{customer_id:customer.id,name:'Test',brand:'Smoke',serial:unique,purchase_date:'2020-01-01'},token);
  const warranty=await call('GET','/warranty/check?serial='+unique,200,null,token);
  assert.equal(warranty.is_warranty,false);
  await call('GET','/warranty/check?serial=missing-'+unique,404,null,token);
  await call('POST','/warranty/policies',403,{brand:'Smoke',months:12},token);
  await call('POST','/tickets',422,{customer_id:customer.id+1,device_id:device.id,issue:'Test'},token);
  const ticket=await call('POST','/tickets',201,{customer_id:customer.id,device_id:device.id,issue:'Test'},token);
  assert.equal(ticket.status,'RECEIVED');
  assert.equal(ticket.is_warranty,false);
  assert.equal((await call('GET','/tickets/track/'+ticket.code,200)).status,'RECEIVED');
  await call('GET','/tickets/'+ticket.id,401);
  assert.equal((await call('GET','/tickets/'+ticket.id+'/history',200,null,token)).length,1);
  await call('PATCH','/tickets/'+ticket.id+'/status',409,{status:'DONE'},token);
  const results=await Promise.all([1,2].map(async()=>{const r=await fetch(apiBase+'/api/tickets/'+ticket.id+'/status',{method:'PATCH',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({status:'CANCELLED',note:'Khách xin nhận lại máy.'})});return r.status;}));
  assert.ok(results.every(status=>[200,202].includes(status)));
  for(let attempt=0;attempt<30;attempt++){
    if((await call('GET','/tickets/'+ticket.id,200,null,token)).status==='CANCELLED')break;
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  assert.equal((await call('GET','/tickets/'+ticket.id+'/history',200,null,token)).length,3);
  console.log('PASS week 3: warranty lookup, ticket creation, public tracking, ownership, permissions, concurrent transitions and history');
}

// Technician permissions
{
  const unique=randomUUID();
  
  const admin=(await call('POST','/auth/login',200,{username:'admin',password:process.env.ADMIN_PASSWORD})).token;
  const reception=(await call('POST','/auth/login',200,{username:'reception',password:process.env.RECEPTION_PASSWORD})).token;
  const account={username:'tech_'+unique,password:randomUUID(),role:'TECHNICIAN'};
  await call('POST','/auth/users',403,account,reception);
  const technician=await call('POST','/auth/users',201,account,admin);
  const tech=await loginForTest(apiBase,account);
  const otherAccount={username:'other_'+unique,password:randomUUID(),role:'TECHNICIAN'};
  await call('POST','/auth/users',201,otherAccount,admin);
  const otherTech=await loginForTest(apiBase,otherAccount);
  const customer=await call('POST','/customers',201,{name:'Technician test',phone:'0900000000'},reception);
  const brand='Test-'+unique;
  await call('POST','/warranty/policies',201,{brand,months:24},admin);
  const date=new Date().toISOString().slice(0,10);
  const device=await call('POST','/devices',201,{customer_id:customer.id,name:'Test',brand,serial:unique,purchase_date:date},reception);
  const ticket=await call('POST','/tickets',201,{customer_id:customer.id,device_id:device.id,issue:'Diagnosis test'},reception);
  assert.equal(ticket.is_warranty,true);
  await call('GET','/tickets/'+ticket.id,403,null,tech);
  await call('POST','/assignments',201,{ticket_id:ticket.id,technician_id:technician.id},reception);
  await call('GET','/tickets/'+ticket.id,403,null,otherTech);
  await call('POST','/diagnoses',403,{ticket_id:ticket.id,content:'Unauthorized',est_days:1},otherTech);
  await call('GET','/technicians/'+technician.id+'/tickets',403,null,otherTech);
  assert.ok((await call('GET','/technicians/'+technician.id+'/tickets',200,null,tech)).some(row=>row.ticket_id===ticket.id));
  await call('GET','/tickets/'+ticket.id,200,null,tech);
  await call('PATCH','/tickets/'+ticket.id+'/status',200,{status:'DIAGNOSING'},tech);
  await call('POST','/diagnoses',201,{ticket_id:ticket.id,content:'Faulty connector',est_days:2},tech);
  await call('POST','/progress',201,{ticket_id:ticket.id,note:'Inspection finished'},tech);
  await call('PATCH','/tickets/'+ticket.id+'/status',409,{status:'DONE'},tech);
  const details=await call('GET','/technician-tickets/'+ticket.id,200,null,tech);
  assert.equal(details.diagnoses.length,1);
  assert.equal(details.progress.length,1);
  assert.equal((await call('GET','/tickets/'+ticket.id+'/history',200,null,reception)).length,2);
  console.log('PASS technician: admin, policy, covered ticket, assignment, permissions, diagnosis and progress');
}

// Full repair flow
{
  const unique=randomUUID();
  const admin=(await call('POST','/auth/login',200,{username:'admin',password:process.env.ADMIN_PASSWORD})).token;
  const reception=(await call('POST','/auth/login',200,{username:'reception',password:process.env.RECEPTION_PASSWORD})).token;
  const account={username:'owner_'+unique,password:randomUUID()};
  const user=await call('POST','/auth/register',201,account);
  const customerToken=(await call('POST','/auth/login',200,account)).token;
  const techAccount={username:'worker_'+unique,password:randomUUID(),role:'TECHNICIAN'};
  const worker=await call('POST','/auth/users',201,techAccount,admin);
  const techToken=await loginForTest(apiBase,techAccount);
  const customer=await call('POST','/customers',201,{name:'Quote test',phone:'0900000000'},reception);
  await call('POST','/customer-accounts',201,{user_id:user.id,customer_id:customer.id},admin);
  const part=await call('POST','/parts',201,{name:'Connector '+unique,price:150000,stock:3},admin);
  await call('POST','/parts',403,{name:'Unauthorized',price:1,stock:1},customerToken);
  async function createTicket(){
   const device=await call('POST','/devices',201,{customer_id:customer.id,name:'Test',brand:'NoPolicy-'+unique,serial:randomUUID(),purchase_date:'2020-01-01'},reception);
   const ticket=await call('POST','/tickets',201,{customer_id:customer.id,device_id:device.id,issue:'Faulty connector'},reception);
   await call('POST','/assignments',201,{ticket_id:ticket.id,technician_id:worker.id},reception);
   await call('PATCH','/tickets/'+ticket.id+'/status',200,{status:'DIAGNOSING'},techToken);
   await call('POST','/diagnoses',201,{ticket_id:ticket.id,content:'Replace connector',est_days:1},techToken);
   return ticket;
  }
  const ticket=await createTicket();
  assert.equal((await call('GET','/technician-tickets/'+ticket.id,200,null,customerToken)).diagnoses.length,1);
  await call('PATCH','/tickets/'+ticket.id+'/status',409,{status:'APPROVED'},customerToken);
  const quote=await call('POST','/quotes',201,{ticket_id:ticket.id,items:[{part_id:part.id,qty:2}]},reception);
  assert.equal(Number(quote.total),300000);
  const duplicate=await call('POST','/quotes',200,{ticket_id:ticket.id,items:[{part_id:part.id,qty:2}]},reception);
  assert.equal(duplicate.id,quote.id);
  await call('PATCH','/quotes/'+quote.id+'/approve',403,{},reception);
  const strangerAccount={username:'stranger_'+unique,password:randomUUID()};
  const stranger=await call('POST','/auth/register',201,strangerAccount);
  const strangerToken=(await call('POST','/auth/login',200,strangerAccount)).token;
  const other=await call('POST','/customers',201,{name:'Other owner',phone:'0900000001'},reception);
  await call('POST','/customer-accounts',201,{user_id:stranger.id,customer_id:other.id},admin);
  await call('GET','/quotes/'+quote.id,403,null,strangerToken);
  await call('GET','/technician-tickets/'+ticket.id,403,null,strangerToken);
  await call('PATCH','/quotes/'+quote.id+'/approve',403,{},strangerToken);
  await Promise.all([1,2].map(()=>call('PATCH','/quotes/'+quote.id+'/approve',200,{},customerToken)));
  assert.equal((await call('GET','/parts',200,null,admin)).find(row=>row.id===part.id).stock,1);
  await call('PATCH','/quotes/'+quote.id+'/reject',409,{},customerToken);
  await call('PATCH','/tickets/'+ticket.id+'/status',200,{status:'REPAIRING'},techToken);
  await call('POST','/progress',201,{ticket_id:ticket.id,note:'Replacement completed'},techToken);
  await call('PATCH','/tickets/'+ticket.id+'/status',200,{status:'DONE'},techToken);
  await call('PATCH','/tickets/'+ticket.id+'/status',200,{status:'DELIVERED'},reception);
  await call('PATCH','/quotes/'+quote.id+'/approve',200,{},customerToken);
  const history=await call('GET','/tickets/'+ticket.id+'/history',200,null,customerToken);
  assert.deepEqual(history.map(row=>row.to_status),['RECEIVED','DIAGNOSING','QUOTED','APPROVED','REPAIRING','DONE','DELIVERED']);
  assert.ok((await call('GET','/tickets',200,null,customerToken)).every(row=>row.customer_id===customer.id));
  const shortage=await createTicket();
  const emptyPart=await call('POST','/parts',201,{name:'Empty stock '+unique,price:10000,stock:0},admin);
  const shortageQuote=await call('POST','/quotes',201,{ticket_id:shortage.id,items:[{part_id:part.id,qty:1},{part_id:emptyPart.id,qty:1}]},reception);
  await call('PATCH','/quotes/'+shortageQuote.id+'/approve',409,{},customerToken);
  assert.equal((await call('GET','/parts',200,null,admin)).find(row=>row.id===part.id).stock,1);
  await call('PATCH','/quotes/'+shortageQuote.id+'/reject',200,{},customerToken);
  await call('PATCH','/tickets/'+shortage.id+'/status',200,{status:'DELIVERED'},reception);
  let notifications=[];
  for(let attempt=0;attempt<20;attempt++){
   notifications=await call('GET','/notifications?ticketId='+ticket.id,200,null,customerToken);
   if(notifications.length===history.length)break;
   await new Promise(resolve=>setTimeout(resolve,500));
  }
  assert.equal(notifications.length,history.length);
  assert.equal(new Set(notifications.map(row=>row.event_id)).size,history.length);
  await call('GET','/notifications?ticketId='+ticket.id,403,null,strangerToken);
  console.log('PASS end-to-end: receive, diagnose, quote, customer approval, stock, repair, delivery, notification, rejection and ownership');
}

