const {parentPort,workerData}=require('node:worker_threads')
const {PDFiumLibrary}=require('./pdfium.cjs')
const encode=require('./jpeg.cjs')
async function run(){
 const lib=await PDFiumLibrary.init({wasmBinary:require('node:fs').readFileSync(__dirname+'/pdfium.wasm')})
 const doc=await lib.loadDocument(workerData)
 const page=doc.getPage(0)
 const {originalWidth:w,originalHeight:h}=page.getOriginalSize()
 if(!(w>0&&h>0&&Number.isFinite(w+h)))throw Error('invalid page')
 const image=await page.render({scale:960/Math.max(w,h),colorSpace:'RGBA',transparent:false})
 const bytes=encode(image,85).data
 page.close()
 doc.destroy()
 parentPort.postMessage(bytes)
}
run().catch(()=>parentPort.postMessage(null))
