// Both dashboards wait on the real checkout request. No speculative warm-up,
// status polling, artificial progress percentage or automatic payment retry.
export const paymentWaitMarkup=`
<dialog id="paymentWait" aria-labelledby="paymentTitle" aria-describedby="paymentHint">
  <div class="payMark" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M7 10V7a5 5 0 0 1 10 0v3"/><rect x="4" y="10" width="16" height="12" rx="3"/><path d="M12 15v2"/></svg></div>
  <h2 id="paymentTitle"></h2>
  <p role="status" id="paymentHint"></p>
  <button hidden type="button" id="paymentBack"></button>
</dialog>`;
export const paymentWaitStyle=`
#paymentWait{margin:auto;padding:26px 20px;overflow:auto;width:min(365px,calc(100vw - 28px));max-height:90dvh;text-align:center;color:#12383e;border:1px solid #c7e5e5;border-radius:22px;background:#fff;box-shadow:0 18px 80px #0a333850}
#paymentWait[open]{display:block}
#paymentWait::backdrop{background:#03252f99}
#paymentWait h2{font-size:20px;line-height:1.4;margin:0;overflow-wrap:anywhere}
#paymentHint{font-size:14px;line-height:1.65;color:#486267;margin:9px auto 0;overflow-wrap:anywhere}
#paymentWait .payMark{display:grid;place-items:center;position:relative;width:60px;height:60px;margin:0 auto 17px;color:#007874;border-radius:50%;background:#f0ffff}
#paymentWait .payMark::after{content:"";position:absolute;inset:0;border:3px solid #d3f1ee;border-top-color:#ff9000;border-radius:50%;animation:paySpin .9s linear infinite}
#paymentWait[data-error] .payMark{display:none}
#paymentBack{background:#ff9000;color:#261700;margin-top:18px;min-height:44px;width:100%}
@keyframes paySpin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){#paymentWait .payMark::after{animation:none}}
`;
export const paymentWaitScript=String.raw`
async function paymentPost(path,body,phase="create"){
  const modal=$("paymentWait"),back=$("paymentBack"),title=$("paymentTitle"),hint=$("paymentHint");
  const tr=(en,kh)=>document.documentElement.lang==="km"?kh:en;
  const uncertain=tr("Check your recent payments before trying again. If you paid, do not pay again.","សូមពិនិត្យការទូទាត់ថ្មីៗ។ ប្រសិនបើអ្នកបានបង់រួច សូមកុំបង់ម្ដងទៀត។");
  title.textContent=phase==="check"?tr("Checking payment","កំពុងពិនិត្យការទូទាត់"):
    phase==="cancel"?tr("Checking your QR","កំពុងពិនិត្យ QR"):
    phase==="resume"?tr("Reopening checkout","កំពុងបើកការទូទាត់ឡើងវិញ"):tr("Preparing checkout","កំពុងរៀបចំការទូទាត់");
  hint.textContent=tr("Connecting securely to KHPAY…","កំពុងភ្ជាប់ទៅ KHPAY ដោយសុវត្ថិភាព…");
  modal.removeAttribute("data-error");back.hidden=true;
  modal.oncancel=e=>{if(back.hidden)e.preventDefault()};
  modal.showModal();
  const slow=setTimeout(()=>{
    hint.textContent=tr("The payment service can take a few seconds to start. Keep this page open.","សេវាទូទាត់អាចចំណាយពេលបន្តិចដើម្បីដំណើរការ។ សូមកុំបិទទំព័រនេះ។");
  },1500);
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45000);
  try{
    const response=await fetch("/api/portal"+path,{method:"POST",headers:{"Content-Type":"application/json"},
      credentials:"same-origin",cache:"no-store",redirect:"error",body:JSON.stringify(body),signal:controller.signal});
    if(response.headers.get("cf-mitigated")==="challenge")throw Object.assign(Error(tr("Open the portal in your browser to complete the security check. ","សូមបើកគេហទំព័រក្នុងកម្មវិធីរុករកដើម្បីផ្ទៀងផ្ទាត់។ ")+uncertain),{status:403});
    const result=await response.json();
    if(!response.ok)throw Object.assign(Error(result.error||uncertain),{status:response.status});
    return result;
  }catch(error){
    clearTimeout(slow);
    if(error.status===401)throw error;
    modal.setAttribute("data-error","");
    title.textContent=tr("Payment paused","ការទូទាត់ត្រូវបានផ្អាក");
    hint.textContent=error.status?error.message:uncertain;
    back.textContent=tr("Back to account","ត្រឡប់ទៅគណនី");
    back.hidden=false;back.focus();
    await new Promise(resolve=>{modal.onclose=resolve;back.onclick=()=>modal.close()});
    throw Object.assign(Error(hint.textContent),{status:error.status||503});
  }finally{
    clearTimeout(slow);clearTimeout(timeout);
    modal.onclose=modal.oncancel=back.onclick=null;
    if(modal.open)modal.close();
  }
}
function hostedCheckout(result){
  if(!/^txn_[a-zA-Z0-9_-]{1,120}$/.test(result.transaction_id)||
     result.payment_url!=="https://khpay.site/pay/"+result.transaction_id)throw Object.assign(Error("Invalid checkout destination"),{status:502});
  location.assign(result.payment_url);
}
`;
