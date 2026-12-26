// The existing ERP gate remains the default. Do not read, alter, suspend or resume its session.
(function(){
'use strict';if(window.COCA_MODERN_PREVIEW?.enabled!==true)return;
const card=document.querySelector('#loginGate .gate-card');if(!card)return;
const link=document.createElement('a');link.id='modernPreviewLink';link.href='./workspace-preview.html';link.target='_blank';link.rel='noopener noreferrer';
link.className='btn muted';link.style.cssText='display:flex;align-items:center;justify-content:center;min-height:44px;text-decoration:none;text-align:center';
link.textContent='ዘመናዊ መለያ ግምገማ / Modern workspace preview';card.appendChild(link);
})();
