import { PDFDocument, PDFName, PDFBool, StandardFonts, TextAlignment, rgb } from 'pdf-lib';

export const CLIENT_FIELDS = ['clientCompany','clientContact','clientTaxId','clientPhone'];

export async function addClientFields(bytes, fields) {
  if (!fields.length) return bytes;
  if (fields.length > 4 || new Set(fields.map(f=>f.name)).size !== fields.length) throw new Error('PDF_FORM_FIELDS_INVALID');
  const doc=await PDFDocument.load(bytes);
  const font=await doc.embedFont(StandardFonts.Helvetica);
  const form=doc.getForm();
  form.acroForm.dict.set(PDFName.of('DR'),doc.context.obj({Font:{[font.name]:font.ref}}));
  form.acroForm.dict.set(PDFName.of('NeedAppearances'),PDFBool.True);
  for (const field of fields) {
    const page=doc.getPage(field.page);
    const {x,y,width,height}=field;
    if (!CLIENT_FIELDS.includes(field.name) || ![x,y,width,height].every(Number.isFinite) || width<=0 || height<=0 || x<0 || y<0 || x+width>page.getWidth()+1 || y+height>page.getHeight()+1) throw new Error('PDF_FORM_RECT_INVALID');
    const input=form.createTextField(field.name);
    input.setAlignment(TextAlignment.Center);
    input.addToPage(page,{x,y,width,height,borderWidth:0,borderColor:rgb(1,1,1),backgroundColor:undefined,font,textColor:rgb(0.094,0.133,0.188)});
    for(const widget of input.acroField.getWidgets()) {
      widget.dict.set(PDFName.of('BS'),doc.context.obj({W:0}));
      widget.dict.set(PDFName.of('Border'),doc.context.obj([0,0,0]));
    }
    const size=Math.min(field.fontSize || 8,height*.65);
    input.setFontSize(size);
    input.setText(field.value || '');
    input.acroField.setDefaultAppearance(`/${font.name} ${size} Tf 0.094 0.133 0.188 rg`);
  }
  return doc.save({updateFieldAppearances:false});
}
