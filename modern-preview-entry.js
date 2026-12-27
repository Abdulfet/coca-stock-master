// Separate modern-entry surface; legacy form/credentials and all operational state remain untouched.
(function(){
'use strict';
const ready=window.COCA_MODERN_PREVIEW?.enabled===true;
const providers=window.COCA_MODERN_PREVIEW?.providers||{};
const card=document.querySelector('#loginGate .gate-card');
if(!card)return;
const top=document.getElementById('gateModernTop'),bottom=document.getElementById('gateModernBottom');
const divider=document.getElementById('gateLegacyDivider'),status=document.getElementById('gateModernStatus');
if(!top||!bottom||!divider||!status)return;
const words={
 google:['በGoogle ቀጥል','Continue with Google'],phone:['በስልክ ቁጥር (OTP) ግባ','Sign in with phone (OTP)'],
 signin:['በዘመናዊ መለያ ግባ','Sign in with modern account'],signup:['አዲስ መለያ ፍጠር','Create an account'],
 invite:['የግብዣ ሊንክ አለዎት?','Have an invitation?'],existing:['ወይም በነባሩ መለያ ይግቡ','or use your existing account'],
 pending:['አዲስ ምዝገባ፣ Google እና የስልክ OTP ገና አልነቁም። የነባር መለያ መግቢያዎ ይሰራል።','New registration, Google and phone OTP are not activated yet. Your existing account still works.'],
 info:['የአዲስ መለያ ሁኔታ','New account availability'],
 separated:['አዲስ መለያ ገና የመጋዘን መዝገቦችን አያስተዳድርም።','Modern accounts are workspace-only until operational access is verified.']
};
const l=(k)=>words[k][document.documentElement.lang==='en'?1:0];
const elements=[];
function link(parent,k,intent,id,primary=false){
 const a=document.createElement('a');a.id=id;a.href='./workspace-preview.html'+(intent?'?intent='+intent:'');a.target='_blank';a.rel='noopener noreferrer';
 if(primary)a.className='gate-action-primary';parent.append(a);elements.push([a,k]);return a;
}
if(ready){
 if(providers.google===true)link(top,'google','google','modernGoogleLink');
 if(providers.phone===true)link(top,'phone','phone','modernPhoneLink');
 if(providers.email===true)link(top,'signin','signin','modernPreviewLink',true);
 if(providers.google===true||providers.phone===true||providers.email===true){
  link(bottom,'signup','signup','modernSignupLink',true);
  link(bottom,'invite','invite','modernInviteLink');
 }
}else{
 // Explain the actual release boundary without displaying fake registration fields or triggering requests.
 link(bottom,'info','','modernAvailabilityLink');
}
function labels(){
 for(const [el,k] of elements)el.textContent=l(k);
 divider.textContent=l('existing');status.textContent=l(ready?'separated':'pending');
 top.hidden=top.childElementCount===0;divider.hidden=top.hidden;bottom.hidden=bottom.childElementCount===0;status.hidden=false;
}
labels();
new MutationObserver(labels).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
})();
