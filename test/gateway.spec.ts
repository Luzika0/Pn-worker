import {it,expect} from "vite-plus/test";
import {header,destination} from "../src/network/gateway";
it("accepts fragmented requests and keeps the first payload",async()=>{
 for(const cmd of [1,2]){
 const bytes=new Uint8Array(28);bytes.set([cmd,1,187,1,8,8,8,8,12,13],18);
 const chunks=[bytes.slice(0,5),bytes.slice(5,24),bytes.slice(24)];
 const r=await header({async read(){return chunks.shift()??null},async write(){},close(){}});
 expect(r.route).toBe(cmd===1?"worker":"container");expect([...r.request.payload]).toEqual([12,13]);
 }
});
it("rejects private, ambiguous and local destinations before egress",async()=>{
 for(const h of ["127.0.0.1","10.1.1.1","0177.0.0.1","localhost"])await expect(destination(h,443)).rejects.toThrow();
 expect(await destination("8.8.8.8",53)).toBe("8.8.8.8");
});