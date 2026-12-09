import http from 'node:http';
import {pathToFileURL} from 'node:url';
export function createGateway(customerUrl) {
  const auth=process.env.AUTH_URL || 'http://localhost:3001';
  const device=process.env.DEVICE_URL || 'http://localhost:3003';
  return http.createServer(async(req,res)=>{
    function send(status,data){
      res.writeHead(status,{'Content-Type':'application/json'});
      res.end(data);
    }
    const path=req.url.split('?')[0];
    const health=req.method==='GET' && path==='/api/customers/health';
    const account=/^\/api\/auth\/(login|register|me|session|password|users(?:\/\d+(?:\/(?:reset-password|revoke-sessions))?)?|technicians)$/.test(path);
    const customerAccount=req.method==='POST' && path==='/api/customer-accounts';
    const parts=/^\/api\/(parts(?:\/\d+(?:\/stock-movements)?)?|suppliers(?:\/\d+)?|quotes(?:\/\d+(?:\/(?:approve|reject|publish|retract))?)?)$/.test(path);
    const notifications=req.method==='GET' && path==='/api/notifications';
    const technician=/^\/api\/(assignments(?:\/\d+)?|diagnoses|progress|technicians\/\d+\/tickets|technician-tickets\/\d+)$/.test(path);
    const customers=/^\/api\/customers(?:\/\d+)?$/.test(path);
    const devices=/^\/api\/devices(?:\/\d+|\/serial\/[^/]+)?$/.test(path);
    const tickets=/^\/api\/tickets(?:\/\d+(?:\/(?:status|history|assignment))?|\/track\/[a-f0-9]{32})?$/.test(path);
    const warranty=/^\/api\/warranty\/(check|policies)$/.test(path);
    const track=req.method==='GET' && /^\/api\/tickets\/track\/[a-f0-9]{32}$/.test(path);
    if(!(health || account || customers || devices || tickets || warranty || technician || customerAccount || parts || notifications))return send(404,'{"error":"NOT_FOUND"}');
    const headers={authorization:req.headers.authorization || '', 'content-type':'application/json'};
    try{
      if(!account && !health && !track){
        const identity=await fetch(auth+'/auth/me',{headers,signal:AbortSignal.timeout(3000)});
        if(!identity.ok)return send(identity.status,await identity.text());
        const user=await identity.json();
        if(warranty && req.method!=='GET' && user.role!=='ADMIN')return send(403,'{"error":"FORBIDDEN"}');
        if(customerAccount && user.role!=='ADMIN')return send(403,'{"error":"FORBIDDEN"}');
        const technicianAccess=user.role==='TECHNICIAN' && (tickets || technician || parts || notifications);
        const customerNotes=req.method==='GET' && /^\/api\/technician-tickets\/\d+$/.test(path);
        const customerAccess=user.role==='CUSTOMER' && (tickets || parts || notifications || customerNotes);
        if(!['ADMIN','RECEPTION'].includes(user.role) && !technicianAccess && !customerAccess)return send(403,'{"error":"FORBIDDEN"}');
      }
      const chunks=[];
      let size=0;
      for await(const chunk of req){
        size+=chunk.length;
        if(size>16384)return send(413,'{"error":"BODY_TOO_LARGE"}');
        chunks.push(chunk);
      }
      const target=notifications?process.env.NOTIFICATION_URL:parts?process.env.PARTS_URL:technician?process.env.TECHNICIAN_URL:tickets?process.env.TICKET_URL:warranty?process.env.WARRANTY_URL:account?auth:devices?device:customerUrl;
      const result=await fetch(target+(health?'/health':req.url.slice(4)),{method:req.method,headers,body:size?Buffer.concat(chunks):undefined,signal:AbortSignal.timeout(5000)});
      send(result.status,await result.text());
    }catch{send(503,health?'{"error":"CUSTOMER_SERVICE_UNAVAILABLE"}':'{"error":"SERVICE_UNAVAILABLE"}');}
  });
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  createGateway(process.env.CUSTOMER_URL || 'http://localhost:3002').listen(Number(process.env.PORT || 8080));
}
