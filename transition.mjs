// Shared, opt-in handover on web only. Fail closed on a changed RC8 integration point.
export function installMove(html,js){
  const before=(needle,s)=>{
    if(html.split(needle).length!==2)throw Error('RC8 transition anchor changed: '+needle)
    html=html.replace(needle,()=>s+'\n      '+needle)
  }
  if(html.includes('const ksMove=')||/<\/script/i.test(js))throw Error('Unexpected move script')
  before('const wtDraftCnt = (weightDraft?.items || []).length;',
    "items.push({ ic:'refresh', lbl:ksMove.title(), fn:'ksMove.open()' });")
  before("const lineClose=document.getElementById('mainModal')?.rc8LineClose;",
    "document.getElementById('ksMove')?.remove();")
  before('(function boot() {',js.trim()+';')
  return html
}
