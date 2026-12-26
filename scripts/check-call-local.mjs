// Offline fixtures for the live probe. No outbound sockets or credentials.
import {test} from "node:test";
import assert from "node:assert/strict";
import {checkCall} from "./check-call.mjs";

const uuid="00000000-0000-0000-0000-000000000000";
function mockPeer(mode) {
  return class Socket {
    count=0;
    constructor() {queueMicrotask(()=>this.onopen());}
    close() {}
    send(frame) {
      const n=this.count++;
      if(!n) {
        assert.deepEqual([...frame.subarray(18,22)], [2,13,150,2]);
        assert.equal(frame.subarray(23,23+frame[22]).toString(),"stun.cloudflare.com");
        frame=frame.subarray(23+frame[22]);
      }
      assert.equal(frame.length,22);
      assert.equal(frame.subarray(0,10).toString("hex"),"0014000100002112a442");
      if(mode==="loss" && n===20)return;
      const body=Buffer.concat([Buffer.from("00200101000c2112a442","hex"),frame.subarray(10),
        Buffer.from("002000080001248d00010203","hex")]);
      if(mode==="bad")body[23]=1;
      if(mode==="unrelated" && n===20)body[10]^=1;
      const bytes=n ? body : Buffer.concat([Buffer.from([0,0]),body]);
      queueMicrotask(()=>{
        this.onmessage({data:Uint8Array.from(bytes.subarray(0,3)).buffer});
        this.onmessage({data:Uint8Array.from(bytes.subarray(3)).buffer});
        if(n===10)this.onmessage({data:Uint8Array.from(body).buffer});
      });
    }
  };
}
for (const mode of ["pass","loss","unrelated","bad"]) {
  test("UDP STUN probe handles "+mode, async t=>{
    t.mock.timers.enable({apis:["setTimeout"]});
    const task=checkCall(uuid,mockPeer(mode));
    if(mode==="bad")return assert.rejects(task,/Invalid STUN/);
    for(let i=0;i<42;i++) {
      await Promise.resolve();
      await Promise.resolve();
      t.mock.timers.tick(1000);
    }
    const result=await task;
    assert.equal(result.sent,36);
    assert.equal(result.received,mode==="pass"?36:35);
    assert.equal(result.lastSeq,35);
  });
}
