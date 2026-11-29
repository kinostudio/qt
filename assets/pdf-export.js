/* Serialize the browser's existing print pages; Chromium renders the PDF. */
(() => {
    'use strict';
    async function blobDataUrl(blob) {
        return await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    }
    async function decodeImageBlob(blob) {
        try {
            const bitmap=await createImageBitmap(blob);
            return {drawable:bitmap,width:bitmap.width,height:bitmap.height,close:()=>bitmap.close()};
        } catch {
            const url=URL.createObjectURL(blob),image=new Image();image.src=url;
            try { await image.decode();return {drawable:image,width:image.naturalWidth,height:image.naturalHeight,close:()=>URL.revokeObjectURL(url)}; }
            catch(error) { URL.revokeObjectURL(url);throw error; }
        }
    }
    async function inlineImage(source, target, rasterize) {
        await source.decode();
        if(rasterize) {
            if(!source.naturalWidth || !source.naturalHeight || source.naturalWidth>4096 || source.naturalHeight>4096 || source.naturalWidth*source.naturalHeight>4000000) throw new Error('圖片尺寸超過簽署上限。');
            const response=await fetch(source.currentSrc || source.src);
            if(!response.ok) throw new Error('報價圖片載入失敗');
            const blob=await response.blob();
            if(rasterize==='auto' && blob.type.startsWith('image/svg+xml')) { target.src=await blobDataUrl(blob);target.removeAttribute('srcset');return; }
            const bitmap=await decodeImageBlob(blob),rect=source.getBoundingClientRect();
            const displayScale=Math.min(rect.width/bitmap.width,rect.height/bitmap.height);
            const scale=Math.min(1,Number.isFinite(displayScale)&&displayScale>0?displayScale*2:1,4096/bitmap.width,4096/bitmap.height,Math.sqrt(4000000/(bitmap.width*bitmap.height)));
            const width=Math.max(1,Math.round(bitmap.width*scale)),height=Math.max(1,Math.round(bitmap.height*scale));
            const resized=width!==bitmap.width || height!==bitmap.height;
            if(!resized && (rasterize===true && blob.type==='image/png')) { bitmap.close();target.src=await blobDataUrl(blob);target.removeAttribute('srcset');return; }
            const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
            const context=canvas.getContext('2d',{willReadFrequently:rasterize==='auto'});context.drawImage(bitmap.drawable,0,0,width,height);bitmap.close();
            let mime='image/png';
            if(rasterize==='auto') {
                if(blob.type==='image/jpeg') mime='image/jpeg';
                else {
                    const pixels=context.getImageData(0,0,width,height).data;
                    let opaque=true;for(let i=3;i<pixels.length;i+=4) if(pixels[i]!==255) {opaque=false;break;}
                    if(opaque) mime='image/jpeg';
                }
                if(!resized && mime===blob.type) {target.src=await blobDataUrl(blob);target.removeAttribute('srcset');return;}
            }
            target.src=canvas.toDataURL(mime,mime==='image/jpeg'?.88:undefined);target.removeAttribute('srcset');return;
        }
        const response = await fetch(source.currentSrc);
        if (!response.ok) throw new Error('報價圖片載入失敗');
        target.src = await blobDataUrl(await response.blob());
        target.removeAttribute('srcset');
    }
    async function serialize(root, quotationId, options={}) {
        const copy = root.cloneNode(true);
        copy.classList.remove('print-pagination-measuring');
        copy.style.cssText = '';
        const rasterize=options.rasterizeImages===false?false:(options.rasterizeImages===true?true:'auto');
        await Promise.all([...root.querySelectorAll('img')].map((image, index) => inlineImage(image, copy.querySelectorAll('img')[index],rasterize)));
        const sources = root.querySelectorAll('input,textarea,select');
        copy.querySelectorAll('input,textarea,select').forEach((field, index) => {
            const source = sources[index];
            if (field.tagName === 'TEXTAREA') field.textContent = source.value;
            else if (field.tagName === 'SELECT') [...field.options].forEach((option, i) => option.selected = source.selectedIndex === i);
            else { field.setAttribute('value', source.value); if (source.checked) field.setAttribute('checked', ''); else field.removeAttribute('checked'); }
        });
        copy.querySelectorAll('script,iframe,object,embed').forEach(node => node.remove());
        copy.querySelectorAll('*').forEach(node => {
            for (const attribute of [...node.attributes]) if (/^on/i.test(attribute.name)) node.removeAttribute(attribute.name);
        });
        const styles = [];
        for (const sheet of document.styleSheets) {
            try { styles.push([...sheet.cssRules].map(rule => rule.cssText).join('\n')); }
            catch { /* Remote icon sheets are unnecessary in the print tree. */ }
        }
        return { html: copy.outerHTML, css: styles.join('\n'), quotationId: String(quotationId || 'quotation'), viewportWidth: window.innerWidth, editableClientFields: true };
    }
    window.KinoPdfExport = {
        busy: false,
        serialize,
        async download(root, quotationId, token, apiUrl) {
            if (!root || !token) throw new Error('請先使用 Google 登入以下載 PDF。');
            if (this.busy) return;
            this.busy = true;
            const buttons = [...document.querySelectorAll('[aria-label="下載報價單 PDF"]')];
            buttons.forEach(button => { button.disabled = true; button.setAttribute('aria-busy', 'true'); });
            try {
                const payload = await serialize(root, quotationId);
                const response = await fetch(`${apiUrl}/api/pdf`, {
                    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
                    body: JSON.stringify(payload), signal: AbortSignal.timeout(60000)
                });
                if (!response.ok) {
                    const error = await response.json().catch(() => ({}));
                    throw new Error(error.error || 'PDF 下載失敗，請稍後再試。');
                }
                if (!response.headers.get('content-type')?.includes('application/pdf')) throw new Error('PDF 回應格式不正確');
                let blob = await response.blob();
                const encodedFields=response.headers.get('x-pdf-client-fields');
                if (encodedFields) {
                    const fields=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encodedFields),c=>c.charCodeAt(0))));
                    if (fields.length) {
                        if (!window.KinoPdfForm) throw new Error('可填寫 PDF 模組尚未載入，請重新整理。');
                        const bytes=await window.KinoPdfForm.addClientFields(await blob.arrayBuffer(),fields);
                        blob=new Blob([bytes],{type:'application/pdf'});
                    }
                }
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = String(quotationId || 'quotation').trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, '-') + '.pdf';
                document.body.appendChild(link); link.click(); link.remove();
                setTimeout(() => URL.revokeObjectURL(url), 60000);
            } finally {
                this.busy = false;
                buttons.forEach(button => { button.disabled = false; button.removeAttribute('aria-busy'); });
            }
        }
    };
})();
