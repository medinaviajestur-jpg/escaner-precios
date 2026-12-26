const {chromium}=require('playwright'),cp=require('child_process'),fs=require('fs');const S=require('os').tmpdir(),L=console.log;
const http=async(u,o)=>(await fetch(u,o)).json();
(async()=>{const s=cp.spawn('python3',['-m','http.server','8126','-d',require('path').join(__dirname,'..')],{stdio:'ignore'});
for(let i=0;i<60;i++){try{await fetch('http://127.0.0.1:8080');await fetch('http://127.0.0.1:9099');break}catch{await new Promise(r=>setTimeout(r,500))}}
await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-precios/databases/(default)/documents',{method:'DELETE'});await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-precios/accounts',{method:'DELETE',headers:{authorization:'Bearer owner'}});
const signup=e=>http('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=k',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:e,password:'secreta1'})});
await signup('dueno@example.com');await signup('intruso@example.com');
const b=await chromium.launch();
try{
const mk=async n=>{const c=await b.newContext({viewport:{width:375,height:760},serviceWorkers:'block'});const p=await c.newPage();p.setDefaultTimeout(8000);p.on('pageerror',e=>L(n,'ERR',e.message));
await c.route('**/config.js',r=>r.fulfill({contentType:'text/javascript',body:"self.FB_CONFIG={apiKey:'k',authDomain:'demo.firebaseapp.com',projectId:'demo-precios',appId:'x',emulator:true}"}));return[c,p]};
const login=async(p,u,w='secreta1')=>{await p.goto('http://localhost:8126/');await p.fill('#l-user',u);await p.fill('#l-pass',w);await p.click('#l-go')};
const small=p=>p.$$eval('#products small',l=>l.map(x=>x.textContent)),w=n=>new Promise(r=>setTimeout(r,n));
const [cx,x]=await mk('X');await login(x,'intruso@example.com');await x.waitForFunction(()=>document.querySelector('#l-err').textContent.includes('acceso'));L('intruso:',await x.textContent('#l-err'));
await x.fill('#l-user','dueno@example.com');await x.fill('#l-pass','mala12345');await x.click('#l-go');await x.waitForFunction(()=>document.querySelector('#l-err').textContent.includes('incorrectos'));await x.screenshot({path:S+'/c1.png'});await cx.close();
const [c1,o]=await mk('O');await o.goto('http://localhost:8126/');
await o.evaluate(()=>new Promise(ok=>{const r=indexedDB.open('precios',1);r.onupgradeneeded=()=>{for(const n of['products','sales'])r.result.createObjectStore(n,{keyPath:'id'})};r.onsuccess=()=>{const t=r.result.transaction(['products','sales'],'readwrite');
for(let i=0;i<40;i++)t.objectStore('products').put({id:'p'+i,code:String(100000+i),name:'Prod '+String(i).padStart(2,'0'),price:100000,cost:60000,stock:10});
t.objectStore('sales').put({id:'v1',at:Date.now()-864e5*40,items:[{pid:'p0',name:'Prod 00',price:90000,cost:50000,qty:2}]});t.oncomplete=()=>{r.result.close();ok()}}}));
await login(o,'dueno@example.com');await o.waitForSelector('#migrate:not([hidden])');L(await o.textContent('#m-text'));await o.click('#m-go');await o.waitForSelector('#migrate',{state:'hidden'});L(await o.textContent('#toast-text'));
await o.click('#tab-sales');await w(300);L('ganancia migrada (800):',await o.textContent('#gain'));
await o.click('#to-account');await o.fill('#u-name','Caja uno');await o.fill('#u-login','caja1');await o.fill('#u-pass','clave123');await o.click('#u-go');await o.waitForFunction(()=>document.querySelector('#toast-text').textContent.includes('caja1'));
await o.click('[data-r=owner]');await o.fill('#u-name','Socia');await o.fill('#u-login','socia@example.com');await o.click('#u-go');await o.waitForFunction(()=>document.querySelector('#toast-text').textContent.includes('email'));await w(300);
L('equipo',await o.$$eval('#team li',l=>l.map(x=>x.innerText.replace(/\n/g,'|'))));await o.screenshot({path:S+'/c2.png',fullPage:false});
const [c2,v]=await mk('V');await login(v,'caja1','clave123');await v.waitForSelector('#app:not([hidden])');await v.click('#tab-products');await v.waitForSelector('#products li');
L('vendedor ve',(await small(v)).length,'nuevo visible',await v.isVisible('#new'));await v.click('#products .item');L(await v.textContent('#toast-text'));
const sell=async(p,codes)=>{await p.click('#tab-sale');for(const c of codes){await p.fill('#sale-q',c);await p.press('#sale-q','Enter')}};
await sell(v,['100000','100000']);await v.click('#finish');await v.screenshot({path:S+'/c3.png'});await v.click('#finish');await w(600);
L('stock en dueño tras venta (8):',(await small(o))[0]);await o.click('#tab-sales');await w(100);L('ganancia (1.600):',await o.textContent('#gain'),(await o.innerText('#sales li')).replace(/\n/g,'|'));await o.screenshot({path:S+'/c4.png'});
// venta grande: límite de accesos de las reglas
await v.evaluate(()=>0);await sell(v,Array.from({length:40},(_,i)=>String(100000+i)));await v.click('#finish');await v.click('#finish');await w(1200);L('venta de 40:',(await small(o)).slice(0,2),(await small(o))[39],await v.textContent('#toast-text'));
// reglas
L('reglas',await v.evaluate(async()=>{const a=FB,out={};const db=a.initializeFirestore(a.initializeApp(FB_CONFIG,'t'),{});return 'ver abajo'}).catch(e=>e.message));
const tok=(await http('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=k',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'caja1@usuarios.demo.firebaseapp.com',password:'clave123',returnSecureToken:true})}));
const R='projects/demo-precios/databases/(default)/documents',H={authorization:'Bearer '+tok.idToken,'content-type':'application/json'},U='http://127.0.0.1:8080/v1/'+R;
const get=async q=>(await fetch(U+q,{headers:H})).status;
const st={fieldPath:'updated',setToServerValue:'REQUEST_TIME'},upd=(q,f)=>({update:{name:R+q,fields:f},updateMask:{fieldPaths:Object.keys(f)},updateTransforms:[st],currentDocument:{exists:true}});
const commit=async w=>(await fetch(U+':commit',{method:'POST',headers:H,body:JSON.stringify({writes:w})})).status;
const I=n=>({integerValue:String(n)}),T=t=>({stringValue:t}),sale=(id,by)=>({update:{name:R+'/sales/'+id,fields:{at:I(1),items:{arrayValue:{values:[{mapValue:{fields:{pid:T('p1'),qty:I(1)}}}]}},by:T(by),byName:T('x'),voided:{booleanValue:false}}},updateTransforms:[st],currentDocument:{exists:false}});
L('esperado 200:',await get('/products'),'| 403:',await get('/costs'),await get('/sales'),await get('/saleCosts'),await get('/users'),
 await commit([upd('/products/p1',{price:I(1)})]),await commit([upd('/products/p1',{stock:I(5)})]),await commit([upd('/products/p1',{stock:I(99),lastSale:T('z1')}),sale('z1',tok.localId)]),await commit([sale('z2','otro')]),await commit([upd('/sales/v1',{voided:{booleanValue:true}})]),
 await commit([{update:{name:R+'/users/'+tok.localId,fields:{role:T('owner')}},updateMask:{fieldPaths:['role']}}]),await commit([{delete:R+'/products/p1'}]),'| 200 (venta legítima):',await commit([sale('z3',tok.localId),upd('/products/p1',{stock:I(8),lastSale:T('z3')})]));
// sin internet
await c2.setOffline(true);await sell(v,['100005','100005','100005']);await v.click('#finish');await v.click('#finish');await w(300);L('offline vendedor:',(await small(v))[5],'|',await v.textContent('#notice'));
await sell(o,['100005']);await o.click('#finish');await w(200);await c2.setOffline(false);
await o.waitForFunction(()=>document.querySelectorAll('#products small')[5].textContent.endsWith('Stock 5'),null,{timeout:15000}).then(()=>L('ambos descontados: 9-3-1=5 ok'),async()=>L('MAL',(await small(o))[5]));
// edición concurrente: el dueño abre, el vendedor vende, el dueño suma 10
await o.click('#tab-products');await o.click('#products li:nth-child(8) .item');await sell(v,['100007']);await v.click('#finish');await v.click('#finish');await w(500);await o.fill('#e-in','10');await o.fill('#e-price','1.200');await o.fill('#e-cost','700');await o.click('#e-save');await w(500);
L('concurrente (9-1+10=18):',(await small(v))[7],await v.$eval('#products li:nth-child(8) b',x=>x.textContent));
const g1=await o.textContent('#gain');await sell(o,['100007']);await o.click('#finish');await w(300);L('ganancia sube 500:',g1,await o.textContent('#gain'));await o.click('#toast-undo');await w(400);L('deshacer:',await o.textContent('#gain'),(await small(o))[7],await o.textContent('#total'));await o.click('#clear');
await o.click('#products li:nth-child(1) .item').catch(()=>{});await o.click('#tab-products');await o.click('#products li:nth-child(1) .item');await o.click('#e-delete');await w(400);L('borrado',(await small(v)).length);await o.click('#toast-undo');await w(400);L('recuperado',(await small(v)).length);
await o.reload();await o.waitForSelector('#products li',{state:'attached'});await w(500);L('recarga',(await small(o)).length,await o.textContent('#gain'));
await v.click('#tab-sales');await w(100);await v.screenshot({path:S+'/c5.png'});
await v.click('#logout');await v.waitForSelector('#login:not([hidden])');await w(400);L('salió; restos:',await v.evaluate(async()=>[Object.keys(localStorage),(await indexedDB.databases()).map(d=>d.name)]));
await login(v,'caja1','clave123');await v.waitForSelector('#app:not([hidden])');await w(500);
await o.evaluate(()=>{location.hash='cuenta'});const bt=o.locator('#team li',{hasText:'caja1'}).locator('button');await bt.click();await bt.click();await v.waitForFunction(()=>document.querySelector('#l-err').textContent.includes('baja'));L('baja:',await v.textContent('#l-err'));
}finally{await b.close();s.kill()}})().catch(e=>{L(e);process.exit(1)});
