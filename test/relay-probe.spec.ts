import {it,expect,vi} from "vite-plus/test";
import {PnRelay} from "../src/relay-container";
import {handlePortal} from "../src/portal/http";
it("only lets authenticated administrators start the relay",async()=>{
 let count=0;
 for(const role of ["user","admin"]){
 const db={prepare(){return {bind(){return {async first(){return {role,subject:"42"}}}}}}} as unknown as D1Database;
 const origin="https://worker.kh-host.site";
 const response=await handlePortal(new Request(origin+"/api/portal/admin/relay/probe",{method:"POST",headers:{Origin:origin,Cookie:"__Host-pn_admin="+"a".repeat(64)}}),{PORTAL_DB:db,PORTAL_ORIGIN:origin},async()=>{count++;return {listener:true}});
 expect(response.status).toBe(role==="admin"?200:403);
 }
 expect(count).toBe(1);
});


it("shares successful payment checks for 30s and invalidates on failure, stop or restart",async()=>{
  const c={running:true,exec:vi.fn(async()=>({exitCode:Promise.resolve(0)}))};
  const probe=vi.fn(async()=>{c.running=true});
  const busy=vi.fn(()=>false);
  const relay:PnRelay=Object.assign(Object.create(PnRelay.prototype),{
    ctx:{container:c},env:{KHPAY_API_KEY:"fixture"},underPressure:busy,probe,paymentReadyUntil:0
  });
  const clock=vi.spyOn(Date,"now").mockReturnValue(1000);
  const prepare=()=>relay.preparePayment("80,90,95");
  try{
    expect((await Promise.all(Array.from({length:10},prepare))).every(Boolean)).toBe(true);
    clock.mockReturnValue(30999);
    expect(await prepare()).toBe(true);
    expect(c.exec).toHaveBeenCalledTimes(1);
    busy.mockReturnValueOnce(true);
    expect(await prepare()).toBe(false);
    clock.mockReturnValue(31000);
    expect(await prepare()).toBe(true);
    expect(c.exec).toHaveBeenCalledTimes(2);
    c.running=false;
    expect(await prepare()).toBe(true);
    expect(c.exec).toHaveBeenCalledTimes(3);
    c.exec.mockRejectedValueOnce(Error("agent unavailable"));
    await expect(relay.sendPayment({path:"/me",requestId:"a".repeat(32),dryRun:false},"80,90,95")).rejects.toThrow("Payment transport unavailable");
    c.exec.mockResolvedValueOnce({exitCode:Promise.resolve(1)});
    await expect(prepare()).rejects.toThrow("Payment agent unavailable");
    expect(await prepare()).toBe(true);
    expect(probe).toHaveBeenCalledTimes(5);
  }finally{clock.mockRestore()}
});
