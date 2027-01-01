import {Worker} from 'node:worker_threads'
import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {randomBytes,randomUUID,scryptSync,timingSafeEqual} from 'node:crypto'

const dir=process.env.DATA_DIR||'data'
mkdirSync(dir,{recursive:true})
const db=new DatabaseSync(dir+'/archive.db')
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS cert(id TEXT PRIMARY KEY,meta TEXT, mime TEXT, original BLOB, thumb BLOB);
CREATE TABLE IF NOT EXISTS account(salt TEXT, hash BLOB);`)
// Use the original Paperless category once. Never recategorize later edits.
if(db.prepare('PRAGMA user_version').get().user_version===0){
 const mapping=new Map([
  ['个人竞赛证书',['个人竞赛证书','获奖证书']],
  ['团体竞赛证书',['团体竞赛证书','获奖证书','结题证书']],
  ['个人荣誉称号',['个人荣誉证书','荣誉证书']],
  ['团体荣誉称号',['团体荣誉证书','荣誉证书']]
 ])
 db.exec('BEGIN IMMEDIATE')
 try{
  const update=db.prepare('UPDATE cert SET meta=? WHERE id=?')
  for(const {id,meta} of db.prepare('SELECT id,meta FROM cert').all()){
   const a=JSON.parse(meta)
   const origin=a.note?.match(/^Paperless #\d+ · ([^\r\n]+)/)?.[1]
   const m=mapping.get(origin)
   if(!m||!m.slice(1).includes(a.type))continue
   if(a.type==='结题证书')a.note+='\n原分类：结题证书'
   a.type=m[0]
   update.run(JSON.stringify(a),id)
  }
  db.exec('PRAGMA user_version=1; COMMIT')
 }catch(err){db.exec('ROLLBACK');throw err}
}
let queue=Promise.resolve()
function preview(pdf){
 const job=queue.then(()=>new Promise(resolve=>{
  const worker=new Worker(new URL('./public/pdf-worker.cjs',import.meta.url),{workerData:pdf})
  const timeout=setTimeout(()=>finish(null),15000)
  function finish(bytes){
   clearTimeout(timeout)
   worker.removeAllListeners('exit')
   worker.terminate()
   resolve(bytes?Buffer.from(bytes):null)
  }
  worker.once('message',finish)
  worker.once('error',()=>finish(null))
  worker.once('exit',()=>finish(null))
 }))
 queue=job.catch(()=>null)
 return queue
}
async function fillMissing(){
 for(const {id} of db.prepare("SELECT id FROM cert WHERE mime='application/pdf' AND thumb IS NULL").all()){
  const row=db.prepare('SELECT original FROM cert WHERE id=? AND thumb IS NULL').get(id)
  if(!row)continue
  const thumb=await preview(row.original)
  if(thumb)db.prepare('UPDATE cert SET thumb=? WHERE id=? AND original=? AND thumb IS NULL').run(thumb,id,row.original)
 }
}
fillMissing().catch(()=>console.warn('未完成 PDF 预览生成'))
const keyfile=dir+'/initial-password.txt'
const openAccess=()=>existsSync(dir+"/no-login.txt")
const account=()=>db.prepare('SELECT * FROM account').get()
if(!account()&&!existsSync(keyfile)) writeFileSync(keyfile,randomBytes(12).toString('hex'),{mode:0o600})
const sessions=new Map(), attempts=new Map()
const types={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']}
const limit=20*1024*1024
function check(ok,message='请求无效',status=400){
 if(!ok)throw Object.assign(new Error(message),{status})
}
function format(b){
 if(b.subarray(0,5).toString()==='%PDF-')return 'application/pdf'
 if(b.subarray(0,8).toString('hex')==='89504e470d0a1a0a')return 'image/png'
 if(b.subarray(0,3).toString('hex')==='ffd8ff')return 'image/jpeg'
 if(b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP')return 'image/webp'
}
async function read(req,max){
 let size=0,parts=[]
 for await(const part of req){size+=part.length;check(size<=max,'请求过大',413);parts.push(part)}
 try{return JSON.parse(Buffer.concat(parts).toString())}catch{check(false)}
}
function validDate(s){
 const n=Date.parse(s)
 return /^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s
}
createServer(async(req,res)=>{
 const send=(value,type='application/json; charset=utf-8')=>{
  res.setHeader('Content-Type',type)
  res.end(type.startsWith('application/json')?JSON.stringify(value):value)
 }
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'")
 try{
  const url=new URL(req.url,'http://localhost'),p=url.pathname,m=req.method
  if(m==='GET'&&['/document.png','/favicon.ico','/apple-touch-icon.png'].includes(p)){
   res.setHeader('Cache-Control','public, max-age=86400')
   return send(readFileSync('public/document.png'),'image/png')
  }
  if(m==='GET'&&Object.hasOwn(types,p))return send(readFileSync('public/'+types[p][0]),types[p][1]+'; charset=utf-8')
  if(p==='/health')return send({ok:db.prepare('SELECT 1').get()['1']===1})
  if(m!=='GET')check(req.headers['x-archive']==='1','请求来源无效',403)
  const now=Date.now(),sid=req.headers.cookie?.match(/(?:^|; )zc=([a-f0-9]+)/)?.[1]
  for(const [k,t] of sessions)if(t<now)sessions.delete(k)
  const user=account(),noLogin=openAccess()
  if(p==='/api/state')return send({noLogin,setup:!noLogin&&!user,logged:noLogin||sessions.has(sid)})
  if(p==='/api/login'&&m==='POST'){
   check(!noLogin,'当前无需登录',403)
   const a=await read(req,4096),ip=req.socket.remoteAddress
   const tries=(attempts.get(ip)||[]).filter(t=>now-t<60000)
   check(tries.length<8,'尝试过多，请一分钟后再试',429)
   tries.push(now);attempts.set(ip,tries)
   check(typeof a.password==='string'&&a.password.length<=128)
   const current=account()
   if(current)check(timingSafeEqual(current.hash,scryptSync(a.password,current.salt,32)),'密码错误',403)
   else{
    check(readFileSync(keyfile,'utf8').trim()===a.password,'初始口令错误',403)
    check(typeof a.next==='string'&&a.next.trim().length>=8&&a.next.length<=128,'新密码须为 8 至 128 位')
    const salt=randomUUID()
    db.prepare('INSERT INTO account VALUES(?,?)').run(salt,scryptSync(a.next,salt,32))
   }
   attempts.delete(ip)
   const token=randomBytes(32).toString('hex')
   sessions.set(token,now+86400000)
   res.setHeader('Set-Cookie','zc='+token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400')
   return send({ok:true})
  }
  check(openAccess()||sessions.has(sid),'请重新登录',401)
  if(p==='/api/logout'&&m==='POST'){sessions.delete(sid);return send({ok:true})}
  if(p==='/api/certs'&&m==='GET')return send(db.prepare('SELECT id,meta,mime,thumb IS NOT NULL AS hasThumb FROM cert ORDER BY rowid DESC').all().map(r=>({...JSON.parse(r.meta),id:r.id,mime:r.mime,hasThumb:!!r.hasThumb})))
  const match=p.match(/^\/api\/certs\/([0-9a-f-]+)(?:\/(thumb|file))?$/)
  if(match&&m==='GET'&&match[2]){
   const small=match[2]==='thumb'
   const row=db.prepare('SELECT mime,meta,'+(small?'thumb':'original')+' AS bytes FROM cert WHERE id=?').get(match[1])
   check(row?.bytes,'文件不存在',404)
   if(!small)res.setHeader('Content-Disposition',(url.searchParams.has('download')?'attachment':'inline')+"; filename*=UTF-8''"+encodeURIComponent(JSON.parse(row.meta).filename).replaceAll("'","%27"))
   return send(row.bytes,small?'image/jpeg':row.mime)
  }
  check((match&&!match[2])||p==='/api/certs','路径不存在',404)
  const id=match?.[1]||randomUUID()
  if(m==='DELETE'&&match){
   check(db.prepare('DELETE FROM cert WHERE id=?').run(id).changes,'记录不存在',404)
   return send({ok:true})
  }
  check(m===(match?'PUT':'POST'))
  const a=await read(req,30*1024*1024)
  check(openAccess()||sessions.has(sid),'请重新登录',401)
  const old=db.prepare('SELECT meta FROM cert WHERE id=?').get(id)
  check(!match||old,'记录不存在',404)
  const meta={}
  for(const k of ['title','type','level','award','date','end','issuer','owner','number','note','filename']){
   const v=a[k]??''
   check(typeof v==='string'&&v.length<=(k==='note'?3000:255),'字段过长')
   meta[k]=v.trim()
  }
  check(meta.title&&meta.type&&validDate(meta.date),'请填写名称、类型和有效日期')
  check(!meta.end||(validDate(meta.end)&&meta.end>=meta.date),'到期日不能早于档案日期')
  meta.star=!!a.star
  if(old&&a.file===undefined){
   meta.filename=JSON.parse(old.meta).filename
   db.prepare('UPDATE cert SET meta=? WHERE id=?').run(JSON.stringify(meta),id)
  }else{
   const b=a.file?Buffer.from(a.file,'base64'):null,mime=b?format(b):null
   check(!b||(mime&&b.length<=limit&&meta.filename),'仅支持 20 MB 以内的 PDF、JPEG、PNG、WebP')
   const thumb=mime==='application/pdf'?await preview(b):b&&a.thumb?Buffer.from(a.thumb,'base64'):null
   check(!thumb||(format(thumb)==='image/jpeg'&&thumb.length<=1024*1024),'缩略图无效')
   if(!b)meta.filename=''
   check(openAccess()||sessions.has(sid),'请重新登录',401)
   if(old)check(db.prepare('UPDATE cert SET meta=?,mime=?,original=?,thumb=? WHERE id=? AND meta=?').run(JSON.stringify(meta),mime,b,thumb,id,old.meta).changes,'记录已变更，请刷新后重试',409)
   else db.prepare('INSERT INTO cert VALUES(?,?,?,?,?)').run(id,JSON.stringify(meta),mime,b,thumb)
  }
  send({id})
 }catch(e){
  if(!e.status)console.error(e.message)
  res.statusCode=e.status||500
  send({error:e.status?e.message:'服务器出错，请检查数据目录权限或空间'})
 }
}).listen(Number(process.env.PORT||18626),process.env.HOST||'127.0.0.1',()=>console.log('document 服务已启动'))

