const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');

(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
  try {
    const page=await browser.newPage();
    await page.setContent('<style>#root img{display:block;width:120px;height:60px}</style><div id="root"></div>');
    await page.addScriptTag({content:fs.readFileSync('assets/pdf-export.js','utf8')});
    const result=await page.evaluate(async()=>{
      const root=document.querySelector('#root');
      for(const [id,transparent] of [['opaque',false],['transparent',true]]) {
        const canvas=document.createElement('canvas');canvas.width=1600;canvas.height=800;
        const context=canvas.getContext('2d');
        if(transparent) {context.fillStyle='rgba(20,80,130,.8)';context.beginPath();context.arc(400,400,300,0,Math.PI*2);context.fill();}
        else {
          const pixels=context.createImageData(canvas.width,canvas.height);
          let state=1;for(let i=0;i<pixels.data.length;i+=4) {state=(Math.imul(state,1664525)+1013904223)>>>0;pixels.data[i]=state>>>24;state=(Math.imul(state,1664525)+1013904223)>>>0;pixels.data[i+1]=state>>>24;state=(Math.imul(state,1664525)+1013904223)>>>0;pixels.data[i+2]=state>>>24;pixels.data[i+3]=255;}
          context.putImageData(pixels,0,0);
        }
        const image=document.createElement('img');image.id=id;image.src=canvas.toDataURL('image/png');root.append(image);
      }
      const original=[];
      for(const image of root.querySelectorAll('img')) original.push((await (await fetch(image.src)).blob()).size);
      const payload=await window.KinoPdfExport.serialize(root,'TEST');
      const doc=new DOMParser().parseFromString(payload.html,'text/html');
      const outputs=[];
      for(const image of doc.querySelectorAll('img')) {
        const decoded=new Image();decoded.src=image.src;await decoded.decode();
        const canvas=document.createElement('canvas');canvas.width=decoded.naturalWidth;canvas.height=decoded.naturalHeight;
        const context=canvas.getContext('2d');context.drawImage(decoded,0,0);
        outputs.push({id:image.id,width:decoded.naturalWidth,height:decoded.naturalHeight,type:image.src.slice(5,image.src.indexOf(';')),bytes:(await (await fetch(image.src)).blob()).size,transparentPixel:context.getImageData(0,0,1,1).data[3]===0});
      }
      const signing=await window.KinoPdfExport.serialize(root,'TEST',{rasterizeImages:true});
      const signingDoc=new DOMParser().parseFromString(signing.html,'text/html'),signingOutputs=[];
      for(const image of signingDoc.querySelectorAll('img')) {
        const decoded=new Image();decoded.src=image.src;await decoded.decode();
        signingOutputs.push({width:decoded.naturalWidth,height:decoded.naturalHeight,type:image.src.slice(5,image.src.indexOf(';')),bytes:(await (await fetch(image.src)).blob()).size});
      }
      return {original,outputs,signingOutputs};
    });
    assert.deepEqual(result.outputs.map(image=>[image.width,image.height]),[[240,120],[240,120]]);
    assert.equal(result.outputs[0].type,'image/jpeg');
    assert.ok(result.outputs[0].bytes<result.original[0]*.35,'opaque image should be recompressed');
    assert.equal(result.outputs[1].type,'image/png');
    assert.equal(result.outputs[1].transparentPixel,true,'transparent stamp backgrounds must remain transparent');
    assert.deepEqual(result.signingOutputs.map(image=>[image.width,image.height,image.type]),[[240,120,'image/png'],[240,120,'image/png']]);
    assert.ok(result.signingOutputs[0].bytes<result.original[0]*.35,'signing snapshot images should downsample before upload');
    console.log('PASS normal PDFs and signing snapshots downsample to 2x display size; photos compress, transparent stamps stay PNG');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
