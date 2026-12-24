import {it,expect} from "vite-plus/test";
import {handlePortal} from "../src/portal/http";
it("only lets authenticated administrators start the relay",async()=>{
 let count=0;
 for(const role of ["user","admin"]){
 const db={prepare(){return {bind(){return {async first(){return {role,subject:"42"}}}}}}} as unknown as D1Database;
 const origin="https://worker.kh-host.site";
 const response=await handlePortal(new Request(origin+"/api/portal/admin/relay/probe",{method:"POST",headers:{Origin:origin,Cookie:"__Host-pn_session="+"a".repeat(64)}}),{PORTAL_DB:db,PORTAL_ORIGIN:origin},async()=>{count++;return {listener:true}});
 expect(response.status).toBe(role==="admin"?200:403);
 }
 expect(count).toBe(1);
});
