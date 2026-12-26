// Offline fixtures for the live probe. No outbound sockets or credentials.
import {test} from "node:test";
import assert from "node:assert/strict";
import {checkCall} from "./check-call.mjs";

const uuid="00000000-0000-0000-0000-000000000000";
function mockPeer(mode,xudp) {
  return class Socket {
    count=0;
    constructor() {queueMicrotask(()=>this.onopen());}
    close() {}
    send(frame) {
      const n=this.count++;
      if(xudp) {
        if(!n) {
          assert.deepEqual([...frame.subarray(17,19)], [0,3]);
          frame=frame.subarray(19);
          assert.deepEqual([...frame.subarray(2,10)],[0,0,1,1,2,13,150,2]);
          assert.equal(frame.subarray(11,11+frame[10]).toString(),"stun.cloudflare.com");
          assert.equal(frame.readUInt16BE(),17+frame[10]);
        } else assert.deepEqual([...frame.subarray(0,6)],[0,4,0,0,2,1]);
        frame=frame.subarray(2+frame.readUInt16BE());
      } else if(!n) {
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
      const wire=xudp ? Buffer.concat([Buffer.of(0,12,0,0,2,1,2,13,150,1,8,8,8,8),body]) : body;
      if(mode==="badSession")wire[3]=1;
      const bytes=n ? wire : Buffer.concat([Buffer.from([0,0]),wire]);
      queueMicrotask(()=>{
        this.onmessage({data:Uint8Array.from(bytes.subarray(0,3)).buffer});
        this.onmessage({data:Uint8Array.from(bytes.subarray(3)).buffer});
        if(n===10)this.onmessage({data:Uint8Array.from(wire).buffer});
      });
    }
  };
}
for (const xudp of [false,true]) for (const mode of ["pass","loss","unrelated","bad",...(xudp?["badSession"]:[])]) {
  test((xudp?"XUDP":"UDP")+" STUN probe handles "+mode, async t=>{
    t.mock.timers.enable({apis:["setTimeout"]});
    const task=checkCall(uuid,mockPeer(mode,xudp),xudp);
    if(mode==="badSession")return assert.rejects(task,/Unexpected XUDP/);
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
